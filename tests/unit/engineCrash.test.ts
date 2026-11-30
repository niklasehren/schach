import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import nov from '../fixtures/chesscom-2026-11.json';
import { convertChessComGame, type ChessComGame } from '../../src/chesscom/convert';
import { AnalysisQueue } from '../../src/analysis/queue';
import { Engine, EngineCrashedError, type Transport } from '../../src/engine/stockfish';
import { saveGame } from '../../src/db/games';
import { db, TABLES } from '../../src/db/schema';

/**
 * Nachgestellte Engine: beantwortet den Handshake und jede Suche mit einer festen Bewertung.
 * Nach `crashAfter` Suchen „stürzt sie ab“ wie ein Web Worker (onerror, keine Antwort mehr).
 */
function fakeTransport(crashAfter = Infinity) {
  const stats = { searches: 0 };
  let onLine: (line: string) => void = () => {};
  let onError: (e: Error) => void = () => {};
  let dead = false;
  const emit = (...lines: string[]) => setTimeout(() => !dead && lines.forEach((l) => onLine(l)), 0);
  const transport: Transport = {
    send: (cmd) => {
      if (dead) return;
      if (cmd === 'uci') emit('id name FakeFish', 'uciok');
      else if (cmd === 'isready') emit('readyok');
      else if (cmd.startsWith('go ')) {
        if (stats.searches >= crashAfter) {
          dead = true;
          setTimeout(() => onError(new Error('RuntimeError: memory access out of bounds')), 0);
          return;
        }
        stats.searches++;
        emit('info depth 8 score cp 20 pv e2e4', 'bestmove e2e4');
      }
    },
    onLine: (cb) => {
      onLine = cb;
    },
    onError: (cb) => {
      onError = cb;
    },
    terminate: () => {
      dead = true;
    },
  };
  return { transport, stats };
}

const until = async (cond: () => boolean | Promise<boolean>, ms = 20000) => {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('Zeitüberschreitung');
    await new Promise((r) => setTimeout(r, 10));
  }
};

const game = (nov.games as ChessComGame[]).map((g) => convertChessComGame(g, 'testspieler')).find((g) => g && g.plies > 20)!;

beforeEach(async () => {
  for (const t of TABLES) await db.table(t).clear();
});

describe('Absturz der Engine', () => {
  it('offene und spätere Anfragen enden mit EngineCrashedError statt ewig zu warten', async () => {
    const { transport } = fakeTransport(1);
    const engine = new Engine(transport);
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    await expect(engine.evaluate(fen, { depth: 8 })).resolves.toMatchObject({ cp: 20 });
    await expect(engine.evaluate(fen, { depth: 8 })).rejects.toBeInstanceOf(EngineCrashedError);
    expect(engine.crashed).toBe(true);
    await expect(engine.evaluate(fen, { depth: 8 })).rejects.toThrow('Stockfish ist abgestürzt');
  });

  it('Warteschlange hält an („crashed“), Partie nicht als fehlgeschlagen; Neustart rechnet an derselben Stelle weiter', async () => {
    await saveGame(game);
    const positions = game.plies + 1;
    const engines = [fakeTransport(10), fakeTransport()];
    let made = 0;
    const q = new AnalysisQueue(() => new Engine(engines[made++].transport), { depth: 8 });
    await q.start();

    await until(() => q.state.status === 'crashed');
    expect(q.state.current).toBeNull();
    const partial = await db.analyses.get(game.id);
    expect(partial?.status).toBe('partial');
    expect(partial!.evals.filter(Boolean).length).toBeGreaterThanOrEqual(8);
    expect(q.state.processed).toBe(0);
    expect(made).toBe(1);

    q.restart();
    await until(() => q.state.processed === 1 && q.state.status === 'idle');
    expect(made).toBe(2);
    expect((await db.analyses.get(game.id))?.status).toBe('done');
    // Neue Engine rechnet nur den Rest, nicht die ganze Partie von vorn
    expect(engines[1].stats.searches).toBeLessThan(positions - 7);
    q.stop();
  });
});
