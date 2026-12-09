/**
 * Eröffnungsbuch und Eröffnungsname aus der freien Liste lichess-org/chess-openings (CC0-1.0),
 * erzeugt mit `node scripts/opening-book.mjs`. Wird erst bei Bedarf geladen (≈ 95 kB gepackt).
 */
import { openingLabel } from '../stats/openings';

type BookData = { names: string[]; eco: string[]; named: Record<string, number>; book: string[] };

/** 32-Bit-Prüfsumme (FNV-1a, base36) – dieselbe wie in scripts/opening-book.mjs */
export function fnv(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const posKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export type OpeningBook = {
  isBook: (fen: string) => boolean;
  /** Eintrag, dessen Zugfolge genau in dieser Stellung endet */
  named: (fen: string) => { name: string; eco: string } | null;
};

export function makeBook(data: BookData): OpeningBook {
  const book = new Set(data.book);
  return {
    isBook: (fen) => book.has(fnv(posKey(fen))),
    named: (fen) => {
      const i = data.named[fnv(posKey(fen))];
      return i === undefined ? null : { name: data.names[i], eco: data.eco[i] };
    },
  };
}

let loading: Promise<OpeningBook> | null = null;
export function loadOpeningBook(): Promise<OpeningBook> {
  loading ??= import('../data/openingBook.json').then((m) => makeBook(m.default as BookData));
  return loading;
}

/** „Sicilian Defense: Najdorf Variation“ → „Sizilianisch: Najdorf Variation“ (Familie deutsch, soweit bekannt) */
export function germanOpeningName(name: string): string {
  const [family, ...rest] = name.split(':');
  return [openingLabel(family.trim()), ...rest].join(':');
}

export type OpeningInfo = { name: string; eco: string; bookPlies: number };

/** Nur so weit in die Partie schauen (die längsten Einträge haben gut 30 Halbzüge) */
const MAX_PLIES = 40;

/**
 * Eröffnung einer Partie: Name der tiefsten benannten Stellung (erkennt Zugumstellungen) und Anzahl der Buch-Halbzüge
 * (ununterbrochen ab dem ersten Zug). fens[0] = Ausgangsstellung. null, wenn schon der erste Zug nicht im Buch steht.
 */
export function openingInfo(fens: string[], book: OpeningBook): OpeningInfo | null {
  let bookPlies = 0;
  while (bookPlies + 1 < fens.length && book.isBook(fens[bookPlies + 1])) bookPlies++;
  let found: { name: string; eco: string } | null = null;
  for (let i = 1; i < Math.min(fens.length, MAX_PLIES + 1); i++) found = book.named(fens[i]) ?? found;
  return found ? { name: germanOpeningName(found.name), eco: found.eco, bookPlies } : null;
}
