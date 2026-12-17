'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { reconcileEmailAction, retryOutboxAction } from './actions';

export function ReconcileControls({ id }: { id: number }) {
  const [busy, setBusy] = useState(false);
  return <form action={async (data) => { setBusy(true); await reconcileEmailAction(data); setBusy(false); }} className="flex flex-wrap gap-2" onSubmit={(event) => { if (!window.confirm('Avez-vous vérifié la boîte du couple ?')) event.preventDefault(); }}>
    <input type="hidden" name="id" value={id} />
    <Button type="submit" name="outcome" value="sent" size="sm" variant="outline" disabled={busy}>Marqué envoyé</Button>
    <Button type="submit" name="outcome" value="failed" size="sm" variant="ghost" disabled={busy}>Marqué non envoyé</Button>
  </form>;
}

export function RetryControls({ id }: { id: number }) {
  const [busy, setBusy] = useState(false);
  return <form action={async (data) => { setBusy(true); await retryOutboxAction(data); setBusy(false); }} className="mt-2" onSubmit={(event) => { if (!window.confirm('Rejouer cet événement depuis le début ?')) event.preventDefault(); }}>
    <input type="hidden" name="id" value={id} />
    <Button type="submit" size="sm" variant="outline" disabled={busy}>Rejouer</Button>
  </form>;
}
