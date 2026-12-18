import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { AgentRuntime, skillDefinition, toolDefinition } from '../lib/control/runtime';
import { ToolGateway, defineGatewayTool } from '../lib/control/tool-gateway';
import type { ControlStore } from '../lib/control/runner';

function store(): ControlStore {
  let nextRun = 1;
  const runs = new Map<string, { id: number; status: 'running' }>();
  return {
    async ensureAgent(definition) { return { id: 1, status: 'active', killSwitch: false, promptVersion: definition.promptVersion, profile: { name: 'standard', autoSendEnabled: true, escalationMode: 'block', dailyCallCap: 20, dailyBudgetCents: 100, globalDailyCapCents: 1000, maxAutonomy: 'L2' } }; },
    async setProfile() { return true; },
    async findRun(_teamId, key) { const run = runs.get(key); return run ? { id: run.id, status: run.status, outcome: null } : null; },
    async reserveCall() { return 'ok'; },
    async addSpend() {},
    async createRun(run) { const id = nextRun++; runs.set(run.idempotencyKey, { id, status: 'running' }); return id; },
    async addStep() {},
    async finishRun() {},
    async recordViolation() {},
    async createEscalation() {},
  };
}

test('le runtime découvre les skills et outils propres à chaque agent', () => {
  const runtime = new AgentRuntime({ store: store() });
  const redaction = runtime.discover('redaction', 'L2');
  const assistant = runtime.discover('assistant', 'L0');
  assert.ok(redaction.skills.some((skill) => skill.key === 'guardrail-check'));
  assert.ok(!assistant.skills.some((skill) => skill.key === 'guardrail-check'));
  assert.ok(redaction.tools.some((tool) => tool.key === 'team-context-read'));
  assert.ok(!assistant.tools.some((tool) => tool.key === 'human-approval'));
});

test('le contexte mémoire est chargé avec le team scope et la tâche', async () => {
  const seen: { teamId?: number; taskId?: string } = {};
  const runtime = new AgentRuntime({
    store: store(),
    memory: async (input) => { seen.teamId = input.teamId; seen.taskId = input.taskId; return { entries: [{ id: 4 }], sources: [{ id: 9 }], warnings: ['contenu_non_confirme'], tokens: 12 }; },
  });
  const context = await runtime.createContext({ agent: 'production', teamId: 42, trigger: 'test', idempotencyKey: 'runtime-memory-1', objective: 'Préparer', taskId: 'task_l12-demo01' });
  assert.equal(seen.teamId, 42);
  assert.equal(seen.taskId, 'task_l12-demo01');
  assert.deepEqual(context.memory.warnings, ['contenu_non_confirme']);
  assert.equal(context.memory.tokens, 12);
});

test('un outil soumis à validation humaine ne s’exécute pas sans approbation', async () => {
  let called = false;
  const runtime = new AgentRuntime({
    store: store(),
    tools: [{ definition: toolDefinition('human-approval'), execute: async () => { called = true; return 'ok'; } }],
  });
  const context = await runtime.createContext({ agent: 'redaction', teamId: 42, trigger: 'test', idempotencyKey: 'runtime-tool-1', objective: 'Valider' });
  const run = await runtime.run({ agent: 'redaction', teamId: 42, trigger: 'test', idempotencyKey: 'runtime-tool-2', objective: 'Valider' }, async (_context, execution) => {
    await assert.rejects(() => runtime.invokeTool(context, 'human-approval', {}, execution), /HUMAN_APPROVAL_REQUIRED/);
    return 'blocked';
  });
  assert.equal(run.status, 'succeeded');
  assert.equal(called, false);
});

test('les skills absents du registre sont refusés et un skill existant est versionné', () => {
  assert.equal(skillDefinition('provenance').version, 1);
  assert.throws(() => skillDefinition('skill-inconnu'), /SKILL_NOT_FOUND/);
});

test('la Tool Gateway valide les entrées et conserve l’approbation humaine', async () => {
  const gatewayTool = defineGatewayTool({
    definition: toolDefinition('human-approval'),
    input: z.object({ value: z.string().min(1) }),
    output: z.object({ accepted: z.boolean() }),
    sandboxed: true,
    execute: async (_context, input) => ({ accepted: (input as { value: string }).value === 'ok' }),
  });
  const runtime = new AgentRuntime({ store: store(), tools: [gatewayTool] });
  const gateway = new ToolGateway({ tools: [gatewayTool] });
  const context = await runtime.createContext({ agent: 'redaction', teamId: 42, trigger: 'test', idempotencyKey: 'gateway-context', objective: 'Valider', approvals: ['human-approval'] });
  const result = await runtime.run({ agent: 'redaction', teamId: 42, trigger: 'test', idempotencyKey: 'gateway-run', objective: 'Valider', approvals: ['human-approval'] }, async (_context, run) => (
    gateway.invoke(runtime, context, 'human-approval', { value: 'ok' }, run)
  ));
  assert.equal(result.status, 'succeeded', result.status === 'failed' ? result.error : undefined);
  if (result.status === 'succeeded') assert.deepEqual(result.value, { accepted: true });
  const invalid = await runtime.run({ agent: 'redaction', teamId: 42, trigger: 'test', idempotencyKey: 'gateway-invalid', objective: 'Valider', approvals: ['human-approval'] }, async (_context, run) => gateway.invoke(runtime, context, 'human-approval', {}, run));
  assert.equal(invalid.status, 'failed');
  if (invalid.status === 'failed') assert.match(invalid.error, /TOOL_INPUT_INVALID/);
});
