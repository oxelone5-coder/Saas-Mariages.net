import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { leads, teams } from '@/lib/db/schema';
import { handleNewLead } from '@/lib/leads/service';
import { claimOutboxEvents, markOutboxFailed, markOutboxProcessed } from './service';
export async function dispatchOutbox(limit = 20) {
  const events = await claimOutboxEvents(limit);
  let processed = 0, failed = 0;
  for (const event of events) {
    try {
      if (event.eventType === 'lead.created') {
        const team = (await db.select().from(teams).where(eq(teams.id, event.teamId)).limit(1))[0];
        const lead = (await db.select().from(leads).where(eq(leads.id, event.aggregateId)).limit(1))[0];
        if (!team || !lead || lead.teamId !== event.teamId) throw new Error('lead_or_team_missing');
        await handleNewLead(team, lead);
      }
      await markOutboxProcessed(event.id); processed++;
    } catch (error) {
      await markOutboxFailed(event.id, error instanceof Error ? error.message : 'unknown', event.attempts); failed++;
    }
  }
  return { claimed: events.length, processed, failed };
}
