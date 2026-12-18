import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_DEFINITIONS } from '@/lib/control/runner';
import { AGENT_WORKSPACES } from '@/lib/agents/workspaces';

const expectedNames = Object.keys(AGENT_DEFINITIONS).sort();

test('les workspaces couvrent exactement les huit rôles déclarés par le runner', () => {
  assert.deepEqual(Object.keys(AGENT_WORKSPACES).sort(), expectedNames);
  for (const [name, workspace] of Object.entries(AGENT_WORKSPACES)) {
    assert.equal(workspace.name, name);
    assert.ok(workspace.title.trim(), `${name}: titre manquant`);
    assert.ok(workspace.summary.trim(), `${name}: description manquante`);
    assert.ok(workspace.capabilities.length > 0, `${name}: périmètre non décrit`);
    assert.ok(workspace.actions.length > 0, `${name}: aucun accès métier`);
    assert.equal(new Set(workspace.actions.map((action) => action.href)).size, workspace.actions.length, `${name}: accès dupliqué`);
    for (const action of workspace.actions) {
      assert.ok(action.href.startsWith('/dashboard/'), `${name}: l’action doit rester dans Aumatly`);
      assert.ok(action.label.trim() && action.purpose.trim(), `${name}: action insuffisamment explicitée`);
    }
  }
});

test('chaque workspace renvoie vers l’outil métier spécialisé correspondant', () => {
  assert.ok(AGENT_WORKSPACES.redaction.actions.some((action) => action.href === '/dashboard/demandes'));
  assert.ok(AGENT_WORKSPACES.tri.actions.some((action) => action.href === '/dashboard/emails?verifier=1'));
  assert.ok(AGENT_WORKSPACES['tri-drive'].actions.some((action) => action.href === '/dashboard/fichiers'));
  assert.ok(AGENT_WORKSPACES.compte_rendu.actions.some((action) => action.href === '/dashboard/documents'));
  assert.ok(AGENT_WORKSPACES.mise_en_place.actions.some((action) => action.href === '/dashboard/profil'));
  assert.ok(AGENT_WORKSPACES.production.actions.some((action) => action.href === '/dashboard/taches'));
  assert.ok(AGENT_WORKSPACES.assistance.actions.some((action) => action.href === '/dashboard/aide'));
  assert.ok(AGENT_WORKSPACES.assistant.actions.some((action) => action.href === '/dashboard/fichiers'));
  assert.ok(AGENT_WORKSPACES.assistant.actions.some((action) => action.href === '/dashboard/parametres/ia'));
});
