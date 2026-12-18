import { z } from 'zod';
import type { AgentName, RunContext } from './runner';
import { AgentRuntime, toolDefinition, type AgentRuntimeContext, type RuntimeTool } from './runtime';
import { canUseTool, type ToolDefinition } from './contracts';

export type GatewayTool<I = unknown, O = unknown> = RuntimeTool & {
  input: z.ZodType<I>;
  output?: z.ZodType<O>;
  /** Une écriture/externalité doit rester dans le sandbox avant toute approbation humaine. */
  sandboxed?: boolean;
};

export type ToolGatewayOptions = {
  tools: readonly GatewayTool[];
  requireSandboxForWrites?: boolean;
};

export class ToolGatewayError extends Error {
  constructor(public readonly code: string, message: string) {
    super(`${code}:${message}`);
  }
}

export class ToolGateway {
  private readonly tools: Map<string, GatewayTool>;
  private readonly requireSandboxForWrites: boolean;

  constructor(options: ToolGatewayOptions) {
    this.tools = new Map(options.tools.map((tool) => [tool.definition.key, tool]));
    this.requireSandboxForWrites = options.requireSandboxForWrites ?? true;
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
    if (this.requireSandboxForWrites && !tool.definition.readOnly && tool.sandboxed !== true) {
      await run.guard('tool-sandbox', [{ ruleId: 'tool.sandbox_required', severity: 'block', message: `Outil non sandboxé : ${toolKey}` }], 'blocked');
      throw new ToolGatewayError('TOOL_SANDBOX_REQUIRED', toolKey);
    }
    const result = await runtime.invokeTool(context, toolKey, parsed.data, run);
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
