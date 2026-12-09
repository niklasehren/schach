// Ein Rechenprozess der Kalibrierung: lädt core.ts über Vite (dieselben Module wie die App) und arbeitet Aufträge ab.
// Aufruf durch run.mjs: node worker.mjs <auftraege.json> <ergebnis.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const ROOT = join(import.meta.dirname, '../..');
const [jobsFile, outFile] = process.argv.slice(2);
const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'));

const server = await createServer({
  configFile: false,
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  resolve: { alias: { '@': join(ROOT, 'src') } },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const core = await server.ssrLoadModule('/scripts/calibrate/core.ts');
const bot = await server.ssrLoadModule('/src/engine/bot.ts');
/** { elo } → Einstellung laut aktueller calibration.json */
const resolve = (s) => ('elo' in s ? bot.botSetting(s.elo) : s);

const out = [];
for (const job of jobs) {
  if (job.kind === 'human') {
    const stats = await core.measure(core.fensFromSan(job.moves));
    out.push({ ...job, moves: undefined, stats });
  } else if (job.kind === 'play') {
    const game = await core.play(resolve(job.white), resolve(job.black), job.seed);
    const stats = job.measure ? await core.measure(game.fens) : null;
    out.push({ ...job, result: game.result, reason: game.reason, plies: game.fens.length - 1, stats });
  }
  process.send?.({ done: 1 });
}
writeFileSync(outFile, JSON.stringify(out));
await server.close();
process.exit(0);
