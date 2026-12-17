import 'server-only';

import { generateDueReports } from '@/lib/reports/service';
import { notifyDueFollowUps, processDueFollowUps } from './service';
import { temporalClient } from '@/lib/workflows/client';
import { purgeOutbox } from '@/lib/outbox/service';
import { db } from '@/lib/db/drizzle';
import { teams } from '@/lib/db/schema';
import { consolidateMemory } from '@/lib/memory/service';
import { flagEnabled } from '@/lib/flags';

/**
 * Entretien quotidien, exécuté par un planificateur Temporal (`maintenance-quotidienne`) ou par la route cron.
 * Idempotent : le même jour, une seconde exécution ne crée pas de second rapport ni de seconde relance (clés d'envoi).
 * Émetteur unique des relances : avec Temporal joignable, chaque demande a son workflow ; le cron ne les traite
 * que lorsque Temporal est indisponible, avec les mêmes clés d'idempotence (aucun doublon pendant la bascule).
 */
export async function runDailyMaintenance(now = new Date()) {
  const reports = await generateDueReports(now);
  const notified = await notifyDueFollowUps(now);
  const temporal = await temporalClient();
  const followUps = temporal
    ? { emitter: 'temporal' as const, due: 0, sent: 0, skipped: 0 }
    : { emitter: 'cron' as const, ...(await processDueFollowUps(now)) };
  const purged = await purgeOutbox();
  const memory = await consolidateAllTeams();
  return { reports, notified, followUps, purged, memory };
}

/** Une seule activité parcourt les équipes ; la mémoire reste strictement team-scoped. */
async function consolidateAllTeams() {
  if (!(await flagEnabled('memory.consolidation'))) return { enabled: false, runs: 0, merged: 0, conflicts: 0 };
  const allTeams = await db.select({ id: teams.id }).from(teams);
  let merged = 0;
  let conflicts = 0;
  for (const team of allTeams) {
    const run = await consolidateMemory(team.id, db);
    merged += run.merged;
    conflicts += run.conflicts;
  }
  return { enabled: true, runs: allTeams.length, merged, conflicts };
}
