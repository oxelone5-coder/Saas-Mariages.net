'use server';

import { nextDraftMode } from '@/lib/leads/render';
import { requestMariagesSend } from '@/lib/mariages/run';
import { signalLead } from '@/lib/workflows/lead';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { and, desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { publishBlockedDateChange } from '@/lib/outbox/publish';
import { aiInstructions, blockedDates, businessProfiles, LEAD_STATUSES, leadMessages, leads, profileSuggestions, teams, templates, type LeadStatus } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';
import { saveInstruction } from '@/lib/messaging/telegram';
import { emailConfigured } from '@/lib/email';
import { parseLeadEmail, parseFrenchDate } from '@/lib/leads/parse-email';
import { parseLeadsCsv } from '@/lib/leads/csv';
import { renderTemplate } from '@/lib/leads/render';
import {
  createAiDraft, createLead, getLeadForTeam, getLeadMessages, handleNewLead, isDateBlocked, recordReceivedMessage, recordSentMessage, sendLeadEmail, updateLeadStatus as persistLeadStatus,
} from '@/lib/leads/service';

export type FormState = { error?: string; success?: string; checks?: string[]; quota?: boolean; mailto?: string };

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => value || null);
const optionalInt = z.string().trim().optional().transform((value) => {
  const number = value ? Number(value.replace(/\s/g, '').replace(',', '.')) : NaN;
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
});

const leadSchema = z.object({
  coupleName: z.string().trim().min(1, 'Indiquez le nom du couple.').max(160),
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide.').max(255).optional().or(z.literal('')).transform((value) => value || null),
  phone: optionalText(40),
  weddingDate: z.string().optional().transform((value) => (value ? parseFrenchDate(value) : null)),
  guests: optionalInt,
  location: optionalText(200),
  budget: optionalInt,
  message: optionalText(10000),
});

function scheduleAutoDraft(team: Awaited<ReturnType<typeof requireTeam>>['team'], lead: Awaited<ReturnType<typeof createLead>>) {
  if (lead) after(() => handleNewLead(team, lead));
}

export async function createLeadAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, user } = await requireTeam();
  const parsed = leadSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const lead = await createLead(team, parsed.data, { source: 'manuel', userId: user.id });
  if (!lead) return { error: 'La demande n’a pas pu être créée.' };
  scheduleAutoDraft(team, lead);
  redirect(`/dashboard/demandes/${lead.id}`);
}

export async function importEmailAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, user } = await requireTeam();
  const raw = String(formData.get('raw') ?? '').trim().slice(0, 50000);
  if (raw.length < 20) return { error: 'Collez le contenu complet de l’e-mail de demande.' };
  const parsed = parseLeadEmail({ text: raw, subject: raw.match(/^(?:objet|subject)\s*:\s*(.+)$/im)?.[1] ?? null, from: raw.match(/^(?:de|from)\s*:\s*(.+)$/im)?.[1] ?? null });
  const { fromMariagesNet, ...fields } = parsed;
  const lead = await createLead(team, fields, { source: fromMariagesNet ? 'mariages_net' : 'email', userId: user.id });
  if (!lead) return { error: 'La demande n’a pas pu être créée.' };
  scheduleAutoDraft(team, lead);
  redirect(`/dashboard/demandes/${lead.id}`);
}

export async function importCsvAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, user } = await requireTeam();
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { error: 'Choisissez un fichier CSV.' };
  if (file.size > 2_000_000) return { error: 'Fichier trop volumineux (2 Mo maximum).' };
  const rows = parseLeadsCsv(await file.text());
  if (rows.length === 0) return { error: 'Aucune demande reconnue. Vérifiez que la première ligne contient les noms de colonnes (Nom, E-mail, Date…).' };
  let created = 0;
  for (const row of rows.slice(0, 1000)) {
    const externalId = row.email ? `csv:${row.email}:${row.weddingDate ?? ''}` : null;
    if (await createLead(team, row, { source: 'import', externalId, userId: user.id })) created++;
  }
  revalidatePath('/dashboard/demandes');
  return { success: `${created} demande${created > 1 ? 's' : ''} importée${created > 1 ? 's' : ''}${rows.length - created > 0 ? ` (${rows.length - created} déjà présente${rows.length - created > 1 ? 's' : ''})` : ''}.` };
}

async function leadFromForm(formData: FormData) {
  const context = await requireTeam();
  const leadId = Number(formData.get('leadId'));
  const lead = Number.isInteger(leadId) ? await getLeadForTeam(context.team.id, leadId) : null;
  return { ...context, lead };
}

export async function generateDraftAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, lead } = await leadFromForm(formData);
  if (!lead) return { error: 'Demande introuvable.' };
  // Le code décide (réponse ou relance) d'après la conversation : plus deux boutons qui semblaient faire la même chose.
  const history = await db.select({ kind: leadMessages.kind, createdAt: leadMessages.createdAt }).from(leadMessages)
    .where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, team.id)));
  const mode = nextDraftMode(history);
  const instruction = String(formData.get('instruction') ?? '').trim().slice(0, 500) || undefined;
  const result = await createAiDraft(team, lead, mode, instruction);
  if (result.ok) await signalLead(team.id, lead.id, 'nouveauBrouillon');
  revalidatePath(`/dashboard/demandes/${lead.id}`);
  const label = mode === 'relance' ? 'Relance prête : relisez-la ci-dessus.' : 'Réponse prête : relisez-la ci-dessus.';
  return result.ok ? { success: label, checks: result.checks } : { error: result.error, quota: result.quota };
}

export async function applyTemplateAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, lead } = await leadFromForm(formData);
  if (!lead) return { error: 'Demande introuvable.' };
  const [template] = await db.select().from(templates).where(and(eq(templates.id, Number(formData.get('templateId'))), eq(templates.teamId, team.id))).limit(1);
  if (!template) return { error: 'Modèle introuvable.' };
  const [profile] = await db.select().from(businessProfiles).where(eq(businessProfiles.teamId, team.id)).limit(1);
  const values = { name: team.name, signature: profile?.signature };
  await db.delete(leadMessages).where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.kind, 'draft')));
  await db.insert(leadMessages).values({
    teamId: team.id, leadId: lead.id, kind: 'draft', isFollowUp: template.kind === 'relance',
    subject: renderTemplate(template.subject, lead, values), body: renderTemplate(template.body, lead, values),
  });
  await signalLead(team.id, lead.id, 'nouveauBrouillon');
  revalidatePath(`/dashboard/demandes/${lead.id}`);
  return { success: 'Modèle appliqué : relisez et complétez avant l’envoi.' };
}

const draftSchema = z.object({ subject: z.string().trim().min(1, 'Indiquez un objet.').max(255), body: z.string().trim().min(1, 'Le message est vide.').max(20000) });

export async function sendDraftAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, lead, user } = await leadFromForm(formData);
  if (!lead) return { error: 'Demande introuvable.' };
  const parsed = draftSchema.safeParse({ subject: formData.get('subject'), body: formData.get('body') });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const [draft] = await db.select().from(leadMessages).where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.kind, 'draft'))).limit(1);
  const message = { ...parsed.data, isFollowUp: draft?.isFollowUp ?? false, aiGenerated: draft?.aiGenerated ?? false };

  if (formData.get('via') === 'mariages') {
    // Ce clic est la validation du prestataire : le texte relu est enregistré, puis le robot le poste.
    if (!draft) return { error: 'Aucun brouillon à envoyer.' };
    if (!lead.sourceUrl) return { error: 'Pas de lien Mariages.net pour cette demande.' };
    await db.update(leadMessages).set({ subject: message.subject, body: message.body, checks: [] })
      .where(and(eq(leadMessages.id, draft.id), eq(leadMessages.teamId, team.id)));
    const result = await requestMariagesSend({ teamId: team.id, leadId: lead.id, userId: user.id }, (task) => after(task));
    revalidatePath(`/dashboard/demandes/${lead.id}`);
    return result.ok
      ? { success: 'Validé. Une fenêtre Mariages.net s’ouvre : le robot poste la réponse puis vérifie qu’elle est bien partie. Si Mariages.net vous demande de vous connecter, faites-le dans cette fenêtre.' }
      : { error: result.error };
  }

  if (formData.get('via') === 'manuel' || !emailConfigured() || !lead.email) {
    // Envoi depuis la messagerie du pro : on prépare le lien, puis on enregistre l'envoi.
    await recordSentMessage(team, lead, message, user.id);
    revalidatePath(`/dashboard/demandes/${lead.id}`);
    const mailto = lead.email ? `mailto:${encodeURIComponent(lead.email)}?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(message.body)}` : undefined;
    return { success: lead.email ? 'Message enregistré. Votre messagerie s’ouvre pour l’envoyer.' : 'Message enregistré comme envoyé.', mailto };
  }
  const result = await sendLeadEmail(team, lead, message, user.id);
  revalidatePath(`/dashboard/demandes/${lead.id}`);
  return result.ok ? { success: 'E-mail envoyé. La relance est programmée.' } : { error: result.error };
}

export async function discardDraftAction(formData: FormData) {
  const { lead } = await leadFromForm(formData);
  if (!lead) return;
  await db.delete(leadMessages).where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.kind, 'draft')));
  revalidatePath(`/dashboard/demandes/${lead.id}`);
}

export async function addReceivedMessageAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, lead } = await leadFromForm(formData);
  if (!lead) return { error: 'Demande introuvable.' };
  const body = String(formData.get('body') ?? '').trim().slice(0, 20000);
  if (!body) return { error: 'Collez la réponse du client.' };
  await recordReceivedMessage(team, lead, body);
  revalidatePath(`/dashboard/demandes/${lead.id}`);
  return { success: 'Réponse ajoutée : la relance est suspendue.' };
}

export async function updateStatusAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, lead, user } = await leadFromForm(formData);
  if (!lead) return { error: 'Demande introuvable.' };
  const status = String(formData.get('status'));
  if (!(LEAD_STATUSES as readonly string[]).includes(status)) return { error: 'Statut inconnu.' };
  const amount = optionalInt.parse(String(formData.get('signedAmount') ?? ''));
  await persistLeadStatus(team, lead, status as typeof LEAD_STATUSES[number], amount, user.id);
  revalidatePath(`/dashboard/demandes/${lead.id}`);
  revalidatePath('/dashboard');
  return { success: 'Statut mis à jour.' };
}

export async function updateLeadAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, lead } = await leadFromForm(formData);
  if (!lead) return { error: 'Demande introuvable.' };
  const parsed = leadSchema.omit({ message: true }).extend({ notes: optionalText(5000) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const dateConflict = await isDateBlocked(team.id, parsed.data.weddingDate);
  await db.update(leads).set({ ...parsed.data, dateConflict, updatedAt: new Date() }).where(eq(leads.id, lead.id));
  revalidatePath(`/dashboard/demandes/${lead.id}`);
  return { success: 'Fiche enregistrée.' };
}

export async function deleteLeadAction(formData: FormData) {
  const { team, lead } = await leadFromForm(formData);
  if (lead) await db.delete(leads).where(and(eq(leads.id, lead.id), eq(leads.teamId, team.id)));
  redirect('/dashboard/demandes');
}

const templateSchema = z.object({
  name: z.string().trim().min(1, 'Donnez un nom au modèle.').max(100),
  kind: z.enum(['reponse', 'relance']),
  subject: z.string().trim().min(1, 'Indiquez un objet.').max(255),
  body: z.string().trim().min(1, 'Le modèle est vide.').max(20000),
});

export async function saveTemplateAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team } = await requireTeam();
  const parsed = templateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const id = Number(formData.get('id'));
  if (id) await db.update(templates).set(parsed.data).where(and(eq(templates.id, id), eq(templates.teamId, team.id)));
  else await db.insert(templates).values({ ...parsed.data, teamId: team.id });
  revalidatePath('/dashboard/modeles');
  return { success: 'Modèle enregistré.' };
}

export async function deleteTemplateAction(formData: FormData) {
  const { team } = await requireTeam();
  await db.delete(templates).where(and(eq(templates.id, Number(formData.get('id'))), eq(templates.teamId, team.id)));
  revalidatePath('/dashboard/modeles');
}

const profileSchema = z.object({
  teamName: z.string().trim().min(1, 'Indiquez le nom de votre entreprise.').max(100),
  trade: optionalText(100),
  city: optionalText(100),
  serviceArea: optionalText(200),
  description: optionalText(3000),
  offers: optionalText(5000),
  pricing: optionalText(3000),
  tone: z.enum(['chaleureux', 'professionnel', 'decontracte']),
  signature: optionalText(500),
  replyEmail: z.string().trim().toLowerCase().email('Adresse de réponse invalide.').max(255).optional().or(z.literal('')).transform((value) => value || null),
  phone: z.string().trim().max(40, 'Téléphone trop long.').regex(/^[+\d][\d\s().-]{5,}$|^$/, 'Téléphone invalide.').optional().transform((value) => value || null),
  website: z.string().trim().max(255).optional()
    .transform((value) => (value ? (/^https?:\/\//i.test(value) ? value : `https://${value}`) : ''))
    .refine((value) => !value || /^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(value), 'Site web invalide.')
    .transform((value) => value || null),
});

export async function saveProfileAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, role } = await requireTeam();
  if (role !== 'owner') return { error: 'Seul un propriétaire peut modifier le profil.' };
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { teamName, ...profile } = parsed.data;
  await db.update(teams).set({ name: teamName, updatedAt: new Date() }).where(eq(teams.id, team.id));
  await db.insert(businessProfiles).values({ teamId: team.id, ...profile, updatedAt: new Date() })
    .onConflictDoUpdate({ target: businessProfiles.teamId, set: { ...profile, updatedAt: new Date() } });
  // Fiche proposée par l'IA : elle est désormais validée (enregistrée par le prestataire, telle qu'il l'a corrigée).
  await db.update(profileSuggestions).set({ status: 'applique', updatedAt: new Date() })
    .where(and(eq(profileSuggestions.teamId, team.id), eq(profileSuggestions.status, 'pret')));
  revalidatePath('/dashboard', 'layout');
  return { success: 'Profil enregistré : il sera utilisé pour vos prochaines réponses.' };
}

/** Prépare la fiche d'activité avec l'IA (e-mails envoyés, demandes, tarifs) : une proposition, jamais un enregistrement. */
export async function prefillProfileAction(_: FormState, _formData: FormData): Promise<FormState> {
  const { team, role } = await requireTeam();
  if (role !== 'owner') return { error: 'Seul un propriétaire peut préparer le profil.' };
  const { prefillProfile } = await import('@/lib/onboarding-ai/prefill');
  const result = await prefillProfile(team.id, team.name, `manuel:mise-en-place:${team.id}:${crypto.randomUUID()}`);
  revalidatePath('/dashboard', 'layout');
  return result.ok
    ? { success: 'Informations récupérées : relisez chaque champ, corrigez si besoin, puis enregistrez.' }
    : { error: result.error };
}

/** Écarte la fiche proposée par l'IA (le profil reste tel quel). */
export async function dismissProfileSuggestionAction() {
  const { team, role } = await requireTeam();
  if (role !== 'owner') return;
  await db.update(profileSuggestions).set({ status: 'ecarte', updatedAt: new Date() }).where(eq(profileSuggestions.teamId, team.id));
  revalidatePath('/dashboard', 'layout');
}

export async function addBlockedDateAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team } = await requireTeam();
  const day = parseFrenchDate(String(formData.get('day') ?? ''));
  if (!day) return { error: 'Date invalide.' };
  const note = String(formData.get('note') ?? '').trim().slice(0, 120) || null;
  await db.transaction(async (tx) => {
    await tx.insert(blockedDates).values({ teamId: team.id, day, note }).onConflictDoNothing();
    await tx.update(leads).set({ dateConflict: true, updatedAt: new Date() }).where(and(eq(leads.teamId, team.id), eq(leads.weddingDate, day)));
    // Événement durable : le dispatcher recalcule et prévient chaque workflow concerné (Temporal muet : l'état direct suffit).
    await publishBlockedDateChange(tx as never, team.id, day, 'blocked');
  });
  revalidatePath('/dashboard/profil');
  return { success: 'Date bloquée.' };
}

export async function removeBlockedDateAction(formData: FormData) {
  const { team } = await requireTeam();
  await db.transaction(async (tx) => {
    const [removed] = await tx.delete(blockedDates).where(and(eq(blockedDates.id, Number(formData.get('id'))), eq(blockedDates.teamId, team.id))).returning();
    if (!removed) return;
    await tx.update(leads).set({ dateConflict: false, updatedAt: new Date() }).where(and(eq(leads.teamId, team.id), eq(leads.weddingDate, removed.day)));
    await publishBlockedDateChange(tx as never, team.id, removed.day, 'released');
  });
  revalidatePath('/dashboard/profil');
}

/** Une ligne = un domaine (exemple.fr) ou une adresse (contact@exemple.fr). 20 au plus. */
const leadSendersSchema = z.string().max(4000)
  .transform((text) => text.split(/[\n,;]+/).map((line) => line.trim().toLowerCase().replace(/^@/, '')).filter(Boolean))
  .pipe(z.array(z.string().regex(/^([a-z0-9._%+-]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Une ligne n’est ni un domaine ni une adresse e-mail.')).max(20, '20 expéditeurs au plus.'));

export async function saveLeadSendersAction(_: FormState, formData: FormData): Promise<FormState> {
  const { team, role } = await requireTeam();
  if (role !== 'owner') return { error: 'Seul un propriétaire peut modifier ce réglage.' };
  const parsed = leadSendersSchema.safeParse(String(formData.get('senders') ?? ''));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Liste invalide.' };
  await db.update(teams).set({ leadSenders: [...new Set(parsed.data)], updatedAt: new Date() }).where(eq(teams.id, team.id));
  revalidatePath('/dashboard/automatisations');
  return { success: parsed.data.length ? 'Enregistré : leurs e-mails seront classés en demandes au prochain tri.' : 'Liste vidée.' };
}

/** Consignes permanentes pour l'IA, ajoutées depuis l'application (elles peuvent aussi venir de Telegram). */
export async function addInstructionAction(formData: FormData) {
  const { team, role } = await requireTeam();
  const text = String(formData.get('text') ?? '').trim();
  if (role === 'owner' && text) await saveInstruction(db, team.id, text, 'app');
  revalidatePath('/dashboard/profil');
}

export async function removeInstructionAction(formData: FormData) {
  const { team, role } = await requireTeam();
  const id = Number(formData.get('id'));
  if (role === 'owner' && Number.isInteger(id)) {
    await db.update(aiInstructions).set({ active: false }).where(and(eq(aiInstructions.id, id), eq(aiInstructions.teamId, team.id)));
  }
}

export async function updateLeadStatus(leadId: string, newStatus: string) {
  const { team, user } = await requireTeam();
  const lead = await getLeadForTeam(team.id, Number(leadId));
  if (!lead) return { ok: false as const, error: 'Demande introuvable.' };
  if (!(LEAD_STATUSES as readonly string[]).includes(newStatus)) return { ok: false as const, error: 'Statut inconnu.' };
  await persistLeadStatus(team, lead, newStatus as LeadStatus, null, user.id);
  revalidatePath('/dashboard');
  revalidatePath(`/dashboard/demandes/${lead.id}`);
  revalidatePath('/dashboard/clients');
  revalidatePath(`/dashboard/clients/${lead.id}`);
  return { ok: true as const };
}

/**
 * « Relire & envoyer » depuis l'accueil : même chemin que l'envoi d'un brouillon relu (`sendDraftAction`). La réponse part
 * par la messagerie d'Aumatly (réponse attendue à l'adresse du prestataire), ou s'ouvre dans sa messagerie s'il n'y en a
 * pas : rien n'est envoyé depuis la boîte Gmail du prestataire.
 */
export async function sendReplyToLead(leadId: string, replyText: string): Promise<{ ok: true; success: string; mailto?: string } | { ok: false; error: string }> {
  const { team, user } = await requireTeam();
  const lead = await getLeadForTeam(team.id, Number(leadId));
  if (!lead) return { ok: false, error: 'Demande introuvable.' };
  const text = String(replyText ?? '').trim();
  if (!text) return { ok: false, error: 'Le message est vide.' };
  if (text.length > 20_000) return { ok: false, error: 'Le message est trop long.' };

  // Double clic ou nouvel essai après un envoi réussi : le même texte n’est jamais envoyé deux fois au client.
  const [recent] = await db.select({ id: leadMessages.id }).from(leadMessages).where(and(
    eq(leadMessages.teamId, team.id), eq(leadMessages.leadId, lead.id), eq(leadMessages.kind, 'sent'),
    eq(leadMessages.body, text), gte(leadMessages.createdAt, new Date(Date.now() - 15 * 60_000)),
  )).orderBy(desc(leadMessages.createdAt)).limit(1);
  if (recent) return { ok: true, success: 'Cette réponse est déjà partie.' };

  const messages = await getLeadMessages(team.id, lead.id);
  const draft = messages.find((message) => message.kind === 'draft');
  const received = [...messages].reverse().find((message) => message.kind === 'received');
  const subject = draft?.subject
    ?? (received?.subject ? (received.subject.toLowerCase().startsWith('re:') ? received.subject : `Re: ${received.subject}`) : `Votre demande — ${team.name}`);
  // Le texte est-il le brouillon de l'IA tel quel ? Sinon c'est un message du prestataire.
  const message = { subject, body: text, isFollowUp: Boolean(draft?.isFollowUp), aiGenerated: Boolean(draft?.aiGenerated && draft.body.trim() === text) };
  const refresh = () => {
    revalidatePath('/dashboard');
    revalidatePath(`/dashboard/demandes/${lead.id}`);
    revalidatePath('/dashboard/clients');
    revalidatePath(`/dashboard/clients/${lead.id}`);
  };

  if (!emailConfigured() || !lead.email) {
    // Envoi depuis la messagerie du prestataire : le lien prépare l'e-mail, l'envoi est enregistré.
    await recordSentMessage(team, lead, message, user.id);
    refresh();
    if (!lead.email) return { ok: true, success: 'Réponse enregistrée comme envoyée (cette demande n’a pas d’adresse e-mail).' };
    const mailto = `mailto:${encodeURIComponent(lead.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
    return { ok: true, success: 'Réponse enregistrée : votre messagerie s’ouvre pour l’envoyer.', mailto };
  }
  const sent = await sendLeadEmail(team, lead, message, user.id);
  refresh();
  return sent.ok ? { ok: true, success: 'Réponse envoyée au client. La relance est programmée.' } : { ok: false, error: sent.error };
}
