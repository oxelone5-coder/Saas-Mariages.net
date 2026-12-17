'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/drizzle';
import { reconcileEmailSend } from '@/lib/email-send';
import { retryOutboxEvent } from '@/lib/outbox/service';
import { requireTeam } from '@/lib/team';

export async function reconcileEmailAction(formData: FormData) {
  const { team, user, role } = await requireTeam();
  if (role !== 'owner') return;
  const id = Number(formData.get('id'));
  const outcome = formData.get('outcome');
  if (!Number.isInteger(id) || (outcome !== 'sent' && outcome !== 'failed')) return;
  await reconcileEmailSend(db, { teamId: team.id, id, userId: user.id, outcome });
  revalidatePath('/dashboard/systeme');
}

export async function retryOutboxAction(formData: FormData) {
  const { team, role } = await requireTeam();
  if (role !== 'owner') return;
  const id = Number(formData.get('id'));
  if (!Number.isInteger(id)) return;
  await retryOutboxEvent(db, id, team.id);
  revalidatePath('/dashboard/systeme');
}
