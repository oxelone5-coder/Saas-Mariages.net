import type { Metadata } from 'next';
import Link from 'next/link';
import { and, desc, eq } from 'drizzle-orm';
import { Archive, BrainCircuit, GitBranch, History, Layers3, Search, ShieldAlert, Sparkles, Waypoints } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/app/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AgentConsoleShell, ConsoleLegend, ConsolePanel } from '@/components/app/agent-console-shell';
import { db } from '@/lib/db/drizzle';
import { memoryConflicts, memoryConsolidationRuns, memoryEntries, memoryEntryVersions, memoryRelations, memoryRetrievalEvents, memorySources } from '@/lib/db/schema';
import { searchMemory } from '@/lib/memory/service';
import { requireTeam } from '@/lib/team';
import { MemoryEditor } from './memory-editor';

export const metadata: Metadata = { title: 'Console Memory' };
export const dynamic = 'force-dynamic';

const kindLabels: Record<string, string> = { episodic: 'Épisodique', semantic: 'Sémantique', procedural: 'Procédurale', analytic: 'Analytique' };
const statusLabels: Record<string, string> = { proposed: 'Proposées', confirmed: 'Confirmées', conflicted: 'En conflit', deprecated: 'Obsolètes', rejected: 'Rejetées', expired: 'Expirées' };
const trustLabels: Record<string, string> = { confirmed: 'Confirmée', observed: 'Observée', derived: 'Dérivée', untrusted: 'Non fiable' };
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' });

function SparkBars({ values, color = 'bg-primary' }: { values: number[]; color?: string }) {
  const max = Math.max(...values, 1);
  return <div className="flex h-28 items-end gap-1.5" aria-label="Histogramme d’activité mémoire">{values.map((value, index) => <div key={`${value}-${index}`} className="flex min-w-0 flex-1 flex-col items-center gap-1"><div className={`w-full rounded-t-sm ${color} opacity-70`} style={{ height: `${Math.max(8, value / max * 92)}%` }} /><span className="text-[9px] text-muted-foreground">{index + 1}</span></div>)}</div>;
}

function MemoryGraph({ relations, entries }: { relations: typeof memoryRelations.$inferSelect[]; entries: typeof memoryEntries.$inferSelect[] }) {
  const nodes = Array.from(new Set(relations.flatMap((relation) => [relation.fromRef, relation.toRef]))).slice(0, 12);
  const fallback = entries.slice(0, 6).map((entry) => `memory:${entry.id}`);
  const visibleNodes = nodes.length ? nodes : fallback;
  const positions = visibleNodes.map((node, index) => ({ node, x: 12 + (index % 4) * 25, y: 25 + Math.floor(index / 4) * 32 }));
  const positionMap = new Map(positions.map((position) => [position.node, position]));
  return <div className="overflow-hidden rounded-xl border bg-[radial-gradient(circle_at_20%_20%,hsl(var(--primary)/.10),transparent_34%),linear-gradient(135deg,hsl(var(--muted)/.48),transparent)] p-3"><svg viewBox="0 0 100 92" role="img" aria-label="Graphe des connaissances et relations mémoire" className="h-64 w-full">{relations.slice(0, 18).map((relation) => { const from = positionMap.get(relation.fromRef); const to = positionMap.get(relation.toRef); return from && to ? <line key={relation.id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="currentColor" strokeOpacity=".24" strokeWidth=".6" /> : null; })}{positions.map(({ node, x, y }, index) => <g key={node}><circle cx={x} cy={y} r={index % 3 === 0 ? 4.2 : 3.2} fill={index % 3 === 0 ? 'hsl(var(--primary))' : 'hsl(var(--foreground))'} fillOpacity={index % 3 === 0 ? '.85' : '.5'} /><text x={x} y={y + 8} textAnchor="middle" fontSize="2.7" fill="currentColor" opacity=".72">{node.replace(':', ' · ').slice(0, 17)}</text></g>)}</svg><div className="flex items-center justify-between border-t pt-3 text-xs text-muted-foreground"><span>{relations.length} relations indexées</span><Link href="/dashboard/graphe" className="font-medium text-primary hover:underline">Ouvrir l’explorateur complet</Link></div></div>;
}

export default async function MemoryPage() {
  const { team } = await requireTeam();
  const [entries, sources, conflicts, versions, consolidations, retrievals, relations] = await Promise.all([
    searchMemory({ teamId: team.id, limit: 100 }, db),
    db.select().from(memorySources).where(eq(memorySources.teamId, team.id)).orderBy(desc(memorySources.createdAt)).limit(80),
    db.select().from(memoryConflicts).where(and(eq(memoryConflicts.teamId, team.id), eq(memoryConflicts.status, 'open'))).orderBy(desc(memoryConflicts.createdAt)).limit(20),
    db.select().from(memoryEntryVersions).where(eq(memoryEntryVersions.teamId, team.id)).orderBy(desc(memoryEntryVersions.createdAt)).limit(30),
    db.select().from(memoryConsolidationRuns).where(eq(memoryConsolidationRuns.teamId, team.id)).orderBy(desc(memoryConsolidationRuns.startedAt)).limit(12),
    db.select().from(memoryRetrievalEvents).where(eq(memoryRetrievalEvents.teamId, team.id)).orderBy(desc(memoryRetrievalEvents.createdAt)).limit(12),
    db.select().from(memoryRelations).where(eq(memoryRelations.teamId, team.id)).orderBy(desc(memoryRelations.createdAt)).limit(100),
  ]);
  const kindCounts = Object.fromEntries(Object.keys(kindLabels).map((kind) => [kind, entries.filter((entry) => entry.kind === kind).length]));
  const statusCounts = Object.fromEntries(Object.keys(statusLabels).map((status) => [status, entries.filter((entry) => entry.status === status).length]));
  const trustCounts = Object.fromEntries(Object.keys(trustLabels).map((trust) => [trust, entries.filter((entry) => entry.trust === trust).length]));
  const avgConfidence = entries.length ? Math.round(entries.reduce((sum, entry) => sum + entry.confidence, 0) / entries.length) : 0;
  const activityValues = Array.from({ length: 7 }, (_, index) => versions.filter((version) => version.createdAt.getDate() === new Date(Date.now() - (6 - index) * 86400000).getDate()).length + retrievals.filter((event) => event.createdAt.getDate() === new Date(Date.now() - (6 - index) * 86400000).getDate()).length);
  const editorEntries = entries.map((entry) => ({ id: entry.id, title: entry.title, content: entry.content, trust: entry.trust, confidence: entry.confidence, category: entry.category, kind: entry.kind, revision: entry.revision, sourceId: entry.sourceId }));

  return <>
    <PageHeader title="Mémoire métier" description="Console de connaissance Aumatly : recherche, provenance, graphe, confiance et décisions humaines." />
    <AgentConsoleShell eyebrow="Agent Memory · knowledge workspace" title="Memory control room" description="Une vue opérationnelle de ce que la mémoire sait, de la manière dont elle le sait et de ce qui doit encore être confirmé. Toutes les données sont limitées à votre espace." status={conflicts.length ? `${conflicts.length} conflit${conflicts.length > 1 ? 's' : ''} à traiter` : 'Synchronisée'} statusTone={conflicts.length ? 'warning' : 'success'} metrics={[{ label: 'Connaissances', value: entries.length, detail: 'actives dans l’index' }, { label: 'Confiance moyenne', value: `${avgConfidence}%`, detail: 'sur les entrées visibles' }, { label: 'Relations', value: relations.length, detail: 'arêtes du graphe' }, { label: 'Conflits ouverts', value: conflicts.length, detail: 'requièrent une décision', tone: conflicts.length ? 'warning' : 'success' }]} navigation={[{ label: 'Vue d’ensemble', href: '/dashboard/memoire', active: true, icon: BrainCircuit }, { label: 'Graphe relationnel', href: '/dashboard/graphe', icon: Waypoints }, { label: 'Versions & provenance', href: '/dashboard/memoire#provenance', icon: History }, { label: 'Consolidations', href: '/dashboard/memoire#consolidation', icon: Sparkles }, { label: 'Récupérations IA', href: '/dashboard/memoire#retrieval', icon: Search }]}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(kindLabels).map(([kind, label]) => <Card key={kind}><CardHeader className="pb-2"><CardDescription>{label}</CardDescription><CardTitle className="text-2xl tabular-nums">{kindCounts[kind]}</CardTitle></CardHeader><CardContent><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary/70" style={{ width: `${entries.length ? (kindCounts[kind] / entries.length) * 100 : 0}%` }} /></div><p className="mt-2 text-xs text-muted-foreground">Nature de mémoire indexée</p></CardContent></Card>)}</div>
      <div className="grid gap-6 xl:grid-cols-[1.15fr_.85fr]">
        <ConsolePanel title="Carte relationnelle" description="Les nœuds montrent les connaissances et objets métier réellement reliés." icon={Waypoints}><MemoryGraph relations={relations} entries={entries} /></ConsolePanel>
        <ConsolePanel title="Santé de la mémoire" description="Répartition des statuts et fiabilité des sources." icon={ShieldAlert}><div className="space-y-5"><ConsoleLegend items={['confirmed', 'observed', 'derived', 'untrusted'].map((trust, index) => ({ label: trustLabels[trust]!, value: trustCounts[trust]!, color: ['bg-emerald-500', 'bg-sky-500', 'bg-violet-500', 'bg-amber-500'][index]! }))} /><div className="grid grid-cols-2 gap-2">{Object.entries(statusLabels).map(([status, label]) => <div key={status} className="rounded-lg border bg-muted/25 p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-lg font-semibold tabular-nums">{statusCounts[status]}</div></div>)}</div><div className="rounded-lg border border-primary/15 bg-primary/[.04] p-3 text-xs leading-5 text-muted-foreground"><strong className="text-foreground">Règle de sécurité :</strong> une entrée dérivée ou non fiable n’est jamais présentée comme une vérité confirmée. La provenance reste consultable avant chaque correction.</div></div></ConsolePanel>
      </div>
      <div className="grid gap-6 xl:grid-cols-[.9fr_1.1fr]">
        <ConsolePanel title="Activité de l’index" description="Versions écrites et contextes récupérés sur les sept dernières périodes." icon={Archive}><SparkBars values={activityValues} /><div className="mt-3 flex justify-between text-xs text-muted-foreground"><span>{versions.length} versions récentes</span><span>{retrievals.length} récupérations journalisées</span></div></ConsolePanel>
        <ConsolePanel title="Conflits ouverts" description="Les divergences sont visibles, jamais écrasées silencieusement." icon={ShieldAlert} action={{ label: 'Voir le graphe', href: '/dashboard/graphe' }}>{conflicts.length === 0 ? <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[.04] p-4 text-sm text-muted-foreground">Aucun conflit ouvert dans cet espace.</div> : <div className="space-y-2">{conflicts.slice(0, 5).map((conflict) => <div key={conflict.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/20 bg-amber-500/[.04] p-3"><div><div className="font-medium">{conflict.conceptKey ?? 'Concept sans clé'}</div><div className="mt-1 text-xs text-muted-foreground">{conflict.description}</div></div><Badge variant={conflict.severity === 'major' ? 'destructive' : 'warning'}>{conflict.severity}</Badge></div>)}</div>}</ConsolePanel>
      </div>
      <section id="provenance"><ConsolePanel title="Explorateur des connaissances" description="Recherche, confirmation et consultation des versions, avec le composant métier existant." icon={Search}><MemoryEditor initialEntries={editorEntries} /></ConsolePanel></section>
      <div className="grid gap-6 xl:grid-cols-2">
        <section id="provenance"><ConsolePanel title="Provenance & versions" description="Dernières modifications et sources qui expliquent chaque valeur." icon={History}>{versions.length === 0 ? <p className="text-sm text-muted-foreground">Aucune version enregistrée.</p> : <div className="space-y-2">{versions.slice(0, 8).map((version) => <div key={version.id} className="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm"><div className="min-w-0"><div className="truncate font-medium">{version.title}</div><div className="mt-1 text-xs text-muted-foreground">v{version.versionNumber} · {version.changeType} · {version.changedBy}</div></div><time className="shrink-0 text-xs text-muted-foreground">{dateFormat.format(version.createdAt)}</time></div>)}</div>}</ConsolePanel></section>
        <section id="consolidation"><ConsolePanel title="Consolidation & récupération" description="Historique des passages déterministes et contextes utilisés par les agents." icon={GitBranch}>{consolidations.length === 0 && retrievals.length === 0 ? <p className="text-sm text-muted-foreground">Aucune exécution enregistrée.</p> : <div className="space-y-2">{consolidations.slice(0, 4).map((run) => <div key={`c-${run.id}`} className="flex items-center justify-between rounded-lg border p-3 text-sm"><span><strong>Consolidation #{run.id}</strong><span className="block text-xs text-muted-foreground">{run.merged} doublon(s) fusionné(s) · {run.conflicts} conflit(s)</span></span><Badge variant={run.status === 'completed' ? 'success' : run.status === 'failed' ? 'destructive' : 'warning'}>{run.status}</Badge></div>)}{retrievals.slice(0, 4).map((event) => <div key={`r-${event.id}`} className="flex items-center justify-between rounded-lg border p-3 text-sm"><span><strong>Récupération · {event.context}</strong><span className="block text-xs text-muted-foreground">{event.entryIds.length} entrée(s) · {event.tokens} tokens · {dateFormat.format(event.createdAt)}</span></span><Badge variant={event.warnings.length ? 'warning' : 'success'}>{event.warnings.length ? 'Avertissement' : 'Sourcée'}</Badge></div>)}</div>}</ConsolePanel></section>
      </div>
      <div id="retrieval" className="rounded-xl border border-primary/15 bg-primary/[.035] p-4 text-sm text-muted-foreground"><div className="flex items-center gap-2 font-medium text-foreground"><Layers3 className="size-4 text-primary" aria-hidden />Sources indexées : {sources.length}</div><p className="mt-1">Les événements de récupération enregistrent les identifiants, scores et avertissements, sans recopier les corps sensibles des messages.</p></div>
    </AgentConsoleShell>
  </>;
}
