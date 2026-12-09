import { createRequire } from 'node:module';
import { Engine, type Transport } from '../../src/engine/stockfish';

type Sf = { processCommand: (cmd: string) => void };
let sf: Sf | null = null;
let listener: (line: string) => void = () => {};

/**
 * Echte Stockfish-Engine (dieselbe Lite-Version wie im Browser), direkt in Node.
 * Das Paket lässt sich pro Prozess nur einmal laden; neue Engine-Objekte teilen sich die Instanz
 * (immer nur eines aktiv). counter.evaluations zählt die tatsächlich gerechneten Stellungen (eine Variante),
 * counter.candidates die Suchen mit mehreren Varianten (MultiPV, z. B. zweitbester Zug für „Sehr gut“).
 */
export function nodeEngine(counter: { evaluations: number; candidates?: number } = { evaluations: 0 }): Engine {
  if (!sf) {
    const require = createRequire(import.meta.url);
    sf = require('stockfish')('lite-single', (line: string) => listener(line)) as Sf;
  }
  const instance = sf;
  let multipv = 1;
  const transport: Transport = {
    send: (cmd) => {
      const mpv = cmd.match(/^setoption name MultiPV value (\d+)/);
      if (mpv) multipv = Number(mpv[1]);
      if (cmd.startsWith('go ')) {
        if (multipv === 1) counter.evaluations++;
        else counter.candidates = (counter.candidates ?? 0) + 1;
      }
      instance.processCommand(cmd);
    },
    onLine: (cb) => {
      listener = cb;
    },
    terminate: () => {},
  };
  return new Engine(transport);
}
