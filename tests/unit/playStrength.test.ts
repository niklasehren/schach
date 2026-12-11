import { describe, expect, it } from 'vitest';
import { estimateStrength, myAccuracy, myStrengthAccuracy, recentAccuracies } from '../../src/stats/playStrength';
import { lichessGameAccuracy } from '../../src/stats/accuracy';
import CURVE from '../../src/stats/strengthCurve.json';
import type { AnalysisRecord, GameRecord, MoveAnalysis } from '../../src/db/schema';

const curve = { a: 60, b: 0.01, sysElo: 50, gameSd: 12, min: 160, max: 2160 };

describe('Spielstärke aus den letzten Partien', () => {
  it('erst ab 10 Partien', () => {
    expect(estimateStrength(Array(9).fill(70), curve)).toBeNull();
    expect(estimateStrength(Array(10).fill(70), curve)).not.toBeNull();
  });
  it('Elo aus der mittleren Genauigkeit, Ungenauigkeit aus Streuung und Kurve; mehr Partien = genauer', () => {
    const ten = [60, 80, 60, 80, 60, 80, 60, 80, 60, 80];
    const e = estimateStrength(ten, curve)!;
    expect(e.elo).toBe(1000);
    expect(e.meanAccuracy).toBe(70);
    // Streuung 10,5 / √10 = 3,33 Punkte = 333 Elo; mit 50 aus der Kurve ≈ 337
    expect(e.plusMinus).toBe(340);
    expect([e.low, e.high]).toEqual([660, 1340]);
    const twenty = estimateStrength([...ten, ...ten], curve)!;
    expect(twenty.plusMinus).toBeLessThan(e.plusMinus);
    expect(e.outside).toBeNull();
  });
  it('außerhalb des gemessenen Bereichs', () => {
    expect(estimateStrength(Array(10).fill(55), curve)!.outside).toBe('below');
    expect(estimateStrength(Array(10).fill(90), curve)!.outside).toBe('above');
  });
  it('Kurve: höhere Wertung, höhere Genauigkeit; gemessen wie die App-Analyse, mit Lichess-Formel', () => {
    expect(CURVE.source).toContain('Lichess-Formel');
    expect(CURVE.gameSdShown).toBeLessThan(CURVE.gameSd);
    expect(CURVE.b).toBeGreaterThan(0);
    expect(CURVE.sides).toBeGreaterThan(2000);
  });
  it('nimmt die neuesten Partien mit eigener Seite und mindestens 10 eigenen Zügen, höchstens 20', () => {
    const mv = (ply: number) => ({ ply }) as MoveAnalysis;
    // 12 Züge je Seite, Weiß verliert je Zug 60 cp, Schwarz gleicht aus
    const evals = Array.from({ length: 25 }, (_, p) => ({ cp: p % 2 ? -60 : 0, depth: 16 }));
    const game = (i: number, o: Partial<GameRecord> = {}) => ({ id: `g${i}`, date: i, myColor: 'white', ...o }) as GameRecord;
    const analysis = (id: string, moves: number, acc: number) =>
      ({ gameId: id, status: 'done', evals, sides: { white: Array.from({ length: moves }, (_, k) => mv(2 * k + 1)), black: [] }, accuracy: { white: acc, black: null } }) as unknown as AnalysisRecord;
    const games = Array.from({ length: 25 }, (_, i) => game(i));
    games.push(game(100, { myColor: null }), game(101));
    const map = new Map(games.map((g) => [g.id, analysis(g.id, g.id === 'g101' ? 5 : 12, 70)]));
    const r = recentAccuracies(games, map);
    expect(r).toHaveLength(20);
    expect(r[0].game.id).toBe('g24');
    expect(myAccuracy(game(101), map.get('g101')!)).toBeNull();
    // angezeigt: gespeicherte Genauigkeit; geschätzt: Lichess-Formel aus den Bewertungen
    expect(r[0].accuracy).toBe(70);
    expect(r[0].strength).toBeCloseTo(lichessGameAccuracy(evals)!.white!, 6);
    expect(r[0].strength).not.toBeCloseTo(70, 0);
    // ohne vollständige Bewertungen keine Schätzung
    expect(myStrengthAccuracy(game(1), { ...map.get('g1')!, evals: [] })).toBeNull();
  });
});
