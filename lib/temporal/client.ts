export function temporalEnabled() { return process.env.TEMPORAL_ENABLED === '1' || process.env.TEMPORAL_ENABLED === 'true'; }
export function leadFollowUpWorkflowId(teamId: number, leadId: number) { return `lead-followups:${teamId}:${leadId}`; }
