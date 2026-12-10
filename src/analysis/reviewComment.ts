/**
 * Kurzer Kommentar zu einem Zug für die Zug-für-Zug-Analyse („Partieanalyse“): Überschrift („Sxc3 ist ein Patzer“)
 * und höchstens zwei einfache Sätze. Nur nachprüfbare Aussagen:
 * - eigene Fehler: erster Punkt der regelbasierten Erklärung (explain.ts), sonst der bessere Zug, dazu die Gewinnchance in Worten
 * - gute Züge: feste Sätze je Kategorie (Kategorie-Regeln in labels.ts)
 * - Züge des Gegners bzw. bei „Gegen Freund“: dritte Person, nur aus Engine-Fakten (Matt, Materialverlust laut Variante)
 */
import { Chess } from 'chess.js';
import type { MoveAnalysis, MoveLabel, PositionEval, Side } from '../db/schema';
import { isAcceptable, winFor } from '../training/puzzles';
import { plainText, winWords, type Explanation } from './explain';
import { materialLossAfterPv } from './rules';
import { toGermanSan } from '../chess/game';
import { moveNoun, uciMove } from '../chess/moveWords';

/** Wer den Zug gemacht hat, aus Sicht der Person vor dem Bildschirm */
export type Perspective = 'me' | 'opp' | 'neutral';

export type ReviewComment = { headline: string; sentences: string[] };

const HEADLINE: Record<MoveLabel, string> = {
  brilliant: 'ist brillant',
  great: 'ist sehr gut',
  best: 'ist der beste Zug',
  excellent: 'ist ausgezeichnet',
  good: 'ist gut',
  book: 'ist ein Buchzug',
  inaccuracy: 'ist eine Ungenauigkeit',
  mistake: 'ist ein Fehler',
  blunder: 'ist ein Patzer',
  miss: 'ist eine verpasste Chance',
};

/** Kategorien, bei denen es keinen besseren Zug zu zeigen gibt */
export const GOOD_LABELS: MoveLabel[] = ['brilliant', 'great', 'best', 'book'];

export type ReviewInput = {
  move: MoveAnalysis;
  label: MoveLabel;
  mover: Side;
  perspective: Perspective;
  fenBefore: string;
  fenAfter: string;
  /** Bewertung nach dem Zug (für die Antwort-Variante) */
  evalAfter?: PositionEval | null;
  /** Regelbasierte Erklärung (nur für eigene Fehler berechnet) */
  explanation?: Explanation | null;
  /** Eröffnungsname, falls bekannt (für Buchzüge) */
  opening?: string | null;
};

const sideName = (s: Side) => (s === 'white' ? 'Weiß' : 'Schwarz');
const otherSide = (s: Side): Side => (s === 'white' ? 'black' : 'white');
const sentence = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** „Bauern“ bzw. „2 Bauern“ an Wert */
const pawns = (n: number) => (n === 1 ? 'einen Bauern' : `${n} Bauern`);

export function reviewComment(input: ReviewInput): ReviewComment {
  const { move, label, mover, perspective } = input;
  const headline = `${toGermanSan(move.san)} ${HEADLINE[label]}`;
  const bestMove = move.best && move.best !== move.uci ? uciMove(input.fenBefore, move.best) : null;
  const best = bestMove ? moveNoun(bestMove) : null;
  // Subjekt und Gegenüber in der passenden Person
  const who = perspective === 'me' ? 'du' : perspective === 'opp' ? 'dein Gegner' : sideName(mover);
  const them = perspective === 'me' ? 'dein Gegner' : perspective === 'opp' ? 'du' : sideName(otherSide(mover));
  const s: string[] = [];

  switch (label) {
    case 'book':
      s.push(input.opening ? `Ein bekannter Eröffnungszug (${input.opening}).` : 'Ein bekannter Eröffnungszug.');
      break;
    case 'best':
      s.push('Der stärkste Zug in dieser Stellung.');
      break;
    case 'great':
      s.push('Der einzige gute Zug – jeder andere wäre mindestens ein Fehler gewesen.');
      break;
    case 'brilliant':
      s.push(
        perspective === 'me'
          ? 'Ein starkes Opfer: Du gibst Material, und die Stellung bleibt gut.'
          : `Ein starkes Opfer: ${cap(who)} gibt Material, und die Stellung bleibt gut.`,
      );
      break;
    case 'excellent':
      s.push(best ? `Fast so stark wie der beste Zug (${best}).` : 'Fast so stark wie der beste Zug.');
      break;
    case 'good':
      s.push(best ? `Solide, aber ${best} war stärker.` : 'Solide, aber es gab einen stärkeren Zug.');
      break;
    case 'miss':
      if (perspective === 'me') s.push(`Dein Gegner hatte gerade einen Fehler gemacht.${best ? ` Mit ${best} hättest du ihn bestrafen können.` : ' Diese Chance hast du nicht genutzt.'}`);
      else s.push(`${cap(them)} hatte${them === 'du' ? 'st' : ''} gerade einen Fehler gemacht, aber ${who} nutzt ihn nicht aus.`);
      break;
    default:
      s.push(...errorSentences(input, who, them, best));
  }
  return { headline, sentences: s.slice(0, 2).map(sentence) };
}

/** Ungenauigkeit, Fehler, Patzer */
function errorSentences(input: ReviewInput, who: string, them: string, best: string | null): string[] {
  const { move, perspective } = input;
  const out: string[] = [];
  if (perspective === 'me') {
    const item = input.explanation?.played[0] ?? input.explanation?.better[0];
    if (item) out.push(firstSentence(plainText(item.text)));
    else if (best) out.push(`Besser war ${best}`);
    out.push(winChange(move.winBefore, move.winAfter));
    return out;
  }
  // Gegner bzw. neutral: nur Engine-Fakten
  const verb = (v: string) => (who === 'du' ? `${v}st` : `${v}t`);
  const can = them === 'du' ? 'kannst' : 'kann';
  if (move.allowedMate) out.push(`${cap(who)} lässt ein Matt zu – ${them} ${can} jetzt matt setzen`);
  else if (move.missedMate) out.push(`${cap(who)} ${verb('übersieh')} ein Matt`);
  else {
    const loss = Math.round(materialLossAfterPv(input.fenBefore, input.fenAfter, input.evalAfter?.pv, input.mover));
    if (loss >= 1)
      out.push(`${cap(who)} ${verb('stell')} Material ein – ${them} ${can} etwa ${pawns(loss)} an Wert gewinnen`);
  }
  if (best) out.push(`Besser war ${best}`);
  if (out.length < 2) out.push(winChangeFor(move.winBefore, move.winAfter, who));
  return out;
}

/** Erster Satz eines Erklärungstexts (die Erklärung kann mehrere Sätze haben) */
function firstSentence(text: string): string {
  const m = text.match(/^.*?[.!?](?=\s|$)/);
  return (m ? m[0] : text).trim();
}

const fmt = (w: string, suffix: string) => (w === 'ausgeglichen' || w === 'gewonnen' || w === 'verloren' ? w : `${w} ${suffix}`);

/** „Vorher ausgeglichen, danach klar schlechter für dich“ */
function winChange(before: number, after: number): string {
  const a = winWords(before);
  const b = winWords(after);
  return a === b ? `Die Stellung bleibt ${fmt(a, 'für dich')}` : `Vorher ${fmt(a, 'für dich')}, danach ${fmt(b, 'für dich')}`;
}

function winChangeFor(before: number, after: number, who: string): string {
  const suffix = who === 'du' ? 'für dich' : who === 'dein Gegner' ? 'für deinen Gegner' : `für ${who}`;
  const a = winWords(before);
  const b = winWords(after);
  return a === b ? `Die Stellung bleibt ${fmt(a, suffix)}` : `Vorher ${fmt(a, suffix)}, danach ${fmt(b, suffix)}`;
}

export type TryResult = 'right' | 'wrong';

/**
 * „Nochmal“: eigener Versuch in der Stellung vor dem Zug. Richtig ist der Engine-Zug, ein Mattzug oder jeder Zug mit höchstens
 * 3 Punkten weniger Gewinnchance als der beste (wie bei den Puzzles, ACCEPT_LOSS). before = gespeicherte Bewertung der Stellung,
 * evaluate = Engine-Bewertung der Stellung nach dem Versuch (gleiche Tiefe).
 */
export async function judgeTry(
  fenBefore: string,
  uci: string,
  best: string | undefined,
  before: Pick<PositionEval, 'cp' | 'mate'>,
  evaluate: (fen: string) => Promise<Pick<PositionEval, 'cp' | 'mate'>>,
): Promise<TryResult> {
  if (best && uci === best) return 'right';
  const chess = new Chess(fenBefore);
  const mover: Side = chess.turn() === 'w' ? 'white' : 'black';
  try {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return 'wrong';
  }
  if (chess.isCheckmate()) return 'right';
  const after = await evaluate(chess.fen());
  return isAcceptable(winFor(before, mover, fenBefore), winFor(after, mover, chess.fen()), false) ? 'right' : 'wrong';
}
