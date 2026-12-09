/**
 * Zweitbester Zug für „Sehr gut“ (einziger guter Zug): Für jeden Zug, bei dem der Engine-Zug gespielt wurde, rechnet
 * Stockfish die Stellung davor mit zwei Varianten (MultiPV 2) nach. Abstand = Gewinnchance (Prozentpunkte, Sicht des
 * Ziehenden) des gespielten Zugs minus der des besten anderen Zugs. Läuft nach der Hauptanalyse, für ältere Analysen
 * im Hintergrund, wenn sonst nichts zu tun ist.
 */
import { Chess } from 'chess.js';
import type { Engine } from '../engine/stockfish';
import type { AnalysisRecord } from '../db/schema';
import { mateWinningChances, toPercent, winningChances } from './rules';

/** Stellungen, die nachgerechnet werden: Engine-Zug gespielt, nicht im Buch, mehr als ein legaler Zug */
export function alternativePlies(analysis: AnalysisRecord, fens: string[]): number[] {
  if (!analysis.sides) return [];
  const book = analysis.opening?.bookPlies ?? 0;
  return [...analysis.sides.white, ...analysis.sides.black]
    .filter((m) => m.ply > book && !!m.best && m.uci === m.best && new Chess(fens[m.ply - 1]).moves().length > 1)
    .map((m) => m.ply)
    .sort((a, b) => a - b);
}

const win = (c: { cp?: number; mate?: number }) =>
  c.mate !== undefined ? (c.mate === 0 ? 0 : toPercent(mateWinningChances(c.mate))) : toPercent(winningChances(c.cp ?? 0));

/** Abstand des gespielten Zugs zum besten anderen; null, wenn die Engine keinen zweiten Zug liefert */
export function gapOf(candidates: { uci: string; cp?: number; mate?: number }[], played: string): number | null {
  const mine = candidates.find((c) => c.uci === played);
  const others = candidates.filter((c) => c.uci !== played);
  if (!mine || others.length === 0) return null;
  return Math.round((win(mine) - Math.max(...others.map(win))) * 10) / 10;
}

/**
 * Abstände für alle nötigen Halbzüge; null zurück, wenn shouldStop() zwischendurch true wird (dann später erneut).
 */
export async function computeAlternatives(
  analysis: AnalysisRecord,
  fens: string[],
  engine: Engine,
  shouldStop: () => boolean = () => false,
): Promise<Record<number, number | null> | null> {
  const depth = 'depth' in analysis.limit ? analysis.limit.depth : 14;
  const byPly = new Map([...(analysis.sides?.white ?? []), ...(analysis.sides?.black ?? [])].map((m) => [m.ply, m]));
  const out: Record<number, number | null> = {};
  for (const ply of alternativePlies(analysis, fens)) {
    if (shouldStop()) return null;
    const candidates = await engine.candidates(fens[ply - 1], depth, 2);
    out[ply] = gapOf(candidates, byPly.get(ply)!.uci);
  }
  return out;
}
