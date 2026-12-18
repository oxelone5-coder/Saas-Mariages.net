/**
 * Lecture et tri de la boîte Gmail d'un prestataire, après SA connexion Google.
 * Idempotent : chaque message est enregistré une seule fois (team_id + identifiant Gmail) ; rejouer une
 * synchronisation interrompue ne crée ni demande en double ni libellé en double.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { destinations, leads, mailItems, mailboxScanItems, mailboxSyncs, teams, type MailCategory } from '@/lib/db/schema';
import { decryptSecret } from '@/lib/google/crypto';
import { googleServicesOf, isOAuthGoogle } from '@/lib/google/destination';
import { parseLeadEmail } from '@/lib/leads/parse-email';
import { GmailAuthError, accessTokenFor, gmailClient, type GmailClient, type GmailMessage } from './gmail-api';
import { LABELS, triageEmail, type AiClassifier } from './triage';

type Db = PgDatabase<any, any>;

/** Ce que la synchronisation déclenche dans le reste d'Aumatly (création de la demande, brouillon…). */
export type MailHandlers = {
  /** Nouvelle demande ou réponse d'un client : renvoie la demande concernée. */
  ingest(teamId: number, message: GmailMessage, category: 'demande' | 'couple'): Promise<{ leadId: number | null }>;
};

export type SyncDeps = {
  fetch?: typeof fetch;
  classify: (teamId: number) => AiClassifier | null;
  handlers: MailHandlers;
  credentials: { clientId: string; clientSecret: string } | null;
  secret?: string;
  /** Première lecture : jusqu'où remonter, et combien de messages au plus. */
  initialQuery?: string;
  initialMax?: number;
  now?: () => Date;
  /** Policy centrale: L0 propose, L1 autorise le classement réversible et l'ingestion. */
  canApply?: (teamId: number) => Promise<boolean>;
};

export type SyncStats = {
  status: 'operationnelle' | 'a_reconnecter' | 'erreur' | 'non_connecte';
  read: number;
  sorted: Partial<Record<MailCategory, number>>;
  leads: number;
  skipped: number;
  initialScanPending: boolean;
  /** En cas d'échec : l'étape et la raison, telles qu'affichées dans Connexions. */
  error?: string;
  /** Un autre passage trie déjà cette boîte : celui-ci s'est retiré sans rien lire (ce n'est pas une panne). */
  busy?: true;
};

/**
 * Durée maximale d'un passage. Au-delà, le verrou est considéré comme abandonné (processus arrêté en plein tri)
 * et un autre passage peut reprendre la boîte.
 */
const LEASE_MS = 15 * 60_000;

/** Étapes d'une synchronisation : un échec dit où il s'est produit. */
const STEPS = {
  jeton: 'Jeton Google',
  libelles: 'Libellés Gmail',
  liste: 'Liste des e-mails',
  historique: 'Nouveaux e-mails',
  message: 'Lecture d’un e-mail',
  tri: 'Tri d’un e-mail',
  demande: 'Création de la demande',
  enregistrement: 'Enregistrement du tri',
  libelle: 'Pose du libellé',
} as const;
type SyncStep = keyof typeof STEPS;

/**
 * Raison lisible d'une erreur. Drizzle et le fetch de Node rangent la vraie raison dans `cause` (contrainte refusée
 * par la base, connexion coupée…) : on la garde, avec son code, sans la requête ni ses valeurs.
 */
export function errorCause(error: unknown): string {
  if (!(error instanceof Error)) return 'erreur inconnue';
  const cause = (error as { cause?: unknown }).cause;
  const source = cause instanceof Error ? cause : error;
  const code = (source as { code?: unknown }).code;
  return typeof code === 'string' && code && !source.message.includes(code) ? `${source.message} (${code})` : source.message;
}

/** Destinations Google d'une équipe qui ont accordé Gmail. */
export async function gmailDestinations(db: Db, teamId?: number) {
  const rows = await db.select().from(destinations).where(teamId ? and(eq(destinations.kind, 'google'), eq(destinations.teamId, teamId)) : eq(destinations.kind, 'google'));
  return rows.filter((row: any) => row.enabled && isOAuthGoogle(row.kind, row.config) && googleServicesOf(row.config).includes('gmail'));
}

async function ensureLabels(client: GmailClient, known: Partial<Record<MailCategory, string>>) {
  const out = { ...known };
  const missing = (Object.keys(LABELS) as MailCategory[]).filter((c) => !out[c]);
  if (missing.length === 0) return out;
  const existing = new Map((await client.labels()).map((l) => [l.name, l.id]));
  for (const category of missing) {
    const name = LABELS[category];
    out[category] = existing.get(name) ?? (await client.createLabel(name)).id;
  }
  return out;
}

/** Requalification explicite par une personne: les labels Gmail sont remplacés avant la validation persistée. */
export async function requalifyMailItem(
  db: Db, teamId: number, mailItemId: number, category: MailCategory,
  credentials: { clientId: string; clientSecret: string } | null, secret?: string, fetchFn: typeof fetch = fetch,
): Promise<{ error?: string }> {
  if (!(Object.keys(LABELS) as string[]).includes(category)) return { error: 'Catégorie invalide.' };
  if (!credentials) return { error: 'Identifiants Google du serveur absents.' };
  const [item] = await db.select().from(mailItems).where(and(eq(mailItems.id, mailItemId), eq(mailItems.teamId, teamId))).limit(1);
  if (!item) return { error: 'E-mail introuvable.' };
  const [destination] = item.destinationId ? await db.select().from(destinations).where(and(eq(destinations.id, item.destinationId), eq(destinations.teamId, teamId))).limit(1) : [];
  const config = destination?.config as Record<string, string> | undefined;
  const refreshToken = config?.refreshTokenEnc ? decryptSecret(config.refreshTokenEnc, secret) : null;
  if (!destination || !config || !isOAuthGoogle(destination.kind, config) || !googleServicesOf(config).includes('gmail') || !refreshToken) {
    return { error: 'La boîte Gmail de cet e-mail doit être reconnectée avant de modifier son libellé.' };
  }
  try {
    const client = gmailClient(await accessTokenFor({ refreshToken, ...credentials }, fetchFn), fetchFn);
    const existing = await client.labels();
    const targetName = LABELS[category];
    const target = existing.find((label) => label.name === targetName) ?? await client.createLabel(targetName);
    const remove = existing.filter((label) => label.name.startsWith('Aumatly/') && label.id !== target.id).map((label) => label.id);
    await client.replaceLabels(item.gmailId, remove, [target.id]);
    await db.update(mailItems).set({ category, decidedBy: 'utilisateur', reason: 'Catégorie confirmée manuellement', labeled: true })
      .where(and(eq(mailItems.id, mailItemId), eq(mailItems.teamId, teamId)));
    return {};
  } catch (error) {
    return { error: errorCause(error).slice(0, 200) };
  }
}

export async function syncMailbox(db: Db, teamId: number, destinationId: number, deps: SyncDeps): Promise<SyncStats> {
  const stats: SyncStats = { status: 'operationnelle', read: 0, sorted: {}, leads: 0, skipped: 0, initialScanPending: false };
  const now = deps.now ?? (() => new Date());
  // Filtre team_id systématique : une équipe ne peut jamais lire la boîte d'une autre.
  const [destination] = await db.select().from(destinations).where(and(eq(destinations.id, destinationId), eq(destinations.teamId, teamId))).limit(1);
  if (!destination || !isOAuthGoogle(destination.kind, destination.config) || !googleServicesOf(destination.config).includes('gmail')) {
    return { ...stats, status: 'non_connecte' };
  }
  const config = destination.config as Record<string, string>;

  const initialScanMode = config.gmailHistory === 'all' ? 'all' : 'recent';
  let [sync] = await db.select().from(mailboxSyncs).where(and(eq(mailboxSyncs.destinationId, destinationId), eq(mailboxSyncs.teamId, teamId))).limit(1);
  if (!sync) {
    [sync] = await db.insert(mailboxSyncs).values({
      teamId,
      destinationId,
      email: config.email ?? '',
      initialScanMode,
      initialScanPhase: initialScanMode === 'all' ? 'listing' : 'complete',
    }).onConflictDoNothing().returning();
    [sync] = sync ? [sync] : await db.select().from(mailboxSyncs)
      .where(and(eq(mailboxSyncs.destinationId, destinationId), eq(mailboxSyncs.teamId, teamId))).limit(1);
  }
  if (!sync) throw new Error('Impossible de préparer le suivi Gmail de cette équipe.');

  // Une seule synchronisation à la fois par boîte : Temporal, la relève programmée, la tâche de fond et le bouton
  // « Analyser » peuvent se croiser. Le second passage se retire au lieu de relire et de retrier les mêmes messages.
  const lockToken = randomUUID();
  const [lease] = await db.update(mailboxSyncs)
    .set({ lockedUntil: new Date(Date.now() + LEASE_MS), lockToken })
    .where(and(
      eq(mailboxSyncs.id, sync.id), eq(mailboxSyncs.teamId, teamId),
      or(isNull(mailboxSyncs.lockedUntil), lt(mailboxSyncs.lockedUntil, new Date())),
    ))
    .returning({ id: mailboxSyncs.id });
  if (!lease) return { ...stats, busy: true };
  try {
    return await syncLocked(db, teamId, destinationId, deps, config, sync, stats, initialScanMode, now);
  } finally {
    await db.update(mailboxSyncs).set({ lockedUntil: null, lockToken: null })
      .where(and(eq(mailboxSyncs.id, sync.id), eq(mailboxSyncs.lockToken, lockToken)))
      .catch((error: unknown) => console.error('Verrou du tri Gmail non rendu (il expirera seul)', errorCause(error)));
  }
}

type MailboxSync = typeof mailboxSyncs.$inferSelect;

async function syncLocked(
  db: Db, teamId: number, destinationId: number, deps: SyncDeps, config: Record<string, string>,
  sync: MailboxSync, stats: SyncStats, initialScanMode: 'recent' | 'all', now: () => Date,
): Promise<SyncStats> {
  if (sync.initialScanMode !== initialScanMode) {
    await db.delete(mailboxScanItems).where(and(
      eq(mailboxScanItems.destinationId, destinationId),
      eq(mailboxScanItems.teamId, teamId),
    ));
    const [updated] = await db.update(mailboxSyncs).set({
      initialScanMode,
      initialScanPhase: initialScanMode === 'all' ? 'listing' : 'complete',
      initialPageToken: null,
      initialPage: 0,
      historyId: null,
    }).where(and(eq(mailboxSyncs.id, sync.id), eq(mailboxSyncs.teamId, teamId))).returning();
    if (!updated) throw new Error('Le suivi Gmail a changé pendant la préparation du scan.');
    sync = updated;
  }

  // Le drapeau « à reconnecter » est posé ou retiré par une opération JSON atomique : une reconnexion faite
  // pendant la synchronisation (nouveau jeton) n'est jamais écrasée par la configuration lue au départ.
  const whereDestination = and(eq(destinations.id, destinationId), eq(destinations.teamId, teamId));
  const fail = async (status: 'a_reconnecter' | 'erreur', message: string) => {
    const error = message.slice(0, 200);
    await db.update(mailboxSyncs).set({ status, lastError: error, lastSyncAt: now() }).where(eq(mailboxSyncs.id, sync.id));
    if (status === 'a_reconnecter') {
      await db.update(destinations).set({ config: sql`${destinations.config} || '{"reconnect":"true"}'::jsonb` }).where(whereDestination);
    }
    return { ...stats, status, error };
  };

  // Identifiants Google absents côté serveur (.env incomplet) : ce n'est pas au prestataire de reconnecter son compte.
  if (!deps.credentials) return fail('erreur', 'Identifiants Google du serveur absents : lancez « npm run connexions ».');
  const refreshToken = config.refreshTokenEnc ? decryptSecret(config.refreshTokenEnc, deps.secret) : null;
  if (!refreshToken) return fail('a_reconnecter', 'Autorisation Google illisible : reconnectez Google.');

  let scanQueueRows: { id: number; gmailId: string }[] = [];
  let historyId = sync.historyId;
  let step: SyncStep = 'jeton';
  try {
    const client = gmailClient(await accessTokenFor({ refreshToken, ...deps.credentials }, deps.fetch), deps.fetch);
    step = 'libelles';
    const labels = await ensureLabels(client, sync.labels ?? {});
    // Gmail a répondu avec ce jeton : la boîte est de nouveau lisible, le badge « À reconnecter » disparaît.
    if (config.reconnect === 'true') {
      await db.update(destinations).set({ config: sql`${destinations.config} - 'reconnect'` }).where(whereDestination);
    }

    if (sync.initialScanMode === 'all' && sync.initialScanPhase === 'listing') {
      step = 'liste';
      historyId ??= (await client.profile()).historyId;
      const page = await client.listPage('in:inbox', 100, sync.initialPageToken ?? undefined);
      if (page.ids.length) {
        await db.insert(mailboxScanItems).values(page.ids.map((gmailId, position) => ({
          teamId, destinationId, gmailId, page: sync.initialPage, position,
        }))).onConflictDoNothing();
      }
      const [updated] = await db.update(mailboxSyncs).set({
        initialScanPhase: page.nextPageToken ? 'listing' : 'processing',
        initialPageToken: page.nextPageToken,
        initialPage: sync.initialPage + 1,
        historyId,
        labels,
        status: 'operationnelle',
        lastError: null,
        lastSyncAt: now(),
      }).where(and(eq(mailboxSyncs.id, sync.id), eq(mailboxSyncs.teamId, teamId))).returning();
      if (!updated) throw new Error('Le point de reprise du scan Gmail n’a pas pu être enregistré.');
      sync = updated;
      if (sync.initialScanPhase === 'listing') {
        return { ...stats, initialScanPending: true };
      }
    }

    step = 'historique';
    if (sync.initialScanMode === 'all' && sync.initialScanPhase === 'processing') {
      scanQueueRows = await db.select({ id: mailboxScanItems.id, gmailId: mailboxScanItems.gmailId })
        .from(mailboxScanItems)
        .where(and(eq(mailboxScanItems.teamId, teamId), eq(mailboxScanItems.destinationId, destinationId)))
        .orderBy(desc(mailboxScanItems.page), desc(mailboxScanItems.position))
        .limit(25);
    }

    // Un scan complet passe par la file persistée ; sinon, on suit l'historique Gmail ou le premier lot récent.
    let ids: string[];
    if (scanQueueRows.length) {
      ids = scanQueueRows.map((row) => row.gmailId);
    } else if (sync.initialScanMode === 'all' && sync.initialScanPhase === 'processing') {
      const [updated] = await db.update(mailboxSyncs).set({ initialScanPhase: 'complete' })
        .where(and(eq(mailboxSyncs.id, sync.id), eq(mailboxSyncs.teamId, teamId))).returning();
      if (!updated) throw new Error('Le scan initial Gmail n’a pas pu être clôturé.');
      sync = updated;
      const fromHistory = historyId ? await client.history(historyId) : null;
      if (fromHistory) { ids = fromHistory.ids; historyId = fromHistory.historyId; }
      else ids = [];
    } else {
      const fromHistory = historyId ? await client.history(historyId) : null;
      if (fromHistory) { ids = fromHistory.ids; historyId = fromHistory.historyId; }
      else {
        const profile = await client.profile();
        ids = await client.list(deps.initialQuery ?? 'in:inbox newer_than:14d', deps.initialMax ?? 100);
        historyId = profile.historyId;
      }
    }

    // Les propositions non appliquées (L0) et les labels ratés restent dans la file jusqu'à validation/autonomie autorisée.
    const pending = await db.select({ id: mailItems.gmailId }).from(mailItems).where(and(
      eq(mailItems.teamId, teamId), eq(mailItems.destinationId, destinationId), eq(mailItems.labeled, false),
    ));
    ids = [...new Set([...ids, ...pending.map((row: { id: string }) => row.id)])];
    const done = new Map<string, { itemId: number; category: MailCategory; labeled: boolean; leadId: number | null; reason: string | null }>();
    if (ids.length) {
      const processed = await db.select({
        id: mailItems.gmailId, itemId: mailItems.id, category: mailItems.category, labeled: mailItems.labeled, leadId: mailItems.leadId, reason: mailItems.reason,
      }).from(mailItems).where(and(eq(mailItems.teamId, teamId), eq(mailItems.destinationId, destinationId), inArray(mailItems.gmailId, ids)));
      for (const row of processed) done.set(row.id, { itemId: row.itemId, category: row.category, labeled: row.labeled, leadId: row.leadId, reason: row.reason });
    }
    const known = new Set<string>((await db.select({ email: leads.email }).from(leads).where(and(eq(leads.teamId, teamId), isNotNull(leads.email))))
      .map((r: { email: string | null }) => (r.email ?? '').toLowerCase()));
    const classify = deps.classify(teamId);
    // Fail closed if the policy store is unavailable. No parallel permission logic: use the same AGENT_DEFINITIONS/currentPolicy as runAgent.
    const canApply = deps.canApply ? await deps.canApply(teamId) : true;
    const [team] = await db.select({ leadSenders: teams.leadSenders }).from(teams).where(eq(teams.id, teamId)).limit(1);
    const leadSenders: string[] = team?.leadSenders ?? [];

    // Du plus ancien au plus récent : une réponse arrive après la demande qu'elle suit.
    for (const id of (scanQueueRows.length ? ids : [...ids].reverse())) {
      const processed = done.get(id);
      if (processed) {
        if (!processed.labeled && canApply) {
          if (!processed.leadId && processed.reason?.startsWith('À valider — ') && (processed.category === 'demande' || processed.category === 'couple')) {
            step = 'demande';
            const message = await client.get(id);
            const leadId = (await deps.handlers.ingest(teamId, message, processed.category)).leadId;
            if (leadId) await db.update(mailItems).set({ leadId }).where(and(eq(mailItems.id, processed.itemId), eq(mailItems.teamId, teamId)));
          }
          const labelId = labels[processed.category];
          if (labelId) {
            step = 'libelle';
            await client.addLabels(id, [labelId]);
            await db.update(mailItems).set({ labeled: true, reason: processed.reason?.replace(/^À valider — /, '') ?? processed.reason }).where(and(
              eq(mailItems.id, processed.itemId), eq(mailItems.teamId, teamId),
              eq(mailItems.destinationId, destinationId), eq(mailItems.gmailId, id),
            ));
          }
        }
        stats.skipped++;
        continue;
      }
      step = 'message';
      const message = await client.get(id);
      stats.read++;
      step = 'tri';
      const decision = await triageEmail(message, known, classify, leadSenders);
      let leadId: number | null = null;
      if (canApply && (decision.category === 'demande' || decision.category === 'couple')) {
        step = 'demande';
        leadId = (await deps.handlers.ingest(teamId, message, decision.category)).leadId;
        if (leadId && decision.category === 'demande') {
          const coupleEmail = parseLeadEmail(message).email?.toLowerCase();
          if (coupleEmail) known.add(coupleEmail);
          stats.leads++;
        }
      }
      // Le message est d'abord enregistré (verrou d'idempotence), puis libellé dans Gmail.
      step = 'enregistrement';
      const inserted = await db.insert(mailItems).values({
        teamId, destinationId, gmailId: id, threadId: message.threadId, sender: message.from?.slice(0, 255) ?? null, subject: message.subject?.slice(0, 255) ?? null,
        receivedAt: message.date, category: decision.category, decidedBy: decision.decidedBy, reason: (canApply ? decision.reason : `À valider — ${decision.reason}`).slice(0, 200), leadId,
      }).onConflictDoNothing().returning({ id: mailItems.id });
      if (inserted.length === 0) { stats.skipped++; continue; }
      const labelId = labels[decision.category];
      if (labelId && canApply) {
        step = 'libelle';
        await client.addLabels(id, [labelId]);
        await db.update(mailItems).set({ labeled: true }).where(and(
          eq(mailItems.id, inserted[0]!.id),
          eq(mailItems.teamId, teamId),
        ));
      }
      stats.sorted[decision.category] = (stats.sorted[decision.category] ?? 0) + 1;
    }

    step = 'enregistrement';
    if (scanQueueRows.length) {
      await db.delete(mailboxScanItems).where(and(
        eq(mailboxScanItems.teamId, teamId),
        eq(mailboxScanItems.destinationId, destinationId),
        inArray(mailboxScanItems.id, scanQueueRows.map((row) => row.id)),
      ));
      const [nextQueued] = await db.select({ id: mailboxScanItems.id }).from(mailboxScanItems)
        .where(and(eq(mailboxScanItems.teamId, teamId), eq(mailboxScanItems.destinationId, destinationId)))
        .limit(1);
      if (!nextQueued) {
        const [updated] = await db.update(mailboxSyncs).set({ initialScanPhase: 'complete' })
          .where(and(eq(mailboxSyncs.id, sync.id), eq(mailboxSyncs.teamId, teamId))).returning();
        if (!updated) throw new Error('Le scan initial Gmail n’a pas pu être clôturé.');
        sync = updated;
      }
    }

    await db.update(mailboxSyncs).set({ historyId, labels, status: 'operationnelle', lastError: null, lastSyncAt: now() }).where(eq(mailboxSyncs.id, sync.id));
    return {
      ...stats,
      initialScanPending: sync.initialScanMode === 'all' && sync.initialScanPhase !== 'complete',
    };
  } catch (error) {
    if (error instanceof GmailAuthError) return fail('a_reconnecter', error.message);
    return fail('erreur', `${STEPS[step]} : ${errorCause(error)}`);
  }
}
