// Kurve „Elo → mittlere Genauigkeit“ für die Spielstärke-Schätzung aus den letzten Partien (src/stats/playStrength.ts).
// Eingabe: scripts/.cache/calibrate/strength.json (Menschen, gemessen wie die Partie-Analyse der App: Tiefe 16, ganze Partie).
// Ausgabe: src/stats/strengthCurve.json und Bericht auf der Konsole.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../..');
const results = JSON.parse(readFileSync(process.env.STRENGTH_INPUT ?? join(ROOT, 'scripts/.cache/calibrate/strength.json'), 'utf8'));

// Lichess → Chess.com (ChessGoals-Tabelle wie in src/engine/ratingScale.ts)
const { lichessToChesscom } = await import(join(ROOT, 'src/engine/ratingScale.ts')).catch(() => ({}));
const L = [800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300];
const C = [159, 293, 427, 560, 694, 828, 960, 1098, 1234, 1367, 1507, 1648, 1781, 1916, 2037, 2159];
const toC =
  lichessToChesscom ??
  ((l) => {
    let i = L.findIndex((x) => x > l);
    if (i <= 0) i = i === 0 ? 1 : L.length - 1;
    return C[i - 1] + ((C[i] - C[i - 1]) * (l - L[i - 1])) / (L[i] - L[i - 1]);
  });

const MIN_MOVES = 10;
const sides = [];
for (const g of results)
  for (const s of ['white', 'black']) {
    const st = g.stats[s];
    if (st.accuracy === null || st.moves < MIN_MOVES) continue;
    sides.push({ bracket: g.bracket, elo: toC(g[s]), acc: st.accuracy });
  }
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));

const brackets = [...new Set(sides.map((s) => s.bracket))].sort((a, b) => a - b).map((b) => {
  const xs = sides.filter((s) => s.bracket === b);
  return { elo: Math.round(mean(xs.map((x) => x.elo))), acc: mean(xs.map((x) => x.acc)), sd: sd(xs.map((x) => x.acc)), n: xs.length };
});
// Gerade durch alle Seiten (kleinste Quadrate): Genauigkeit = a + b · Elo
const mx = mean(sides.map((s) => s.elo));
const my = mean(sides.map((s) => s.acc));
const b = sides.reduce((t, s) => t + (s.elo - mx) * (s.acc - my), 0) / sides.reduce((t, s) => t + (s.elo - mx) ** 2, 0);
const a = my - b * mx;
// Systematischer Fehler der Geraden (in Elo): Abweichung der Stufen-Mittelwerte von der Geraden, abzüglich dessen,
// was allein der Zufall bei 80 Partien je Stufe erwarten lässt
const dev2 = mean(brackets.map((k) => ((k.acc - (a + b * k.elo)) / b) ** 2));
const noise2 = mean(brackets.map((k) => (k.sd / Math.sqrt(k.n) / b) ** 2));
const sysElo = Math.sqrt(Math.max(0, dev2 - noise2));
const spread = mean(brackets.map((k) => k.sd));

const out = {
  source: 'Lichess-Datenbank Rapid Oktober 2026, 80 Partien je 100er-Stufe; Chess.com-Werte über ChessGoals; gemessen wie die App-Analyse (Stockfish 19 Lite, Tiefe 16, ganze Partie)',
  measured: new Date().toISOString().slice(0, 10),
  sides: sides.length,
  a: Math.round(a * 1000) / 1000,
  b: Math.round(b * 1e6) / 1e6,
  sysElo: Math.round(sysElo),
  gameSd: Math.round(spread * 10) / 10,
  min: brackets[0].elo,
  max: brackets.at(-1).elo,
  brackets: brackets.map((k) => [k.elo, Math.round(k.acc * 10) / 10, Math.round(k.sd * 10) / 10]),
};
writeFileSync(join(ROOT, 'src/stats/strengthCurve.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`Genauigkeit = ${out.a} + ${out.b} · Elo; Stufen-Abweichung ±${out.sysElo} Elo; Streuung je Partie ±${out.gameSd} Punkte`);
console.log('| Chess.com | Seiten | Genauigkeit | Streuung | Gerade |');
console.log('|---|---|---|---|---|');
for (const k of brackets) console.log(`| ${k.elo} | ${k.n} | ${k.acc.toFixed(1)} | ${k.sd.toFixed(1)} | ${(a + b * k.elo).toFixed(1)} |`);
