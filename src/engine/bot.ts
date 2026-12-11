/**
 * Computer-Gegner mit einstellbarer Elo (Chess.com-Rapid-Skala, 200 bis zur Höchststärke).
 *
 * Unterhalb einer kalibrierten Grenze (CALIBRATION.ownMax) spielt eine eigene Abschwächung mit menschlichen Fehlern
 * (Block F, statt zufälliger legaler Züge): Stockfish sucht mehrere Kandidatenzüge (MultiPV) mit geringer Tiefe; je Zug
 * entscheidet der Zufall, wie der Bot „denkt“:
 * - Drohung übersehen: Hat der letzte Zug des Gegners eine Figur des Bots neu angegriffen, spielt er mit Wahrscheinlichkeit
 *   threatBlind den Zug, den er vor dem Gegnerzug gewählt hätte (gleiche Stellung, er selbst am Zug).
 * - Hoffnungsschach: mit Wahrscheinlichkeit hope bewertet er alle Züge so, als dürfte der Gegner nicht antworten
 *   (Stellung nach dem Zug, wieder er am Zug, Tiefe 1): Er sieht seine eigene Drohung, nicht das Schlagen durch den Gegner.
 * - Zu kurz gerechnet: mit Wahrscheinlichkeit short wählt er nach den Bewertungen der Tiefe 1–2 derselben Suche und übersieht
 *   so Gabeln, Fesselungen und eigene Kombinationen, die erst später wirken.
 * - sonst: Auswahl unter den Kandidaten mit Gewicht e^(−Verlust an Gewinnchance / Temperatur).
 * Alle Einstellungen hängen stetig an einem einzigen Regler q (0 = schwächster, 1 = stärkster). Welches q zu welcher Elo
 * gehört, misst scripts/calibrate (Ergebnis: calibration.json). Darüber: Stockfishs eingebaute Elo-Begrenzung (UCI_Elo).
 */
import { Chess, type Square } from 'chess.js';
import type { Candidate, Engine } from './stockfish';
import { mateWinningChances, toPercent, winningChances } from '../analysis/rules';
import { threatened } from '../analysis/explain';
import calibration from './calibration.json';

export type BotParams = {
  /** Suchtiefe der Kandidatensuche; Bruchteil = Wahrscheinlichkeit für die nächsthöhere Tiefe (stufenlos im Mittel) */
  depth: number;
  /** Anzahl Kandidatenzüge */
  multipv: number;
  /** „Temperatur“ in Prozentpunkten Gewinnchance: wie stark schlechtere Kandidaten noch gewählt werden */
  temperature: number;
  /** Wahrscheinlichkeit, eine neue Drohung des Gegners zu übersehen */
  threatBlind: number;
  /** Wahrscheinlichkeit für Hoffnungsschach (Antwort des Gegners nicht bedacht) */
  hope: number;
  /** Wahrscheinlichkeit, nur 1–2 Halbzüge weit zu rechnen */
  short: number;
};

/** Form der Kurven über q (abgestimmt im Vorlauf der Kalibrierung, s. PLAN.md) */
export type BotShape = { temperature: number; threatBlind: number; threatExp: number; hope: number; hopeExp: number; short: number; shortExp: number };
export const BOT_SHAPE: BotShape = { temperature: 40, threatBlind: 0.15, threatExp: 1.5, hope: 0.3, hopeExp: 2, short: 0.6, shortExp: 1 };

/** Einstellungen der eigenen Abschwächung aus dem Regler q (0 … 1), alle stetig und gleichläufig */
export function botParams(q: number, shape: Partial<BotShape> = {}): BotParams {
  const f = { ...BOT_SHAPE, ...shape };
  const x = Math.max(0, Math.min(1, q));
  return {
    depth: 1 + x * 11,
    multipv: 8,
    temperature: 1 + f.temperature * (1 - x) ** 2,
    threatBlind: f.threatBlind * (1 - x) ** f.threatExp,
    hope: f.hope * (1 - x) ** f.hopeExp,
    short: f.short * (1 - x) ** f.shortExp,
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

/** shape nur für die Abstimmung in scripts/calibrate; die App nutzt BOT_SHAPE */
export type BotSetting = { kind: 'own'; q: number; shape?: Partial<BotShape> } | { kind: 'stockfish'; uciElo: number };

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

/** Auswahl unter Kandidaten mit Gewicht e^(−Verlust/Temperatur) (rein rechnerisch, für Tests mit festem Zufall) */
export function pickMove(candidates: Pick<Candidate, 'uci' | 'cp' | 'mate'>[], temperature: number, rng: () => number): string {
  if (candidates.length === 0) throw new Error('Keine Kandidaten');
  const wins = candidates.map(candidateWin);
  const best = Math.max(...wins);
  const weights = wins.map((w) => Math.exp(-(best - w) / temperature));
  let r = rng() * weights.reduce((s, w) => s + w, 0);
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i].uci;
  }
  return candidates[candidates.length - 1].uci;
}

export type BotMode = 'normal' | 'short' | 'threat' | 'hope';

/** Wie der Bot diesen Zug „denkt“ (newThreat: der letzte Gegnerzug hat eine Figur des Bots neu angegriffen) */
export function chooseMode(p: BotParams, newThreat: boolean, rng: () => number): BotMode {
  if (newThreat && rng() < p.threatBlind) return 'threat';
  const r = rng();
  if (r < p.hope) return 'hope';
  if (r < p.hope + p.short) return 'short';
  return 'normal';
}

/** Ganze Suchtiefe aus einer stufenlosen: 5,3 → in 30 % der Züge 6, sonst 5 */
export const searchDepth = (depth: number, rng: () => number) => Math.floor(depth) + (rng() < depth - Math.floor(depth) ? 1 : 0);

export const legalUci = (fen: string) => new Chess(fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''));

const key = (t: { square: Square; type: string }) => `${t.type}${t.square}`;

/** Hat der Zug, der von prevFen nach fen führte, eine Figur der Seite am Zug neu bedroht (angegriffen und ungedeckt oder von einer billigeren Figur)? */
export function newThreat(prevFen: string, fen: string): boolean {
  const now = new Chess(fen);
  const me = now.turn();
  const before = new Set(threatened(new Chess(prevFen), me).map(key));
  return threatened(now, me).some((t) => !before.has(key(t)));
}

/** Dieselbe Stellung mit der anderen Seite am Zug (ohne en passant); null, wenn die Seite, die dann nicht zieht, im Schach stünde */
export function withSideToMove(fen: string, side: 'w' | 'b'): string | null {
  const parts = fen.split(' ');
  parts[1] = side;
  parts[3] = '-';
  const flipped = parts.join(' ');
  try {
    const c = new Chess(flipped);
    const other = side === 'w' ? 'b' : 'w';
    const king = c.board().flat().find((p) => p && p.type === 'k' && p.color === other);
    if (!king || c.isAttacked(king.square, side)) return null;
    return flipped;
  } catch {
    return null;
  }
}

/** Bedenkzeit von Stockfish mit Elo-Begrenzung (wie bisher) */
export const STOCKFISH_MOVETIME = 500;

/** Letzter Zug des Gegners: Stellung davor und Zug (für „Drohung übersehen“) */
export type PrevMove = { fen: string; uci: string };

/** Nächster Zug des Bots. Die Engine-Optionen (botOptions) müssen vorher gesetzt sein. */
export async function botMove(engine: Engine, fen: string, s: BotSetting, rng: () => number = Math.random, prev?: PrevMove): Promise<string> {
  if (s.kind === 'stockfish') return engine.bestMove(fen, STOCKFISH_MOVETIME);
  const p = botParams(s.q, s.shape);
  const chess = new Chess(fen);
  const me = chess.turn();
  const legal = legalUci(fen);
  if (legal.length === 0) throw new Error('Kein legaler Zug');
  const mode = chooseMode(p, !!prev && !chess.inCheck() && newThreat(prev.fen, fen), rng);

  if (mode === 'threat' && prev) {
    // Plant weiter, als hätte der Gegner nicht gezogen
    const blind = withSideToMove(prev.fen, me);
    if (blind) {
      const planned = (await engine.candidates(blind, searchDepth(p.depth, rng), p.multipv)).filter((c) => legal.includes(c.uci));
      if (planned.length) return pickMove(planned, p.temperature, rng);
    }
  }
  if (mode === 'hope' && !chess.inCheck()) {
    const hoped = await hopeCandidates(engine, fen, me);
    if (hoped.length) return pickMove(hoped, p.temperature, rng);
  }
  const byDepth = await engine.candidatesByDepth(fen, searchDepth(p.depth, rng), p.multipv);
  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  let candidates = byDepth.get(depths[depths.length - 1]) ?? [];
  if (mode === 'short') candidates = byDepth.get(rng() < 0.5 ? 1 : 2) ?? candidates;
  if (candidates.length === 0) return legal[0];
  return pickMove(candidates, p.temperature, rng);
}

/**
 * Hoffnungsschach: jeder legale Zug bewertet, als dürfte der Gegner nicht antworten (Stellung nach dem Zug, wieder ich am Zug,
 * Tiefe 1). Züge mit Schach: normale Bewertung (der Gegner muss antworten); Matt: sofort.
 */
async function hopeCandidates(engine: Engine, fen: string, me: 'w' | 'b'): Promise<Pick<Candidate, 'uci' | 'cp' | 'mate'>[]> {
  const out: Pick<Candidate, 'uci' | 'cp' | 'mate'>[] = [];
  const sign = me === 'w' ? 1 : -1;
  for (const m of new Chess(fen).moves({ verbose: true })) {
    const uci = m.from + m.to + (m.promotion ?? '');
    const after = new Chess(m.after);
    if (after.isCheckmate()) return [{ uci, mate: 1 }];
    const pos = after.inCheck() ? m.after : withSideToMove(m.after, me);
    if (!pos) continue;
    const ev = await engine.evaluate(pos, { depth: 1 });
    out.push({ uci, cp: ev.cp !== undefined ? sign * ev.cp : undefined, mate: ev.mate !== undefined ? sign * ev.mate : undefined });
  }
  return out;
}
