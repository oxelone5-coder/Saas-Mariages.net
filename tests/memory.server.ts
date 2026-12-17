import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq } from 'drizzle-orm';
import * as schema from '@/lib/db/schema';
import { confirmMemory, consolidateMemory, rejectMemory, resolveMemoryConflict, searchMemory, writeMemory } from '@/lib/memory/service';

test('mémoire native : provenance, versions, conflits prudents et isolation tenant', async (t) => {
  const client = new PGlite();
  const database = drizzle(client, { schema });
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  (globalThis as typeof globalThis & { __db?: unknown }).__db = database;
  t.after(async () => { await client.close(); });
  const [a, b] = await database.insert(schema.teams).values([{ name: 'Mémoire A' }, { name: 'Mémoire B' }]).returning();
  assert.ok(a && b);
  const [foreignLead] = await database.insert(schema.leads).values({ teamId: b.id, coupleName: 'Dossier B', source: 'manuel' }).returning();
  assert.ok(foreignLead);

  const original = await writeMemory({
    teamId: a.id, kind: 'semantic', category: 'preference', title: 'Style préféré', content: 'Le couple préfère un ton chaleureux.',
    conceptKey: 'communication.ton', confidence: 70, source: { kind: 'user_correction', refType: 'profile', refId: 'team-a', summary: 'Préférence saisie par le studio.' },
  }, database);
  assert.equal(original.entry.status, 'proposed');
  assert.ok(original.entry.sourceId);
  assert.equal((await database.select().from(schema.memoryEntryVersions).where(eq(schema.memoryEntryVersions.entryId, original.entry.id))).length, 1);
  assert.equal((await searchMemory({ teamId: a.id, q: 'chaleureux' }, database)).length, 0, 'une proposition n’est pas une vérité consultable');
  assert.equal((await searchMemory({ teamId: b.id, status: ['proposed', 'confirmed'] }, database)).length, 0, 'aucune fuite inter-tenant');

  const correction = await writeMemory({
    teamId: a.id, kind: 'semantic', category: 'preference', title: 'Style préféré', content: 'Le couple préfère un ton très formel.',
    conceptKey: 'communication.ton', source: { kind: 'user_correction', refType: 'profile', refId: 'team-a' },
  }, database);
  assert.equal(correction.conflictIds.length, 1);
  assert.equal(correction.entry.status, 'conflicted');
  const [conflict] = await database.select().from(schema.memoryConflicts).where(and(eq(schema.memoryConflicts.teamId, a.id), eq(schema.memoryConflicts.id, correction.conflictIds[0]!)));
  assert.equal(conflict?.status, 'open', 'un conflit attend une décision humaine');
  assert.equal((await searchMemory({ teamId: a.id }, database)).length, 0, 'les conflits sont exclus de la recherche par défaut');

  await assert.rejects(confirmMemory(a.id, original.entry.id, 99, database), /résolution explicite/);
  assert.equal(await resolveMemoryConflict(a.id, correction.conflictIds[0]!, original.entry.id, 99, 'Le studio confirme la première formulation.', database), true);
  assert.equal((await database.select().from(schema.memoryConflicts).where(eq(schema.memoryConflicts.id, correction.conflictIds[0]!)))[0]?.status, 'resolved');
  assert.equal((await searchMemory({ teamId: a.id, q: 'chaleureux' }, database)).length, 1);
  assert.equal(await confirmMemory(b.id, original.entry.id, 99, database), null, 'l’identifiant seul ne permet pas de valider chez un autre tenant');
  assert.equal(await rejectMemory(b.id, correction.entry.id, 99, database), null);
  assert.equal((await database.select().from(schema.memoryEntryVersions).where(eq(schema.memoryEntryVersions.entryId, original.entry.id))).length, 3, 'conflit et validation historisés');
  await assert.rejects(writeMemory({ teamId: b.id, kind: 'semantic', title: 'Reprise croisée', content: 'x', sourceId: original.entry.sourceId }, database), /Provenance inconnue/);
  await assert.rejects(writeMemory({ teamId: a.id, kind: 'episodic', title: 'Lien croisé', content: 'x', subjectType: 'lead', subjectId: foreignLead.id }, database), /Dossier introuvable/);

  const duplicateInput = { teamId: a.id, kind: 'procedural' as const, title: 'Préparation du contrat', content: 'Relire le contrat avant de l’envoyer.', conceptKey: 'workflow.contrat', status: 'confirmed' as const, validatedByUserId: 99 };
  const duplicateA = await writeMemory(duplicateInput, database);
  const duplicateB = await writeMemory({ ...duplicateInput, title: 'Contrôle avant envoi', content: 'RELIRE le contrat avant de l’envoyer !', status: 'proposed', validatedByUserId: undefined }, database);
  const run = await consolidateMemory(a.id, 'manual', database);
  assert.equal(run?.status, 'completed');
  assert.equal(run?.proposed, 1, 'un seul groupe exact est proposé');
  assert.equal(run?.merged, 0, 'aucune fusion automatique');
  const report = run?.report as { proposals: Array<{ entryIds: number[]; preferredEntryId: number; requiresHumanReview: boolean }> };
  assert.deepEqual(report.proposals[0]?.entryIds.sort((x, y) => x - y), [duplicateA.entry.id, duplicateB.entry.id].sort((x, y) => x - y));
  assert.equal(report.proposals[0]?.preferredEntryId, duplicateA.entry.id, 'la confirmation humaine prévaut sur le titre récent');
  assert.equal(report.proposals[0]?.requiresHumanReview, true);
  assert.equal((await database.select().from(schema.memoryEntries).where(eq(schema.memoryEntries.id, duplicateB.entry.id)))[0]?.status, 'proposed', 'les doublons restent inchangés jusqu’à décision humaine');
  assert.equal((await consolidateMemory(b.id, 'manual', database))?.proposed, 0, 'aucun groupe n’est partagé entre équipes');
  assert.equal((await consolidateMemory(a.id, 'manual', database))?.proposed, 1, 'la détection est répétable sans mutation métier');
});
