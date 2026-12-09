import { describe, expect, it } from 'vitest';
import { botOptions, botParams, botSetting, candidateWin, legalUci, pickMove, searchDepth, type Calibration } from '../../src/engine/bot';
import { parseCandidate } from '../../src/engine/stockfish';
import { chesscomToLichess, lichessToChesscom } from '../../src/engine/ratingScale';
import { migrateSetup } from '../../src/chess/session';
import { nodeEngine } from './nodeEngine';

const cal: Calibration = { measured: 'Test', own: [[200, 0], [1000, 0.5], [1800, 1]], ownMax: 1800, stockfish: [[1800, 1320], [3190, 3190]] };

describe('Bot: Einstellungen aus der Elo', () => {
  it('eigene Abschwächung unter ownMax (q stetig steigend), darüber Stockfish mit UCI_Elo', () => {
    expect(botSetting(200, cal)).toEqual({ kind: 'own', q: 0 });
    expect(botSetting(600, cal)).toEqual({ kind: 'own', q: 0.25 });
    expect(botSetting(1750, cal).kind).toBe('own');
    expect(botSetting(1800, cal)).toEqual({ kind: 'stockfish', uciElo: 1320 });
    expect(botSetting(3190, cal)).toEqual({ kind: 'stockfish', uciElo: 3190 });
    expect(botOptions({ kind: 'stockfish', uciElo: 1500 })).toMatchObject({ UCI_LimitStrength: true, UCI_Elo: 1500, MultiPV: 1 });
    expect(botOptions({ kind: 'own', q: 0.3 })).toMatchObject({ UCI_LimitStrength: false, MultiPV: 1 });
  });

  it('mit steigendem q: tiefer, weniger Zufall, weniger Patzer', () => {
    const qs = [0, 0.25, 0.5, 0.75, 1].map(botParams);
    for (let i = 1; i < qs.length; i++) {
      expect(qs[i].depth).toBeGreaterThanOrEqual(qs[i - 1].depth);
      expect(qs[i].temperature).toBeLessThan(qs[i - 1].temperature);
      expect(qs[i].blunder).toBeLessThanOrEqual(qs[i - 1].blunder);
    }
    expect(qs[4].blunder).toBe(0);
    expect(qs[0].depth).toBe(1);
    expect(qs[4].depth).toBe(12);
  });

  it('stufenlose Suchtiefe: 5,25 → im Mittel 5,25 (5 oder 6)', () => {
    let n = 7;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    const depths = Array.from({ length: 4000 }, () => searchDepth(5.25, rng));
    expect(new Set(depths)).toEqual(new Set([5, 6]));
    expect(depths.reduce((a, b) => a + b, 0) / depths.length).toBeCloseTo(5.25, 1);
    expect(searchDepth(4, () => 0)).toBe(4);
  });
});

describe('Bot: Zugwahl', () => {
  const cands = [
    { rank: 1, uci: 'e2e4', cp: 30, depth: 5 },
    { rank: 2, uci: 'd2d4', cp: 20, depth: 5 },
    { rank: 3, uci: 'g2g4', cp: -400, depth: 5 },
  ];
  const legal = ['e2e4', 'd2d4', 'g2g4', 'a2a3'];

  it('ohne Patzer und kalt: fast immer der beste Zug', () => {
    const p = { depth: 10, multipv: 8, temperature: 0.5, blunder: 0 };
    let n = 0;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    const picks = Array.from({ length: 200 }, () => pickMove(cands, legal, p, rng));
    expect(picks.filter((m) => m === 'e2e4').length).toBeGreaterThan(160);
    expect(picks).not.toContain('g2g4');
  });

  it('Patzer-Wahrscheinlichkeit 1: beliebiger legaler Zug; warm: schlechte Kandidaten kommen vor', () => {
    expect(pickMove(cands, legal, { depth: 1, multipv: 8, temperature: 1, blunder: 1 }, () => 0.99)).toBe('a2a3');
    let n = 0;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    const warm = Array.from({ length: 400 }, () => pickMove(cands, legal, { depth: 1, multipv: 8, temperature: 40, blunder: 0 }, rng));
    expect(warm).toContain('g2g4');
  });

  it('Gewinnchance der Kandidaten: Matt für mich 100 % nahe, gegen mich nahe 0', () => {
    expect(candidateWin({ cp: 0 })).toBeCloseTo(50);
    expect(candidateWin({ mate: 1 })).toBeGreaterThan(99);
    expect(candidateWin({ mate: -1 })).toBeLessThan(1);
    expect(legalUci('7k/8/8/8/8/8/8/K7 w - - 0 1').sort()).toEqual(['a1a2', 'a1b1', 'a1b2']);
  });

  it('liest MultiPV-Zeilen', () => {
    expect(parseCandidate('info depth 6 seldepth 8 multipv 3 score cp -25 nodes 900 nps 1 pv g1f3 d7d5')).toEqual({ rank: 3, uci: 'g1f3', cp: -25, depth: 6 });
    expect(parseCandidate('info depth 6 multipv 1 score mate 2 pv d1h5 g8f6')).toEqual({ rank: 1, uci: 'd1h5', mate: 2, depth: 6 });
    expect(parseCandidate('info depth 6 multipv 1 score cp 10 lowerbound pv e2e4')).toBeNull();
  });

  it('echte Engine: mehrere Kandidaten, danach wieder MultiPV 1', async () => {
    const engine = nodeEngine();
    const list = await engine.candidates('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 6);
    expect(list).toHaveLength(6);
    expect(list.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    const ev = await engine.evaluate('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { depth: 4 });
    expect(ev.best).toBeTruthy();
  }, 30000);
});

describe('Skalen und alte Einstellungen', () => {
  it('Chess.com-Rapid ↔ Lichess-Rapid (ChessGoals, Juli 2026), außerhalb der Tabelle fortgesetzt', () => {
    expect(chesscomToLichess(1500)).toBe(1795);
    expect(lichessToChesscom(1795)).toBe(1500);
    expect(chesscomToLichess(200)).toBeGreaterThan(700);
    expect(chesscomToLichess(200)).toBeLessThan(1000);
    expect(lichessToChesscom(chesscomToLichess(400))).toBeCloseTo(400);
  });

  it('gespeicherte Stufe (Index) wird zur Elo', () => {
    expect(migrateSetup({ strengthIndex: 0 }).elo).toBe(400);
    expect(migrateSetup({ strengthIndex: 6 }).elo).toBe(1500);
    expect(migrateSetup({ strengthIndex: 16 }).elo).toBe(3000);
    expect(migrateSetup({ elo: 777 }).elo).toBe(800);
    expect(migrateSetup({}).elo).toBe(800);
    expect('strengthIndex' in migrateSetup({ strengthIndex: 3 })).toBe(false);
  });
});
