/**
 * Spielstärke aus den letzten analysierten Partien: Die mittlere Genauigkeit wird mit der Genauigkeit verglichen, die
 * Menschen einer bestimmten Chess.com-Wertung (Rapid) im Schnitt erreichen. Kurve aus 1280 Lichess-Partien, gemessen wie
 * die Analyse der App (scripts/calibrate/strength-fit.mjs → strengthCurve.json).
 * Intern zählt die Genauigkeit nach der Lichess-Formel (lichessGameAccuracy), weil sie die Stufen deutlicher trennt
 * (Gegenprobe: bei 20 Partien ±385 statt ±455 Elo); angezeigt wird die an Chess.com angeglichene (Entscheidung 10.12.2026).
 * Eine einzelne Partie sagt dafür zu wenig (Lichess-Genauigkeit streut je Partie um rund ±13 Punkte ≈ ±1500 Elo); deshalb erst
 * ab 10 Partien, mit Angabe der Ungenauigkeit (eine Standardabweichung: in etwa 2 von 3 Fällen liegt der Wert im Bereich).
 */
import type { AnalysisRecord, GameRecord } from '../db/schema';
import { gameAccuracy, lichessGameAccuracy } from './accuracy';
import CURVE from './strengthCurve.json';

export const STRENGTH_MIN_GAMES = 10;
export const STRENGTH_MAX_GAMES = 20;
/** Nur Partien mit mindestens so vielen eigenen Zügen (wie bei der Kalibrierung) */
export const STRENGTH_MIN_MOVES = 10;

export type Curve = { a: number; b: number; sysElo: number; gameSd: number; min: number; max: number };

export type StrengthEstimate = {
  elo: number;
  /** Ungenauigkeit (eine Standardabweichung, in Elo) */
  plusMinus: number;
  low: number;
  high: number;
  /** Schätzung liegt unter/über dem gemessenen Bereich (dann nur „unter …“/„über …“ angeben) */
  outside: 'below' | 'above' | null;
  games: number;
  meanAccuracy: number;
};

const round = (x: number, step: number) => Math.round(x / step) * step;

/** Schätzung aus den Genauigkeiten (0–100, Lichess-Formel) der letzten Partien; null bei weniger als 10 */
export function estimateStrength(accuracies: number[], curve: Curve = CURVE): StrengthEstimate | null {
  const n = accuracies.length;
  if (n < STRENGTH_MIN_GAMES) return null;
  const mean = accuracies.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(accuracies.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1));
  const elo = (mean - curve.a) / curve.b;
  const statistical = sd / Math.sqrt(n) / curve.b;
  const plusMinus = round(Math.sqrt(statistical ** 2 + curve.sysElo ** 2), 10);
  const shown = round(elo, 10);
  return {
    elo: shown,
    plusMinus,
    low: Math.max(0, shown - plusMinus),
    high: shown + plusMinus,
    outside: elo < curve.min ? 'below' : elo > curve.max ? 'above' : null,
    games: n,
    meanAccuracy: Math.round(mean * 10) / 10,
  };
}

/** Meine Genauigkeit in einer analysierten Partie; null ohne eigene Seite oder bei zu kurzer Partie */
export function myAccuracy(game: Pick<GameRecord, 'myColor'>, analysis: AnalysisRecord): number | null {
  const side = game.myColor;
  if (!side || analysis.status !== 'done' || !analysis.sides) return null;
  if (analysis.sides[side].length < STRENGTH_MIN_MOVES) return null;
  const acc = analysis.accuracy?.[side] ?? gameAccuracy(analysis.evals)?.[side] ?? null;
  return acc;
}

/** Meine Genauigkeit nach der Lichess-Formel (nur für die Schätzung); null wie bei myAccuracy oder ohne vollständige Bewertungen */
export function myStrengthAccuracy(game: Pick<GameRecord, 'myColor'>, analysis: AnalysisRecord): number | null {
  if (myAccuracy(game, analysis) === null) return null;
  return lichessGameAccuracy(analysis.evals)?.[game.myColor!] ?? null;
}

/** Meine letzten (bis zu 20) analysierten Partien – alle Quellen und Konten –, neueste zuerst; accuracy = angezeigt, strength = Lichess-Formel */
export function recentAccuracies(games: GameRecord[], analyses: Map<string, AnalysisRecord>): { game: GameRecord; accuracy: number; strength: number }[] {
  const out: { game: GameRecord; accuracy: number; strength: number }[] = [];
  for (const g of [...games].sort((x, y) => y.date - x.date)) {
    const a = analyses.get(g.id);
    const acc = a ? myAccuracy(g, a) : null;
    const strength = a ? myStrengthAccuracy(g, a) : null;
    if (acc !== null && strength !== null) out.push({ game: g, accuracy: acc, strength });
    if (out.length === STRENGTH_MAX_GAMES) break;
  }
  return out;
}
