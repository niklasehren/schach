import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import nov from '../fixtures/chesscom-2026-11.json';
import { convertChessComGame, type ChessComGame } from '../../src/chesscom/convert';
import { AnalysisQueue, pickWaiting, type QueueState } from '../../src/analysis/queue';
import { saveGame } from '../../src/db/games';
import { db, TABLES } from '../../src/db/schema';
import { nodeEngine } from './nodeEngine';

function countingEngine() {
  const counter = { evaluations: 0 };
  return { engine: nodeEngine(counter), counter };
}

const until = async (cond: () => boolean | Promise<boolean>, ms = 60000) => {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('Zeitüberschreitung');
    await new Promise((r) => setTimeout(r, 20));
  }
};

const games = (nov.games as ChessComGame[])
  .map((g) => convertChessComGame(g, 'testspieler'))
  .filter((g): g is NonNullable<typeof g> => !!g)
  .filter((g) => ['001', '002'].includes(g.externalId!.slice(-3)));

beforeEach(async () => {
  for (const t of TABLES) await db.table(t).clear();
});

describe('Analyse-Warteschlange', () => {
  it('neueste zuerst, Pause mit Zwischenstand, nach „Neuladen“ weiter, nie doppelt', async () => {
    for (const g of games) await saveGame(g);
    const newest = [...games].sort((a, b) => b.date - a.date)[0];
    const totalPositions = games.reduce((s, g) => s + g.plies + 1, 0);

    // 1. Lauf: nach ein paar Stellungen pausieren
    const first = countingEngine();
    const q1 = new AnalysisQueue(() => first.engine, { depth: 8 });
    const seen: QueueState[] = [];
    q1.subscribe((s) => seen.push(s));
    await q1.start();
    await until(() => q1.state.current !== null && q1.state.current.position >= 9);
    expect(q1.state.current!.gameId).toBe(newest.id);
    await q1.pause();
    await until(() => q1.state.status === 'paused' && q1.state.current === null);
    const partial = await db.analyses.get(newest.id);
    expect(partial?.status).toBe('partial');
    const savedEvals = partial!.evals.filter(Boolean).length;
    expect(savedEvals).toBeGreaterThanOrEqual(4);
    q1.stop();

    // 2. „Neuladen“: neue Warteschlange, Pause-Zustand bleibt gespeichert
    const second = countingEngine();
    const q2 = new AnalysisQueue(() => second.engine, { depth: 8 });
    await q2.start();
    await until(() => q2.state.total === 2);
    expect(q2.state.status).toBe('paused');
    expect(q2.state.processed).toBe(0);
    await q2.resume();
    await until(() => q2.state.processed === 2 && q2.state.status === 'idle');
    // Schon gespeicherte Stellungen wurden nicht neu gerechnet (Endstellungen ohne Engine)
    expect(second.counter.evaluations).toBeLessThanOrEqual(totalPositions - savedEvals);
    for (const g of games) expect((await db.analyses.get(g.id))?.status).toBe('done');
    q2.stop();

    // 3. Nochmal: nichts mehr zu tun
    const third = countingEngine();
    const q3 = new AnalysisQueue(() => third.engine, { depth: 8 });
    await q3.start();
    await until(() => q3.state.total === 2 && q3.state.processed === 2);
    await new Promise((r) => setTimeout(r, 200));
    expect(third.counter.evaluations).toBe(0);

    // Neue Partie kommt automatisch dazu
    const another = convertChessComGame((nov.games as ChessComGame[]).find((g) => g.url.endsWith('004'))!, 'testspieler')!;
    await saveGame(another);
    await until(() => q3.state.processed === 3, 120000);
    expect(third.counter.evaluations).toBeGreaterThan(0);
    q3.stop();
    for (const e of [first, second, third]) e.engine.terminate();
  }, 300000);

  it('Reihenfolge: abwechselnd neueste Partie und die am längsten wartende – ältere rutschen nicht dauerhaft nach hinten', () => {
    // Ende November importiert, aber nie drangekommen; im Dezember laufend neue Partien
    const nov = [{ id: 'nov1', date: 100, createdAt: 1000 }, { id: 'nov2', date: 110, createdAt: 1000 }];
    const dez = [{ id: 'dez1', date: 500, createdAt: 5000 }, { id: 'dez2', date: 600, createdAt: 6000 }];
    const waiting = [...dez, ...nov];
    expect(pickWaiting(waiting, 0)).toBe('dez2');
    expect(pickWaiting(waiting, 1)).toBe('nov1');
    expect(pickWaiting(waiting.filter((g) => !['dez2', 'nov1'].includes(g.id)), 2)).toBe('dez1');
    expect(pickWaiting([], 0)).toBeUndefined();
  });

  it('angefangene Analyse wird zuerst fertig gerechnet, ältere Partie kommt als zweite dran', async () => {
    const all = (nov.games as ChessComGame[]).map((g) => convertChessComGame(g, 'testspieler')).filter((g): g is NonNullable<typeof g> => !!g);
    const byDate = [...all].sort((a, b) => a.date - b.date);
    const [oldest, middle, newest] = [byDate[0], byDate[1], byDate[byDate.length - 1]];
    // die älteste Partie wartet am längsten (früher in die App gekommen)
    await saveGame({ ...oldest, createdAt: 1 });
    await saveGame({ ...middle, createdAt: 50 });
    await saveGame({ ...newest, createdAt: 100 });
    await db.analyses.put({
      gameId: middle.id, createdAt: 1, updatedAt: 1, status: 'partial', engine: 'Stockfish', limit: { depth: 6 },
      evals: Array.from({ length: middle.plies + 1 }, () => null), myColor: middle.myColor, timeClass: null, baseTime: null, ms: 0,
    });
    const order: string[] = [];
    const { engine } = countingEngine();
    const q = new AnalysisQueue(() => engine, { depth: 6 });
    q.subscribe((st) => st.current && order.at(-1) !== st.current.gameId && order.push(st.current.gameId));
    await q.start();
    await until(() => q.state.processed === 3 && q.state.status === 'idle', 240000);
    expect(order.slice(0, 3)).toEqual([middle.id, newest.id, oldest.id]);
    for (const g of [oldest, middle, newest]) expect((await db.analyses.get(g.id))?.status).toBe('done');
    q.stop();
    engine.terminate();
  }, 300000);

  it('Partie wird während der Analyse gelöscht: keine verwaiste Teil-Analyse', async () => {
    const [g] = games;
    await saveGame(g);
    const { engine } = countingEngine();
    const q = new AnalysisQueue(() => engine, { depth: 8 });
    await q.start();
    await until(() => q.state.current !== null && q.state.current.position >= 6);
    await db.transaction('rw', db.games, db.analyses, async () => {
      await db.analyses.delete(g.id);
      await db.games.delete(g.id);
    });
    await until(() => q.state.status === 'idle', 120000);
    expect(await db.analyses.get(g.id)).toBeUndefined();
    q.stop();
    engine.terminate();
  }, 200000);
});
