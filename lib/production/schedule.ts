// Planning des tâches de production (pur, testé seul) : chaque tâche est placée sur les heures de travail de la personne
// qui la réalise, sans chevaucher ses autres tâches, le plus tard possible avant l'échéance (préparé au plus près de
// l'événement), et plus tôt d'elle-même quand la charge l'exige. Faute de temps avant l'échéance : au plus tôt, signalée
// en retard.
import { nextDay, parisInstant, parisParts } from '@/lib/production/time';

export type WorkingHours = { days: number[]; startMinutes: number; endMinutes: number };
export type Interval = { start: Date; end: Date };
export type Placement = Interval & { late: boolean };

/** Heures de production par défaut : du lundi au samedi, 7 h – 19 h (heure de Paris). */
export const DEFAULT_HOURS: WorkingHours = { days: [1, 2, 3, 4, 5, 6], startMinutes: 7 * 60, endMinutes: 19 * 60 };
const SLOT_MINUTES = 15;
const SLOT_MS = SLOT_MINUTES * 60_000;
const HORIZON_DAYS = 120;

/** Créneaux de travail de 15 minutes (leur début) entre deux instants, dans l'ordre. */
export function workingSlots(from: Date, to: Date, hours: WorkingHours = DEFAULT_HOURS): number[] {
  const slots: number[] = [];
  if (to <= from) return slots;
  let day = parisParts(from).day;
  const lastDay = parisParts(to).day;
  // Garde-fou : jamais plus de trois ans de créneaux (une échéance lointaine ne bloque pas la boucle).
  for (let guard = 0; guard <= 3 * 366 && day <= lastDay; guard++, day = nextDay(day)) {
    // Midi sert de repère du jour : les changements d'heure (vers 2 h - 3 h) tombent hors des heures de travail.
    const noon = parisInstant(day, 12 * 60);
    if (!hours.days.includes(parisParts(noon).weekday)) continue;
    for (let minute = hours.startMinutes; minute + SLOT_MINUTES <= hours.endMinutes; minute += SLOT_MINUTES) {
      const start = noon.getTime() + (minute - 12 * 60) * 60_000;
      if (start >= from.getTime() && start + SLOT_MS <= to.getTime()) slots.push(start);
    }
  }
  return slots;
}

const roundUp = (time: number) => Math.ceil(time / SLOT_MS) * SLOT_MS;
const slotsFor = (minutes: number) => Math.max(1, Math.ceil(minutes / SLOT_MINUTES));
const busyAt = (start: number, busy: Interval[]) => busy.some((interval) => start < interval.end.getTime() && start + SLOT_MS > interval.start.getTime());

/** Suites de créneaux libres et consécutifs en temps de travail (une nuit ou un dimanche entre deux ne compte pas). */
function runs(slots: number[], busy: Interval[], needed: number, order: 'latest' | 'earliest'): Interval | null {
  const free = slots.map((start) => !busyAt(start, busy));
  const range = order === 'latest'
    ? Array.from({ length: Math.max(0, slots.length - needed + 1) }, (_, index) => slots.length - needed - index)
    : Array.from({ length: Math.max(0, slots.length - needed + 1) }, (_, index) => index);
  for (const first of range) {
    let ok = true;
    for (let index = first; index < first + needed; index++) if (!free[index]) { ok = false; break; }
    if (ok) return { start: new Date(slots[first]!), end: new Date(slots[first + needed - 1]! + SLOT_MS) };
  }
  return null;
}

/**
 * Cherche d'abord une séquence réellement continue dans une même journée.
 * `workingSlots` est volontairement discontinu entre deux journées : une simple
 * fenêtre sur son tableau pourrait donc annoncer 3 h de travail sur 15 h
 * calendaires (soir + lendemain matin).
 */
function runsWithinDay(slots: number[], busy: Interval[], needed: number, order: 'latest' | 'earliest'): Interval | null {
  const groups: number[][] = [];
  for (const slot of slots) {
    const previous = groups.at(-1);
    if (!previous || slot - previous.at(-1)! > SLOT_MS) groups.push([slot]);
    else previous.push(slot);
  }
  const ordered = order === 'latest' ? [...groups].reverse() : groups;
  for (const group of ordered) {
    const placed = runs(group, busy, needed, order);
    if (placed) return placed;
  }
  return null;
}

/**
 * Place une tâche de `minutes` (temps de travail) : le plus tard possible avant `deadline`, hors des créneaux `busy`.
 * Sans échéance, ou s'il ne reste pas assez de temps avant elle : au plus tôt à partir de maintenant.
 */
export function planBackward(input: { minutes: number; deadline: Date | null; now: Date; busy: Interval[]; hours?: WorkingHours; preferContinuous?: boolean }): Placement {
  const hours = input.hours ?? DEFAULT_HOURS;
  const needed = slotsFor(input.minutes);
  const from = new Date(roundUp(input.now.getTime()));
  if (input.deadline && input.deadline > from) {
    // Au plus près de l'échéance : les 120 derniers jours suffisent presque toujours ; sinon, tout l'intervalle.
    const recent = new Date(Math.max(from.getTime(), input.deadline.getTime() - HORIZON_DAYS * 24 * 3_600_000));
    const slots = workingSlots(recent, input.deadline, hours);
    const before = (input.preferContinuous ? runsWithinDay(slots, input.busy, needed, 'latest') : null)
      ?? runs(slots, input.busy, needed, 'latest')
      ?? (recent > from ? runs(workingSlots(from, input.deadline, hours), input.busy, needed, 'latest') : null);
    if (before) return { ...before, late: false };
  }
  const horizon = new Date(from.getTime() + HORIZON_DAYS * 24 * 3_600_000);
  const soonest = runs(workingSlots(from, horizon, hours), input.busy, needed, 'earliest');
  if (!soonest) throw new Error('Aucun créneau de travail libre dans les quatre prochains mois.');
  return { ...soonest, late: Boolean(input.deadline && soonest.end > input.deadline) };
}

/**
 * Créneau choisi par la personne qui réalise la tâche : départ au premier créneau de travail à partir de `start`, fin
 * après `minutes` de travail. Les chevauchements avec ses autres tâches sont rendus pour être signalés, pas refusés.
 */
export function planFrom(input: { minutes: number; start: Date; deadline: Date | null; busy: Interval[]; hours?: WorkingHours }): Placement & { conflicts: Interval[] } {
  const hours = input.hours ?? DEFAULT_HOURS;
  const needed = slotsFor(input.minutes);
  const from = new Date(Math.floor(input.start.getTime() / SLOT_MS) * SLOT_MS);
  const horizon = new Date(from.getTime() + HORIZON_DAYS * 24 * 3_600_000);
  const slots = workingSlots(from, horizon, hours).slice(0, needed);
  if (slots.length < needed) throw new Error('Aucun créneau de travail à partir de cette date.');
  const placed = { start: new Date(slots[0]!), end: new Date(slots[needed - 1]! + SLOT_MS) };
  const conflicts = input.busy.filter((interval) => slots.some((slot) => slot < interval.end.getTime() && slot + SLOT_MS > interval.start.getTime()));
  return { ...placed, late: Boolean(input.deadline && placed.end > input.deadline), conflicts };
}

/** Échéance par défaut d'une production : le jour de l'événement, à midi (heure de Paris). */
export function defaultDeadline(eventDay: string): Date {
  return parisInstant(eventDay, 12 * 60);
}
