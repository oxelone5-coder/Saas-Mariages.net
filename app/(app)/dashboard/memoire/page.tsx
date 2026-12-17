import type { Metadata } from 'next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/app/page-header';
import { db } from '@/lib/db/drizzle';
import { searchMemory } from '@/lib/memory/service';
import { requireTeam } from '@/lib/team';
import { MemoryEditor } from './memory-editor';

export const metadata: Metadata = { title: 'Mémoire métier' };
export const dynamic = 'force-dynamic';

export default async function MemoryPage() {
  const { team } = await requireTeam();
  const entries = await searchMemory({ teamId: team.id, limit: 50 }, db);
  return (
    <>
      <PageHeader title="Mémoire métier" description="Connaissances de votre activité, avec provenance et confiance." />
      <Card>
        <CardHeader>
          <CardTitle>Connaissances enregistrées</CardTitle>
          <CardDescription>Les corrections gardent l’historique et signalent les informations à vérifier.</CardDescription>
        </CardHeader>
        <CardContent>
          <MemoryEditor initialEntries={entries.map((entry) => ({
            id: entry.id, title: entry.title, content: entry.content, trust: entry.trust, confidence: entry.confidence,
            category: entry.category, kind: entry.kind, revision: entry.revision, sourceId: entry.sourceId,
          }))} />
        </CardContent>
      </Card>
    </>
  );
}
