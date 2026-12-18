import 'server-only';

import { and, asc, desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { businessProfiles, leadMessages, leads, priceItems, templates, type Lead } from '@/lib/db/schema';
import { aiConfigured } from '@/lib/ai/draft';
import { emailConfigured } from '@/lib/email';
import { parseFrenchDate, parseLeadEmail } from '@/lib/leads/parse-email';
import { nextDraftMode, renderTemplate } from '@/lib/leads/render';
import {
  createAiDraft, createLead, getLeadForTeam, getLeadMessages, isDateBlocked, recordReceivedMessage, recordSentMessage, sendLeadEmail,
} from '@/lib/leads/service';
import { requestMariagesSend } from '@/lib/mariages/run';
import { SEND_REASON_LABEL, latestSend } from '@/lib/mariages/sends';
import { QuoteLineInputSchema, QuoteOptionsSchema } from '@/lib/quotes/calculation';
import { createQuote, QuoteError } from '@/lib/quotes/service';
import { signalLead } from '@/lib/workflows/lead';
import type { ContexteEquipe } from '@/lib/portail/acces';

// Fiche d'une demande dans la nouvelle interface (refonte du 8 déc. 2026) : ce que faisait l'ancienne fiche
// (`app/(app)/dashboard/actions.ts`, `quote-actions.ts`), par les mêmes services métier, pour l'API v1. Chaque
// lecture et chaque modification restent dans l'espace connecté (filtre team_id) ; une demande d'un autre espace
// répond « introuvable ».

type Contexte = Pick<ContexteEquipe, 'team' | 'user'>;
export type Resultat<T = Record<string, unknown>> = ({ ok: true } & T) | { ok: false; erreur: string; statut?: number; quota?: boolean };

const introuvable = { ok: false as const, erreur: 'Demande introuvable.', statut: 404 };

/** Ce que l'écriture d'une réponse demande de savoir : IA, canaux d'envoi, modèles, prestations du catalogue. */
export async function outilsFiche(teamId: number, lead: Lead) {
  const [historique, modeles, catalogue, dernierEnvoi] = await Promise.all([
    db.select({ kind: leadMessages.kind, createdAt: leadMessages.createdAt }).from(leadMessages)
      .where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, teamId))),
    db.select({ id: templates.id, nom: templates.name, type: templates.kind }).from(templates)
      .where(eq(templates.teamId, teamId)).orderBy(asc(templates.name)).limit(50),
    db.select().from(priceItems).where(and(eq(priceItems.teamId, teamId), eq(priceItems.active, true)))
      .orderBy(asc(priceItems.category), asc(priceItems.name)).limit(200),
    lead.sourceUrl ? latestSend(db, teamId, lead.id) : Promise.resolve(null),
  ]);
  return {
    ia: aiConfigured(),
    /** « reponse » ou « relance », décidé par le code d'après la conversation (comme l'ancienne fiche). */
    modeSuivant: nextDraftMode(historique),
    canaux: {
      mariages: Boolean(lead.sourceUrl),
      email: emailConfigured() && Boolean(lead.email),
      messagerie: Boolean(lead.email),
    },
    dernierEnvoiMariages: dernierEnvoi
      ? { etat: dernierEnvoi.status, raison: dernierEnvoi.reason ? (SEND_REASON_LABEL[dernierEnvoi.reason] ?? dernierEnvoi.reason) : null, date: dernierEnvoi.createdAt.toISOString() }
      : null,
    modeles,
    catalogue: catalogue.map((prix) => ({
      id: prix.id, nom: prix.name, description: prix.description, categorie: prix.category, prixCents: prix.priceCents, unite: prix.unit,
      tva: prix.vatRate, quantiteParDefaut: prix.defaultQuantity, variantes: prix.variants, options: prix.options,
    })),
  };
}

/** Brouillon par l'agent de rédaction (tracé et plafonné par `runAgent`, via `createAiDraft`). */
export async function genererBrouillon(contexte: Contexte, leadId: number, consigne?: string): Promise<Resultat<{ verifications: string[] }>> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  if (!aiConfigured()) return { ok: false, erreur: 'Aucune IA n’est configurée pour rédiger : écrivez la réponse vous-même.', statut: 409 };
  const historique = await db.select({ kind: leadMessages.kind, createdAt: leadMessages.createdAt }).from(leadMessages)
    .where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, contexte.team.id)));
  const resultat = await createAiDraft(contexte.team, lead, nextDraftMode(historique), consigne?.trim().slice(0, 500) || undefined);
  if (!resultat.ok) return { ok: false, erreur: resultat.error, statut: resultat.quota ? 402 : 502, quota: resultat.quota };
  await signalLead(contexte.team.id, lead.id, 'nouveauBrouillon');
  return { ok: true, verifications: resultat.checks ?? [] };
}

export const brouillonSchema = z.object({
  objet: z.string().trim().min(1, 'Indiquez un objet.').max(255),
  corps: z.string().trim().min(1, 'Le message est vide.').max(20000),
});

/** Le texte relu ou écrit à la main devient le brouillon de la demande (un seul brouillon par demande). */
export async function enregistrerBrouillon(contexte: Contexte, leadId: number, entree: z.infer<typeof brouillonSchema>): Promise<Resultat> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  const [actuel] = await db.select().from(leadMessages)
    .where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, contexte.team.id), eq(leadMessages.kind, 'draft'))).limit(1);
  if (actuel) {
    await db.update(leadMessages).set({ subject: entree.objet, body: entree.corps, checks: [] }).where(eq(leadMessages.id, actuel.id));
  } else {
    const historique = await db.select({ kind: leadMessages.kind, createdAt: leadMessages.createdAt }).from(leadMessages)
      .where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, contexte.team.id)));
    await db.insert(leadMessages).values({
      teamId: contexte.team.id, leadId: lead.id, kind: 'draft', subject: entree.objet, body: entree.corps,
      isFollowUp: nextDraftMode(historique) === 'relance', aiGenerated: false,
    });
  }
  return { ok: true };
}

export async function supprimerBrouillon(contexte: Contexte, leadId: number): Promise<Resultat> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  await db.delete(leadMessages).where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, contexte.team.id), eq(leadMessages.kind, 'draft')));
  return { ok: true };
}

/** Un modèle de réponse de l'espace devient le brouillon, variables remplies (nom du couple, date, signature…). */
export async function appliquerModele(contexte: Contexte, leadId: number, modeleId: number): Promise<Resultat> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  const [modele] = await db.select().from(templates).where(and(eq(templates.id, modeleId), eq(templates.teamId, contexte.team.id))).limit(1);
  if (!modele) return { ok: false, erreur: 'Modèle introuvable.', statut: 404 };
  const [profil] = await db.select().from(businessProfiles).where(eq(businessProfiles.teamId, contexte.team.id)).limit(1);
  const valeurs = { name: contexte.team.name, signature: profil?.signature };
  await db.delete(leadMessages).where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, contexte.team.id), eq(leadMessages.kind, 'draft')));
  await db.insert(leadMessages).values({
    teamId: contexte.team.id, leadId: lead.id, kind: 'draft', isFollowUp: modele.kind === 'relance',
    subject: renderTemplate(modele.subject, lead, valeurs), body: renderTemplate(modele.body, lead, valeurs),
  });
  await signalLead(contexte.team.id, lead.id, 'nouveauBrouillon');
  return { ok: true };
}

export const envoiSchema = brouillonSchema.extend({ via: z.enum(['mariages', 'email', 'messagerie']) });

/**
 * Envoi d'une réponse relue : ce clic est la validation du prestataire. Mariages.net : le texte est enregistré, puis
 * le robot le poste dans sa session (jamais sans cette validation). E-mail : par la messagerie d'Aumatly, réponse à
 * l'adresse du prestataire. Messagerie : le message est enregistré et s'ouvre dans la messagerie du prestataire.
 * Un même texte n'est jamais envoyé deux fois en 15 minutes (double clic, nouvel essai).
 */
export async function envoyerReponse(
  contexte: Contexte, leadId: number, entree: z.infer<typeof envoiSchema>, plusTard: (tache: () => Promise<unknown>) => void,
): Promise<Resultat<{ message: string; mailto?: string }>> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  const [recent] = await db.select({ id: leadMessages.id }).from(leadMessages).where(and(
    eq(leadMessages.teamId, contexte.team.id), eq(leadMessages.leadId, lead.id), eq(leadMessages.kind, 'sent'),
    eq(leadMessages.body, entree.corps), gte(leadMessages.createdAt, new Date(Date.now() - 15 * 60_000)),
  )).orderBy(desc(leadMessages.createdAt)).limit(1);
  if (recent) return { ok: true, message: 'Cette réponse est déjà partie.' };

  const [brouillon] = await db.select().from(leadMessages)
    .where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, contexte.team.id), eq(leadMessages.kind, 'draft'))).limit(1);
  const historique = await db.select({ kind: leadMessages.kind, createdAt: leadMessages.createdAt }).from(leadMessages)
    .where(and(eq(leadMessages.leadId, lead.id), eq(leadMessages.teamId, contexte.team.id)));
  const message = {
    subject: entree.objet, body: entree.corps,
    isFollowUp: brouillon?.isFollowUp ?? nextDraftMode(historique) === 'relance',
    aiGenerated: brouillon?.aiGenerated ?? false,
  };

  if (entree.via === 'mariages') {
    if (!lead.sourceUrl) return { ok: false, erreur: 'Pas de lien Mariages.net pour cette demande.', statut: 409 };
    if (brouillon) {
      await db.update(leadMessages).set({ subject: message.subject, body: message.body }).where(eq(leadMessages.id, brouillon.id));
    } else {
      await db.insert(leadMessages).values({ teamId: contexte.team.id, leadId: lead.id, kind: 'draft', ...message });
    }
    const resultat = await requestMariagesSend({ teamId: contexte.team.id, leadId: lead.id, userId: contexte.user.id }, plusTard);
    return resultat.ok
      ? { ok: true, message: 'Validé : une fenêtre Mariages.net s’ouvre sur votre ordinateur, le robot poste la réponse puis vérifie qu’elle est partie.' }
      : { ok: false, erreur: resultat.error, statut: 409 };
  }
  if (entree.via === 'email') {
    const resultat = await sendLeadEmail(contexte.team, lead, message, contexte.user.id);
    return resultat.ok ? { ok: true, message: 'E-mail envoyé. La relance est programmée.' } : { ok: false, erreur: resultat.error, statut: 502 };
  }
  await recordSentMessage(contexte.team, lead, message, contexte.user.id);
  const mailto = lead.email
    ? `mailto:${encodeURIComponent(lead.email)}?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(message.body)}`
    : undefined;
  return { ok: true, message: lead.email ? 'Réponse enregistrée : votre messagerie s’ouvre pour l’envoyer.' : 'Réponse enregistrée comme envoyée.', mailto };
}

export const reponseClientSchema = z.object({ corps: z.string().trim().min(1, 'Collez la réponse du client.').max(20000) });

/** Une réponse du client reçue ailleurs (téléphone, autre messagerie) : la relance s'arrête. */
export async function ajouterReponseClient(contexte: Contexte, leadId: number, corps: string): Promise<Resultat> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  await recordReceivedMessage(contexte.team, lead, corps);
  return { ok: true };
}

const texteFacultatif = (max: number) => z.string().trim().max(max).nullish().transform((valeur) => valeur || null);
const entierFacultatif = z.union([z.number(), z.string()]).nullish().transform((valeur) => {
  if (valeur === null || valeur === undefined || valeur === '') return null;
  const nombre = typeof valeur === 'number' ? valeur : Number(String(valeur).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(nombre) && nombre >= 0 ? Math.round(nombre) : null;
});
const dateFacultative = z.string().trim().max(40).nullish().transform((valeur) => (valeur ? parseFrenchDate(valeur) : null));

export const demandeSchema = z.object({
  coupleName: z.string().trim().min(1, 'Indiquez le nom du couple.').max(160),
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide.').max(255).nullish().or(z.literal('')).transform((valeur) => valeur || null),
  phone: texteFacultatif(40),
  weddingDate: dateFacultative,
  guests: entierFacultatif,
  location: texteFacultatif(200),
  budget: entierFacultatif,
  message: texteFacultatif(10000),
});
export const informationsSchema = demandeSchema.omit({ message: true }).extend({ notes: texteFacultatif(5000) });

/** Fiche corrigée à la main (nom, contact, date, lieu, budget, notes) ; la date déjà prise est recalculée. */
export async function modifierDemande(contexte: Contexte, leadId: number, entree: z.infer<typeof informationsSchema>): Promise<Resultat> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  const dateConflict = await isDateBlocked(contexte.team.id, entree.weddingDate);
  await db.update(leads).set({ ...entree, dateConflict, updatedAt: new Date() }).where(and(eq(leads.id, lead.id), eq(leads.teamId, contexte.team.id)));
  return { ok: true };
}

export async function supprimerDemande(contexte: Contexte, leadId: number): Promise<Resultat> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  await db.delete(leads).where(and(eq(leads.id, lead.id), eq(leads.teamId, contexte.team.id)));
  return { ok: true };
}

export const nouvelleDemandeSchema = z.union([
  z.object({ mode: z.literal('formulaire'), demande: demandeSchema }),
  z.object({ mode: z.literal('email'), texte: z.string().trim().min(20, 'Collez le contenu complet de l’e-mail de demande.').max(50000) }),
]);

/** Nouvelle demande saisie ou e-mail collé ; la rédaction automatique part ensuite comme pour toute demande. */
export async function creerDemande(contexte: Contexte, entree: z.infer<typeof nouvelleDemandeSchema>): Promise<Resultat<{ lead: Lead }>> {
  let lead: Lead | null;
  if (entree.mode === 'formulaire') {
    lead = await createLead(contexte.team, entree.demande, { source: 'manuel', userId: contexte.user.id });
  } else {
    const champs = parseLeadEmail({
      text: entree.texte,
      subject: entree.texte.match(/^(?:objet|subject)\s*:\s*(.+)$/im)?.[1] ?? null,
      from: entree.texte.match(/^(?:de|from)\s*:\s*(.+)$/im)?.[1] ?? null,
    });
    const { fromMariagesNet, ...donnees } = champs;
    lead = await createLead(contexte.team, donnees, { source: fromMariagesNet ? 'mariages_net' : 'email', userId: contexte.user.id });
  }
  if (!lead) return { ok: false, erreur: 'La demande n’a pas pu être créée.', statut: 409 };
  return { ok: true, lead };
}

export const devisSchema = z.object({
  lignes: z.array(QuoteLineInputSchema).min(1, 'Sélectionnez au moins une prestation.').max(60),
  remisePourcent: QuoteOptionsSchema.shape.discountPercent.default(0),
  validiteJours: QuoteOptionsSchema.shape.validityDays.default(30),
});

/** Devis à partir des prix du catalogue de l'espace (jamais de prix inventé) ; rien n'est envoyé au client. */
export async function creerDevis(contexte: Contexte, leadId: number, entree: z.infer<typeof devisSchema>): Promise<Resultat<{ devisId: number; avertissement?: string }>> {
  const lead = await getLeadForTeam(contexte.team.id, leadId);
  if (!lead) return introuvable;
  try {
    const resultat = await createQuote({
      teamId: contexte.team.id, leadId: lead.id, userId: contexte.user.id, items: entree.lignes,
      discountPercent: entree.remisePourcent, validityDays: entree.validiteJours,
    });
    return { ok: true, devisId: resultat.quote.id, ...(resultat.sheetWarning ? { avertissement: resultat.sheetWarning } : {}) };
  } catch (cause) {
    if (cause instanceof QuoteError) return { ok: false, erreur: cause.message, statut: 400 };
    console.error('Création du devis (portail)', cause instanceof Error ? cause.message : 'erreur inattendue');
    return { ok: false, erreur: 'Le devis n’a pas pu être créé. Réessayez.', statut: 500 };
  }
}

/** Messages de la demande, pour vérifier une écriture dans les tests. */
export const messagesDe = (teamId: number, leadId: number) => getLeadMessages(teamId, leadId);
