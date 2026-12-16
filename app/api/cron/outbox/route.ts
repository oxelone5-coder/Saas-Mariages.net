import { NextRequest, NextResponse } from 'next/server';
import { dispatchOutbox } from '@/lib/outbox/dispatcher';
import { outboxStats } from '@/lib/outbox/service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Réveil de l'outbox (planificateur externe, ex. toutes les minutes) : transmet à Temporal les événements en attente.
 * Sans appel, le worker (`npm run worker`) dispatche toutes les 2 secondes. Temporal muet : les événements attendent,
 * avec recul exponentiel ; rien n'est perdu. Réponse : compteurs seulement (aucune donnée personnelle).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const report = await dispatchOutbox({ limit: 100, workerId: 'cron-outbox' });
  return NextResponse.json({ report, stats: await outboxStats() });
}
