import { liveQuery, type Subscription } from 'dexie';
import { Engine, EngineCrashedError, type SearchLimit } from '../engine/stockfish';
import { db, type AnalysisRecord, type GameRecord } from '../db/schema';
import { getSetting, setSetting } from '../db/games';
import { analyseGame, DEFAULT_LIMIT, parseGame } from './analyze';
import { computeAlternatives } from './alternatives';
import { syncPuzzlesForGame } from '../training/store';
import { withLabels } from './labels';
import { withErrorTypes } from './errorTypes';
import { hasMoves } from '../db/boardGames';

export type QueueState = {
  /**
   * running = rechnet, paused = vom Nutzer angehalten, yielding = wartet, weil gerade gegen den Computer gespielt wird,
   * crashed = Stockfish ist abgestürzt; steht, bis die Analyse neu gestartet wird (restart)
   */
  status: 'starting' | 'running' | 'paused' | 'yielding' | 'idle' | 'crashed';
  processed: number;
  total: number;
  current: { gameId: string; date: number; position: number; positions: number } | null;
  /** Durchschnittliche Rechenzeit pro Partie (aus den fertigen Analysen) */
  avgMs: number | null;
};

const PAUSED_KEY = 'analysisPaused';

/**
 * Hintergrund-Analyse aller Partien: immer nur eine gleichzeitig, neueste zuerst.
 * Läuft nur, solange die App geöffnet ist; der Zwischenstand liegt in IndexedDB.
 */
export class AnalysisQueue {
  state: QueueState = { status: 'starting', processed: 0, total: 0, current: null, avgMs: null };
  private listeners = new Set<(s: QueueState) => void>();
  private paused = false;
  private yielding = false;
  private crashed = false;
  private looping = false;
  private started = false;
  private priority: string | null = null;
  /** Zähler für die Reihenfolge: abwechselnd neueste Partie und die, die am längsten wartet */
  private picks = 0;
  /** In dieser Sitzung schon nachgerechnet (auch wenn das Speichern ausfiel) – nicht endlos wiederholen */
  private refined = new Set<string>();
  private engine: Engine | null = null;
  private sub: Subscription | null = null;

  constructor(
    private makeEngine: () => Engine = () => new Engine(),
    private limit: SearchLimit = DEFAULT_LIMIT,
  ) {}

  subscribe(fn: (s: QueueState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<QueueState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  private statusNow(): QueueState['status'] {
    if (this.crashed) return 'crashed';
    if (this.paused) return 'paused';
    if (this.yielding) return 'yielding';
    return this.looping ? 'running' : 'idle';
  }

  async start() {
    if (this.started) return;
    this.started = true;
    this.paused = (await getSetting<boolean>(PAUSED_KEY)) ?? false;
    // Entwickler-/Test-Einstellung: andere Suchtiefe, z. B. localStorage['schach.analysisLimit'] = '{"depth":8}'
    try {
      const custom = localStorage.getItem('schach.analysisLimit');
      if (custom) this.limit = JSON.parse(custom) as SearchLimit;
    } catch {
      // kein Browser-Speicher (Tests in Node, privates Fenster)
    }
    // Zähler aktuell halten; neue Partien wecken die Warteschlange
    this.sub = liveQuery(async () => {
      // Brettpartien ohne Züge gibt es nichts zu analysieren
      const [total, done] = await Promise.all([db.games.filter(hasMoves).count(), db.analyses.where('status').anyOf('done', 'failed').toArray()]);
      const ok = done.filter((a) => a.status === 'done' && a.ms > 0);
      return { total, processed: done.length, avgMs: ok.length ? ok.reduce((s, a) => s + a.ms, 0) / ok.length : null };
    }).subscribe({
      next: (c) => {
        this.set({ ...c, status: this.statusNow() });
        this.wake();
      },
    });
  }

  stop() {
    this.sub?.unsubscribe();
    this.paused = true;
    this.engine?.terminate();
    this.engine = null;
  }

  async pause() {
    this.paused = true;
    this.set({ status: 'paused' });
    await setSetting(PAUSED_KEY, true);
  }

  async resume() {
    this.paused = false;
    await setSetting(PAUSED_KEY, false);
    this.set({ status: this.statusNow() });
    this.wake();
  }

  /** Während einer Partie gegen den Computer zurückstecken (beide Engines teilen sich die Rechenleistung) */
  setYielding(on: boolean) {
    if (this.yielding === on) return;
    this.yielding = on;
    this.set({ status: this.statusNow() });
    if (!on) this.wake();
  }

  /**
   * Nach einem Absturz: neue Engine starten und an derselben Stelle weiterrechnen
   * (der Zwischenstand der angefangenen Partie liegt in IndexedDB).
   */
  restart() {
    this.engine?.terminate();
    this.engine = null;
    this.crashed = false;
    this.set({ status: this.statusNow() });
    this.wake();
  }

  /** Stockfish ist abgestürzt: Engine verwerfen, anhalten und auf „Analyse neu starten“ warten */
  private markCrashed(error: unknown) {
    console.warn('Analyse angehalten', error);
    this.engine?.terminate();
    this.engine = null;
    this.crashed = true;
    this.set({ status: 'crashed', current: null });
  }

  /** Engine holen; nach einem Absturz gibt es erst nach restart() wieder eine */
  private useEngine(): Engine {
    if (this.crashed) throw new EngineCrashedError();
    this.engine ??= this.makeEngine();
    return this.engine;
  }

  /** Diese Partie als Nächstes analysieren */
  prioritize(gameId: string) {
    this.priority = gameId;
    this.wake();
  }

  /**
   * Hauptvariante für einzelne Stellungen nachrechnen, falls sie fehlt oder zu kurz ist (z. B. für „Beste Fortsetzung“).
   * Rechnet nur diese Stellungen, nicht die ganze Partie; das Ergebnis wird in der Analyse gespeichert.
   */
  async ensurePv(gameId: string, fens: Record<number, string>, minLength = 4): Promise<void> {
    const analysis = await db.analyses.get(gameId);
    if (!analysis || analysis.status !== 'done') return;
    const todo = Object.keys(fens)
      .map(Number)
      .filter((i) => {
        const ev = analysis.evals[i];
        if (!ev || ev.depth === 0) return false;
        // Kurzes Matt hat zwangsläufig eine kurze Variante
        if (ev.mate !== undefined && Math.abs(ev.mate) * 2 <= (ev.pv?.length ?? 0) + 1) return false;
        return (ev.pv?.length ?? 0) < minLength;
      });
    if (todo.length === 0) return;
    const engine = this.useEngine();
    const evals = [...analysis.evals];
    try {
      for (const i of todo) {
        const fresh = await engine.evaluate(fens[i], analysis.limit);
        if ((fresh.pv?.length ?? 0) > (evals[i]?.pv?.length ?? 0)) evals[i] = { ...evals[i]!, pv: fresh.pv, best: evals[i]!.best ?? fresh.best };
      }
    } catch (e) {
      if (e instanceof EngineCrashedError) this.markCrashed(e);
      throw e;
    }
    await db.analyses.update(gameId, { evals, updatedAt: Date.now() });
  }

  /** Eine einzelne Stellung bewerten (z. B. einen anderen Zug im Puzzle prüfen) – mit derselben Engine und Tiefe */
  async evaluate(fen: string) {
    try {
      return await this.useEngine().evaluate(fen, this.limit);
    } catch (e) {
      if (e instanceof EngineCrashedError && !this.crashed) this.markCrashed(e);
      throw e;
    }
  }

  private shouldStop = () => this.paused || this.yielding || this.crashed;

  private wake() {
    if (!this.started || this.looping || this.shouldStop()) return;
    void this.loop();
  }

  private async loop() {
    this.looping = true;
    this.set({ status: 'running' });
    try {
      while (!this.shouldStop()) {
        const game = await this.pickNext();
        if (game) {
          await this.analyse(game);
          continue;
        }
        // Sonst nichts zu tun: ältere Analysen um den zweitbesten Zug („Sehr gut“) ergänzen
        const old = await this.pickRefine();
        if (!old) break;
        await this.refine(old);
      }
    } finally {
      this.looping = false;
      this.set({ status: this.statusNow(), current: null });
    }
  }

  private async pickNext(): Promise<GameRecord | undefined> {
    const finished = new Set(await db.analyses.where('status').anyOf('done', 'failed').primaryKeys());
    if (this.priority) {
      const id = this.priority;
      this.priority = null;
      if (!finished.has(id)) {
        const g = await db.games.get(id);
        if (g && hasMoves(g)) return g;
      }
    }
    // Eine angefangene Partie zuerst fertig rechnen
    const partial = await db.analyses.where('status').equals('partial').primaryKeys();
    for (const id of partial) {
      const g = await db.games.get(id);
      if (g && hasMoves(g)) return g;
    }
    const waiting: Pick<GameRecord, 'id' | 'date' | 'createdAt'>[] = [];
    await db.games.each((g) => {
      if (!finished.has(g.id) && hasMoves(g)) waiting.push({ id: g.id, date: g.date, createdAt: g.createdAt });
    });
    const id = pickWaiting(waiting, this.picks++);
    return id ? db.games.get(id) : undefined;
  }

  /** Neueste fertige Analyse ohne zweitbesten Zug */
  private async pickRefine(): Promise<AnalysisRecord | undefined> {
    const todo = await db.analyses.where('status').equals('done').filter((a) => !!a.sides && a.alternatives === undefined && !this.refined.has(a.gameId)).toArray();
    if (todo.length === 0) return undefined;
    const games = new Map((await db.games.bulkGet(todo.map((a) => a.gameId))).filter((g) => !!g).map((g) => [g!.id, g!]));
    return todo.filter((a) => games.has(a.gameId)).sort((a, b) => games.get(b.gameId)!.date - games.get(a.gameId)!.date)[0];
  }

  /** Zweitbesten Zug nachrechnen und die Kategorien neu setzen; nur speichern, wenn sich Partie und Analyse nicht geändert haben */
  private async refine(analysis: AnalysisRecord) {
    const game = await db.games.get(analysis.gameId);
    if (!game) return;
    const engine = this.useEngine();
    this.refined.add(game.id);
    let alternatives: Record<number, number | null> | null;
    let labelled: AnalysisRecord;
    try {
      labelled = await withLabels(game, analysis);
      alternatives = await computeAlternatives(labelled, parseGame(game).fens, engine, this.shouldStop);
    } catch (e) {
      if (e instanceof EngineCrashedError || engine.crashed) {
        this.markCrashed(e);
        return;
      }
      console.warn('Zweitbester Zug nicht berechnet', game.id, e);
      alternatives = {};
      labelled = analysis;
    }
    if (!alternatives) {
      // Pause: später erneut
      this.refined.delete(game.id);
      return;
    }
    const record = await withLabels(game, { ...labelled, alternatives });
    await db.transaction('rw', db.games, db.analyses, async () => {
      const [g, a] = await Promise.all([db.games.get(game.id), db.analyses.get(game.id)]);
      if (!g || g.pgn !== game.pgn || g.myColor !== game.myColor || a?.updatedAt !== analysis.updatedAt) return;
      await db.analyses.put(record);
    });
  }

  /**
   * Analyse nur speichern, wenn die Partie noch so in der Datenbank steht wie beim Start (Brettpartie bearbeitet oder
   * gelöscht → nicht speichern, sonst bliebe eine verwaiste Analyse liegen). Prüfen und Schreiben in einer Transaktion.
   */
  private saveIfUnchanged(game: GameRecord, record: AnalysisRecord): Promise<boolean> {
    return db.transaction('rw', db.games, db.analyses, async () => {
      const now = await db.games.get(game.id);
      if (!now || now.pgn !== game.pgn || now.myColor !== game.myColor) return false;
      await db.analyses.put(record);
      return true;
    });
  }

  private async analyse(game: GameRecord) {
    const engine = this.useEngine();
    let engineName: string;
    try {
      engineName = (await engine.info()).name;
    } catch (e) {
      this.markCrashed(e);
      return;
    }
    const existing = await db.analyses.get(game.id);
    // Zwischenstand nur übernehmen, wenn er mit derselben Einstellung gerechnet wurde
    const resume = existing?.status === 'partial' && JSON.stringify(existing.limit) === JSON.stringify(this.limit) ? existing : undefined;
    const startedAt = performance.now();
    this.set({ current: { gameId: game.id, date: game.date, position: 0, positions: game.plies + 1 } });
    try {
      const record = await analyseGame(game, engine, this.limit, {
        engineName,
        resume: resume?.evals,
        previousMs: resume?.ms ?? 0,
        shouldStop: this.shouldStop,
        onProgress: (p) => this.set({ current: { gameId: game.id, date: game.date, ...p } }),
        onSave: async (evals) => {
          const now = Date.now();
          const partial: AnalysisRecord = {
            gameId: game.id,
            createdAt: resume?.createdAt ?? now,
            updatedAt: now,
            status: 'partial',
            engine: engineName,
            limit: this.limit,
            evals,
            myColor: game.myColor,
            timeClass: game.timeClass ?? null,
            baseTime: null,
            ms: Math.round((resume?.ms ?? 0) + performance.now() - startedAt),
          };
          await this.saveIfUnchanged(game, partial);
        },
      });
      let full = record && (await withLabels(game, withErrorTypes(game, record)));
      if (full) {
        // „Sehr gut“: zweitbester Zug; bei Pause ohne – dann später nachgetragen
        const alternatives = await computeAlternatives(full, parseGame(game).fens, engine, this.shouldStop);
        if (alternatives) full = await withLabels(game, { ...full, alternatives });
      }
      if (full && (await this.saveIfUnchanged(game, full))) {
        // Aus den Fehlern dieser Partie gleich Puzzles machen
        await syncPuzzlesForGame(game.id).catch((e) => console.warn('Puzzles nicht erzeugt', e));
      }
    } catch (e) {
      // Absturz der Engine: die Partie kann nichts dafür – nicht als „fehlgeschlagen“ speichern, Zwischenstand bleibt
      if (e instanceof EngineCrashedError || engine.crashed) {
        this.markCrashed(e);
        return;
      }
      console.warn('Analyse fehlgeschlagen', game.id, e);
      const now = Date.now();
      await db.analyses.put({
        gameId: game.id,
        createdAt: now,
        updatedAt: now,
        status: 'failed',
        engine: engineName,
        limit: this.limit,
        evals: [],
        myColor: game.myColor,
        timeClass: game.timeClass ?? null,
        baseTime: null,
        ms: 0,
      });
    }
  }
}

/**
 * Nächste Partie aus den noch nicht analysierten: abwechselnd die neueste (eben gespielte Partien sind schnell fertig)
 * und die, die am längsten wartet (früheste Aufnahme in die App). So rutschen ältere Partien nicht dauerhaft nach hinten,
 * wenn laufend neue dazukommen und die App nur kurz offen ist.
 */
export function pickWaiting(waiting: Pick<GameRecord, 'id' | 'date' | 'createdAt'>[], turn: number): string | undefined {
  if (waiting.length === 0) return undefined;
  const newest = (a: (typeof waiting)[number], b: (typeof waiting)[number]) => b.date - a.date || a.id.localeCompare(b.id);
  const longest = (a: (typeof waiting)[number], b: (typeof waiting)[number]) => a.createdAt - b.createdAt || a.date - b.date || a.id.localeCompare(b.id);
  return [...waiting].sort(turn % 2 === 0 ? newest : longest)[0].id;
}

/** Die eine Warteschlange der App */
export const analysisQueue = new AnalysisQueue();
