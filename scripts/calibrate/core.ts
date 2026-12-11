/**
 * Kalibrierung der Bot-Stärke: Partien messen (Menschen und Bots mit derselben Methode) und Bot-Partien spielen.
 * Wird von scripts/calibrate/worker.mjs über Vite geladen, damit dieselben Module wie in der App rechnen.
 */
import { Chess } from 'chess.js';
import { nodeEngine } from '../../tests/unit/nodeEngine';
import { botMove, botOptions, type BotSetting } from '../../src/engine/bot';
import { gameAccuracy, lichessGameAccuracy } from '../../src/stats/accuracy';
import { judge, pov } from '../../src/analysis/rules';
import { explain } from '../../src/analysis/explain';
import { errorTypeOf } from '../../src/analysis/errorTypes';
import type { Engine } from '../../src/engine/stockfish';
import type { PositionEval, Side } from '../../src/db/schema';

/** Bewertungstiefe für alle Messungen (Menschen wie Bots) */
/** Messtiefe; CALIB_EVAL_DEPTH=16 und CALIB_FULL=1 messen wie die Partie-Analyse der App (Phase „strength“) */
export const EVAL_DEPTH = Number(process.env.CALIB_EVAL_DEPTH ?? 12);
const FULL_GAME = process.env.CALIB_FULL === '1';
/** Ab hier gilt eine Partie als entschieden; danach wird nicht mehr gezählt (Menschen geben auf, Bots spielen weiter) */
export const DECIDED_CP = 1000;
const MAX_PLIES = 240;

const ANALYSIS_OPTIONS = { UCI_LimitStrength: false, 'Skill Level': 20, MultiPV: 1 };

/** types: Fehlerarten der Fehler und Patzer (wie die Statistik der App: errorTypeOf aus explain) */
/** accuracy: angezeigte Genauigkeit; lichessAccuracy: Lichess-Formel, für Kalibrierung und Spielstärke (trennt die Stufen deutlicher) */
export type SideStats = { moves: number; accuracy: number | null; lichessAccuracy: number | null; inaccuracies: number; mistakes: number; blunders: number; types: Record<string, number> };
export type GameStats = { white: SideStats; black: SideStats; plies: number; counted: number };

let engine: Engine | null = null;
let configured = '';
function getEngine(): Engine {
  engine ??= nodeEngine();
  return engine;
}
async function configure(opts: Record<string, string | number | boolean>) {
  const key = JSON.stringify(opts);
  if (key === configured) return;
  await getEngine().setOptions(opts);
  configured = key;
}

function terminal(fen: string): PositionEval | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { mate: 0, depth: 0 };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { cp: 0, depth: 0 };
  return null;
}

const decided = (e: PositionEval) => e.mate !== undefined || Math.abs(e.cp ?? 0) >= DECIDED_CP;

/** Misst eine Partie (Stellungen ab der Grundstellung): Genauigkeit und Fehlerklassen je Seite bis zur Entscheidung */
export async function measure(fens: string[]): Promise<GameStats> {
  await configure(ANALYSIS_OPTIONS);
  await getEngine().newGame();
  const evals: PositionEval[] = [];
  for (const fen of fens) {
    const e = terminal(fen) ?? (await getEngine().evaluate(fen, { depth: EVAL_DEPTH }));
    evals.push(e);
    if (!FULL_GAME && decided(e)) break;
  }
  const side = (): SideStats => ({ moves: 0, accuracy: null, lichessAccuracy: null, inaccuracies: 0, mistakes: 0, blunders: 0, types: {} });
  const stats = { white: side(), black: side() };
  for (let i = 0; i + 1 < evals.length; i++) {
    const mover: Side = i % 2 === 0 ? 'white' : 'black';
    const j = judge(pov(evals[i], mover), pov(evals[i + 1], mover));
    const s = stats[mover];
    s.moves++;
    if (j?.class === 'inaccuracy') s.inaccuracies++;
    if (j?.class === 'mistake') s.mistakes++;
    if (j?.class === 'blunder') s.blunders++;
    if (j?.class === 'mistake' || j?.class === 'blunder') {
      const t = errorTypeAt(fens, evals, i, mover);
      s.types[t] = (s.types[t] ?? 0) + 1;
    }
  }
  const acc = gameAccuracy(evals);
  stats.white.accuracy = acc?.white ?? null;
  stats.black.accuracy = acc?.black ?? null;
  const lichess = lichessGameAccuracy(evals);
  stats.white.lichessAccuracy = lichess?.white ?? null;
  stats.black.lichessAccuracy = lichess?.black ?? null;
  return { ...stats, plies: fens.length - 1, counted: evals.length - 1 };
}

/** Fehlerart des Zugs von Stellung i nach i + 1, wie withErrorTypes in der App */
function errorTypeAt(fens: string[], evals: PositionEval[], i: number, mover: Side): string {
  try {
    const played = new Chess(fens[i]).moves({ verbose: true }).find((m) => m.after === fens[i + 1]);
    if (!played) return 'other';
    const last = i > 0 ? new Chess(fens[i - 1]).moves({ verbose: true }).find((m) => m.after === fens[i]) : undefined;
    const e = explain({
      fenBefore: fens[i],
      played: played.from + played.to + (played.promotion ?? ''),
      bestPv: evals[i].pv ?? [],
      replyPv: evals[i + 1].pv ?? [],
      before: pov(evals[i], mover),
      after: pov(evals[i + 1], mover),
      lastMove: last ? { fen: fens[i - 1], uci: last.from + last.to + (last.promotion ?? '') } : undefined,
    });
    return errorTypeOf(e.played.map((x) => x.rule));
  } catch {
    return 'other';
  }
}

/** SAN-Züge → Stellungen */
export function fensFromSan(moves: string[]): string[] {
  const c = new Chess();
  const fens = [c.fen()];
  for (const m of moves) {
    try {
      c.move(m);
    } catch {
      break;
    }
    fens.push(c.fen());
  }
  return fens;
}

/** Fester Zufall pro Partie (mulberry32), damit Läufe wiederholbar sind */
export function rngFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type PlayedGame = { fens: string[]; result: 1 | 0.5 | 0; reason: string };

/**
 * Bot gegen Bot. Ergebnis aus Sicht von Weiß. Alle 10 Halbzüge kurze Bewertung (Tiefe 10):
 * zweimal hintereinander ≥ 10 Bauern Vorteil → gewonnen gewertet (wie Aufgabe), nach 240 Halbzügen remis.
 */
export async function play(white: BotSetting, black: BotSetting, seed: number): Promise<PlayedGame> {
  const rng = rngFrom(seed);
  const chess = new Chess();
  const fens = [chess.fen()];
  await configure(ANALYSIS_OPTIONS);
  await getEngine().newGame();
  let strike: { side: number; n: number } = { side: 0, n: 0 };
  while (!chess.isGameOver() && fens.length - 1 < MAX_PLIES) {
    const s = chess.turn() === 'w' ? white : black;
    await configure(botOptions(s));
    const last = chess.history({ verbose: true }).at(-1);
    const prev = last ? { fen: last.before, uci: last.from + last.to + (last.promotion ?? '') } : undefined;
    const uci = await botMove(getEngine(), chess.fen(), s, rng, prev);
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    fens.push(chess.fen());
    if ((fens.length - 1) % 10 === 0 && !chess.isGameOver()) {
      await configure(ANALYSIS_OPTIONS);
      const e = await getEngine().evaluate(chess.fen(), { depth: 10 });
      const sign = e.mate !== undefined ? Math.sign(e.mate) : Math.abs(e.cp ?? 0) >= DECIDED_CP ? Math.sign(e.cp!) : 0;
      strike = sign !== 0 && sign === strike.side ? { side: sign, n: strike.n + 1 } : { side: sign, n: sign ? 1 : 0 };
      if (strike.n >= 2) return { fens, result: sign > 0 ? 1 : 0, reason: 'adjudicated' };
    }
  }
  if (chess.isCheckmate()) return { fens, result: chess.turn() === 'w' ? 0 : 1, reason: 'checkmate' };
  return { fens, result: 0.5, reason: chess.isGameOver() ? 'draw' : 'maxPlies' };
}
