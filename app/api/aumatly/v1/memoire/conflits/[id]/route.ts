import { z } from 'zod';
import { contexteEquipe, erreur, json, nonConnecte, origineAutorisee, identifiant } from '@/lib/portail/acces';
import { flagEnabled } from '@/lib/flags';
import { resolveMemoryConflict } from '@/lib/memory/service';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!origineAutorisee(request)) return erreur('Origine refusée.', 403);
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!(await flagEnabled('memory.enabled', contexte.team.id))) return erreur('La mémoire est désactivée pour cet espace.', 404);
  const conflictId = identifiant((await params).id);
  if (!conflictId) return erreur('Identifiant de conflit invalide.', 400);
  const body = z.object({ winnerId: z.number().int().positive(), resolution: z.string().trim().min(1).max(2000) }).strict().safeParse(await request.json().catch(() => null));
  if (!body.success) return erreur('Gagnant ou justification de résolution invalide.', 400);
  try {
    const resolved = await resolveMemoryConflict(contexte.team.id, conflictId, body.data.winnerId, contexte.user.id, body.data.resolution);
    return resolved ? json({ ok: true }) : erreur('Conflit introuvable ou déjà résolu dans cet espace.', 404);
  } catch {
    return erreur('Résolution impossible. Vérifie que le gagnant appartient bien au conflit.', 400);
  }
}
