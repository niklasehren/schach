import { Chess, type Move } from 'chess.js';
import type { AnalysisRecord, MoveAnalysis, MoveClass, Side } from '../db/schema';
import { explain, winWords, type Explanation } from '../analysis/explain';
import { pov } from '../analysis/rules';
import { toGermanSan } from '../chess/game';
import { moveNoun, uciMove } from '../chess/moveWords';
import { RichText } from './RichText';
import { ChevronLeft, ChevronRight, Lightbulb, Play, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';

const explainTrigger = 'py-2 text-base font-bold hover:no-underline';
const explainContent = 'pb-3 text-base leading-relaxed';
import { cn } from '@/lib/utils';

/** Zugbewertung nur als kleiner Farbpunkt (Patzer rot, Fehler orange, Ungenauigkeit blau) */
export const classDot: Record<MoveClass, string> = { blunder: 'bg-blunder', mistake: 'bg-mistake', inaccuracy: 'bg-inaccuracy' };
const classColor: Record<MoveClass, { dot: string }> = {
  blunder: { dot: classDot.blunder },
  mistake: { dot: classDot.mistake },
  inaccuracy: { dot: classDot.inaccuracy },
};

export const markSym: Record<MoveClass, string> = { blunder: '??', mistake: '?', inaccuracy: '?!' };

/** „7. “ bzw. „7… “ für einen Halbzug */
export function moveNumber(ply: number, startFen: string): string {
  const [, turn, , , , full] = startFen.split(' ');
  const offset = turn === 'b' ? 1 : 0;
  const index = ply - 1 + offset;
  const n = Number(full || 1) + Math.floor(index / 2);
  return index % 2 === 0 ? `${n}. ` : `${n}… `;
}

export function explainMove(m: MoveAnalysis, fens: string[], a: AnalysisRecord, last?: Move): Explanation {
  const mover: Side = new Chess(fens[m.ply - 1]).turn() === 'w' ? 'white' : 'black';
  const before = a.evals[m.ply - 1];
  const after = a.evals[m.ply];
  if (!before || !after) return { played: [], better: [], merke: null };
  return explain({
    fenBefore: fens[m.ply - 1],
    played: m.uci,
    bestPv: before.pv ?? (m.best ? [m.best] : []),
    replyPv: after.pv ?? [],
    before: pov(before, mover),
    after: pov(after, mover),
    lastMove: last ? { fen: fens[m.ply - 2], uci: last.from + last.to + (last.promotion ?? '') } : undefined,
  });
}

export const classText: Record<MoveClass, string> = { blunder: 'Patzer', mistake: 'Fehler', inaccuracy: 'Ungenauigkeit' };

/** Erklärung zu einem markierten Zug, gezeigt in der Stellung davor (mit Pfeilen am Brett) */
export function ErrorCard({
  move,
  moveLabel,
  fenBefore,
  explanation,
  canShowLine,
  onShowLine,
}: {
  move: MoveAnalysis;
  moveLabel: string;
  /** Stellung vor dem Zug – damit beide Züge in Worten (Figur, von, nach) genannt werden können */
  fenBefore: string;
  explanation: Explanation;
  canShowLine: boolean;
  onShowLine: () => void;
}) {
  const tags = [move.hanging && 'Figur eingestellt', move.allowedMate && 'Matt zugelassen', move.missedMate && 'Matt übersehen', move.timeTrouble && 'in Zeitnot'].filter(Boolean);
  const playedMove = uciMove(fenBefore, move.uci);
  const bestMove = move.best ? uciMove(fenBefore, move.best) : null;
  const san = playedMove ? moveNoun(playedMove) : toGermanSan(move.san);
  const best = bestMove ? moveNoun(bestMove) : move.bestSan ? toGermanSan(move.bestSan) : null;
  return (
    <section
      className="error-card flex animate-in flex-col gap-3 text-base leading-relaxed fade-in-0"
      data-testid="error-card"
      aria-label="Fehleranalyse"
    >
      <header className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2.5 font-heading text-[28px] leading-tight font-normal">
          <span className={cn('size-2.5 shrink-0 rounded-full', classColor[move.class!].dot)} aria-hidden />
          {moveLabel} – {classText[move.class!]}
        </h2>
        {tags.length > 0 && <span className="font-semibold">{tags.join(', ')}</span>}
        <span className="text-[15px] text-muted-foreground" data-testid="win-words">
          {winSentence(move.winBefore, move.winAfter)} (Gewinnchance {Math.round(move.winBefore)} % → {Math.round(move.winAfter)} %)
        </span>
      </header>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[15px] text-muted-foreground">
        <li className="flex items-center gap-2.5">
          <span className="h-1.5 w-6 shrink-0 rounded-full bg-[#e53935]" aria-hidden /> <span data-testid="legend-played">dein Zug: {san}</span>
        </li>
        {best && (
          <li className="flex items-center gap-2.5">
            <span className="h-1.5 w-6 shrink-0 rounded-full bg-[#1f9d55]" aria-hidden /> <span data-testid="legend-best">besser: {best}</span>
          </li>
        )}
      </ul>
      {/* Erklärung als shadcn-Accordion: alle Teile offen, einzeln zuklappbar. key → bei jedem Fehler wieder alles offen */}
      {(explanation.played.length > 0 || (best && explanation.better.length > 0)) && (
        <Accordion key={`${moveLabel}-${move.uci}`} multiple defaultValue={['played', 'better']}>
          {explanation.played.length > 0 && (
            <AccordionItem value="played">
              <AccordionTrigger className={explainTrigger}>Warum dein Zug schlecht ist</AccordionTrigger>
              <AccordionContent className={explainContent}>
                <ul className="flex list-disc flex-col gap-1.5 pl-5" data-testid="explain-played">
                  {explanation.played.map((item) => (
                    <li key={item.text}>
                      <RichText text={item.text} />
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
          )}
          {best && explanation.better.length > 0 && (
            <AccordionItem value="better">
              <AccordionTrigger className={explainTrigger}>Was der bessere Zug bringt</AccordionTrigger>
              <AccordionContent className={explainContent}>
                <ul className="flex list-disc flex-col gap-1.5 pl-5" data-testid="explain-better">
                  {explanation.better.map((item) => (
                    <li key={item.text}>
                      <RichText text={item.text} />
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
          )}
        </Accordion>
      )}
      {explanation.merke && (
        <p className="merke border-t pt-3" data-testid="merke">
          <strong>Merke:</strong> {explanation.merke}
        </p>
      )}
      {canShowLine && (
        <Button variant="outline" size="lg" className="h-11 self-start text-[15px]" onClick={onShowLine} data-testid="show-line">
          <Play data-icon="inline-start" /> Beste Fortsetzung zeigen
        </Button>
      )}
    </section>
  );
}

/** Engine-Variante Schritt für Schritt – deutlich als „nicht gespielt“ gekennzeichnet */
export function VariationCard({
  fen,
  moves,
  step,
  onStep,
  onClose,
  title = 'Variante (Engine)',
  subtitle = 'nicht gespielt – so wäre es besser weitergegangen',
  closeLabel = 'Zurück zur Partie',
}: {
  fen: string;
  moves: Move[];
  step: number;
  onStep: (s: number) => void;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  closeLabel?: string;
}) {
  const [, turn, , , , full] = fen.split(' ');
  let n = Number(full) || 1;
  let white = turn === 'w';
  return (
    <section className="variation-card flex animate-in flex-col gap-3 fade-in-0" data-testid="variation" aria-label="Variante">
      <header className="flex flex-col">
        <strong className="flex items-center gap-1.5 font-heading text-[26px] leading-tight font-normal">
          <Lightbulb className="size-5 text-brass-text" /> {title}
        </strong>
        <span className="text-[15px] text-muted-foreground">{subtitle}</span>
      </header>
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-1 gap-y-0.5 p-0 tabular-nums">
        {moves.map((m, i) => {
          const num = white ? `${n}.` : i === 0 ? `${n}…` : '';
          if (!white) n++;
          white = !white;
          return (
            <li key={i} className="flex items-center gap-0.5">
              {num && <span className="text-muted-foreground">{num}</span>}
              <Button
                variant="ghost"
                className={cn('movelist-move h-auto rounded-md px-2 py-0.5 text-[length:inherit] font-normal', step === i + 1 && 'is-current bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground dark:hover:bg-primary')}
                onClick={() => onStep(i + 1)}
                data-testid="variation-move"
              >
                {toGermanSan(m.san)}
              </Button>
            </li>
          );
        })}
      </ol>
      <div className="grid grid-cols-2 gap-1.5">
        <Button variant="outline" size="lg" className="h-11" aria-label="Variante zurück" onClick={() => onStep(step - 1)} disabled={step === 0}>
          <ChevronLeft className="size-5" />
        </Button>
        <Button variant="outline" size="lg" className="h-11" aria-label="Variante vor" onClick={() => onStep(step + 1)} disabled={step >= moves.length}>
          <ChevronRight className="size-5" />
        </Button>
      </div>
      <Button variant="secondary" size="lg" className="h-11" onClick={onClose} data-testid="close-line">
        <X data-icon="inline-start" /> {closeLabel}
      </Button>
    </section>
  );
}

/** „Vorher ausgeglichen, danach klar schlechter für dich“ */
export function winSentence(before: number, after: number): string {
  const a = winWords(before);
  const b = winWords(after);
  const fmt = (w: string) => (w === 'ausgeglichen' || w === 'gewonnen' || w === 'verloren' ? w : `${w} für dich`);
  if (a === b) return `Die Stellung bleibt ${fmt(a)}`;
  return `Vorher ${fmt(a)}, danach ${fmt(b)}`;
}
