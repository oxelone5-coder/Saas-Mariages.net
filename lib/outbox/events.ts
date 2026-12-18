/**
 * Contrats des événements de l'outbox (Partie V, 5.4 et 11.3).
 *
 * Un événement est PETIT : identifiants et références métier seulement (jamais de nom de couple, d'adresse, de
 * contenu d'e-mail ou de montant dans `payload`) — son historique Temporal et la table restent donc légers et sûrs.
 * Chaque contrat est validé par Zod à l'écriture ET à la lecture (données venant de la base = données non fiables).
 */
import { z } from 'zod';

const id = z.number().int().positive();

export const OUTBOX_EVENT_SCHEMAS = {
  /** Une demande vient d'être enregistrée : démarre son cycle de vie Temporal. */
  'lead.created': z.object({ leadId: id, source: z.string().max(20).optional() }),
  /** Un message envoyé a été enregistré (application ou workflow) : le workflow reprend la main. */
  'lead.sent': z.object({ leadId: id, draftMessageId: id.optional(), isFollowUp: z.boolean().optional() }),
  /** Le couple a répondu : les relances s'arrêtent et le workflow prépare la suite. */
  'lead.replied': z.object({ leadId: id }),
  /** Un brouillon a été préparé ou modifié à la main. */
  'lead.draft_created': z.object({ leadId: id }),
  /** Le prestataire a validé le brouillon : envoi par le canal choisi. */
  'lead.draft_validated': z.object({ leadId: id, channel: z.enum(['mariages', 'email']) }),
  /** Changement de statut (y compris clôture). `lossReason` est un code court choisi par le pro, jamais par l'IA. */
  'lead.status_changed': z.object({ leadId: id, from: z.string().max(20), to: z.string().max(20), lossReason: z.string().max(60).optional() }),
  /** Contexte modifié (date bloquée, profil, préférences) : le workflow relit l'état au prochain tour. */
  'lead.context_changed': z.object({ leadId: id, reason: z.enum(['blocked_date', 'profile', 'preferences', 'manual']) }),
  /** Un jour vient d'être bloqué ou libéré : recalcul des conflits puis signal aux demandes concernées. */
  'blocked_date.changed': z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), action: z.enum(['blocked', 'released']) }),
  /** Une boîte Gmail doit être (re)synchronisée (workflow de boîte déjà démarré ou à démarrer). */
  'mailbox.sync_requested': z.object({ destinationId: id }),
  /** Une mission agentique est prête à être planifiée par Temporal. */
  'mission.created': z.object({ missionId: id }),
  /** L'état durable d'une mission a changé ; le workflow relit la mission en base. */
  'mission.status_changed': z.object({ missionId: id, from: z.string().max(12), to: z.string().max(12) }),
  /** Une tâche de mission a franchi ses dépendances et peut être exécutée. */
  'mission.task_ready': z.object({ missionId: id, taskId: id }),
  'mission.handoff_proposed': z.object({ missionId: id, handoffId: id }),
  'mission.handoff_changed': z.object({ missionId: id, handoffId: id, status: z.enum(['accepted', 'rejected', 'completed']) }),
} as const;

export type OutboxEventType = keyof typeof OUTBOX_EVENT_SCHEMAS;
export type OutboxPayloads = { [K in OutboxEventType]: z.infer<(typeof OUTBOX_EVENT_SCHEMAS)[K]> };
export const OUTBOX_EVENT_TYPES = Object.keys(OUTBOX_EVENT_SCHEMAS) as OutboxEventType[];

export function isOutboxEventType(value: string): value is OutboxEventType {
  return value in OUTBOX_EVENT_SCHEMAS;
}

/** Valide et normalise le payload d'un événement. Lève si le contrat est violé (bug d'appel, jamais de données). */
export function parseOutboxPayload<T extends OutboxEventType>(eventType: T, payload: unknown): OutboxPayloads[T] {
  const result = OUTBOX_EVENT_SCHEMAS[eventType].safeParse(payload);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || '(racine)'}: ${i.message}`).join('; ');
    throw new Error(`Payload outbox invalide pour « ${eventType} » : ${issues}`);
  }
  return result.data as OutboxPayloads[T];
}

/** Agrégat d'un événement (sert à l'ordre par agrégat et à l'affichage). */
export function aggregateOf(eventType: OutboxEventType, payload: OutboxPayloads[OutboxEventType]): { type: string; id: number } {
  if (eventType.startsWith('lead.')) return { type: 'lead', id: (payload as { leadId: number }).leadId };
  if (eventType.startsWith('blocked_date.')) return { type: 'blocked_date', id: 0 };
  if (eventType.startsWith('mailbox.')) return { type: 'mailbox', id: (payload as { destinationId: number }).destinationId };
  if (eventType.startsWith('mission.')) return { type: 'mission', id: (payload as { missionId: number }).missionId };
  return { type: 'team', id: 0 };
}

/** Clé d'idempotence par défaut : un même événement logique n'existe qu'une fois. */
export function defaultDedupeKey(eventType: OutboxEventType, aggregate: { type: string; id: number }): string {
  return `${eventType}:${aggregate.type}:${aggregate.id}`;
}

/** Pas de données personnelles dans les événements : garde-fou appliqué en test et en production. */
const PERSONAL_KEYS = /(email|couple|name|nom|phone|tel|body|corps|content|contenu|address|adresse|amount|montant|price|prix)/i;
export function payloadHasPersonalFields(payload: Record<string, unknown>): boolean {
  return Object.keys(payload).some((k) => PERSONAL_KEYS.test(k));
}
