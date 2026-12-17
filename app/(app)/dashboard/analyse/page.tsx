import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/app/page-header';
import { db } from '@/lib/db/drizzle';
import { leads } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';

export const metadata: Metadata = { title: 'Analyse' };
export const dynamic = 'force-dynamic';

const stages = ['nouveau', 'repondu', 'rdv', 'devis', 'gagne', 'perdu'] as const;
const stageLabels: Record<string, string> = { nouveau: 'Nouvelles', repondu: 'Répondues', rdv: 'Rendez-vous', devis: 'Devis', gagne: 'Gagnées', perdu: 'Perdues' };
const formatNumber = new Intl.NumberFormat('fr-FR');
const formatCurrency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

function median(values: number[]) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle]! : Math.round((ordered[middle - 1]! + ordered[middle]!) / 2);
}

export default async function AnalysePage() {
  const { team } = await requireTeam();
  const rows = await db.select().from(leads).where(eq(leads.teamId, team.id));
  const counts = Object.fromEntries(stages.map((stage) => [stage, rows.filter((row) => row.status === stage).length]));
  const delays = rows.flatMap((row) => row.firstResponseAt ? [Math.max(0, row.firstResponseAt.getTime() - row.createdAt.getTime())] : []);
  const medianHours = median(delays) === null ? null : Math.round(median(delays)! / 3_600_000 * 10) / 10;
  const signed = rows.filter((row) => row.status === 'gagne');
  const averageSigned = signed.length ? Math.round(signed.reduce((sum, row) => sum + (row.signedAmount ?? 0), 0) / signed.length) : null;
  const reasons = [...new Set(rows.filter((row) => row.status === 'perdu' && row.lossReason).map((row) => row.lossReason!))].map((reason) => ({ reason, count: rows.filter((row) => row.lossReason === reason).length })).sort((a, b) => b.count - a.count);
  const assumptions = [
    'Les étapes reprennent le statut enregistré de chaque demande.',
    'Le délai médian utilise la création et la première réponse connues.',
    'Les montants moyens ignorent les demandes gagnées sans montant renseigné.',
  ];

  return (
    <>
      <PageHeader title="Analyse" description="Des indicateurs calculés sur les demandes de votre espace." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Demandes suivies</CardDescription><CardTitle className="text-2xl">{formatNumber.format(rows.length)}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">Toutes les demandes de cet espace</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Délai médian de réponse</CardDescription><CardTitle className="text-2xl">{medianHours === null ? 'Non calculé' : `${medianHours} h`}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">Sur les demandes avec réponse horodatée</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Montant moyen signé</CardDescription><CardTitle className="text-2xl">{averageSigned === null ? 'Non calculé' : formatCurrency.format(averageSigned / 100)}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">Demandes gagnées avec montant connu</CardContent></Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Funnel des demandes</CardTitle><CardDescription>Répartition par étape actuelle, sans extrapolation.</CardDescription></CardHeader><CardContent className="space-y-3">{stages.map((stage) => <div key={stage} className="flex items-center justify-between gap-3 text-sm"><span>{stageLabels[stage]}</span><span className="font-medium">{formatNumber.format(counts[stage] ?? 0)}</span></div>)}</CardContent></Card>
        <Card><CardHeader><CardTitle>Motifs de perte</CardTitle><CardDescription>Renseignés par l’équipe lors de la clôture.</CardDescription></CardHeader><CardContent className="space-y-3">{reasons.length === 0 && <p className="text-sm text-muted-foreground">Aucun motif renseigné.</p>}{reasons.map((item) => <div key={item.reason} className="flex items-center justify-between gap-3 text-sm"><span>{item.reason}</span><span className="font-medium">{formatNumber.format(item.count)}</span></div>)}</CardContent></Card>
        <Card className="lg:col-span-2"><CardHeader><CardTitle>Hypothèses et limites</CardTitle><CardDescription>Les indicateurs restent vérifiables depuis les fiches de demandes.</CardDescription></CardHeader><CardContent><ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">{assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul></CardContent></Card>
      </div>
    </>
  );
}
