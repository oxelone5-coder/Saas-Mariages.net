import type { Metadata } from 'next';
import { desc, eq } from 'drizzle-orm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/app/page-header';
import { db } from '@/lib/db/drizzle';
import { automationFlows, type AutomationGraph } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';
import { FlowEditor } from './flow-editor';

export const metadata: Metadata = { title: 'Studio des automatisations' };
export const dynamic = 'force-dynamic';

const labels: Record<string, string> = { declencheur: 'Déclencheur', condition: 'Condition', delai: 'Délai', action_email: 'E-mail', action_ia: 'IA', action_notifier: 'Notification', action_statut: 'Statut', action_memoire: 'Mémoire', validation: 'Validation', fin: 'Fin' };

function graphOf(value: AutomationGraph) {
  const nodes = value.nodes ?? [];
  const edges = value.edges ?? [];
  return <svg viewBox="0 0 900 360" className="h-auto min-h-56 w-full rounded-md border bg-muted/20" role="img" aria-label="Graphe de l’automatisation">
    {edges.map((edge) => { const from = nodes.find((node) => node.id === edge.from); const to = nodes.find((node) => node.id === edge.to); return from && to ? <line key={edge.id} x1={from.x + 70} y1={from.y + 26} x2={to.x + 70} y2={to.y + 26} stroke="currentColor" strokeOpacity=".35" strokeWidth="2" /> : null; })}
    {nodes.map((node) => <g key={node.id}><rect x={node.x} y={node.y} width="140" height="52" rx="8" fill="var(--background)" stroke="currentColor" strokeOpacity=".45" /><text x={node.x + 70} y={node.y + 21} textAnchor="middle" fontSize="12" fontWeight="600">{labels[node.type] ?? node.type}</text><text x={node.x + 70} y={node.y + 39} textAnchor="middle" fontSize="11" fill="currentColor" opacity=".7">{node.label.slice(0, 20)}</text></g>)}
  </svg>;
}

export default async function StudioPage() {
  const { team } = await requireTeam();
  const flows = await db.select().from(automationFlows).where(eq(automationFlows.teamId, team.id)).orderBy(desc(automationFlows.updatedAt));
  return <>
    <PageHeader title="Studio des automatisations" description="Les flux de votre espace, avec leur graphe et leur état d’exécution." />
    <div className="space-y-6">{flows.length === 0 && <Card><CardContent className="py-8 text-sm text-muted-foreground">Aucun flux enregistré. Les automatisations sont créées après validation d’un besoin métier.</CardContent></Card>}{flows.map((flow) => <Card key={flow.id}><CardHeader><div className="flex flex-wrap items-start justify-between gap-3"><div><CardTitle>{flow.name}</CardTitle><CardDescription>{flow.description ?? 'Flux sans description'} - modèle {flow.template}</CardDescription></div><span className="text-sm text-muted-foreground">{flow.status === 'active' ? 'Actif' : flow.status === 'paused' ? 'En pause' : 'Brouillon'} - v{flow.version}</span></div></CardHeader><CardContent><div className="mb-3 text-xs text-muted-foreground">{flow.graph.nodes.length} nœuds et {flow.graph.edges.length} liaisons. Dernière mise à jour : {flow.updatedAt.toLocaleString('fr-FR')}</div>{graphOf(flow.graph)}<FlowEditor flow={{ id: flow.id, name: flow.name, status: flow.status, graph: flow.graph }} /></CardContent></Card>)}</div>
  </>;
}
