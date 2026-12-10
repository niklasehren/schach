// Genauigkeit der App gegen die Genauigkeit von Chess.com (Block E1).
//   node scripts/accuracy-compare.mjs <chess.com-name> [weitere Namen …]
// 1. Holt alle Monatsarchive der Konten über die öffentliche Chess.com-API (Zwischenspeicher scripts/.cache/accuracy/,
//    abgeschlossene Monate werden nicht neu geladen).
// 2. Behält Partien, die die App importieren würde (convertChessComGame) und für die Chess.com eine Genauigkeit liefert.
// 3. Rechnet jede Partie wie die App: alle Stellungen mit Stockfish 19 lite, Tiefe 16 (DEFAULT_LIMIT), Endstellungen ohne
//    Engine, dann gameAccuracy(). Eine Stichprobe von 30 Partien zusätzlich mit Tiefe 20 (Einfluss der Rechentiefe).
// 4. Schreibt scripts/.cache/accuracy/report.md und results.json. Parallel in ACC_PROCS Prozessen (Standard 8).
// Bereits gerechnete Partien stehen in scripts/.cache/accuracy/evals-<Tiefe>.json und werden nicht neu gerechnet.
import { fork } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const DIR = join(ROOT, 'scripts/.cache/accuracy');
const PROCS = Number(process.env.ACC_PROCS ?? 8);
const DEPTH = 16;
const DEEP = 20;
const DEEP_SAMPLE = 30;


// ---------- Rechenprozess ----------
async function worker(jobsFile, outFile) {
  const { createServer } = await import('vite');
  const server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    resolve: { alias: { '@': join(ROOT, 'src') } },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const { parseGame, computeEvals } = await server.ssrLoadModule('/src/analysis/analyze.ts');
  const { nodeEngine } = await server.ssrLoadModule('/tests/unit/nodeEngine.ts');
  const engine = nodeEngine();
  const out = [];
  for (const job of JSON.parse(readFileSync(jobsFile, 'utf8'))) {
    const { fens } = parseGame({ pgn: job.pgn, timeControl: null });
    await engine.newGame();
    const evals = await computeEvals(fens, engine, { depth: job.depth });
    out.push({ id: job.id, depth: job.depth, evals: evals.map((e) => ({ cp: e.cp, mate: e.mate })) });
    process.send?.({ done: 1 });
  }
  writeFileSync(outFile, JSON.stringify(out));
  await server.close();
  process.exit(0);
}

// ---------- Ablauf ----------
async function main(names) {
  if (!names.length) {
    console.error('Aufruf: node scripts/accuracy-compare.mjs <chess.com-name> [weitere Namen …]');
    process.exit(1);
  }
  mkdirSync(join(DIR, 'tmp'), { recursive: true });
  const { createServer } = await import('vite');
  const server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    resolve: { alias: { '@': join(ROOT, 'src') } },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const { convertChessComGame } = await server.ssrLoadModule('/src/chesscom/convert.ts');
  const { gameAccuracy } = await server.ssrLoadModule('/src/stats/accuracy.ts');

  // 1.–2. Partien holen
  const games = new Map();
  for (const name of names) {
    for (const raw of await fetchAll(name)) {
      const g = convertChessComGame(raw, name);
      if (!g || !g.accuracies || g.plies < 2) continue;
      if (typeof g.accuracies.white !== 'number' || typeof g.accuracies.black !== 'number') continue;
      games.set(g.id, g);
    }
  }
  const list = [...games.values()].sort((a, b) => a.date - b.date);
  console.log(`${list.length} Partien mit Chess.com-Genauigkeit`);

  // 3. Rechnen (mit Zwischenspeicher)
  const evals16 = await evaluateAll(list, DEPTH);
  const step = Math.max(1, Math.floor(list.length / DEEP_SAMPLE));
  const sample = list.filter((_, i) => i % step === 0).slice(0, DEEP_SAMPLE);
  const evals20 = await evaluateAll(sample, DEEP);
  await server.close();

  // 4. Auswerten
  const rows = [];
  for (const g of list) {
    const ours = gameAccuracy(evals16[g.id]);
    if (!ours) continue;
    const deep = evals20[g.id] ? gameAccuracy(evals20[g.id]) : null;
    for (const side of ['white', 'black']) {
      rows.push({
        id: g.id,
        date: new Date(g.date).toISOString().slice(0, 10),
        account: g.account,
        timeClass: g.timeClass,
        side,
        mine: side === g.myColor,
        rating: g[side].rating,
        plies: g.plies,
        chesscom: g.accuracies[side],
        ours: ours[side],
        ours20: deep?.[side] ?? null,
      });
    }
  }
  writeFileSync(join(DIR, 'results.json'), JSON.stringify(rows, null, 1));
  const report = makeReport(rows);
  writeFileSync(join(DIR, 'report.md'), report);
  console.log('\n' + report);
  process.exit(0);
}

async function fetchJson(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'schach-trainings-app accuracy check' } });
    if (res.ok) return res.json();
    if (res.status === 429) await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    else throw new Error(`${url}: ${res.status}`);
  }
  throw new Error(`${url}: zu viele Anfragen`);
}

/** Alle Partien eines Kontos; abgeschlossene Monate aus dem Zwischenspeicher */
async function fetchAll(name) {
  const { archives } = await fetchJson(`https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}/games/archives`);
  const now = new Date();
  const current = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const all = [];
  for (const url of archives) {
    const month = url.split('/games/')[1];
    const file = join(DIR, `${name.toLowerCase()}-${month.replace('/', '-')}.json`);
    let data;
    if (existsSync(file) && month !== current) data = JSON.parse(readFileSync(file, 'utf8'));
    else {
      data = await fetchJson(url);
      writeFileSync(file, JSON.stringify(data));
    }
    all.push(...data.games);
  }
  console.log(`${name}: ${archives.length} Monate, ${all.length} Partien`);
  return all;
}

/** Bewertungen aller Stellungen in Tiefe depth; schon gerechnete aus dem Zwischenspeicher */
async function evaluateAll(list, depth) {
  const file = join(DIR, `evals-${depth}.json`);
  const cache = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const todo = list.filter((g) => !cache[g.id]).map((g) => ({ id: g.id, pgn: g.pgn, depth, plies: g.plies }));
  if (todo.length) {
    // Lange Partien zuerst verteilen, damit alle Prozesse ähnlich lange rechnen
    todo.sort((a, b) => b.plies - a.plies);
    const parts = Array.from({ length: Math.min(PROCS, todo.length) }, () => []);
    todo.forEach((j, i) => parts[i % parts.length].push(j));
    let done = 0;
    const started = Date.now();
    const results = await Promise.all(
      parts.map(
        (part, i) =>
          new Promise((resolve, reject) => {
            const jobsFile = join(DIR, 'tmp', `d${depth}-${i}-jobs.json`);
            const outFile = join(DIR, 'tmp', `d${depth}-${i}-out.json`);
            writeFileSync(jobsFile, JSON.stringify(part));
            const child = fork(import.meta.filename, ['--worker', jobsFile, outFile], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
            child.on('message', () => {
              done++;
              if (done % 10 === 0 || done === todo.length) {
                const s = (Date.now() - started) / 1000;
                console.log(`Tiefe ${depth}: ${done}/${todo.length} (${Math.round(s)} s, noch ca. ${Math.round((s / done) * (todo.length - done))} s)`);
              }
            });
            child.on('exit', (code) => (code === 0 ? resolve(JSON.parse(readFileSync(outFile, 'utf8'))) : reject(new Error(`Prozess ${i}: ${code}`))));
          }),
      ),
    );
    for (const r of results.flat()) cache[r.id] = r.evals;
    writeFileSync(file, JSON.stringify(cache));
  }
  return Object.fromEntries(list.map((g) => [g.id, cache[g.id]]));
}

// ---------- Bericht ----------
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
};
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const corr = (xs, ys) => {
  const mx = mean(xs);
  const my = mean(ys);
  let a = 0;
  let b = 0;
  let c = 0;
  xs.forEach((x, i) => {
    a += (x - mx) * (ys[i] - my);
    b += (x - mx) ** 2;
    c += (ys[i] - my) ** 2;
  });
  return a / Math.sqrt(b * c);
};
const f1 = (x) => (x >= 0 ? '+' : '') + x.toFixed(1);

function summaryRow(label, rs) {
  if (rs.length < 2) return `| ${label} | ${rs.length} | – | – | – | – | – | – |`;
  const d = rs.map((r) => r.ours - r.chesscom);
  const m = mean(d);
  const ci = 1.96 * (sd(d) / Math.sqrt(d.length));
  const higher = d.filter((x) => x > 0).length;
  return `| ${label} | ${rs.length} | ${mean(rs.map((r) => r.chesscom)).toFixed(1)} | ${mean(rs.map((r) => r.ours)).toFixed(1)} | ${f1(m)} (${f1(m - ci)} … ${f1(m + ci)}) | ${f1(median(d))} | ${mean(d.map(Math.abs)).toFixed(1)} | ${Math.round((100 * higher) / d.length)} % |`;
}

function makeReport(rows) {
  const head = '| Gruppe | Seiten | Chess.com | unsere | Abweichung (95-%-Bereich) | Median | mittl. Betrag | wir höher |\n|---|---|---|---|---|---|---|---|';
  const lines = [];
  const games = new Set(rows.map((r) => r.id)).size;
  lines.push(`# Genauigkeit: App (Tiefe ${DEPTH}) gegen Chess.com`, '');
  lines.push(`${games} Partien, ${rows.length} Seiten. Abweichung = unsere − Chess.com (Prozentpunkte der Genauigkeit).`, '');
  lines.push(
    `Korrelation: ${corr(rows.map((r) => r.ours), rows.map((r) => r.chesscom)).toFixed(2)} · Gerade (unsere = a + b · Chess.com): ${lineFit(rows)}`,
    '',
  );
  lines.push('## Gesamt', '', head, summaryRow('alle', rows), summaryRow('meine Seite', rows.filter((r) => r.mine)), summaryRow('Gegner', rows.filter((r) => !r.mine)), '');
  lines.push('## Nach Chess.com-Genauigkeit', '', head);
  for (const [lo, hi] of [[0, 60], [60, 70], [70, 80], [80, 90], [90, 101]]) {
    const label = hi > 100 ? `≥ ${lo}` : lo === 0 ? `< ${hi}` : `${lo}–${hi}`;
    const rs = rows.filter((r) => r.chesscom >= lo && r.chesscom < hi);
    lines.push(summaryRow(`${label} alle`, rs), summaryRow(`${label} meine`, rs.filter((r) => r.mine)), summaryRow(`${label} Gegner`, rs.filter((r) => !r.mine)));
  }
  lines.push('', '## Nach Zeitklasse', '', head);
  for (const tc of [...new Set(rows.map((r) => r.timeClass))]) lines.push(summaryRow(String(tc), rows.filter((r) => r.timeClass === tc)));
  const deep = rows.filter((r) => r.ours20 !== null);
  if (deep.length) {
    const d16 = deep.map((r) => r.ours - r.chesscom);
    const d20 = deep.map((r) => r.ours20 - r.chesscom);
    lines.push(
      '',
      `## Einfluss der Rechentiefe (${deep.length / 2} Partien, ${deep.length} Seiten)`,
      '',
      '| Tiefe | Abweichung | mittl. Betrag |',
      '|---|---|---|',
      `| ${DEPTH} | ${f1(mean(d16))} | ${mean(d16.map(Math.abs)).toFixed(1)} |`,
      `| ${DEEP} | ${f1(mean(d20))} | ${mean(d20.map(Math.abs)).toFixed(1)} |`,
    );
  }
  return lines.join('\n') + '\n';
}

function lineFit(rows) {
  const xs = rows.map((r) => r.chesscom);
  const ys = rows.map((r) => r.ours);
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  xs.forEach((x, i) => {
    sxy += (x - mx) * (ys[i] - my);
    sxx += (x - mx) ** 2;
  });
  const b = sxy / sxx;
  return `a = ${(my - b * mx).toFixed(1)}, b = ${b.toFixed(2)}`;
}

// Start erst hier: alle Hilfsfunktionen oben sind dann definiert
if (process.argv[2] === '--worker') await worker(process.argv[3], process.argv[4]);
else await main(process.argv.slice(2));
