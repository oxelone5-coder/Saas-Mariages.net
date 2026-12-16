/**
 * Envois d'e-mails idempotents (Partie 3.8 et 19.16 ; gates G5/G6).
 *
 * Machine à états d'un envoi, une ligne `email_sends` par clé d'idempotence (`team_id + idempotency_key`) :
 *
 *   pending ──► sending ──► sent       (clos : toute nouvelle demande avec la même clé renvoie ce résultat)
 *                 │    └──► failed     (échec CERTAIN : le fournisseur a refusé ; une nouvelle tentative est permise)
 *                 └────────► uncertain (le fournisseur n'a pas répondu : on ne renvoie JAMAIS sans réconciliation humaine)
 *
 * Règles :
 * - Un envoi n'est réclamé que par un seul processus à la fois (transaction `FOR UPDATE` + jeton de bail).
 * - `sending` dont le bail a expiré (processus mort en pleine transmission) devient `uncertain` : l'e-mail est peut-être
 *   parti. Le professionnel le constate et tranche depuis la console (envoyé / pas parti), avec une trace nominative.
 * - Un `failed` est repris au plus `EMAIL_SEND_MAX_ATTEMPTS` fois (échec certain seulement).
 * - La clé est stable et ne contient aucune donnée personnelle : `{purpose}:lead:{leadId}:{discriminant}` préfixée de
 *   l'espace. Pour Resend, elle est aussi transmise en en-tête `Idempotency-Key` (protection contre les doublons côté API).
 */
import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db/drizzle';
import { emailSends, type EmailSend, type EmailSendPurpose, type EmailSendStatus } from '@/lib/db/schema';
import { flagEnabled } from '@/lib/flags';
import { scrubPersonalData } from '@/lib/error-log';

type Db = PgDatabase<any, any>;

/** Durée du bail d'un envoi : au-delà, un processus encore en « sending » est réputé mort. */
export const EMAIL_SEND_LEASE_MS = 10 * 60 * 1000;
/** Reprises autorisées d'un échec certain avant de passer à « incertain » (à trancher par un humain). */
export const EMAIL_SEND_MAX_ATTEMPTS = 3;

/** Discriminant stable et anonyme d'un contenu (empreinte du corps, jamais le contenu). */
export function contentFingerprint(body: string): string {
  return createHash('sha256').update(body).digest('hex').slice(0, 16);
}

/**
 * Clé d'idempotence d'un envoi. `discriminator` doit être stable pour un même envoi logique :
 * - relance n : `relance-<n>` (compteur de relances + 1) ;
 * - réponse : empreinte du corps (`fp-<empreinte>`), ou l'identifiant du brouillon si connu.
 */
export function emailSendKey(input: { teamId: number; purpose: EmailSendPurpose; leadId: number; discriminator: string }): string {
  const clean = input.discriminator.replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 80);
  return `${input.teamId}:${input.purpose}:lead:${input.leadId}:${clean}`;
}

export type EmailClaim =
  | { kind: 'claimed'; send: EmailSend; token: string }
  | { kind: 'sent'; send: EmailSend }
  | { kind: 'busy'; send: EmailSend }
  | { kind: 'uncertain'; send: EmailSend }
  | { kind: 'exhausted'; send: EmailSend };

type ClaimInput = {
  teamId: number;
  leadId: number;
  idempotencyKey: string;
  purpose: EmailSendPurpose;
  draftMessageId?: number | null;
  subject: string | null;
  workerId: string;
  now?: Date;
};

/** Réclame l'envoi (ou renvoie l'état existant qui interdit un nouvel envoi). */
export async function claimEmailSend(database: Db, input: ClaimInput): Promise<EmailClaim> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const find = () => tx.select().from(emailSends)
      .where(and(eq(emailSends.teamId, input.teamId), eq(emailSends.idempotencyKey, input.idempotencyKey))).for('update');
    let [existing] = await find();
    if (!existing) {
      // Première fois : deux processus simultanés se disputent la ligne, l'index unique tranche (l'un échoue puis relit).
      try {
        await tx.insert(emailSends).values({
          teamId: input.teamId, leadId: input.leadId, idempotencyKey: input.idempotencyKey, purpose: input.purpose,
          draftMessageId: input.draftMessageId ?? null, subject: input.subject?.slice(0, 255) ?? null, status: 'pending',
        });
      } catch {
        // Course perdue : la ligne de l'autre processus existe maintenant.
      }
      [existing] = await find();
      if (!existing) throw new Error('Envoi d’e-mail : enregistrement impossible (nouvelle tentative).');
    }

    const token = `${input.workerId}-${randomUUID().slice(0, 8)}`;
    switch (existing.status) {
      case 'sent':
        return { kind: 'sent' as const, send: existing };
      case 'uncertain':
        return { kind: 'uncertain' as const, send: existing };
      case 'sending': {
        const leaseAlive = existing.claimedAt !== null && now.getTime() - existing.claimedAt.getTime() < EMAIL_SEND_LEASE_MS;
        if (leaseAlive) return { kind: 'busy' as const, send: existing };
        // Bail expiré : le processus qui envoyait est mort. L'e-mail est peut-être parti : réconciliation humaine obligatoire.
        const [updated] = await tx.update(emailSends).set({
          status: 'uncertain', lastError: 'Interruption pendant l’envoi (bail expiré) : vérifiez la boîte du couple.', updatedAt: now,
        }).where(eq(emailSends.id, existing.id)).returning();
        return { kind: 'uncertain' as const, send: updated ?? existing };
      }
      case 'failed': {
        if (existing.attempts >= EMAIL_SEND_MAX_ATTEMPTS) return { kind: 'exhausted' as const, send: existing };
        break;
      }
      case 'pending':
        break;
    }
    const [claimed] = await tx.update(emailSends).set({
      status: 'sending', attempts: existing.attempts + 1, claimedBy: token, claimedAt: now, updatedAt: now,
    }).where(eq(emailSends.id, existing.id)).returning();
    return { kind: 'claimed' as const, send: claimed!, token };
  }) as Promise<EmailClaim>;
}

/** Clôt l'envoi réclamé : `sent` (avec identifiant du fournisseur) ou `failed`/`uncertain` (avec la raison). */
export async function completeEmailSend(
  database: Db,
  input: { teamId: number; id: number; token: string; status: Extract<EmailSendStatus, 'sent' | 'failed' | 'uncertain'>; provider?: string | null; providerMessageId?: string | null; error?: string | null; now?: Date }
): Promise<boolean> {
  const now = input.now ?? new Date();
  const updated = await database.update(emailSends).set({
    status: input.status,
    provider: input.provider ?? null,
    providerMessageId: input.providerMessageId ?? null,
    lastError: input.error ? scrubPersonalData(input.error, 500) : null,
    sentAt: input.status === 'sent' ? now : null,
    updatedAt: now,
  }).where(and(eq(emailSends.teamId, input.teamId), eq(emailSends.id, input.id), eq(emailSends.claimedBy, input.token), eq(emailSends.status, 'sending')))
    .returning({ id: emailSends.id });
  return updated.length > 0;
}

/**
 * Décision humaine sur un envoi « incertain » : `sent` (l'e-mail est dans la boîte du couple) ou `failed` (il n'est
 * pas parti ; une nouvelle clé sera alors nécessaire pour réessayer, la même clé resterait bloquée).
 */
export async function reconcileEmailSend(
  database: Db,
  input: { teamId: number; id: number; userId: number; outcome: 'sent' | 'failed'; note?: string | null; now?: Date }
): Promise<boolean> {
  const now = input.now ?? new Date();
  const updated = await database.update(emailSends).set({
    status: input.outcome,
    reconciledAt: now, reconciledByUserId: input.userId,
    lastError: input.note ? scrubPersonalData(input.note, 500) : 'Tranché par le professionnel.',
    updatedAt: now,
    sentAt: input.outcome === 'sent' ? now : null,
  }).where(and(eq(emailSends.teamId, input.teamId), eq(emailSends.id, input.id), eq(emailSends.status, 'uncertain')))
    .returning({ id: emailSends.id });
  return updated.length > 0;
}

/** Envois à réconcilier (console d'exploitation), filtrés par espace. */
export async function listUncertainSends(database: Db = db, teamId?: number, limit = 50): Promise<EmailSend[]> {
  const where = teamId === undefined
    ? eq(emailSends.status, 'uncertain')
    : and(eq(emailSends.teamId, teamId), eq(emailSends.status, 'uncertain'));
  return database.select().from(emailSends).where(where).orderBy(desc(emailSends.updatedAt)).limit(Math.min(limit, 200));
}

export async function getEmailSend(database: Db = db, teamId: number, id: number): Promise<EmailSend | null> {
  const [row] = await database.select().from(emailSends).where(and(eq(emailSends.teamId, teamId), eq(emailSends.id, id))).limit(1);
  return row ?? null;
}

// ---------------------------------------------------------------------------------------------
// Envoi tracé
// ---------------------------------------------------------------------------------------------
export type ProviderSendResult = { ok: true; id: string | null } | { ok: false; error: string; certainty?: 'failed' | 'uncertain' };
export type ProviderSender = (args: { to: string; subject: string; text: string; fromName: string; replyTo?: string | null; idempotencyKey?: string }) => Promise<ProviderSendResult>;

export type TrackedSendInput = {
  teamId: number;
  leadId: number;
  idempotencyKey: string;
  purpose: EmailSendPurpose;
  draftMessageId?: number | null;
  to: string;
  subject: string;
  text: string;
  fromName: string;
  replyTo?: string | null;
  workerId?: string;
  now?: Date;
};

export type TrackedSendResult =
  | { ok: true; send: EmailSend | null; duplicate: boolean }
  | { ok: false; status: EmailSendStatus | 'busy' | 'exhausted' | 'not_configured'; error: string };

/**
 * Envoie un e-mail au plus une fois « logiquement ». Le fournisseur est injecté pour que les tests n'émettent
 * jamais de trafic réel. Flag `email.idempotent_send` désactivé : simple envoi (comportement historique, sans traçabilité).
 */
export async function sendTrackedEmail(database: Db, input: TrackedSendInput, send: ProviderSender, options: { idempotent?: boolean } = {}): Promise<TrackedSendResult> {
  const idempotent = options.idempotent ?? (await flagEnabled('email.idempotent_send', input.teamId, database));
  const workerId = input.workerId ?? `send-${process.pid}`;
  const now = input.now ?? new Date();
  if (!idempotent) {
    const result = await send({ to: input.to, subject: input.subject, text: input.text, fromName: input.fromName, replyTo: input.replyTo });
    return result.ok ? { ok: true, send: null, duplicate: false } : { ok: false, status: result.certainty ?? 'uncertain', error: result.error };
  }

  const claim = await claimEmailSend(database, {
    teamId: input.teamId, leadId: input.leadId, idempotencyKey: input.idempotencyKey, purpose: input.purpose,
    draftMessageId: input.draftMessageId, subject: input.subject, workerId, now,
  });
  switch (claim.kind) {
    case 'sent':
      return { ok: true, send: claim.send, duplicate: true };
    case 'uncertain':
      return { ok: false, status: 'uncertain', error: 'Un envoi précédent est incertain (le fournisseur n’a pas répondu) : vérifiez la boîte du couple avant de renvoyer.' };
    case 'busy':
      return { ok: false, status: 'busy', error: 'Cet e-mail est déjà en cours d’envoi.' };
    case 'exhausted':
      return { ok: false, status: 'exhausted', error: `L’e-mail a échoué ${claim.send.attempts} fois : renvoyez-le manuellement.` };
    case 'claimed': {
      const result = await send({ to: input.to, subject: input.subject, text: input.text, fromName: input.fromName, replyTo: input.replyTo, idempotencyKey: input.idempotencyKey });
      if (result.ok) {
        await completeEmailSend(database, { teamId: input.teamId, id: claim.send.id, token: claim.token, status: 'sent', provider: providerName(), providerMessageId: result.id, now: new Date() });
        const [closed] = await database.select().from(emailSends).where(eq(emailSends.id, claim.send.id)).limit(1);
        return { ok: true, send: closed ?? claim.send, duplicate: false };
      }
      const status = result.certainty ?? 'uncertain';
      await completeEmailSend(database, { teamId: input.teamId, id: claim.send.id, token: claim.token, status, provider: providerName(), error: result.error, now: new Date() });
      return { ok: false, status, error: result.error };
    }
  }
}

/** Nom du fournisseur actif (trace seulement ; ne révèle aucun secret). */
function providerName(): string | null {
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) return 'resend';
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail';
  if (process.env.BREVO_API_KEY && process.env.EMAIL_FROM) return 'brevo';
  return null;
}
