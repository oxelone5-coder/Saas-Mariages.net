'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { saveAutomationFlow, setAutomationFlowStatus } from './actions';

export function FlowEditor({ flow }: { flow: { id: number; name: string; status: string; graph: unknown } }) {
  const [name, setName] = useState(flow.name);
  const [graph, setGraph] = useState(JSON.stringify(flow.graph, null, 2));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(action: (data: FormData) => Promise<{ ok: boolean; message?: string; error?: string }>, extra: Record<string, string> = {}) {
    setBusy(true); setMessage(null); setError(null);
    const data = new FormData(); data.set('id', String(flow.id)); data.set('name', name); data.set('graph', graph); Object.entries(extra).forEach(([key, value]) => data.set(key, value));
    const result = await action(data); setBusy(false); if (result.ok) setMessage(result.message ?? 'Terminé.'); else setError(result.error ?? 'Opération impossible.');
  }

  function dryRun() {
    setMessage(null); setError(null);
    try {
      const parsed = JSON.parse(graph) as { version?: number; nodes?: Array<{ type?: string; id?: string }>; edges?: Array<{ from?: string; to?: string }> };
      const nodes = parsed.nodes ?? []; const ids = new Set(nodes.map((node) => node.id));
      if (parsed.version !== 1) throw new Error('Version de graphe non supportée.');
      if (!nodes.some((node) => node.type === 'declencheur')) throw new Error('Le graphe doit avoir un déclencheur.');
      if (!nodes.some((node) => node.type === 'fin')) throw new Error('Le graphe doit avoir une fin.');
      if ((parsed.edges ?? []).some((edge) => !ids.has(edge.from) || !ids.has(edge.to))) throw new Error('Une liaison pointe vers un nœud absent.');
      setMessage(`Dry-run valide : ${nodes.length} nœuds et ${(parsed.edges ?? []).length} liaisons, aucune action externe exécutée.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'JSON invalide.'); }
  }

  return <div className="mt-5 grid gap-4 rounded-md border p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"><div className="space-y-3"><label className="block text-sm font-medium" htmlFor={`flow-name-${flow.id}`}>Nom du flux</label><input id={`flow-name-${flow.id}`} value={name} onChange={(event) => setName(event.target.value)} className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm" maxLength={120} /><div className="flex flex-wrap gap-2"><Button type="button" size="sm" onClick={() => submit(saveAutomationFlow)} disabled={busy}>Enregistrer</Button><Button type="button" size="sm" variant="outline" onClick={dryRun} disabled={busy}>Dry-run</Button><Button type="button" size="sm" variant="ghost" onClick={() => submit(setAutomationFlowStatus, { status: flow.status === 'active' ? 'paused' : 'active' })} disabled={busy}>{flow.status === 'active' ? 'Mettre en pause' : 'Activer'}</Button></div>{message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div><div><label className="mb-2 block text-sm font-medium" htmlFor={`flow-graph-${flow.id}`}>Graphe JSON version 1</label><textarea id={`flow-graph-${flow.id}`} value={graph} onChange={(event) => setGraph(event.target.value)} className="border-input bg-background min-h-64 w-full rounded-md border p-3 font-mono text-xs" spellCheck={false} /></div></div>;
}
