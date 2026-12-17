'use server';

import { revalidatePath } from 'next/cache';
import { requireTeam } from '@/lib/team';
import { flagEnabled } from '@/lib/flags';
import { confirmMemory, consolidateMemory, rejectMemory, resolveMemoryConflict } from '@/lib/memory/service';

export async function decideMemory(formData: FormData) {
  const { user, team } = await requireTeam();
  const id = Number(formData.get('id'));
  const action = formData.get('action');
  if (!Number.isSafeInteger(id) || id <= 0 || (action !== 'confirmer' && action !== 'rejeter')) return;
  if (action === 'confirmer') await confirmMemory(team.id, id, user.id);
  else await rejectMemory(team.id, id, user.id);
  revalidatePath('/dashboard/memoire');
}

export async function resolveMemory(formData: FormData) {
  const { user, team } = await requireTeam();
  const conflictId = Number(formData.get('conflictId'));
  const winnerId = Number(formData.get('winnerId'));
  const resolution = String(formData.get('resolution') ?? '').trim();
  if (!Number.isSafeInteger(conflictId) || conflictId <= 0 || !Number.isSafeInteger(winnerId) || winnerId <= 0 || !resolution) return;
  await resolveMemoryConflict(team.id, conflictId, winnerId, user.id, resolution);
  revalidatePath('/dashboard/memoire');
}

export async function startMemoryConsolidation() {
  const { team } = await requireTeam();
  if (!(await flagEnabled('memory.enabled', team.id)) || !(await flagEnabled('memory.consolidation', team.id))) return;
  await consolidateMemory(team.id, 'manual');
  revalidatePath('/dashboard/memoire');
}
