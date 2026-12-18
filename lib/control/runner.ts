/**
 * Exécuteur des agents (CONSTITUTION.md, articles 2, 8, 9, 11 et 12).
 * Tout appel à l'IA passe par `runAgent` : arrêt d'urgence, plafonds journaliers,
 * idempotence, et trace complète (`agent_runs` + `agent_steps`).
 * Le stockage est injecté (`ControlStore`) : la base en production, une base en mémoire en test.
 */
import { AUTONOMY_LEVELS, type AutonomyLevel, type EscalationMode, type RunStatus, type Severity, type StepType } from '../db/schema';
import { cloudPriceCents } from '../ai/cloud';
import type { Violation } from './guardrails';

/** `maxAutonomy` : plafond fixé dans le code ; aucun profil ne peut le dépasser (article 11). */
export type AgentDefinition = { name: string; role: string; maxAutonomy: AutonomyLevel; promptVersion: number };

/** Agents connus du système. Changer `promptVersion` à chaque modification de leurs consignes. */
export const AGENT_DEFINITIONS = {
  // L2 au maximum : envoyer un e-mail est irréversible, mais plafonné à un message sans point à vérifier.
  // v2 (21 oct. 2026) : règles durcies après la 1re évaluation (vouvoiement, montants, consignes cachées, date inconnue).
  // v3 (21 oct. 2026) : consignes permanentes du prestataire ajoutées aux consignes de rédaction.
  redaction: { name: 'redaction', role: 'Rédige les réponses et relances aux clients.', maxAutonomy: 'L2', promptVersion: 3 },
  // L1 : poser un libellé Gmail est réversible et n'envoie rien. Appelé seulement quand aucune règle du code ne tranche.
  tri: { name: 'tri', role: 'Classe les e-mails du prestataire quand les règles du code ne suffisent pas.', maxAutonomy: 'L1', promptVersion: 1 },
  'tri-drive': { name: 'tri-drive', role: 'Propose un dossier de rangement aux fichiers Drive, sans rien deplacer sans validation humaine.', maxAutonomy: 'L1', promptVersion: 1 },
  // v2 (1er nov. 2026) : rédige tous les documents (devis, contrat, compte rendu, courrier, suite ou réécriture) à partir
  // d'un modèle, du document déjà écrit et des tarifs ; texte en direct ; ne fait que proposer (insertion par le prestataire).
  compte_rendu: { name: 'compte_rendu', role: 'Rédige les documents du prestataire (devis, contrats, comptes rendus, courriers) ; ne fait que proposer.', maxAutonomy: 'L0', promptVersion: 2 },
  // L0 : propose la fiche d'activité à partir des données réelles du prestataire ; rien n'est enregistré sans lui.
  mise_en_place: { name: 'mise_en_place', role: 'Prépare la fiche d’activité du prestataire à partir de ses e-mails et de ses données ; ne fait que proposer.', maxAutonomy: 'L0', promptVersion: 1 },
  // L0 (7 nov. 2026) : établit la liste des recettes et préparations d'un événement à partir du devis validé ; la
  // coordination la relit, la confie aux bonnes personnes et l'envoie.
  production: { name: 'production', role: 'Établit la liste des recettes et préparations d’un événement à partir du devis validé ; ne fait que proposer.', maxAutonomy: 'L0', promptVersion: 1 },
  // L0 (7 nov. 2026) : répond aux questions d'aide à partir des seuls articles du centre d'aide ; n'agit sur rien, et
  // passe la main à l'équipe Aumatly (demande d'assistance) quand les articles ne suffisent pas.
  assistance: { name: 'assistance', role: 'Répond aux questions d’aide à partir des articles du centre d’aide ; n’agit sur rien.', maxAutonomy: 'L0', promptVersion: 1 },
  // L0 (13 déc. 2026) : l'assistant IA du portail (Open WebUI) converse avec la personne par le modèle qu'elle a relié ;
  // il lit l'espace par les outils métier en lecture seule (lib/portail/outils-ia.ts) et n'agit sur rien. Chaque échange
  // avec le modèle passe par la passerelle d'Aumatly (lib/assistant-ia/passerelle.ts), donc par runAgent.
  assistant: { name: 'assistant', role: 'Converse avec la personne dans le portail et lit son espace par des outils en lecture seule ; n’agit sur rien.', maxAutonomy: 'L0', promptVersion: 1 },
} as const satisfies Record<string, AgentDefinition>;
export type AgentName = keyof typeof AGENT_DEFINITIONS;

export type ProfileSettings = {
  name: string; autoSendEnabled: boolean; escalationMode: EscalationMode;
  dailyCallCap: number; dailyBudgetCents: number; globalDailyCapCents: number; maxAutonomy: AutonomyLevel;
};
export type AgentRecord = { id: number; status: 'active' | 'paused'; killSwitch: boolean; promptVersion: number; profile: ProfileSettings };

/** Ce que l'agent a le droit de faire pendant cette exécution, d'après son profil et son plafond dans le code. */
export type Policy = { profile: string; autonomy: AutonomyLevel; autoSendAllowed: boolean; escalationMode: EscalationMode };

export function policyFor(definition: AgentDefinition, profile: ProfileSettings): Policy {
  const rank = (level: AutonomyLevel) => AUTONOMY_LEVELS.indexOf(level);
  const autonomy = rank(profile.maxAutonomy) < rank(definition.maxAutonomy) ? profile.maxAutonomy : definition.maxAutonomy;
  return {
    profile: profile.name,
    autonomy,
    // Envoyer sans validation humaine suppose au moins L1 et un profil qui l'autorise.
    autoSendAllowed: profile.autoSendEnabled && rank(autonomy) >= rank('L1'),
    escalationMode: profile.escalationMode,
  };
}
export type StepRecord = {
  seq: number; type: StepType; name: string; input?: unknown; output?: unknown;
  model?: string | null; tokens?: number; costCents?: number; latencyMs?: number;
};

export interface ControlStore {
  ensureAgent(definition: AgentDefinition): Promise<AgentRecord>;
  /** Bascule un agent sur un autre profil (`prudent`, `standard`, `libre`) ; réversible en une ligne. */
  setProfile(agentName: string, profile: string): Promise<boolean>;
  findRun(teamId: number, idempotencyKey: string): Promise<{ id: number; status: RunStatus; outcome: Record<string, unknown> | null } | null>;
  /** Réserve un appel si les plafonds du jour le permettent (atomique). */
  reserveCall(agent: AgentRecord, teamId: number, day: string): Promise<'ok' | 'call_cap' | 'budget' | 'global_budget'>;
  addSpend(agentId: number, teamId: number, day: string, cents: number): Promise<void>;
  /** Crée l'exécution ; `null` si une autre exécution a pris la même clé entre-temps. */
  createRun(run: { agentId: number; teamId: number; promptVersion: number; trigger: string; idempotencyKey: string; entityType?: string; entityId?: number; missionId?: number; taskId?: number }): Promise<number | null>;
  addStep(runId: number, step: StepRecord): Promise<void>;
  finishRun(runId: number, result: { status: RunStatus; costCents: number; tokens: number; outcome?: Record<string, unknown> | null; error?: string | null }): Promise<void>;
  recordViolation(v: { teamId: number; agentId: number; runId: number; ruleId: string; severity: Severity; actionTaken: string; detail: Record<string, unknown> }): Promise<void>;
  createEscalation(e: { teamId: number; agentId: number; runId: number; reasonCode: string; priority: Severity; entityType?: string; entityId?: number; context: Record<string, unknown> }): Promise<void>;
}

export type LlmUsage = {
  provider: 'gemini' | 'xai' | 'ollama' | 'vllm' | 'anthropic' | 'openai' | 'openrouter' | 'compatible' | 'none';
  model: string; inputTokens?: number; outputTokens?: number;
  /** Coût annoncé par le fournisseur lui-même (OpenRouter), en centimes USD : il prime sur le calcul. */
  costCents?: number;
};

export type RunContext = {
  runId: number;
  teamId: number;
  agent: AgentName;
  missionId?: string;
  taskId?: string;
  policy: Policy;
  /** Appel au modèle, chronométré et compté. `usage` lit la consommation dans le résultat. */
  llm<T>(name: string, input: unknown, call: () => Promise<T>, usage: (result: T) => LlmUsage | null): Promise<T>;
  /** Contrôle déterministe : chaque violation est journalisée avec l'action prise. */
  guard(name: string, violations: Violation[], actionTaken: string): Promise<void>;
  decision(name: string, output: unknown): Promise<void>;
  escalate(reasonCode: string, priority: Severity, context: Record<string, unknown>): Promise<void>;
};

/** Politique en vigueur pour un agent (pour l'interface : afficher ce que le profil autorise). */
export async function currentPolicy(store: ControlStore, agent: AgentName): Promise<Policy> {
  const definition = AGENT_DEFINITIONS[agent];
  return policyFor(definition, (await store.ensureAgent(definition)).profile);
}

export type BlockReason = 'disabled' | 'paused' | 'kill_switch' | 'call_cap' | 'budget' | 'global_budget';
export type RunResult<T> =
  | { status: 'succeeded' | 'escalated'; runId: number; value: T }
  | { status: 'blocked'; reason: BlockReason }
  | { status: 'duplicate'; runId: number; previousStatus: RunStatus }
  | { status: 'failed'; runId: number; error: string };

/**
 * Coût mesuré en centimes USD. Ollama et vLLM auto-hébergés n'ont pas de coût d'API ; Gemini et Grok sont payés à l'usage
 * (tarifs publics) ; Claude selon ses tarifs déclarés ; OpenRouter annonce lui-même le coût. Sans tarif connu (OpenAI,
 * Mistral, service compatible), l'appel est compté : le plafond d'appels du jour s'applique.
 */
export function costCents(usage: LlmUsage | null, env: Record<string, string | undefined> = process.env): number {
  if (usage && typeof usage.costCents === 'number' && Number.isFinite(usage.costCents) && usage.costCents >= 0) return Math.ceil(usage.costCents);
  if (usage && (usage.provider === 'gemini' || usage.provider === 'xai')) {
    const price = cloudPriceCents(usage.provider, usage.model, env);
    return Math.ceil(((usage.inputTokens ?? 0) * price.input + (usage.outputTokens ?? 0) * price.output) / 1_000_000);
  }
  if (!usage || usage.provider !== 'anthropic') return 0;
  const inPrice = Number(env.ANTHROPIC_PRICE_INPUT_CENTS_PER_MTOK);
  const outPrice = Number(env.ANTHROPIC_PRICE_OUTPUT_CENTS_PER_MTOK);
  if (!Number.isFinite(inPrice) || !Number.isFinite(outPrice) || inPrice <= 0 || outPrice <= 0) return 0;
  return Math.ceil(((usage.inputTokens ?? 0) * inPrice + (usage.outputTokens ?? 0) * outPrice) / 1_000_000);
}

const MAX_TEXT = 4000;
/** Les entrées et sorties sont gardées pour pouvoir rejouer une décision, tronquées pour rester légères. */
function compact(value: unknown): unknown {
  if (typeof value === 'string') return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 50).map(compact);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, compact(v)]));
  }
  return value;
}

export async function runAgent<T>(
  store: ControlStore,
  args: {
    agent: AgentName;
    teamId: number;
    trigger: string;
    idempotencyKey: string;
    missionId?: string;
    taskId?: string;
    missionDbId?: number;
    taskDbId?: number;
    entity?: { type: string; id: number };
    summarize?: (value: T) => Record<string, unknown>;
    now?: Date;
    env?: Record<string, string | undefined>;
  },
  execute: (ctx: RunContext) => Promise<T>,
): Promise<RunResult<T>> {
  const env = args.env ?? process.env;
  if (env.AGENTS_DISABLED === 'true') return { status: 'blocked', reason: 'disabled' };

  const definition = AGENT_DEFINITIONS[args.agent];
  const agent = await store.ensureAgent(definition);
  if (agent.killSwitch) return { status: 'blocked', reason: 'kill_switch' };
  if (agent.status !== 'active') return { status: 'blocked', reason: 'paused' };

  const existing = await store.findRun(args.teamId, args.idempotencyKey);
  if (existing) return { status: 'duplicate', runId: existing.id, previousStatus: existing.status };

  const day = (args.now ?? new Date()).toISOString().slice(0, 10);
  const reserved = await store.reserveCall(agent, args.teamId, day);
  if (reserved !== 'ok') return { status: 'blocked', reason: reserved };

  const runId = await store.createRun({
    agentId: agent.id, teamId: args.teamId, promptVersion: agent.promptVersion, trigger: args.trigger,
    idempotencyKey: args.idempotencyKey, entityType: args.entity?.type, entityId: args.entity?.id,
    missionId: args.missionDbId, taskId: args.taskDbId,
  });
  if (runId === null) {
    const winner = await store.findRun(args.teamId, args.idempotencyKey);
    return { status: 'duplicate', runId: winner?.id ?? 0, previousStatus: winner?.status ?? 'running' };
  }

  let seq = 0;
  let totalCost = 0;
  let totalTokens = 0;
  let escalated = false;

  const ctx: RunContext = {
    runId,
    teamId: args.teamId,
    agent: args.agent,
    missionId: args.missionId,
    taskId: args.taskId,
    policy: policyFor(definition, agent.profile),
    async llm(name, input, call, usageOf) {
      const started = Date.now();
      const result = await call();
      const usage = usageOf(result);
      const cents = costCents(usage, env);
      const tokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
      totalCost += cents;
      totalTokens += tokens;
      if (cents > 0) await store.addSpend(agent.id, args.teamId, day, cents);
      await store.addStep(runId, {
        seq: ++seq, type: 'llm_call', name, input: compact(input), output: compact(result),
        model: usage ? `${usage.provider}:${usage.model}` : null, tokens, costCents: cents, latencyMs: Date.now() - started,
      });
      return result;
    },
    async guard(name, violations, actionTaken) {
      await store.addStep(runId, { seq: ++seq, type: 'guardrail_check', name, output: compact(violations) });
      for (const v of violations) {
        await store.recordViolation({
          teamId: args.teamId, agentId: agent.id, runId, ruleId: v.ruleId, severity: v.severity,
          actionTaken: v.severity === 'info' ? 'corrected' : actionTaken, detail: { message: v.message, ...(v.detail ?? {}) },
        });
      }
    },
    async decision(name, output) {
      await store.addStep(runId, { seq: ++seq, type: 'decision', name, output: compact(output) });
    },
    async escalate(reasonCode, priority, context) {
      escalated = true;
      await store.addStep(runId, { seq: ++seq, type: 'escalation', name: reasonCode, output: compact(context) });
      await store.createEscalation({
        teamId: args.teamId, agentId: agent.id, runId, reasonCode, priority,
        entityType: args.entity?.type, entityId: args.entity?.id, context: compact(context) as Record<string, unknown>,
      });
    },
  };

  try {
    const value = await execute(ctx);
    const status = escalated ? 'escalated' : 'succeeded';
    await store.finishRun(runId, { status, costCents: totalCost, tokens: totalTokens, outcome: args.summarize ? args.summarize(value) : null });
    return { status, runId, value };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await store.finishRun(runId, { status: 'failed', costCents: totalCost, tokens: totalTokens, error: message.slice(0, 1000) });
    return { status: 'failed', runId, error: message };
  }
}
