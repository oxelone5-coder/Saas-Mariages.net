import 'server-only';
import { AGENT_PERMISSIONS } from './types';
import { createAiDraft } from '@/lib/leads/service';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { leads, teams } from '@/lib/db/schema';
export async function runRedactionAgent(teamId: number, leadId: number, mode: 'reponse' | 'relance' = 'reponse', instruction?: string) {
  void AGENT_PERMISSIONS.redaction;
  const team = (await db.select().from(teams).where(eq(teams.id, teamId)).limit(1))[0];
  const lead = (await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.teamId, teamId))).limit(1))[0];
  if (!team || !lead) return { ok: false as const, error: 'not_found' };
  const result = await createAiDraft(team, lead, mode, instruction);
  return { ...result, agent: 'redaction' as const, canSendEmail: false };
}
