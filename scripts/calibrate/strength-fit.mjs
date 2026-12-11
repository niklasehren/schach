// Kurve „Elo → mittlere Genauigkeit“ für die Spielstärke-Schätzung aus den letzten Partien (src/stats/playStrength.ts).
// Eingabe: scripts/.cache/calibrate/strength.json (Menschen, gemessen wie die Partie-Analyse der App: Tiefe 16, ganze Partie).
// Die Kurve nutzt die Lichess-Formel (lichessAccuracy), weil sie die Spielstärken deutlicher trennt als die angezeigte,
// an Chess.com angeglichene Genauigkeit (Entscheidung 10.12.2026); gameSdShown = Streuung der angezeigten Genauigkeit (für den Erklärtext).
// Ausgabe: src/stats/strengthCurve.json und Bericht auf der Konsole, mit einer Gegenprobe beider Formeln:
// Kurve an der Hälfte der Spieler angepasst, an der anderen Hälfte je 10 bzw. 20 zufällige Partien einer Stufe geschätzt.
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
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));

/** Seiten mit Genauigkeit aus dem Feld field (accuracy = angezeigt, lichessAccuracy = Lichess-Formel) */
function sidesOf(field) {
  const out = [];
  for (const g of results)
    for (const s of ['white', 'black']) {
      const st = g.stats[s];
      if (st[field] == null || st.moves < MIN_MOVES) continue;
      out.push({ bracket: g.bracket, elo: toC(g[s]), acc: st[field] });
    }
  return out;
}

/** Gerade Genauigkeit = a + b · Elo (kleinste Quadrate) mit systematischem Fehler und Streuung je Partie */
function fit(sides) {
  const brackets = [...new Set(sides.map((s) => s.bracket))].sort((a, b) => a - b).map((b) => {
    const xs = sides.filter((s) => s.bracket === b);
    return { bracket: b, elo: Math.round(mean(xs.map((x) => x.elo))), acc: mean(xs.map((x) => x.acc)), sd: sd(xs.map((x) => x.acc)), n: xs.length };
  });
  const mx = mean(sides.map((s) => s.elo));
  const my = mean(sides.map((s) => s.acc));
  const b = sides.reduce((t, s) => t + (s.elo - mx) * (s.acc - my), 0) / sides.reduce((t, s) => t + (s.elo - mx) ** 2, 0);
  const a = my - b * mx;
  // Systematischer Fehler (Elo): Abweichung der Stufen-Mittelwerte von der Geraden, abzüglich des Zufalls bei ~80 Partien je Stufe
  const dev2 = mean(brackets.map((k) => ((k.acc - (a + b * k.elo)) / b) ** 2));
  const noise2 = mean(brackets.map((k) => (k.sd / Math.sqrt(k.n) / b) ** 2));
  return { a, b, sysElo: Math.sqrt(Math.max(0, dev2 - noise2)), gameSd: mean(brackets.map((k) => k.sd)), brackets };
}

/** Gegenprobe: mittlere Abweichung der Schätzung von der echten Wertung (Elo) bei n Partien, und wie oft sie im ±-Bereich liegt */
function crossCheck(field, n, rounds = 40) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const all = sidesOf(field);
  const errs = [];
  let inside = 0;
  for (let r = 0; r < rounds; r++) {
    const half = all.map((s) => ({ s, h: rnd() < 0.5 }));
    const c = fit(half.filter((x) => x.h).map((x) => x.s));
    const test = half.filter((x) => !x.h).map((x) => x.s);
    for (const b of new Set(test.map((s) => s.bracket))) {
      const pool = test.filter((s) => s.bracket === b);
      for (let k = 0; k < 25; k++) {
        const pick = Array.from({ length: n }, () => pool[Math.floor(rnd() * pool.length)]);
        const accs = pick.map((p) => p.acc);
        const m = mean(accs);
        const est = (m - c.a) / c.b;
        const sdS = Math.sqrt(accs.reduce((t, x) => t + (x - m) ** 2, 0) / (n - 1));
        const pm = Math.sqrt((sdS / Math.sqrt(n) / c.b) ** 2 + c.sysElo ** 2);
        const truth = mean(pick.map((p) => p.elo));
        errs.push(est - truth);
        if (Math.abs(est - truth) <= pm) inside++;
      }
    }
  }
  return { rmse: Math.sqrt(mean(errs.map((e) => e * e))), mae: mean(errs.map(Math.abs)), inside: inside / errs.length };
}

const sides = sidesOf('lichessAccuracy');
if (!sides.length) throw new Error('Keine lichessAccuracy in den Messdaten – run.mjs strength mit aktuellem core.ts neu messen');
const c = fit(sides);
const shown = sidesOf('accuracy').length ? fit(sidesOf('accuracy')) : null;

const out = {
  source: 'Lichess-Datenbank Rapid Oktober 2026, 80 Partien je 100er-Stufe; Chess.com-Werte über ChessGoals; gemessen wie die App-Analyse (Stockfish 19 Lite, Tiefe 16, ganze Partie); Genauigkeit nach der Lichess-Formel',
  measured: new Date().toISOString().slice(0, 10),
  sides: sides.length,
  a: Math.round(c.a * 1000) / 1000,
  b: Math.round(c.b * 1e6) / 1e6,
  sysElo: Math.round(c.sysElo),
  gameSd: Math.round(c.gameSd * 10) / 10,
  gameSdShown: Math.round((shown ?? c).gameSd * 10) / 10,
  min: c.brackets[0].elo,
  max: c.brackets.at(-1).elo,
  brackets: c.brackets.map((k) => [k.elo, Math.round(k.acc * 10) / 10, Math.round(k.sd * 10) / 10]),
};
writeFileSync(join(ROOT, 'src/stats/strengthCurve.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`Lichess-Formel: Genauigkeit = ${out.a} + ${out.b} · Elo (1 Punkt ≈ ${Math.round(1 / out.b)} Elo); Stufen-Abweichung ±${out.sysElo} Elo; Streuung je Partie ±${out.gameSd} Punkte`);
console.log('| Chess.com | Seiten | Genauigkeit | Streuung | Gerade |');
console.log('|---|---|---|---|---|');
for (const k of c.brackets) console.log(`| ${k.elo} | ${k.n} | ${k.acc.toFixed(1)} | ${k.sd.toFixed(1)} | ${(c.a + c.b * k.elo).toFixed(1)} |`);

console.log('\nGegenprobe (Kurve an der Hälfte der Spieler, geschätzt an der anderen Hälfte; Abweichung von der echten Wertung):');
console.log('| Formel | Partien | mittlere Abweichung | typische Abweichung (RMS) | im ±-Bereich |');
console.log('|---|---|---|---|---|');
for (const [name, field] of [['Lichess (intern)', 'lichessAccuracy'], ['angezeigt (Chess.com-nah)', 'accuracy']]) {
  if (!sidesOf(field).length) continue;
  for (const n of [10, 20]) {
    const r = crossCheck(field, n);
    console.log(`| ${name} | ${n} | ±${Math.round(r.mae)} Elo | ±${Math.round(r.rmse)} Elo | ${Math.round(r.inside * 100)} % |`);
  }
}
