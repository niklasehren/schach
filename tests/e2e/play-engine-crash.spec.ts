import { expect, test } from '@playwright/test';
import { move } from './helpers';

// Spielen gegen Stockfish: Engine stürzt mitten in der Partie ab → Meldung, Neustart, Stockfish zieht weiter
test('Spiel-Engine stürzt ab: Meldung, „Stockfish neu starten“, Partie geht weiter', async ({ page }) => {
  test.setTimeout(90_000);
  // Erste Engine: Start klappt, beim ersten Rechenauftrag („go“) stürzt sie ab. Danach die echte Engine.
  const crashingWorker = `self.onmessage = (e) => {
    const cmd = String(e.data);
    if (cmd === 'uci') { postMessage('id name Testfish'); postMessage('uciok'); }
    else if (cmd === 'isready') postMessage('readyok');
    else if (cmd.startsWith('go')) throw new Error('Testabsturz');
  };`;
  let loads = 0;
  await page.route('**/engine/stockfish-19-lite-single.js', (route) => {
    loads++;
    if (loads > 1) return route.continue();
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: crashingWorker });
  });

  await page.goto('/#/spielen');
  await page.getByRole('button', { name: 'Gegen Computer', exact: true }).click();
  await page.getByRole('button', { name: 'Weiß', exact: true }).click();
  await page.getByRole('button', { name: 'Partie starten' }).click();
  await move(page, 'e2', 'e4');

  const alert = page.getByTestId('engine-crashed');
  await expect(alert).toContainText('Stockfish ist abgestürzt');
  await expect(page.getByTestId('status')).not.toHaveText('Stockfish ist am Zug');
  await expect(page.locator('.movelist-move').filter({ visible: true })).toHaveCount(1);
  // Kopfzeile über dem Brett: „Stockfish angehalten“ statt „am Zug“
  await expect(page.getByTestId('player-black')).toContainText('Stockfishangehalten');
  await expect(page.getByTestId('player-black')).not.toContainText('am Zug');
  await page.screenshot({ path: `test-results/spiel-absturz-${test.info().project.name}.png` });

  await page.getByTestId('engine-restart').click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByTestId('player-black')).not.toContainText('angehalten');
  // Stockfish antwortet in derselben Partie
  await expect(page.locator('.movelist-move').filter({ visible: true })).toHaveCount(2, { timeout: 15_000 });
  await expect(page.getByTestId('status')).toHaveText('Du bist am Zug');
  await move(page, 'd2', 'd4');
  await expect(page.locator('.movelist-move').filter({ visible: true })).toHaveCount(4, { timeout: 15_000 });
  expect(loads).toBe(2);
});

// Wie „Request blocking“ in den Chrome-DevTools: Engine lädt schon beim Partiestart nicht
test('Spiel-Engine blockiert: Partie startet mit Meldung, nach Freigabe zieht Stockfish', async ({ page }) => {
  test.setTimeout(90_000);
  const engineFile = '**/engine/stockfish-19-lite-single.js';
  await page.route(engineFile, (route) => route.abort('blockedbyclient'));

  await page.goto('/#/spielen');
  await page.getByRole('button', { name: 'Gegen Computer', exact: true }).click();
  await page.getByRole('button', { name: 'Schwarz', exact: true }).click();
  await page.getByRole('button', { name: 'Partie starten' }).click();
  await expect(page.getByTestId('engine-crashed')).toContainText('Stockfish ist abgestürzt');
  await expect(page.locator('.movelist-move').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByTestId('player-white')).toContainText('Stockfishangehalten');

  await page.unroute(engineFile);
  await page.getByTestId('engine-restart').click();
  await expect(page.getByTestId('engine-crashed')).toHaveCount(0);
  // Stockfish (Weiß) eröffnet
  await expect(page.locator('.movelist-move').filter({ visible: true })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.getByTestId('status')).toHaveText('Du bist am Zug');
});
