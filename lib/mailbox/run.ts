import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { teams } from '@/lib/db/schema';
import { googleCredentials } from '@/lib/google/oauth';
import { ingestForTeam } from '@/lib/leads/ingest';
import { triageClassifier } from '@/lib/ai/triage-llm';
import { currentPolicy } from '@/lib/control/runner';
import { AUTONOMY_LEVELS } from '@/lib/db/schema';
import { drizzleControlStore } from '@/lib/control/store';
import { gmailDestinations, syncMailbox, type SyncDeps, type SyncStats } from './sync';

export function liveSyncDeps(): SyncDeps {
  return {
    credentials: googleCredentials(),
    classify: triageClassifier,
    canApply: async () => {
      try {
        const policy = await currentPolicy(drizzleControlStore(db as never), 'tri');
        return policy.canRun && AUTONOMY_LEVELS.indexOf(policy.autonomy) >= AUTONOMY_LEVELS.indexOf('L1');
      } catch { return false; }
    },
    handlers: {
      async ingest(teamId, message) {
        const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
        if (!team) return { leadId: null };
        const result = await ingestForTeam(team, message);
        if (result.status === 'created') {
          return { leadId: result.leadId };
        }
        return { leadId: result.status === 'attached' ? result.leadId : null };
      },
    },
  };
}

export async function syncAllMailboxes(teamId: number | undefined = undefined) {
  const out = [];
  const deps = liveSyncDeps();
  for (const destination of await gmailDestinations(db, teamId)) {
    out.push({ destinationId: destination.id, stats: await syncMailbox(db, destination.teamId, destination.id, deps) });
  }
  return out;
}

export async function runRefreshScan(teamId: number, deps: any = undefined) {
  const usedDeps = deps || liveSyncDeps();
  const results = [];
  for (const destination of await gmailDestinations(db, teamId)) {
    results.push({ destinationId: destination.id, stats: await syncMailbox(db, destination.teamId, destination.id, usedDeps) });
  }
  const errors = [];
  let read = 0;
  let leads = 0;
  for (const result of results) {
    read += result.stats.read || 0;
    leads += result.stats.leads || 0;
    if (result.stats.status === 'erreur' || result.stats.status === 'a_reconnecter') {
      errors.push('Boite ' + result.destinationId + ' : ' + result.stats.status);
    }
  }
  return { destinations: results.length, errors: errors, read: read, leads: leads };
}
