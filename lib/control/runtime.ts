import { AGENT_REGISTRY, canUseTool, type SkillDefinition, type ToolDefinition } from './contracts';
import { AGENT_DEFINITIONS, runAgent, type AgentName, type ControlStore, type RunContext, type RunResult } from './runner';
import type { AutonomyLevel } from '../db/schema';

export type RuntimeMemory = {
  entries: readonly unknown[];
  sources: readonly unknown[];
  warnings: readonly string[];
  tokens: number;
};

export type AgentRuntimeContext = {
  teamId: number;
  agent: AgentName;
  missionId?: string;
  taskId?: string;
  objective: string;
  input: Record<string, unknown>;
  memory: RuntimeMemory;
  skills: readonly SkillDefinition[];
  tools: readonly ToolDefinition[];
  approvals: readonly string[];
};

export type RuntimeSkill = {
  definition: SkillDefinition;
  execute: (context: AgentRuntimeContext, run: RunContext) => Promise<unknown>;
};

export type RuntimeTool = {
  definition: ToolDefinition;
  execute: (context: AgentRuntimeContext, input: unknown, run: RunContext) => Promise<unknown>;
};

export type AgentRuntimeOptions = {
  store: ControlStore;
  memory?: (input: { teamId: number; agent: AgentName; objective: string; taskId?: string }) => Promise<RuntimeMemory>;
  approvalVerifier?: (input: { approvalId: string; runId: number; teamId: number; agent: AgentName; missionId?: string; taskId?: string; toolKey: string; payload: unknown }) => Promise<boolean>;
  skills?: readonly RuntimeSkill[];
  tools?: readonly RuntimeTool[];
  now?: Date;
  env?: Record<string, string | undefined>;
};

export type RuntimeRequest<T> = {
  agent: AgentName;
  teamId: number;
  trigger: string;
  idempotencyKey: string;
  objective: string;
  input?: Record<string, unknown>;
  missionId?: string;
  taskId?: string;
  approvals?: readonly string[];
  entity?: { type: string; id: number };
  summarize?: (value: T) => Record<string, unknown>;
};

const EMPTY_MEMORY: RuntimeMemory = { entries: [], sources: [], warnings: [], tokens: 0 };

function registrySkills(agent: AgentName): SkillDefinition[] {
  return AGENT_REGISTRY.agents[agent].skills.map((key) => AGENT_REGISTRY.skills[key]).filter((skill): skill is SkillDefinition => Boolean(skill));
}

function registryTools(agent: AgentName): ToolDefinition[] {
  return AGENT_REGISTRY.agents[agent].tools.map((key) => AGENT_REGISTRY.tools[key]).filter((tool): tool is ToolDefinition => Boolean(tool));
}

export class AgentRuntime {
  private readonly skills: Map<string, RuntimeSkill>;
  private readonly tools: Map<string, RuntimeTool>;
  private readonly options: AgentRuntimeOptions;

  constructor(options: AgentRuntimeOptions) {
    this.options = options;
    this.skills = new Map((options.skills ?? []).map((skill) => [skill.definition.key, skill]));
    this.tools = new Map((options.tools ?? []).map((tool) => [tool.definition.key, tool]));
  }

  discover(agent: AgentName, autonomy: AutonomyLevel) {
    const allowedTools = registryTools(agent).filter((tool) => canUseTool(agent, tool.key, autonomy));
    return { skills: registrySkills(agent), tools: allowedTools };
  }

  async createContext<T>(request: RuntimeRequest<T>, autonomy: AutonomyLevel = AGENT_DEFINITIONS[request.agent].maxAutonomy): Promise<AgentRuntimeContext> {
    const discovered = this.discover(request.agent, autonomy);
    const memory = this.options.memory
      ? await this.options.memory({ teamId: request.teamId, agent: request.agent, objective: request.objective, taskId: request.taskId })
      : EMPTY_MEMORY;
    return {
      teamId: request.teamId,
      agent: request.agent,
      missionId: request.missionId,
      taskId: request.taskId,
      objective: request.objective,
      input: request.input ?? {},
      memory,
      skills: discovered.skills,
      tools: discovered.tools,
      approvals: request.approvals ?? [],
    };
  }

  async invokeTool(context: AgentRuntimeContext, toolKey: string, input: unknown, run: RunContext): Promise<unknown> {
    if (context.teamId !== run.teamId || context.agent !== run.agent || context.missionId !== run.missionId || context.taskId !== run.taskId) {
      throw new Error('RUNTIME_CONTEXT_SCOPE_MISMATCH');
    }
    const definition = context.tools.find((tool) => tool.key === toolKey);
    const implementation = this.tools.get(toolKey);
    if (!definition || !implementation) throw new Error(`TOOL_NOT_AVAILABLE:${toolKey}`);
    if (!canUseTool(context.agent, toolKey, run.policy.autonomy)) throw new Error(`TOOL_FORBIDDEN:${toolKey}`);
    if (definition.requiresHumanApproval) {
      let approved = false;
      const verifier = this.options.approvalVerifier;
      if (verifier) {
        for (const approvalId of context.approvals) {
          if (await verifier({ approvalId, runId: run.runId, teamId: context.teamId, agent: context.agent, missionId: context.missionId, taskId: context.taskId, toolKey, payload: input })) {
            approved = true;
            break;
          }
        }
      }
      if (!approved) throw new Error(`HUMAN_APPROVAL_REQUIRED:${toolKey}`);
    }
    await run.decision(`tool:${toolKey}:authorized`, { teamId: context.teamId, missionId: context.missionId, taskId: context.taskId });
    return implementation.execute(context, input, run);
  }

  async executeSkills(context: AgentRuntimeContext, run: RunContext): Promise<Record<string, unknown>> {
    const output: Record<string, unknown> = {};
    for (const definition of context.skills) {
      const implementation = this.skills.get(definition.key);
      if (!implementation) continue;
      output[definition.key] = await implementation.execute(context, run);
    }
    return output;
  }

  async run<T>(request: RuntimeRequest<T>, execute: (context: AgentRuntimeContext, run: RunContext) => Promise<T>): Promise<RunResult<T>> {
    return runAgent(this.options.store, {
      agent: request.agent,
      teamId: request.teamId,
      trigger: request.trigger,
      idempotencyKey: request.idempotencyKey,
      missionId: request.missionId,
      taskId: request.taskId,
      entity: request.entity,
      summarize: request.summarize,
      now: this.options.now,
      env: this.options.env,
    }, async (run) => {
      const context = await this.createContext(request, run.policy.autonomy);
      return execute(context, run);
    });
  }
}

export function skillDefinition(key: string): SkillDefinition {
  const definition = AGENT_REGISTRY.skills[key];
  if (!definition) throw new Error(`SKILL_NOT_FOUND:${key}`);
  return definition;
}

export function toolDefinition(key: string): ToolDefinition {
  const definition = AGENT_REGISTRY.tools[key];
  if (!definition) throw new Error(`TOOL_NOT_FOUND:${key}`);
  return definition;
}
