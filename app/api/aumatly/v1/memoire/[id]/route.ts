import { z } from 'zod';
import { contexteEquipe, erreur, json, nonConnecte, origineAutorisee, identifiant } from '@/lib/portail/acces';
import { flagEnabled } from '@/lib/flags';
import { confirmMemory, rejectMemory } from '@/lib/memory/service';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!origineAutorisee(request)) return erreur('Origine refusée.', 403);
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!(await flagEnabled('memory.enabled', contexte.team.id))) return erreur('La mémoire est désactivée pour cet espace.', 404);
  const id = identifiant((await params).id);
  if (!id) return erreur('Identifiant mémoire invalide.', 400);
  const body = z.object({ action: z.enum(['confirmer', 'rejeter']) }).strict().safeParse(await request.json().catch(() => null));
  if (!body.success) return erreur('Action mémoire invalide.', 400);
  try {
    const entry = body.data.action === 'confirmer'
      ? await confirmMemory(contexte.team.id, id, contexte.user.id)
      : await rejectMemory(contexte.team.id, id, contexte.user.id);
    return entry ? json({ entry }) : erreur('Mémoire introuvable dans cet espace.', 404);
  } catch (error) {
    return erreur(error instanceof Error ? error.message : 'Action mémoire refusée.', 409);
  }
}
