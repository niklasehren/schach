// Erzeugt src/data/openingBook.json aus der freien Eröffnungsliste lichess-org/chess-openings (CC0-1.0, siehe openings.mjs).
// Aufruf: node scripts/opening-book.mjs (nutzt die TSV-Dateien in scripts/.cache/openings; fehlen sie: erst node scripts/openings.mjs).
// Ergebnis:
//   names/eco: vollständiger Name („Sicilian Defense: Najdorf Variation“) und ECO-Code je Eintrag
//   named:     Stellung → Eintrag (für den Eröffnungsnamen einer Partie: tiefste benannte Stellung)
//   book:      alle Stellungen auf allen Zugfolgen der Liste („Buch“-Züge)
// Stellungen als 32-Bit-Prüfsumme (FNV-1a, base36) der FEN ohne Zugzähler – gleiche Funktion in src/analysis/openingBook.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const DIR = 'scripts/.cache/openings';

export function fnv(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}
const posKey = (fen) => fen.split(' ').slice(0, 4).join(' ');

const rows = ['a', 'b', 'c', 'd', 'e'].flatMap((f) =>
  readFileSync(`${DIR}/${f}.tsv`, 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t')),
);

const names = [];
const eco = [];
const named = {};
const book = new Set();
const keys = new Map();
for (const [code, name, pgn] of rows) {
  const idx = names.push(name) - 1;
  eco.push(code);
  const c = new Chess();
  const moves = new Chess();
  moves.loadPgn(pgn);
  for (const m of moves.history()) {
    c.move(m);
    const key = posKey(c.fen());
    const h = fnv(key);
    // Prüfsummen-Kollision zweier verschiedener Stellungen wäre ein Fehler im Buch
    if (keys.has(h) && keys.get(h) !== key) throw new Error(`Kollision: ${key} / ${keys.get(h)}`);
    keys.set(h, key);
    book.add(h);
  }
  const h = fnv(posKey(c.fen()));
  // Bei gleicher Stellung gewinnt der erste (allgemeinere) Eintrag der Liste
  if (!(h in named)) named[h] = idx;
}

writeFileSync('src/data/openingBook.json', JSON.stringify({ source: 'lichess-org/chess-openings (CC0-1.0)', names, eco, named, book: [...book] }));
console.log(`${rows.length} Einträge, ${book.size} Buchstellungen, ${Object.keys(named).length} benannte Stellungen`);
