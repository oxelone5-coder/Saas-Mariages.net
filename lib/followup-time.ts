/**
 * Calcul du prochain moment de relance (pure, sans base ni dépendance : importable par les tests, l'application et
 * les workflows). Une relance tombe à une heure locale raisonnable du prestataire, jamais un jour de week-end par
 * défaut : un couple lit sa relance le lundi matin, pas le samedi à 3 h du matin.
 *
 * Le fuseau, l'heure et la règle « jours ouvrés » vivent dans `teams` (timezone, followUpHour, followUpWeekdaysOnly).
 * Un fuseau invalide retombe sur Europe/Paris : on ne casse jamais le cycle de relance pour un réglage fautif.
 */

export type FollowUpSettings = {
  timezone?: string | null;
  followUpHour?: number | null;
  followUpWeekdaysOnly?: boolean | null;
};

export const DEFAULT_FOLLOW_UP = { timezone: 'Europe/Paris', hour: 9, weekdaysOnly: true } as const;

export function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const formatterCache = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

/** Composantes locales (année, mois, jour, heure…) d'un instant dans un fuseau. */
export function partsInZone(date: Date, timeZone: string): Parts {
  const parts: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour! % 24, minute: parts.minute!, second: parts.second! };
}

/** Décalage (ms) du fuseau à un instant donné : heure locale = UTC + décalage. */
export function zoneOffsetMs(date: Date, timeZone: string): number {
  const p = partsInZone(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant UTC correspondant à une heure murale dans un fuseau (deux itérations suffisent pour les changements d'heure). */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, timeZone: string, minute = 0): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute, 0);
  let instant = wall;
  for (let i = 0; i < 2; i++) instant = wall - zoneOffsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

function normalize(settings: FollowUpSettings) {
  const timezone = settings.timezone && isValidTimeZone(settings.timezone) ? settings.timezone : DEFAULT_FOLLOW_UP.timezone;
  const rawHour = settings.followUpHour;
  const hour = typeof rawHour === 'number' && Number.isInteger(rawHour) && rawHour >= 0 && rawHour <= 23 ? rawHour : DEFAULT_FOLLOW_UP.hour;
  const weekdaysOnly = settings.followUpWeekdaysOnly ?? DEFAULT_FOLLOW_UP.weekdaysOnly;
  return { timezone, hour, weekdaysOnly };
}

/**
 * Prochaine relance : `days` jours calendaires plus tard (dans le fuseau du prestataire), à `hour` heure locale ;
 * si `weekdaysOnly`, un samedi glisse au lundi et un dimanche au lundi. `null` si `days` n'est pas un délai positif.
 */
export function nextFollowUpAt(from: Date, days: number, settings: FollowUpSettings = {}): Date | null {
  if (!Number.isFinite(days) || days <= 0) return null;
  const { timezone, hour, weekdaysOnly } = normalize(settings);
  const local = partsInZone(from, timezone);
  const target = new Date(Date.UTC(local.year, local.month - 1, local.day + Math.round(days)));
  if (weekdaysOnly) {
    const weekday = target.getUTCDay(); // 0 = dimanche, 6 = samedi
    if (weekday === 6) target.setUTCDate(target.getUTCDate() + 2);
    else if (weekday === 0) target.setUTCDate(target.getUTCDate() + 1);
  }
  const instant = zonedTimeToUtc(target.getUTCFullYear(), target.getUTCMonth() + 1, target.getUTCDate(), hour, timezone);
  // Jamais dans le passé : si l'heure murale visée n'existe pas (changement d'heure), on relance au plus tôt.
  return instant.getTime() > from.getTime() ? instant : new Date(from.getTime());
}

/** Prochaine relance d'après les réglages d'un espace (nombre de relances déjà envoyées indexe `followUpDays`). */
export function nextFollowUpFromDays(from: Date, followUpDays: readonly number[] | null | undefined, alreadySent: number, settings: FollowUpSettings = {}): Date | null {
  const days = followUpDays?.[alreadySent];
  return typeof days === 'number' ? nextFollowUpAt(from, days, settings) : null;
}
