import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { emailSends, type EmailSend, type EmailSendStatus } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
export { buildIdempotencyKey } from '@/lib/email-idempotency';
export async function sendEmailIdempotent(args: {
  teamId: number; leadId: number; idempotencyKey: string; purpose: 'reply' | 'followup' | 'other';
  to: string; subject: string; text: string; fromName: string; replyTo?: string | null;
}): Promise<{ ok: true; id: string | null; alreadySent?: boolean } | { ok: false; error: string; status?: EmailSendStatus }> {
  const existing = (await db.select().from(emailSends).where(and(eq(emailSends.teamId, args.teamId), eq(emailSends.idempotencyKey, args.idempotencyKey))).limit(1))[0] as EmailSend | undefined;
  if (existing?.status === 'sent') return { ok: true, id: existing.providerMessageId, alreadySent: true };
  if (existing?.status === 'sending' || existing?.status === 'uncertain') return { ok: false, error: 'send_in_progress_or_uncertain', status: existing.status };
  let rowId = existing?.id; let fromStatus: EmailSendStatus = existing?.status ?? 'pending';
  if (!existing) {
    const [created] = await db.insert(emailSends).values({ teamId: args.teamId, leadId: args.leadId, idempotencyKey: args.idempotencyKey, purpose: args.purpose, status: 'pending', subject: args.subject.slice(0, 255) }).onConflictDoNothing().returning();
    if (!created) {
      const again = (await db.select().from(emailSends).where(and(eq(emailSends.teamId, args.teamId), eq(emailSends.idempotencyKey, args.idempotencyKey))).limit(1))[0];
      if (again?.status === 'sent') return { ok: true, id: again.providerMessageId, alreadySent: true };
      if (again?.status === 'sending' || again?.status === 'uncertain') return { ok: false, error: 'send_in_progress_or_uncertain', status: again.status };
      rowId = again?.id; fromStatus = again?.status ?? 'pending';
    } else rowId = created.id;
  }
  if (!rowId) return { ok: false, error: 'cannot_allocate_send_row' };
  const claimed = await db.update(emailSends).set({ status: 'sending', attempts: (existing?.attempts ?? 0) + 1, subject: args.subject.slice(0, 255), updatedAt: new Date() }).where(and(eq(emailSends.id, rowId), eq(emailSends.status, fromStatus))).returning();
  if (!claimed.length) return { ok: false, error: 'send_claim_lost', status: 'uncertain' };
  const result = await sendEmail({ to: args.to, subject: args.subject, text: args.text, fromName: args.fromName, replyTo: args.replyTo });
  if (result.ok) {
    await db.update(emailSends).set({ status: 'sent', providerMessageId: result.id, sentAt: new Date(), updatedAt: new Date(), lastError: null }).where(eq(emailSends.id, rowId));
    return { ok: true, id: result.id };
  }
  const uncertain = result.error === 'unreachable' || result.error === 'smtp_failed';
  await db.update(emailSends).set({ status: uncertain ? 'uncertain' : 'failed', lastError: result.error.slice(0, 500), updatedAt: new Date() }).where(eq(emailSends.id, rowId));
  return { ok: false, error: result.error, status: uncertain ? 'uncertain' : 'failed' };
}
