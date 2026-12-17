import { and, eq, or } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { memoryRelations } from '@/lib/db/schema';
import { contexteEquipe, erreur, json, nonConnecte } from '@/lib/portail/acces';

export async function GET(request: Request) {
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  const url = new URL(request.url);
  const ref = url.searchParams.get('ref')?.trim();
  const where = ref
    ? and(eq(memoryRelations.teamId, contexte.team.id), or(eq(memoryRelations.fromRef, ref), eq(memoryRelations.toRef, ref)))
    : eq(memoryRelations.teamId, contexte.team.id);
  const relations = await db.select().from(memoryRelations).where(where).limit(200);
  return json({ relations });
}
