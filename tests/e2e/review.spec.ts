import { expect, test, type Page } from '@playwright/test';
import { clickSquare, importZwischenzug } from './helpers';

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}-${test.info().project.name}.png`, fullPage: true });

/**
 * Partieanalyse wie „Game Review“: Übersicht (beide Spieler, Genauigkeit, Kategorien mit Symbol) und Zug für Zug
 * (Kommentar mit Symbol, Zug und Bewertung; Symbol auf der Figur; Pfeile; Zugleiste; Nochmal / Anzeigen / Bester Zug / Nächster).
 * Partie: 1. d4 d5 2. Sc3 Sf6 3. e4 dxe4 4. f3 exf3 5. Dxf3 Sc6 6. Lb5 Lg4 7. Df1?? (besser 7. Lxc6+) …
 */
test('Übersicht und Zug für Zug', async ({ page }) => {
  test.setTimeout(180000);
  await importZwischenzug(page);
  await page.getByTestId('game-row').click();

  // Übersicht ist der erste Reiter
  const report = page.getByTestId('game-report');
  await expect(report).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('accuracy-white')).toHaveText(/^\d{1,3},\d$/);
  await expect(page.getByTestId('accuracy-black')).toHaveText(/^\d{1,3},\d$/);
  await expect(page.getByTestId('report-player-white')).toContainText('Du');
  // Alle zehn Kategorien in der gewünschten Reihenfolge, mit Symbol und Anzahl je Seite
  const rows = report.getByRole('list', { name: 'Züge nach Kategorie' }).getByRole('listitem');
  await expect(rows).toHaveCount(10);
  await expect(rows.first().locator('span').first()).toHaveText('Brillant');
  await expect(rows.nth(8)).toContainText('Verpasst');
  await expect(rows.nth(9)).toContainText('Patzer');
  await expect(page.getByTestId('report-blunder-white')).not.toHaveText('0');
  await expect(page.getByTestId('report-book-white')).not.toHaveText('0');
  await expect(rows.nth(9).locator('svg[data-label="blunder"]')).toBeVisible();
  await expect(report).not.toContainText('Elo');
  await shot(page, 'review-uebersicht');

  // Start: erster Zug, Buchzug
  await page.getByTestId('review-start').click();
  await expect(page.getByTestId('review')).toBeVisible();
  await expect(page.getByTestId('review-headline')).toHaveText('d4 ist ein Buchzug');
  const board = page.getByTestId('board').filter({ visible: true });
  await expect(board).toHaveAttribute('data-badge', 'd4:book');
  await expect(board.locator('svg.cg-custom-svgs circle').first()).toBeAttached();
  await expect(page.getByTestId('review-retry')).toBeDisabled();

  // Nächster
  await page.getByTestId('review-next').click();
  await expect(page.getByTestId('review-headline')).toHaveText('d5 ist ein Buchzug');

  // Zugleiste: 7. Df1??
  await page.getByTestId('strip-move').filter({ hasText: /Df1$/ }).click();
  await expect(page.getByTestId('review-headline')).toHaveText('Df1 ist ein Patzer');
  await expect(page.getByTestId('review-eval')).toHaveText(/^[+−]?\d+,\d$|^−?#\d+$/);
  await expect(page.getByTestId('review-text')).toContainText('Vorher ausgeglichen, danach klar schlechter für dich.');
  await expect(board).toHaveAttribute('data-badge', 'f1:blunder');
  // grün = besser (7. Lxc6+), rot = stärkste Antwort des Gegners
  await expect(board).toHaveAttribute('data-arrows', /good:b5c6/);
  await expect(board).toHaveAttribute('data-arrows', /bad:/);
  await page.waitForTimeout(300);
  await shot(page, 'review-patzer');

  // Nochmal: falscher Versuch, dann der richtige Zug
  await page.getByTestId('review-retry').click();
  await expect(page.getByTestId('review-try-text')).toHaveText('Finde einen besseren Zug für Weiß.');
  await expect(board).toHaveAttribute('data-last-move', 'c8g4');
  await clickSquare(page, 'a2');
  await clickSquare(page, 'a3');
  await expect(page.getByTestId('review-try-text')).toHaveText('Nicht der beste Zug – noch einmal?', { timeout: 30000 });
  await expect(board).toHaveAttribute('data-arrows', /bad:a2a3/);
  await clickSquare(page, 'b5');
  await clickSquare(page, 'c6');
  await expect(page.getByTestId('review-try-text')).toHaveText('Richtig! Das ist ein guter Zug.', { timeout: 30000 });

  // Anzeigen: Antwort des Gegners als Variante; zurück zum Zug
  await page.getByTestId('review-show').click();
  await expect(page.getByTestId('variation')).toContainText('Antwort des Gegners');
  await page.getByTestId('close-line').click();
  await expect(page.getByTestId('review-headline')).toHaveText('Df1 ist ein Patzer');

  // Bester Zug: 7. Lxc6+ als Variante
  await page.getByTestId('review-best').click();
  await expect(page.getByTestId('variation')).toContainText('Lxc6+');
  await page.getByTestId('close-line').click();

  // Nächster → 7… mit Kategorie des Gegners; Pfeiltaste zurück
  await page.getByTestId('review-next').click();
  await expect(page.getByTestId('review-headline')).not.toHaveText('Df1 ist ein Patzer');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('review-headline')).toHaveText('Df1 ist ein Patzer');

  // Zurück zur Übersicht
  await page.getByTestId('review-exit').click();
  await expect(page.getByTestId('game-report')).toBeVisible();
});
