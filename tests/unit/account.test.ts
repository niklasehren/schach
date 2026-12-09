import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, TABLES, type GameRecord } from '../../src/db/schema';
import { setSetting } from '../../src/db/games';
import { isAccountGame, myChessComRating, ratingGames, USERNAME_KEY } from '../../src/chesscom/account';

const game = (id: string, me: string, rating: number, date: number, extra: Partial<GameRecord> = {}): GameRecord => ({
  id, userId: null, createdAt: date, updatedAt: date, date, source: 'chesscom', mode: 'online',
  white: { name: me, rating }, black: { name: 'Gegner', rating: 1000 }, myColor: 'white', myResult: 'win', result: '1-0',
  termination: 'resign', timeControl: '600', timeClass: 'rapid', pgn: '1. e4 e5', plies: 2, externalId: id, account: me, ...extra,
});

beforeEach(async () => {
  for (const t of TABLES) await db.table(t).clear();
});

describe('Chess.com-Konto', () => {
  const old = game('a', 'niklasehren', 1100, 300);
  const neu = game('b', 'nikking2', 650, 100);
  const brett = { ...game('c', 'nikking2', 0, 50), source: 'brett' as const };

  it('Wertungen nur vom aktuellen Konto (Groß-/Kleinschreibung egal); ohne Konto alle Chess.com-Partien', () => {
    expect(isAccountGame(neu, 'NikKing2')).toBe(true);
    expect(isAccountGame(old, 'nikking2')).toBe(false);
    expect(isAccountGame(brett, 'nikking2')).toBe(false);
    expect(ratingGames([old, neu, brett], 'nikking2').map((g) => g.id)).toEqual(['b']);
    expect(ratingGames([old, neu, brett], null).map((g) => g.id)).toEqual(['a', 'b']);
  });

  it('Empfehlung nutzt die Wertung des aktuellen Kontos, auch wenn das alte Konto eine neuere Partie hat', async () => {
    await db.games.bulkAdd([old, neu, game('d', 'nikking2', 700, 200, { timeClass: 'blitz' })]);
    expect(await myChessComRating()).toBe(1100);
    await setSetting(USERNAME_KEY, 'nikking2');
    // letzte Rapid-Partie von nikking2 (die neuere Blitz-Partie zählt nicht)
    expect(await myChessComRating()).toBe(650);
    await setSetting(USERNAME_KEY, 'unbekannt');
    expect(await myChessComRating()).toBeNull();
  });
});
