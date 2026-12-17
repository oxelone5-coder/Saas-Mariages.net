import type { Metadata } from 'next';
import { desc, eq } from 'drizzle-orm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/app/page-header';
import { db } from '@/lib/db/drizzle';
import { agentRuns, emailSends, escalations, featureFlags, memoryConsolidationRuns, outboxEvents } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';
import { ReconcileControls, RetryControls } from './ops-controls';

export const metadata: Metadata = { title: 'Système' };
export const dynamic = 'force-dynamic';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' });
const statusLabels: Record<string, string> = {
  pending: 'En attente', processing: 'En cours', processed: 'Traité', failed: 'Échec', dead: 'Bloqué',
  sending: 'Envoi en cours', sent: 'Envoyé', uncertain: 'À réconcilier', running: 'En cours', completed: 'Terminé',
};

function Status({ value }: { value: string | null }) {
  const label = value ? statusLabels[value] ?? value : 'Non renseigné';
  const attention = value === 'failed' || value === 'dead' || value === 'uncertain';
  return <span className={attention ? 'font-medium text-destructive' : 'text-muted-foreground'}>{label}</span>;
}

export default async function SystemePage() {
  const { team } = await requireTeam();
  const [outbox, emails, agents, consolidations, openEscalations, flags] = await Promise.all([
    db.select().from(outboxEvents).where(eq(outboxEvents.teamId, team.id)).orderBy(desc(outboxEvents.createdAt)).limit(20),
    db.select().from(emailSends).where(eq(emailSends.teamId, team.id)).orderBy(desc(emailSends.updatedAt)).limit(20),
    db.select().from(agentRuns).where(eq(agentRuns.teamId, team.id)).orderBy(desc(agentRuns.startedAt)).limit(20),
    db.select().from(memoryConsolidationRuns).where(eq(memoryConsolidationRuns.teamId, team.id)).orderBy(desc(memoryConsolidationRuns.startedAt)).limit(10),
    db.select().from(escalations).where(eq(escalations.teamId, team.id)).orderBy(desc(escalations.createdAt)).limit(20),
    db.select().from(featureFlags).where(eq(featureFlags.teamId, team.id)).orderBy(featureFlags.key),
  ]);
  const attention = outbox.filter((row) => row.status === 'failed' || row.status === 'dead').length + emails.filter((row) => row.status === 'uncertain').length + openEscalations.filter((row) => row.status === 'open').length;

  return (
    <>
      <PageHeader title="Système" description="État de votre espace : événements, envois, agents et alertes." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Points à vérifier</CardDescription><CardTitle className="text-2xl">{attention}</CardTitle></CardHeader><CardContent className="text-muted-foreground text-xs">Échecs, envois incertains et escalades ouvertes</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Événements récents</CardDescription><CardTitle className="text-2xl">{outbox.length}</CardTitle></CardHeader><CardContent className="text-muted-foreground text-xs">Derniers événements de la file transactionnelle</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Fonctions configurées</CardDescription><CardTitle className="text-2xl">{flags.filter((flag) => flag.enabled).length}/{flags.length}</CardTitle></CardHeader><CardContent className="text-muted-foreground text-xs">Drapeaux actifs dans cet espace</CardContent></Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card><CardHeader><CardTitle>File transactionnelle</CardTitle><CardDescription>Les événements sont isolés par espace et repris sans doublon.</CardDescription></CardHeader><CardContent className="px-0"><ul className="divide-y">{outbox.length === 0 && <li className="px-6 py-5 text-sm text-muted-foreground">Aucun événement.</li>}{outbox.map((row) => <li key={row.id} className="px-6 py-3 text-sm"><div className="flex items-center justify-between gap-3"><span className="min-w-0 truncate"><span className="font-medium">{row.eventType}</span><span className="block text-xs text-muted-foreground">{row.aggregateType} {row.aggregateId} - {dateFormat.format(row.createdAt)}</span></span><Status value={row.status} /></div>{row.status === 'dead' && <RetryControls id={row.id} />}</li>)}</ul></CardContent></Card>
        <Card><CardHeader><CardTitle>Envois d’e-mails</CardTitle><CardDescription>Un envoi incertain reste à réconcilier avant une nouvelle tentative.</CardDescription></CardHeader><CardContent className="px-0"><ul className="divide-y">{emails.length === 0 && <li className="px-6 py-5 text-sm text-muted-foreground">Aucun envoi.</li>}{emails.map((row) => <li key={row.id} className="px-6 py-3 text-sm"><div className="flex items-center justify-between gap-3"><span className="min-w-0 truncate"><span className="font-medium">{row.subject ?? row.purpose}</span><span className="block text-xs text-muted-foreground">{dateFormat.format(row.updatedAt)} - {row.provider ?? 'fournisseur non défini'}</span></span><Status value={row.status} /></div>{row.status === 'uncertain' && <div className="mt-2"><ReconcileControls id={row.id} /></div>}</li>)}</ul></CardContent></Card>
        <Card><CardHeader><CardTitle>Agents et mémoire</CardTitle><CardDescription>Les derniers traitements et consolidations de cet espace.</CardDescription></CardHeader><CardContent className="px-0"><ul className="divide-y">{agents.length === 0 && consolidations.length === 0 && <li className="px-6 py-5 text-sm text-muted-foreground">Aucun traitement.</li>}{agents.slice(0, 10).map((row) => <li key={`agent-${row.id}`} className="flex items-center justify-between gap-3 px-6 py-3 text-sm"><span><span className="font-medium">Agent {row.agentId}</span><span className="block text-xs text-muted-foreground">{row.trigger} - {dateFormat.format(row.startedAt)}</span></span><Status value={row.status} /></li>)}{consolidations.slice(0, 5).map((row) => <li key={`memory-${row.id}`} className="flex items-center justify-between gap-3 px-6 py-3 text-sm"><span><span className="font-medium">Consolidation mémoire</span><span className="block text-xs text-muted-foreground">{dateFormat.format(row.startedAt)}</span></span><Status value={row.status} /></li>)}</ul></CardContent></Card>
        <Card><CardHeader><CardTitle>Alertes et drapeaux</CardTitle><CardDescription>Les décisions nécessitant une intervention humaine restent visibles.</CardDescription></CardHeader><CardContent className="px-0"><ul className="divide-y">{openEscalations.length === 0 && flags.length === 0 && <li className="px-6 py-5 text-sm text-muted-foreground">Aucune alerte ni configuration locale.</li>}{openEscalations.map((row) => <li key={`escalation-${row.id}`} className="px-6 py-3 text-sm"><span className="font-medium">{row.reasonCode}</span><span className="block text-xs text-muted-foreground">Priorité {row.priority} - {dateFormat.format(row.createdAt)}</span></li>)}{flags.map((row) => <li key={`flag-${row.id}`} className="flex items-center justify-between gap-3 px-6 py-3 text-sm"><span>{row.key}</span><span className={row.enabled ? 'font-medium' : 'text-muted-foreground'}>{row.enabled ? 'Activé' : 'Désactivé'}</span></li>)}</ul></CardContent></Card>
      </div>
    </>
  );
}
