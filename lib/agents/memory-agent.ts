import 'server-only';
import { AGENT_PERMISSIONS } from './types';
import { searchMemory, writeMemory, consolidateTeamMemory } from '@/lib/memory';
export async function runMemoryAgent(teamId: number, action: 'search' | 'consolidate', q?: string) {
  void AGENT_PERMISSIONS.memory;
  if (action === 'consolidate') {
    const report = await consolidateTeamMemory(teamId);
    return { ok: true as const, report, note: 'Tarifs restent en proposed jusqu\'\u00e0 confirmation humaine' };
  }
  const entries = await searchMemory({ teamId, q, currentOnly: true, limit: 30 });
  return { ok: true as const, entries };
}
export async function proposeMemoryFromAgent(teamId: number, title: string, content: string, conceptKey?: string) {
  void AGENT_PERMISSIONS.memory;
  const isPricing = (conceptKey || '').includes('pricing') || title.toLowerCase().includes('tarif');
  return writeMemory({ teamId, kind: 'semantic', title, content, conceptKey, status: 'proposed', sourceType: 'agent_memory', extractionMethod: 'agent', confidence: isPricing ? 40 : 60 });
}
