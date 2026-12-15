import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { businessProfiles, leadMessages, leads, memoryConsolidationRuns, memoryEntries } from '@/lib/db/schema';
import { compileKnowledge, type KnowledgeLead } from '@/lib/ai/knowledge';
import { writeMemory } from './write';
import type { ConsolidationReport } from './types';
export async function consolidateTeamMemory(teamId: number): Promise<ConsolidationReport> {
  const [run] = await db.insert(memoryConsolidationRuns).values({ teamId, status: 'running' }).returning();
  const report: ConsolidationReport = { proposed: 0, confirmed: 0, conflicts: 0, deprecated: 0, details: [] };
  try {
    const profile = (await db.select().from(businessProfiles).where(eq(businessProfiles.teamId, teamId)).limit(1))[0];
    if (profile) {
      const seeds: Array<{ key: string; title: string; content: string; tags: string[]; pricing?: boolean }> = [];
      if (profile.trade) seeds.push({ key: 'profile.trade', title: 'Métier déclaré', content: profile.trade, tags: ['profil'] });
      if (profile.city || profile.serviceArea) seeds.push({ key: 'profile.area', title: "Zone d'intervention", content: [profile.city, profile.serviceArea].filter(Boolean).join(' — '), tags: ['profil'] });
      if (profile.offers) seeds.push({ key: 'profile.offers', title: 'Prestations', content: profile.offers.slice(0, 4000), tags: ['profil'] });
      if (profile.pricing) seeds.push({ key: 'profile.pricing', title: 'Tarification (à confirmer)', content: profile.pricing.slice(0, 4000), tags: ['tarifs'], pricing: true });
      if (profile.tone) seeds.push({ key: 'profile.tone', title: 'Ton', content: profile.tone, tags: ['profil'] });
      for (const seed of seeds) {
        const existing = (await db.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, teamId), eq(memoryEntries.conceptKey, seed.key), eq(memoryEntries.status, 'confirmed'))).limit(1))[0];
        if (existing && existing.content === seed.content) continue;
        const result = await writeMemory({ teamId, kind: 'semantic', conceptKey: seed.key, title: seed.title, content: seed.content, tags: seed.tags, sourceType: 'business_profile', sourceId: String(teamId), extractionMethod: 'consolidation', confidence: seed.pricing ? 55 : 75, status: 'proposed', supersedesId: existing && existing.content !== seed.content ? existing.id : null });
        report.proposed++;
        if (result.conflictId) report.conflicts++;
        report.details.push(seed.key);
      }
    }
    const leadRows = await db.select().from(leads).where(eq(leads.teamId, teamId)).orderBy(desc(leads.createdAt)).limit(300);
    if (leadRows.length >= 3) {
      const messages = await db.select({ leadId: leadMessages.leadId, kind: leadMessages.kind, body: leadMessages.body, createdAt: leadMessages.createdAt, isFollowUp: leadMessages.isFollowUp }).from(leadMessages).where(eq(leadMessages.teamId, teamId));
      const byLead = new Map<number, KnowledgeLead['messages']>();
      for (const m of messages) {
        if (m.kind !== 'received' && m.kind !== 'sent') continue;
        const list = byLead.get(m.leadId) ?? [];
        list.push({ kind: m.kind as 'received' | 'sent', body: m.body, createdAt: m.createdAt, isFollowUp: m.isFollowUp });
        byLead.set(m.leadId, list);
      }
      const knowledge = compileKnowledge(leadRows.map((row) => ({ status: row.status, budget: row.budget, signedAmount: row.signedAmount, createdAt: row.createdAt, firstResponseAt: row.firstResponseAt, messages: byLead.get(row.id) ?? [] })));
      if (knowledge.winRate != null) {
        await writeMemory({ teamId, kind: 'analytic', conceptKey: 'analytics.win_rate', title: 'Taux de signature', content: `Taux de signature : ${Math.round(knowledge.winRate * 100)}% sur ${knowledge.totalLeads} demandes.`, structured: { winRate: knowledge.winRate }, sourceType: 'analytics', extractionMethod: 'consolidation', confidence: 70, status: 'confirmed', tags: ['analytics'] });
        report.confirmed++;
      }
    }
    for (const lead of leadRows.filter((l) => l.status === 'gagne' || l.status === 'perdu').slice(0, 15)) {
      const key = `episode.lead.${lead.id}.${lead.status}`;
      if ((await db.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, teamId), eq(memoryEntries.conceptKey, key))).limit(1))[0]) continue;
      await writeMemory({ teamId, kind: 'episodic', conceptKey: key, title: `${lead.status === 'gagne' ? 'Signé' : 'Perdu'} — ${lead.coupleName}`, content: `${lead.coupleName}${lead.weddingDate ? ` · ${lead.weddingDate}` : ''}${lead.signedAmount ? ` · ${lead.signedAmount} €` : ''}`, subjectType: 'lead', subjectId: lead.id, sourceType: 'lead', sourceId: String(lead.id), extractionMethod: 'consolidation', confidence: 80, status: 'confirmed', tags: ['episode', lead.status] });
      report.confirmed++;
    }
    await db.update(memoryConsolidationRuns).set({ status: 'completed', proposedCount: report.proposed, confirmedCount: report.confirmed, conflictCount: report.conflicts, report: report as unknown as Record<string, unknown>, finishedAt: new Date() }).where(eq(memoryConsolidationRuns.id, run.id));
  } catch (e) {
    await db.update(memoryConsolidationRuns).set({ status: 'failed', report: { error: e instanceof Error ? e.message : 'unknown' }, finishedAt: new Date() }).where(eq(memoryConsolidationRuns.id, run.id));
    throw e;
  }
  return report;
}
