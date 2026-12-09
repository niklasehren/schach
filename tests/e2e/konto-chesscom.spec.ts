import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockChessCom, runImport } from './helpers';

/** Zweites Chess.com-Konto „neuspieler“: dieselben Partien wie testspieler, aber eigene Adressen und 200 Punkte höhere Wertung */
function neuspielerMonth(): string {
  const month = JSON.parse(readFileSync(new URL('../fixtures/chesscom-2026-11.json', import.meta.url), 'utf8')) as {
    games: { url: string; uuid?: string; pgn?: string; white: { username: string; rating?: number }; black: { username: string; rating?: number } }[];
  };
  for (const g of month.games) {
    g.url = `${g.url}9`;
    if (g.uuid) g.uuid = `9${g.uuid.slice(1)}`;
    for (const p of [g.white, g.black]) {
      if (p.username.toLowerCase() === 'testspieler') {
        p.username = 'neuspieler';
        if (p.rating !== undefined) p.rating += 200;
      }
    }
    g.pgn = g.pgn?.replace(/testspieler/gi, 'neuspieler');
  }
  return JSON.stringify(month);
}

async function mockNeuspieler(page: Page) {
  const body = neuspielerMonth();
  const now = new Date();
  const ym = (d: Date) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  await page.route('https://api.chess.com/pub/player/neuspieler/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (b: string) => route.fulfill({ status: 200, contentType: 'application/json', body: b, headers: { 'access-control-allow-origin': '*' } });
    if (path.endsWith('/archives'))
      return json(JSON.stringify({ archives: [ym(prev), ym(now)].map((m) => `https://api.chess.com/pub/player/neuspieler/games/${m}`) }));
    // Vormonat: die Partien des Kontos, laufender Monat: noch keine
    return json(path.endsWith(ym(prev)) ? body : '{"games":[]}');
  });
  await page.route('https://api.chess.com/pub/player/gibtsnicht/**', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":0}', headers: { 'access-control-allow-origin': '*' } }),
  );
}

test('Chess.com-Konto wechseln: neue Partien vom neuen Konto, Empfehlung und Wertung vom neuen, alte Partien bleiben', async ({ page }) => {
  test.setTimeout(120000);
  await mockChessCom(page);
  await mockNeuspieler(page);
  await runImport(page, 'testspieler');
  await expect(page.getByTestId('import-result')).toContainText('6 neue Partien');
  await page.goto('/#/spielen');
  await expect(page.locator('.strength-label')).toHaveText('Elo 450');

  await page.goto('/#/einstellungen');
  const card = page.getByTestId('chesscom-account');
  await expect(card.getByTestId('chesscom-status')).toContainText('Aktuell: testspieler');
  // Einen Namen, den es nicht gibt, übernimmt die App nicht
  await card.getByTestId('chesscom-name').fill('gibtsnicht');
  await card.getByTestId('chesscom-save').click();
  await expect(card.getByTestId('chesscom-status')).toContainText('gibt es auf Chess.com nicht');
  await card.getByTestId('chesscom-name').fill('neuspieler');
  await card.getByTestId('chesscom-save').click();
  await expect(card.getByTestId('chesscom-status')).toContainText(/^Gespeichert: neuspieler\. \d+ neue Partien aus den letzten zwei Monaten geladen\.$/);
  await page.screenshot({ path: `test-results/konto-chesscom-${test.info().project.name}.png`, fullPage: true });

  // Empfehlung aus der letzten Rapid-Partie von neuspieler (435 + 200 → Elo 650)
  await page.goto('/#/spielen');
  await page.reload();
  await expect(page.locator('.strength-label')).toHaveText('Elo 650');

  // Wertung auf der Übersicht: nur neuspieler (testspieler hat höchstens 444; die angezeigte Zeitklasse von neuspieler liegt über 500)
  await page.goto('/#/uebersicht');
  await expect(page.getByTestId('rating-now')).toHaveText(/^[5-9]\d\d$/);

  // Alte Partien bleiben
  await page.goto('/#/partien');
  await expect(page.getByTestId('game-row').filter({ hasText: /testspieler|Gegner/ }).first()).toBeVisible();
  const total = await page.getByTestId('game-row').count();
  expect(total).toBeGreaterThan(6);

  // Import-Seite übernimmt das Konto
  await page.goto('/#/import');
  await expect(page.getByLabel('Chess.com-Benutzername')).toHaveValue('neuspieler');
});
