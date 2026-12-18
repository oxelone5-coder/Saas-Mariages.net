import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { sql } from 'drizzle-orm';
import { validateMissionPlan } from '@/lib/missions/service';
import { claimMissionTask, finishMissionTask } from '@/lib/missions/service';
import { changeHandoffStatus, proposeHandoff } from '@/lib/missions/handoffs';
import { blockMissionWithoutTaskHandlers } from '@/lib/missions/execution';
import { MissionStatusSchema, TaskStatusSchema } from '@/lib/control/contracts';

test('Mission Engine : contrats de statuts alignés sur PostgreSQL', () => {
  assert.equal(MissionStatusSchema.parse('blocked'), 'blocked');
  assert.equal(MissionStatusSchema.parse('paused'), 'paused');
  assert.equal(TaskStatusSchema.parse('pending'), 'pending');
  assert.equal(TaskStatusSchema.parse('ready'), 'ready');
  assert.throws(() => MissionStatusSchema.parse('waiting'));
  assert.throws(() => TaskStatusSchema.parse('queued'));
});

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

test('Mission Engine : claims CAS, tentatives persistées, résultat idempotent et dépendances atomiques', async (t) => {
  const client = new PGlite();
  const database = drizzle(client);
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  t.after(async () => { await client.close(); });
  await database.execute(sql`insert into teams (id, name) values (1, 'Équipe test'), (2, 'Autre équipe')`);
  await database.execute(sql`insert into agent_missions (id, team_id, title, objective, idempotency_key) values (31, 1, 'Pipeline', 'Deux étapes', 'pipeline-31')`);
  await database.execute(sql`insert into agent_mission_tasks (id, mission_id, team_id, key, title, agent_name, status, available_at) values
    (41, 31, 1, 'collecte', 'Collecte', 'tri', 'ready', now()),
    (42, 31, 1, 'analyse', 'Analyse', 'assistant', 'pending', null)`);
  await database.execute(sql`insert into agent_mission_task_dependencies (mission_id, team_id, task_id, depends_on_task_id) values (31, 1, 42, 41)`);

  await assert.rejects(claimMissionTask(database as never, { teamId: 2, taskId: 41, idempotencyKey: 'claim-wrong-team' }), /introuvable/);
  const contenders = await Promise.all([
    claimMissionTask(database as never, { teamId: 1, taskId: 41, idempotencyKey: 'claim-collecte-1' }),
    claimMissionTask(database as never, { teamId: 1, taskId: 41, idempotencyKey: 'claim-collecte-racer' }),
  ]);
  const claim = contenders.find((result) => result.status === 'running');
  assert.equal(contenders.filter((result) => result.status === 'running').length, 1);
  assert.equal(contenders.filter((result) => result.status === 'unavailable').length, 1);
  assert.ok(claim);
  const claimKey = claim === contenders[0] ? 'claim-collecte-1' : 'claim-collecte-racer';
  assert.equal(claim.attempt, 1);
  assert.deepEqual(await claimMissionTask(database as never, { teamId: 1, taskId: 41, idempotencyKey: claimKey }), {
    status: 'running', attempt: 1, duplicate: true,
  });
  assert.deepEqual(await claimMissionTask(database as never, { teamId: 1, taskId: 42, idempotencyKey: 'claim-analyse-1' }), {
    status: 'unavailable', attempt: 0, duplicate: false,
  });

  const done = await finishMissionTask(database as never, {
    teamId: 1, taskId: 41, idempotencyKey: claimKey, outcome: 'succeeded', output: { count: 3 },
  });
  assert.deepEqual(done, { status: 'succeeded', duplicate: false, readyTaskIds: [42] });
  assert.deepEqual(await finishMissionTask(database as never, {
    teamId: 1, taskId: 41, idempotencyKey: claimKey, outcome: 'succeeded', output: { count: 3 },
  }), { status: 'succeeded', duplicate: true, readyTaskIds: [] });
  assert.deepEqual(await claimMissionTask(database as never, { teamId: 1, taskId: 42, idempotencyKey: 'claim-analyse-1' }), {
    status: 'running', attempt: 1, duplicate: false,
  });
  assert.deepEqual(await finishMissionTask(database as never, {
    teamId: 1, taskId: 42, idempotencyKey: 'claim-analyse-1', outcome: 'succeeded', output: { result: 'ok' },
  }), { status: 'succeeded', duplicate: false, readyTaskIds: [] });
  const final = await database.execute(sql`select status from agent_missions where id = 31`);
  assert.deepEqual(final.rows, [{ status: 'succeeded' }]);
  const attempts = await database.execute(sql`select task_id, attempt, status from agent_mission_attempts where mission_id = 31 order by task_id`);
  assert.deepEqual(attempts.rows, [
    { task_id: 41, attempt: 1, status: 'succeeded' },
    { task_id: 42, attempt: 1, status: 'succeeded' },
  ]);
});

test('Mission Engine : échec retryable puis terminal, avec reprise différée et tentative distincte', async (t) => {
  const client = new PGlite();
  const database = drizzle(client);
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  t.after(async () => { await client.close(); });
  await database.execute(sql`insert into teams (id, name) values (1, 'Équipe test')`);
  await database.execute(sql`insert into agent_missions (id, team_id, title, objective, idempotency_key) values (51, 1, 'Retry', 'Reprise', 'retry-51')`);
  await database.execute(sql`insert into agent_mission_tasks (id, mission_id, team_id, key, title, agent_name, status, available_at) values (61, 51, 1, 'tache', 'Tâche', 'assistant', 'ready', now())`);

  await claimMissionTask(database as never, { teamId: 1, taskId: 61, idempotencyKey: 'retry-attempt-one' });
  const retried = await finishMissionTask(database as never, {
    teamId: 1, taskId: 61, idempotencyKey: 'retry-attempt-one', outcome: 'failed', error: 'erreur passagère', maxAttempts: 2,
    now: new Date('2026-12-18T10:00:00.000Z'),
  });
  assert.deepEqual(retried, { status: 'ready', duplicate: false, readyTaskIds: [] });
  const [available] = (await database.execute(sql`select available_at from agent_mission_tasks where id = 61`)).rows as [{ available_at: string }];
  assert.ok(new Date(available!.available_at).getTime() > new Date('2026-12-18T10:00:00.000Z').getTime());

  const second = await claimMissionTask(database as never, { teamId: 1, taskId: 61, idempotencyKey: 'retry-attempt-two', now: new Date('2026-12-19T00:00:00.000Z') });
  assert.deepEqual(second, { status: 'running', attempt: 2, duplicate: false });
  assert.deepEqual(await finishMissionTask(database as never, {
    teamId: 1, taskId: 61, idempotencyKey: 'retry-attempt-two', outcome: 'failed', error: 'échec final', maxAttempts: 2,
  }), { status: 'failed', duplicate: false, readyTaskIds: [] });
  const final = await database.execute(sql`select status from agent_missions where id = 51`);
  assert.deepEqual(final.rows, [{ status: 'failed' }]);
});

test('Mission Engine : handoffs acceptés, rejetés et complétés avec isolation et transitions valides', async (t) => {
  const client = new PGlite();
  const database = drizzle(client);
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  t.after(async () => { await client.close(); });
  await database.execute(sql`insert into teams (id, name) values (1, 'Équipe test'), (2, 'Autre équipe')`);
  await database.execute(sql`insert into agent_missions (id, team_id, title, objective, idempotency_key) values (71, 1, 'Mission', 'Objectif', 'handoff-mission')`);
  await database.execute(sql`insert into agent_mission_tasks (id, mission_id, team_id, key, title, agent_name, status) values (81, 71, 1, 'tache', 'Tâche', 'assistant', 'ready')`);
  const accepted = await proposeHandoff(database as never, 1, {
    missionId: 71, taskId: 81, fromAgent: 'assistant', toAgent: 'redaction', purpose: 'Rédiger la proposition', payload: { reference: 'task-81' }, idempotencyKey: 'handoff-accept-001',
  });
  await assert.rejects(changeHandoffStatus(database as never, 2, accepted.id, 'accepted'), /introuvable/);
  assert.equal((await changeHandoffStatus(database as never, 1, accepted.id, 'accepted')).status, 'accepted');
  assert.equal((await changeHandoffStatus(database as never, 1, accepted.id, 'completed')).status, 'completed');
  await assert.rejects(changeHandoffStatus(database as never, 1, accepted.id, 'rejected'), /interdite/);

  const rejected = await proposeHandoff(database as never, 1, {
    missionId: 71, taskId: 81, fromAgent: 'assistant', toAgent: 'tri', purpose: 'Vérifier le classement', payload: {}, idempotencyKey: 'handoff-reject-001',
  });
  assert.equal((await changeHandoffStatus(database as never, 1, rejected.id, 'rejected')).status, 'rejected');
  await assert.rejects(changeHandoffStatus(database as never, 1, rejected.id, 'completed'), /interdite/);
});
