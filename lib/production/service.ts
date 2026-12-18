import 'server-only';

import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/lib/db/drizzle';
import {
  leads, quotes, taskFeedback, teamEvents, teamMembers, users, workTasks, type TeamEventKind,
} from '@/lib/db/schema';
import { defaultDeadline, planBackward, planFrom, type Interval, type Placement } from '@/lib/production/schedule';
import { formatDuration, formatSlot } from '@/lib/production/time';

// Tâches partagées de l'équipe : la coordination envoie, la personne qui réalise donne son temps (marge comprise) et la
// tâche se place d'elle-même sur son planning ; elle la valide, la déplace, fait des retours. Chaque étape arrive en direct
// chez l'autre (team_events). Tout est filtré par espace ; seuls la personne qui réalise, celle qui a envoyé la tâche et
// les propriétaires la modifient.

export class ProductionError extends Error {}

export type Actor = { teamId: number; userId: number; isOwner: boolean };

export type Member = { userId: number; name: string; email: string; role: string; job: string | null };

export type TaskSummary = {
  id: number;
  title: string;
  description: string | null;
  kind: string;
  status: 'a_faire' | 'en_cours' | 'terminee';
  durationMinutes: number | null;
  deadlineAt: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  late: boolean;
  assignee: { id: number; name: string } | null;
  createdBy: { id: number; name: string } | null;
  lead: { id: number; coupleName: string; weddingDate: string | null } | null;
  quoteId: number | null;
  doneAt: string | null;
  feedbackCount: number;
};

const nameOf = (row: { name: string | null; email: string } | null | undefined) => row ? (row.name?.trim() || row.email) : null;
const iso = (date: Date | null) => date ? date.toISOString() : null;

/** Membres de l'équipe, avec leur métier (« Cuisinier »…) : à qui confier une tâche. */
export async function teamMembersOf(teamId: number): Promise<Member[]> {
  const rows = await db.select({ userId: users.id, name: users.name, email: users.email, role: teamMembers.role, job: teamMembers.job })
    .from(teamMembers).innerJoin(users, eq(users.id, teamMembers.userId))
    .where(and(eq(teamMembers.teamId, teamId), isNull(users.deletedAt)))
    .orderBy(asc(users.name));
  return rows.map((row) => ({ userId: row.userId, name: nameOf(row)!, email: row.email, role: row.role, job: row.job }));
}

async function memberOrFail(teamId: number, userId: number): Promise<Member> {
  const member = (await teamMembersOf(teamId)).find((row) => row.userId === userId);
  if (!member) throw new ProductionError('Cette personne ne fait pas partie de l’équipe.');
  return member;
}

/** Une indication pour un membre (jamais pour soi-même), lue en direct sur chacun de ses appareils. */
async function notify(teamId: number, recipientId: number | null, actorId: number, kind: TeamEventKind, taskId: number | null, title: string, body?: string) {
  if (!recipientId || recipientId === actorId) return;
  await db.insert(teamEvents).values({ teamId, recipientId, actorId, kind, taskId, title: title.slice(0, 200), body: body ?? null });
}

async function loadTask(teamId: number, taskId: number) {
  const [task] = await db.select().from(workTasks).where(and(eq(workTasks.teamId, teamId), eq(workTasks.id, taskId), isNull(workTasks.deletedAt))).limit(1);
  if (!task) throw new ProductionError('Cette tâche n’existe pas dans votre espace.');
  return task;
}

function assertCanEdit(actor: Actor, task: { assigneeId: number | null; createdById: number | null }) {
  if (actor.isOwner || task.assigneeId === actor.userId || task.createdById === actor.userId) return;
  throw new ProductionError('Seuls la personne qui réalise la tâche, celle qui l’a envoyée et les propriétaires peuvent la modifier.');
}

/** Créneaux déjà pris par cette personne (tâches planifiées non terminées), hors la tâche elle-même. */
async function busyOf(teamId: number, assigneeId: number | null, exceptTaskId: number | null): Promise<Interval[]> {
  if (!assigneeId) return [];
  const rows = await db.select({ id: workTasks.id, start: workTasks.scheduledStart, end: workTasks.scheduledEnd }).from(workTasks)
    .where(and(eq(workTasks.teamId, teamId), eq(workTasks.assigneeId, assigneeId), ne(workTasks.status, 'terminee'), isNull(workTasks.deletedAt), isNotNull(workTasks.scheduledStart), isNotNull(workTasks.scheduledEnd)));
  return rows.filter((row) => row.id !== exceptTaskId).map((row) => ({ start: row.start!, end: row.end! }));
}

async function leadOf(teamId: number, leadId: number | null | undefined) {
  if (!leadId) return null;
  const [lead] = await db.select().from(leads).where(and(eq(leads.teamId, teamId), eq(leads.id, leadId))).limit(1);
  if (!lead) throw new ProductionError('Ce client n’existe pas dans votre espace.');
  return lead;
}

export const TaskInputSchema = z.object({
  title: z.string().trim().min(1, 'Donnez un titre à la tâche.').max(200),
  description: z.string().trim().max(4000).optional().default(''),
  assigneeId: z.number().int().positive().nullable().optional(),
  leadId: z.number().int().positive().nullable().optional(),
  quoteId: z.number().int().positive().nullable().optional(),
  deadlineAt: z.coerce.date().nullable().optional(),
  durationMinutes: z.number().int().min(5).max(7 * 24 * 60).nullable().optional(),
});
export type TaskInput = z.input<typeof TaskInputSchema>;

export const BatchInputSchema = z.object({
  leadId: z.number().int().positive().nullable().optional(),
  quoteId: z.number().int().positive().nullable().optional(),
  deadlineAt: z.coerce.date().nullable().optional(),
  tasks: z.array(z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(4000).optional().default(''),
    assigneeId: z.number().int().positive().nullable().optional(),
  })).min(1, 'Ajoutez au moins une tâche.').max(60),
});

/** Échéance : celle donnée, sinon le jour de l'événement du client (midi), sinon aucune. */
function deadlineFor(given: Date | null | undefined, lead: { weddingDate: string | null } | null): Date | null {
  if (given) return given;
  return lead?.weddingDate ? defaultDeadline(lead.weddingDate) : null;
}

async function validateQuote(teamId: number, quoteId: number | null | undefined, leadId: number | null) {
  if (!quoteId) return null;
  const [quote] = await db.select({ id: quotes.id, leadId: quotes.leadId }).from(quotes).where(and(eq(quotes.teamId, teamId), eq(quotes.id, quoteId))).limit(1);
  if (!quote) throw new ProductionError('Ce devis n’existe pas dans votre espace.');
  if (leadId && quote.leadId !== leadId) throw new ProductionError('Ce devis n’appartient pas à ce client.');
  return quote;
}

const waitingTime = 'Indiquez le temps nécessaire (marge comprise) : la tâche se placera sur votre planning.';

/** Une tâche envoyée à un membre ; avec un temps donné, elle est aussitôt placée sur son planning. */
export async function createTask(actor: Actor, input: TaskInput) {
  const parsed = TaskInputSchema.safeParse(input);
  if (!parsed.success) throw new ProductionError(parsed.error.issues[0]?.message ?? 'Tâche invalide.');
  const data = parsed.data;
  if (data.assigneeId) await memberOrFail(actor.teamId, data.assigneeId);
  const lead = await leadOf(actor.teamId, data.leadId);
  const quote = await validateQuote(actor.teamId, data.quoteId, lead?.id ?? null);
  const deadline = deadlineFor(data.deadlineAt, lead);
  const placement = data.durationMinutes
    ? planBackward({ minutes: data.durationMinutes, deadline, now: new Date(), busy: await busyOf(actor.teamId, data.assigneeId ?? null, null), preferContinuous: true })
    : null;
  const [task] = await db.insert(workTasks).values({
    teamId: actor.teamId, title: data.title, description: data.description || null, kind: 'production',
    leadId: lead?.id ?? null, quoteId: quote?.id ?? (lead ? await signedQuoteOf(actor.teamId, lead.id) : null),
    createdById: actor.userId, assigneeId: data.assigneeId ?? null, durationMinutes: data.durationMinutes ?? null,
    deadlineAt: deadline, scheduledStart: placement?.start ?? null, scheduledEnd: placement?.end ?? null,
    dueDate: deadline ? deadline.toISOString().slice(0, 10) : null,
  }).returning();
  const creator = await nameFor(actor.userId);
  await notify(actor.teamId, task!.assigneeId, actor.userId, 'tache_recue', task!.id, `Nouvelle tâche : ${task!.title}`,
    `${creator} vous l’a envoyée${lead ? ` pour ${lead.coupleName}` : ''}. ${placement ? `Prévue ${formatSlot(placement.start, placement.end)}.` : waitingTime}`);
  return { task: task!, placement };
}

/** Le devis le plus récent du client (signé de préférence) : l'onglet « Devis » de la tâche. */
async function signedQuoteOf(teamId: number, leadId: number): Promise<number | null> {
  const rows = await db.select({ id: quotes.id, status: quotes.status }).from(quotes)
    .where(and(eq(quotes.teamId, teamId), eq(quotes.leadId, leadId))).orderBy(desc(quotes.createdAt)).limit(10);
  return (rows.find((row) => row.status === 'SIGNÉ') ?? rows[0])?.id ?? null;
}

async function nameFor(userId: number): Promise<string> {
  const [row] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  return nameOf(row) ?? 'Un membre de l’équipe';
}

/** Plusieurs tâches d'un coup (les recettes d'un événement) : une seule indication par personne. */
export async function createTasks(actor: Actor, input: z.input<typeof BatchInputSchema>) {
  const parsed = BatchInputSchema.safeParse(input);
  if (!parsed.success) throw new ProductionError(parsed.error.issues[0]?.message ?? 'Liste de tâches invalide.');
  const data = parsed.data;
  const members = new Set((await teamMembersOf(actor.teamId)).map((member) => member.userId));
  for (const task of data.tasks) if (task.assigneeId && !members.has(task.assigneeId)) throw new ProductionError('Une tâche est confiée à quelqu’un qui ne fait pas partie de l’équipe.');
  const lead = await leadOf(actor.teamId, data.leadId);
  const quote = await validateQuote(actor.teamId, data.quoteId, lead?.id ?? null);
  const deadline = deadlineFor(data.deadlineAt, lead);
  const quoteId = quote?.id ?? (lead ? await signedQuoteOf(actor.teamId, lead.id) : null);
  const created = await db.insert(workTasks).values(data.tasks.map((task) => ({
    teamId: actor.teamId, title: task.title, description: task.description || null, kind: 'production' as const,
    leadId: lead?.id ?? null, quoteId, createdById: actor.userId, assigneeId: task.assigneeId ?? null,
    deadlineAt: deadline, dueDate: deadline ? deadline.toISOString().slice(0, 10) : null,
  }))).returning();
  const creator = await nameFor(actor.userId);
  const byAssignee = new Map<number, typeof created>();
  for (const task of created) if (task.assigneeId) byAssignee.set(task.assigneeId, [...(byAssignee.get(task.assigneeId) ?? []), task]);
  for (const [assigneeId, tasks] of byAssignee) {
    const title = tasks.length === 1 ? `Nouvelle tâche : ${tasks[0]!.title}` : `${tasks.length} nouvelles tâches${lead ? ` pour ${lead.coupleName}` : ''}`;
    await notify(actor.teamId, assigneeId, actor.userId, 'tache_recue', tasks[0]!.id, title,
      `${creator} : ${tasks.map((task) => task.title).join(', ').slice(0, 600)}. ${waitingTime}`);
  }
  return created;
}

/** La personne qui réalise donne son temps (marge comprise) : la tâche se place au plus tard avant l'échéance. */
export async function setTaskDuration(actor: Actor, taskId: number, minutes: number): Promise<{ placement: Placement }> {
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 7 * 24 * 60) throw new ProductionError('Indiquez un temps entre 5 minutes et 7 jours.');
  const task = await loadTask(actor.teamId, taskId);
  assertCanEdit(actor, task);
  if (task.status === 'terminee') throw new ProductionError('Cette tâche est déjà terminée.');
  const placement = planBackward({ minutes, deadline: task.deadlineAt, now: new Date(), busy: await busyOf(actor.teamId, task.assigneeId, task.id) });
  await db.update(workTasks).set({ durationMinutes: minutes, scheduledStart: placement.start, scheduledEnd: placement.end, updatedAt: new Date() })
    .where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId)));
  const who = await nameFor(actor.userId);
  const slot = formatSlot(placement.start, placement.end);
  await notify(actor.teamId, task.createdById, actor.userId, placement.late ? 'retard' : 'tache_planifiee', task.id,
    placement.late ? `En retard : ${task.title}` : `${task.title} : ${formatDuration(minutes)}`,
    placement.late ? `${who} a besoin de ${formatDuration(minutes)} : au plus tôt ${slot}, après l’échéance.` : `${who} prévoit ${formatDuration(minutes)}, ${slot}.`);
  if (placement.late) {
    await notify(actor.teamId, task.assigneeId, actor.userId, 'retard', task.id, `En retard : ${task.title}`, `Au plus tôt ${slot}, après l’échéance : prévenez la coordination.`);
  }
  return { placement };
}

/** Réorganisation : la tâche part du créneau choisi ; chevauchements et retard sont signalés, pas refusés. */
export async function rescheduleTask(actor: Actor, taskId: number, start: Date) {
  if (Number.isNaN(start.getTime())) throw new ProductionError('Choisissez un jour et une heure.');
  const task = await loadTask(actor.teamId, taskId);
  assertCanEdit(actor, task);
  if (!task.durationMinutes) throw new ProductionError('Indiquez d’abord le temps nécessaire.');
  if (task.status === 'terminee') throw new ProductionError('Cette tâche est déjà terminée.');
  const placement = planFrom({ minutes: task.durationMinutes, start, deadline: task.deadlineAt, busy: await busyOf(actor.teamId, task.assigneeId, task.id) });
  await db.update(workTasks).set({ scheduledStart: placement.start, scheduledEnd: placement.end, updatedAt: new Date() })
    .where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId)));
  const who = await nameFor(actor.userId);
  const warning = [placement.late ? 'elle finira après l’échéance' : '', placement.conflicts.length ? `${placement.conflicts.length} autre${placement.conflicts.length > 1 ? 's' : ''} tâche${placement.conflicts.length > 1 ? 's' : ''} au même moment` : ''].filter(Boolean).join(', ');
  const others = [task.createdById, task.assigneeId].filter((id): id is number => Boolean(id) && id !== actor.userId);
  for (const recipient of new Set(others)) {
    await notify(actor.teamId, recipient, actor.userId, placement.late ? 'retard' : 'tache_deplacee', task.id, `Déplacée : ${task.title}`,
      `${who} l’a placée ${formatSlot(placement.start, placement.end)}${warning ? ` (${warning})` : ''}.`);
  }
  return placement;
}

/** Tâche terminée (ou rouverte) : la personne qui l'a envoyée le voit aussitôt. */
export async function setTaskDone(actor: Actor, taskId: number, done: boolean) {
  const task = await loadTask(actor.teamId, taskId);
  assertCanEdit(actor, task);
  await db.update(workTasks).set(done
    ? { status: 'terminee', doneAt: new Date(), doneById: actor.userId, updatedAt: new Date() }
    : { status: 'a_faire', doneAt: null, doneById: null, updatedAt: new Date() })
    .where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId)));
  if (done) await notify(actor.teamId, task.createdById, actor.userId, 'tache_terminee', task.id, `Terminée : ${task.title}`, `${await nameFor(actor.userId)} a terminé cette tâche.`);
}

/** Un retour sur la tâche (erreur, question…) : affiché chez la personne qui l'a envoyée, et chez l'autre partie. */
export async function addTaskFeedback(actor: Actor, taskId: number, body: string) {
  const text = body.trim();
  if (!text) throw new ProductionError('Écrivez votre retour.');
  if (text.length > 2000) throw new ProductionError('Retour trop long (2 000 caractères au plus).');
  const task = await loadTask(actor.teamId, taskId);
  await memberOrFail(actor.teamId, actor.userId);
  const [row] = await db.insert(taskFeedback).values({ teamId: actor.teamId, taskId, authorId: actor.userId, body: text }).returning();
  const who = await nameFor(actor.userId);
  for (const recipient of new Set([task.createdById, task.assigneeId])) {
    await notify(actor.teamId, recipient, actor.userId, 'retour', task.id, `Retour sur ${task.title}`, `${who} : ${text.slice(0, 300)}`);
  }
  return row!;
}

/** Confier la tâche à quelqu'un d'autre (la coordination ou un propriétaire). */
export async function assignTask(actor: Actor, taskId: number, assigneeId: number | null) {
  const task = await loadTask(actor.teamId, taskId);
  if (!actor.isOwner && task.createdById !== actor.userId) throw new ProductionError('Seule la personne qui a envoyé la tâche peut la confier à quelqu’un d’autre.');
  if (assigneeId) await memberOrFail(actor.teamId, assigneeId);
  await db.update(workTasks).set({ assigneeId, scheduledStart: null, scheduledEnd: null, durationMinutes: null, updatedAt: new Date() })
    .where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId)));
  await notify(actor.teamId, assigneeId, actor.userId, 'tache_recue', task.id, `Nouvelle tâche : ${task.title}`, `${await nameFor(actor.userId)} vous l’a confiée. ${waitingTime}`);
}

export const TaskUpdateSchema = z.object({
  title: z.string().trim().min(1, 'Donnez un titre à la tâche.').max(200).optional(),
  description: z.string().trim().max(4000).optional(),
  deadlineAt: z.coerce.date().nullable().optional(),
  durationMinutes: z.number().int().min(5, 'Indiquez un temps entre 5 minutes et 7 jours.').max(7 * 24 * 60, 'Indiquez un temps entre 5 minutes et 7 jours.').nullable().optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
});
export type TaskUpdate = z.input<typeof TaskUpdateSchema>;

const sameTime = (a: Date | null | undefined, b: Date | null | undefined) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * Modifier une tâche : titre, description, échéance, durée, personne. Durée ou échéance changées : la tâche se replace ;
 * personne changée : son créneau repart de zéro (la nouvelle personne donne son temps, sauf durée donnée ici).
 * Une tâche terminée ne change que de titre et de description.
 */
export async function updateTask(actor: Actor, taskId: number, input: TaskUpdate) {
  const parsed = TaskUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ProductionError(parsed.error.issues[0]?.message ?? 'Modification invalide.');
  const data = parsed.data;
  const task = await loadTask(actor.teamId, taskId);
  assertCanEdit(actor, task);
  const assigneeChanged = data.assigneeId !== undefined && data.assigneeId !== task.assigneeId;
  if (assigneeChanged) {
    if (!actor.isOwner && task.createdById !== actor.userId) throw new ProductionError('Seule la personne qui a envoyé la tâche peut la confier à quelqu’un d’autre.');
    if (data.assigneeId) await memberOrFail(actor.teamId, data.assigneeId);
  }
  const deadlineChanged = data.deadlineAt !== undefined && !sameTime(data.deadlineAt, task.deadlineAt);
  const durationChanged = data.durationMinutes !== undefined && data.durationMinutes !== task.durationMinutes;
  if (task.status === 'terminee' && (assigneeChanged || deadlineChanged || durationChanged)) {
    throw new ProductionError('Rouvrez la tâche pour changer sa date, sa durée ou la personne.');
  }

  const changed: string[] = [];
  const patch: Partial<typeof workTasks.$inferInsert> = { updatedAt: new Date() };
  if (data.title !== undefined && data.title !== task.title) { patch.title = data.title; changed.push('le titre'); }
  if (data.description !== undefined && (data.description || null) !== task.description) { patch.description = data.description || null; changed.push('la description'); }
  if (assigneeChanged || deadlineChanged || durationChanged) {
    const deadline = deadlineChanged ? data.deadlineAt ?? null : task.deadlineAt;
    const assigneeId = assigneeChanged ? data.assigneeId ?? null : task.assigneeId;
    const minutes = durationChanged ? data.durationMinutes ?? null : assigneeChanged ? null : task.durationMinutes;
    const placement = minutes ? planBackward({ minutes, deadline, now: new Date(), busy: await busyOf(actor.teamId, assigneeId, task.id), preferContinuous: true }) : null;
    Object.assign(patch, {
      deadlineAt: deadline, dueDate: deadline ? deadline.toISOString().slice(0, 10) : null, assigneeId, durationMinutes: minutes,
      scheduledStart: placement?.start ?? null, scheduledEnd: placement?.end ?? null,
    });
    if (deadlineChanged) changed.push('l’échéance');
    if (durationChanged) changed.push('la durée');
    if (assigneeChanged) changed.push('la personne');
  }
  if (!changed.length) return;
  await db.update(workTasks).set(patch).where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId)));

  const title = patch.title ?? task.title;
  const who = await nameFor(actor.userId);
  const list = changed.length > 1 ? `${changed.slice(0, -1).join(', ')} et ${changed.at(-1)}` : changed[0]!;
  for (const recipient of new Set([task.createdById, task.assigneeId])) {
    await notify(actor.teamId, recipient, actor.userId, 'tache_modifiee', task.id, `Modifiée : ${title}`, `${who} a changé ${list}.`);
  }
  if (assigneeChanged && patch.assigneeId) {
    await notify(actor.teamId, patch.assigneeId, actor.userId, 'tache_recue', task.id, `Nouvelle tâche : ${title}`, `${who} vous l’a confiée. ${waitingTime}`);
  }
}

const deleteRight = 'Seuls la personne qui a créé la tâche et les propriétaires peuvent la supprimer.';

/** Supprimer (suppression douce) : la tâche disparaît de partout ; une trace arrive dans le fil des autres. */
export async function deleteTask(actor: Actor, taskId: number) {
  const task = await loadTask(actor.teamId, taskId);
  if (!actor.isOwner && task.createdById !== actor.userId) throw new ProductionError(deleteRight);
  await db.update(workTasks).set({ deletedAt: new Date(), deletedById: actor.userId, updatedAt: new Date() })
    .where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId)));
  const who = await nameFor(actor.userId);
  for (const recipient of new Set([task.createdById, task.assigneeId])) {
    await notify(actor.teamId, recipient, actor.userId, 'tache_supprimee', task.id, `Supprimée : ${task.title}`, `${who} a supprimé cette tâche.`);
  }
}

/** « Annuler » : la tâche revient telle quelle et l'indication de suppression disparaît du fil. */
export async function restoreTask(actor: Actor, taskId: number) {
  const [task] = await db.select().from(workTasks)
    .where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId), isNotNull(workTasks.deletedAt))).limit(1);
  if (!task) throw new ProductionError('Cette tâche n’est pas dans la corbeille de votre espace.');
  if (!actor.isOwner && task.createdById !== actor.userId) throw new ProductionError(deleteRight);
  await db.update(workTasks).set({ deletedAt: null, deletedById: null, updatedAt: new Date() })
    .where(and(eq(workTasks.teamId, actor.teamId), eq(workTasks.id, taskId)));
  await db.delete(teamEvents)
    .where(and(eq(teamEvents.teamId, actor.teamId), eq(teamEvents.taskId, taskId), eq(teamEvents.kind, 'tache_supprimee')));
}

/** Tâches de l'espace (toutes, ou celles d'une personne), du plus urgent au plus lointain. */
export async function listTasks(teamId: number, filter: { assigneeId?: number; leadId?: number; includeDone?: boolean; doneSince?: Date; kind?: 'production' | 'tache' } = {}): Promise<TaskSummary[]> {
  const conditions = [eq(workTasks.teamId, teamId), isNull(workTasks.deletedAt)];
  if (filter.assigneeId) conditions.push(eq(workTasks.assigneeId, filter.assigneeId));
  if (filter.leadId) conditions.push(eq(workTasks.leadId, filter.leadId));
  // Historique : les tâches ouvertes, plus celles terminées depuis `doneSince` (sans tout l'historique de l'espace).
  if (filter.doneSince) conditions.push(or(ne(workTasks.status, 'terminee'), gte(workTasks.doneAt, filter.doneSince))!);
  else if (!filter.includeDone) conditions.push(ne(workTasks.status, 'terminee'));
  if (filter.kind) conditions.push(eq(workTasks.kind, filter.kind));
  const rows = await db.select().from(workTasks).where(and(...conditions)).orderBy(asc(workTasks.scheduledStart), asc(workTasks.deadlineAt), asc(workTasks.id)).limit(500);
  return summarize(teamId, rows);
}

async function summarize(teamId: number, rows: (typeof workTasks.$inferSelect)[]): Promise<TaskSummary[]> {
  if (!rows.length) return [];
  const userIds = [...new Set(rows.flatMap((row) => [row.assigneeId, row.createdById]).filter((id): id is number => Boolean(id)))];
  const leadIds = [...new Set(rows.map((row) => row.leadId).filter((id): id is number => Boolean(id)))];
  const [people, couples, feedback] = await Promise.all([
    userIds.length ? db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, userIds)) : [],
    leadIds.length ? db.select({ id: leads.id, coupleName: leads.coupleName, weddingDate: leads.weddingDate }).from(leads).where(and(eq(leads.teamId, teamId), inArray(leads.id, leadIds))) : [],
    db.select({ taskId: taskFeedback.taskId, n: count() }).from(taskFeedback).where(and(eq(taskFeedback.teamId, teamId), inArray(taskFeedback.taskId, rows.map((row) => row.id)))).groupBy(taskFeedback.taskId),
  ]);
  const person = new Map(people.map((row) => [row.id, { id: row.id, name: nameOf(row)! }]));
  const couple = new Map(couples.map((row) => [row.id, row]));
  const notes = new Map(feedback.map((row) => [row.taskId, Number(row.n)]));
  return rows.map((row) => ({
    id: row.id, title: row.title, description: row.description, kind: row.kind, status: row.status,
    durationMinutes: row.durationMinutes, deadlineAt: iso(row.deadlineAt), scheduledStart: iso(row.scheduledStart), scheduledEnd: iso(row.scheduledEnd),
    late: Boolean(row.status !== 'terminee' && row.deadlineAt && row.scheduledEnd && row.scheduledEnd > row.deadlineAt),
    assignee: row.assigneeId ? person.get(row.assigneeId) ?? null : null,
    createdBy: row.createdById ? person.get(row.createdById) ?? null : null,
    lead: row.leadId ? couple.get(row.leadId) ?? null : null,
    quoteId: row.quoteId, doneAt: iso(row.doneAt), feedbackCount: notes.get(row.id) ?? 0,
  }));
}

/** Fiche d'une tâche : la tâche, le client (onglet Client), le devis (onglet Devis) et les retours. */
export async function taskDetail(teamId: number, taskId: number) {
  const task = await loadTask(teamId, taskId);
  const [summary] = await summarize(teamId, [task]);
  const [lead, quote, feedback] = await Promise.all([
    task.leadId ? db.select({
      id: leads.id, coupleName: leads.coupleName, email: leads.email, phone: leads.phone, weddingDate: leads.weddingDate, guests: leads.guests,
      location: leads.location, budget: leads.budget, message: leads.message, notes: leads.notes, status: leads.status,
    }).from(leads).where(and(eq(leads.teamId, teamId), eq(leads.id, task.leadId))).limit(1).then((rows) => rows[0] ?? null) : null,
    task.quoteId ? db.select().from(quotes).where(and(eq(quotes.teamId, teamId), eq(quotes.id, task.quoteId))).limit(1).then((rows) => rows[0] ?? null) : null,
    db.select({ id: taskFeedback.id, body: taskFeedback.body, createdAt: taskFeedback.createdAt, authorName: users.name, authorEmail: users.email, authorId: taskFeedback.authorId })
      .from(taskFeedback).leftJoin(users, eq(users.id, taskFeedback.authorId))
      .where(and(eq(taskFeedback.teamId, teamId), eq(taskFeedback.taskId, taskId))).orderBy(asc(taskFeedback.id)),
  ]);
  return {
    task: summary!,
    client: lead,
    quote: quote ? {
      id: quote.id, status: quote.status, lines: quote.lines, subtotalCents: quote.subtotalCents, discountCents: quote.discountCents,
      taxCents: quote.taxCents, totalCents: quote.totalCents, validUntil: quote.validUntil, createdAt: quote.createdAt.toISOString(),
    } : null,
    feedback: feedback.map((row) => ({
      id: row.id, body: row.body, createdAt: row.createdAt.toISOString(), authorId: row.authorId,
      author: row.authorEmail ? nameOf({ name: row.authorName, email: row.authorEmail })! : 'Ancien membre',
    })),
  };
}
export type TaskDetail = Awaited<ReturnType<typeof taskDetail>>;

/** Indications d'un membre, les plus récentes d'abord (ou seulement celles arrivées après `afterId`). */
export async function eventsFor(teamId: number, userId: number, options: { afterId?: number; limit?: number } = {}) {
  const conditions = [eq(teamEvents.teamId, teamId), eq(teamEvents.recipientId, userId)];
  if (options.afterId) conditions.push(gt(teamEvents.id, options.afterId));
  const rows = await db.select().from(teamEvents).where(and(...conditions)).orderBy(desc(teamEvents.id)).limit(options.limit ?? 30);
  return rows.map((row) => ({ id: row.id, kind: row.kind, taskId: row.taskId, title: row.title, body: row.body, read: Boolean(row.readAt), createdAt: row.createdAt.toISOString() }));
}
export type TeamEvent = Awaited<ReturnType<typeof eventsFor>>[number];

export async function unreadCount(teamId: number, userId: number): Promise<number> {
  const [row] = await db.select({ n: count() }).from(teamEvents).where(and(eq(teamEvents.teamId, teamId), eq(teamEvents.recipientId, userId), isNull(teamEvents.readAt)));
  return Number(row?.n ?? 0);
}

export async function markEventsRead(teamId: number, userId: number) {
  await db.update(teamEvents).set({ readAt: new Date() }).where(and(eq(teamEvents.teamId, teamId), eq(teamEvents.recipientId, userId), isNull(teamEvents.readAt)));
}

/** Dernière indication de ce membre (point de départ du flux en direct). */
export async function lastEventId(teamId: number, userId: number): Promise<number> {
  const [row] = await db.select({ id: teamEvents.id }).from(teamEvents).where(and(eq(teamEvents.teamId, teamId), eq(teamEvents.recipientId, userId))).orderBy(desc(teamEvents.id)).limit(1);
  return row?.id ?? 0;
}

/** Métier d'un membre (« Cuisinier »…), réglé par un propriétaire. */
export async function setMemberJob(actor: Actor, userId: number, job: string | null) {
  if (!actor.isOwner) throw new ProductionError('Seul un propriétaire peut changer le métier d’un membre.');
  await memberOrFail(actor.teamId, userId);
  const value = job?.trim().slice(0, 60) || null;
  await db.update(teamMembers).set({ job: value }).where(and(eq(teamMembers.teamId, actor.teamId), eq(teamMembers.userId, userId)));
}

/** Tâches planifiées d'une période (Agenda). */
export async function scheduledBetween(teamId: number, from: Date, to: Date): Promise<TaskSummary[]> {
  const rows = await db.select().from(workTasks)
    .where(and(eq(workTasks.teamId, teamId), isNull(workTasks.deletedAt), isNotNull(workTasks.scheduledStart), or(and(gt(workTasks.scheduledEnd, from)), isNull(workTasks.scheduledEnd))))
    .orderBy(asc(workTasks.scheduledStart)).limit(1000);
  return summarize(teamId, rows.filter((row) => row.scheduledStart! < to));
}
