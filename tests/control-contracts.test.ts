import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENT_DEFINITIONS } from '../lib/control/runner';
import { AGENT_REGISTRY, MissionPlanSchema, canUseTool, validateMissionPlan } from '../lib/control/contracts';

const basePlan = (): any => ({
  mission: {
    id: 101, teamId: 7, objective: 'Préparer une réponse', status: 'planned', createdBy: 'human:1',
    idempotencyKey: 'mission-key-123', agent: { name: 'redaction', version: 3 }, metadata: {},
  },
  tasks: [{
    id: 201, missionId: 101, teamId: 7, title: 'Rédiger', status: 'ready',
    assignedAgent: { name: 'redaction', version: 3 }, dependsOn: [], input: {},
  }],
  handoffs: [],
});

test('le registry contient exactement les huit définitions existantes', () => {
  assert.deepEqual(Object.keys(AGENT_REGISTRY.agents).sort(), Object.keys(AGENT_DEFINITIONS).sort());
  for (const name of Object.keys(AGENT_DEFINITIONS)) {
    assert.deepEqual(AGENT_REGISTRY.agents[name as keyof typeof AGENT_DEFINITIONS].definition, AGENT_DEFINITIONS[name as keyof typeof AGENT_DEFINITIONS]);
  }
});

test('un plan valide conserve le team scope et ses dépendances', () => {
  const plan = validateMissionPlan(basePlan());
  assert.equal(plan.mission.teamId, 7);
  assert.equal(plan.tasks[0]!.assignedAgent.name, 'redaction');
});

test('les plans inter-équipes sont rejetés', () => {
  const invalid = basePlan();
  invalid.tasks[0]!.teamId = 8;
  assert.throws(() => validateMissionPlan(invalid), /MISSION_TEAM_SCOPE|TASK_TEAM_SCOPE/);
});

test('les dépendances inconnues et auto-référencées sont rejetées', () => {
  const unknown = basePlan();
  unknown.tasks[0]!.dependsOn = [202];
  assert.throws(() => validateMissionPlan(unknown), /TASK_DEPENDENCY_INVALID/);
  const self = basePlan();
  self.tasks[0]!.dependsOn = [201];
  assert.throws(() => validateMissionPlan(self), /TASK_DEPENDENCY_INVALID/);
});

test('les outils soumis à validation humaine ne sont pas autorisés en L0', () => {
  assert.equal(canUseTool('assistant', 'team-context-read', 'L0'), true);
  assert.equal(canUseTool('assistant', 'human-approval', 'L0'), false);
  assert.equal(canUseTool('redaction', 'human-approval', 'L1'), true);
  assert.equal(MissionPlanSchema.safeParse(basePlan()).success, true);
});

test('les IDs string de transport sont normalisés en IDs entiers des tables mission', () => {
  const payload = basePlan();
  payload.mission.id = '101';
  payload.tasks[0]!.id = '201';
  payload.tasks[0]!.missionId = '101';
  const parsed = MissionPlanSchema.parse(payload);
  assert.equal(parsed.mission.id, 101);
  assert.equal(parsed.tasks[0]!.id, 201);
  assert.equal(parsed.tasks[0]!.missionId, 101);
});
