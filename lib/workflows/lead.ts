import 'server-only';

import { TASK_QUEUE, leadWorkflowId } from '@/temporal/shared';
import { temporalIsRequired } from '@/temporal/connection';
import { temporalClient } from './client';

export type LeadSignal = 'valider' | 'envoye' | 'coupleARepondu' | 'nouveauBrouillon' | 'miseAJour' | 'cloturer';

/**
 * Variantes « strictes » (utilisées par le dispatcher de l'outbox) : renvoient l'identifiant du workflow, ou `null`
 * si aucun client Temporal n'est joignable, et **laissent remonter** l'erreur pour que l'événement soit réessayé.
 */
export async function startLeadWorkflowHandle(teamId: number, leadId: number): Promise<string | null> {
  const client = await temporalClient();
  if (!client) return null;
  const handle = await client.workflow.start('leadLifecycleWorkflow', {
    taskQueue: TASK_QUEUE, workflowId: leadWorkflowId(leadId), args: [teamId, leadId],
    workflowIdConflictPolicy: 'USE_EXISTING',
  });
  return handle.workflowId;
}

export async function signalLeadHandle(teamId: number, leadId: number, signal: LeadSignal, args: unknown[] = []): Promise<string | null> {
  const client = await temporalClient();
  if (!client) return null;
  const handle = await client.workflow.signalWithStart('leadLifecycleWorkflow', {
    taskQueue: TASK_QUEUE, workflowId: leadWorkflowId(leadId), args: [teamId, leadId],
    signal, signalArgs: args, workflowIdConflictPolicy: 'USE_EXISTING',
  });
  return handle.workflowId;
}

/** Réessaie une opération Temporal « au mieux » : `TEMPORAL_REQUIRED=true` fait remonter l'erreur au lieu de l'avaler. */
async function bestEffort(label: string, operation: () => Promise<string | null>): Promise<boolean> {
  try {
    return (await operation()) !== null;
  } catch (error) {
    console.error(`Temporal : ${label}`, error instanceof Error ? error.message : error);
    if (temporalIsRequired()) throw error;
    return false;
  }
}

/**
 * Pont entre l'application et le cycle de vie Temporal d'une demande. Toujours « au mieux » : si Temporal ne tourne
 * pas, l'application continue en mode direct et ces fonctions renvoient false.
 */
export function startLeadWorkflow(teamId: number, leadId: number): Promise<boolean> {
  return bestEffort('cycle de la demande non démarré', () => startLeadWorkflowHandle(teamId, leadId));
}

/** Prévient le workflow de la demande ; le démarre au besoin (le signal est alors traité dès le début). */
export function signalLead(teamId: number, leadId: number, signal: LeadSignal, args: unknown[] = []): Promise<boolean> {
  return bestEffort(`signal « ${signal} » non transmis`, () => signalLeadHandle(teamId, leadId, signal, args));
}
