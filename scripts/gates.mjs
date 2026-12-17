import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

mkdirSync('.data', { recursive: true });
const started = new Date().toISOString();
const gates = [
  ['G0', 'npm ci --no-audit --no-fund'],
  ['G1-typecheck', 'npm run typecheck'],
  ['G1-tests', 'npm test'],
  ['G1-build', 'npm run build'],
  ['G2-migrations', 'rm -rf .data/migrations-gate && npm run db:generate -- --schema ./lib/db/schema.ts --dialect postgresql --out .data/migrations-gate'],
  ['G3-memory-isolation', 'tsx --conditions=react-server --test tests/memory.server.ts'],
  ['G5-outbox-reliability', 'tsx --conditions=react-server --test tests/outbox.server.ts'],
  ['G6-email-idempotence', 'tsx --conditions=react-server --test tests/email-send.server.ts'],
  ['G8-feature-flags', 'tsx --conditions=react-server --test tests/outbox.server.ts --test-name-pattern="flags|désactivation|réactivation"'],
  ['G4-workflow-scan', "node -e \"const fs=require('fs'); const p='temporal/'; const bad=[]; for(const f of fs.readdirSync(p).filter(x=>x.includes('workflow')||x==='lead-workflow.ts')){const s=fs.readFileSync(p+f,'utf8'); if(/Date\\.now\\(|Math\\.random\\(|fetch\\(/.test(s)) bad.push(f)} if(bad.length){console.error('Workflow non déterministe:',bad.join(',')); process.exit(1)}\""],
  ['G7-temporal-tests', 'npm run test:temporal'],
];
const results = [];
for (const [name, command] of gates) {
  const result = spawnSync(command, { shell: true, stdio: 'inherit', env: { ...process.env, CI: '1' } });
  const ok = result.status === 0;
  results.push({ name, command, ok, status: result.status });
  if (!ok) {
    const report = { started, finished: new Date().toISOString(), results };
    writeFileSync('.data/gates.json', JSON.stringify(report, null, 2));
    console.error(`Gate ${name} rouge.`);
    process.exit(result.status || 1);
  }
}
const report = { started, finished: new Date().toISOString(), results };
writeFileSync('.data/gates.json', JSON.stringify(report, null, 2));
console.log('Toutes les gates exécutables sont vertes. G3, G5, G6, G7 et G8 ont été exécutées ; la recette manuelle reste séparée.');
