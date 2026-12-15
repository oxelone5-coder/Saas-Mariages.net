export type AgentRole = 'qualification' | 'redaction' | 'memory' | 'analytics' | 'followup';
export type AgentToolName = 'read_lead' | 'read_memory' | 'search_memory' | 'propose_memory' | 'propose_draft' | 'read_analytics';
export type AgentPermission = { role: AgentRole; tools: AgentToolName[]; canChooseTeam: false; canSendEmail: false; canModifyPricing: false; canDelete: false };
export const AGENT_PERMISSIONS: Record<AgentRole, AgentPermission> = {
  qualification: { role: 'qualification', tools: ['read_lead', 'read_memory'], canChooseTeam: false, canSendEmail: false, canModifyPricing: false, canDelete: false },
  redaction: { role: 'redaction', tools: ['read_lead', 'read_memory', 'search_memory', 'propose_draft'], canChooseTeam: false, canSendEmail: false, canModifyPricing: false, canDelete: false },
  memory: { role: 'memory', tools: ['read_lead', 'read_memory', 'search_memory', 'propose_memory'], canChooseTeam: false, canSendEmail: false, canModifyPricing: false, canDelete: false },
  analytics: { role: 'analytics', tools: ['read_analytics', 'read_memory'], canChooseTeam: false, canSendEmail: false, canModifyPricing: false, canDelete: false },
  followup: { role: 'followup', tools: ['read_lead', 'read_memory', 'propose_draft'], canChooseTeam: false, canSendEmail: false, canModifyPricing: false, canDelete: false },
};
