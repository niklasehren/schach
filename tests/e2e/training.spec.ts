import { expect, test, type Page } from '@playwright/test';
import { clickSquare, importZwischenzug } from './helpers';

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}-${test.info().project.name}.png`, fullPage: true });
const dueCount = async (page: Page) => Number((await page.getByTestId('due-count').innerText()).match(/(\d+)/)![1]);

async function openTraining(page: Page) {
  await importZwischenzug(page);
  await page.getByRole('link', { name: 'Training', exact: true }).click();
  await expect(page.getByTestId('due-count')).toContainText(/^[1-9]\d* Puzzles? offen$/);
  const before = await dueCount(page);
  await page.getByTestId('start-training').click();
  // Erstes Puzzle: neueste Partie zuerst, in Zugreihenfolge → Stellung nach 6...Lg4 (in der Partie 7. Df1??)
  const task = page.getByTestId('puzzle-task');
  await expect(task.getByTestId('played-move')).toHaveText('Du hast hier deine Dame von f3 nach f1 gezogen – ein Patzer.');
  await expect(task.getByTestId('opponent-move')).toHaveText('Dein Gegner hat zuletzt seinen Läufer von c8 nach g4 gezogen.');
  // Kopfzeile: Farbe, Gegner, Datum mit Link zur Partie, Zugnummer
  await expect(task.getByTestId('puzzle-meta')).toHaveText(/^Weiß gegen .+, \d{2}\.\d{2}\.\d{4}, 7\. Zug$/);
  await expect(task.getByTestId('puzzle-game-link')).toHaveAttribute('href', /#\/partien\/.+\/12$/);
  // Brett: letzter Gegnerzug wie üblich, mein Partiezug dezent rot (kein Pfeil), mit Legende
  const board = page.getByTestId('board').filter({ visible: true });
  await expect(board).toHaveAttribute('data-last-move', 'c8g4');
  await expect(board).toHaveAttribute('data-marked', 'played-move:f3,played-move:f1');
  await expect(board).not.toHaveAttribute('data-arrows', /.+/);
  await expect(board.locator('square.played-move')).toHaveCount(2);
  await expect(board.locator('square.last-move')).toHaveCount(2);
  await expect(page.getByTestId('board-legend')).toHaveText('dein Zug in der Partie');
  return before;
}

test('Puzzle aus der eigenen Partie richtig lösen: Lxc6+ bxc6 Dxc6+', async ({ page }) => {
  test.setTimeout(150000);
  const before = await openTraining(page);
  await page.waitForTimeout(400);
  await shot(page, 'puzzle-start');
  // Bildschirmansicht der Aufgabe (am Handy unter dem Brett)
  await page.getByTestId('played-move').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/puzzle-aufgabe-${test.info().project.name}.png` });

  await clickSquare(page, 'b5');
  await clickSquare(page, 'c6');
  await expect(page.getByTestId('puzzle-message')).toContainText('Richtig! Dein Gegner hat seinen Bauern von b7 nach c6 gezogen und deinen Läufer geschlagen.');
  await clickSquare(page, 'f3');
  await clickSquare(page, 'c6');
  await expect(page.getByTestId('puzzle-result')).toContainText('Richtig gelöst!');
  await expect(page.getByTestId('next-due')).toHaveText('Nächste Wiederholung: in 3 Tagen.');
  // Danach dieselbe Erklärung und Pfeile wie in der Analyse, plus Link zur Originalpartie
  await expect(page.getByTestId('error-card')).toContainText('Zwischenzug');
  await expect(page.getByTestId('legend-played')).toHaveText('dein Zug: Dame von f3 nach f1');
  await expect(page.getByTestId('legend-best')).toHaveText('besser: Läufer von b5 nach c6');
  await expect(page.getByTestId('board').filter({ visible: true })).toHaveAttribute('data-arrows', 'bad:f3f1,good:b5c6');
  await expect(page.getByTestId('to-game')).toHaveAttribute('href', /#\/partien\/.+\/12$/);
  await page.waitForTimeout(300);
  await shot(page, 'puzzle-geloest');

  await page.getByRole('button', { name: '← Training' }).click();
  await expect(page.getByTestId('due-count')).toHaveText(new RegExp(`^${before - 1} Puzzles? offen$`));
});

test('Puzzle falsch lösen: zweiter Versuch, dann Lösung; morgen wieder fällig', async ({ page }) => {
  test.setTimeout(150000);
  const before = await openTraining(page);
  // Kein Hinweis-Knopf vor dem ersten Versuch
  await expect(page.getByRole('button', { name: /Hinweis|Lösung/ })).toHaveCount(0);

  await clickSquare(page, 'f3');
  await clickSquare(page, 'f1');
  await expect(page.getByTestId('puzzle-message')).toContainText('Dame von f3 nach f1 ist nicht der beste Zug. Versuch es noch einmal.', { timeout: 20000 });
  // Brett ist wieder in der Ausgangsstellung: noch einmal versuchen
  await expect(page.getByTestId('puzzle-result')).toHaveCount(0);
  await page.waitForTimeout(900);
  await clickSquare(page, 'f3');
  await clickSquare(page, 'f1');
  await expect(page.getByTestId('puzzle-result')).toContainText('Nicht gelöst. Besser war: Läufer von b5 nach c6.', { timeout: 20000 });
  await expect(page.getByTestId('next-due')).toHaveText('Nächste Wiederholung: morgen.');
  await page.getByTestId('show-line').click();
  await expect(page.getByTestId('variation-move').first()).toHaveText('Lxc6+');
  await page.waitForTimeout(300);
  await shot(page, 'puzzle-falsch');

  await page.getByRole('button', { name: '← Training' }).click();
  await expect(page.getByTestId('due-count')).toHaveText(new RegExp(`^${before - 1} Puzzles? offen$`));
  // Ein Puzzle liegt jetzt in Kasten 1
  await expect(page.locator('.box').first()).toContainText('1');
});

test('Gegen Freund: Frage „Wer bist du?“', async ({ page }) => {
  await page.goto('/#/spielen');
  await page.getByRole('button', { name: 'Gegen Freund', exact: true }).click();
  await page.getByLabel('Name Weiß').fill('Anna');
  await page.getByLabel('Name Schwarz').fill('Niklas');
  const who = page.getByRole('group', { name: 'Wer bist du?' });
  await expect(who.getByRole('button', { name: 'Keiner', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await who.getByRole('button', { name: 'Niklas', exact: true }).click();
  await expect(who.getByRole('button', { name: 'Niklas', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Kein Tageslimit: Startbrett zeigt das neueste ungesehene Puzzle und startet genau dieses; alles geübt → Allgemeines Training', async ({ page }) => {
  test.setTimeout(150000);
  await importZwischenzug(page);
  await page.getByRole('link', { name: 'Training', exact: true }).click();
  await expect(page.getByTestId('due-count')).toContainText(/^[1-9]\d* Puzzles? offen$/);
  // Ungesehene Puzzles sind neu, keine Wiederholungen
  await expect(page.getByText(/Aus deinen eigenen Fehlern: \d+ neue?s?\.$/)).toBeVisible();
  // Ein älteres, ungesehenes Puzzle (Partie von 1970) darf das Startbrett nicht übernehmen
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('schach');
        req.onsuccess = () => {
          const tx = req.result.transaction(['puzzles'], 'readwrite');
          tx.objectStore('puzzles').put({
            id: 'alt:5', userId: null, createdAt: 0, gameId: 'alt', gameDate: 0, ply: 5, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', fenKey: 'alt', played: 'a1a2', line: ['a1b2'],
            class: 'blunder', winBefore: 50, box: 0, due: null, firstSeen: null,
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.goto('/#/uebersicht');
  await page.reload();
  await expect(page.getByTestId('overview-due')).toHaveText(/^\d+$/);
  await expect(page.getByTestId('overview-board')).toHaveAttribute('href', /^#\/training\/fehler\/chesscom-.+/);
  await expect(page.getByTestId('overview-practiced')).not.toContainText('Wiederholen');
  await page.getByTestId('overview-board').click();
  // Genau die gezeigte Stellung: aus der Partie gegen Gegner7, erster Fehler (7. Df1??)
  await expect(page.getByTestId('puzzle-task').getByTestId('played-move')).toHaveText('Du hast hier deine Dame von f3 nach f1 gezogen – ein Patzer.');
  await expect(page.getByTestId('puzzle-status')).toContainText(/noch \d+/);

  // Alles geübt (nichts neu, nichts fällig): Hauptknopf startet das Allgemeine Training
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('schach');
        req.onsuccess = () => {
          const tx = req.result.transaction(['puzzles'], 'readwrite');
          const store = tx.objectStore('puzzles');
          const all = store.getAll();
          all.onsuccess = () => {
            for (const p of all.result) store.put({ ...p, box: 2, due: Date.now() + 3 * 86400000, firstSeen: Date.now() });
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.goto('/#/uebersicht');
  await page.reload();
  await expect(page.getByTestId('overview-goal')).toHaveText('Alles geübt');
  await expect(page.getByTestId('overview-due')).toHaveCount(0);
  await expect(page.getByTestId('overview-start')).toHaveText('Allgemeines Training');
  await shot(page, 'uebersicht-alles-geuebt');
});
