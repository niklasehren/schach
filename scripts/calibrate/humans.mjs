// Menschliche Referenzpartien für die Kalibrierung der Bot-Stärke (Block B, siehe PLAN.md).
// Quelle: offene Partiendatenbank von Lichess (database.lichess.org, CC0). Die Monatsdatei ist ~30 GB groß;
// gelesen wird nur ihr Anfang (Streaming, zstd), bis jede Wertungsstufe genug Partien hat.
//
//   node scripts/calibrate/humans.mjs [Partien pro Stufe, Standard 80]
//
// Auswahl: gewertete Rapid-Partien, beide Spieler in derselben 100er-Stufe (Lichess-Wertung), mindestens 20 Halbzüge,
// normal beendet oder Zeit überschritten. Ergebnis: scripts/.cache/calibrate/humans-games.json (Messergebnisse: humans.json)
import { mkdirSync, writeFileSync } from 'node:fs';
import { createZstdDecompress } from 'node:zlib';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { join } from 'node:path';

const URL = 'https://database.lichess.org/standard/lichess_db_standard_rated_2026-10.pgn.zst';
const ROOT = join(import.meta.dirname, '../..');
const OUT = join(ROOT, 'scripts/.cache/calibrate/humans-games.json');
const PER_BRACKET = Number(process.argv[2] ?? 80);
/** Lichess-Rapid-Stufen (Mitte), passend zu Chess.com-Rapid ~200–2000 (Umrechnung in src/engine/ratingScale.ts) */
const BRACKETS = Array.from({ length: 16 }, (_, i) => 800 + i * 100);

const buckets = new Map(BRACKETS.map((b) => [b, []]));
const full = () => [...buckets.values()].every((l) => l.length >= PER_BRACKET);

const controller = new AbortController();
const res = await fetch(URL, { signal: controller.signal });
if (!res.ok) throw new Error(`Download: ${res.status}`);
const lines = createInterface({ input: Readable.fromWeb(res.body).pipe(createZstdDecompress()), crlfDelay: Infinity });

let headers = {};
let moves = [];
let seen = 0;
let logged = 0;
function finish() {
  seen++;
  const w = Number(headers.WhiteElo);
  const b = Number(headers.BlackElo);
  const text = moves.join(' ');
  headers = {};
  moves = [];
  if (!/^Rated Rapid game/.test(seenEvent)) return;
  if (!(seenTermination === 'Normal' || seenTermination === 'Time forfeit')) return;
  const bracket = BRACKETS.find((c) => Math.abs(w - c) <= 50 && Math.abs(b - c) <= 50);
  if (!bracket) return;
  const list = buckets.get(bracket);
  if (list.length >= PER_BRACKET) return;
  // Kommentare ({[%clk …]}, {[%eval …]}), Zugnummern und Ergebnis entfernen → nur SAN-Züge
  const san = text
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, ' ')
    .replace(/[?!]+/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (san.length < 20) return;
  list.push({ white: w, black: b, moves: san });
}

let seenEvent = '';
let seenTermination = '';
for await (const line of lines) {
  if (line.startsWith('[')) {
    const m = line.match(/^\[(\w+) "(.*)"\]$/);
    if (m) {
      if (m[1] === 'Event') {
        if (moves.length) finish();
        seenEvent = m[2];
      }
      if (m[1] === 'Termination') seenTermination = m[2];
      headers[m[1]] = m[2];
    }
  } else if (line.trim()) {
    moves.push(line.trim());
  }
  if (seen - logged >= 100000) {
    logged = seen;
    console.log(`${seen} Partien gelesen; ${BRACKETS.map((b) => `${b}:${buckets.get(b).length}`).join(' ')}`);
  }
  if (full()) break;
}
controller.abort();

mkdirSync(join(ROOT, 'scripts/.cache/calibrate'), { recursive: true });
writeFileSync(OUT, JSON.stringify({ source: URL, perBracket: PER_BRACKET, brackets: Object.fromEntries(buckets) }));
console.log(`fertig nach ${seen} Partien: ${BRACKETS.map((b) => `${b}:${buckets.get(b).length}`).join(' ')}`);
process.exit(0);
