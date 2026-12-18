import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import * as schema from '@/lib/db/schema';
import { consolidateMemory, correctMemory, searchMemory, writeMemory } from '@/lib/memory/service';
import { clearFlagCache, setFlag } from '@/lib/flags';
import { draftMemoryContext } from '@/lib/leads/service';

async function base() {
  const client = new PGlite();
  const database = drizzle(client, { schema });
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  const [teamA, teamB] = await database.insert(schema.teams).values([{ name: 'Mémoire A' }, { name: 'Mémoire B' }]).returning();
  return { client, database, teamA: teamA!, teamB: teamB! };
}

function input(teamId: number, suffix: string, content: string, trust: 'confirmed' | 'derived' = 'derived') {
  return {
    teamId,
    kind: 'semantic' as const,
    category: 'fait' as const,
    conceptKey: 'pricing.package',
    title: `Tarif ${suffix}`,
    content,
    trust,
    confidence: 80,
    source: { teamId, kind: 'business_profile' as const, refType: 'profile', refId: suffix, summary: 'Profil métier' },
  };
}

test('mémoire : provenance, versions, conflits et isolation par équipe', async (t) => {
  const { client, database, teamA, teamB } = await base();
  t.after(async () => { await client.close(); });

  const first = await writeMemory(input(teamA.id, 'a', 'Forfait mariage à 1500 euros'), database);
  assert.equal(first.teamId, teamA.id);
  assert.equal(first.revision, 1);
  assert.ok(first.sourceId);
  const duplicate = await writeMemory(input(teamA.id, 'a-duplicate', 'Forfait mariage à 1500 euros'), database);
  const run = await consolidateMemory(teamA.id, database);
  assert.equal(run.status, 'completed');
  assert.equal(run.merged, 1);
  assert.equal((await searchMemory({ teamId: teamA.id, query: '1500' }, database)).length, 1);
  assert.ok(duplicate.id !== first.id);

  const hidden = await writeMemory(input(teamB.id, 'b', 'Forfait mariage à 900 euros'), database);
  assert.equal((await searchMemory({ teamId: teamA.id, query: 'Forfait' }, database)).length, 1);
  assert.equal((await searchMemory({ teamId: teamA.id, query: '900' }, database)).length, 0);
  assert.equal((await searchMemory({ teamId: teamB.id, query: '900' }, database))[0]?.id, hidden.id);

  const corrected = await correctMemory({ teamId: teamA.id, entryId: first.id, content: 'Forfait mariage à 1800 euros', reason: 'Tarif confirmé par le professionnel', userId: 42 }, database);
  assert.equal(corrected?.revision, 2);
  assert.equal(corrected?.trust, 'confirmed');
  const versions = await database.select().from(schema.memoryEntryVersions).where(eq(schema.memoryEntryVersions.entryId, first.id));
  assert.equal(versions.length, 2);
  assert.equal(versions[0]?.content, 'Forfait mariage à 1500 euros');

  const conflicting = await writeMemory(input(teamA.id, 'c', 'Forfait mariage à 2200 euros'), database);
  const conflicts = await database.select().from(schema.memoryConflicts).where(eq(schema.memoryConflicts.teamId, teamA.id));
  assert.equal(conflicting.teamId, teamA.id);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]?.preferredEntryId, first.id);
  assert.equal((await database.select().from(schema.memoryConflicts).where(eq(schema.memoryConflicts.teamId, teamB.id))).length, 0);
});


test('récupération mémoire de rédaction: le flag équipe pilote la recherche et la trace associée', async (t) => {
  const { client, database, teamA } = await base();
  t.after(async () => { await client.close(); });
  const envName = 'FEATURE_MEMORY_RETRIEVAL_IN_DRAFT';
  const previous = process.env[envName];
  delete process.env[envName];
  t.after(() => { if (previous === undefined) delete process.env[envName]; else process.env[envName] = previous; clearFlagCache(); });
  await writeMemory({ ...input(teamA.id, 'retrieval', 'Le studio préfère un appel le soir'), subjectType: 'lead', subjectId: 81 }, database);
  await setFlag({ teamId: teamA.id, key: 'memory.retrieval_in_draft', enabled: false }, database);
  assert.equal(await draftMemoryContext(teamA.id, 81, 'appel', database), null);
  assert.equal((await database.select().from(schema.memoryRetrievalEvents)).length, 0, 'flag désactivé: aucun retrieval ni log');
  await setFlag({ teamId: teamA.id, key: 'memory.retrieval_in_draft', enabled: true }, database);
  const result = await draftMemoryContext(teamA.id, 81, 'appel', database);
  assert.equal(result?.entries.length, 1);
  const [event] = await database.select().from(schema.memoryRetrievalEvents);
  assert.equal(event?.teamId, teamA.id);
  assert.equal(event?.leadId, 81);
});
