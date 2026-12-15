import { requireTeam } from '@/lib/team';
import { db } from '@/lib/db/drizzle';
import { memoryConflicts, memoryEntries } from '@/lib/db/schema';
import { and, desc, eq } from 'drizzle-orm';
import { PageHeader } from '@/components/app/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { consolidateMemoryAction, confirmMemoryAction, rejectMemoryAction, resolveConflictAction, addMemoryAction } from './actions';
export const dynamic = 'force-dynamic';
export default async function MemoirePage() {
  const { team } = await requireTeam();
  const entries = await db.select().from(memoryEntries).where(eq(memoryEntries.teamId, team.id)).orderBy(desc(memoryEntries.updatedAt)).limit(120);
  const conflicts = await db.select().from(memoryConflicts).where(and(eq(memoryConflicts.teamId, team.id), eq(memoryConflicts.status, 'open'))).limit(20);
  const kinds = ['semantic','procedural','analytic','episodic'] as const;
  const labels = { semantic: 'Sémantique', procedural: 'Procédurale', analytic: 'Analytique', episodic: 'Épisodique' };
  return (
    <div className="space-y-8">
      <PageHeader title="Mémoire" description="Provenance, versions, conflits." />
      <form action={consolidateMemoryAction}><Button type="submit">Consolider</Button></form>
      {conflicts.length > 0 && <Card className="border-amber-500/40"><CardHeader><CardTitle>Conflits</CardTitle></CardHeader><CardContent className="space-y-3">{conflicts.map(c => (
        <div key={c.id} className="border rounded p-3 text-sm"><p>{c.description}</p>
          <div className="flex gap-2 mt-2">
            <form action={resolveConflictAction}><input type="hidden" name="conflictId" value={c.id}/><input type="hidden" name="winnerId" value={c.entryAId}/><input type="hidden" name="resolution" value="A"/><Button size="sm" type="submit" variant="secondary">A</Button></form>
            <form action={resolveConflictAction}><input type="hidden" name="conflictId" value={c.id}/><input type="hidden" name="winnerId" value={c.entryBId}/><input type="hidden" name="resolution" value="B"/><Button size="sm" type="submit" variant="secondary">B</Button></form>
          </div></div>))}</CardContent></Card>}
      <Card><CardHeader><CardTitle>Ajouter</CardTitle></CardHeader><CardContent>
        <form action={addMemoryAction} className="grid gap-2 max-w-xl">
          <select name="kind" className="border h-10 rounded px-2" defaultValue="semantic"><option value="semantic">Sémantique</option><option value="procedural">Procédurale</option><option value="episodic">Épisodique</option><option value="analytic">Analytique</option></select>
          <input name="conceptKey" placeholder="Clé" className="border h-10 rounded px-2"/><input name="title" required placeholder="Titre" className="border h-10 rounded px-2"/>
          <textarea name="content" required className="border min-h-20 rounded p-2"/><Button type="submit">OK</Button>
        </form>
      </CardContent></Card>
      {kinds.map(kind => { const list = entries.filter(e => e.kind === kind); return (
        <section key={kind}><h2 className="font-semibold mb-2">{labels[kind]} ({list.length})</h2>
          <div className="grid md:grid-cols-2 gap-3">{list.map(e => (
            <Card key={e.id}><CardHeader className="pb-1"><CardTitle className="text-base">{e.title} <span className="text-xs text-muted-foreground">{e.status}</span></CardTitle></CardHeader>
              <CardContent className="text-sm"><p>{e.content.slice(0,300)}</p>
                {(e.status==='proposed'||e.status==='conflicted') && <div className="flex gap-2 mt-2">
                  <form action={confirmMemoryAction}><input type="hidden" name="id" value={e.id}/><Button size="sm" type="submit">Confirmer</Button></form>
                  <form action={rejectMemoryAction}><input type="hidden" name="id" value={e.id}/><Button size="sm" variant="outline" type="submit">Rejeter</Button></form>
                </div>}
              </CardContent></Card>))}</div></section>); })}
    </div>
  );
}
