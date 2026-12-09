import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { isRecapture, keyMoments, labelCounts, labelFor, labelSides } from '../../src/analysis/labels';
import { gapOf } from '../../src/analysis/alternatives';
import { germanOpeningName, loadOpeningBook, openingInfo } from '../../src/analysis/openingBook';
import type { MoveAnalysis } from '../../src/db/schema';

const mv = (o: Partial<MoveAnalysis>): MoveAnalysis => ({
  ply: 21, san: 'Lxf7+', uci: 'c4f7', best: 'c4f7', winBefore: 55, winAfter: 55, loss: 0, phase: 'middlegame',
  hanging: false, missedMate: false, allowedMate: false, clock: null, timeTrouble: null, ...o,
});
const ctx = { book: false, materialLoss: 0 };

describe('Zug-Kategorien', () => {
  it('Buch geht vor allem anderen', () => {
    expect(labelFor(mv({ class: 'inaccuracy' }), { ...ctx, book: true })).toBe('book');
  });
  it('Bester Zug, Ausgezeichnet, Gut, Fehlerklassen', () => {
    expect(labelFor(mv({}), ctx)).toBe('best');
    expect(labelFor(mv({ uci: 'e2e4', loss: 2 }), ctx)).toBe('excellent');
    expect(labelFor(mv({ uci: 'e2e4', loss: 4.9 }), ctx)).toBe('good');
    expect(labelFor(mv({ uci: 'e2e4', loss: 7, class: 'inaccuracy' }), ctx)).toBe('inaccuracy');
    expect(labelFor(mv({ uci: 'e2e4', loss: 12, class: 'mistake' }), ctx)).toBe('mistake');
    expect(labelFor(mv({ uci: 'e2e4', loss: 30, class: 'blunder' }), ctx)).toBe('blunder');
  });
  it('Brillant: bester Zug mit Opfer, danach mindestens ausgeglichen, vorher nicht schon klar gewonnen', () => {
    expect(labelFor(mv({}), { ...ctx, materialLoss: 3 })).toBe('brilliant');
    expect(labelFor(mv({ winAfter: 40, winBefore: 41 }), { ...ctx, materialLoss: 3 })).toBe('best');
    expect(labelFor(mv({ winAfter: 93, winBefore: 93 }), { ...ctx, materialLoss: 3 })).toBe('best');
    expect(labelFor(mv({}), { ...ctx, materialLoss: 1 })).toBe('best');
  });
  it('Verpasste Chance: Gegner patzt, ich gebe nur das Geschenk zurück', () => {
    // Gegner hatte 50 % (ich 50 %), patzt → ich 85 %; mein Fehler bringt mich auf 48 % zurück
    const opp = mv({ ply: 20, winBefore: 50, winAfter: 15, loss: 35, class: 'blunder' });
    expect(labelFor(mv({ uci: 'e2e4', winBefore: 85, winAfter: 48, loss: 37, class: 'blunder' }), { ...ctx, oppPrev: opp })).toBe('miss');
    // Geht über das Geschenk hinaus deutlich ins Minus: normaler Patzer
    expect(labelFor(mv({ uci: 'e2e4', winBefore: 85, winAfter: 20, loss: 65, class: 'blunder' }), { ...ctx, oppPrev: opp })).toBe('blunder');
    // Ohne vorherigen Fehler des Gegners: normaler Fehler
    expect(labelFor(mv({ uci: 'e2e4', winBefore: 85, winAfter: 70, loss: 15, class: 'blunder' }), ctx)).toBe('blunder');
  });
  it('Sehr gut: Engine-Zug, jeder andere Zug mindestens ein Fehler; nicht bei einfachem Zurückschlagen', () => {
    expect(labelFor(mv({}), { ...ctx, gap: 12 })).toBe('great');
    expect(labelFor(mv({}), { ...ctx, gap: 8 })).toBe('best');
    expect(labelFor(mv({}), { ...ctx, gap: null })).toBe('best');
    expect(labelFor(mv({ winAfter: 20, winBefore: 20 }), { ...ctx, gap: 15 })).toBe('best');
    const capture = mv({ ply: 20, san: 'Lxe5', uci: 'c3e5', class: undefined });
    const back = mv({ san: 'dxe5', uci: 'd6e5', best: 'd6e5' });
    expect(isRecapture(back, capture)).toBe(true);
    expect(labelFor(back, { ...ctx, gap: 40, oppPrev: capture })).toBe('best');
    // Brillant geht vor
    expect(labelFor(mv({}), { ...ctx, gap: 30, materialLoss: 3 })).toBe('brilliant');
  });
  it('Abstand zum besten anderen Zug aus MultiPV (Sicht des Ziehenden)', () => {
    expect(gapOf([{ uci: 'a', cp: 100 }, { uci: 'b', cp: -100 }], 'a')).toBeCloseTo(18.2, 0);
    // Gespielter Zug nur zweitbester in dieser Suche: negativ
    expect(gapOf([{ uci: 'b', cp: 50 }, { uci: 'a', cp: 40 }], 'a')!).toBeLessThan(0);
    expect(gapOf([{ uci: 'a', cp: 0 }], 'a')).toBeNull();
    expect(gapOf([{ uci: 'a', mate: 2 }, { uci: 'b', cp: 0 }], 'a')).toBeGreaterThan(45);
  });
  it('Schlüsselmomente: höchstens 2 gute Züge (Brillant zuerst), dann die größten Fehler, höchstens 6, in Zugreihenfolge', () => {
    const many = [1, 3, 5].map((ply) => mv({ ply, label: 'great' }));
    const k2 = keyMoments({ white: [...many, mv({ ply: 9, label: 'brilliant' })], black: [mv({ ply: 2, label: 'blunder', loss: 30 })] });
    expect(k2.map((x) => `${x.move.ply}${x.label}`)).toEqual(['1great', '2blunder', '9brilliant']);
    const w = [mv({ ply: 1, label: 'great' }), mv({ ply: 3, label: 'mistake', loss: 11 }), mv({ ply: 5, label: 'blunder', loss: 40 }), mv({ ply: 7, label: 'inaccuracy', loss: 6 })];
    const b = [2, 4, 6, 8, 10].map((ply, i) => mv({ ply, label: 'blunder', loss: 20 + i }));
    const k = keyMoments({ white: w, black: b });
    expect(k).toHaveLength(6);
    expect(k.map((x) => x.move.ply)).toEqual([1, 4, 5, 6, 8, 10]);
    expect(k[0].label).toBe('great');
  });
  it('zählt je Kategorie', () => {
    const c = labelCounts([mv({ label: 'best' }), mv({ label: 'best' }), mv({ label: 'miss' })]);
    expect(c.best).toBe(2);
    expect(c.miss).toBe(1);
    expect(c.brilliant).toBe(0);
  });
  it('labelSides: Opfer aus der Engine-Variante erkannt (Lxf7+ ohne Rückgewinn)', () => {
    const fens = [new Chess('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 1').fen()];
    const c = new Chess(fens[0]);
    c.move('Bxf7+');
    fens.push(c.fen());
    const sides = labelSides({ white: [mv({ ply: 1 })], black: [] }, fens, [null, { depth: 16, pv: ['e8f7', 'f3g5', 'f7g8'] }], 0);
    expect(sides.white[0].label).toBe('brilliant');
  });
});

describe('Eröffnungsbuch', () => {
  const fensOf = (san: string[]) => {
    const c = new Chess();
    return [c.fen(), ...san.map((m) => (c.move(m), c.fen()))];
  };
  it('Najdorf mit vollem Namen, Buchzüge bis zum Verlassen der Liste', async () => {
    const book = await loadOpeningBook();
    const info = openingInfo(fensOf(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'h3', 'h5', 'a4']), book);
    expect(info?.name).toMatch(/^Sizilianisch: Najdorf Variation/);
    expect(info?.eco).toBe('B90');
    expect(info?.bookPlies).toBeGreaterThanOrEqual(10);
    expect(info?.bookPlies).toBeLessThan(13);
  });
  it('erkennt Zugumstellung, ohne Buch null', async () => {
    const book = await loadOpeningBook();
    const a = openingInfo(fensOf(['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4']), book);
    const b = openingInfo(fensOf(['c4', 'e6', 'Nc3', 'Nf6', 'd4', 'Bb4']), book);
    expect(a?.name).toBe(b?.name);
    expect(openingInfo([new Chess().fen()], book)).toBeNull();
  });
  it('Familie auf Deutsch', () => {
    expect(germanOpeningName('French Defense: Winawer Variation')).toBe('Französisch: Winawer Variation');
  });
});
