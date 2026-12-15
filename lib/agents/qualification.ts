import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { leads } from '@/lib/db/schema';
import { AGENT_PERMISSIONS } from './types';
export async function runQualificationAgent(teamId: number, leadId: number) {
  void AGENT_PERMISSIONS.qualification;
  const lead = (await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.teamId, teamId))).limit(1))[0];
  if (!lead) return { ok: false as const, error: 'lead_not_found' };
  const missing: string[] = [];
  if (!lead.email) missing.push('email');
  if (!lead.weddingDate) missing.push('date_mariage');
  if (!lead.location) missing.push('lieu');
  if (!lead.budget) missing.push('budget');
  if (!lead.guests) missing.push('invites');
  if (!lead.message) missing.push('message');
  return { ok: true as const, teamId, leadId, coupleName: lead.coupleName, status: lead.status, missing, signals: { dateConflict: lead.dateConflict, hasEmail: Boolean(lead.email), source: lead.source }, invented: false };
}
