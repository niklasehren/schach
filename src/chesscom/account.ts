/**
 * Mein aktuelles Chess.com-Konto (Einstellung „chesscomUsername“, wird mit dem App-Konto synchronisiert).
 * Von ihm holt der Import neue Partien; Wertungskurve und Spielstärke-Empfehlung nutzen nur seine Wertung.
 * Partien früherer Konten bleiben gespeichert und zählen weiter für Analyse, Puzzles und Statistik.
 */
import { db, type GameRecord } from '../db/schema';
import { getSetting } from '../db/games';

export const USERNAME_KEY = 'chesscomUsername';

/** Partie dieses Chess.com-Kontos? (meine Seite trägt den Namen; Groß-/Kleinschreibung egal) */
export function isAccountGame(g: GameRecord, username: string): boolean {
  if (g.source !== 'chesscom' || !g.myColor) return false;
  return g[g.myColor].name.trim().toLowerCase() === username.trim().toLowerCase();
}

/** Chess.com-Partien für Wertungen: nur das aktuelle Konto; ohne gespeichertes Konto alle */
export function ratingGames(games: GameRecord[], username: string | null | undefined): GameRecord[] {
  const chesscom = games.filter((g) => g.source === 'chesscom' && !!g.myColor);
  return username?.trim() ? chesscom.filter((g) => isAccountGame(g, username)) : chesscom;
}

/**
 * Meine aktuelle Chess.com-Wertung aus dem Konto in den Einstellungen: letzte Rapid-Partie, sonst letzte Partie dieses Kontos;
 * ohne gespeichertes Konto aus allen Chess.com-Partien; null ohne passende Partien
 */
export async function myChessComRating(): Promise<number | null> {
  const account = await getSetting<string>(USERNAME_KEY);
  const all = await db.games.orderBy('date').reverse().filter((g) => g.source === 'chesscom' && !!g.myColor && g[g.myColor].rating !== undefined).toArray();
  const games = ratingGames(all, account);
  const pick = games.find((g) => g.timeClass === 'rapid') ?? games[0];
  return pick ? pick[pick.myColor!].rating! : null;
}
