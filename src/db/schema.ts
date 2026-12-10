import Dexie, { type EntityTable } from 'dexie';
import { installSyncHooks, SYNC_MARK, SYNC_TABLES, type Tombstone } from './syncHooks';

/** Wie eine Partie endete (aus Sicht der Regeln, nicht des Spielers) */
export type Termination =
  | 'checkmate'
  | 'resign'
  | 'timeout'
  | 'abandoned'
  | 'stalemate'
  | 'repetition'
  | 'insufficient'
  | 'fiftyMoves'
  | 'agreement'
  | 'timeoutVsInsufficient'
  | 'other';

export type Side = 'white' | 'black';
export type ScoreResult = '1-0' | '0-1' | '1/2-1/2';

export type GamePlayer = {
  name: string;
  rating?: number;
  isEngine?: boolean;
  /** z. B. „Elo 1500“ beim Computer-Gegner */
  detail?: string;
};

/** Anlass einer Brettpartie (Schritt 12) */
export type BoardOccasion = 'schulliga' | 'freunde' | 'turnier' | 'sonstiges';

/** Hauptgründe, warum eine Brettpartie so ausging (Mehrfachauswahl) */
export type BoardReason =
  | 'pieceBlunder'
  | 'threatMissed'
  | 'mateMissed'
  | 'mateAllowed'
  | 'timeTrouble'
  | 'badOpening'
  | 'endgameUnknown'
  | 'opponentError'
  | 'playedWell';

/** Schnell-Eintrag einer Partie am echten Brett (nur bei source = 'brett') */
export type BoardEntry = {
  occasion: BoardOccasion;
  /** Wo wurde die Partie entschieden; null = nicht angegeben */
  decidedIn: 'opening' | 'middlegame' | 'endgame' | null;
  reasons: BoardReason[];
  note?: string;
};

/** Eine gespeicherte Partie (App, Chess.com, Brettpartie) */
export type GameRecord = {
  id: string;
  /** Für die spätere Freundesgruppe (Supabase); lokal noch leer */
  userId: string | null;
  createdAt: number;
  updatedAt: number;
  /** Zeitpunkt der Partie (Ende) in Millisekunden */
  date: number;
  source: 'app' | 'chesscom' | 'brett';
  /** board = am echten Brett (Schnell-Eintrag) */
  mode: 'computer' | 'friend' | 'online' | 'board';
  white: GamePlayer;
  black: GamePlayer;
  /** Meine Farbe; null bei „Gegen Freund“ (beide Seiten sind Menschen am Gerät) */
  myColor: Side | null;
  /** Ergebnis aus meiner Sicht; null, wenn myColor unbekannt */
  myResult: 'win' | 'loss' | 'draw' | null;
  result: ScoreResult;
  termination: Termination;
  /** Chess.com-Schreibweise: „600“, „180+2“, „1/86400“; null = ohne Uhr */
  timeControl: string | null;
  timeClass?: 'bullet' | 'blitz' | 'rapid' | 'daily' | 'classical';
  rated?: boolean;
  eco?: string;
  opening?: string;
  /** PGN, bei Chess.com mit Restzeit pro Zug ({[%clk 0:09:58.9]}) */
  pgn: string;
  /** Anzahl Halbzüge */
  plies: number;
  /** Eindeutige Herkunft, bei Chess.com die Partie-URL – verhindert Doppelte */
  externalId?: string;
  /** Benutzername, mit dem importiert wurde */
  account?: string;
  accuracies?: { white?: number; black?: number };
  /** Nur Brettpartien: Anlass, Phase, Gründe, Notiz. Ohne Züge ist pgn leer und plies 0. */
  board?: BoardEntry;
};

export type MoveClass = 'inaccuracy' | 'mistake' | 'blunder';
/** Kategorie jedes Zugs wie bei Chess.com (Regeln in src/analysis/labels.ts) */
export type MoveLabel = 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder' | 'miss';
export type Phase = 'opening' | 'middlegame' | 'endgame';

/** Bewertung einer Stellung aus Sicht von Weiß (cp = Hundertstel-Bauern, mate = Matt in n, positiv = Weiß setzt matt) */
export type PositionEval = { cp?: number; mate?: number; depth: number; best?: string; pv?: string[] };

/** Ein analysierter Halbzug */
export type MoveAnalysis = {
  /** Halbzug-Nummer, 1 = erster Zug von Weiß */
  ply: number;
  san: string;
  uci: string;
  /** Bester Engine-Zug in der Stellung davor */
  best?: string;
  bestSan?: string;
  /** Gewinnchance des ziehenden Spielers vor/nach dem Zug, 0–100 % */
  winBefore: number;
  winAfter: number;
  /** Verlust an Gewinnchance in Prozentpunkten (≥ 0) */
  loss: number;
  class?: MoveClass;
  phase: Phase;
  /** Figur eingestellt: der Gegner gewinnt mit seiner besten Antwort ≥ 2 Bauerneinheiten */
  hanging: boolean;
  missedMate: boolean;
  allowedMate: boolean;
  /** Restzeit vor dem Zug in Sekunden; null = ohne Uhr */
  clock: number | null;
  /** Restzeit < 10 % der Grundzeit; null = nicht bestimmbar (ohne Uhr, Fernschach) */
  timeTrouble: boolean | null;
  /** Fehlerart (nur meine Fehler und Patzer), aus den Erklärungsregeln */
  errorType?: string;
  /** Kategorie („Brillant“ … „Verpasste Chance“), beide Seiten */
  label?: MoveLabel;
};

export type SideSummary = {
  moves: number;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
  hanging: number;
  missedMates: number;
  allowedMates: number;
  /** Fehler + Patzer */
  errors: number;
  /** davon in Zeitnot (nur wenn Zeitnot bestimmbar) */
  errorsInTimeTrouble: number;
  timeTroubleKnown: boolean;
  /** Durchschnittlicher Verlust an Gewinnchance pro Zug (Prozentpunkte) */
  avgLoss: number;
};

/** Engine-Analyse einer Partie (Block 5) */
export type AnalysisRecord = {
  gameId: string;
  createdAt: number;
  updatedAt: number;
  /** partial = Zwischenstand (nach Neuladen geht es dort weiter), failed = Partie nicht lesbar */
  status: 'partial' | 'done' | 'failed';
  engine: string;
  limit: { depth: number } | { movetime: number };
  /** Bewertung jeder Stellung, Index 0 = Ausgangsstellung */
  evals: (PositionEval | null)[];
  myColor: Side | null;
  timeClass: GameRecord['timeClass'] | null;
  /** Grundzeit in Sekunden (aus dem TimeControl-Header), null = ohne Uhr/Fernschach */
  baseTime: number | null;
  /** Züge getrennt nach Farbe; meine Züge = sides[myColor] */
  sides?: { white: MoveAnalysis[]; black: MoveAnalysis[] };
  summary?: { white: SideSummary; black: SideSummary };
  /** Reine Rechenzeit in Millisekunden */
  ms: number;
  /** Version der gespeicherten Fehlerarten (zum Nachtragen) */
  errorTypesVersion?: number;
  /** Genauigkeit beider Spieler (0–100, src/stats/accuracy.ts) */
  accuracy?: { white: number | null; black: number | null };
  /** Eröffnung aus dem Eröffnungsbuch; null = schon der erste Zug nicht im Buch */
  opening?: { name: string; eco: string; bookPlies: number } | null;
  /** Version der Zug-Kategorien (zum Nachtragen) */
  labelsVersion?: number;
  /** Für „Sehr gut“: Halbzug → Abstand des gespielten Engine-Zugs zum besten anderen Zug (Prozentpunkte), null = kein zweiter Zug */
  alternatives?: Record<number, number | null>;
};

/** Puzzle aus einem eigenen Fehler (Block 7) */
export type PuzzleRecord = {
  /** „gameId:ply“ */
  id: string;
  userId: string | null;
  createdAt: number;
  gameId: string;
  /** Datum der Partie (für „neuere Partien zuerst“) */
  gameDate: number;
  /** Halbzug meines Fehlers; die Puzzle-Stellung ist die davor */
  ply: number;
  fen: string;
  /** FEN ohne Zugzähler – erkennt gleiche Stellungen */
  fenKey: string;
  /** Mein Zug in der Partie (UCI) */
  played: string;
  /** Lösung als Zugfolge (UCI): meine Züge an geraden Stellen, dazwischen die Antworten des Gegners */
  line: string[];
  class: MoveClass;
  /** Meine Gewinnchance vor dem Fehler (0–100) */
  winBefore: number;
  /** Leitner-Kasten: 0 = neu (noch nie geübt), 1–5 */
  box: number;
  /** Fällig ab (Tagesbeginn, ms); null = neu */
  due: number | null;
  /** Wann zum ersten Mal geübt (für das Tageslimit neuer Puzzles) */
  firstSeen: number | null;
};

export type AttemptRecord = {
  id: string;
  puzzleId: string;
  date: number;
  correct: boolean;
  ms: number;
  /** Gezogener Zug (UCI) */
  move: string;
  /** 1 = erster Versuch, 2 = zweiter Versuch */
  try: number;
};

export type SettingRecord = { key: string; value: unknown };

export class SchachDB extends Dexie {
  games!: EntityTable<GameRecord, 'id'>;
  analyses!: EntityTable<AnalysisRecord, 'gameId'>;
  puzzles!: EntityTable<PuzzleRecord, 'id'>;
  attempts!: EntityTable<AttemptRecord, 'id'>;
  settings!: EntityTable<SettingRecord, 'key'>;
  tombstones!: EntityTable<Tombstone, 'id'>;

  constructor(name = 'schach') {
    super(name);
    // Nur indizierte Felder stehen hier; alle anderen werden trotzdem gespeichert.
    // &externalId = eindeutig: dieselbe Chess.com-Partie kann nicht zweimal vorkommen.
    this.version(1).stores({
      games: 'id, date, source, &externalId, [source+date]',
      analyses: 'gameId',
      puzzles: 'id, gameId, due, box',
      attempts: 'id, puzzleId, date',
      settings: 'key',
    });
    // Version 2: Analysen nach Status abfragbar (Warteschlange)
    this.version(2).stores({ analyses: 'gameId, status' });
    // Version 3: Puzzles mit Stellungsschlüssel (gegen doppelte Stellungen)
    this.version(3).stores({ puzzles: 'id, gameId, due, box, fenKey' });
    // Version 4 (Schritt 13, Synchronisierung): „dirty“ = noch hochzuladen, Grabsteine für Löschungen.
    // Alles Vorhandene wird zum Hochladen vorgemerkt; unbekannte Änderungszeit = 0 (der Server-Stand gewinnt dann).
    this.version(4)
      .stores({
        games: 'id, date, source, &externalId, [source+date], dirty',
        analyses: 'gameId, status, dirty',
        puzzles: 'id, gameId, due, box, fenKey, dirty',
        attempts: 'id, puzzleId, date, dirty',
        settings: 'key, dirty',
        tombstones: 'id',
      })
      .upgrade(async (tx) => {
        for (const t of SYNC_TABLES) {
          await tx
            .table(t)
            .toCollection()
            .modify((r: Record<string, unknown>) => {
              r.updatedAt = typeof r.updatedAt === 'number' ? r.updatedAt : 0;
              r.dirty = 1;
              r[SYNC_MARK] = 'keep';
            });
        }
      });
    installSyncHooks(this);
  }
}

export const db = new SchachDB();

export const TABLES = ['games', 'analyses', 'puzzles', 'attempts', 'settings'] as const;
