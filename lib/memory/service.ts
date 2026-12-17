import 'server-only';

import { and, desc, eq, ilike, isNull, ne, or } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import {
  memoryConflicts,
  memoryConsolidationRuns,
  memoryEntries,
  memoryEntryVersions,
  memoryRetrievalEvents,
  memorySources,
  type MemoryCategory,
  type MemoryEntry,
  type MemoryKind,
  type MemorySourceKind,
  type MemoryStatus,
  type MemoryTrust,
} from '@/lib/db/schema';

/**
 * Mémoire métier Aumatly : PostgreSQL est la source de vérité.
 *
 * Les fonctions imposent teamId à toutes les lectures et écritures. Les index de recherche sont
 * reconstruisibles ; la provenance et les versions restent dans PostgreSQL. Le contenu provenant
 * d'un couple peut être enregistré comme `untrusted` et ne devient jamais une vérité confirmée.
 */
type Db = PgDatabase<any, any>;

export type MemorySourceInput = {
  teamId: number;
  kind: MemorySourceKind;
  refType: string;
  refId: string;
  leadId?: number | null;
  occurredAt?: Date | null;
  summary?: string | null;
  payload?: Record<string, unknown>;
  contentHash?: string | null;
  createdByUserId?: number | null;
};

export type MemoryWriteInput = {
  teamId: number;
  kind: MemoryKind;
  category?: MemoryCategory;
  conceptKey?: string | null;
  title: string;
  content: string;
  structured?: Record<string, unknown>;
  subjectType?: string | null;
  subjectId?: number | null;
  source: MemorySourceInput;
  sourceExcerpt?: string | null;
  trust?: MemoryTrust;
  extractionMethod?: string;
  confidence?: number;
  importance?: number;
  observedAt?: Date;
  validFrom?: Date | null;
  validTo?: Date | null;
  tags?: string[];
  changedBy?: 'system' | 'user' | 'agent';
  changedByUserId?: number | null;
};

function bounded(value: number | undefined, fallback: number): number {
  return Math.max(0, Math.min(100, Math.trunc(value ?? fallback)));
}

async function ensureSource(database: Db, input: MemorySourceInput) {
  const values = {
    teamId: input.teamId,
    kind: input.kind,
    refType: input.refType.slice(0, 24),
    refId: input.refId.slice(0, 120),
    leadId: input.leadId ?? null,
    occurredAt: input.occurredAt ?? null,
    summary: input.summary?.slice(0, 2000) ?? null,
    payload: input.payload ?? {},
    contentHash: input.contentHash ?? null,
    createdByUserId: input.createdByUserId ?? null,
  };
  await database.insert(memorySources).values(values).onConflictDoNothing({
    target: [memorySources.teamId, memorySources.refType, memorySources.refId, memorySources.kind],
  });
  const [source] = await database.select().from(memorySources).where(and(
    eq(memorySources.teamId, input.teamId),
    eq(memorySources.refType, values.refType),
    eq(memorySources.refId, values.refId),
    eq(memorySources.kind, input.kind),
  )).limit(1);
  if (!source) throw new Error('Source mémoire introuvable après écriture');
  return source;
}

async function writeVersion(database: Db, entry: MemoryEntry, input: MemoryWriteInput, changeType: 'created' | 'corrected' | 'confirmed' | 'rejected' | 'superseded' | 'deprecated' | 'restored' = 'created', reason?: string | null) {
  await database.insert(memoryEntryVersions).values({
    teamId: entry.teamId,
    entryId: entry.id,
    versionNumber: entry.revision,
    changeType,
    changeReason: reason ?? null,
    changedBy: input.changedBy ?? 'system',
    changedByUserId: input.changedByUserId ?? null,
    sourceId: entry.sourceId,
    title: entry.title,
    content: entry.content,
    structured: entry.structured,
    status: entry.status,
    trust: entry.trust,
    confidence: entry.confidence,
    validFrom: entry.validFrom,
    validTo: entry.validTo,
  });
}

/** Écrit une source et une connaissance avec sa première version dans une seule transaction. */
export async function writeMemory(input: MemoryWriteInput, database: Db): Promise<MemoryEntry> {
  const result = await database.transaction(async (tx) => {
    const source = await ensureSource(tx as unknown as Db, input.source);
    const confidence = bounded(input.confidence, 50);
    const importance = bounded(input.importance, 50);
    const status: MemoryStatus = input.trust === 'confirmed' ? 'confirmed' : 'proposed';
    const [entry] = await tx.insert(memoryEntries).values({
      teamId: input.teamId,
      kind: input.kind,
      category: input.category ?? 'fait',
      status,
      conceptKey: input.conceptKey?.slice(0, 160) ?? null,
      title: input.title.slice(0, 240),
      content: input.content,
      structured: input.structured ?? {},
      subjectType: input.subjectType?.slice(0, 24) ?? null,
      subjectId: input.subjectId ?? null,
      sourceId: source.id,
      sourceExcerpt: input.sourceExcerpt?.slice(0, 2000) ?? null,
      trust: input.trust ?? 'derived',
      extractionMethod: (input.extractionMethod ?? 'manual').slice(0, 24),
      confidence,
      importance,
      observedAt: input.observedAt ?? new Date(),
      validFrom: input.validFrom ?? null,
      validTo: input.validTo ?? null,
      tags: input.tags ?? [],
    }).returning();
    if (!entry) throw new Error('Connaissance mémoire non créée');
    await writeVersion(tx as unknown as Db, entry, input);

    // Une nouvelle valeur d'un même concept ne remplace jamais silencieusement l'ancienne.
    // Le conflit est enregistré dans la même transaction et reste limité à l'équipe.
    if (input.conceptKey) {
      const previousEntries = await tx.select({ id: memoryEntries.id, content: memoryEntries.content, trust: memoryEntries.trust })
        .from(memoryEntries)
        .where(and(
          eq(memoryEntries.teamId, input.teamId),
          eq(memoryEntries.conceptKey, input.conceptKey),
          ne(memoryEntries.id, entry.id),
          isNull(memoryEntries.deletedAt),
        ));
      for (const previous of previousEntries) {
        if (previous.content === entry.content) continue;
        const [entryAId, entryBId] = previous.id < entry.id ? [previous.id, entry.id] : [entry.id, previous.id];
        await tx.insert(memoryConflicts).values({
          teamId: input.teamId,
          conceptKey: input.conceptKey,
          entryAId,
          entryBId,
          description: 'Deux valeurs différentes existent pour le même concept.',
          severity: 'warning',
          preferredEntryId: previous.trust === 'confirmed' ? previous.id : (entry.trust === 'confirmed' ? entry.id : null),
        }).onConflictDoNothing();
      }
    }
    return entry;
  });
  return result;
}

/** Recherche textuelle simple et reconstructible, toujours limitée à un teamId. */
export async function searchMemory(input: {
  teamId: number;
  query?: string;
  kind?: MemoryKind;
  leadId?: number;
  limit?: number;
}, database: Db): Promise<MemoryEntry[]> {
  const filters = [
    eq(memoryEntries.teamId, input.teamId),
    isNull(memoryEntries.deletedAt),
    or(eq(memoryEntries.status, 'confirmed'), eq(memoryEntries.status, 'proposed')),
  ];
  if (input.kind) filters.push(eq(memoryEntries.kind, input.kind));
  if (input.leadId !== undefined) filters.push(and(eq(memoryEntries.subjectType, 'lead'), eq(memoryEntries.subjectId, input.leadId)) as any);
  if (input.query?.trim()) {
    const term = `%${input.query.trim().replace(/[%_]/g, '')}%`;
    filters.push(or(ilike(memoryEntries.title, term), ilike(memoryEntries.content, term), ilike(memoryEntries.conceptKey, term)) as any);
  }
  return database.select().from(memoryEntries).where(and(...filters as any)).orderBy(desc(memoryEntries.importance), desc(memoryEntries.confidence), desc(memoryEntries.updatedAt)).limit(Math.max(1, Math.min(input.limit ?? 20, 100)));
}

/** Construit un contexte explicable et journalise uniquement des identifiants et métadonnées. */
export async function buildMemoryContext(input: { teamId: number; leadId?: number; query?: string; limit?: number }, database: Db) {
  const entries = await searchMemory(input, database);
  const tokens = entries.reduce((sum, entry) => sum + Math.ceil((entry.title.length + entry.content.length) / 4), 0);
  await database.insert(memoryRetrievalEvents).values({
    teamId: input.teamId,
    context: 'ai_draft',
    leadId: input.leadId ?? null,
    query: input.query?.slice(0, 300) ?? null,
    entryIds: entries.map((entry) => entry.id),
    excludedIds: [],
    scores: Object.fromEntries(entries.map((entry) => [String(entry.id), entry.confidence / 100])),
    warnings: entries.some((entry) => entry.status === 'proposed' || entry.trust !== 'confirmed') ? ['contenu_non_confirme'] : [],
    tokens,
  });
  return {
    entries,
    sources: entries.map((entry) => ({ entryId: entry.id, sourceId: entry.sourceId, trust: entry.trust, confidence: entry.confidence, validFrom: entry.validFrom, validTo: entry.validTo })),
    warnings: entries.some((entry) => entry.status === 'proposed' || entry.trust !== 'confirmed') ? ['contenu_non_confirme'] : [],
    tokens,
  };
}

/** Corrige une connaissance sans perdre l'ancienne version. */
export async function correctMemory(input: {
  teamId: number;
  entryId: number;
  title?: string;
  content?: string;
  status?: MemoryStatus;
  trust?: MemoryTrust;
  confidence?: number;
  reason: string;
  userId: number;
}, database: Db): Promise<MemoryEntry | null> {
  return database.transaction(async (tx) => {
    const [before] = await tx.select().from(memoryEntries).where(and(eq(memoryEntries.id, input.entryId), eq(memoryEntries.teamId, input.teamId))).limit(1);
    if (!before) return null;
    const [after] = await tx.update(memoryEntries).set({
      title: input.title?.slice(0, 240) ?? before.title,
      content: input.content ?? before.content,
      status: input.status ?? 'confirmed',
      trust: input.trust ?? 'confirmed',
      confidence: bounded(input.confidence, 100),
      validatedByUserId: input.userId,
      validatedAt: new Date(),
      revision: before.revision + 1,
      updatedAt: new Date(),
    }).where(and(eq(memoryEntries.id, input.entryId), eq(memoryEntries.teamId, input.teamId))).returning();
    if (!after) return null;
    await writeVersion(tx as unknown as Db, after, {
      teamId: input.teamId, kind: after.kind, title: after.title, content: after.content,
      source: { teamId: input.teamId, kind: 'user_correction', refType: 'memory', refId: String(after.id), summary: input.reason },
      changedBy: 'user', changedByUserId: input.userId,
    }, 'corrected', input.reason);
    return after;
  });
}

/** Détecte un conflit sans choisir silencieusement une valeur. */
export async function detectMemoryConflicts(teamId: number, conceptKey: string, database: Db) {
  const entries = await database.select().from(memoryEntries).where(and(
    eq(memoryEntries.teamId, teamId), eq(memoryEntries.conceptKey, conceptKey), isNull(memoryEntries.deletedAt),
  )).orderBy(desc(memoryEntries.confidence), desc(memoryEntries.updatedAt));
  const conflicts = [];
  for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
    if (entries[i]!.content === entries[j]!.content) continue;
    const [conflict] = await database.insert(memoryConflicts).values({
      teamId, conceptKey, entryAId: entries[i]!.id, entryBId: entries[j]!.id,
      description: 'Deux valeurs différentes existent pour le même concept.',
      severity: 'warning', preferredEntryId: entries[i]!.trust === 'confirmed' ? entries[i]!.id : null,
    }).onConflictDoNothing().returning();
    if (conflict) conflicts.push(conflict);
  }
  return conflicts;
}

/**
 * Consolidation déterministe : fusionne uniquement les doublons strictement identiques.
 * Deux valeurs différentes restent séparées et sont comptées comme conflits ; aucune décision IA
 * n'est prise et aucune donnée d'une autre équipe n'est lue.
 */
export async function consolidateMemory(teamId: number, store: Db) {
  const [run] = await store.insert(memoryConsolidationRuns).values({ teamId, trigger: 'manual', status: 'running' }).returning();
  if (!run) throw new Error('Consolidation mémoire non créée');
  try {
    const entries = await store.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, teamId), isNull(memoryEntries.deletedAt)));
    const groups = new Map<string, MemoryEntry[]>();
    for (const entry of entries) {
      if (!entry.conceptKey) continue;
      const key = `${entry.conceptKey}\u0000${entry.content}`;
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    let merged = 0;
    const mergedIds: number[] = [];
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const [keeper, ...duplicates] = [...group].sort((a, b) => b.confidence - a.confidence || a.id - b.id);
      for (const duplicate of duplicates) {
        await store.update(memoryEntries).set({ deletedAt: new Date(), supersededBy: keeper!.id, updatedAt: new Date() }).where(and(eq(memoryEntries.id, duplicate.id), eq(memoryEntries.teamId, teamId)));
        merged += 1;
        mergedIds.push(duplicate.id);
      }
    }
    const openConflicts = await store.select({ id: memoryConflicts.id }).from(memoryConflicts).where(and(eq(memoryConflicts.teamId, teamId), eq(memoryConflicts.status, 'open')));
    const report = { mergedIds, entryCount: entries.length, policy: 'strict-identical-content-only' };
    const [completed] = await store.update(memoryConsolidationRuns).set({ status: 'completed', merged, conflicts: openConflicts.length, finishedAt: new Date(), report }).where(and(eq(memoryConsolidationRuns.id, run.id), eq(memoryConsolidationRuns.teamId, teamId))).returning();
    return completed ?? run;
  } catch (error) {
    await store.update(memoryConsolidationRuns).set({ status: 'failed', error: error instanceof Error ? error.message.slice(0, 1000) : 'Erreur inconnue', finishedAt: new Date() }).where(and(eq(memoryConsolidationRuns.id, run.id), eq(memoryConsolidationRuns.teamId, teamId)));
    throw error;
  }
}
