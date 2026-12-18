import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultDeadline, planBackward, planFrom, workingSlots } from '@/lib/production/schedule';
import { formatDuration, formatSlot, parisInstant, parisParts, parseDuration } from '@/lib/production/time';

const paris = (day: string, hhmm: string) => {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return parisInstant(day, hours! * 60 + minutes!);
};
const local = (date: Date) => `${parisParts(date).day} ${String(Math.floor(parisParts(date).minutes / 60)).padStart(2, '0')}:${String(parisParts(date).minutes % 60).padStart(2, '0')}`;

test('heure de Paris, été comme hiver, quel que soit le fuseau de la machine', () => {
  assert.equal(paris('2026-11-14', '07:00').toISOString(), '2026-11-14T06:00:00.000Z', 'hiver : UTC+1');
  assert.equal(paris('2026-07-14', '07:00').toISOString(), '2026-07-14T05:00:00.000Z', 'été : UTC+2');
  assert.equal(paris('2026-03-29', '12:00').toISOString(), '2026-03-29T10:00:00.000Z', 'jour du passage à l’heure d’été');
  assert.deepEqual(parisParts(new Date('2026-11-14T23:30:00Z')), { day: '2026-11-15', minutes: 30, weekday: 7, offset: 60 });
  assert.equal(formatSlot(paris('2026-11-10', '14:00'), paris('2026-11-10', '16:30')), 'mardi 10 novembre, 14:00 → 16:30');
  assert.equal(formatDuration(150), '2 h 30');
  assert.equal(formatDuration(45), '45 min');
});

test('temps saisi par le cuisinier', () => {
  for (const [text, minutes] of [['2h30', 150], ['2 h 30', 150], ['1,5 h', 90], ['90', 90], ['45 min', 45], ['3h', 180], ['1 jour', 1440], ['2 heures', 120]] as const) {
    assert.equal(parseDuration(text), minutes, text);
  }
  for (const text of ['', 'vite', '0', '3 min', '9 jours']) assert.equal(parseDuration(text), null, text);
});

test('créneaux : heures de travail seulement, pas le dimanche', () => {
  const slots = workingSlots(paris('2026-11-14', '18:00'), paris('2026-11-16', '08:00'));
  assert.deepEqual(slots.map((slot) => local(new Date(slot))), ['2026-11-14 18:00', '2026-11-14 18:15', '2026-11-14 18:30', '2026-11-14 18:45', '2026-11-16 07:00', '2026-11-16 07:15', '2026-11-16 07:30', '2026-11-16 07:45']);
});

test('placée au plus tard avant l’événement, sans chevaucher les autres tâches', () => {
  const now = paris('2026-11-09', '09:10');
  const deadline = defaultDeadline('2026-11-14');
  assert.equal(local(deadline), '2026-11-14 12:00');
  const first = planBackward({ minutes: 150, deadline, now, busy: [] });
  assert.deepEqual([local(first.start), local(first.end), first.late], ['2026-11-14 09:30', '2026-11-14 12:00', false]);
  // La suivante se place juste avant, puis une longue déborde sur la veille (le temps de travail se poursuit le matin).
  const second = planBackward({ minutes: 60, deadline, now, busy: [first] });
  assert.deepEqual([local(second.start), local(second.end)], ['2026-11-14 08:30', '2026-11-14 09:30']);
  const third = planBackward({ minutes: 4 * 60, deadline, now, busy: [first, second] });
  assert.deepEqual([local(third.start), local(third.end)], ['2026-11-13 16:30', '2026-11-14 08:30']);
});

test('durée courte : préfère un créneau continu plutôt que de traverser la nuit', () => {
  const placed = planBackward({ minutes: 180, deadline: paris('2026-12-23', '09:00'), now: paris('2026-12-18', '09:00'), busy: [], preferContinuous: true });
  assert.deepEqual([local(placed.start), local(placed.end), placed.end.getTime() - placed.start.getTime()], ['2026-12-22 16:00', '2026-12-22 19:00', 180 * 60_000]);
});

test('pas assez de temps avant l’échéance : au plus tôt, et signalée en retard', () => {
  const now = paris('2026-11-13', '17:00');
  const placed = planBackward({ minutes: 6 * 60, deadline: defaultDeadline('2026-11-14'), now, busy: [] });
  assert.deepEqual([local(placed.start), local(placed.end), placed.late], ['2026-11-13 18:00', '2026-11-14 12:00', false], 'tient encore, de justesse (1 h la veille au soir, 5 h le matin)');
  const tooLong = planBackward({ minutes: 10 * 60, deadline: defaultDeadline('2026-11-14'), now, busy: [] });
  assert.equal(tooLong.late, true);
  assert.equal(local(tooLong.start), '2026-11-13 17:00');
  const noDeadline = planBackward({ minutes: 30, deadline: null, now: paris('2026-11-15', '10:00'), busy: [] });
  assert.deepEqual([local(noDeadline.start), noDeadline.late], ['2026-11-16 07:00', false], 'dimanche : lundi matin');
});

test('réorganisation par le cuisinier : son créneau, les chevauchements signalés', () => {
  const other = { start: paris('2026-11-12', '10:00'), end: paris('2026-11-12', '11:00') };
  const moved = planFrom({ minutes: 90, start: paris('2026-11-12', '09:40'), deadline: defaultDeadline('2026-11-14'), busy: [other] });
  assert.deepEqual([local(moved.start), local(moved.end), moved.late, moved.conflicts.length], ['2026-11-12 09:30', '2026-11-12 11:00', false, 1]);
  const evening = planFrom({ minutes: 60, start: paris('2026-11-12', '18:30'), deadline: null, busy: [] });
  assert.deepEqual([local(evening.start), local(evening.end)], ['2026-11-12 18:30', '2026-11-13 07:30'], 'la suite le lendemain matin');
});

test('échéance lointaine (mariage dans sept mois) : placée juste avant, pas au bout de quatre mois', () => {
  const placed = planBackward({ minutes: 150, deadline: defaultDeadline('2027-06-14'), now: paris('2026-11-07', '08:00'), busy: [] });
  assert.deepEqual([local(placed.start), local(placed.end), placed.late], ['2027-06-14 09:30', '2027-06-14 12:00', false]);
});
