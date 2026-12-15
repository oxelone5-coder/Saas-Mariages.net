'use server';
import { revalidatePath } from 'next/cache';
import { requireTeam } from '@/lib/team';
import { confirmMemory, rejectMemory, consolidateTeamMemory, resolveConflict, writeMemory } from '@/lib/memory';
import { z } from 'zod';
export async function consolidateMemoryAction(_f?: FormData) { const { team } = await requireTeam(); await consolidateTeamMemory(team.id); revalidatePath('/dashboard/memoire'); }
export async function confirmMemoryAction(formData: FormData) { const { team, user } = await requireTeam(); const id = Number(formData.get('id')); if (Number.isInteger(id)) await confirmMemory(team.id, id, user.id); revalidatePath('/dashboard/memoire'); }
export async function rejectMemoryAction(formData: FormData) { const { team, user } = await requireTeam(); const id = Number(formData.get('id')); if (Number.isInteger(id)) await rejectMemory(team.id, id, user.id); revalidatePath('/dashboard/memoire'); }
export async function resolveConflictAction(formData: FormData) { const { team, user } = await requireTeam(); const conflictId = Number(formData.get('conflictId')); const winnerId = Number(formData.get('winnerId')); if (Number.isInteger(conflictId) && Number.isInteger(winnerId)) await resolveConflict(team.id, conflictId, winnerId, user.id, String(formData.get('resolution') || 'Choix')); revalidatePath('/dashboard/memoire'); }
const s = z.object({ kind: z.enum(['episodic','semantic','procedural','analytic']), title: z.string().min(2).max(240), content: z.string().min(2).max(8000), conceptKey: z.string().max(160).optional() });
export async function addMemoryAction(formData: FormData) {
  const { team, user } = await requireTeam();
  const parsed = s.safeParse({ kind: formData.get('kind'), title: formData.get('title'), content: formData.get('content'), conceptKey: formData.get('conceptKey') || undefined });
  if (!parsed.success) return;
  await writeMemory({ teamId: team.id, kind: parsed.data.kind, title: parsed.data.title, content: parsed.data.content, conceptKey: parsed.data.conceptKey, status: 'confirmed', validatedByUserId: user.id, sourceType: 'user', extractionMethod: 'manual', confidence: 90 });
  revalidatePath('/dashboard/memoire');
}
