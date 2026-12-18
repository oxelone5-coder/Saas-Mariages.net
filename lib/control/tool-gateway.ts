import { z } from 'zod';
import type { AgentName, RunContext } from './runner';
import { AgentRuntime, toolDefinition, type AgentRuntimeContext, type RuntimeTool } from './runtime';
import { canUseTool, type ToolDefinition } from './contracts';

export type GatewayTool<I = unknown, O = unknown> = RuntimeTool & {
  input: z.ZodType<I>;
  output?: z.ZodType<O>;
};

/** L’intégrateur doit fournir une isolation effective; ce contrat n’en implémente pas une. */
export type ToolIsolationExecutor = {
  execute<T>(scope: { teamId: number; agent: AgentName; toolKey: string }, operation: () => Promise<T>): Promise<T>;
};

export type ToolGatewayOptions = {
  tools: readonly GatewayTool[];
  isolationExecutor?: ToolIsolationExecutor;
};

export class ToolGatewayError extends Error {
  constructor(public readonly code: string, message: string) {
    super(`${code}:${message}`);
  }
}

export class ToolGateway {
  private readonly tools: Map<string, GatewayTool>;
  private readonly isolationExecutor?: ToolIsolationExecutor;

  constructor(options: ToolGatewayOptions) {
    this.tools = new Map(options.tools.map((tool) => [tool.definition.key, tool]));
    this.isolationExecutor = options.isolationExecutor;
    for (const tool of options.tools) {
      if (tool.definition.key !== toolDefinition(tool.definition.key).key) throw new ToolGatewayError('TOOL_REGISTRY_MISMATCH', tool.definition.key);
    }
  }

  describe(agent: AgentName, autonomy: Parameters<typeof canUseTool>[2]): ToolDefinition[] {
    return [...this.tools.values()]
      .filter((tool) => canUseTool(agent, tool.definition.key, autonomy))
      .map((tool) => tool.definition);
  }

  async invoke<I, O>(
    runtime: AgentRuntime,
    context: AgentRuntimeContext,
    toolKey: string,
    rawInput: unknown,
    run: RunContext,
  ): Promise<O> {
    const tool = this.tools.get(toolKey);
    if (!tool) throw new ToolGatewayError('TOOL_NOT_REGISTERED', toolKey);
    if (!context.tools.some((candidate) => candidate.key === toolKey)) throw new ToolGatewayError('TOOL_NOT_DISCOVERED', toolKey);
    const parsed = tool.input.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new ToolGatewayError('TOOL_INPUT_INVALID', parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '));
    }
    if (!tool.definition.readOnly && !this.isolationExecutor) {
      await run.guard('tool-isolation', [{ ruleId: 'tool.isolation_required', severity: 'block', message: `Outil d’écriture sans exécuteur isolé : ${toolKey}` }], 'blocked');
      throw new ToolGatewayError('TOOL_ISOLATION_REQUIRED', toolKey);
    }
    const operation = () => runtime.invokeTool(context, toolKey, parsed.data, run);
    const result = !tool.definition.readOnly
      ? await this.isolationExecutor!.execute({ teamId: context.teamId, agent: context.agent, toolKey }, operation)
      : await operation();
    if (tool.output) {
      const checked = tool.output.safeParse(result);
      if (!checked.success) throw new ToolGatewayError('TOOL_OUTPUT_INVALID', toolKey);
      return checked.data as O;
    }
    return result as O;
  }
}

export function defineGatewayTool<I, O>(tool: GatewayTool<I, O>): GatewayTool<I, O> {
  return tool;
}
