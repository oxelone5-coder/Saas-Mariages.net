import { db } from '@/lib/db/drizzle';
import { consolidateMemory } from '@/lib/memory/service';
import { contexteEquipe, erreur, json, nonConnecte, origineAutorisee } from '@/lib/portail/acces';

export async function POST(request: Request) {
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!origineAutorisee(request)) return erreur('Origine non autorisée.', 403);
  const run = await consolidateMemory(contexte.team.id, db);
  return json({ run });
}
