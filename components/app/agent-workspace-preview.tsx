import type { AgentName } from '@/lib/control/runner';

type PreviewProps = { name: AgentName };

const bars = [38, 64, 52, 78, 58, 86, 70];

function GraphIllustration({ memory = false }: { memory?: boolean }) {
  return (
    <svg viewBox="0 0 320 112" role="img" aria-label={memory ? 'Graphe de mémoire métier' : 'Tendance d’activité'} className="h-full w-full">
      <defs>
        <linearGradient id={memory ? 'memory-fill' : 'trend-fill'} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".28" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {memory ? (
        <>
          <path d="M38 55 104 25 173 70 238 37 286 77" fill="none" stroke="currentColor" strokeOpacity=".38" strokeWidth="1.5" />
          <path d="M104 25 132 88M173 70 238 37M173 70 286 77" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="1" />
          {[['38', '55'], ['104', '25'], ['132', '88'], ['173', '70'], ['238', '37'], ['286', '77']].map(([cx, cy], index) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={index % 2 ? 7 : 5} fill="currentColor" fillOpacity={index % 2 ? '.72' : '.42'} />
          ))}
        </>
      ) : (
        <>
          <path d="M20 91 C55 78, 65 82, 92 63 S132 74, 157 53 S203 48, 224 31 S270 42, 302 16 V105 H20Z" fill="url(#trend-fill)" />
          <path d="M20 91 C55 78, 65 82, 92 63 S132 74, 157 53 S203 48, 224 31 S270 42, 302 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          {[20, 92, 157, 224, 302].map((x, index) => <circle key={x} cx={x} cy={[91, 63, 53, 31, 16][index]} r="3.5" fill="currentColor" />)}
        </>
      )}
      <path d="M18 103H304" stroke="currentColor" strokeOpacity=".16" />
    </svg>
  );
}

function BarIllustration() {
  return (
    <div className="flex h-full items-end gap-2 px-3 pb-3 pt-5" role="img" aria-label="Répartition des étapes">
      {bars.map((height, index) => <span key={index} className="min-w-0 flex-1 rounded-t-sm bg-current opacity-30 transition-[height,opacity] duration-500 group-hover:opacity-60" style={{ height: `${height}%` }} />)}
    </div>
  );
}

function MailIllustration() {
  return (
    <div className="space-y-2 px-3 py-3" role="img" aria-label="Flux de messages triés">
      {['Demande · à traiter', 'Administratif · classé', 'Publicité · archivée'].map((label, index) => <div key={label} className="flex items-center gap-2 rounded-md border border-current/10 bg-current/[.04] px-2 py-1.5 text-[10px] text-muted-foreground"><span className={`size-1.5 rounded-full ${index === 0 ? 'bg-primary' : 'bg-muted-foreground/40'}`} /><span className="truncate">{label}</span><span className="ml-auto opacity-50">{index === 0 ? 'IA' : 'règle'}</span></div>)}
    </div>
  );
}

function FolderIllustration() {
  return (
    <div className="flex h-full items-center justify-center px-4" role="img" aria-label="Dossiers Drive proposés">
      <div className="relative h-16 w-28 rounded-lg border border-current/20 bg-current/[.08] shadow-[0_12px_25px_rgba(0,0,0,.2)] transition-transform duration-300 group-hover:-translate-y-1 group-hover:rotate-[-2deg] before:absolute before:-top-3 before:left-2 before:h-4 before:w-12 before:rounded-t-md before:border before:border-current/20 before:bg-current/[.12]">
        <div className="absolute inset-x-3 top-5 space-y-1.5"><span className="block h-1 rounded bg-current/30" /><span className="block h-1 w-3/4 rounded bg-current/20" /><span className="block h-1 w-1/2 rounded bg-current/20" /></div>
      </div>
    </div>
  );
}

function DocumentIllustration() {
  return (
    <div className="flex h-full items-center justify-center gap-2 px-3" role="img" aria-label="Document métier en préparation">
      {[0, 1, 2].map((index) => <div key={index} className={`h-16 w-12 rounded border border-current/15 bg-current/[.06] p-2 shadow-sm transition-transform duration-300 group-hover:-translate-y-1 ${index === 1 ? 'translate-y-1 rotate-2' : index === 2 ? 'translate-y-2 rotate-[-3deg]' : ''}`}><span className="mb-2 block h-1 w-4 rounded bg-current/30" /><span className="mb-1 block h-1 rounded bg-current/15" /><span className="mb-1 block h-1 rounded bg-current/15" /><span className="block h-1 w-2/3 rounded bg-current/15" /></div>)}
    </div>
  );
}

function ProfileIllustration() {
  return (
    <div className="flex h-full items-center justify-center" role="img" aria-label="Profil métier à vérifier">
      <div className="relative flex size-16 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-xl font-semibold text-primary transition-transform duration-300 group-hover:scale-110">A<span className="absolute -right-2 -top-1 size-4 rounded-full border-2 border-card bg-emerald-400" /></div>
    </div>
  );
}

function TimelineIllustration() {
  return (
    <div className="space-y-2 px-3 py-3" role="img" aria-label="Planning de production">
      {[['Préparer', '09:00', 'w-3/4'], ['Valider', '11:30', 'w-1/2'], ['Livrer', '15:00', 'w-2/3']].map(([label, time, width]) => <div key={label} className="flex items-center gap-2 text-[10px]"><span className="w-12 text-muted-foreground">{time}</span><span className={`h-2 rounded-full bg-current/35 ${width}`} /><span className="text-muted-foreground">{label}</span></div>)}
    </div>
  );
}

function HelpIllustration() {
  return (
    <div className="space-y-2 px-3 py-3" role="img" aria-label="Réponse sourcée du centre d’aide">
      <div className="ml-6 rounded-lg rounded-br-sm bg-primary/15 px-2 py-1.5 text-[10px] text-foreground/75">Comment préparer un devis ?</div>
      <div className="mr-6 rounded-lg rounded-bl-sm border border-current/10 bg-current/[.05] px-2 py-1.5 text-[10px] text-muted-foreground">Depuis les prestations, puis vérifiez les lignes proposées.</div>
    </div>
  );
}

export function AgentWorkspacePreview({ name }: PreviewProps) {
  const config: Record<AgentName, { eyebrow: string; title: string; preview: React.ReactNode; href: string }> = {
    redaction: { eyebrow: 'Demandes · brouillons', title: 'Activité de réponse', preview: <GraphIllustration />, href: '/dashboard/analyse' },
    tri: { eyebrow: 'Boîte · classification', title: 'Flux de tri', preview: <MailIllustration />, href: '/dashboard/emails' },
    'tri-drive': { eyebrow: 'Drive · propositions', title: 'Dossiers suggérés', preview: <FolderIllustration />, href: '/dashboard/fichiers' },
    compte_rendu: { eyebrow: 'Documents · versions', title: 'Documents en préparation', preview: <DocumentIllustration />, href: '/dashboard/documents' },
    mise_en_place: { eyebrow: 'Profil · sources', title: 'Profil à confirmer', preview: <ProfileIllustration />, href: '/dashboard/profil' },
    production: { eyebrow: 'Production · échéances', title: 'Planning de préparation', preview: <TimelineIllustration />, href: '/dashboard/taches' },
    assistance: { eyebrow: 'Aide · conversations', title: 'Questions récentes', preview: <HelpIllustration />, href: '/dashboard/aide' },
    assistant: { eyebrow: 'Mémoire · relations', title: 'Connaissances reliées', preview: <GraphIllustration memory />, href: '/dashboard/graphe' },
  };
  const item = config[name];
  return (
    <a href={item.href} className="group block overflow-hidden rounded-xl border border-border/70 bg-gradient-to-br from-muted/50 to-background transition-[border-color,box-shadow] duration-300 hover:border-primary/30 hover:shadow-[0_12px_30px_rgba(0,0,0,.16)]" aria-label={`Ouvrir ${item.title}`}>
      <div className="flex items-center justify-between px-3 pt-3 text-[10px] uppercase tracking-[.12em] text-muted-foreground"><span>{item.eyebrow}</span><span className="text-primary/70">Voir l’espace</span></div>
      <div className="h-24 px-2 pt-1 text-primary/80">{item.preview}</div>
      <div className="border-t border-border/50 px-3 py-2 text-xs font-medium text-foreground/80">{item.title}</div>
    </a>
  );
}
