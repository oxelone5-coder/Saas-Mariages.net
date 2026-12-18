import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { sql } from 'drizzle-orm';
import { validateMissionPlan } from '@/lib/missions/service';

test('Mission Engine : accepte un DAG et rejette une boucle', () => {
  const base = [
    { key: 'collecte', title: 'Collecte', agentName: 'tri', priority: 3, input: {}, dependsOn: [] },
    { key: 'redaction', title: 'Rédaction', agentName: 'redaction', priority: 2, input: {}, dependsOn: ['collecte'] },
  ];
  assert.doesNotThrow(() => validateMissionPlan(base));
  assert.throws(() => validateMissionPlan([
    { key: 'a', title: 'A', agentName: 'assistant', priority: 3, input: {}, dependsOn: ['b'] },
    { key: 'b', title: 'B', agentName: 'tri', priority: 3, input: {}, dependsOn: ['a'] },
  ]));
});

test('Mission Engine : la migration crée les tables additives sans toucher work_tasks', async () => {
  const database = drizzle(new PGlite());
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  const result = await database.execute(sql`
    select table_name from information_schema.tables
    where table_schema = 'public' and table_name in ('work_tasks', 'agent_missions', 'agent_mission_tasks', 'agent_mission_task_dependencies', 'agent_mission_attempts', 'agent_handoffs')
    order by table_name
  `);
  assert.deepEqual(result.rows.map((row) => (row as { table_name: string }).table_name), [
    'agent_handoffs', 'agent_mission_attempts', 'agent_mission_task_dependencies', 'agent_mission_tasks', 'agent_missions', 'work_tasks',
  ]);
});
