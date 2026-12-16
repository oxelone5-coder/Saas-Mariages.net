'use server';

import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { NewAgendaEvent } from '@/components/app/agenda-calendar';
import { db } from '@/lib/db/drizzle';
import { publishBlockedDateChange } from '@/lib/outbox/publish';
import { blockedDates, leads } from '@/lib/db/schema';
import { getLeadForTeam } from '@/lib/leads/service';
import { createCalendarEvent, createLeadCalendarEvent, deleteCalendarEvent, GoogleCalendarError, updateCalendarEvent } from '@/lib/calendar/google';
import { GoogleConnectionError, googleDestinationsForTeam } from '@/lib/google/connection';
import { requireTeam } from '@/lib/team';

export type CalendarActionState = { error?: string; success?: string; url?: string };

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide.');
const formTime = z.preprocess((value) => (value === '' || value === undefined ? null : value), time.nullable());
const hoursInOrder = (event: { startTime: string | null; endTime: string | null }) =>
  (event.startTime === null) === (event.endTime === null) && (!event.startTime || event.endTime! > event.startTime);
const HOURS_MESSAGE = 'Indiquez une heure de début et une heure de fin après celle-ci, ou aucune pour toute la journée.';

const googleEventSchema = z.object({
  destinationId: z.coerce.number().int().positive(),
  summary: z.string().trim().min(1, 'Indiquez un titre.').max(200),
  day: z.iso.date('Date invalide.'),
  location: z.string().trim().max(200).optional().default(''),
  startTime: formTime,
  endTime: formTime,
}).refine(hoursInOrder, { message: HOURS_MESSAGE });

export async function updateGoogleCalendarEventAction(_: CalendarActionState, formData: FormData): Promise<CalendarActionState> {
  const { team } = await requireTeam();
  const parsed = googleEventSchema.safeParse(Object.fromEntries(formData));
  const eventId = String(formData.get('eventId') ?? '');
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Événement invalide.' };
  if (!/^[a-zA-Z0-9_-]{1,1024}$/.test(eventId)) return { error: 'Événement Google invalide.' };
  try {
    await updateCalendarEvent(team.id, parsed.data.destinationId, eventId, {
      summary: parsed.data.summary,
      day: parsed.data.day,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      ...(parsed.data.location ? { location: parsed.data.location } : {}),
    });
    revalidatePath('/dashboard/agenda');
    return { success: 'Événement mis à jour dans Google Agenda.' };
  } catch (error) {
    if (error instanceof GoogleCalendarError || error instanceof GoogleConnectionError) return { error: error.message };
    console.error('Modification d’événement Google Agenda', error instanceof Error ? error.message : 'erreur inattendue');
    return { error: 'Google Agenda n’a pas confirmé la modification. Réessayez.' };
  }
}

export async function deleteGoogleCalendarEventAction(_: CalendarActionState, formData: FormData): Promise<CalendarActionState> {
  const { team } = await requireTeam();
  const destinationId = Number(formData.get('destinationId'));
  const eventId = String(formData.get('eventId') ?? '');
  if (!Number.isInteger(destinationId) || destinationId < 1 || !/^[a-zA-Z0-9_-]{1,1024}$/.test(eventId)) {
    return { error: 'Événement Google invalide.' };
  }
  try {
    await deleteCalendarEvent(team.id, destinationId, eventId);
    revalidatePath('/dashboard/agenda');
    return { success: 'Événement supprimé de Google Agenda.' };
  } catch (error) {
    if (error instanceof GoogleCalendarError || error instanceof GoogleConnectionError) return { error: error.message };
    console.error('Suppression d’événement Google Agenda', error instanceof Error ? error.message : 'erreur inattendue');
    return { error: 'Google Agenda n’a pas confirmé la suppression. Réessayez.' };
  }
}

export async function addLeadToCalendarAction(_: CalendarActionState, formData: FormData): Promise<CalendarActionState> {
  const { team } = await requireTeam();
  const leadId = Number(formData.get('leadId'));
  if (!Number.isInteger(leadId) || leadId < 1) return { error: 'Demande invalide.' };
  const lead = await getLeadForTeam(team.id, leadId);
  if (!lead) return { error: 'Demande introuvable dans cet espace.' };
  try {
    const result = await createLeadCalendarEvent(team.id, lead, process.env.BASE_URL || 'http://localhost:3000');
    revalidatePath(`/dashboard/demandes/${lead.id}`);
    revalidatePath('/dashboard/agenda');
    return { success: 'Événement ajouté à Google Agenda, sans invité ni e-mail envoyé.', ...(result.htmlLink ? { url: result.htmlLink } : {}) };
  } catch (error) {
    if (error instanceof GoogleCalendarError || error instanceof GoogleConnectionError) return { error: error.message };
    console.error('Création d’événement Google Agenda', error instanceof Error ? error.message : 'erreur inattendue');
    return { error: 'Impossible de créer l’événement Google Agenda. Réessayez ou contactez le support.' };
  }
}

const agendaEventSchema = z.object({
  title: z.string().trim().min(1, 'Donnez un titre à l’événement.').max(200),
  kind: z.enum(['rdv', 'mariage', 'reserve']),
  date: z.iso.date('Date invalide.'),
  startTime: time.nullable(),
  endTime: time.nullable(),
  location: z.string().trim().max(200),
  notes: z.string().trim().max(2000),
  requestKey: z.string().uuid('Clé de création invalide. Actualisez l’agenda et réessayez.'),
  destinationId: z.number().int().positive().nullable(),
}).refine(hoursInOrder, { message: HOURS_MESSAGE });

/**
 * Création depuis le calendrier : une date bloquée est enregistrée dans Aumatly ; un rendez-vous ou un mariage est
 * écrit dans le Google Agenda choisi. Rien n’est simulé : sans compte Google Agenda, la création est refusée.
 */
export async function createAgendaEventAction(input: NewAgendaEvent): Promise<{ ok: boolean; error?: string }> {
  const { team } = await requireTeam();
  const parsed = agendaEventSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Événement invalide.' };
  const event = parsed.data;

  if (event.kind === 'reserve') {
    await db.transaction(async (tx) => {
      await tx.insert(blockedDates).values({ teamId: team.id, day: event.date, note: event.title.slice(0, 120) }).onConflictDoNothing();
      await tx.update(leads).set({ dateConflict: true, updatedAt: new Date() }).where(and(eq(leads.teamId, team.id), eq(leads.weddingDate, event.date)));
      await publishBlockedDateChange(tx as never, team.id, event.date, 'blocked');
    });
    revalidatePath('/dashboard/agenda');
    revalidatePath('/dashboard/profil');
    return { ok: true };
  }

  const calendars = await googleDestinationsForTeam(team.id, 'calendar');
  const destination = calendars.find((row) => row.id === event.destinationId) ?? (event.destinationId === null ? calendars[0] : undefined);
  if (!destination) return { ok: false, error: 'Connectez Google Agenda pour enregistrer un rendez-vous ou un mariage.' };
  try {
    await createCalendarEvent(team.id, destination.id, event.requestKey, {
      summary: event.kind === 'mariage' ? `Mariage — ${event.title}`.slice(0, 200) : event.title,
      day: event.date,
      startTime: event.startTime,
      endTime: event.endTime,
      ...(event.location ? { location: event.location } : {}),
      ...(event.notes ? { description: event.notes } : {}),
    });
  } catch (error) {
    if (error instanceof GoogleCalendarError || error instanceof GoogleConnectionError) return { ok: false, error: error.message };
    console.error('Création d’événement depuis l’agenda', error instanceof Error ? error.message : 'erreur inattendue');
    return { ok: false, error: 'Google Agenda n’a pas confirmé la création. Réessayez.' };
  }
  revalidatePath('/dashboard/agenda');
  return { ok: true };
}
