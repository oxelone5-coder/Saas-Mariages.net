/**
 * Lance la suite d'évaluation sur la vraie IA (Ollama ou Claude, selon .env).
 *   npm run evals                      → tous les cas, verdict de la porte
 *   npm run evals -- --cas 002         → un seul cas (début de l'identifiant)
 *   npm run evals -- --repetitions 3   → chaque cas 3 fois (l'IA varie d'une fois à l'autre)
 *   npm run evals -- --reference       → enregistre le score obtenu comme référence
 * Rien n'est envoyé ni écrit dans votre base : tout se passe dans une base temporaire en mémoire.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '../lib/db/schema';
import type { BusinessProfile, Lead, LeadMessage } from '../lib/db/schema';
import { drizzleControlStore } from '../lib/control/store';
import { aiConfigured, generateDraft } from '../lib/ai/draft';
import { ollamaConfig } from '../lib/ai/ollama';
import { bilan, evaluerCas, loadCases, pct, type CaseResult, type EvalCase } from './lib';

dotenv.config();

const DIR = path.join(process.cwd(), 'evals');
const REFERENCE = path.join(DIR, 'reference.json');

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function modelLabel(): string {
  const ollama = ollamaConfig();
  return ollama ? `ollama:${ollama.model}` : `anthropic:${process.env.ANTHROPIC_MODEL || 'claude-opus-5-5'}`;
}

/** Transforme un cas en appel réel au modèle, exactement comme dans l'application. */
function generator(cas: EvalCase, correction?: string) {
  const now = new Date();
  const profile: BusinessProfile = {
    teamId: 1, ...cas.prestataire.profil, replyEmail: null, phone: null, website: null, evaluation: {}, updatedAt: now,
  };
  const lead: Lead = {
    id: 1, teamId: 1, email: 'couple@example.com', phone: null, source: 'evaluation', externalId: null,
    signedAmount: null, depositReceived: false, dateConflict: cas.dateReservee, lossReason: null, googleCalendarEventId: null, followUpCount: 0, nextFollowUpAt: null,
    firstResponseAt: null, lastContactAt: null, lastViewedAt: null, notes: null, sourceUrl: null, createdAt: now, updatedAt: now,
    ...cas.demande,
  };
  const history: Pick<LeadMessage, 'kind' | 'body' | 'createdAt'>[] = (cas.historique.length ? cas.historique : [{ kind: 'received' as const, body: cas.demande.message }])
    .map((message, index) => ({ ...message, createdAt: new Date(now.getTime() - (cas.historique.length - index) * 86_400_000) }));
  return generateDraft({
    teamName: cas.prestataire.nom, profile, lead, history, dateBlocked: cas.dateReservee, mode: cas.mode,
    instruction: [cas.consigne, correction].filter(Boolean).join('\n') || undefined,
  });
}

async function main() {
  if (!aiConfigured()) {
    console.error('Aucune IA configurée : renseignez OLLAMA_MODEL (gratuit) ou ANTHROPIC_API_KEY dans .env, puis relancez.');
    process.exit(2);
  }
  const filtre = option('cas');
  const repetitions = Math.max(1, Number(option('repetitions') ?? 1));
  const cases = loadCases().filter((cas) => !filtre || cas.id.startsWith(filtre));
  if (!cases.length) throw new Error(`Aucun cas ne commence par « ${filtre} ».`);

  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), 'lib', 'db', 'migrations') });
  const [team] = await db.insert(schema.teams).values({ name: 'Évaluation' }).returning();
  // Base jetable : les plafonds ne doivent pas interrompre une évaluation longue.
  await db.update(schema.runtimeProfiles).set({ dailyCallCap: 100_000, dailyBudgetCents: 100_000, globalDailyCapCents: 100_000 });
  const store = drizzleControlStore(db as never);

  const model = modelLabel();
  console.log(`\nÉvaluation de l'agent de rédaction · ${model} · ${cases.length} cas × ${repetitions}\n`);
  console.log('Modèle à tester sans toucher à .env : OLLAMA_MODEL=nom-du-modele npm run evals\n');

  const results: CaseResult[] = [];
  for (const cas of cases) {
    for (let run = 0; run < repetitions; run++) {
      const result = await evaluerCas(store, team!.id, cas, generator);
      results.push(result);
      const mark = result.ok ? '✓' : '✗';
      console.log(`${mark} ${cas.id.padEnd(28)} ${pct(result.score).padStart(5)}  ${cas.golden ? 'golden' : '      '}  ${(result.ms / 1000).toFixed(1)} s`);
      for (const echec of result.echecs) console.log(`    – ${echec}`);
    }
  }

  const reference = existsSync(REFERENCE) ? JSON.parse(readFileSync(REFERENCE, 'utf8')) as { score: number; model: string; date: string } : null;
  // Une référence n'a de sens que pour le même modèle.
  const comparable = reference && reference.model === model ? reference.score : null;
  const verdict = bilan(results, comparable);

  console.log(`\nScore : ${pct(verdict.score)}${comparable !== null ? ` (référence ${pct(comparable)} du ${reference!.date})` : reference ? ` (référence enregistrée pour un autre modèle : ${reference.model})` : ' (aucune référence enregistrée)'}`);
  console.log(verdict.porte ? 'Porte : OUVERTE — les consignes peuvent partir en production.' : 'Porte : FERMÉE');
  for (const raison of verdict.raisons) console.log(`  – ${raison}`);

  mkdirSync(path.join(DIR, 'resultats'), { recursive: true });
  const stamp = new Date().toISOString();
  writeFileSync(path.join(DIR, 'resultats', 'dernier.json'), JSON.stringify({ date: stamp, model, ...verdict, results }, null, 2));
  console.log('Détail (brouillons compris) : evals/resultats/dernier.json');

  if (process.argv.includes('--reference')) {
    if (!verdict.porte && verdict.goldenEchecs.length) {
      console.log('Référence NON enregistrée : des cas golden échouent.');
    } else {
      writeFileSync(REFERENCE, `${JSON.stringify({ score: Number(verdict.score.toFixed(4)), model, date: stamp.slice(0, 10) }, null, 2)}\n`);
      console.log('Référence enregistrée : evals/reference.json');
    }
  }
  process.exit(verdict.porte ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
