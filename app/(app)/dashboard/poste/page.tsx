import type { Metadata } from 'next';
import { desc, eq } from 'drizzle-orm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/app/page-header';
import { db } from '@/lib/db/drizzle';
import { leadMessages, leads } from '@/lib/db/schema';
import { searchMemory } from '@/lib/memory/service';
import { requireTeam } from '@/lib/team';

export const metadata: Metadata = { title: 'Poste CRM' };
export const dynamic = 'force-dynamic';

export default async function WorkstationPage() {
  const { team } = await requireTeam();
  const recentLeads = await db.select().from(leads).where(eq(leads.teamId, team.id)).orderBy(desc(leads.updatedAt), desc(leads.id)).limit(25);
  const selected = recentLeads[0] ?? null;
  const [messages, memories] = selected ? await Promise.all([
    db.select().from(leadMessages).where(eq(leadMessages.leadId, selected.id)).orderBy(desc(leadMessages.createdAt)).limit(20),
    searchMemory({ teamId: team.id, leadId: selected.id, limit: 12 }, db),
  ]) : [[], []];
  return (
    <>
      <PageHeader title="Poste CRM" description="Demandes, conversation et connaissances de votre équipe au même endroit." />
      <div className="grid gap-4 xl:grid-cols-[minmax(16rem,0.8fr)_minmax(22rem,1.4fr)_minmax(18rem,1fr)]">
        <Card className="min-w-0"><CardHeader><CardTitle>Demandes</CardTitle><CardDescription>{recentLeads.length} dossiers récents</CardDescription></CardHeader><CardContent className="px-0"><ul className="divide-y">{recentLeads.length === 0 && <li className="text-muted-foreground px-6 py-6 text-sm">Aucune demande.</li>}{recentLeads.map((lead) => <li key={lead.id} className={`px-6 py-3 text-sm ${lead.id === selected?.id ? 'bg-muted/50' : ''}`}><a href={`/dashboard/demandes/${lead.id}`} className="font-medium hover:underline">{lead.coupleName}</a><span className="text-muted-foreground block text-xs">{lead.status} - {lead.email ?? 'sans e-mail'}</span></li>)}</ul></CardContent></Card>
        <Card className="min-w-0"><CardHeader><CardTitle>{selected ? `Conversation avec ${selected.coupleName}` : 'Conversation'}</CardTitle><CardDescription>Les derniers échanges du dossier sélectionné</CardDescription></CardHeader><CardContent>{!selected && <p className="text-muted-foreground text-sm">Sélectionnez une demande pour afficher la conversation.</p>}{selected && messages.length === 0 && <p className="text-muted-foreground text-sm">Aucun échange enregistré.</p>}{selected && messages.map((message) => <div key={message.id} className="border-b py-3 text-sm last:border-0"><div className="text-muted-foreground mb-1 text-xs">{message.kind === 'received' ? 'Couple' : message.kind === 'sent' ? 'Prestataire' : 'Brouillon'}</div><p className="whitespace-pre-wrap">{message.body}</p></div>)}</CardContent></Card>
        <Card className="min-w-0"><CardHeader><CardTitle>Mémoire liée</CardTitle><CardDescription>Connaissances récupérées pour ce dossier</CardDescription></CardHeader><CardContent>{memories.length === 0 && <p className="text-muted-foreground text-sm">Aucune connaissance liée.</p>}{memories.map((entry) => <div key={entry.id} className="border-b py-3 text-sm last:border-0"><div className="font-medium">{entry.title}</div><p className="text-muted-foreground line-clamp-3">{entry.content}</p><span className="text-muted-foreground text-xs">{entry.trust} - {entry.confidence}%</span></div>)}</CardContent></Card>
      </div>
    </>
  );
}
