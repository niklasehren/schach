import type { AnalysisRecord, GameRecord, Side } from '../db/schema';
import { keyMoments, LABEL_TEXT, labelCounts, REVIEW_ORDER, type MoveLabel } from '../analysis/labels';
import { MoveLabelIcon } from './MoveLabelIcon';
import { Button } from '@/components/ui/button';
import { Play } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Bezeichnung in der Übersicht (kürzer als im Kommentar) */
const reviewText = (l: MoveLabel) => (l === 'miss' ? 'Verpasst' : LABEL_TEXT[l]);

const pct = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(1).replace('.', ','));

/**
 * Übersicht einer analysierten Partie: beide Spieler mit Genauigkeit, Anzahl je Zug-Kategorie (mit Symbol),
 * Start der Zug-für-Zug-Analyse, Schlüsselmomente, Eröffnung. Keine Elo pro Partie (eine Partie sagt dafür zu wenig).
 * Erscheint, sobald die Kategorien berechnet sind (neue Analysen sofort, ältere werden im Hintergrund nachgetragen).
 */
export function GameReport({
  game,
  analysis,
  moveText,
  current,
  onPick,
  onStart,
}: {
  game: GameRecord;
  analysis: AnalysisRecord;
  /** Zug als Text je Halbzug (Index = Halbzug − 1), z. B. „12. Sxe5“ */
  moveText: string[];
  /** Angezeigte Stellung (Halbzug) */
  current: number;
  /** Zu einem Halbzug springen */
  onPick: (ply: number) => void;
  /** Zug-für-Zug-Analyse starten */
  onStart: () => void;
}) {
  if (!analysis.sides || !analysis.labelsVersion) {
    return <p className="text-muted-foreground" data-testid="report-pending">Der Bericht wird gerade berechnet …</p>;
  }
  const sides: Side[] = ['white', 'black'];
  const counts = { white: labelCounts(analysis.sides.white), black: labelCounts(analysis.sides.black) };
  const moments = keyMoments(analysis.sides);
  const pts = (x: number) => Math.round(x);
  const grid = 'grid grid-cols-[minmax(0,1fr)_4.5rem_1.75rem_4.5rem] items-center gap-x-2';
  return (
    <div className="flex flex-col gap-5" data-testid="game-report">
      <div className="flex flex-col gap-2">
        <div className={grid}>
          <span />
          {sides.map((s, i) => (
            <div key={s} className={cn('flex min-w-0 flex-col items-center gap-1 text-center', i === 1 && 'col-start-4')} data-testid={`report-player-${s}`}>
              <span
                className={cn(
                  'size-7 rounded-full border-2',
                  s === 'white' ? 'border-foreground/40 bg-[#f4f1ea]' : 'border-foreground/40 bg-[#1c1f1b]',
                  game.myColor === s && 'ring-2 ring-brass ring-offset-2 ring-offset-background',
                )}
                aria-hidden
              />
              <span className="w-full truncate text-sm font-semibold">{game.myColor === s ? 'Du' : game[s].name}</span>
              {game[s].rating ? <span className="text-xs text-muted-foreground tabular-nums">{game[s].rating}</span> : null}
            </div>
          ))}
        </div>
        <div className={grid}>
          <span className="text-[15px]">Genauigkeit</span>
          {sides.map((s, i) => (
            <span
              key={s}
              className={cn(
                'rounded-md border py-1 text-center font-heading text-[28px] leading-tight tabular-nums',
                i === 1 && 'col-start-4',
                game.myColor === s ? 'border-brass bg-card' : 'border-transparent bg-muted',
              )}
              data-testid={`accuracy-${s}`}
            >
              {pct(analysis.accuracy?.[s])}
            </span>
          ))}
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col border-y p-0 py-1.5 text-[15px] tabular-nums" aria-label="Züge nach Kategorie">
        {REVIEW_ORDER.map((l) => (
          <li key={l} className={cn(grid, 'py-0.5', counts.white[l] + counts.black[l] === 0 && 'text-muted-foreground opacity-60')} data-testid={`report-${l}`}>
            <span>{reviewText(l)}</span>
            <span className="text-center font-semibold" data-testid={`report-${l}-white`}>
              {counts.white[l]}
            </span>
            <MoveLabelIcon label={l} className="size-6 justify-self-center" />
            <span className="text-center font-semibold" data-testid={`report-${l}-black`}>
              {counts.black[l]}
            </span>
          </li>
        ))}
      </ul>
      {/* Bleibt unten in der Spalte sichtbar, auch wenn darunter weitergescrollt wird */}
      <div className="sticky bottom-0 z-10 -mt-2 border-t bg-background pt-3 pb-1 shadow-[0_-12px_16px_-8px_var(--background)]">
        <Button size="lg" className="h-12 w-full text-base" onClick={onStart} data-testid="review-start">
          <Play data-icon="inline-start" /> Partieanalyse starten
        </Button>
      </div>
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
                  <MoveLabelIcon label={k.label} className="size-5" title={false} />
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
