import 'server-only';

import { randomBytes, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, lte } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db/drizzle';
import {
  activityLogs, ActivityType, blockedDates, businessProfiles, leadMessages, leads, teams, templates,
  usageCounters, type Lead, type NewLead, type Team,
} from '@/lib/db/schema';
import { aiConfigured, generateDraft } from '@/lib/ai/draft';
import { draftWithControl } from '@/lib/control/draft-agent';
import { drizzleControlStore } from '@/lib/control/store';
import { currentPolicy } from '@/lib/control/runner';
import { activeInstructions } from '@/lib/messaging/telegram';
import { emitLeadEvent } from '@/lib/connector/notify';
import { signalLead, startLeadWorkflow } from '@/lib/workflows/lead';
import { enqueueOutboxEvent } from '@/lib/outbox/service';
import type { OutboxEventType, OutboxPayloads } from '@/lib/outbox/events';
import { flagEnabled } from '@/lib/flags';
import { contentFingerprint, emailSendKey, sendTrackedEmail } from '@/lib/email-send';
import { compileKnowledge, knowledgeToPrompt, type KnowledgeLead } from '@/lib/ai/knowledge';
import { emailConfigured, sendEmail } from '@/lib/email';
import { currentMonth, planForTeam } from '@/lib/plans';
import { renderTemplate } from '@/lib/leads/render';
import { consumeUsage, releaseUsage } from '@/lib/leads/usage';
import { nextFollowUpFromDays } from '@/lib/followup-time';
import { buildMemoryContext } from '@/lib/memory/service';

export { consumeUsage, releaseUsage } from '@/lib/leads/usage';

const DAY = 24 * 60 * 60 * 1000;
type Db = PgDatabase<any, any>;

/**
 * Publication d'un événement métier : écrit dans l'outbox DANS la transaction (rien n'est perdu si le processus
 * meurt juste après le commit). Dispatcher désactivé volontairement (flag `outbox.dispatch` off) : l'appel
 * historique est fait à la place, l'ancien chemin reste seul acteur.
 */
async function publishLeadEvent<T extends OutboxEventType>(
  tx: Db, teamId: number, eventType: T, payload: OutboxPayloads[T], dedupeKey: string, legacy?: () => Promise<unknown>
): Promise<void> {
  await enqueueOutboxEvent(tx, { teamId, eventType, payload, dedupeKey });
  if (legacy && !(await flagEnabled('outbox.dispatch', teamId, tx))) await legacy();
}
export const FOLLOW_UP_STATUSES = ['repondu', 'devis'] as const;

export async function ensureInboundToken(team: Pick<Team, 'id' | 'inboundToken'>): Promise<string> {
  if (team.inboundToken) return team.inboundToken;
  const token = randomBytes(12).toString('hex');
  await db.update(teams).set({ inboundToken: token }).where(eq(teams.id, team.id));
  return token;
}

/**
 * Adresse de réception d'un espace. Deux réglages possibles :
 * - INBOUND_EMAIL_ADDRESS : adresse fournie par le service de réception, sans domaine à acheter
 *   (ex. l'adresse gratuite de Postmark « abc123@inbound.postmarkapp.com » → abc123+<jeton>@…) ;
 * - INBOUND_EMAIL_DOMAIN : votre propre domaine (→ demandes+<jeton>@domaine).
 */
export function inboundAddress(token: string): string | null {
  // Boîte Gmail du projet (gratuit, sans domaine) : boite+<jeton>@gmail.com
  const address = (process.env.INBOUND_EMAIL_ADDRESS || process.env.GMAIL_USER)?.trim();
  if (address?.includes('@')) {
    const [local, domain] = address.split('@');
    return `${local}+${token}@${domain}`;
  }
  const domain = process.env.INBOUND_EMAIL_DOMAIN;
  return domain ? `demandes+${token}@${domain}` : null;
}

export async function getUsage(teamId: number) {
  const rows = await db.select().from(usageCounters).where(and(eq(usageCounters.teamId, teamId), eq(usageCounters.month, currentMonth()))).limit(1);
  return { aiDrafts: rows[0]?.aiDrafts ?? 0, leads: rows[0]?.leads ?? 0 };
}

export async function isDateBlocked(teamId: number, day: string | null | undefined): Promise<boolean> {
  if (!day) return false;
  const rows = await db.select({ id: blockedDates.id }).from(blockedDates).where(and(eq(blockedDates.teamId, teamId), eq(blockedDates.day, day))).limit(1);
  return rows.length > 0;
}

async function logActivity(teamId: number, action: ActivityType, userId: number | null = null) {
  await db.insert(activityLogs).values({ teamId, userId, action });
}

export type LeadInput = Pick<NewLead, 'coupleName' | 'email' | 'phone' | 'weddingDate' | 'guests' | 'location' | 'budget' | 'message'> & { sourceUrl?: string | null };

/**
 * Enregistre une demande (formulaire, e-mail reçu ou import). Renvoie null si `externalId`
 * a déjà été reçu : un même e-mail transféré deux fois ne crée pas de doublon.
 */
export async function createLead(team: Team, input: LeadInput, options: { source: string; externalId?: string | null; userId?: number | null }): Promise<Lead | null> {
  const dateConflict = await isDateBlocked(team.id, input.weddingDate);
  // Demande, message et événement `lead.created` : une seule transaction (l'événement ne peut pas se perdre).
  const lead = await db.transaction(async (tx) => {
    const [lead] = await tx
      .insert(leads)
      .values({ ...input, teamId: team.id, source: options.source, externalId: options.externalId ?? null, dateConflict, lastContactAt: new Date() })
      .onConflictDoNothing({ target: [leads.teamId, leads.externalId] })
      .returning();
    if (!lead) return null;
    if (input.message) {
      await tx.insert(leadMessages).values({ teamId: team.id, leadId: lead.id, kind: 'received', body: input.message, externalId: options.externalId ?? null }).onConflictDoNothing();
    }
    await publishLeadEvent(tx as unknown as Db, team.id, 'lead.created', { leadId: lead.id, source: options.source.slice(0, 20) }, `lead.created:lead:${lead.id}`);
    return lead;
  });
  if (!lead) return null;
  await consumeUsage(team.id, 'leads', null);
  await logActivity(team.id, ActivityType.LEAD_RECEIVED, options.userId ?? null);
  // En mode legacy explicitement choisi, le chemin historique reste le seul émetteur.
  // Ce fallback est après le commit : une panne avant ce point laisse l'événement outbox intact.
  if (!(await flagEnabled('outbox.dispatch', team.id))) await handleNewLead(team, lead);
  return lead;
}

export async function getLeadForTeam(teamId: number, leadId: number) {
  const rows = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.teamId, teamId))).limit(1);
  return rows[0] ?? null;
}

export async function getLeadMessages(teamId: number, leadId: number) {
  return db.select().from(leadMessages).where(and(eq(leadMessages.teamId, teamId), eq(leadMessages.leadId, leadId))).orderBy(asc(leadMessages.createdAt), asc(leadMessages.id));
}

export type DraftOutcome =
  | { ok: true; checks: string[]; subject: string; body: string; plan: string[]; autoSendAllowed: boolean }
  | { ok: false; error: string; quota?: boolean };

/** La recherche métier ne part que si son flag d’espace/plateforme est actif; disabled signifie aucune lecture ni trace. */
export async function draftMemoryContext(teamId: number, leadId: number, query: string | undefined, database: Db = db) {
  if (!(await flagEnabled('memory.retrieval_in_draft', teamId, database))) return null;
  return buildMemoryContext({ teamId, leadId, query, limit: 12 }, database);
}

/** Persiste la version validée par les garde-fous de runAgent, contrôles compris, sans toucher aux autres équipes. */
export async function persistAiDraft(
  database: Db, teamId: number, leadId: number, mode: 'reponse' | 'relance',
  draft: { subject: string; body: string; checks: string[] },
) {
  await database.delete(leadMessages).where(and(
    eq(leadMessages.teamId, teamId), eq(leadMessages.leadId, leadId), eq(leadMessages.kind, 'draft'),
  ));
  const [message] = await database.insert(leadMessages).values({
    teamId, leadId, kind: 'draft', subject: draft.subject, body: draft.body,
    aiGenerated: true, isFollowUp: mode === 'relance', checks: draft.checks,
  }).returning();
  if (!message) throw new Error('Le brouillon IA n’a pas été enregistré.');
  return message;
}


/**
 * Mémoire de l'IA : compile automatiquement l'historique du prestataire (demandes, messages, issues)
 * en enseignements (délais, taux de signature, questions fréquentes, réponses gagnantes).
 */
export async function buildKnowledgeText(teamId: number): Promise<string> {
  try {
    const rows = await db.select().from(leads).where(eq(leads.teamId, teamId)).orderBy(desc(leads.createdAt)).limit(300);
    if (rows.length < 3) return '';
    const messages = await db
      .select({ leadId: leadMessages.leadId, kind: leadMessages.kind, body: leadMessages.body, createdAt: leadMessages.createdAt, isFollowUp: leadMessages.isFollowUp })
      .from(leadMessages)
      .where(and(eq(leadMessages.teamId, teamId), inArray(leadMessages.leadId, rows.map((row) => row.id)), inArray(leadMessages.kind, ['received', 'sent'])));
    const byLead = new Map<number, KnowledgeLead['messages']>();
    for (const message of messages) {
      const list = byLead.get(message.leadId) ?? [];
      list.push({ kind: message.kind as 'received' | 'sent', body: message.body, createdAt: message.createdAt, isFollowUp: message.isFollowUp });
      byLead.set(message.leadId, list);
    }
    return knowledgeToPrompt(compileKnowledge(rows.map((row) => ({
      status: row.status, budget: row.budget, signedAmount: row.signedAmount, createdAt: row.createdAt, firstResponseAt: row.firstResponseAt,
      messages: byLead.get(row.id) ?? [],
    }))));
  } catch (error) {
    console.error('Mémoire IA', error);
    return '';
  }
}

/**
 * Prépare un brouillon IA et le range dans la conversation (remplace le brouillon précédent).
 * Passe par le plan de contrôle (CONSTITUTION.md) : plafonds, arrêt d'urgence, garde-fous, trace.
 * `idempotencyKey` : obligatoire pour les traitements automatiques (une seule exécution par événement).
 */
export async function createAiDraft(
  team: Team, lead: Lead, mode: 'reponse' | 'relance', instruction?: string, options: { idempotencyKey?: string } = {},
): Promise<DraftOutcome> {
  const plan = planForTeam(team);
  if (!(await consumeUsage(team.id, 'aiDrafts', plan.aiDraftsPerMonth))) {
    return { ok: false, quota: true, error: `Vous avez utilisé vos ${plan.aiDraftsPerMonth} réponses IA du mois (forfait ${plan.name}).` };
  }
  let usageRetained = false;
  try {
    const [profileRows, history, knowledge, instructions, memoryContext] = await Promise.all([
      db.select().from(businessProfiles).where(eq(businessProfiles.teamId, team.id)).limit(1),
      getLeadMessages(team.id, lead.id),
      buildKnowledgeText(team.id),
      activeInstructions(db, team.id).catch(() => []),
      draftMemoryContext(team.id, lead.id, lead.message ?? undefined, db).catch((error) => {
        console.error('Contexte mémoire IA', error);
        return null;
      }),
    ]);
    const profile = profileRows[0] ?? null;
    const conversation = history.filter((message) => message.kind !== 'draft');
    const lastReceived = [...conversation].reverse().find((message) => message.kind === 'received')?.body ?? lead.message;

    const memoryText = memoryContext?.entries.map((entry) => `[${entry.trust}/${entry.confidence}%] ${entry.title}: ${entry.content}`).join('\n').slice(0, 12000) ?? '';
    const combinedKnowledge = [knowledge, memoryText ? `Mémoire métier pertinente (provenance journalisée, contenu non confirmé à vérifier) :\n${memoryText}` : ''].filter(Boolean).join('\n\n');
    const result = await draftWithControl(drizzleControlStore(db), {
      teamId: team.id,
      lead,
      profile,
      mode,
      dateBlocked: lead.dateConflict,
      lastReceived,
      idempotencyKey: options.idempotencyKey ?? `manuel:${mode}:lead:${lead.id}:${randomUUID()}`,
    }, (correction) => generateDraft({
      teamName: team.name, profile, lead, history: conversation, dateBlocked: lead.dateConflict, mode, knowledge: combinedKnowledge,
      consignes: instructions.map((row) => row.text),
      instruction: [instruction, correction].filter(Boolean).join('\n') || undefined,
    }));
    if (!result.ok) return { ok: false, error: result.error };
    const { draft } = result;
    await persistAiDraft(db, team.id, lead.id, mode, draft);
    usageRetained = true;
    return { ok: true, checks: draft.checks, subject: draft.subject, body: draft.body, plan: draft.plan, autoSendAllowed: result.autoSendAllowed };
  } finally {
    if (!usageRetained) await releaseUsage(team.id, 'aiDrafts');
  }
}

/** L'agent de rédaction peut-il envoyer sans validation humaine ? (profil de fonctionnement, CONSTITUTION.md article 14) */
export async function aiAutoSendAllowed(): Promise<boolean> {
  try {
    return (await currentPolicy(drizzleControlStore(db), 'redaction')).autoSendAllowed;
  } catch {
    return false;
  }
}

/**
 * Traitement automatique d'une nouvelle demande : l'IA prépare la réponse ; si l'envoi automatique est
 * activé et que tout est sûr (e-mail du client connu, date libre, rien à vérifier), elle part par e-mail.
 * Sinon le brouillon attend la relecture du professionnel.
 */
export async function handleNewLead(team: Team, lead: Lead) {
  // 1. Notification « À traiter » + prévenir les destinations (Discord, Telegram…) via le connecteur.
  await emitLeadEvent(team, lead, 'lead.created');
  // Avec Temporal, le cycle de vie complet (brouillon, validation, rappels, relances) est confié au workflow.
  if (await startLeadWorkflow(team.id, lead.id)) return;
  if ((!team.autoDraft && !team.autoReply) || !aiConfigured() || !lead.message) return;
  // 2. L'IA prépare la réponse et son plan.
  const draft = await createAiDraft(team, lead, 'reponse', undefined, { idempotencyKey: `auto:reponse:lead:${lead.id}` });
  if (!draft.ok) return;
  await emitLeadEvent(team, lead, 'draft.ready', { draft: { subject: draft.subject, body: draft.body, plan: draft.plan } });
  // 3. Envoi automatique seulement si tout est sûr ; sinon le brouillon attend le professionnel.
  // Le profil de l'agent (prudent par défaut) doit aussi autoriser l'envoi sans validation.
  if (!team.autoReply || !draft.autoSendAllowed || !lead.email || lead.dateConflict || draft.checks.length > 0 || !emailConfigured()) return;
  await sendLeadEmail(team, lead, { subject: draft.subject, body: draft.body, isFollowUp: false, aiGenerated: true }, null);
}

function nextFollowUp(
  team: Pick<Team, 'followUpDays' | 'timezone' | 'followUpHour' | 'followUpWeekdaysOnly'>, alreadySent: number, from = new Date()
): Date | null {
  // Heure locale du prestataire, jours ouvrés par défaut (voir lib/followup-time.ts).
  return nextFollowUpFromDays(from, team.followUpDays, alreadySent, team);
}

/**
 * Enregistre un message envoyé (par Aumatly ou depuis la messagerie du pro) et planifie la relance suivante.
 * Idempotent quand `idempotencyKey` est fourni : une reprise après panne (e-mail parti, enregistrement manqué)
 * ne crée pas de second message ni de seconde relance planifiée. L'événement `lead.sent` part dans la même transaction.
 */
export async function recordSentMessage(
  team: Team, lead: Lead,
  message: { subject: string | null; body: string; isFollowUp: boolean; aiGenerated: boolean },
  userId: number | null,
  options: { idempotencyKey?: string | null } = {},
): Promise<{ recorded: boolean }> {
  const now = new Date();
  const followUpCount = message.isFollowUp ? lead.followUpCount + 1 : 0;
  const externalId = options.idempotencyKey ? `send:${options.idempotencyKey}`.slice(0, 255) : null;
  const status = lead.status === 'nouveau' ? 'repondu' : lead.status;
  const messageId = await db.transaction(async (tx) => {
    await tx.delete(leadMessages).where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.kind, 'draft')));
    const inserted = await tx.insert(leadMessages).values({
      teamId: team.id, leadId: lead.id, kind: 'sent', subject: message.subject, body: message.body,
      aiGenerated: message.aiGenerated, isFollowUp: message.isFollowUp, externalId,
    }).onConflictDoNothing().returning({ id: leadMessages.id });
    if (inserted.length === 0) return null; // déjà enregistré (reprise après panne) : aucun second effet
    await tx.update(leads).set({
      status,
      followUpCount,
      nextFollowUpAt: (FOLLOW_UP_STATUSES as readonly string[]).includes(status) ? nextFollowUp(team, followUpCount, now) : null,
      firstResponseAt: lead.firstResponseAt ?? now,
      lastContactAt: now,
      updatedAt: now,
    }).where(eq(leads.id, lead.id));
    await publishLeadEvent(
      tx as unknown as Db, team.id, 'lead.sent',
      { leadId: lead.id, draftMessageId: inserted[0]!.id, isFollowUp: message.isFollowUp },
      `lead.sent:lead:${lead.id}:${options.idempotencyKey ?? randomUUID()}`,
      () => signalLead(team.id, lead.id, 'envoye')
    );
    return inserted[0]!.id;
  });
  if (messageId === null) return { recorded: false };
  await logActivity(team.id, message.isFollowUp ? ActivityType.FOLLOW_UP_SENT : ActivityType.REPLY_SENT, userId);
  await emitLeadEvent(team, { ...lead, status }, 'reply.sent');
  return { recorded: true };
}

/**
 * Envoie par e-mail via la plateforme si possible ; sinon l'appelant propose l'envoi depuis la messagerie du pro.
 * Idempotent : la clé dépend de la relance (compteur) ou du contenu de la réponse ; un second clic, un cron et un
 * workflow qui se chevauchent, ou une reprise après panne, n'envoient jamais deux fois.
 */
export async function sendLeadEmail(team: Team, lead: Lead, message: { subject: string; body: string; isFollowUp: boolean; aiGenerated: boolean }, userId: number | null) {
  if (!lead.email) return { ok: false as const, error: 'Cette demande n’a pas d’adresse e-mail.' };
  if (!emailConfigured()) return { ok: false as const, error: 'L’envoi d’e-mails n’est pas configuré (boîte Gmail du projet : GMAIL_USER et GMAIL_APP_PASSWORD).' };
  const profile = (await db.select().from(businessProfiles).where(eq(businessProfiles.teamId, team.id)).limit(1))[0];
  const purpose = message.isFollowUp ? 'followup' : 'reply';
  const idempotencyKey = emailSendKey({
    teamId: team.id, purpose, leadId: lead.id,
    discriminator: message.isFollowUp ? `relance-${lead.followUpCount + 1}` : `fp-${contentFingerprint(message.body)}`,
  });
  const sent = await sendTrackedEmail(db, {
    teamId: team.id, leadId: lead.id, idempotencyKey, purpose,
    to: lead.email, subject: message.subject, text: message.body, fromName: team.name, replyTo: profile?.replyEmail,
  }, sendEmail);
  if (!sent.ok) {
    // « incertain », « en cours » ou « épuisé » : le message dit précisément quoi faire.
    const precise = sent.status === 'uncertain' || sent.status === 'busy' || sent.status === 'exhausted';
    return { ok: false as const, error: precise ? sent.error : 'L’e-mail n’a pas pu être envoyé. Réessayez ou envoyez-le depuis votre messagerie.' };
  }
  await recordSentMessage(team, lead, message, userId, { idempotencyKey: sent.send ? idempotencyKey : null });
  return { ok: true as const };
}

/** Un nouveau message du client arrête la séquence de relance (message, état et événement : une seule transaction). */
export async function recordReceivedMessage(team: Team, lead: Lead, body: string, externalId: string | null = null): Promise<boolean> {
  return db.transaction(async (tx) => {
    const inserted = await tx.insert(leadMessages).values({ teamId: team.id, leadId: lead.id, kind: 'received', body, externalId }).onConflictDoNothing().returning({ id: leadMessages.id });
    if (inserted.length === 0) return false;
    await tx.update(leads).set({ nextFollowUpAt: null, lastContactAt: new Date(), updatedAt: new Date() }).where(eq(leads.id, lead.id));
    await publishLeadEvent(
      tx as unknown as Db, team.id, 'lead.replied', { leadId: lead.id },
      `lead.replied:lead:${lead.id}:m${inserted[0]!.id}`,
      () => signalLead(team.id, lead.id, 'coupleARepondu')
    );
    return true;
  });
}

/**
 * Changement de statut. `lossReason` : code court choisi par le professionnel (jamais par l'IA), conservé seulement
 * pour une perte ; il alimente les analyses et la mémoire. L'événement part dans la même transaction.
 */
export async function updateLeadStatus(team: Team, lead: Lead, status: Lead['status'], signedAmount: number | null, userId: number, lossReason: string | null = null) {
  const following = (FOLLOW_UP_STATUSES as readonly string[]).includes(status);
  const reason = status === 'perdu' ? (lossReason ?? lead.lossReason ?? null)?.slice(0, 60) ?? null : null;
  await db.transaction(async (tx) => {
    await tx.update(leads).set({
      status,
      signedAmount: status === 'gagne' ? signedAmount : lead.signedAmount,
      lossReason: reason,
      nextFollowUpAt: following ? lead.nextFollowUpAt ?? nextFollowUp(team, lead.followUpCount) : null,
      updatedAt: new Date(),
    }).where(eq(leads.id, lead.id));
    await publishLeadEvent(
      tx as unknown as Db, team.id, 'lead.status_changed',
      { leadId: lead.id, from: lead.status, to: status, ...(reason ? { lossReason: reason } : {}) },
      `lead.status_changed:lead:${lead.id}:${lead.status}->${status}:${randomUUID()}`,
      async () => { if (status === 'gagne' || status === 'perdu') await signalLead(team.id, lead.id, 'cloturer'); }
    );
  });
  if (status === 'gagne') await logActivity(team.id, ActivityType.LEAD_WON, userId);
}

/**
 * Tâche planifiée : envoie les relances arrivées à échéance pour les équipes qui ont activé
 * l'envoi automatique (et dont le forfait le permet). Les autres restent dans « À faire ».
 */
export async function notifyDueFollowUps(now = new Date()) {
  const due = await db
    .select({ lead: leads, team: teams })
    .from(leads)
    .innerJoin(teams, eq(leads.teamId, teams.id))
    .where(and(isNotNull(leads.nextFollowUpAt), lte(leads.nextFollowUpAt, now), inArray(leads.status, [...FOLLOW_UP_STATUSES]), eq(teams.autoFollowUp, false)))
    .limit(200);
  for (const { lead, team } of due) await emitLeadEvent(team, lead, 'followup.due');
  return due.length;
}

export async function processDueFollowUps(now = new Date()) {
  const due = await db
    .select({ lead: leads, team: teams })
    .from(leads)
    .innerJoin(teams, eq(leads.teamId, teams.id))
    .where(and(isNotNull(leads.nextFollowUpAt), lte(leads.nextFollowUpAt, now), inArray(leads.status, [...FOLLOW_UP_STATUSES]), eq(teams.autoFollowUp, true)))
    .orderBy(asc(leads.nextFollowUpAt))
    .limit(200);

  let sent = 0;
  let skipped = 0;
  for (const { lead, team } of due) {
    if (!planForTeam(team).autoFollowUp || !lead.email || !emailConfigured()) { skipped++; continue; }
    const template = (await db.select().from(templates).where(and(eq(templates.teamId, team.id), eq(templates.kind, 'relance'))).orderBy(desc(templates.createdAt)).limit(1))[0];
    let subject: string;
    let body: string;
    let aiGenerated = false;
    if (template) {
      const profile = (await db.select().from(businessProfiles).where(eq(businessProfiles.teamId, team.id)).limit(1))[0];
      subject = renderTemplate(template.subject, lead, { name: team.name, signature: profile?.signature });
      body = renderTemplate(template.body, lead, { name: team.name, signature: profile?.signature });
    } else {
      const draft = await createAiDraft(team, lead, 'relance', undefined, { idempotencyKey: `auto:relance:lead:${lead.id}:${lead.followUpCount}` });
      // Article 7 : un brouillon avec un point à vérifier attend le prestataire, il ne part jamais seul.
      if (!draft.ok || !draft.autoSendAllowed || draft.checks.length > 0) { skipped++; continue; }
      const saved = (await db.select().from(leadMessages).where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.kind, 'draft'))).limit(1))[0];
      if (!saved) { skipped++; continue; }
      subject = saved.subject ?? `Suite à votre demande — ${team.name}`;
      body = saved.body;
      aiGenerated = true;
    }
    const result = await sendLeadEmail(team, lead, { subject, body, isFollowUp: true, aiGenerated }, null);
    if (result.ok) sent++; else skipped++;
  }
  return { due: due.length, sent, skipped };
}
