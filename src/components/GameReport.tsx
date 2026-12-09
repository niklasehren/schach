import type { AnalysisRecord, GameRecord, Side } from '../db/schema';
import { LABEL_ORDER, LABEL_TEXT, labelCounts, type MoveLabel } from '../analysis/labels';
import { cn } from '@/lib/utils';

/** Farbe je Kategorie (Punkte in der Tabelle) */
const labelDot: Record<MoveLabel, string> = {
  brilliant: 'bg-brass',
  great: 'bg-chart-1',
  best: 'bg-win',
  excellent: 'bg-win/70',
  good: 'bg-win/40',
  book: 'bg-muted-foreground/60',
  inaccuracy: 'bg-inaccuracy',
  mistake: 'bg-mistake',
  blunder: 'bg-blunder',
  miss: 'bg-mistake/60',
};

const pct = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(1).replace('.', ','));

/**
 * Bericht einer analysierten Partie: Genauigkeit beider Spieler, Anzahl je Zug-Kategorie, Eröffnung.
 * Erscheint, sobald die Kategorien berechnet sind (neue Analysen sofort, ältere werden im Hintergrund nachgetragen).
 */
export function GameReport({ game, analysis }: { game: GameRecord; analysis: AnalysisRecord }) {
  if (!analysis.sides || !analysis.labelsVersion) {
    return <p className="text-muted-foreground" data-testid="report-pending">Der Bericht wird gerade berechnet …</p>;
  }
  const sides: Side[] = ['white', 'black'];
  const counts = { white: labelCounts(analysis.sides.white), black: labelCounts(analysis.sides.black) };
  const name = (s: Side) => (game.myColor === s ? 'Du' : game[s].name);
  return (
    <div className="flex flex-col gap-5" data-testid="game-report">
      <table className="w-full border-collapse text-[15px] tabular-nums">
        <thead>
          <tr className="text-muted-foreground">
            <th className="py-1 text-left font-normal" />
            {sides.map((s) => (
              <th key={s} className="max-w-[9rem] truncate py-1 text-right font-semibold text-foreground" scope="col">
                {name(s)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b">
            <th scope="row" className="py-2 text-left font-normal">
              Genauigkeit
            </th>
            {sides.map((s) => (
              <td key={s} className="py-2 text-right font-heading text-2xl" data-testid={`accuracy-${s}`}>
                {pct(analysis.accuracy?.[s])}
              </td>
            ))}
          </tr>
          {LABEL_ORDER.map((l) => (
            <tr key={l} className={cn(counts.white[l] + counts.black[l] === 0 && 'text-muted-foreground')} data-testid={`report-${l}`}>
              <th scope="row" className="flex items-center gap-2 py-1 text-left font-normal">
                <span className={cn('size-2 shrink-0 rounded-full', labelDot[l])} aria-hidden />
                {LABEL_TEXT[l]}
              </th>
              {sides.map((s) => (
                <td key={s} className="py-1 text-right">
                  {counts[s][l]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[15px]" data-testid="report-opening">
        <span className="text-muted-foreground">Eröffnung: </span>
        {analysis.opening ? (
          <>
            {analysis.opening.name} <span className="text-muted-foreground">({analysis.opening.eco}, {analysis.opening.bookPlies} Buch-Halbzüge)</span>
          </>
        ) : (
          <span className="text-muted-foreground">nicht im Eröffnungsbuch</span>
        )}
      </p>
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer">Wie wird das berechnet?</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p>
            <strong>Genauigkeit</strong> (Formel von Lichess, offen): Jede Stellung wird in eine Gewinnchance (0–100 %) umgerechnet. Pro Zug zählt, wie viel Gewinnchance
            verloren geht: Genauigkeit des Zugs = 103,17 · e<sup>−0,0435 · Verlust</sup> − 2,17 (höchstens 100). Die Partie-Genauigkeit ist der Mittelwert aus einem nach Spannung der Stellung
            gewichteten und einem harmonischen Mittel – einzelne grobe Fehler ziehen so stärker nach unten.
          </p>
          <p>
            <strong>Kategorien</strong> (eigene Regeln, Chess.com legt seine nicht offen; Verlust in Prozentpunkten Gewinnchance):
            Buch = Stellung steht in der Eröffnungsliste; Bester Zug = Engine-Zug; Ausgezeichnet ≤ 2; Gut &lt; 5; Ungenauigkeit ≥ 5; Fehler ≥ 10; Patzer ≥ 15;
            Brillant = bester oder fast bester Zug mit echtem Figurenopfer, danach mindestens ausgeglichen; Verpasste Chance = der Gegner hat gerade gepatzt und du gibst
            den Vorteil mit einem Fehler zurück. „Sehr gut“ (einziger guter Zug) folgt mit der nächsten Ausbaustufe.
          </p>
        </div>
      </details>
    </div>
  );
}
