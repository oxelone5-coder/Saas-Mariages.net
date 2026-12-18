import { z } from 'zod';
import type { AutomationGraph } from '@/lib/db/schema';

export const automationGraphSchema = z.object({
  version: z.literal(1),
  nodes: z.array(z.object({
    id: z.string().min(1).max(80),
    type: z.enum(['declencheur', 'condition', 'delai', 'action_email', 'action_ia', 'action_notifier', 'action_statut', 'action_memoire', 'validation', 'fin']),
    label: z.string().min(1).max(160),
    x: z.number().finite(),
    y: z.number().finite(),
    config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  })).min(1).max(100),
  edges: z.array(z.object({
    id: z.string().min(1).max(80),
    from: z.string(),
    to: z.string(),
    label: z.string().nullable().optional(),
    branch: z.enum(['oui', 'non']).nullable().optional(),
  })).max(200),
}).superRefine((graph, ctx) => {
  const ids = new Set(graph.nodes.map((node) => node.id));
  if (ids.size !== graph.nodes.length) ctx.addIssue({ code: 'custom', message: 'Chaque nœud doit avoir un identifiant unique.' });
  if (graph.edges.some((edge) => !ids.has(edge.from) || !ids.has(edge.to))) ctx.addIssue({ code: 'custom', message: 'Une liaison pointe vers un nœud absent.' });
  if (!graph.nodes.some((node) => node.type === 'declencheur')) ctx.addIssue({ code: 'custom', message: 'Le graphe doit avoir un déclencheur.' });
  if (!graph.nodes.some((node) => node.type === 'fin')) ctx.addIssue({ code: 'custom', message: 'Le graphe doit avoir une fin.' });
});

export function parseAutomationGraph(value: unknown): AutomationGraph {
  return automationGraphSchema.parse(value) as AutomationGraph;
}
