import type { Metadata } from 'next';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { Brain, CircleAlert, Clock3, ShieldCheck } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/app/page-header';
import { db } from '@/lib/db/drizzle';
import { memoryConflicts, memoryConsolidationRuns, memoryEntries } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';
import { flagEnabled } from '@/lib/flags';
import { decideMemory, resolveMemory, startMemoryConsolidation } from './actions';

export const metadata: Metadata = { title: 'Mémoire' };
export const dynamic = 'force-dynamic';

const statusLabel: Record<string, string> = {
  proposed: 'À vérifier', confirmed: 'Confirmée', conflicted: 'En conflit', deprecated: 'Remplacée', rejected: 'Refusée', expired: 'Expirée',
};
const kindLabel: Record<string, string> = { episodic: 'Épisodique', semantic: 'Sémantique', procedural: 'Procédurale', analytic: 'Analytique' };

export default async function MemoryPage() {
  const { team } = await requireTeam();
  const enabled = await flagEnabled('memory.enabled', team.id);
  if (!enabled) return <><PageHeader title="Mémoire" description="Connaissances vérifiées de votre espace." /><Card><CardContent className="py-8 text-sm text-muted-foreground">La mémoire est désactivée pour cet espace.</CardContent></Card></>;
  const consolidationEnabled = await flagEnabled('memory.consolidation', team.id);

  const [entries, conflicts, runs] = await Promise.all([
    db.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, team.id), isNull(memoryEntries.deletedAt)))
      .orderBy(desc(memoryEntries.updatedAt)).limit(100),
    db.select().from(memoryConflicts).where(and(eq(memoryConflicts.teamId, team.id), eq(memoryConflicts.status, 'open')))
      .orderBy(desc(memoryConflicts.createdAt)).limit(50),
    db.select().from(memoryConsolidationRuns).where(eq(memoryConsolidationRuns.teamId, team.id))
      .orderBy(desc(memoryConsolidationRuns.startedAt)).limit(5),
  ]);
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const conflictIds = [...new Set(conflicts.flatMap((conflict) => [conflict.entryAId, conflict.entryBId]))];
  const missingIds = conflictIds.filter((id) => !entryById.has(id));
  if (missingIds.length) {
    const otherEntries = await db.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, team.id), inArray(memoryEntries.id, missingIds)));
    for (const entry of otherEntries) entryById.set(entry.id, entry);
  }
  const proposed = entries.filter((entry) => entry.status === 'proposed');
  const confirmed = entries.filter((entry) => entry.status === 'confirmed');

  return <>
    <PageHeader title="Mémoire" description="Connaissances vérifiées pour mieux répondre. Vous gardez la décision." />
    <div className="mb-6 grid gap-3 sm:grid-cols-3">
      <Card><CardContent className="flex items-center gap-3 py-4"><ShieldCheck className="size-5 text-primary" /><div><p className="text-2xl font-semibold">{confirmed.length}</p><p className="text-xs text-muted-foreground">connaissances confirmées</p></div></CardContent></Card>
      <Card><CardContent className="flex items-center gap-3 py-4"><Clock3 className="size-5 text-warning" /><div><p className="text-2xl font-semibold">{proposed.length}</p><p className="text-xs text-muted-foreground">propositions à vérifier</p></div></CardContent></Card>
      <Card><CardContent className="flex items-center gap-3 py-4"><CircleAlert className="size-5 text-destructive" /><div><p className="text-2xl font-semibold">{conflicts.length}</p><p className="text-xs text-muted-foreground">conflits ouverts</p></div></CardContent></Card>
    </div>

    {conflicts.length > 0 && <section className="mb-8 space-y-4" aria-labelledby="memory-conflicts">
      <h2 id="memory-conflicts" className="text-lg font-semibold">À arbitrer</h2>
      {conflicts.map((conflict) => {
        const a = entryById.get(conflict.entryAId);
        const b = entryById.get(conflict.entryBId);
        if (!a || !b) return null;
        return <Card key={conflict.id} className="border-warning/50">
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><CircleAlert className="size-4 text-warning" />{conflict.conceptKey ?? 'Informations contradictoires'}</CardTitle><CardDescription>{conflict.description}</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              {[a, b].map((entry) => <div key={entry.id} className="rounded-lg border p-3"><p className="font-medium">{entry.title}</p><p className="mt-1 text-sm text-muted-foreground">{entry.content}</p><p className="mt-2 text-xs text-muted-foreground">{kindLabel[entry.kind] ?? entry.kind} — confiance {entry.confidence}/100</p></div>)}
            </div>
            <form action={resolveMemory} className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
              <input type="hidden" name="conflictId" value={conflict.id} />
              <label className="sr-only" htmlFor={`winner-${conflict.id}`}>Information retenue</label>
              <select id={`winner-${conflict.id}`} name="winnerId" required defaultValue="" className="h-10 rounded-md border bg-background px-3 text-sm">
                <option value="" disabled>Choisir l’information retenue</option>
                <option value={a.id}>{a.title}</option><option value={b.id}>{b.title}</option>
              </select>
              <label className="sr-only" htmlFor={`reason-${conflict.id}`}>Justification de l’arbitrage</label>
              <input id={`reason-${conflict.id}`} name="resolution" required minLength={3} maxLength={2000} placeholder="Pourquoi cette information est-elle correcte ?" className="h-10 rounded-md border bg-background px-3 text-sm" />
              <Button type="submit" size="sm">Confirmer le choix</Button>
            </form>
          </CardContent>
        </Card>;
      })}
    </section>}

    <section className="mb-8 space-y-4" aria-labelledby="memory-consolidation">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="memory-consolidation" className="text-lg font-semibold">Consolidation</h2><p className="text-sm text-muted-foreground">Détecte les doublons exacts; aucune connaissance ne sera fusionnée ou supprimée.</p></div>
        <form action={startMemoryConsolidation}><Button type="submit" size="sm" disabled={!consolidationEnabled}>Analyser les doublons</Button></form>
      </div>
      {!consolidationEnabled && <p className="text-sm text-muted-foreground">La consolidation est désactivée pour cet espace.</p>}
      {runs.map((run) => {
        const report = run.report as { examinedCount?: number; proposals?: Array<{ conceptKey: string | null; title: string; entryIds: number[]; preferredEntryId: number; requiresHumanReview: boolean }> };
        return <Card key={run.id}><CardHeader className="pb-2"><CardTitle className="text-sm">{run.status === 'completed' ? `${run.proposed} groupe(s) à examiner` : run.status === 'running' ? 'Analyse en cours' : 'Analyse échouée'}</CardTitle><CardDescription>{run.startedAt.toLocaleString('fr-FR')} — {report.examinedCount ?? 0} entrées examinées; aucune fusion automatique.</CardDescription></CardHeader>
          {report.proposals?.length ? <CardContent className="space-y-2">{report.proposals.map((proposal, index) => <div key={`${run.id}-${index}`} className="rounded-md border p-3 text-sm"><p className="font-medium">{proposal.title}</p><p className="text-xs text-muted-foreground">{proposal.conceptKey ?? 'Sans concept'} — entrées {proposal.entryIds.join(', ')} — priorité de revue #{proposal.preferredEntryId}</p><p className="mt-1 text-xs">À vérifier par un membre de l’équipe; les entrées restent inchangées.</p></div>)}</CardContent> : null}
        </Card>;
      })}
    </section>

    {proposed.length > 0 && <section className="mb-8 space-y-4" aria-labelledby="memory-proposals">
      <h2 id="memory-proposals" className="text-lg font-semibold">Propositions à vérifier</h2>
      {proposed.map((entry) => <Card key={entry.id}>
        <CardHeader className="pb-2"><CardTitle className="text-base">{entry.title}</CardTitle><CardDescription>{kindLabel[entry.kind] ?? entry.kind} — {entry.category} — confiance {entry.confidence}/100</CardDescription></CardHeader>
        <CardContent><p className="whitespace-pre-wrap text-sm">{entry.content}</p>
          {entry.sourceExcerpt && <p className="mt-3 border-l-2 pl-3 text-xs text-muted-foreground">Extrait : {entry.sourceExcerpt}</p>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">Provenance : {entry.sourceId ? `source ${entry.sourceId}` : 'non renseignée'} — {statusLabel[entry.status]}</p>
            <div className="flex gap-2"><form action={decideMemory}><input type="hidden" name="id" value={entry.id} /><input type="hidden" name="action" value="rejeter" /><Button type="submit" size="sm" variant="outline">Rejeter</Button></form>
              <form action={decideMemory}><input type="hidden" name="id" value={entry.id} /><input type="hidden" name="action" value="confirmer" /><Button type="submit" size="sm">Confirmer</Button></form></div>
          </div>
        </CardContent>
      </Card>)}
    </section>}

    <section className="space-y-4" aria-labelledby="memory-confirmed">
      <h2 id="memory-confirmed" className="text-lg font-semibold">Connaissances confirmées</h2>
      {confirmed.length === 0 ? <Card><CardContent className="py-8 text-center text-sm text-muted-foreground"><Brain className="mx-auto mb-2 size-5" />Aucune connaissance confirmée pour l’instant. Validez une proposition pour commencer.</CardContent></Card> : confirmed.map((entry) => <Card key={entry.id}>
        <CardHeader className="pb-2"><CardTitle className="text-base">{entry.title}</CardTitle><CardDescription>{kindLabel[entry.kind] ?? entry.kind} — {entry.category} — confiance {entry.confidence}/100</CardDescription></CardHeader>
        <CardContent><p className="whitespace-pre-wrap text-sm">{entry.content}</p><p className="mt-3 text-xs text-muted-foreground">{statusLabel[entry.status]} — source {entry.sourceId ?? 'non renseignée'} — révision {entry.revision}</p></CardContent>
      </Card>)}
    </section>
  </>;
}
