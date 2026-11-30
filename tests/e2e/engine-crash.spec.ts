import { expect, test } from '@playwright/test';
import { importZwischenzug } from './helpers';

// Absturz von Stockfish im Browser: verständliche Meldung, Neustart rechnet die Partie fertig
test('Stockfish stürzt ab: Meldung, „Analyse neu starten“ rechnet zu Ende', async ({ page }) => {
  test.setTimeout(120_000);
  // Erstes Laden der Engine: ein Worker, der bei der ersten Nachricht abstürzt; danach die echte Engine
  let loads = 0;
  await page.route('**/engine/stockfish-19-lite-single.js', (route) => {
    loads++;
    if (loads > 1) return route.continue();
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: "self.onmessage = () => { throw new Error('Testabsturz'); };" });
  });

  await importZwischenzug(page, { wait: false });
  const crashed = page.getByTestId('analysis-crashed').filter({ visible: true });
  await expect(crashed).toContainText('Analyse angehalten');
  await expect(crashed).toContainText('Stockfish');
  await expect(page.getByTestId('analysis-count')).toHaveCount(0);
  await page.screenshot({ path: `test-results/engine-absturz-${test.info().project.name}.png` });

  // Auch die Übersicht zeigt den Absturz statt „läuft“
  await page.getByRole('link', { name: 'Übersicht' }).filter({ visible: true }).first().click();
  await expect(page.getByTestId('analysis-crashed').filter({ visible: true })).toBeVisible();

  await page.getByTestId('analysis-restart').filter({ visible: true }).click();
  await expect(page.getByTestId('analysis-crashed')).toHaveCount(0);
  await page.getByRole('link', { name: 'Partien', exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByTestId('analysis-count')).toHaveText('Alle Partien analysiert', { timeout: 90_000 });
  expect(loads).toBe(2);
});

// Wie „Request blocking“ in den Chrome-DevTools: die Engine-Datei lädt gar nicht (ERR_BLOCKED_BY_CLIENT)
test('Engine-Datei blockiert: Meldung nach dem Laden auf Partien und Übersicht, nach Freigabe neu starten', async ({ page }) => {
  test.setTimeout(120_000);
  const engineFile = '**/engine/stockfish-19-lite-single.js';
  await page.route(engineFile, (route) => route.abort('blockedbyclient'));

  // Noch nicht analysierte Partie: Brettpartie mit Zügen
  await page.goto('/#/brett');
  await page.getByRole('group', { name: 'Ergebnis' }).getByRole('button', { name: 'Sieg' }).click();
  await page.getByRole('group', { name: 'Meine Farbe' }).getByRole('button', { name: 'Weiß' }).click();
  await page.getByLabel('Gegner', { exact: true }).fill('Lena');
  await page.getByRole('button', { name: 'Züge einfügen (PGN)' }).click();
  await page.getByLabel('Züge (PGN)').fill('1. e4 e5 2. Sf3 Sc6 3. Lb5 a6');
  await page.getByTestId('board-save').click();
  await expect(page.getByTestId('game-header')).toContainText('Sieg');

  // Seite neu laden (Engine bleibt blockiert)
  await page.reload();
  await page.getByRole('link', { name: 'Partien', exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByTestId('analysis-crashed').filter({ visible: true })).toContainText('Analyse angehalten', { timeout: 15_000 });
  await page.getByRole('link', { name: 'Übersicht' }).filter({ visible: true }).first().click();
  await expect(page.getByTestId('analysis-crashed').filter({ visible: true })).toContainText('Analyse angehalten');

  // Blockierung aufheben, neu starten → fertig analysiert
  await page.unroute(engineFile);
  await page.getByRole('link', { name: 'Partien', exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('analysis-restart').filter({ visible: true }).click();
  await expect(page.getByTestId('analysis-crashed')).toHaveCount(0);
  await expect(page.getByTestId('analysis-count')).toHaveText('Alle Partien analysiert', { timeout: 90_000 });
  await expect(page.getByTestId('game-row').getByTestId('status-open')).toHaveCount(0);
});
