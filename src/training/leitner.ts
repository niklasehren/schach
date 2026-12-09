import type { PuzzleRecord } from '../db/schema';

/** Leitner-Kästen 1–5: Abstand bis zur nächsten Wiederholung in Tagen */
export const INTERVALS = [1, 3, 7, 14, 30] as const;
const DAY = 24 * 60 * 60 * 1000;

export function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Ein Tag später (lokal, sommerzeitfest) */
export function addDays(dayStart: number, days: number): number {
  const d = new Date(dayStart);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

/**
 * Nach einem Versuch: richtig (beim ersten Versuch) → einen Kasten weiter, falsch → Kasten 1 (morgen wieder).
 * Ein neues Puzzle (Kasten 0) zählt wie Kasten 1.
 */
export function schedule(box: number, correct: boolean, now: number): { box: number; due: number } {
  const current = Math.max(1, box);
  const next = correct ? Math.min(INTERVALS.length, current + 1) : 1;
  return { box: next, due: addDays(startOfDay(now), INTERVALS[next - 1]) };
}

/** Fällige Wiederholung: nur Puzzles, die ich schon versucht habe (Kasten 1–5) und deren Termin erreicht ist. Neue (Kasten 0) sind nie „fällig“. */
export const isDue = (p: PuzzleRecord, now: number) => p.box > 0 && p.due !== null && p.due <= startOfDay(now) + DAY - 1;

/**
 * Training aus meinen Fehlern, ohne Tageslimit: zuerst alle fälligen Wiederholungen (älteste zuerst),
 * dann alle neuen Puzzles – aus den neuesten Partien zuerst (siehe practiceQueue).
 */
export function trainingQueue(puzzles: PuzzleRecord[], now: number): { due: PuzzleRecord[]; fresh: PuzzleRecord[] } {
  const due = puzzles.filter((p) => isDue(p, now)).sort((a, b) => a.due! - b.due! || a.id.localeCompare(b.id));
  return { due, fresh: practiceQueue(puzzles) };
}

/**
 * Alle noch nie geübten Puzzles (Kasten 0): neueste Partie zuerst, damit meine aktuellen Fehler zuerst drankommen;
 * innerhalb einer Partie in Zugreihenfolge. Wiederholungen bleiben nach Leitner geplant und kommen hier nicht vor.
 */
export function practiceQueue(puzzles: PuzzleRecord[]): PuzzleRecord[] {
  return puzzles.filter((p) => p.box === 0).sort((a, b) => b.gameDate - a.gameDate || a.ply - b.ply || a.id.localeCompare(b.id));
}

/** Startbrett: das neueste noch nie gesehene Puzzle; gibt es keins, die nächste fällige Wiederholung */
export function startPuzzle(puzzles: PuzzleRecord[], now: number): PuzzleRecord | null {
  const { due, fresh } = trainingQueue(puzzles, now);
  return fresh[0] ?? due[0] ?? null;
}

/** Wie viele verschiedene Puzzles aus meinen Fehlern heute geübt wurden (Lichess-Puzzles zählen nicht) */
export function practicedToday(attempts: { puzzleId: string; date: number }[], now: number): number {
  const today = startOfDay(now);
  return new Set(attempts.filter((a) => a.date >= today && !a.puzzleId.startsWith('lichess:')).map((a) => a.puzzleId)).size;
}

/** Text für den Abstand bis zur nächsten Wiederholung */
export function dueText(due: number, now: number): string {
  const days = Math.round((startOfDay(due) - startOfDay(now)) / DAY);
  if (days <= 0) return 'heute';
  if (days === 1) return 'morgen';
  return `in ${days} Tagen`;
}
