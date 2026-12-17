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
      <PageHeader title="Mémoire métier" description="Ce qu’Aumatly croit savoir de votre activité, avec sa provenance et son niveau de confiance." />
      <Card>
        <CardHeader>
          <CardTitle>Connaissances enregistrées</CardTitle>
          <CardDescription>Une correction conserve l’historique. Les informations non confirmées restent signalées à l’assistant.</CardDescription>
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
