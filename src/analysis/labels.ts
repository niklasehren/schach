/**
 * Bewertung jedes Zugs in Kategorien wie bei Chess.com („Brillant“ … „Verpasste Chance“), für beide Spieler.
 * Chess.com legt seine Regeln nicht offen; hier gelten eigene, nachprüfbare Regeln (Verlust = Prozentpunkte Gewinnchance
 * des Ziehenden, Engine Tiefe 16, siehe PLAN.md):
 * - Buch: alle Züge ab dem ersten, solange die Stellung in der freien Lichess-Eröffnungsliste steht
 * - Brillant: bester oder fast bester Zug (≤ 2 Punkte) mit echtem Opfer (laut Engine-Variante ≥ 2 Bauerneinheiten weniger
 *   als vor dem Zug), danach mindestens ausgeglichen (≥ 45 %), vorher nicht schon klar besser (< 80 %)
 * - Sehr gut: Engine-Zug, und jeder andere Zug wäre mindestens ein Fehler gewesen (zweitbester Zug ≥ 10 Punkte schlechter,
 *   MultiPV 2), danach noch im Spiel (≥ 30 %); kein einfaches Zurückschlagen auf dem Feld, auf dem der Gegner gerade geschlagen hat
 * - Verpasste Chance: der Gegner hat gerade einen Fehler/Patzer gemacht, mein Zug ist selbst Fehler/Patzer und gibt nur
 *   dieses Geschenk zurück (danach höchstens 5 Punkte schlechter als vor dem Fehler des Gegners)
 * - Patzer / Fehler / Ungenauigkeit: wie bisher (Lichess: ≥ 15 / 10 / 5 Punkte, Matt-Sonderregeln)
 * - Bester Zug: der Engine-Zug; Ausgezeichnet: ≤ 2 Punkte Verlust; Gut: unter 5 Punkten
 * Die Klasse (class) für Statistik und Puzzles bleibt unverändert; die Kategorie steht zusätzlich in label.
 */
import { db, type AnalysisRecord, type GameRecord, type MoveAnalysis, type MoveLabel, type PositionEval, type Side } from '../db/schema';
import { gameAccuracy } from '../stats/accuracy';
import { parseGame } from './analyze';
import { materialLossAfterPv } from './rules';
import { loadOpeningBook, openingInfo, type OpeningBook } from './openingBook';

export type { MoveLabel };

/** Fassung der Regeln; ältere Analysen werden nachgetragen (2: Genauigkeit nach der angepassten Formel, Block E2) */
export const LABELS_VERSION = 2;

export const LABEL_ORDER: MoveLabel[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'blunder', 'miss'];

/** Reihenfolge in der Übersicht der Partieanalyse (gute Züge, Buch, dann Fehler nach Schwere) */
export const REVIEW_ORDER: MoveLabel[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];

export const LABEL_TEXT: Record<MoveLabel, string> = {
  brilliant: 'Brillant',
  great: 'Sehr gut',
  best: 'Bester Zug',
  excellent: 'Ausgezeichnet',
  good: 'Gut',
  book: 'Buch',
  inaccuracy: 'Ungenauigkeit',
  mistake: 'Fehler',
  blunder: 'Patzer',
  miss: 'Verpasste Chance',
};

export const EXCELLENT_LOSS = 2;
export const GOOD_LOSS = 5;
const SACRIFICE = 2;

type Context = {
  /** Zug im Buch (ununterbrochen ab dem ersten Zug) */
  book: boolean;
  /** Material nach der Engine-Variante (bis 4 Halbzüge) weniger als vor dem Zug, in Bauerneinheiten */
  materialLoss: number;
  /** Letzter Zug des Gegners (davor) */
  oppPrev?: MoveAnalysis;
  /** Abstand zum besten anderen Zug (Prozentpunkte), falls nachgerechnet */
  gap?: number | null;
};

export const GREAT_GAP = 10;

/** Einfaches Zurückschlagen: der Gegner hat gerade auf diesem Feld geschlagen, ich schlage dort zurück */
export const isRecapture = (m: Pick<MoveAnalysis, 'uci' | 'san'>, oppPrev?: Pick<MoveAnalysis, 'uci' | 'san'>) =>
  !!oppPrev && oppPrev.san.includes('x') && m.san.includes('x') && m.uci.slice(2, 4) === oppPrev.uci.slice(2, 4);

export function labelFor(m: MoveAnalysis, ctx: Context): MoveLabel {
  if (ctx.book) return 'book';
  const error = m.class === 'mistake' || m.class === 'blunder';
  if (error && ctx.oppPrev && (ctx.oppPrev.class === 'mistake' || ctx.oppPrev.class === 'blunder')) {
    // Meine Gewinnchance vor dem Fehler des Gegners
    const beforeGift = 100 - ctx.oppPrev.winBefore;
    if (m.winAfter >= beforeGift - 5) return 'miss';
  }
  if (m.class) return m.class;
  const best = !!m.best && m.uci === m.best;
  if ((best || m.loss <= EXCELLENT_LOSS) && ctx.materialLoss >= SACRIFICE && m.winAfter >= 45 && m.winBefore < 80) return 'brilliant';
  if (best && ctx.gap != null && ctx.gap >= GREAT_GAP && m.winAfter >= 30 && !isRecapture(m, ctx.oppPrev)) return 'great';
  if (best) return 'best';
  if (m.loss <= EXCELLENT_LOSS) return 'excellent';
  return 'good';
}

/** Kategorien für alle Züge beider Seiten */
export function labelSides(
  sides: { white: MoveAnalysis[]; black: MoveAnalysis[] },
  fens: string[],
  evals: (PositionEval | null)[],
  bookPlies: number,
  alternatives: Record<number, number | null> = {},
): { white: MoveAnalysis[]; black: MoveAnalysis[] } {
  const byPly = new Map<number, MoveAnalysis>([...sides.white, ...sides.black].map((m) => [m.ply, m]));
  const label = (side: Side) =>
    sides[side].map((m) => ({
      ...m,
      label: labelFor(m, {
        book: m.ply <= bookPlies,
        materialLoss: materialLossAfterPv(fens[m.ply - 1], fens[m.ply], evals[m.ply]?.pv, side),
        oppPrev: byPly.get(m.ply - 1),
        gap: alternatives[m.ply],
      }),
    }));
  return { white: label('white'), black: label('black') };
}

export function labelCounts(moves: MoveAnalysis[]): Record<MoveLabel, number> {
  const out = Object.fromEntries(LABEL_ORDER.map((l) => [l, 0])) as Record<MoveLabel, number>;
  for (const m of moves) if (m.label) out[m.label]++;
  return out;
}

/** Kategorien, Genauigkeit beider Spieler und Eröffnung in eine fertige Analyse eintragen */
export function withLabelsSync(game: GameRecord, analysis: AnalysisRecord, book: OpeningBook): AnalysisRecord {
  if (analysis.status !== 'done' || !analysis.sides) return analysis;
  const parsed = parseGame(game);
  const opening = openingInfo(parsed.fens, book);
  const acc = gameAccuracy(analysis.evals);
  return {
    ...analysis,
    sides: labelSides(analysis.sides, parsed.fens, analysis.evals, opening?.bookPlies ?? 0, analysis.alternatives),
    accuracy: { white: acc?.white ?? null, black: acc?.black ?? null },
    opening,
    labelsVersion: LABELS_VERSION,
  };
}

export async function withLabels(game: GameRecord, analysis: AnalysisRecord): Promise<AnalysisRecord> {
  return withLabelsSync(game, analysis, await loadOpeningBook());
}

/** Ältere Analysen nachtragen (nach den Fehlerarten; eine Partie pro Takt); überschreibt keine inzwischen neuere Analyse */
export async function backfillLabels(): Promise<number> {
  const book = await loadOpeningBook();
  const done = await db.analyses.where('status').equals('done').toArray();
  let n = 0;
  for (const a of done) {
    if (a.labelsVersion === LABELS_VERSION) continue;
    const game = await db.games.get(a.gameId);
    if (!game) continue;
    try {
      await db.transaction('rw', db.analyses, async () => {
        const cur = await db.analyses.get(a.gameId);
        if (!cur || cur.status !== 'done' || cur.labelsVersion === LABELS_VERSION) return;
        await db.analyses.put(withLabelsSync(game, cur, book));
        n++;
      });
    } catch (e) {
      console.warn('Zug-Kategorien nicht berechnet', a.gameId, e);
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  return n;
}

export type KeyMoment = { move: MoveAnalysis; side: Side; label: MoveLabel };

const KEY_LABELS: MoveLabel[] = ['brilliant', 'great', 'blunder', 'miss', 'mistake'];
/** Höchstens so viele Schlüsselmomente je Partie */
export const MAX_KEY_MOMENTS = 6;
export const MAX_GOOD_MOMENTS = 2;

/**
 * Schlüsselmomente einer Partie (beide Seiten): bis zu 2 gute Züge (Brillant vor Sehr gut, frühere zuerst), dazu die Fehler
 * mit dem größten Verlust (Patzer, Verpasste Chance, Fehler) – zusammen höchstens 6, in Zugreihenfolge.
 */
export function keyMoments(sides: { white: MoveAnalysis[]; black: MoveAnalysis[] }): KeyMoment[] {
  const all = (['white', 'black'] as Side[]).flatMap((side) =>
    sides[side].filter((m) => m.label && KEY_LABELS.includes(m.label)).map((m) => ({ move: m, side, label: m.label! })),
  );
  const good = all
    .filter((k) => k.label === 'brilliant' || k.label === 'great')
    .sort((a, b) => Number(b.label === 'brilliant') - Number(a.label === 'brilliant') || a.move.ply - b.move.ply)
    .slice(0, MAX_GOOD_MOMENTS);
  const bad = all.filter((k) => k.label !== 'brilliant' && k.label !== 'great').sort((a, b) => b.move.loss - a.move.loss || a.move.ply - b.move.ply);
  return [...good, ...bad]
    .slice(0, MAX_KEY_MOMENTS)
    .sort((a, b) => a.move.ply - b.move.ply);
}
