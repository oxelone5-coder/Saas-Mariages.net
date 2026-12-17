import 'server-only';
import { and, desc, eq, gte, gt, ilike, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db/drizzle';
import {
  leads, memoryConflicts, memoryConsolidationRuns, memoryEntries, memoryEntryVersions, memoryRelations, memorySources,
  type MemoryEntry, type MemoryStatus,
} from '@/lib/db/schema';
import type { MemorySearchQuery, MemoryWriteInput } from './types';

type Database = PgDatabase<any, any>;
const bounded = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.trunc(n)));
const asArray = <T>(value: T | T[] | undefined): T[] | undefined => value === undefined ? undefined : Array.isArray(value) ? value : [value];
const normalizeMemoryText = (value: string) => value.normalize('NFKC').toLocaleLowerCase('fr').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function versionValues(entry: MemoryEntry, values: { changeType: 'created' | 'confirmed' | 'rejected' | 'corrected' | 'conflict_detected' | 'deprecated'; changeReason?: string | null; changedBy: 'system' | 'user' | 'agent'; userId?: number | null }) {
  return {
    teamId: entry.teamId, entryId: entry.id, versionNumber: entry.revision,
    changeType: values.changeType, changeReason: values.changeReason ?? null, changedBy: values.changedBy,
    changedByUserId: values.userId ?? null, sourceId: entry.sourceId, title: entry.title, content: entry.content,
    structured: entry.structured, status: entry.status, trust: entry.trust, confidence: entry.confidence,
    validFrom: entry.validFrom, validTo: entry.validTo,
  };
}

/** Crée une entrée et son historique atomiquement. Une source identique est dédupliquée par sa référence métier. */
export async function writeMemory(input: MemoryWriteInput, database: Database = db): Promise<{ entry: MemoryEntry; conflictIds: number[] }> {
  if (!Number.isSafeInteger(input.teamId) || input.teamId <= 0) throw new Error('Équipe mémoire invalide.');
  const title = input.title.trim().slice(0, 240);
  const content = input.content.trim();
  if (!title || !content || content.length > 20_000) throw new Error('Titre ou contenu mémoire invalide.');
  return database.transaction(async (tx) => {
    if (input.source?.leadId != null || (input.subjectType === 'lead' && input.subjectId != null)) {
      const leadId = input.source?.leadId ?? input.subjectId!;
      const [lead] = await tx.select({ id: leads.id }).from(leads).where(and(eq(leads.id, leadId), eq(leads.teamId, input.teamId))).limit(1);
      if (!lead) throw new Error('Dossier introuvable dans cet espace.');
    }
    let sourceId = input.sourceId ?? null;
    if (input.source) {
      const src = input.source;
      if (!src.refType.trim() || !src.refId.trim()) throw new Error('Référence de provenance requise.');
      const [made] = await tx.insert(memorySources).values({
        teamId: input.teamId, kind: src.kind, refType: src.refType.trim().slice(0, 24), refId: src.refId.trim().slice(0, 120),
        leadId: src.leadId ?? null, occurredAt: src.occurredAt ?? null, summary: src.summary?.slice(0, 2000) ?? null,
        payload: src.payload ?? {}, contentHash: src.contentHash ?? null, createdByUserId: src.createdByUserId ?? null,
      }).onConflictDoNothing().returning({ id: memorySources.id });
      if (made) sourceId = made.id;
      else {
        const [existing] = await tx.select({ id: memorySources.id }).from(memorySources).where(and(
          eq(memorySources.teamId, input.teamId), eq(memorySources.refType, src.refType.trim().slice(0, 24)),
          eq(memorySources.refId, src.refId.trim().slice(0, 120)), eq(memorySources.kind, src.kind),
        )).limit(1);
        if (!existing) throw new Error('La provenance n’a pas pu être résolue.');
        sourceId = existing.id;
      }
    }
    if (sourceId != null) {
      const [source] = await tx.select({ id: memorySources.id }).from(memorySources).where(and(eq(memorySources.id, sourceId), eq(memorySources.teamId, input.teamId))).limit(1);
      if (!source) throw new Error('Provenance inconnue pour cet espace.');
    }
    let supersedesId = input.supersedesId ?? null;
    let revision = 1;
    if (supersedesId != null) {
      const [previous] = await tx.select().from(memoryEntries).where(and(eq(memoryEntries.id, supersedesId), eq(memoryEntries.teamId, input.teamId), isNull(memoryEntries.deletedAt))).limit(1);
      if (!previous) throw new Error('La mémoire à corriger est introuvable dans cet espace.');
      if (previous.status === 'conflicted') throw new Error('Un conflit ouvert doit être résolu explicitement avant correction.');
      revision = previous.revision + 1;
    }
    const status = input.status ?? (input.validatedByUserId ? 'confirmed' : 'proposed');
    const [created] = await tx.insert(memoryEntries).values({
      teamId: input.teamId, kind: input.kind, category: input.category ?? 'fait', status,
      conceptKey: input.conceptKey?.trim().slice(0, 160) || null, title, content, structured: input.structured ?? {},
      subjectType: input.subjectType?.slice(0, 24) ?? null, subjectId: input.subjectId ?? null, sourceId,
      sourceExcerpt: input.sourceExcerpt?.slice(0, 4000) ?? null, trust: input.trust ?? (input.validatedByUserId ? 'confirmed' : 'derived'),
      extractionMethod: (input.extractionMethod ?? 'manual').slice(0, 24), confidence: bounded(input.confidence ?? 50, 0, 100),
      importance: bounded(input.importance ?? 50, 0, 100), validatedByUserId: input.validatedByUserId ?? null,
      validatedAt: input.validatedByUserId ? new Date() : null, validFrom: input.validFrom ?? new Date(), validTo: input.validTo ?? null,
      supersedesId, revision, tags: (input.tags ?? []).slice(0, 30).map((tag) => tag.slice(0, 80)),
    }).returning();
    if (!created) throw new Error('Échec de création mémoire.');
    await tx.insert(memoryEntryVersions).values(versionValues(created, {
      changeType: supersedesId ? 'corrected' : 'created', changeReason: input.changeReason,
      changedBy: input.validatedByUserId ? 'user' : 'agent', userId: input.validatedByUserId,
    }));
    if (supersedesId) {
      const [previous] = await tx.update(memoryEntries).set({ status: 'deprecated', supersededBy: created.id, validTo: new Date(), revision: revision + 1, updatedAt: new Date() })
        .where(and(eq(memoryEntries.id, supersedesId), eq(memoryEntries.teamId, input.teamId))).returning();
      if (previous) await tx.insert(memoryEntryVersions).values(versionValues(previous, { changeType: 'deprecated', changeReason: input.changeReason, changedBy: 'user', userId: input.validatedByUserId }));
    }
    const conflictIds: number[] = [];
    if (created.conceptKey && created.status !== 'rejected') {
      const others = await tx.select().from(memoryEntries).where(and(
        eq(memoryEntries.teamId, input.teamId), eq(memoryEntries.conceptKey, created.conceptKey), ne(memoryEntries.id, created.id),
        inArray(memoryEntries.status, ['confirmed', 'proposed', 'conflicted']), isNull(memoryEntries.deletedAt), isNull(memoryEntries.supersededBy),
      )).limit(50);
      for (const other of others) {
        if (normalizeMemoryText(other.content) === normalizeMemoryText(created.content)) continue;
        const [conflict] = await tx.insert(memoryConflicts).values({
          teamId: input.teamId, conceptKey: created.conceptKey,
          entryAId: Math.min(other.id, created.id), entryBId: Math.max(other.id, created.id),
          description: `Divergence de contenu sur « ${created.conceptKey} » ; aucune version n’est appliquée automatiquement.`,
          severity: other.status === 'confirmed' && created.status === 'confirmed' ? 'major' : 'warning',
        }).onConflictDoNothing().returning({ id: memoryConflicts.id });
        if (!conflict) continue;
        conflictIds.push(conflict.id);
        const pair = await tx.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, input.teamId), inArray(memoryEntries.id, [other.id, created.id])));
        for (const row of pair) {
          const [changed] = await tx.update(memoryEntries).set({ status: 'conflicted', revision: row.revision + 1, updatedAt: new Date() })
            .where(and(eq(memoryEntries.id, row.id), eq(memoryEntries.teamId, input.teamId))).returning();
          if (changed) await tx.insert(memoryEntryVersions).values(versionValues(changed, { changeType: 'conflict_detected', changeReason: `Conflit ${conflict.id}`, changedBy: 'system' }));
        }
        await tx.insert(memoryRelations).values({
          teamId: input.teamId, fromKind: 'memory', fromRef: `memory:${created.id}`, toKind: 'memory', toRef: `memory:${other.id}`,
          relationType: 'contradicts', weight: 90, note: 'Conflit de concept à arbitrer par un humain.', createdBy: 'system',
        }).onConflictDoNothing();
      }
    }
    const [entry] = await tx.select().from(memoryEntries).where(and(eq(memoryEntries.id, created.id), eq(memoryEntries.teamId, input.teamId))).limit(1);
    return { entry: entry ?? created, conflictIds };
  });
}

/** Recherche limitée à une équipe; les statuts non confirmés ne sont jamais inclus par défaut. */
export async function searchMemory(query: MemorySearchQuery, database: Database = db): Promise<MemoryEntry[]> {
  if (!Number.isSafeInteger(query.teamId) || query.teamId <= 0) throw new Error('Équipe mémoire invalide.');
  const filters: any[] = [eq(memoryEntries.teamId, query.teamId), isNull(memoryEntries.deletedAt)];
  const now = new Date();
  filters.push(or(isNull(memoryEntries.validFrom), lte(memoryEntries.validFrom, now)));
  filters.push(or(isNull(memoryEntries.validTo), gt(memoryEntries.validTo, now)));
  const statuses = asArray(query.status) ?? (['confirmed'] as MemoryStatus[]);
  filters.push(inArray(memoryEntries.status, statuses));
  const kinds = asArray(query.kind);
  if (kinds?.length) filters.push(inArray(memoryEntries.kind, kinds));
  if (query.conceptKey) filters.push(eq(memoryEntries.conceptKey, query.conceptKey));
  if (query.subjectType) filters.push(eq(memoryEntries.subjectType, query.subjectType));
  if (query.subjectId !== undefined) filters.push(eq(memoryEntries.subjectId, query.subjectId));
  if (query.minConfidence !== undefined) filters.push(gte(memoryEntries.confidence, bounded(query.minConfidence, 0, 100)));
  if (query.currentOnly !== false) filters.push(isNull(memoryEntries.supersededBy));
  const q = query.q?.trim().slice(0, 200);
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    filters.push(or(
      sql`${memoryEntries.searchDoc} @@ plainto_tsquery('french', ${q})`,
      ilike(memoryEntries.title, pattern), ilike(memoryEntries.content, pattern), ilike(memoryEntries.conceptKey, pattern),
    ));
  }
  return database.select().from(memoryEntries).where(and(...filters)).orderBy(desc(memoryEntries.importance), desc(memoryEntries.confidence), desc(memoryEntries.updatedAt)).limit(bounded(query.limit ?? 40, 1, 200));
}

export async function resolveMemoryConflict(teamId: number, conflictId: number, winnerId: number, userId: number, resolution: string, database: Database = db) {
  const note = resolution.trim().slice(0, 2000);
  if (!note) throw new Error('La justification de résolution est obligatoire.');
  return database.transaction(async (tx) => {
    const [conflict] = await tx.select().from(memoryConflicts).where(and(eq(memoryConflicts.id, conflictId), eq(memoryConflicts.teamId, teamId), eq(memoryConflicts.status, 'open'))).limit(1);
    if (!conflict || ![conflict.entryAId, conflict.entryBId].includes(winnerId)) return false;
    const loserId = winnerId === conflict.entryAId ? conflict.entryBId : conflict.entryAId;
    const [winnerBefore] = await tx.select().from(memoryEntries).where(and(eq(memoryEntries.id, winnerId), eq(memoryEntries.teamId, teamId))).limit(1);
    if (!winnerBefore) throw new Error('Mémoire gagnante introuvable dans cet espace.');
    const [winner] = await tx.update(memoryEntries).set({ status: 'confirmed', trust: 'confirmed', validatedByUserId: userId, validatedAt: new Date(), revision: winnerBefore.revision + 1, updatedAt: new Date() })
      .where(and(eq(memoryEntries.id, winnerId), eq(memoryEntries.teamId, teamId))).returning();
    if (!winner) throw new Error('Mémoire gagnante introuvable dans cet espace.');
    const [loserBefore] = await tx.select().from(memoryEntries).where(and(eq(memoryEntries.id, loserId), eq(memoryEntries.teamId, teamId))).limit(1);
    if (!loserBefore) throw new Error('Mémoire écartée introuvable dans cet espace.');
    const [loser] = await tx.update(memoryEntries).set({ status: 'deprecated', supersededBy: winner.id, validTo: new Date(), revision: loserBefore.revision + 1, updatedAt: new Date() })
      .where(and(eq(memoryEntries.id, loserId), eq(memoryEntries.teamId, teamId))).returning();
    await tx.insert(memoryEntryVersions).values([
      versionValues(winner, { changeType: 'confirmed', changeReason: note, changedBy: 'user', userId }),
      versionValues(loser!, { changeType: 'deprecated', changeReason: note, changedBy: 'user', userId }),
    ]);
    await tx.update(memoryConflicts).set({ status: 'resolved', preferredEntryId: winner.id, resolution: note, resolvedByUserId: userId, resolvedAt: new Date() })
      .where(and(eq(memoryConflicts.id, conflictId), eq(memoryConflicts.teamId, teamId), eq(memoryConflicts.status, 'open')));
    return true;
  });
}

async function changeStatus(teamId: number, id: number, userId: number, status: 'confirmed' | 'rejected', database: Database) {
  return database.transaction(async (tx) => {
    const [entry] = await tx.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, teamId), eq(memoryEntries.id, id), isNull(memoryEntries.deletedAt))).limit(1);
    if (!entry) return null;
    if (entry.status === 'conflicted') throw new Error('Cette mémoire est en conflit : utilisez la résolution explicite du conflit.');
    if (entry.status === 'rejected' || entry.status === 'deprecated' || entry.status === 'expired') throw new Error('Cette mémoire n’est plus arbitrable.');
    const [updated] = await tx.update(memoryEntries).set({ status, trust: status === 'confirmed' ? 'confirmed' : entry.trust, revision: entry.revision + 1,
      validatedByUserId: userId, validatedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(memoryEntries.teamId, teamId), eq(memoryEntries.id, id))).returning();
    if (updated) await tx.insert(memoryEntryVersions).values(versionValues(updated, { changeType: status, changedBy: 'user', userId }));
    return updated ?? null;
  });
}
export const confirmMemory = (teamId: number, id: number, userId: number, database: Database = db) => changeStatus(teamId, id, userId, 'confirmed', database);
export const rejectMemory = (teamId: number, id: number, userId: number, database: Database = db) => changeStatus(teamId, id, userId, 'rejected', database);

/** Repère les doublons stricts et les soumet à revue; aucune entrée n'est fusionnée ni supprimée automatiquement. */
export async function consolidateMemory(teamId: number, trigger: 'manual' | 'schedule' | 'workflow' = 'manual', database: Database = db) {
  if (!Number.isSafeInteger(teamId) || teamId <= 0) throw new Error('Équipe mémoire invalide.');
  const [run] = await database.insert(memoryConsolidationRuns).values({ teamId, trigger, status: 'running' }).returning();
  if (!run) throw new Error('Impossible de démarrer la consolidation mémoire.');
  try {
    const entries = await database.select().from(memoryEntries).where(and(
      eq(memoryEntries.teamId, teamId), inArray(memoryEntries.status, ['confirmed', 'proposed']),
      isNull(memoryEntries.deletedAt), isNull(memoryEntries.supersededBy),
    )).orderBy(desc(memoryEntries.importance), desc(memoryEntries.confidence), desc(memoryEntries.updatedAt)).limit(500);
    const groups = new Map<string, MemoryEntry[]>();
    for (const entry of entries) {
      if (!entry.conceptKey) continue;
      const normalized = normalizeMemoryText(entry.content);
      if (!normalized) continue;
      const key = JSON.stringify([entry.kind, entry.category, entry.conceptKey.trim().toLocaleLowerCase('fr'), entry.subjectType, entry.subjectId, normalized]);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const proposals = [...groups.values()].filter((group) => group.length > 1).map((group) => {
      const ranked = [...group].sort((a, b) => Number(b.status === 'confirmed') - Number(a.status === 'confirmed') || b.confidence - a.confidence || b.importance - a.importance || a.id - b.id);
      return { conceptKey: ranked[0]!.conceptKey, title: ranked[0]!.title, entryIds: ranked.map(({ id }) => id), preferredEntryId: ranked[0]!.id, requiresHumanReview: true as const };
    });
    const report = { algorithm: 'exact_duplicate_v1', examinedCount: entries.length, automaticMerges: 0, proposals };
    const [completed] = await database.update(memoryConsolidationRuns).set({
      status: 'completed', proposed: proposals.length, merged: 0, report, finishedAt: new Date(),
    }).where(and(eq(memoryConsolidationRuns.id, run.id), eq(memoryConsolidationRuns.teamId, teamId))).returning();
    return completed;
  } catch (error) {
    await database.update(memoryConsolidationRuns).set({ status: 'failed', error: 'Échec de consolidation mémoire.', finishedAt: new Date() })
      .where(and(eq(memoryConsolidationRuns.id, run.id), eq(memoryConsolidationRuns.teamId, teamId)));
    throw error;
  }
}
