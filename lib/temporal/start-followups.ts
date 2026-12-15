import { temporalEnabled, leadFollowUpWorkflowId } from './client';
export type LeadFollowUpInput = { teamId: number; leadId: number; followUpDays: number[] };
export async function startLeadFollowUpWorkflow(input: LeadFollowUpInput) {
  const workflowId = leadFollowUpWorkflowId(input.teamId, input.leadId);
  if (!temporalEnabled()) return { started: false as const, workflowId };
  return { started: false as const, workflowId, error: 'sdk_optional' };
}
export async function signalCoupleReplied(teamId: number, leadId: number) {
  if (!temporalEnabled()) return;
  void teamId; void leadId;
}
