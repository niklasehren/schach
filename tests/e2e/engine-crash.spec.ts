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
