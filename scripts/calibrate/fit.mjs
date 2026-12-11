// Auswertung der Kalibrierung (Block B): aus den Messungen (run.mjs) die Zuordnung Elo → Bot-Einstellung berechnen,
// src/engine/calibration.json schreiben und einen Bericht ausgeben (scripts/.cache/calibrate/report.md).
//
// Verfahren:
// 1. Menschen: mittlere Genauigkeit (Lichess-Formel, lichessAccuracy; nicht die angezeigte) je Lichess-Rapid-Stufe, umgerechnet auf Chess.com-Rapid.
// 2. Bots: dieselbe Messung für die eigene Abschwächung (q = 0 … 1) und Stockfish (UCI_Elo 1320 … 2200), jeweils gegen sich selbst.
// 3. Alle drei Kurven werden geglättet (lokal linear, je 2 Nachbarn) und steigend gemacht (isotone Regression), dann je Elo die Einstellung gesucht,
//    deren Genauigkeit der menschlichen bei dieser Elo entspricht.
// 4. Stockfish übernimmt ab der Elo, bei der Menschen so genau spielen wie Stockfish mit UCI_Elo 1320 – höchstens ab 2000
//    (Entscheidung 9.12.2026), aber nicht unter 1550 (Block F: mit der Chess.com-nahen Genauigkeit spielt Stockfish 1320 so genau
//    wie Menschen mit ≈ 1100, verlor in der Gegenprobe aber gegen die eigene Abschwächung bei 1200); darunter die eigene Abschwächung.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { errorTables } from './errors.mjs';

const ROOT = join(import.meta.dirname, '../..');
const DIR = join(ROOT, 'scripts/.cache/calibrate');
const OWN_LIMIT = 2000;
/** Die eigene Abschwächung spielt mindestens bis hier (Plan Block F: 200–1550), solange sie so genau spielen kann wie Menschen dort */
const OWN_MIN = 1550;
const read = (p) => (existsSync(join(DIR, `${p}.json`)) ? JSON.parse(readFileSync(join(DIR, `${p}.json`), 'utf8')) : null);

const server = await createServer({ configFile: false, root: ROOT, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null } });
const { lichessToChesscom } = await server.ssrLoadModule('/src/engine/ratingScale.ts');
await server.close();

/** Kennzahlen einer Gruppe von Partien (beide Seiten zählen) */
function summarize(results) {
  const sides = results.flatMap((r) => (r.stats ? [r.stats.white, r.stats.black] : [])).filter((s) => s.moves > 0);
  // Lichess-Formel: trennt die Stufen deutlicher als die angezeigte Genauigkeit (Entscheidung 10.12.2026)
  const acc = sides.filter((s) => s.lichessAccuracy != null).map((s) => s.lichessAccuracy);
  const moves = sides.reduce((t, s) => t + s.moves, 0);
  const per100 = (k) => (100 * sides.reduce((t, s) => t + s[k], 0)) / moves;
  const mean = acc.reduce((t, x) => t + x, 0) / acc.length;
  const sd = Math.sqrt(acc.reduce((t, x) => t + (x - mean) ** 2, 0) / acc.length);
  return { n: results.length, accuracy: mean, se: sd / Math.sqrt(acc.length), blunders: per100('blunders'), mistakes: per100('mistakes'), inaccuracies: per100('inaccuracies') };
}

const groupBy = (xs, key) => {
  const m = new Map();
  for (const x of xs) m.set(x[key], [...(m.get(x[key]) ?? []), x]);
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
};

/** Isotone Regression (steigend), gewichtet: glättet Messrauschen, ohne die Form vorzugeben */
function isotonic(points) {
  const blocks = points.map(([x, y, w = 1]) => ({ xs: [x], y, w }));
  for (let i = 0; i < blocks.length - 1; ) {
    if (blocks[i].y > blocks[i + 1].y) {
      const a = blocks[i];
      const b = blocks[i + 1];
      blocks.splice(i, 2, { xs: [...a.xs, ...b.xs], y: (a.y * a.w + b.y * b.w) / (a.w + b.w), w: a.w + b.w });
      i = Math.max(0, i - 1);
    } else i++;
  }
  return blocks.flatMap((b) => b.xs.map((x) => [x, b.y]));
}

/** Lokal lineare Glättung: je Punkt eine gewichtete Gerade durch ihn und seine k Nachbarn auf jeder Seite */
function smooth(points, k = 2) {
  return points.map(([x0], i) => {
    const near = points.slice(Math.max(0, i - k), i + k + 1);
    const W = near.reduce((t, p) => t + (p[2] ?? 1), 0);
    const mx = near.reduce((t, p) => t + p[0] * (p[2] ?? 1), 0) / W;
    const my = near.reduce((t, p) => t + p[1] * (p[2] ?? 1), 0) / W;
    const sxx = near.reduce((t, p) => t + (p[2] ?? 1) * (p[0] - mx) ** 2, 0);
    const sxy = near.reduce((t, p) => t + (p[2] ?? 1) * (p[0] - mx) * (p[1] - my), 0);
    const slope = sxx ? sxy / sxx : 0;
    return [x0, my + slope * (x0 - mx), points[i][2] ?? 1];
  });
}

/** Gewichtete Polynom-Anpassung (kleinste Quadrate) vom Grad deg; liefert die Kurve an den Messstellen */
function polyFit(points, deg) {
  const n = deg + 1;
  const A = Array.from({ length: n }, () => Array(n + 1).fill(0));
  for (const [x, y, w = 1] of points)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += w * x ** (i + j);
      A[i][n] += w * y * x ** i;
    }
  // Gauß-Elimination
  for (let c = 0; c < n; c++) {
    const p = A.slice(c).reduce((best, row, k) => (Math.abs(row[c]) > Math.abs(A[best][c]) ? c + k : best), c);
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const coef = A.map((row, i) => row[n] / A[i][i]);
  return points.map(([x, , w]) => [x, coef.reduce((t, c, i) => t + c * x ** i, 0), w ?? 1]);
}

/** Lineare Interpolation, außerhalb geradlinig fortgesetzt */
function at(x, pts) {
  if (pts.length === 1) return pts[0][1];
  let i = pts.findIndex((p) => p[0] >= x);
  if (i === -1) i = pts.length - 1;
  else if (i === 0) i = 1;
  const [a, b] = [pts[i - 1], pts[i]];
  return b[0] === a[0] ? a[1] : a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
}

/** Umkehrung einer steigenden Kurve: x mit f(x) = y, begrenzt auf den gemessenen Bereich */
function inverse(y, pts) {
  if (y <= pts[0][1]) return pts[0][0];
  if (y >= pts[pts.length - 1][1]) return pts[pts.length - 1][0];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (y <= b[1]) return b[1] === a[1] ? a[0] : a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
  }
  return pts[pts.length - 1][0];
}

const humans = read('humans');
const own = read('own');
const sf = read('stockfish');
const matches = read('matches');
if (!humans || !own || !sf) throw new Error('Erst run.mjs humans, own und stockfish ausführen');

const humanRows = groupBy(humans, 'bracket').map(([lichess, rs]) => ({ lichess, chesscom: Math.round(lichessToChesscom(lichess)), ...summarize(rs) }));
const ownRows = groupBy(own, 'q').map(([q, rs]) => ({ q, ...summarize(rs) }));
const sfRows = groupBy(sf, 'uciElo').map(([uciElo, rs]) => ({ uciElo, ...summarize(rs) }));

const H = isotonic(smooth(humanRows.map((r) => [r.chesscom, r.accuracy, r.n])));
// Eigene Abschwächung: glatte Kurve (Polynom 3. Grades, gewichtet nach Partien) statt einzelner Messpunkte – benachbarte
// Stufen liegen nur wenige Hundertstel q auseinander, das Rauschen einzelner Punkte verschob sonst die Zuordnung (Block F)
const O = isotonic(polyFit(ownRows.map((r) => [r.q, r.accuracy, r.n]), 3));
const S = isotonic(smooth(sfRows.map((r) => [r.uciElo, r.accuracy, r.n])));
const target = (elo) => at(elo, H);
const humanMax = humanRows[humanRows.length - 1].chesscom;

// Übergang: ab hier spielt Stockfish (UCI_Elo 1320 ist dessen schwächste Stufe)
const sf1320 = S[0][1];
const ownTop = O[O.length - 1][1];
let ownMax = 1320;
for (let e = 1350; e <= OWN_LIMIT; e += 50) {
  if (target(e) >= sf1320 || target(e) > ownTop) break;
  ownMax = e + 50;
}
ownMax = Math.min(ownMax, OWN_LIMIT);
if (ownMax < OWN_MIN && target(OWN_MIN) <= ownTop) ownMax = OWN_MIN;

const ownPts = [];
for (let e = 200; e < ownMax; e += 100) ownPts.push([e, Math.round(inverse(target(e), O) * 1000) / 1000]);
ownPts.push([ownMax, Math.round(inverse(target(ownMax), O) * 1000) / 1000]);
const sfPts = [];
for (let e = ownMax; e <= Math.min(humanMax, 2200); e += 100) sfPts.push([e, Math.round(inverse(target(e), S))]);
const lastSf = sfPts[sfPts.length - 1];
sfPts.push([3190, 3190]);
// streng steigend halten
for (let i = 1; i < sfPts.length; i++) sfPts[i][1] = Math.max(sfPts[i][1], sfPts[i - 1][1]);
for (let i = 1; i < ownPts.length; i++) ownPts[i][1] = Math.max(ownPts[i][1], ownPts[i - 1][1]);

const calibration = { measured: new Date().toISOString().slice(0, 10), own: ownPts, ownMax, stockfish: sfPts };
writeFileSync(join(ROOT, 'src/engine/calibration.json'), JSON.stringify(calibration, null, 2) + '\n');

const f1 = (x) => x.toFixed(1);
const lines = [];
lines.push('### Menschen (Lichess-Rapid, Oktober 2026; beide Spieler in derselben Stufe)', '', '| Lichess | ≈ Chess.com | Partien | Genauigkeit | Patzer/100 | Fehler/100 | Ungenauigk./100 |', '|---|---|---|---|---|---|---|');
for (const r of humanRows) lines.push(`| ${r.lichess} | ${r.chesscom} | ${r.n} | ${f1(r.accuracy)} ± ${f1(r.se)} | ${f1(r.blunders)} | ${f1(r.mistakes)} | ${f1(r.inaccuracies)} |`);
lines.push('', '### Eigene Abschwächung gegen sich selbst', '', '| q | Partien | Genauigkeit | Patzer/100 | Fehler/100 |', '|---|---|---|---|---|');
for (const r of ownRows) lines.push(`| ${r.q} | ${r.n} | ${f1(r.accuracy)} ± ${f1(r.se)} | ${f1(r.blunders)} | ${f1(r.mistakes)} |`);
lines.push('', '### Stockfish mit Elo-Begrenzung (0,5 s pro Zug) gegen sich selbst', '', '| UCI_Elo | Partien | Genauigkeit | Patzer/100 | Fehler/100 |', '|---|---|---|---|---|');
for (const r of sfRows) lines.push(`| ${r.uciElo} | ${r.n} | ${f1(r.accuracy)} ± ${f1(r.se)} | ${f1(r.blunders)} | ${f1(r.mistakes)} |`);
lines.push('', `Stockfish UCI_Elo 1320 spielt so genau wie Menschen mit Chess.com ≈ ${Math.round(inverse(sf1320, H))}. Eigene Abschwächung bis ${ownMax}, darüber Stockfish.`);
lines.push('', '### Ergebnis (src/engine/calibration.json)', '', `- eigene Abschwächung: ${ownPts.map(([e, q]) => `${e} → q ${q}`).join(', ')}`, `- Stockfish: ${sfPts.map(([e, u]) => `${e} → UCI_Elo ${u}`).join(', ')}`);
if (lastSf) lines.push(`- über ${lastSf[0]} (Ende der Menschendaten) geradlinig bis 3190 → UCI_Elo 3190`);
if (matches) {
  lines.push('', `### Gegenprobe: jede Stufe gegen die 200 Elo höhere (${matches.length / 10} Partien je Paar, Farben gewechselt)`, '', '| Paar | Punkte der höheren Stufe | gemessener Abstand | 95-%-Bereich |', '|---|---|---|---|');
  const diff = (p) => (p <= 0 ? -Infinity : p >= 1 ? Infinity : Math.round(-400 * Math.log10(1 / p - 1)));
  for (const [key, rs] of groupBy(matches.map((m) => ({ ...m, key: m.pair[0] })), 'key')) {
    const hiScore = rs.reduce((t, m) => t + (m.loWhite ? 1 - m.result : m.result), 0);
    const p = hiScore / rs.length;
    const ci = 1.96 * Math.sqrt(Math.max(p * (1 - p), 0.01) / rs.length);
    const fmt = (x) => (Number.isFinite(x) ? x : x > 0 ? '> 600' : '< −600');
    lines.push(`| ${key} – ${key + 200} | ${hiScore} / ${rs.length} (${Math.round(p * 100)} %) | ${fmt(diff(p))} | ${fmt(diff(Math.max(0.001, p - ci)))} … ${fmt(diff(Math.min(0.999, p + ci)))} |`);
  }
  lines.push('', 'Erwartet bei +200 Elo: 76 % der Punkte.');
}
lines.push('', '### Fehlerarten: Menschen und Bot (Block F)', '', ...errorTables(lichessToChesscom, ['levels-old', 'levels']));
const report = lines.join('\n');
writeFileSync(join(DIR, 'report.md'), report + '\n');
console.log(report);
