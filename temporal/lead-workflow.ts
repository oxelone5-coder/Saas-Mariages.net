/**
 * Cycle de vie d'une demande, de la réception à la signature (un workflow par demande : « demande-<id> »).
 *   réception → brouillon (IA) → validation du prestataire (rappels) → envoi (e-mail ou robot Mariages.net)
 *   → attente du couple → relance au bon moment → … → clôture.
 * Les signaux viennent de l'application : validation, envoi à la main, réponse du couple, clôture.
 * Déterministe : toute action passe par une activité (temporal/activities.ts).
 */
import { condition, continueAsNew, defineQuery, defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type * as activities from './activities';
import { MAX_ROUNDS, REMINDERS, canAutoSend, followUpWait, shouldDraft, type LeadEvent } from './lead-logic';

const quick = proxyActivities<typeof activities>({
  startToCloseTimeout: '2 minutes',
  retry: { initialInterval: '10 seconds', maximumInterval: '5 minutes', maximumAttempts: 10 },
});
const drafting = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 minutes', // une IA locale peut être lente
  retry: { initialInterval: '30 seconds', maximumAttempts: 3 },
});
const sending = proxyActivities<typeof activities>({
  // Un envoi n'est jamais retenté automatiquement : le risque d'envoyer deux fois est pire qu'un échec signalé.
  startToCloseTimeout: '15 minutes',
  retry: { maximumAttempts: 1 },
});

export const leadValidateSignal = defineSignal<['mariages' | 'email']>('valider');
export const leadSentSignal = defineSignal('envoye');
export const leadReplySignal = defineSignal('coupleARepondu');
export const leadDraftSignal = defineSignal('nouveauBrouillon');
export const leadCloseSignal = defineSignal('cloturer');
/** Le contexte de la demande a changé (date bloquée/libérée, profil, préférences) : le workflow relit l'état au tour suivant. */
export const leadUpdateSignal = defineSignal('miseAJour');
export const leadStageQuery = defineQuery<string>('etape');

export async function leadLifecycleWorkflow(teamId: number, leadId: number, rounds = 0): Promise<string> {
  const events: LeadEvent[] = [];
  let stage = 'demarrage';
  setHandler(leadValidateSignal, (channel) => { events.push({ type: 'valide', channel }); });
  setHandler(leadSentSignal, () => { events.push({ type: 'envoye' }); });
  setHandler(leadReplySignal, () => { events.push({ type: 'couple' }); });
  setHandler(leadDraftSignal, () => { events.push({ type: 'brouillon' }); });
  setHandler(leadCloseSignal, () => { events.push({ type: 'cloturer' }); });
  setHandler(leadUpdateSignal, () => { events.push({ type: 'miseAJour' }); });
  setHandler(leadStageQuery, () => stage);
  const take = (types: LeadEvent['type'][]) => {
    const index = events.findIndex((e) => types.includes(e.type));
    if (index >= 0) return events.splice(index, 1)[0]!;
    // Une mise à jour de contexte ne bloque jamais une attente : on la consomme sans effet de bord
    // (l'état est relu à chaque tour via leadSnapshot) pour ne pas faire croire à un autre événement.
    for (let i = events.length - 1; i >= 0; i--) if (events[i]!.type === 'miseAJour') events.splice(i, 1);
    return null;
  };

  for (let round = rounds; round < rounds + MAX_ROUNDS; round++) {
    if (take(['cloturer'])) { stage = 'cloturee'; return stage; }
    let s = await quick.leadSnapshot(teamId, leadId);
    if (s.closed) { stage = 'cloturee'; return stage; }

    // 1. Préparer la réponse ou la relance, si rien n'attend déjà le prestataire.
    let sent = false;
    if (shouldDraft(s)) {
      stage = s.nextMode === 'relance' ? 'redaction_relance' : 'redaction_reponse';
      const draft = await drafting.prepareLeadDraft(teamId, leadId, s.nextMode, `wf:${leadId}:${round}:${s.nextMode}`);
      if (!draft.ok) {
        // IA indisponible ou quota atteint : nouvel essai dans une heure (ou dès qu'il se passe quelque chose).
        stage = 'redaction_en_attente';
        await condition(() => events.length > 0, '1 hour');
        continue;
      }
      s = await quick.leadSnapshot(teamId, leadId);
      if (canAutoSend(s, draft, s.draftIsFollowUp ? 'relance' : 'reponse')) {
        stage = 'envoi_automatique';
        sent = (await sending.sendLeadDraft(teamId, leadId, 'email')).status === 'envoye';
      } else if (draft.ok) {
        await quick.notifyLead(teamId, leadId, s.draftIsFollowUp ? 'followup.due' : 'draft.ready');
      }
    }

    // 2. Attendre la validation du prestataire (avec rappels), ou un envoi fait à la main.
    if (!sent && s.hasDraft) {
      stage = 'attente_validation';
      let event: LeadEvent | null = null;
      let reminders = 0;
      while (!event) {
        await condition(() => events.length > 0, REMINDERS.every);
        const before = events.length;
        event = take(['valide', 'envoye', 'couple', 'brouillon', 'cloturer']);
        // Une mise à jour de contexte (date bloquée, profil) n'est pas une réponse : on ré-attend sans rappel.
        if (!event && before > events.length) continue;
        if (!event && reminders < REMINDERS.count) await quick.remindPro(teamId, leadId, ++reminders);
        if (!event && reminders >= REMINDERS.count) break;
      }
      if (!event) { await condition(() => events.length > 0); event = take(['valide', 'envoye', 'couple', 'brouillon', 'cloturer']); }
      if (!event || event.type === 'cloturer') { stage = 'cloturee'; return stage; }
      if (event.type === 'couple' || event.type === 'brouillon') continue; // nouveau tour : on relit la conversation
      if (event.type === 'valide') {
        stage = event.channel === 'mariages' ? 'envoi_mariages' : 'envoi_email';
        const result = await sending.sendLeadDraft(teamId, leadId, event.channel);
        if (result.status !== 'envoye') {
          // Rien n'est parti : le prestataire est prévenu et peut revalider (le brouillon reste).
          await quick.notifyLead(teamId, leadId, 'draft.ready');
          continue;
        }
      }
      sent = true;
    }

    // 3. Message parti : attendre le couple jusqu'à la relance prévue.
    s = await quick.leadSnapshot(teamId, leadId);
    if (s.closed) { stage = 'cloturee'; return stage; }
    if (s.hasDraft) continue; // un brouillon attend déjà : retour à la validation
    stage = 'attente_couple';
    const wait = followUpWait(s);
    const stop = () => events.some((e) => ['couple', 'cloturer', 'brouillon', 'envoye', 'miseAJour'].includes(e.type));
    if (wait) await condition(stop, wait);
    else await condition(stop);
    if (take(['cloturer'])) { stage = 'cloturee'; return stage; }
    take(['couple', 'brouillon', 'envoye', 'miseAJour']);
    // Délai écoulé sans réponse : le tour suivant prépare la relance (la conversation dit « relance »).
  }
  return continueAsNew<typeof leadLifecycleWorkflow>(teamId, leadId, rounds + MAX_ROUNDS);
}
