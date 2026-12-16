import { NextRequest, NextResponse } from 'next/server';
import { runDailyMaintenance } from '@/lib/leads/maintenance';
import { dispatchOutbox } from '@/lib/outbox/dispatcher';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Appelée chaque jour par le planificateur (vercel.json) avec « Authorization: Bearer CRON_SECRET ».
// Même entretien que le planificateur Temporal (emetteur unique : le cron ne double jamais une relance Temporal).
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const maintenance = await runDailyMaintenance();
  // Traite aussi l'outbox (Temporal joignable, aucun worker dispatcher) : l'événement attend si Temporal est muet.
  const outbox = await dispatchOutbox({ limit: 50, workerId: 'cron-relances' }).catch(() => null);
  return NextResponse.json({ ...maintenance, outbox });
}
