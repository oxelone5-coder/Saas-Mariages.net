import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { memoryConflicts, memoryEntries } from '@/lib/db/schema';
import { contexteEquipe, json, nonConnecte } from '@/lib/portail/acces';
import { flagEnabled } from '@/lib/flags';

export const dynamic = 'force-dynamic';

export async function GET() {
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!(await flagEnabled('memory.enabled', contexte.team.id))) return json({ conflits: [] });
  const conflits = await db.select().from(memoryConflicts).where(and(eq(memoryConflicts.teamId, contexte.team.id), eq(memoryConflicts.status, 'open')))
    .orderBy(desc(memoryConflicts.createdAt)).limit(100);
  const ids = [...new Set(conflits.flatMap((c) => [c.entryAId, c.entryBId]))];
  const entrees = ids.length ? await db.select({ id: memoryEntries.id, kind: memoryEntries.kind, category: memoryEntries.category, title: memoryEntries.title, content: memoryEntries.content, confidence: memoryEntries.confidence, trust: memoryEntries.trust, sourceId: memoryEntries.sourceId })
    .from(memoryEntries).where(and(eq(memoryEntries.teamId, contexte.team.id), inArray(memoryEntries.id, ids))) : [];
  const byId = new Map(entrees.map((e) => [e.id, e]));
  return json({ conflits: conflits.map((c) => ({ ...c, entreeA: byId.get(c.entryAId) ?? null, entreeB: byId.get(c.entryBId) ?? null })) });
}
