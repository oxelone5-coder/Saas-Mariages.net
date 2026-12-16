/**
 * Drapeaux de fonctionnalités (Partie XII, 12.4 ; gate G8).
 *
 * Un flag désactive le NOUVEAU chemin ; l'ancien reste actif. Pour les transitions d'émetteur (relances, ingestion,
 * notifications), deux flags complémentaires ne sont jamais vrais ensemble : `flagPair()` le garantit.
 *
 * Ordre de résolution : variable d'environnement explicite (FEATURE_<CLÉ>) > ligne de l'espace > ligne globale > défaut.
 * Les lignes vivent dans `feature_flags` (team_id NULL = plateforme). Lecture mise en cache 15 s par processus ;
 * `setFlag` vide le cache local pour que la console d'exploitation voie tout de suite son effet.
 */
import 'server-only';

import { and, eq, isNull, or } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db/drizzle';
import { FEATURE_FLAG_KEYS, featureFlags, type FeatureFlagKey } from '@/lib/db/schema';

export type { FeatureFlagKey };

type Db = PgDatabase<any, any>;
type Env = Record<string, string | undefined>;

/** Valeur par défaut d'un flag quand aucune ligne ni variable d'environnement ne le fixe. */
export const FLAG_DEFAULTS: Record<FeatureFlagKey, boolean> = {
  'temporal.lead_workflow': true,
  'temporal.schedules': true,
  'outbox.dispatch': true,
  'email.idempotent_send': true,
  'memory.enabled': true,
  'memory.ai_proposals': true,
  'memory.consolidation': true,
  'memory.retrieval_in_draft': true,
  'crm.workspace': true,
  'crm.graph': true,
  'automations.studio': true,
  'analytics.advanced': true,
};

/** `memory.ai_proposals` → FEATURE_MEMORY_AI_PROPOSALS. */
export function envVarFor(key: FeatureFlagKey): string {
  return `FEATURE_${key.toUpperCase().replace(/[.-]/g, '_')}`;
}

/** Lecture pure d'une valeur booléenne d'environnement (« 1 », « true », « on », « oui » / « 0 », « false »…). */
export function parseBool(value: string | undefined | null): boolean | null {
  if (value === undefined || value === null || value.trim() === '') return null;
  const v = value.trim().toLowerCase();
  if (['1', 'true', 'on', 'oui', 'yes'].includes(v)) return true;
  if (['0', 'false', 'off', 'non', 'no'].includes(v)) return false;
  return null;
}

/** Résolution pure : env > espace > global > défaut. `null`/`undefined` = ligne absente. */
export function resolveFlagValue(
  key: FeatureFlagKey,
  rows: { global?: boolean | null; team?: boolean | null },
  env: Env = process.env
): boolean {
  const fromEnv = parseBool(env[envVarFor(key)]);
  if (fromEnv !== null) return fromEnv;
  if (rows.team !== undefined && rows.team !== null) return rows.team;
  if (rows.global !== undefined && rows.global !== null) return rows.global;
  return FLAG_DEFAULTS[key];
}

/**
 * Transition d'émetteur : `ancien` et `nouveau` ne sont jamais vrais simultanément.
 * Si les deux sont demandés, le nouveau chemin est refusé (l'ancien reste seul émetteur), et l'anomalie est signalée.
 */
export function flagPair(ancien: boolean, nouveau: boolean): { ancien: boolean; nouveau: boolean; conflict: boolean } {
  if (ancien && nouveau) return { ancien: true, nouveau: false, conflict: true };
  return { ancien, nouveau, conflict: false };
}

type CacheEntry = { at: number; value: boolean };
const CACHE_TTL_MS = 15_000;
const cache = new Map<string, CacheEntry>();

export function clearFlagCache(): void {
  cache.clear();
}

/** Lit tous les flags d'un espace en une requête (2 lignes au plus : globale + espace). */
export async function readFlags(teamId: number | null, database: Db = db): Promise<Record<FeatureFlagKey, boolean>> {
  const rows = await database
    .select()
    .from(featureFlags)
    .where(teamId === null ? isNull(featureFlags.teamId) : or(isNull(featureFlags.teamId), eq(featureFlags.teamId, teamId)));
  const global = new Map<string, boolean>();
  const team = new Map<string, boolean>();
  for (const row of rows) {
    if (row.teamId === null) global.set(row.key, row.enabled);
    else team.set(row.key, row.enabled);
  }
  const out = {} as Record<FeatureFlagKey, boolean>;
  for (const key of FEATURE_FLAG_KEYS) out[key] = resolveFlagValue(key, { global: global.get(key), team: team.get(key) });
  return out;
}

/** Vrai si le flag est actif pour l'espace (ou pour la plateforme si `teamId` est null). */
export async function flagEnabled(key: FeatureFlagKey, teamId: number | null = null, database: Db = db): Promise<boolean> {
  const cacheKey = `${teamId ?? 'global'}:${key}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  try {
    const flags = await readFlags(teamId, database);
    for (const k of FEATURE_FLAG_KEYS) cache.set(`${teamId ?? 'global'}:${k}`, { at: Date.now(), value: flags[k] });
    return flags[key];
  } catch {
    // Base indisponible : on n'invente pas d'activation de nouveauté ; défaut prudent = variable d'env ou défaut.
    const fromEnv = parseBool(process.env[envVarFor(key)]);
    return fromEnv ?? FLAG_DEFAULTS[key];
  }
}

/** Liste détaillée pour la console d'exploitation (valeur effective, origine, note). */
export async function listFlags(teamId: number | null, database: Db = db) {
  const rows = await database
    .select()
    .from(featureFlags)
    .where(teamId === null ? isNull(featureFlags.teamId) : or(isNull(featureFlags.teamId), eq(featureFlags.teamId, teamId)));
  const global = new Map(rows.filter((r) => r.teamId === null).map((r) => [r.key, r]));
  const team = new Map(rows.filter((r) => r.teamId !== null).map((r) => [r.key, r]));
  return FEATURE_FLAG_KEYS.map((key) => {
    const g = global.get(key);
    const t = team.get(key);
    const envVar = envVarFor(key);
    const fromEnv = parseBool(process.env[envVar]);
    const value = resolveFlagValue(key, { global: g?.enabled, team: t?.enabled });
    const origin = fromEnv !== null ? `env:${envVar}` : t ? 'team' : g ? 'global' : 'default';
    return { key, value, origin, note: (t ?? g)?.note ?? null, updatedAt: (t ?? g)?.updatedAt ?? null };
  });
}

/** Pose ou retire une ligne de flag (espace ou plateforme). Réservé à l'administration/console d'exploitation. */
export async function setFlag(
  input: { teamId: number | null; key: FeatureFlagKey; enabled: boolean; userId?: number | null; note?: string | null },
  database: Db = db
) {
  const existing = await database
    .select()
    .from(featureFlags)
    .where(input.teamId === null ? and(isNull(featureFlags.teamId), eq(featureFlags.key, input.key)) : and(eq(featureFlags.teamId, input.teamId), eq(featureFlags.key, input.key)))
    .limit(1);
  if (existing[0]) {
    const [row] = await database
      .update(featureFlags)
      .set({ enabled: input.enabled, note: input.note ?? null, updatedByUserId: input.userId ?? null, updatedAt: new Date() })
      .where(eq(featureFlags.id, existing[0].id))
      .returning();
    clearFlagCache();
    return row!;
  }
  const [row] = await database
    .insert(featureFlags)
    .values({ teamId: input.teamId, key: input.key, enabled: input.enabled, note: input.note ?? null, updatedByUserId: input.userId ?? null })
    .returning();
  clearFlagCache();
  return row!;
}

/**
 * Émetteur unique des relances : `cron` (planificateur périodique) ou `temporal` (workflows). Jamais les deux.
 * Règle : Temporal si le flag est actif ET qu'un serveur Temporal répond (`reachable`, vérifié par l'appelant avec
 * `temporalClient()`) ; sinon le cron prend le relais. Les envois des deux chemins partagent la même clé d'idempotence,
 * si bien qu'une bascule au milieu d'un traitement ne peut pas produire de second envoi.
 */
export async function followUpEmitter(
  teamId: number | null = null,
  reachable = false,
  env: Env = process.env
): Promise<'temporal' | 'cron'> {
  if (env.TEMPORAL_DISABLED === 'true') return 'cron';
  if (!reachable) return 'cron';
  if (!(await flagEnabled('temporal.lead_workflow', teamId))) return 'cron';
  return 'temporal';
}
