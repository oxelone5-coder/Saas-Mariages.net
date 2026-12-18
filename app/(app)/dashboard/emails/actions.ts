'use server';

import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { MAIL_CATEGORIES, leads, mailItems, type MailCategory } from '@/lib/db/schema';
import { parseLeadEmail } from '@/lib/leads/parse-email';
import { createLead } from '@/lib/leads/service';
import { requireTeam } from '@/lib/team';
import { requalifyMailItem } from '@/lib/mailbox/sync';
import { googleCredentials } from '@/lib/google/oauth';

export type MailLeadActionState = { error?: string; success?: string; leadId?: number };

const schema = z.object({ mailItemId: z.coerce.number().int().positive() });


export async function requalifyMail(mailItemId: number, category: MailCategory) {
  const { team } = await requireTeam();
  if (!(MAIL_CATEGORIES as readonly string[]).includes(category)) return { error: 'Catégorie invalide.' };
  const result = await requalifyMailItem(db, team.id, mailItemId, category, googleCredentials(), process.env.AUTH_SECRET);
  if (result.error) return { error: result.error };
  const [item] = await db.select().from(mailItems).where(and(eq(mailItems.id, mailItemId), eq(mailItems.teamId, team.id))).limit(1);
  if (category === 'demande' && item && !item.leadId) {
    const form = new FormData(); form.set('mailItemId', String(mailItemId));
    const leadResult = await createLeadFromMailAction({} as any, form);
    if (leadResult.error) return { error: `Catégorie et libellé Gmail mis à jour; ${leadResult.error}` };
  }
  revalidatePath('/dashboard/emails');
  return { success: 'Catégorie, fiche et libellé Gmail synchronisés.' };
}
export async function createLeadFromMailAction(_: MailLeadActionState, formData: FormData): Promise<MailLeadActionState> {
  const { team } = await requireTeam();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: 'E-mail invalide.' };
  const [item] = await db.select().from(mailItems).where(and(eq(mailItems.id, parsed.data.mailItemId), eq(mailItems.teamId, team.id))).limit(1);
  if (!item) return { error: 'E-mail introuvable.' };
  if (item.leadId) {
    const [lead] = await db.select().from(leads).where(and(eq(leads.id, item.leadId), eq(leads.teamId, team.id))).limit(1);
    return { success: 'Fiche prospect déjà créée.', leadId: lead?.id ?? item.leadId };
  }
  const leadData = parseLeadEmail({ from: item.sender, subject: item.subject, text: '' });
  try {
    const lead = await createLead(team, {
      coupleName: leadData.coupleName,
      email: leadData.email,
      phone: leadData.phone,
      weddingDate: leadData.weddingDate,
      guests: leadData.guests,
      location: leadData.location,
      budget: leadData.budget,
      message: leadData.message,
      sourceUrl: leadData.sourceUrl,
    }, { source: leadData.fromMariagesNet ? 'mariages_net' : 'email', externalId: `mail:${item.gmailId}` });
    if (!lead) return { error: 'Cette demande existe déjà.' };
    await db.update(mailItems).set({ leadId: lead.id }).where(and(eq(mailItems.id, item.id), eq(mailItems.teamId, team.id)));
    revalidatePath('/dashboard/emails');
    revalidatePath('/dashboard/demandes');
    return { success: 'Fiche prospect créée.', leadId: lead.id };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Création impossible.' };
  }
}