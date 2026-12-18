import { z } from 'zod';
import { AGENT_DEFINITIONS, type AgentDefinition, type AgentName } from './runner';
import { AUTONOMY_LEVELS, MISSION_STATUSES, MISSION_TASK_STATUSES, type AutonomyLevel, type MissionStatus as DbMissionStatus, type MissionTaskStatus as DbMissionTaskStatus } from '../db/schema';

export const AGENT_NAMES = Object.keys(AGENT_DEFINITIONS) as AgentName[];

export const AgentRefSchema = z.object({
  name: z.string().min(1).max(50),
  version: z.number().int().positive(),
}).strict();

export const SkillCapabilitySchema = z.enum(['read', 'propose', 'write', 'external']);
export type SkillCapability = z.infer<typeof SkillCapabilitySchema>;

export const SkillDefinitionSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{1,63}$/),
  version: z.number().int().positive(),
  description: z.string().min(1).max(300),
  capabilities: z.array(SkillCapabilitySchema).min(1).max(4),
  reversible: z.boolean(),
}).strict();
export type SkillDefinition = z.infer<typeof SkillDefinitionSchema>;

export const ToolDefinitionSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{1,63}$/),
  version: z.number().int().positive(),
  description: z.string().min(1).max(300),
  readOnly: z.boolean(),
  requiresHumanApproval: z.boolean(),
}).strict();
export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>;

export const AgentRegistryEntrySchema = z.object({
  definition: z.object({
    name: z.string().min(1).max(50),
    role: z.string().min(1).max(500),
    maxAutonomy: z.enum(['L0', 'L1', 'L2', 'L3', 'L4']),
    promptVersion: z.number().int().positive(),
  }),
  skills: z.array(z.string()).max(30),
  tools: z.array(z.string()).max(30),
}).strict();
export type AgentRegistryEntry = z.infer<typeof AgentRegistryEntrySchema>;

export const MissionStatusSchema = z.enum(MISSION_STATUSES);
export type MissionStatus = DbMissionStatus;

// La base mission engine utilise des clés serial entières ; z.coerce accepte aussi leur transport JSON en chaîne.
const DatabaseIdSchema = z.union([
  z.number().int().min(1).max(2_147_483_647),
  z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().min(1).max(2_147_483_647)),
]);

export const MissionSchema = z.object({
  id: DatabaseIdSchema,
  teamId: z.number().int().positive(),
  objective: z.string().trim().min(1).max(2000),
  status: MissionStatusSchema,
  createdBy: z.string().min(1).max(100),
  idempotencyKey: z.string().trim().min(8).max(200),
  agent: AgentRefSchema,
  metadata: z.record(z.string(), z.unknown()).default({}),
}).strict();
export type Mission = z.infer<typeof MissionSchema>;

export const TaskStatusSchema = z.enum(MISSION_TASK_STATUSES);
export type TaskStatus = DbMissionTaskStatus;

export const MissionTaskSchema = z.object({
  id: DatabaseIdSchema,
  missionId: DatabaseIdSchema,
  teamId: z.number().int().positive(),
  title: z.string().trim().min(1).max(300),
  status: TaskStatusSchema,
  assignedAgent: AgentRefSchema,
  dependsOn: z.array(DatabaseIdSchema).max(50),
  input: z.record(z.string(), z.unknown()).default({}),
  output: z.record(z.string(), z.unknown()).optional(),
}).strict();
export type MissionTask = z.infer<typeof MissionTaskSchema>;

export const HandoffSchema = z.object({
  id: DatabaseIdSchema,
  missionId: DatabaseIdSchema,
  taskId: DatabaseIdSchema,
  teamId: z.number().int().positive(),
  fromAgent: AgentRefSchema,
  toAgent: AgentRefSchema,
  purpose: z.string().trim().min(1).max(500),
  payload: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(['proposed', 'accepted', 'rejected', 'completed']),
}).strict();
export type Handoff = z.infer<typeof HandoffSchema>;

export const MissionPlanSchema = z.object({
  mission: MissionSchema,
  tasks: z.array(MissionTaskSchema).min(1).max(100),
  handoffs: z.array(HandoffSchema).max(200),
}).strict();
export type MissionPlan = z.infer<typeof MissionPlanSchema>;

export type AgentRegistry = {
  agents: Record<AgentName, AgentRegistryEntry>;
  skills: Record<string, SkillDefinition>;
  tools: Record<string, ToolDefinition>;
};

const COMMON_SKILLS: SkillDefinition[] = [
  { key: 'mission-planning', version: 1, description: 'Décomposer un objectif en tâches bornées et traçables.', capabilities: ['read', 'propose'], reversible: true },
  { key: 'human-escalation', version: 1, description: 'Préparer une escalade explicite avec contexte minimal.', capabilities: ['propose'], reversible: true },
  { key: 'provenance', version: 1, description: 'Associer chaque sortie à ses sources et à son niveau de confiance.', capabilities: ['read', 'propose'], reversible: true },
  { key: 'guardrail-check', version: 1, description: 'Exécuter les garde-fous déterministes avant toute décision.', capabilities: ['read'], reversible: true },
];

const COMMON_TOOLS: ToolDefinition[] = [
  { key: 'team-context-read', version: 1, description: 'Lire les données métier de l’équipe courante.', readOnly: true, requiresHumanApproval: false },
  { key: 'mission-handoff', version: 1, description: 'Transmettre un résultat à un agent autorisé.', readOnly: false, requiresHumanApproval: false },
  { key: 'human-approval', version: 1, description: 'Demander et enregistrer une validation humaine.', readOnly: false, requiresHumanApproval: true },
];

const AGENT_SKILLS: Record<AgentName, string[]> = {
  redaction: ['provenance', 'guardrail-check', 'human-escalation'],
  tri: ['provenance', 'guardrail-check'],
  'tri-drive': ['provenance', 'guardrail-check', 'human-escalation'],
  compte_rendu: ['provenance', 'guardrail-check'],
  mise_en_place: ['provenance', 'guardrail-check'],
  production: ['provenance', 'guardrail-check', 'human-escalation'],
  assistance: ['provenance', 'human-escalation'],
  assistant: ['provenance', 'human-escalation'],
};

export function buildAgentRegistry(): AgentRegistry {
  const skills = Object.fromEntries(COMMON_SKILLS.map((skill) => [skill.key, skill]));
  const tools = Object.fromEntries(COMMON_TOOLS.map((tool) => [tool.key, tool]));
  const agents = Object.fromEntries(
    Object.entries(AGENT_DEFINITIONS).map(([name, definition]) => [name, {
      definition,
      skills: ['mission-planning', ...AGENT_SKILLS[name as AgentName]],
      tools: ['team-context-read', 'mission-handoff', 'human-approval'],
    } satisfies AgentRegistryEntry])
  ) as Record<AgentName, AgentRegistryEntry>;
  return { agents, skills, tools };
}

export const AGENT_REGISTRY = buildAgentRegistry();

export function getAgentDefinition(name: AgentName): AgentDefinition {
  return AGENT_DEFINITIONS[name];
}

export function canUseTool(agent: AgentName, toolKey: string, autonomy: AutonomyLevel): boolean {
  const entry = AGENT_REGISTRY.agents[agent];
  const tool = AGENT_REGISTRY.tools[toolKey];
  if (!entry || !tool || !entry.tools.includes(toolKey)) return false;
  const requestedRank = AUTONOMY_LEVELS.indexOf(autonomy);
  const ceilingRank = AUTONOMY_LEVELS.indexOf(entry.definition.maxAutonomy);
  const effectiveAutonomy = AUTONOMY_LEVELS[Math.min(requestedRank, ceilingRank)];
  if (tool.requiresHumanApproval) return effectiveAutonomy !== 'L0';
  return true;
}

export function validateMissionPlan(input: unknown): MissionPlan {
  const parsed = MissionPlanSchema.parse(input);
  if (parsed.mission.teamId !== parsed.tasks[0]!.teamId) throw new Error('MISSION_TEAM_SCOPE');
  if (parsed.tasks.some((task) => task.missionId !== parsed.mission.id || task.teamId !== parsed.mission.teamId)) throw new Error('TASK_TEAM_SCOPE');
  if (parsed.handoffs.some((handoff) => handoff.missionId !== parsed.mission.id || handoff.teamId !== parsed.mission.teamId)) throw new Error('HANDOFF_TEAM_SCOPE');
  const taskIds = new Set(parsed.tasks.map((task) => task.id));
  if (parsed.tasks.some((task) => task.dependsOn.some((dependency) => !taskIds.has(dependency) || dependency === task.id))) throw new Error('TASK_DEPENDENCY_INVALID');
  return parsed;
}
