/**
 * Spielstärke des Computer-Gegners als Elo auf der Chess.com-Rapid-Skala: durchgehend von 200 bis zur Höchststärke
 * der Elo-Begrenzung von Stockfish (3190), in 50er-Schritten. Wie eine Elo gespielt wird, steht in bot.ts
 * (eigene Abschwächung bzw. Stockfish mit UCI_Elo, beides kalibriert, siehe PLAN.md).
 */
import { botOptions, botSetting } from './bot';

export const ELO_MIN = 200;
export const ELO_MAX = 3190;
export const ELO_STEP = 50;

/** Alle wählbaren Stufen: 200, 250, … 3150, 3190 */
export const eloLevels: number[] = [...Array.from({ length: Math.floor((ELO_MAX - ELO_MIN) / ELO_STEP) + 1 }, (_, i) => ELO_MIN + i * ELO_STEP), ELO_MAX].filter(
  (e, i, all) => all.indexOf(e) === i,
);

/** Ohne Empfehlung (vor der ersten Chess.com-Partie) */
export const DEFAULT_ELO = 800;
/** Empfehlung ohne Chess.com-Wertung: Einsteiger */
export const BEGINNER_ELO = 600;

/** Nächstgelegene wählbare Stufe */
export function nearestElo(elo: number): number {
  return eloLevels.reduce((best, e) => (Math.abs(e - elo) < Math.abs(best - elo) ? e : best), eloLevels[0]);
}

/** Empfohlene Stärke aus der Chess.com-Rapid-Wertung: dieselbe Zahl (die Skala ist darauf kalibriert), ohne Wertung 600 */
export function recommendedElo(rating: number | null): number {
  return rating === null ? BEGINNER_ELO : nearestElo(rating);
}

export const strengthLabel = (elo: number) => `Elo ${elo}`;

export function strengthHint(elo: number): string {
  const s = botSetting(elo);
  return s.kind === 'own' ? 'eigene Abschwächung, an menschlichen Partien kalibriert' : `Stockfish mit Elo-Begrenzung (intern ${s.uciElo})`;
}

/** UCI-Einstellungen der Spiel-Engine für diese Elo */
export const strengthOptions = (elo: number) => botOptions(botSetting(elo));

/** Bis ins Dezember 2026 gab es 17 feste Stufen (Index): Einsteiger 1/4–4/4, dann Elo 1320 … 3000 */
const LEGACY = [400, 700, 950, 1200, 1320, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2200, 2400, 2600, 2800, 3000];
export function eloFromLegacyIndex(index: number): number {
  return nearestElo(LEGACY[Math.max(0, Math.min(LEGACY.length - 1, Math.round(index)))]);
}
