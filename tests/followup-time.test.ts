import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidTimeZone, nextFollowUpAt, nextFollowUpFromDays, partsInZone, zonedTimeToUtc } from '@/lib/followup-time';

// Relances : heure locale du prestataire, jours ouvrés par défaut, changements d'heure compris. Calcul pur, sans base.
test('relance : heure locale du prestataire, jours ouvrés par défaut, changements d’heure compris', async (t) => {
  await t.test('heure locale et fuseau', () => {
    // Mercredi 10 juin 2026, 14 h 00 à Paris (12 h UTC) : +3 jours = samedi → lundi 15 juin 9 h (7 h UTC, été).
    const from = new Date('2026-06-10T12:00:00Z');
    const at = nextFollowUpAt(from, 3)!;
    assert.equal(at.toISOString(), '2026-06-15T07:00:00.000Z');
    const p = partsInZone(at, 'Europe/Paris');
    assert.deepEqual([p.day, p.hour, p.minute], [15, 9, 0]);
  });
  await t.test('sans jours ouvrés, un samedi est conservé', () => {
    const at = nextFollowUpAt(new Date('2026-06-10T12:00:00Z'), 3, { followUpWeekdaysOnly: false })!;
    assert.equal(partsInZone(at, 'Europe/Paris').day, 13);
  });
  await t.test('heure d’hiver et d’été : le passage de mars est géré', () => {
    // Vendredi 27 mars 2026 (relance lundi 30 mars, passage à l'heure d'été le dimanche 29) : 9 h = 7 h UTC.
    const at = nextFollowUpAt(new Date('2026-03-27T12:00:00Z'), 3)!;
    assert.equal(at.toISOString(), '2026-03-30T07:00:00.000Z');
    // Décembre (heure d'hiver) : 9 h = 8 h UTC.
    const winter = nextFollowUpAt(new Date('2026-12-16T12:00:00Z'), 1)!;
    assert.equal(winter.toISOString(), '2026-12-17T08:00:00.000Z');
  });
  await t.test('autres fuseaux (La Réunion, Nouvelle-Calédonie) et heure choisie', () => {
    const reunion = nextFollowUpAt(new Date('2026-06-10T00:00:00Z'), 1, { timezone: 'Indian/Reunion', followUpHour: 7 })!;
    assert.equal(reunion.toISOString(), '2026-06-11T03:00:00.000Z', '7 h à La Réunion = 3 h UTC');
    const caledonie = nextFollowUpAt(new Date('2026-06-10T00:00:00Z'), 1, { timezone: 'Pacific/Noumea' })!;
    assert.equal(caledonie.toISOString(), '2026-06-10T22:00:00.000Z', '9 h le lendemain en Nouvelle-Calédonie (UTC+11)');
  });
  await t.test('fuseau invalide ou heure hors bornes : valeurs par défaut, jamais d’exception', () => {
    assert.equal(isValidTimeZone('Mars/Olympus'), false);
    const at = nextFollowUpAt(new Date('2026-06-10T12:00:00Z'), 1, { timezone: 'Mars/Olympus', followUpHour: 99, followUpWeekdaysOnly: null })!;
    assert.equal(at.toISOString(), '2026-06-11T07:00:00.000Z');
  });
  await t.test('délai nul ou négatif : aucune relance ; résultat jamais dans le passé', () => {
    assert.equal(nextFollowUpAt(new Date(), 0), null);
    assert.equal(nextFollowUpAt(new Date(), -2), null);
    assert.equal(nextFollowUpFromDays(new Date(), [3, 7], 2), null, 'plus de relance prévue');
    const now = new Date('2026-06-10T08:00:00Z');
    const sameDay = nextFollowUpAt(now, 0.4, {})!; // arrondi à 0 jour : aujourd'hui 9 h (7 h UTC) est déjà passé
    assert.ok(sameDay.getTime() >= now.getTime());
  });
  await t.test('conversion inverse stable', () => {
    const at = zonedTimeToUtc(2026, 11, 3, 9, 'Europe/Paris');
    assert.equal(at.toISOString(), '2026-11-03T08:00:00.000Z');
  });
});
