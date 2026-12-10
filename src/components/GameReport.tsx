import type { AnalysisRecord, GameRecord, Side } from '../db/schema';
import { keyMoments, LABEL_ORDER, LABEL_TEXT, labelCounts, type MoveLabel } from '../analysis/labels';
import { Button } from '@/components/ui/button';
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
export function GameReport({
  game,
  analysis,
  moveText,
  current,
  onPick,
}: {
  game: GameRecord;
  analysis: AnalysisRecord;
  /** Zug als Text je Halbzug (Index = Halbzug − 1), z. B. „12. Sxe5“ */
  moveText: string[];
  /** Angezeigte Stellung (Halbzug) */
  current: number;
  /** Zu einem Halbzug springen */
  onPick: (ply: number) => void;
}) {
  if (!analysis.sides || !analysis.labelsVersion) {
    return <p className="text-muted-foreground" data-testid="report-pending">Der Bericht wird gerade berechnet …</p>;
  }
  const sides: Side[] = ['white', 'black'];
  const counts = { white: labelCounts(analysis.sides.white), black: labelCounts(analysis.sides.black) };
  const name = (s: Side) => (game.myColor === s ? 'Du' : game[s].name);
  const moments = keyMoments(analysis.sides);
  const pts = (x: number) => Math.round(x);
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
      <div className="flex flex-col gap-1">
        <h3 className="text-[15px] font-semibold">Schlüsselmomente</h3>
        {moments.length === 0 ? (
          <p className="text-[15px] text-muted-foreground">Keine großen Wendepunkte – keine Fehler oder Patzer, kein Sehr gut oder Brillant.</p>
        ) : (
          <ol className="m-0 flex list-none flex-col p-0" data-testid="key-moments">
            {moments.map((k) => (
              <li key={k.move.ply} className="border-t first:border-t-0">
                <Button
                  variant="ghost"
                  className={cn(
                    '-mx-2 h-auto w-[calc(100%+1rem)] flex-wrap justify-start gap-x-2.5 gap-y-0.5 rounded-md px-2 py-2 text-left text-[15px] font-normal whitespace-normal',
                    current === k.move.ply && 'bg-muted dark:bg-muted',
                  )}
                  onClick={() => onPick(k.move.ply)}
                  data-testid="key-moment"
                >
                  <span className={cn('size-2 shrink-0 rounded-full', labelDot[k.label])} aria-hidden />
                  <strong className="tabular-nums">{moveText[k.move.ply - 1]}</strong>
                  <span>
                    {LABEL_TEXT[k.label]} {game.myColor === k.side ? 'von dir' : `von ${game[k.side].name}`}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {k.label === 'great' && analysis.alternatives?.[k.move.ply] != null
                      ? `einziger guter Zug, der nächstbeste wäre ${pts(analysis.alternatives[k.move.ply]!)} Punkte schlechter`
                      : `Gewinnchance ${pts(k.move.winBefore)} % → ${pts(k.move.winAfter)} %`}
                  </span>
                </Button>
              </li>
            ))}
          </ol>
        )}
      </div>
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
            <strong>Genauigkeit</strong> (eigene Formel, an Chess.com angeglichen): Jede Stellung wird in eine Gewinnchance (0–100 %) umgerechnet, wie bei Lichess. Pro Zug zählt, wie viel Gewinnchance
            verloren geht: Genauigkeit des Zugs = 103,17 · e<sup>−0,10 · Verlust</sup> − 3,17 (höchstens 100). Die Partie-Genauigkeit ist zu 80 % der einfache Mittelwert aller Züge und zu 20 %
            das harmonische Mittel – grobe Fehler ziehen so zusätzlich nach unten. Die Werte sind so gewählt, dass sie an eigenen Partien möglichst nahe an Chess.com liegen (im Mittel etwa ±6 Punkte).
          </p>
          <p>
            <strong>Kategorien</strong> (eigene Regeln, Chess.com legt seine nicht offen; Verlust in Prozentpunkten Gewinnchance):
            Buch = Stellung steht in der Eröffnungsliste; Bester Zug = Engine-Zug; Ausgezeichnet ≤ 2; Gut &lt; 5; Ungenauigkeit ≥ 5; Fehler ≥ 10; Patzer ≥ 15;
            Brillant = bester oder fast bester Zug mit echtem Figurenopfer, danach mindestens ausgeglichen; Sehr gut = Engine-Zug, und jeder andere Zug wäre mindestens
            ein Fehler gewesen (ohne einfaches Zurückschlagen); Verpasste Chance = der Gegner hat gerade gepatzt und du gibst den Vorteil mit einem Fehler zurück.
            Ältere Partien bekommen „Sehr gut“ nach und nach im Hintergrund.
          </p>
          <p>
            <strong>Schlüsselmomente</strong>: bis zu zwei Brillant- oder Sehr-gut-Züge, dazu die Fehler mit dem größten Verlust an Gewinnchance – höchstens sechs.
          </p>
        </div>
      </details>
    </div>
  );
}
