import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { labelCounts, labelFor, labelSides } from '../../src/analysis/labels';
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
