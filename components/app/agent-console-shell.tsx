import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { ArrowUpRight, Bot, CheckCircle2, CircleDot, Clock3, Command, Layers3, Radio, ShieldCheck, Workflow } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export type ConsoleMetric = { label: string; value: string | number; detail: string; tone?: 'default' | 'success' | 'warning' | 'danger' };
export type ConsoleNavItem = { label: string; href: string; active?: boolean; icon?: LucideIcon };

type Props = {
  eyebrow: string;
  title: string;
  description: string;
  status?: string;
  statusTone?: 'success' | 'warning' | 'muted';
  metrics: ConsoleMetric[];
  navigation: ConsoleNavItem[];
  children: React.ReactNode;
};

const toneClasses = {
  default: 'border-border/70 bg-card',
  success: 'border-emerald-500/20 bg-emerald-500/[.04]',
  warning: 'border-amber-500/25 bg-amber-500/[.05]',
  danger: 'border-destructive/25 bg-destructive/[.04]',
};

export function AgentConsoleShell({ eyebrow, title, description, status = 'Opérationnel', statusTone = 'success', metrics, navigation, children }: Props) {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-border/80 bg-gradient-to-br from-card via-card to-primary/[.06] p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium uppercase tracking-[.14em] text-primary/80"><Bot className="size-4" aria-hidden />{eyebrow}<Badge variant={statusTone === 'success' ? 'success' : statusTone === 'warning' ? 'warning' : 'muted'}>{status}</Badge></div>
            <div><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p></div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:w-[34rem]">{metrics.slice(0, 4).map((metric) => <div key={metric.label} className={`rounded-xl border p-3 ${toneClasses[metric.tone ?? 'default']}`}><div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{metric.label}</div><div className="mt-1 text-xl font-semibold tabular-nums">{metric.value}</div><div className="mt-1 text-[11px] text-muted-foreground">{metric.detail}</div></div>)}</div>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <aside className="h-fit rounded-xl border border-border/70 bg-card p-2 lg:sticky lg:top-20">
          <div className="flex items-center gap-2 px-3 py-3 text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground"><Command className="size-3.5" aria-hidden /> Console</div>
          <nav className="grid gap-1" aria-label={`Navigation ${title}`}>{navigation.map((item) => { const Icon = item.icon ?? CircleDot; return <Link key={item.href} href={item.href} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${item.active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon className="size-4" aria-hidden />{item.label}</Link>; })}</nav>
          <div className="mt-4 border-t px-3 pt-4 text-xs text-muted-foreground"><div className="flex items-center gap-2"><ShieldCheck className="size-3.5 text-emerald-500" aria-hidden />Données isolées par espace</div><div className="mt-2 flex items-center gap-2"><Radio className="size-3.5 text-primary" aria-hidden />Actions contrôlées par Aumatly</div></div>
        </aside>
        <main className="min-w-0 space-y-6">{children}</main>
      </div>
    </div>
  );
}

export function ConsolePanel({ title, description, icon: Icon = Layers3, action, children, className = '' }: { title: string; description?: string; icon?: LucideIcon; action?: { label: string; href: string }; children: React.ReactNode; className?: string }) {
  return <Card className={className}><CardHeader className="flex flex-row items-start justify-between gap-4"><div className="flex min-w-0 gap-3"><div className="mt-0.5 rounded-lg border bg-muted/50 p-2 text-primary"><Icon className="size-4" aria-hidden /></div><div><CardTitle className="text-base">{title}</CardTitle>{description && <CardDescription className="mt-1">{description}</CardDescription>}</div></div>{action && <Link href={action.href} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">{action.label}<ArrowUpRight className="size-3.5" aria-hidden /></Link>}</CardHeader><CardContent>{children}</CardContent></Card>;
}

export function ConsoleLegend({ items }: { items: { label: string; value: string | number; color: string }[] }) { return <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">{items.map((item) => <span key={item.label} className="inline-flex items-center gap-1.5"><span className={`size-2 rounded-full ${item.color}`} />{item.label} <strong className="text-foreground">{item.value}</strong></span>)}</div>; }

export const consoleIcons = { workflow: Workflow, clock: Clock3, check: CheckCircle2 };
