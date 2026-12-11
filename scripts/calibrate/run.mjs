// Kalibrierung der Bot-Stärke (Block B). Ablauf:
//   node scripts/calibrate/humans.mjs          menschliche Referenzpartien laden (Lichess-Datenbank)
//   node scripts/calibrate/run.mjs humans      Menschen messen
//   node scripts/calibrate/run.mjs own         eigene Abschwächung bei q = 0, 0,1 … 1 gegen sich selbst
//   node scripts/calibrate/run.mjs stockfish   Stockfish mit UCI_Elo 1320 … 2200 gegen sich selbst
//   node scripts/calibrate/fit.mjs             Elo → Einstellung berechnen, src/engine/calibration.json schreiben
//   node scripts/calibrate/run.mjs matches     Gegenprobe: Stufen gegeneinander (nach fit.mjs)
//   node scripts/calibrate/fit.mjs             nochmal: Bericht mit den Match-Ergebnissen
//   CALIB_EVAL_DEPTH=16 CALIB_FULL=1 node scripts/calibrate/run.mjs strength
//                                              Menschen wie die Partie-Analyse der App messen (Spielstärke aus Genauigkeit)
//   node scripts/calibrate/strength-fit.mjs    Kurve Elo → Genauigkeit, src/stats/strengthCurve.json schreiben
//   node scripts/calibrate/run.mjs levels      Bot auf den Stufen 200 … 1400 laut calibration.json (Fehlerarten, Vergleich mit Menschen)
//   CALIB_SHAPE='{"hope":0.3}' node scripts/calibrate/run.mjs tune
//                                              Vorlauf: Form der Bot-Kurven (BOT_SHAPE) bei wenigen q abstimmen
// Ergebnisse liegen in scripts/.cache/calibrate/<phase>.json. Parallel in mehreren Prozessen (CALIB_PROCS, Standard 8).
import { fork } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../..');
const DIR = join(ROOT, 'scripts/.cache/calibrate');
const PROCS = Number(process.env.CALIB_PROCS ?? 8);
const phase = process.argv[2];

/** Grob über den ganzen Bereich, fein (0,025) dort, wo Menschen von Chess.com 150 bis 2000 liegen */
export const OWN_GRID = [0, 0.1, 0.2, ...Array.from({ length: 17 }, (_, i) => Math.round((0.3 + i * 0.025) * 1000) / 1000), 0.8, 0.9, 1];
export const SF_GRID = [1320, 1400, 1500, 1600, 1700, 1800, 2000, 2200];
/** Gegenprobe: jede Stufe gegen die 200 Elo höhere */
/** Stufen für den Vergleich der Fehlerarten mit Menschen */
export const LEVELS = [200, 400, 600, 800, 1000, 1200, 1400];
export const TUNE_GRID = [0, 0.2, 0.4, 0.6, 0.8];
export const MATCH_PAIRS = [200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000].map((e) => [e, e + 200]);

function jobsFor(p) {
  if (p === 'humans' || p === 'strength') {
    const { brackets } = JSON.parse(readFileSync(join(DIR, 'humans-games.json'), 'utf8'));
    return Object.entries(brackets).flatMap(([bracket, games]) => games.map((g) => ({ kind: 'human', bracket: Number(bracket), white: g.white, black: g.black, moves: g.moves })));
  }
  let seed = 1;
  if (p === 'own')
    // 80 Partien je q (Block F: mit 40 rauschte die Genauigkeit je q um ±1,5 Punkte ≈ ±170 Elo)
    return OWN_GRID.flatMap((q) => Array.from({ length: 80 }, () => ({ kind: 'play', q, white: { kind: 'own', q }, black: { kind: 'own', q }, seed: seed++, measure: true })));
  if (p === 'stockfish')
    return SF_GRID.flatMap((uciElo) =>
      Array.from({ length: 24 }, () => ({ kind: 'play', uciElo, white: { kind: 'stockfish', uciElo }, black: { kind: 'stockfish', uciElo }, seed: seed++, measure: true })),
    );
  if (p === 'levels')
    return LEVELS.flatMap((elo) => Array.from({ length: 24 }, () => ({ kind: 'play', elo, white: { elo }, black: { elo }, seed: seed++, measure: true })));
  if (p === 'tune') {
    const shape = JSON.parse(process.env.CALIB_SHAPE ?? '{}');
    return TUNE_GRID.flatMap((q) => Array.from({ length: 16 }, () => ({ kind: 'play', q, white: { kind: 'own', q, shape }, black: { kind: 'own', q, shape }, seed: seed++, measure: true })));
  }
  if (p === 'matches')
    // Farben wechseln; Einstellungen aus der aktuellen calibration.json (der Rechenprozess löst { elo } auf)
    return MATCH_PAIRS.flatMap(([lo, hi]) =>
      Array.from({ length: 80 }, (_, i) => {
        const loWhite = i % 2 === 0;
        return { kind: 'play', pair: [lo, hi], loWhite, white: { elo: loWhite ? lo : hi }, black: { elo: loWhite ? hi : lo }, seed: seed++, measure: false };
      }),
    );
  throw new Error(`Unbekannte Phase: ${p}`);
}

async function runPhase(p) {
  mkdirSync(join(DIR, 'tmp'), { recursive: true });
  const jobs = jobsFor(p);
  // Gemischt verteilen, damit alle Prozesse ähnlich lange rechnen
  const parts = Array.from({ length: PROCS }, () => []);
  jobs.forEach((j, i) => parts[i % PROCS].push(j));
  let done = 0;
  const started = Date.now();
  const results = await Promise.all(
    parts.map(
      (part, i) =>
        new Promise((resolve, reject) => {
          const jobsFile = join(DIR, 'tmp', `${p}-${i}-jobs.json`);
          const outFile = join(DIR, 'tmp', `${p}-${i}-out.json`);
          writeFileSync(jobsFile, JSON.stringify(part));
          const child = fork(join(import.meta.dirname, 'worker.mjs'), [jobsFile, outFile], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
          child.on('message', () => {
            done++;
            if (done % 20 === 0 || done === jobs.length) {
              const s = (Date.now() - started) / 1000;
              console.log(`${p}: ${done}/${jobs.length} (${Math.round(s)} s, noch ca. ${Math.round((s / done) * (jobs.length - done))} s)`);
            }
          });
          child.on('exit', (code) => (code === 0 ? resolve(JSON.parse(readFileSync(outFile, 'utf8'))) : reject(new Error(`Prozess ${i}: ${code}`))));
        }),
    ),
  );
  writeFileSync(join(DIR, `${p}.json`), JSON.stringify(results.flat()));
  console.log(`${p}: fertig, ${jobs.length} Aufträge in ${Math.round((Date.now() - started) / 1000)} s`);
}

if (phase) await runPhase(phase);
