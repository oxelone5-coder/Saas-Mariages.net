import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { join } from 'node:path';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';

let env: TestWorkflowEnvironment | null = null;
let unavailable = '';

before(async () => {
  try {
    env = await TestWorkflowEnvironment.createTimeSkipping();
  } catch (error) {
    unavailable = error instanceof Error ? error.message : String(error);
  }
});

after(async () => { await env?.teardown(); });

test('missionWorkflow est exporté et relaie le résultat de son activité', async (t) => {
  if (unavailable) return t.skip(`serveur de test Temporal indisponible : ${unavailable}`);
  const calls: [number, number][] = [];
  const worker = await Worker.create({
    connection: env!.nativeConnection,
    taskQueue: 'mission-test',
    workflowsPath: join(__dirname, '../temporal/workflows.ts'),
    activities: {
      async runMissionActivity(teamId: number, missionId: number) {
        calls.push([teamId, missionId]);
        return { status: 'blocked' as const, blockedTasks: 2, reason: 'no_registered_task_handler' as const };
      },
    },
  });

  await worker.runUntil(async () => {
    const handle = await env!.client.workflow.start('missionWorkflow', {
      taskQueue: 'mission-test', workflowId: 'mission-test-1-42', args: [1, 42],
    });
    assert.deepEqual(await handle.result(), {
      status: 'blocked', blockedTasks: 2, reason: 'no_registered_task_handler',
    });
  });
  assert.deepEqual(calls, [[1, 42]]);
});
