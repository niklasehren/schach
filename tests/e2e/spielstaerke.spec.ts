import { expect, test, type Page } from '@playwright/test';

const DAY = 86_400_000;

/** Erfundene, schon analysierte Partien mit vorgegebener Genauigkeit (je 12 eigene Züge) */
function backup(accuracies: number[]) {
  const now = Date.now();
  const mv = (ply: number) => ({ ply, san: 'e4', uci: 'e2e4', best: 'e2e4', winBefore: 50, winAfter: 50, loss: 0, phase: 'opening', hanging: false, missedMate: false, allowedMate: false, clock: null, timeTrouble: null, label: 'best' });
  const games: unknown[] = [];
  const analyses: unknown[] = [];
  accuracies.forEach((acc, i) => {
    const id = `st-${i}`;
    games.push({
      id, userId: null, createdAt: 0, updatedAt: 0, date: now - i * DAY, source: 'app', mode: 'engine',
      white: { name: 'Ich' }, black: { name: 'Stockfish', isEngine: true }, myColor: 'white', myResult: 'loss', result: '0-1',
      termination: 'resign', timeControl: null, timeClass: null, pgn: '1. e4 e5', plies: 24,
    });
    analyses.push({
      gameId: id, createdAt: 0, updatedAt: 0, status: 'done', engine: 'test', limit: { depth: 16 },
      // Weiß verliert je Zug etwas (je niedriger acc, desto mehr), Schwarz gleicht aus – für die Schätzung (Lichess-Formel)
      evals: Array.from({ length: 25 }, (_, p) => ({ cp: p % 2 ? -(100 - acc) * 2 : 0, depth: 16 })), myColor: 'white', timeClass: null, baseTime: null,
      sides: { white: Array.from({ length: 12 }, (_, k) => mv(2 * k + 1)), black: Array.from({ length: 12 }, (_, k) => mv(2 * k + 2)) },
      summary: { white: { blunders: 0 }, black: { blunders: 0 } }, ms: 0, errorTypesVersion: 1, labelsVersion: 2, alternatives: {},
      accuracy: { white: acc, black: 90 }, opening: null,
    });
  });
  const settings = [{ key: 'analysisPaused', value: true }];
  return { format: 'schach-backup', version: 1, exportedAt: new Date().toISOString(), tables: { games, analyses, puzzles: [], attempts: [], settings } };
}

async function load(page: Page, accuracies: number[]) {
  await page.route('https://api.chess.com/**', (r) => r.abort());
  await page.goto('/#/import');
  await page.getByTestId('backup-file').setInputFiles({ name: 'sicherung.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup(accuracies))) });
  await expect(page.getByTestId('backup-message')).toBeVisible();
}

test('Spielstärke aus den letzten Partien: erst ab 10 Partien, dann Elo mit Ungenauigkeit', async ({ page }) => {
  await load(page, [70, 74, 72, 68, 76, 71, 73, 69, 75]);
  await page.goto('/#/uebersicht');
  await expect(page.getByTestId('strength-pending')).toHaveText('Erscheint ab 10 analysierten Partien (bisher 9).');

  await load(page, [70, 74, 72, 68, 76, 71, 73, 69, 75, 72, 70, 74]);
  await page.goto('/#/uebersicht');
  const card = page.getByTestId('strength-card');
  await expect(page.getByTestId('strength-elo')).toHaveText(/^≈ \d{3,4}$/);
  await expect(page.getByTestId('strength-range')).toHaveText(/^± \d+ \(etwa \d+–\d+\)$/);
  await expect(card).toContainText('aus deinen letzten 12 Partien, Genauigkeit im Schnitt 72,0 %');
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/spielstaerke-${test.info().project.name}.png` });
  await page.getByTestId('strength-info-btn').click();
  await expect(page.getByTestId('strength-info')).toContainText('keine Elo');
});
