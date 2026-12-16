/**
 * Décisions du cycle de vie d'une demande, sans effet de bord : utilisées par le workflow Temporal et testées seules.
 * Le code décide (règle 4) ; l'IA ne fait que rédiger, et le prestataire valide ce qui part.
 */
export type LeadSnapshot = {
  closed: boolean; // gagné ou perdu
  hasDraft: boolean;
  draftIsFollowUp: boolean;
  nextMode: 'reponse' | 'relance'; // d'après la conversation (dernier message du pro sans réponse = relance)
  lastKind: 'received' | 'sent' | null;
  channel: 'mariages' | 'email' | 'manuel'; // Mariages.net si un lien de conversation existe, sinon e-mail si possible
  aiReady: boolean;
  autoDraft: boolean;
  autoReply: boolean; // première réponse envoyée seule
  autoFollowUp: boolean; // relances envoyées seules
  canEmail: boolean; // adresse du couple connue et envoi configuré
  dateConflict: boolean;
  /** Millisecondes avant la relance prévue (null = aucune relance programmée). */
  followUpInMs: number | null;
};

export type DraftResult = { ok: boolean; autoSendAllowed: boolean; checks: number };

/** Faut-il rédiger maintenant ? Seulement si rien n'attend déjà le prestataire. */
export function shouldDraft(s: LeadSnapshot): boolean {
  if (s.closed || s.hasDraft || !s.aiReady || !s.autoDraft) return false;
  if (s.nextMode === 'reponse') return s.lastKind === 'received' || s.lastKind === null;
  return followUpDue(s);
}

/** La relance est due (avec une minute de tolérance sur les horloges). */
export function followUpDue(s: LeadSnapshot): boolean {
  return s.followUpInMs !== null && s.followUpInMs <= 60_000;
}

/**
 * Envoi sans validation humaine ? Uniquement par e-mail (jamais le robot Mariages.net, qui exige une validation),
 * si l'option est activée pour ce type de message, si le profil de l'agent l'autorise et si rien n'est à vérifier.
 */
export function canAutoSend(s: LeadSnapshot, draft: DraftResult, mode: 'reponse' | 'relance'): boolean {
  if (!draft.ok || !draft.autoSendAllowed || draft.checks > 0) return false;
  if (s.channel !== 'email' || !s.canEmail || s.dateConflict) return false;
  return mode === 'reponse' ? s.autoReply : s.autoFollowUp;
}

/** Après un envoi : combien de temps attendre une réponse du couple avant la relance suivante. */
/** Délai avant la relance, en millisecondes (forme numérique acceptée par Temporal). */
export function followUpWait(s: LeadSnapshot): number | null {
  if (s.closed || s.followUpInMs === null) return null; // pas de relance prévue : on attend le couple sans limite
  return Math.max(1000, s.followUpInMs);
}

export type LeadEvent =
  | { type: 'valide'; channel: 'mariages' | 'email' }
  | { type: 'envoye' } // envoyé à la main (messagerie du pro, bouton direct)
  | { type: 'couple' } // le couple a répondu
  | { type: 'brouillon' } // un nouveau brouillon a été préparé à la main
  | { type: 'miseAJour' } // contexte modifié (date bloquée, profil) : on relit l'état
  | { type: 'cloturer' };

/** Rappels au prestataire quand une réponse attend sa validation : 2 rappels, à 24 h d'intervalle. */
export const REMINDERS = { count: 2, every: '24 hours' } as const;
/** Historique Temporal borné : on repart sur un workflow neuf (même identifiant) après ce nombre de tours. */
export const MAX_ROUNDS = 25;
