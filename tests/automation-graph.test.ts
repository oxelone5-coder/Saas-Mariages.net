import assert from 'node:assert/strict';
import test from 'node:test';
import { automationGraphSchema, parseAutomationGraph } from '@/lib/automations/graph';

const node = (id: string, type: 'declencheur' | 'fin') => ({ id, type, label: id, x: 10, y: 20, config: {} });
const valid = { version: 1 as const, nodes: [node('start', 'declencheur'), node('end', 'fin')], edges: [{ id: 'edge', from: 'start', to: 'end' }] };

test('graphe automatisation : contrat minimal valide et typé', () => {
  const parsed = parseAutomationGraph(valid);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.nodes.length, 2);
  assert.equal(parsed.edges[0]?.to, 'end');
});

test('graphe automatisation : exige un déclencheur et une fin', () => {
  const result = automationGraphSchema.safeParse({ version: 1, nodes: [node('only', 'fin')], edges: [] });
  assert.equal(result.success, false);
  assert.match(result.success ? '' : result.error.issues.map((issue) => issue.message).join(' '), /déclencheur/);
});

test('graphe automatisation : refuse les identifiants dupliqués et les liaisons orphelines', () => {
  const duplicate = automationGraphSchema.safeParse({ version: 1, nodes: [node('same', 'declencheur'), node('same', 'fin')], edges: [] });
  assert.equal(duplicate.success, false);
  const orphan = automationGraphSchema.safeParse({ ...valid, edges: [{ id: 'bad', from: 'start', to: 'missing' }] });
  assert.equal(orphan.success, false);
});
