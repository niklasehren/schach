/**
 * Computer-Gegner mit einstellbarer Elo (Chess.com-Rapid-Skala, 200 bis zur Höchststärke).
 *
 * Unterhalb einer kalibrierten Grenze (CALIBRATION.ownMax) spielt eine eigene Abschwächung: Stockfish sucht mit geringer
 * Tiefe mehrere Kandidatenzüge (MultiPV); gewählt wird per Zufall, gewichtet nach dem Verlust an Gewinnchance
 * (je schwächer, desto „wärmer“ die Auswahl), und mit einer gewissen Wahrscheinlichkeit ein beliebiger legaler Zug
 * (Patzer wie bei Anfängern). Alle Einstellungen hängen an einem einzigen Regler q (0 = schwächster, 1 = stärkster),
 * damit die Stärke gleichmäßig steigt. Welches q zu welcher Elo gehört, misst scripts/calibrate (Ergebnis: calibration.json).
 * Darüber: Stockfishs eingebaute Elo-Begrenzung (UCI_Elo), ebenfalls über die Kalibrierung zugeordnet.
 */
import { Chess } from 'chess.js';
import type { Candidate, Engine } from './stockfish';
import { mateWinningChances, toPercent, winningChances } from '../analysis/rules';
import calibration from './calibration.json';

export type BotParams = {
  /** Suchtiefe der Kandidatensuche; Bruchteil = Wahrscheinlichkeit für die nächsthöhere Tiefe (stufenlos im Mittel) */
  depth: number;
  /** Anzahl Kandidatenzüge */
  multipv: number;
  /** „Temperatur“ in Prozentpunkten Gewinnchance: wie stark schlechtere Kandidaten noch gewählt werden */
  temperature: number;
  /** Wahrscheinlichkeit, einen beliebigen legalen Zug zu spielen */
  blunder: number;
};

/** Einstellungen der eigenen Abschwächung aus dem Regler q (0 … 1), alle stetig und gleichläufig */
export function botParams(q: number): BotParams {
  const x = Math.max(0, Math.min(1, q));
  return {
    depth: 1 + x * 11,
    multipv: 8,
    temperature: 1 + 40 * (1 - x) ** 2,
    blunder: 0.3 * (1 - x) ** 2.5,
  };
}

export type Calibration = {
  /** Gemessen am … (Bericht in PLAN.md) */
  measured: string | null;
  /** Elo → q der eigenen Abschwächung (aufsteigend) */
  own: [elo: number, q: number][];
  /** Bis hierher (ausschließlich) spielt die eigene Abschwächung */
  ownMax: number;
  /** Elo → UCI_Elo von Stockfish (aufsteigend), ab ownMax */
  stockfish: [elo: number, uciElo: number][];
};

export const CALIBRATION = calibration as Calibration;

export type BotSetting = { kind: 'own'; q: number } | { kind: 'stockfish'; uciElo: number };

function lerp(x: number, pts: [number, number][]): number {
  if (x <= pts[0][0]) return pts[0][1];
  if (x >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  const i = pts.findIndex((p) => p[0] >= x);
  const [a, b] = [pts[i - 1], pts[i]];
  return a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
}

/** Wie der Bot bei dieser Elo spielt */
export function botSetting(elo: number, cal: Calibration = CALIBRATION): BotSetting {
  if (elo < cal.ownMax) return { kind: 'own', q: lerp(elo, cal.own) };
  return { kind: 'stockfish', uciElo: Math.round(lerp(elo, cal.stockfish)) };
}

/** UCI-Einstellungen für die Spiel-Engine */
export function botOptions(s: BotSetting): Record<string, string | number | boolean> {
  return s.kind === 'stockfish'
    ? { 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: s.uciElo, MultiPV: 1 }
    : { UCI_LimitStrength: false, 'Skill Level': 20, MultiPV: 1 };
}

/** Gewinnchance 0–100 aus Sicht der Seite am Zug */
export function candidateWin(c: Pick<Candidate, 'cp' | 'mate'>): number {
  if (c.mate !== undefined) return c.mate === 0 ? 0 : toPercent(mateWinningChances(c.mate));
  return toPercent(winningChances(c.cp ?? 0));
}

/**
 * Zugwahl der eigenen Abschwächung (rein rechnerisch, für Tests mit festem Zufall):
 * mit Wahrscheinlichkeit p.blunder ein beliebiger legaler Zug, sonst ein Kandidat mit Gewicht e^(−Verlust/Temperatur).
 */
export function pickMove(candidates: Candidate[], legal: string[], p: BotParams, rng: () => number): string {
  if (legal.length === 0) throw new Error('Kein legaler Zug');
  if (candidates.length === 0 || rng() < p.blunder) return legal[Math.floor(rng() * legal.length)];
  const wins = candidates.map(candidateWin);
  const best = Math.max(...wins);
  const weights = wins.map((w) => Math.exp(-(best - w) / p.temperature));
  let r = rng() * weights.reduce((s, w) => s + w, 0);
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i].uci;
  }
  return candidates[candidates.length - 1].uci;
}

/** Ganze Suchtiefe aus einer stufenlosen: 5,3 → in 30 % der Züge 6, sonst 5 */
export const searchDepth = (depth: number, rng: () => number) => Math.floor(depth) + (rng() < depth - Math.floor(depth) ? 1 : 0);

export const legalUci = (fen: string) => new Chess(fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''));

/** Bedenkzeit von Stockfish mit Elo-Begrenzung (wie bisher) */
export const STOCKFISH_MOVETIME = 500;

/** Nächster Zug des Bots. Die Engine-Optionen (botOptions) müssen vorher gesetzt sein. */
export async function botMove(engine: Engine, fen: string, s: BotSetting, rng: () => number = Math.random): Promise<string> {
  if (s.kind === 'stockfish') return engine.bestMove(fen, STOCKFISH_MOVETIME);
  const p = botParams(s.q);
  const candidates = await engine.candidates(fen, searchDepth(p.depth, rng), p.multipv);
  return pickMove(candidates, legalUci(fen), p, rng);
}
