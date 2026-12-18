import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { sql } from 'drizzle-orm';
import { validateMissionPlan } from '@/lib/missions/service';
import { blockMissionWithoutTaskHandlers } from '@/lib/missions/execution';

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

test('Mission Engine : sans handler métier, bloque les tâches et n’invente aucun succès', async () => {
  const database = drizzle(new PGlite());
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  await database.execute(sql`insert into teams (id, name) values (1, 'Équipe test')`);
  await database.execute(sql`insert into agent_missions (id, team_id, title, objective, idempotency_key) values (11, 1, 'Test', 'Objectif', 'mission-11')`);
  await database.execute(sql`insert into agent_mission_tasks (id, mission_id, team_id, key, title, agent_name, status) values (21, 11, 1, 'analyse', 'Analyser', 'assistant', 'ready'), (22, 11, 1, 'suite', 'Suite', 'assistant', 'pending')`);

  assert.deepEqual(await blockMissionWithoutTaskHandlers(database as never, 2, 11), { status: 'not_found' });
  assert.deepEqual(await blockMissionWithoutTaskHandlers(database as never, 1, 11), {
    status: 'blocked', blockedTasks: 2, reason: 'no_registered_task_handler',
  });
  const tasks = await database.execute(sql`select status, output from agent_mission_tasks where mission_id = 11 order by id`);
  assert.deepEqual(tasks.rows, [{ status: 'blocked', output: null }, { status: 'blocked', output: null }]);
  const [mission] = (await database.execute(sql`select status from agent_missions where id = 11`)).rows;
  assert.deepEqual(mission, { status: 'blocked' });

  const repeat = await blockMissionWithoutTaskHandlers(database as never, 1, 11);
  assert.deepEqual(repeat, { status: 'blocked', blockedTasks: 0, reason: 'no_registered_task_handler' });
});
