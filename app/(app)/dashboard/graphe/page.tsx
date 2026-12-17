import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/app/page-header';
import { db } from '@/lib/db/drizzle';
import { memoryRelations } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';

export const metadata: Metadata = { title: 'Graphe mémoire' };
export const dynamic = 'force-dynamic';

export default async function MemoryGraphPage() {
  const { team } = await requireTeam();
  const relations = await db.select().from(memoryRelations).where(eq(memoryRelations.teamId, team.id)).orderBy(memoryRelations.createdAt).limit(200);
  return (
    <>
      <PageHeader title="Graphe mémoire" description="Relations enregistrées entre connaissances et objets métier." />
      <Card>
        <CardHeader><CardTitle>Relations de votre espace</CardTitle><CardDescription>Seules les relations réellement enregistrées sont affichées.</CardDescription></CardHeader>
        <CardContent>
          {relations.length === 0 ? <p className="text-muted-foreground py-6 text-sm">Aucune relation enregistrée.</p> : (
            <ul className="divide-y rounded-md border">
              {relations.map((relation) => <li key={relation.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm"><span className="font-medium">{relation.fromKind}:{relation.fromRef}</span><span className="text-muted-foreground">{relation.relationType}</span><span className="font-medium">{relation.toKind}:{relation.toRef}</span>{relation.note && <span className="text-muted-foreground basis-full text-xs">{relation.note}</span>}</li>)}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
