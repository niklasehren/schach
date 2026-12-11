import { describe, expect, it } from 'vitest';
import { botMove, botOptions, botParams, botSetting, candidateWin, chooseMode, legalUci, newThreat, pickMove, searchDepth, withSideToMove, type BotSetting, type Calibration } from '../../src/engine/bot';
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

  it('mit steigendem q: tiefer, weniger Zufall, seltener menschliche Fehler; bei q = 1 keine', () => {
    const qs = [0, 0.25, 0.5, 0.75, 1].map((q) => botParams(q));
    for (let i = 1; i < qs.length; i++) {
      expect(qs[i].depth).toBeGreaterThanOrEqual(qs[i - 1].depth);
      expect(qs[i].temperature).toBeLessThan(qs[i - 1].temperature);
      expect(qs[i].threatBlind).toBeLessThan(qs[i - 1].threatBlind);
      expect(qs[i].hope).toBeLessThan(qs[i - 1].hope);
      expect(qs[i].short).toBeLessThan(qs[i - 1].short);
    }
    expect(qs[4]).toMatchObject({ threatBlind: 0, hope: 0, short: 0, temperature: 1 });
    expect(qs[0].depth).toBe(1);
    expect(qs[4].depth).toBe(12);
    // Kein „beliebiger legaler Zug“ mehr
    expect('blunder' in qs[0]).toBe(false);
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

  it('kalt: fast immer der beste Kandidat; warm: schlechte Kandidaten kommen vor; nie ein Zug außerhalb der Kandidaten', () => {
    let n = 0;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    const cold = Array.from({ length: 200 }, () => pickMove(cands, 0.5, rng));
    expect(cold.filter((m) => m === 'e2e4').length).toBeGreaterThan(160);
    expect(cold).not.toContain('g2g4');
    const warm = Array.from({ length: 400 }, () => pickMove(cands, 40, rng));
    expect(warm).toContain('g2g4');
    expect([...cold, ...warm].every((m) => cands.some((c) => c.uci === m))).toBe(true);
    expect(legal).toContain('a2a3');
  });

  it('Art des Denkens: Drohung übersehen nur, wenn es eine neue Drohung gibt; sonst Hoffnungsschach / zu kurz / normal nach Wahrscheinlichkeit', () => {
    const p = { ...botParams(0.5), threatBlind: 1, hope: 0.2, short: 0.3 };
    expect(chooseMode(p, true, () => 0.5)).toBe('threat');
    expect(chooseMode(p, false, () => 0.1)).toBe('hope');
    expect(chooseMode(p, false, () => 0.4)).toBe('short');
    expect(chooseMode(p, false, () => 0.6)).toBe('normal');
    expect(chooseMode({ ...p, threatBlind: 0 }, true, () => 0.9)).toBe('normal');
  });

  it('neue Drohung erkennen; Seite am Zug tauschen nur, wenn der Gegner dann nicht im Schach stünde', () => {
    // 4. a3 greift den ungedeckten Läufer b4 an
    expect(newThreat('rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4', 'rnbqk2r/pppp1ppp/4pn2/8/1bPP4/P1N5/1P2PPPP/R1BQKBNR b KQkq - 0 4')).toBe(true);
    // 1. e4 e5: nichts bedroht
    expect(newThreat('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')).toBe(false);
    expect(withSideToMove('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2', 'b')).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2');
    // Weiß steht im Schach (Lb4+): Schwarz darf nicht noch einmal ziehen
    expect(withSideToMove('rnbqk1nr/pppp1ppp/4p3/8/1bPP4/8/PP2PPPP/RNBQKBNR w KQkq - 1 3', 'b')).toBeNull();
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

  it('echte Engine: Drohung übersehen lässt den angegriffenen Läufer stehen, sonst wird er gerettet', async () => {
    const engine = nodeEngine();
    await engine.setOptions(botOptions({ kind: 'own', q: 0.5 }));
    let n = 11;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    const prev = { fen: 'rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4', uci: 'a2a3' };
    const fen = 'rnbqk2r/pppp1ppp/4pn2/8/1bPP4/P1N5/1P2PPPP/R1BQKBNR b KQkq - 0 4';
    const shape = { threatBlind: 1, threatExp: 0, hope: 0, short: 0, temperature: 0 };
    const blind: BotSetting = { kind: 'own', q: 0.5, shape };
    const seeing: BotSetting = { kind: 'own', q: 0.5, shape: { ...shape, threatBlind: 0 } };
    const blindMoves: string[] = [];
    const seeingMoves: string[] = [];
    for (let i = 0; i < 10; i++) {
      blindMoves.push(await botMove(engine, fen, blind, rng, prev));
      seeingMoves.push(await botMove(engine, fen, seeing, rng, prev));
    }
    expect(blindMoves.filter((m) => !m.startsWith('b4')).length).toBeGreaterThanOrEqual(6);
    expect(seeingMoves.every((m) => m.startsWith('b4'))).toBe(true);
  }, 60000);

  it('echte Engine: Hoffnungsschach schlägt einen gedeckten Bauern mit dem Springer (Sxe5? Sxe5), normal nie', async () => {
    const engine = nodeEngine();
    await engine.setOptions(botOptions({ kind: 'own', q: 0.5 }));
    let n = 5;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    // 1. e4 e5 2. Sf3 Sc6 3. Lc4 h6
    const fen = 'r1bqkbnr/pppp1pp1/2n4p/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4';
    const shape = { threatBlind: 0, hope: 1, hopeExp: 0, short: 0, temperature: 0 };
    const hope: string[] = [];
    const normal: string[] = [];
    for (let i = 0; i < 6; i++) {
      hope.push(await botMove(engine, fen, { kind: 'own', q: 0.5, shape }, rng));
      normal.push(await botMove(engine, fen, { kind: 'own', q: 0.5, shape: { ...shape, hope: 0 } }, rng));
    }
    expect(hope).toContain('f3e5');
    expect(normal).not.toContain('f3e5');
  }, 60000);

  it('echte Engine: Kandidaten jeder Tiefe aus einer Suche', async () => {
    const engine = nodeEngine();
    const byDepth = await engine.candidatesByDepth('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 5, 4);
    expect([...byDepth.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    for (const list of byDepth.values()) expect(list.map((c) => c.rank)).toEqual([1, 2, 3, 4]);
  }, 30000);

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
