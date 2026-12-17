'use client';

import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type Entry = { id: number; title: string; content: string; trust: string; confidence: number; category: string; kind: string; revision: number; sourceId: number | null };

export function MemoryEditor({ initialEntries }: { initialEntries: Entry[] }) {
  const [entries, setEntries] = useState(initialEntries);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const visible = useMemo(() => entries.filter((entry) => `${entry.title} ${entry.content}`.toLowerCase().includes(query.toLowerCase())), [entries, query]);

  async function confirm(entry: Entry) {
    setBusy(entry.id);
    try {
      const response = await fetch('/api/memory', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entryId: entry.id, content: entry.content, reason: 'Confirmé depuis la mémoire métier' }) });
      if (!response.ok) return;
      const data = await response.json() as { entry: Entry };
      setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, ...data.entry } : item));
    } finally { setBusy(null); }
  }

  return (
    <div className="space-y-4">
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une connaissance…" className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm" aria-label="Rechercher dans la mémoire" />
      {visible.length === 0 && <p className="text-muted-foreground py-6 text-sm">Aucune connaissance pour cette recherche.</p>}
      <div className="divide-y rounded-md border">
        {visible.map((entry) => (
          <article key={entry.id} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{entry.title}</h3><Badge variant="outline">{entry.kind}</Badge><Badge variant={entry.trust === 'confirmed' ? 'default' : 'secondary'}>{entry.trust} · {entry.confidence}%</Badge></div>
            <p className="text-sm leading-6">{entry.content}</p>
            <p className="text-muted-foreground text-xs">Version {entry.revision} · catégorie {entry.category} · source {entry.sourceId ?? 'inconnue'}</p>
            {entry.trust !== 'confirmed' && <Button type="button" size="sm" variant="outline" disabled={busy === entry.id} onClick={() => confirm(entry)}>{busy === entry.id ? 'Confirmation…' : 'Confirmer cette connaissance'}</Button>}
          </article>
        ))}
      </div>
    </div>
  );
}
