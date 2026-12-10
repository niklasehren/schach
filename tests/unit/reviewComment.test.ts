import { describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { judgeTry, reviewComment, type ReviewInput } from '../../src/analysis/reviewComment';
import type { MoveAnalysis, MoveLabel } from '../../src/db/schema';

// 1. e4 e5 2. Sf3 – Schwarz am Zug; 2… La3?? stellt den Läufer ein (bxa3)
const before = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
const afterBlunder = (() => {
  const c = new Chess(before);
  c.move('Ba3');
  return c.fen();
})();

const mv = (o: Partial<MoveAnalysis>): MoveAnalysis => ({
  ply: 4, san: 'Ba3', uci: 'f8a3', best: 'b8c6', winBefore: 47, winAfter: 12, loss: 35, phase: 'opening',
  hanging: true, missedMate: false, allowedMate: false, clock: null, timeTrouble: null, class: 'blunder', ...o,
});
const input = (o: Partial<ReviewInput>): ReviewInput => ({
  move: mv({}),
  label: 'blunder',
  mover: 'black',
  perspective: 'opp',
  fenBefore: before,
  fenAfter: afterBlunder,
  evalAfter: { cp: 300, depth: 16, best: 'b2a3', pv: ['b2a3', 'b8c6'] },
  ...o,
});

describe('Kommentar der Partieanalyse', () => {
  it('Überschrift mit deutschem Zug und Kategorie', () => {
    expect(reviewComment(input({})).headline).toBe('La3 ist ein Patzer');
    const heads: Record<MoveLabel, string> = {
      brilliant: 'ist brillant', great: 'ist sehr gut', best: 'ist der beste Zug', excellent: 'ist ausgezeichnet', good: 'ist gut',
      book: 'ist ein Buchzug', inaccuracy: 'ist eine Ungenauigkeit', mistake: 'ist ein Fehler', blunder: 'ist ein Patzer', miss: 'ist eine verpasste Chance',
    };
    for (const [label, h] of Object.entries(heads)) expect(reviewComment(input({ label: label as MoveLabel })).headline).toBe(`La3 ${h}`);
  });

  it('Patzer des Gegners: Material laut Engine-Variante, besserer Zug in Worten, höchstens zwei Sätze', () => {
    const c = reviewComment(input({}));
    expect(c.sentences).toEqual(['Dein Gegner stellt Material ein – du kannst etwa 3 Bauern an Wert gewinnen.', 'Besser war Springer von b8 nach c6.']);
  });

  it('Gegen Freund (neutral): Farben statt „du“', () => {
    const c = reviewComment(input({ perspective: 'neutral' }));
    expect(c.sentences[0]).toBe('Schwarz stellt Material ein – Weiß kann etwa 3 Bauern an Wert gewinnen.');
  });

  it('ohne Materialverlust in der Variante kein erfundener Satz dazu', () => {
    const c = reviewComment(input({ evalAfter: { cp: 300, depth: 16, pv: ['g1f3'] }, label: 'mistake' }));
    expect(c.sentences.join(' ')).not.toMatch(/Material/);
    expect(c.sentences[0]).toBe('Besser war Springer von b8 nach c6.');
    expect(c.sentences[1]).toMatch(/^Vorher ausgeglichen, danach deutlich schlechter für deinen Gegner\.$/);
  });

  it('eigener Fehler: erster Satz der Regel-Erklärung (ohne Begriffs-Markierung), dann die Gewinnchance', () => {
    const c = reviewComment(
      input({
        perspective: 'me',
        explanation: { played: [{ rule: 'pieceTaken', text: 'Dein [[ungedeckt|ungedeckter]] Läufer geht verloren. Weiß schlägt ihn.' }], better: [], merke: null },
      }),
    );
    expect(c.sentences).toEqual(['Dein ungedeckter Läufer geht verloren.', 'Vorher ausgeglichen, danach deutlich schlechter für dich.']);
  });

  it('eigener Fehler ohne passende Regel: der bessere Zug', () => {
    const c = reviewComment(input({ perspective: 'me', explanation: { played: [], better: [], merke: null } }));
    expect(c.sentences[0]).toBe('Besser war Springer von b8 nach c6.');
  });

  it('gute Züge: feste Sätze', () => {
    const good = (label: MoveLabel, o: Partial<ReviewInput> = {}) => reviewComment(input({ label, move: mv({ uci: 'b8c6', san: 'Nc6', best: 'b8c6', class: undefined }), ...o })).sentences;
    expect(good('book', { opening: 'Königsspringer-Eröffnung' })).toEqual(['Ein bekannter Eröffnungszug (Königsspringer-Eröffnung).']);
    expect(good('best')).toEqual(['Der stärkste Zug in dieser Stellung.']);
    expect(good('great')[0]).toMatch(/einzige gute Zug/);
    expect(good('brilliant', { perspective: 'me' })[0]).toBe('Ein starkes Opfer: Du gibst Material, und die Stellung bleibt gut.');
    expect(good('brilliant')[0]).toBe('Ein starkes Opfer: Dein Gegner gibt Material, und die Stellung bleibt gut.');
    // Gut/Ausgezeichnet nennen den besseren Zug, wenn es einen gab
    const g = reviewComment(input({ label: 'good', move: mv({ uci: 'd7d6', san: 'd6', best: 'b8c6', class: undefined }) })).sentences;
    expect(g).toEqual(['Solide, aber Springer von b8 nach c6 war stärker.']);
  });

  it('verpasste Chance je Perspektive', () => {
    expect(reviewComment(input({ label: 'miss', perspective: 'me' })).sentences[0]).toBe('Dein Gegner hatte gerade einen Fehler gemacht. Mit Springer von b8 nach c6 hättest du ihn bestrafen können.');
    expect(reviewComment(input({ label: 'miss', perspective: 'opp' })).sentences[0]).toBe('Du hattest gerade einen Fehler gemacht, aber dein Gegner nutzt ihn nicht aus.');
  });
});

describe('Nochmal: eigener Versuch', () => {
  const ev = { cp: 0 };
  it('Engine-Zug ist richtig, ohne nachzurechnen', async () => {
    const evaluate = vi.fn();
    expect(await judgeTry(before, 'b8c6', 'b8c6', ev, evaluate)).toBe('right');
    expect(evaluate).not.toHaveBeenCalled();
  });
  it('unmöglicher Zug ist falsch', async () => {
    expect(await judgeTry(before, 'e8e6', 'b8c6', ev, vi.fn())).toBe('wrong');
  });
  it('anderer Zug: richtig bis 3 Punkte weniger Gewinnchance, sonst falsch', async () => {
    // Bewertung aus Sicht von Weiß: +10 ≈ 0,9 Punkte schlechter für Schwarz → richtig; +300 → falsch
    expect(await judgeTry(before, 'g8f6', 'b8c6', ev, async () => ({ cp: 10 }))).toBe('right');
    expect(await judgeTry(before, 'f8a3', 'b8c6', ev, async () => ({ cp: 300 }))).toBe('wrong');
  });
  it('Mattzug ist immer richtig', async () => {
    // Schäfermatt: 4. Dxf7#
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    expect(await judgeTry(fen, 'h5f7', 'c4f7', ev, vi.fn())).toBe('right');
  });
});
