import test from 'node:test';
import assert from 'node:assert/strict';
import { NAVIGATION, SETTINGS, sectionOf } from '@/components/app/navigation';

const entry = (label: string) => {
  const item = NAVIGATION.find((candidate) => candidate.label === label);
  assert.ok(item, `entrée « ${label} » absente`);
  return item;
};

test('menu : neuf entrées, dont les espaces Agents, dans l’ordre de la spécification', () => {
  assert.deepEqual(NAVIGATION.map((item) => item.label), ['Accueil', 'Demandes', 'E-mails', 'Agents', 'Agenda', 'Tâches', 'Devis et contrats', 'Tableur', 'Fichiers']);
  assert.equal(entry('Agents').href, '/dashboard/agents');
});

test('menu : Tâches et Tableur ont leur entrée ; Agenda sans onglets ; Fichiers sans onglet Tableaux', () => {
  assert.equal(entry('Tâches').href, '/dashboard/taches');
  assert.equal(entry('Tâches').counter, 'tasks');
  assert.equal(entry('Tableur').href, '/dashboard/tableur');
  assert.equal(entry('Agenda').tabs, undefined);
  assert.deepEqual(entry('Fichiers').tabs?.map((tab) => tab.label), ['Drive', 'Documents']);
  assert.deepEqual(entry('Demandes').tabs?.map((tab) => tab.label), ['Demandes', 'Clients']);
  assert.deepEqual(entry('Devis et contrats').tabs?.map((tab) => tab.label), ['Prestations', 'Contrats et paiements']);
});

test('menu : l’entrée la plus précise s’allume (ancienne adresse des tâches comprise)', () => {
  assert.equal(sectionOf('/dashboard/agenda/taches')?.label, 'Tâches');
  assert.equal(sectionOf('/dashboard/taches')?.label, 'Tâches');
  assert.equal(sectionOf('/dashboard/agenda')?.label, 'Agenda');
  assert.equal(sectionOf('/dashboard/agents')?.label, 'Agents');
  assert.equal(sectionOf('/dashboard/tableur')?.label, 'Tableur');
  assert.equal(sectionOf('/dashboard/documents/12')?.label, 'Fichiers');
  assert.equal(sectionOf('/dashboard/clients/3')?.label, 'Demandes');
  assert.equal(sectionOf('/dashboard/parametres/ia'), SETTINGS);
  assert.equal(sectionOf('/dashboard')?.label, 'Accueil');
  assert.equal(sectionOf('/ailleurs'), null);
});
