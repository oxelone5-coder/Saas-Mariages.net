/**
 * Agent « rédaction » (niveau L0) : prépare une réponse ou une relance, toujours relue par le prestataire.
 * Enchaînement tracé : garde-fou avant rédaction → appel IA → garde-fous sur le brouillon → escalade éventuelle.
 */
import type { Draft, DraftResult } from '../ai/draft';
import { checkBeforeDraft, checkDraft } from './guardrails';
import { runAgent, type ControlStore, type RunResult } from './runner';

type LeadLike = { id: number; status: string; weddingDate?: string | null; message?: string | null; budget?: number | null };
type ProfileLike = { pricing?: string | null; offers?: string | null } | null;

export const DRAFT_ERRORS: Record<Exclude<DraftResult, { ok: true }>['reason'], string> = {
  // Le prestataire n'a rien à configurer lui-même : la cause technique est visible dans l'espace fondateur.
  not_configured: 'L’IA de rédaction n’est pas encore disponible : appliquez un modèle de réponse ou écrivez votre réponse.',
  refused: 'L’IA n’a pas pu rédiger cette réponse. Écrivez-la manuellement ou reformulez la consigne.',
  unavailable: 'Le service de rédaction est momentanément indisponible. Réessayez dans un instant.',
  invalid: 'Le brouillon reçu était incomplet. Réessayez.',
};

const BLOCKED: Record<string, string> = {
  disabled: 'L’assistant IA est en pause. Vos modèles de réponse restent disponibles.',
  paused: 'L’assistant IA est en pause. Vos modèles de réponse restent disponibles.',
  kill_switch: 'L’assistant IA est en pause. Vos modèles de réponse restent disponibles.',
  call_cap: 'Le plafond quotidien de l’assistant IA est atteint : la rédaction est reportée. Vos modèles restent disponibles.',
  budget: 'Le budget quotidien de l’assistant IA est atteint : la rédaction est reportée. Vos modèles restent disponibles.',
  global_budget: 'L’assistant IA a atteint son plafond du jour : la rédaction est reportée. Vos modèles restent disponibles.',
};

export type ControlledDraft =
  /** `autoSendAllowed` : le profil de l'agent autorise l'envoi sans validation (si rien n'est à vérifier). */
  | { ok: true; draft: Draft; runId: number; escalated: boolean; autoSendAllowed: boolean }
  | { ok: false; error: string; code: 'blocked' | 'duplicate' | 'refused_by_rule' | 'ai_error' | 'failed' };

type Inner = { ok: true; draft: Draft; autoSendAllowed: boolean } | { ok: false; error: string; code: 'refused_by_rule' | 'ai_error' };

export async function draftWithControl(
  store: ControlStore,
  args: {
    teamId: number;
    lead: LeadLike;
    profile: ProfileLike;
    mode: 'reponse' | 'relance';
    dateBlocked: boolean;
    lastReceived?: string | null;
    idempotencyKey: string;
    missionDbId?: number;
    taskDbId?: number;
    env?: Record<string, string | undefined>;
    now?: Date;
  },
  /** `correction` : consignes ajoutées pour une seconde rédaction quand les garde-fous ont trouvé un problème réparable. */
  generate: (correction?: string) => Promise<DraftResult>,
): Promise<ControlledDraft> {
  const run: RunResult<Inner> = await runAgent<Inner>(store, {
    agent: 'redaction',
    teamId: args.teamId,
    trigger: args.mode === 'relance' ? 'draft.relance' : 'draft.reponse',
    idempotencyKey: args.idempotencyKey,
    missionDbId: args.missionDbId,
    taskDbId: args.taskDbId,
    entity: { type: 'lead', id: args.lead.id },
    env: args.env,
    now: args.now,
    summarize: (value) => value.ok ? { ok: true, checks: value.draft.checks.length } : { ok: false, code: value.code },
  }, async (ctx) => {
    // 1. Ce qui est interdit par principe ne coûte même pas un appel à l'IA.
    const before = checkBeforeDraft({ lead: args.lead, mode: args.mode });
    await ctx.guard('avant_redaction', before, 'blocked');
    const blocking = before.find((v) => v.severity === 'block');
    if (blocking) return { ok: false, error: blocking.message, code: 'refused_by_rule' };

    // 2. Rédaction par le modèle.
    let result = await ctx.llm('rediger_brouillon', { mode: args.mode, leadId: args.lead.id }, () => generate(), (r) => r.usage ?? null);
    if (!result.ok) return { ok: false, error: DRAFT_ERRORS[result.reason], code: 'ai_error' };

    // 3. Garde-fous déterministes sur le brouillon.
    const inspect = (draft: Draft) => checkDraft({
      draft, profile: args.profile, lead: args.lead, dateBlocked: args.dateBlocked, lastReceived: args.lastReceived,
    });
    let check = inspect(result.draft);

    // 3 bis. Une seule seconde chance : le code détecte, l'IA corrige, le code revérifie. On garde le meilleur des deux.
    if (check.corrections.length) {
      await ctx.guard('controle_premier_brouillon', check.violations, 'retried');
      const correction = `Ta première version a été refusée par les contrôles. Corrige-la :\n- ${check.corrections.join('\n- ')}`;
      const retry = await ctx.llm('corriger_brouillon', { corrections: check.corrections }, () => generate(correction), (r) => r.usage ?? null);
      if (retry.ok) {
        const retryCheck = inspect(retry.draft);
        const better = retryCheck.corrections.length < check.corrections.length;
        await ctx.decision('choix_version', { retenue: better ? 'corrigee' : 'premiere', restants: (better ? retryCheck : check).corrections.length });
        if (better) { result = retry; check = retryCheck; }
      }
    }
    // Selon le profil, une escalade bloque l'envoi automatique (block) ou non (notify, log) ; elle est toujours enregistrée.
    const blocksSend = ctx.policy.escalationMode === 'block';
    const checks = check.checks.filter((c) => blocksSend || c !== check.escalationCheck);
    await ctx.guard('controle_brouillon', check.violations, 'flagged');
    const draft: Draft = { ...result.draft, body: check.body, checks: [...result.draft.checks, ...checks] };
    const autoSendAllowed = ctx.policy.autoSendAllowed && draft.checks.length === 0;
    await ctx.decision('brouillon_pret', { profil: ctx.policy.profile, checks: draft.checks, envoiAutomatiqueAutorise: autoSendAllowed });

    // 4. Escalade : jamais silencieuse, quel que soit le profil.
    if (check.escalation) {
      await ctx.escalate(check.escalation, blocksSend ? 'block' : 'warn', {
        leadId: args.lead.id, mode: ctx.policy.escalationMode, extrait: (args.lastReceived ?? '').slice(0, 500),
      });
    }
    return { ok: true, draft, autoSendAllowed };
  });

  switch (run.status) {
    case 'blocked': return { ok: false, error: BLOCKED[run.reason] ?? BLOCKED.disabled!, code: 'blocked' };
    case 'duplicate': return { ok: false, error: 'Ce brouillon a déjà été préparé.', code: 'duplicate' };
    case 'failed': return { ok: false, error: DRAFT_ERRORS.unavailable, code: 'failed' };
    default: {
      const value = run.value;
      if (!value.ok) return value;
      return { ok: true, draft: value.draft, runId: run.runId, escalated: run.status === 'escalated', autoSendAllowed: value.autoSendAllowed };
    }
  }
}
