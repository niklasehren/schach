// Fehlerarten von Menschen und Bot im Vergleich (Block F): Patzer und Fehler pro 100 Züge und Anteile der Fehlerarten
// (wie die Statistik der App, errorTypeOf aus explain). Aufruf: node scripts/calibrate/errors.mjs [tune|levels] …
// Liest scripts/.cache/calibrate/<phase>.json; „levels-old“ = dieselbe Messung mit dem Bot vor Block F.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '../../scripts/.cache/calibrate');
const read = (p) => (existsSync(join(DIR, `${p}.json`)) ? JSON.parse(readFileSync(join(DIR, `${p}.json`), 'utf8')) : null);

export const TYPES = ['threatMissed', 'undefended', 'pieceTaken', 'fork', 'mateAllowed', 'mateMissed', 'forcingUseless', 'other'];
const SHORT = { threatMissed: 'Drohung', undefended: 'ungedeckt', pieceTaken: 'Material', fork: 'Gabel', mateAllowed: 'Matt zugel.', mateMissed: 'Matt übers.', forcingUseless: 'Schach/Schlag', other: 'sonstige' };

/** Kennzahlen einer Gruppe (beide Seiten): Genauigkeit, Patzer/Fehler pro 100 Züge, Anteile der Fehlerarten in % */
export function errorSummary(results) {
  const sides = results.flatMap((r) => (r.stats ? [r.stats.white, r.stats.black] : [])).filter((s) => s.moves > 0);
  const moves = sides.reduce((t, s) => t + s.moves, 0);
  const acc = sides.filter((s) => s.accuracy !== null).map((s) => s.accuracy);
  const types = {};
  for (const s of sides) for (const [k, v] of Object.entries(s.types ?? {})) types[k] = (types[k] ?? 0) + v;
  const errors = Object.values(types).reduce((t, x) => t + x, 0);
  return {
    n: results.length,
    accuracy: acc.reduce((t, x) => t + x, 0) / acc.length,
    blunders: (100 * sides.reduce((t, s) => t + s.blunders, 0)) / moves,
    mistakes: (100 * sides.reduce((t, s) => t + s.mistakes, 0)) / moves,
    errors,
    share: Object.fromEntries(TYPES.map((t) => [t, errors ? (100 * (types[t] ?? 0)) / errors : 0])),
  };
}

const f1 = (x) => x.toFixed(1);
const head = (first) => [`| ${first} | Partien | Genauigkeit | Patzer/100 | Fehler/100 | ${TYPES.map((t) => SHORT[t]).join(' | ')} |`, `|${'---|'.repeat(5 + TYPES.length)}`];
const row = (label, s) => `| ${label} | ${s.n} | ${f1(s.accuracy)} | ${f1(s.blunders)} | ${f1(s.mistakes)} | ${TYPES.map((t) => Math.round(s.share[t])).join(' | ')} |`;

const groupBy = (xs, key) => {
  const m = new Map();
  for (const x of xs) m.set(x[key], [...(m.get(x[key]) ?? []), x]);
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
};

/** Tabellen als Markdown-Zeilen; lichessToChesscom für die Menschen-Stufen */
export function errorTables(lichessToChesscom, phases = ['levels-old', 'levels', 'tune']) {
  const lines = ['Anteile der Fehlerarten in % aller Fehler und Patzer.', ''];
  const humans = read('humans');
  if (humans?.some((h) => h.stats?.white?.types)) {
    lines.push('#### Menschen', '', ...head('≈ Chess.com'));
    for (const [b, rs] of groupBy(humans, 'bracket')) lines.push(row(Math.round(lichessToChesscom(b)), errorSummary(rs)));
    lines.push('');
  }
  for (const p of phases) {
    const rs = read(p);
    if (!rs) continue;
    const key = p === 'tune' ? 'q' : 'elo';
    lines.push(`#### Bot: ${p === 'levels-old' ? 'vor Block F' : p === 'levels' ? 'nach Block F' : 'Vorlauf'} (${key === 'q' ? 'q' : 'Stufe'})`, '', ...head(key === 'q' ? 'q' : 'Stufe'));
    for (const [k, g] of groupBy(rs, key)) lines.push(row(k, errorSummary(g)));
    lines.push('');
  }
  return lines;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: false, root: join(import.meta.dirname, '../..'), logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  const { lichessToChesscom } = await server.ssrLoadModule('/src/engine/ratingScale.ts');
  await server.close();
  const phases = process.argv.slice(2);
  console.log(errorTables(lichessToChesscom, phases.length ? phases : undefined).join('\n'));
}
