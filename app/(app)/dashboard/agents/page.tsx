import type { Metadata } from 'next';
import Link from 'next/link';
import { and, count, desc, eq, gte } from 'drizzle-orm';
import { Bot, ClipboardList, FileText, FolderOpen, LifeBuoy, Mail, MessageSquare, PenLine, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AGENT_DEFINITIONS, type AgentName } from '@/lib/control/runner';
import { AGENT_WORKSPACES } from '@/lib/agents/workspaces';
import { AgentWorkspacePreview } from '@/components/app/agent-workspace-preview';
import { db } from '@/lib/db/drizzle';
import { agentRuns, agents } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/app/page-header';

export const metadata: Metadata = { title: 'Agents' };
export const dynamic = 'force-dynamic';

const icons: Record<AgentName, LucideIcon> = {
  redaction: PenLine,
  tri: Mail,
  'tri-drive': FolderOpen,
  compte_rendu: FileText,
  mise_en_place: Sparkles,
  production: ClipboardList,
  assistance: LifeBuoy,
  assistant: MessageSquare,
};

const statusText: Record<string, { label: string; variant: 'success' | 'warning' | 'muted' | 'destructive' }> = {
  succeeded: { label: 'Terminée', variant: 'success' },
  escalated: { label: 'À examiner', variant: 'warning' },
  failed: { label: 'Échec', variant: 'destructive' },
  blocked: { label: 'Bloquée', variant: 'muted' },
  running: { label: 'En cours', variant: 'muted' },
};

const numberFormat = new Intl.NumberFormat('fr-FR');
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' });

export default async function AgentsPage() {
  const { team } = await requireTeam();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const definitions = Object.values(AGENT_DEFINITIONS);
  const [activityRows, latestRunRows] = await Promise.all([
    db.select({ name: agents.name, total: count() })
      .from(agentRuns)
      .innerJoin(agents, eq(agentRuns.agentId, agents.id))
      .where(and(eq(agentRuns.teamId, team.id), gte(agentRuns.startedAt, since)))
      .groupBy(agents.name),
    Promise.all(definitions.map((definition) => db.select({ name: agents.name, status: agentRuns.status, startedAt: agentRuns.startedAt })
      .from(agentRuns)
      .innerJoin(agents, eq(agentRuns.agentId, agents.id))
      .where(and(eq(agentRuns.teamId, team.id), eq(agents.name, definition.name)))
      .orderBy(desc(agentRuns.startedAt), desc(agentRuns.id))
      .limit(1))),
  ]);

  const weeklyRuns = new Map(activityRows.map((row) => [row.name, Number(row.total)]));
  const latestRun = new Map(latestRunRows.flat().map((run) => [run.name, run]));
  const runsThisWeek = [...weeklyRuns.values()].reduce((total, value) => total + value, 0);
  const agentsThisWeek = [...weeklyRuns.values()].filter((value) => value > 0).length;

  return (
    <>
      <PageHeader title="Agents" description="Les huit espaces spécialisés d’Aumatly, réunis dans votre tableau de bord." />

      <section aria-label="Activité des agents" className="agent-card-enter mb-6 grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardDescription>Espaces spécialisés</CardDescription><CardTitle className="text-2xl">{definitions.length}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Chaque rôle garde son parcours métier propre.</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription>Exécutions sur 7 jours</CardDescription><CardTitle className="text-2xl tabular-nums">{numberFormat.format(runsThisWeek)}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Traces enregistrées pour votre espace uniquement.</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription>Agents avec activité</CardDescription><CardTitle className="text-2xl tabular-nums">{agentsThisWeek} / {definitions.length}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Au moins une exécution enregistrée durant cette période.</CardContent>
        </Card>
      </section>

      <div role="note" className="bg-muted/50 text-muted-foreground mb-6 rounded-xl border px-4 py-3 text-sm">
        Le niveau indiqué est le plafond défini dans le code: L0 propose, L1 agit de façon réversible, L2 autorise une action irréversible mais plafonnée. Cette page centralise les accès et les traces; les actions restent dans leur module métier et toute exécution IA passe par le contrôle central Aumatly.
      </div>

      <section aria-label="Espaces spécialisés" className="grid min-w-0 gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {definitions.map((definition, index) => {
          const name = definition.name as AgentName;
          const workspace = AGENT_WORKSPACES[name];
          const Icon = icons[name];
          const last = latestRun.get(name);
          const state = last ? statusText[last.status] ?? { label: 'État enregistré', variant: 'muted' as const } : null;
          const runCount = weeklyRuns.get(name) ?? 0;
          return (
            <Card key={name} style={{ '--agent-index': index } as React.CSSProperties} className="agent-card-enter group relative flex min-w-0 flex-col overflow-hidden border-border/80 bg-card/90 transition-[transform,border-color,box-shadow] duration-300 ease-out">
              <CardHeader className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-gradient-to-br from-muted to-background transition-transform duration-300 group-hover:scale-105"><Icon className="size-5" aria-hidden /></div>
                  <Badge variant="muted">Autonomie max. {definition.maxAutonomy}</Badge>
                </div>
                <div className="space-y-1">
                  <CardTitle className="text-lg">{workspace.title}</CardTitle>
                  <CardDescription>{workspace.summary}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <AgentWorkspacePreview name={name} />
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">Périmètre</h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm">
                    {workspace.capabilities.map((capability) => <li key={capability}>{capability}</li>)}
                  </ul>
                </div>
                <p className="border-l-2 border-primary/50 pl-3 text-xs text-muted-foreground">{workspace.focus}</p>
                <div className="bg-muted/40 rounded-lg px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">Exécutions sur 7 jours</span>
                    <span className="font-medium tabular-nums">{numberFormat.format(runCount)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    {state ? <><Badge variant={state.variant}>{state.label}</Badge><span className="text-muted-foreground">{dateFormat.format(last!.startedAt)}</span></> : <span className="text-muted-foreground">Aucune exécution enregistrée dans cet espace.</span>}
                  </div>
                </div>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  {workspace.actions.map((action) => (
                    <Button key={action.href} asChild size="sm" variant="outline" title={action.purpose}>
                      <Link href={action.href}>{action.label}</Link>
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>
    </>
  );
}
