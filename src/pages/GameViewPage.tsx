import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpDown, ChevronLeft, ChevronRight, Download, Ellipsis, ExternalLink, Eye, Flag, NotebookPen, RotateCcw, Star } from 'lucide-react';
import { ResultMark } from '../components/GameRow';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { Chess, type Move } from 'chess.js';
import type { Config } from '@lichess-org/chessground/config';
import type { Color, Key } from '@lichess-org/chessground/types';
import { legalDests } from '../chess/game';
import type { DrawShape } from '@lichess-org/chessground/draw';
import { Board } from '../components/Board';
import { MoveList } from '../components/MoveList';
import { GameReport } from '../components/GameReport';
import { labelBoardSvg, MoveLabelIcon } from '../components/MoveLabelIcon';
import { ReviewMoveStrip } from '../components/ReviewMoveStrip';
import { GOOD_LABELS, judgeTry, reviewComment, type Perspective, type TryResult } from '../analysis/reviewComment';
import { NavControls } from '../components/NavControls';
import { PlayerBar } from '../components/PlayerBar';
import { materialInfo } from '../chess/material';
import {
  baseSeconds,
  formatClock,
  formatDateTime,
  formatTimeControl,
  myResultText,
  parseClock,
  scoreText,
  sourceText,
  terminationText,
} from '../chess/format';
import { getGame } from '../db/games';
import { downloadFile } from '../db/backup';
import { db, type AnalysisRecord, type GameRecord, type MoveAnalysis, type MoveClass, type MoveLabel, type PositionEval, type Side } from '../db/schema';
import { playLine } from '../analysis/explain';
import { pov, povChances, toPercent } from '../analysis/rules';
import { EvalBar } from '../components/EvalBar';
import { EvalChart } from '../components/EvalChart';
import { classDot, classText, ErrorCard, explainMove, markSym, moveNumber, VariationCard } from '../components/ErrorExplain';
import { summaryText } from '../analysis/analyze';
import { analysisQueue } from '../analysis/queue';
import { useQueueState } from '../analysis/useQueue';
import { toGermanSan } from '../chess/game';
import { moveNoun } from '../chess/moveWords';
import { useLive } from '../db/useLive';
import { href } from '../app/router';
import { hasMoves, OCCASION_LABELS, REASON_LABELS } from '../db/boardGames';

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');

type Parsed = { chess: Chess; moves: Move[]; startFen: string; clocks: (number | null)[] };

function parse(pgn: string): Parsed | null {
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    const moves = chess.history({ verbose: true });
    const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]));
    return {
      chess,
      moves,
      startFen: moves[0]?.before ?? chess.fen(),
      clocks: moves.map((m) => parseClock(comments.get(m.after))),
    };
  } catch {
    return null;
  }
}

/** Restzeit einer Farbe in der angezeigten Stellung: letzte Angabe nach einem eigenen Zug, sonst Grundzeit */
function clockAt(parsed: Parsed, ply: number, color: Color, base: number | null): string | undefined {
  const parity = color === 'white' ? 'w' : 'b';
  for (let i = ply - 1; i >= 0; i--) {
    if (parsed.moves[i].color === parity && parsed.clocks[i] !== null) return formatClock(parsed.clocks[i]!);
  }
  return parsed.clocks.some((c) => c !== null) && base !== null ? formatClock(base) : undefined;
}

export function GameViewPage({ id, ply }: { id: string; ply?: number }) {
  const game = useLive(() => getGame(id).then((g) => g ?? null), [id]);
  if (game === undefined) return <p className="text-muted-foreground">Lädt …</p>;
  if (game === null)
    return (
      <div className="flex flex-col items-start gap-3 px-3.5">
        <p className="text-muted-foreground">Diese Partie gibt es nicht (mehr).</p>
        <a className={buttonVariants({ variant: 'outline' })} href={href({ page: 'partien' })}>
          Zur Partienliste
        </a>
      </div>
    );
  // Brett-Eintrag ohne Züge: nichts zum Ansehen → Eintrag bearbeiten
  if (game.source === 'brett' && !hasMoves(game)) {
    window.location.replace(href({ page: 'brett', id: game.id }));
    return null;
  }
  return <GameView key={`${game.id}:${ply ?? 0}`} game={game} initialPly={ply ?? 0} />;
}

function GameView({ game, initialPly }: { game: GameRecord; initialPly: number }) {
  const parsed = useMemo(() => parse(game.pgn), [game.pgn]);
  const total = parsed?.moves.length ?? 0;
  const fens = useMemo(() => (parsed ? [parsed.startFen, ...parsed.moves.map((m) => m.after)] : []), [parsed]);
  // Start bei der Grundstellung (vor Zug 1)
  const [ply, setPly] = useState(Math.min(initialPly, parsed?.moves.length ?? 0));
  /** Engine-Variante, die gerade am Brett gezeigt wird (nicht gespielt) */
  const [variation, setVariation] = useState<{ base: number; moves: Move[]; step: number; kind?: 'best' | 'reply' } | null>(null);
  /** Zug-für-Zug-Analyse („Partieanalyse“): gezeigt wird die Stellung nach Halbzug ply */
  const [review, setReview] = useState(false);
  /** „Nochmal“: eigener Versuch in der Stellung vor dem Zug */
  const [retry, setRetry] = useState<{ status: 'try' | 'checking' | TryResult; tried?: string } | null>(null);
  const analysis = useLive(() => db.analyses.get(game.id).then((a) => a ?? null), [game.id]);
  const done = analysis?.status === 'done' && analysis.sides ? analysis : null;
  // Markiert werden meine Züge; bei „Gegen Freund“ (keine eigene Farbe) die beider Seiten
  const markedSides: Side[] = game.myColor ? [game.myColor] : ['white', 'black'];
  const markedMoves: MoveAnalysis[] = done ? markedSides.flatMap((s) => done.sides![s]).sort((a, b) => a.ply - b.ply) : [];
  const marks: Record<number, MoveClass> = {};
  for (const m of markedMoves) if (m.class) marks[m.ply] = m.class;
  const errors = markedMoves.filter((m) => m.class === 'mistake' || m.class === 'blunder');
  const firstError = errors[0];
  const nextError = errors.find((m) => m.ply - 1 > ply);
  const [orientation, setOrientation] = useState<Color>(game.myColor ?? 'white');
  // Ohne Sprung zu einer Stellung beginnt die Partie mit der Übersicht (Bericht), sonst bei den Fehlern
  const [tab, setTab] = useState<Tab>(initialPly > 0 ? 'fehler' : 'bericht');
  /** Alle Züge beider Seiten nach Halbzug (für Kategorien in der Partieanalyse) */
  const byPly = useMemo(() => {
    const out: Record<number, MoveAnalysis> = {};
    if (done) for (const m of [...done.sides!.white, ...done.sides!.black]) out[m.ply] = m;
    return out;
  }, [done]);
  const reviewMove = review && ply > 0 ? byPly[ply] : undefined;
  const reviewLabel: MoveLabel | undefined = reviewMove?.label;
  const startsWhite = parsed?.startFen.split(' ')[1] !== 'b';
  /** Wer Halbzug ply gezogen hat */
  const reviewMover: Side = (ply % 2 === 1) === startsWhite ? 'white' : 'black';
  const isGood = !reviewLabel || GOOD_LABELS.includes(reviewLabel);

  /** Markierter Zug, dessen Stellung davor gerade gezeigt wird (dort stehen Pfeile und Erklärung) */
  const upcoming = markedMoves.find((m) => m.ply === ply + 1 && m.class);
  /** Markierter Zug, nach dem gerade die Stellung gezeigt wird */
  const justPlayed = markedMoves.find((m) => m.ply === ply && m.class);

  const goTo = useCallback(
    (p: number) => {
      setVariation(null);
      setRetry(null);
      setPly(Math.max(0, Math.min(review ? 1 : 0, total), Math.min(total, p)));
    },
    [total, review],
  );
  const stepVariation = (to: number) => setVariation((v) => (v ? { ...v, step: Math.max(0, Math.min(v.moves.length, to)) } : v));

  // Fehlende/zu kurze Hauptvarianten nur für die markierten Stellungen nachrechnen
  const errorPositions = markedMoves.map((m) => m.ply - 1).join(',');
  useEffect(() => {
    if (!done || !errorPositions) return;
    const wanted: Record<number, string> = {};
    for (const i of errorPositions.split(',').map(Number)) wanted[i] = fens[i];
    void analysisQueue.ensurePv(game.id, wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!done, errorPositions, game.id]);

  // Partieanalyse: Varianten für „Anzeigen“ (nach dem Zug) und „Bester Zug“ (davor) bei Bedarf nachrechnen
  useEffect(() => {
    if (!done || !review || ply < 1 || isGood) return;
    void analysisQueue.ensurePv(game.id, { [ply - 1]: fens[ply - 1], [ply]: fens[ply] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!done, review, ply, isGood, game.id]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (variation) {
        const map: Record<string, number> = { ArrowLeft: variation.step - 1, ArrowRight: variation.step + 1, ArrowUp: 0, Home: 0, ArrowDown: variation.moves.length, End: variation.moves.length };
        if (e.key === 'Escape') setVariation(null);
        else if (e.key in map) stepVariation(map[e.key]);
        else return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const map: Record<string, number> = { ArrowLeft: ply - 1, ArrowRight: ply + 1, ArrowUp: 0, Home: 0, ArrowDown: total, End: total };
      if (e.key in map) {
        e.preventDefault();
        // Pfeiltasten blättern immer durch die Züge – auch wenn gerade ein Reiter den Fokus hat
        e.stopPropagation();
        goTo(map[e.key]);
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ply, total, goTo, variation]);

  const config = useMemo<Config>(() => {
    let fen: string;
    let last: { from: string; to: string } | undefined;
    const shapes: DrawShape[] = [];
    if (variation) {
      fen = variation.step === 0 ? fens[variation.base] : variation.moves[variation.step - 1].after;
      last = variation.step > 0 ? variation.moves[variation.step - 1] : undefined;
      const next = variation.moves[variation.step];
      if (next) shapes.push({ orig: next.from, dest: next.to, brush: 'good' });
    } else if (review && retry && ply > 0) {
      // Nochmal: Stellung vor dem Zug, die ziehende Seite ist dran; ein falscher Versuch bleibt als roter Pfeil stehen
      fen = fens[ply - 1];
      last = ply > 1 ? parsed!.moves[ply - 2] : undefined;
      if (retry.tried) shapes.push({ orig: retry.tried.slice(0, 2) as Key, dest: retry.tried.slice(2, 4) as Key, brush: 'bad' });
      if (retry.status === 'right' && reviewMove?.best) shapes.push({ orig: reviewMove.best.slice(0, 2) as Key, dest: reviewMove.best.slice(2, 4) as Key, brush: 'good' });
    } else if (review) {
      // Partieanalyse: Stellung nach dem Zug, Symbol auf der gezogenen Figur;
      // grün = besserer Zug (aus der Stellung davor), rot = stärkste Antwort des Gegners (was jetzt droht)
      fen = fens[ply] ?? new Chess().fen();
      last = ply > 0 ? parsed!.moves[ply - 1] : undefined;
      if (reviewMove && reviewLabel) {
        if (!isGood && reviewMove.best && reviewMove.best !== reviewMove.uci)
          shapes.push({ orig: reviewMove.best.slice(0, 2) as Key, dest: reviewMove.best.slice(2, 4) as Key, brush: 'good' });
        const reply = done?.evals[ply]?.best;
        if (['inaccuracy', 'mistake', 'blunder', 'miss'].includes(reviewLabel) && reply)
          shapes.push({ orig: reply.slice(0, 2) as Key, dest: reply.slice(2, 4) as Key, brush: 'bad' });
        shapes.push({ orig: reviewMove.uci.slice(2, 4) as Key, customSvg: { html: labelBoardSvg(reviewLabel) } });
      }
    } else {
      fen = fens[ply] ?? new Chess().fen();
      last = ply > 0 ? parsed!.moves[ply - 1] : undefined;
      // Vor einem markierten Zug: rot = gespielt, grün = besser
      if (upcoming) {
        shapes.push({ orig: upcoming.uci.slice(0, 2) as Key, dest: upcoming.uci.slice(2, 4) as Key, brush: 'bad' });
        if (upcoming.best && upcoming.best !== upcoming.uci) shapes.push({ orig: upcoming.best.slice(0, 2) as Key, dest: upcoming.best.slice(2, 4) as Key, brush: 'good' });
      }
    }
    const shown = new Chess(fen);
    const canTry = !variation && review && retry && (retry.status === 'try' || retry.status === 'wrong');
    return {
      fen: shown.fen(),
      orientation,
      turnColor: shown.turn() === 'w' ? 'white' : 'black',
      lastMove: last ? [last.from as Key, last.to as Key] : undefined,
      check: shown.inCheck() ? (shown.turn() === 'w' ? 'white' : 'black') : false,
      movable: canTry ? { color: shown.turn() === 'w' ? 'white' : 'black', dests: legalDests(shown) } : { color: undefined, dests: new Map() },
      drawable: { autoShapes: shapes },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fens, ply, orientation, variation, upcoming?.ply, upcoming?.best, review, retry, reviewMove, reviewLabel, isGood, done?.evals[ply]?.best]);

  if (!parsed) {
    return (
      <div className="flex flex-col items-start gap-3 px-3.5">
        <p className="text-muted-foreground">Die Partie konnte nicht gelesen werden.</p>
        <a className={buttonVariants({ variant: 'outline' })} href={href({ page: 'partien' })}>
          Zur Partienliste
        </a>
      </div>
    );
  }

  const material = materialInfo(parsed.chess, ply);
  const base = baseSeconds(game.timeControl);
  const bar = (color: Color) => {
    const p = game[color];
    const detail = p.rating ? String(p.rating) : p.detail;
    return (
      <PlayerBar
        player={{ name: p.name, detail, isEngine: !!p.isEngine }}
        color={color}
        captured={material.captured[color]}
        advantage={material.advantage[color]}
        active={false}
        clock={clockAt(parsed, ply, color, base)}
      />
    );
  };

  const headline = game.myResult ? myResultText[game.myResult] : game.result === '1/2-1/2' ? 'Remis' : game.result === '1-0' ? `${game.white.name} gewinnt` : `${game.black.name} gewinnt`;
  const meta = [formatDateTime(game.date), sourceText[game.source], game.timeControl ? formatTimeControl(game.timeControl) : null]
    .filter(Boolean)
    .join(', ');

  // Bewertung je Stellung (Weiß-Sicht, 0–100 %) für Balken und Kurve
  const whiteValues: (number | null)[] = fens.map((f, i) => (done?.evals[i] ? whitePercent(done.evals[i]!, f) : null));
  const evalIndex = variation ? variation.base : ply;
  const labels = parsed.moves.map((m, i) => `${moveNumber(i + 1, parsed.startFen)}${toGermanSan(m.san)}${marks[i + 1] ? markSym[marks[i + 1]] : ''}`);

  function exportPgn() {
    const name = `${game.white.name}-${game.black.name}-${new Date(game.date).toISOString().slice(0, 10)}`.replace(/[^\p{L}\p{N}_-]+/gu, '_');
    downloadFile(`${name}.pgn`, game.pgn.endsWith('\n') ? game.pgn : `${game.pgn}\n`, 'application/x-chess-pgn');
  }

  function showVariation(m: MoveAnalysis) {
    const pv = done?.evals[m.ply - 1]?.pv ?? (m.best ? [m.best] : []);
    const moves = playLine(fens[m.ply - 1], pv.slice(0, 6));
    if (moves.length) {
      setPly(m.ply - 1);
      setVariation({ base: m.ply - 1, moves, step: 1 });
    }
  }

  const errorCount = errors.length;
  const pickTab = (t: Tab) => setTab(t);

  /** Partieanalyse: Variante am Brett zeigen, ohne den gezeigten Zug zu wechseln */
  function showReviewLine(kind: 'best' | 'reply') {
    if (!done || !reviewMove) return;
    const base = kind === 'best' ? ply - 1 : ply;
    const pv = done.evals[base]?.pv ?? (kind === 'best' && reviewMove.best ? [reviewMove.best] : done.evals[base]?.best ? [done.evals[base]!.best!] : []);
    const moves = playLine(fens[base], pv.slice(0, 6));
    if (moves.length) {
      setRetry(null);
      setVariation({ base, moves, step: 1, kind });
    }
  }

  /** Nochmal: Versuch prüfen (Engine-Zug, Matt oder höchstens 3 Punkte schlechter) */
  async function onTry(from: Key, to: Key) {
    if (!done || !reviewMove || !retry) return;
    const before = fens[ply - 1];
    const c = new Chess(before);
    const piece = c.get(from as never);
    const promo = piece?.type === 'p' && (to[1] === '8' || to[1] === '1') ? 'q' : undefined;
    const uci = from + to + (promo ?? '');
    setRetry({ status: 'checking', tried: undefined });
    try {
      const res = await judgeTry(before, uci, reviewMove.best, done.evals[ply - 1]!, (f) => analysisQueue.evaluate(f));
      setRetry({ status: res, tried: res === 'wrong' ? uci : undefined });
    } catch {
      setRetry({ status: 'wrong', tried: uci });
    }
  }

  if (review && done) {
    const perspective: Perspective = !game.myColor ? 'neutral' : game.myColor === reviewMover ? 'me' : 'opp';
    const comment =
      reviewMove && reviewLabel
        ? reviewComment({
            move: reviewMove,
            label: reviewLabel,
            mover: reviewMover,
            perspective,
            fenBefore: fens[ply - 1],
            fenAfter: fens[ply],
            evalAfter: done.evals[ply],
            explanation: perspective === 'me' && reviewMove.class ? explainMove(reviewMove, fens, done, parsed.moves[ply - 2]) : null,
            opening: done.opening?.name,
          })
        : null;
    const stripMoves = parsed.moves.map((m, i) => ({
      ply: i + 1,
      number: (i + 1) % 2 === 1 === startsWhite ? moveNumber(i + 1, parsed.startFen).trim() : i === 0 ? moveNumber(1, parsed.startFen).trim() : null,
      text: toGermanSan(m.san),
      label: byPly[i + 1]?.label,
    }));
    const atEnd = ply >= total;
    const exitReview = () => {
      setVariation(null);
      setRetry(null);
      setReview(false);
      setTab('bericht');
    };
    const tryText =
      retry?.status === 'checking'
        ? 'Wird geprüft …'
        : retry?.status === 'right'
          ? 'Richtig! Das ist ein guter Zug.'
          : retry?.status === 'wrong'
            ? 'Nicht der beste Zug – noch einmal?'
            : `Finde einen besseren Zug für ${reviewMover === 'white' ? 'Weiß' : 'Schwarz'}.`;
    return (
      <div
        className={cn(
          'analysis-layout review-layout grid w-full animate-in grid-cols-1 items-start gap-3 fade-in-0 md:w-auto md:grid-cols-[auto_420px] md:grid-rows-[auto_auto_1fr] md:gap-x-7',
          "[grid-template-areas:'head'_'bubble'_'board'_'controls'] md:[grid-template-areas:'board_head'_'board_bubble'_'board_controls']",
          variation && 'in-variation',
        )}
        data-testid="review"
      >
        <header className="flex items-center gap-2 [grid-area:head] max-md:px-3.5">
          <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={exitReview} data-testid="review-exit">
            <ArrowLeft data-icon="inline-start" /> Übersicht
          </Button>
          <h2 className="font-heading text-2xl">Partieanalyse</h2>
        </header>

        <section className="[grid-area:bubble] max-md:px-3.5" aria-live="polite">
          {variation ? (
            <VariationCard
              fen={fens[variation.base]}
              moves={variation.moves}
              step={variation.step}
              onStep={stepVariation}
              onClose={() => setVariation(null)}
              title={variation.kind === 'reply' ? 'Antwort des Gegners (Engine)' : 'Bester Zug (Engine)'}
              subtitle={variation.kind === 'reply' ? 'so geht es nach dem gespielten Zug am besten weiter' : 'nicht gespielt – so wäre es besser weitergegangen'}
              closeLabel="Zurück zum Zug"
            />
          ) : (
            <div className="relative rounded-xl border bg-card p-3.5 shadow-sm" data-testid="review-bubble">
              {retry ? (
                <div className="flex items-center gap-2.5" data-testid="review-try">
                  <RotateCcw className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <p className="text-base font-semibold" data-testid="review-try-text" data-status={retry.status}>
                    {tryText}
                  </p>
                </div>
              ) : comment && reviewLabel ? (
                <>
                  <div className="flex items-start gap-2.5">
                    <MoveLabelIcon label={reviewLabel} className="mt-0.5 size-7" />
                    <p className="flex-1 text-[17px] leading-snug font-semibold" data-testid="review-headline">
                      {comment.headline}
                    </p>
                    <span className="rounded-md bg-muted px-2 py-0.5 text-[15px] font-semibold tabular-nums" data-testid="review-eval">
                      {done.evals[ply] ? evalLabel(done.evals[ply]!, fens[ply]) : '–'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-base leading-relaxed" data-testid="review-text">
                    {comment.sentences.join(' ')}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">Ausgangsstellung</p>
              )}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-0.5 [grid-area:board] md:gap-1.5">
          <div className="max-md:px-3.5 md:pl-[calc(var(--evalbar)+10px)]">{bar(other(orientation))}</div>
          <div className="board-area relative flex max-md:flex-col md:gap-2.5">
            <EvalBar
              white={whiteValues[variation ? variation.base : retry ? ply - 1 : ply]}
              label={(() => {
                const i = variation ? variation.base : retry ? ply - 1 : ply;
                return done.evals[i] ? evalLabel(done.evals[i]!, fens[i]) : null;
              })()}
              orientation={orientation}
            />
            <Board
              config={config}
              onMove={(from, to) => void onTry(from, to)}
              badge={!variation && !retry && reviewMove && reviewLabel ? `${reviewMove.uci.slice(2, 4)}:${reviewLabel}` : undefined}
            />
            {variation && (
              <Badge className="variation-badge pointer-events-none absolute top-2.5 right-2.5 z-10 bg-brass text-brass-foreground max-md:top-8">Variante</Badge>
            )}
          </div>
          <div className="max-md:px-3.5 md:pl-[calc(var(--evalbar)+10px)]">{bar(orientation)}</div>
        </section>

        <section className="flex flex-col gap-3 [grid-area:controls] max-md:px-3 max-md:pb-2">
          <ReviewMoveStrip moves={stripMoves} current={ply} onSelect={goTo} />
          <div className="grid grid-cols-4 gap-2">
            <Button variant="outline" className="h-14 flex-col gap-0.5 text-sm" onClick={() => { setVariation(null); setRetry({ status: 'try' }); }} disabled={isGood || !!retry} data-testid="review-retry">
              <RotateCcw className="size-5" /> Nochmal
            </Button>
            <Button variant="outline" className="h-14 flex-col gap-0.5 text-sm" onClick={() => showReviewLine('reply')} disabled={isGood || !done.evals[ply]?.best} data-testid="review-show">
              <Eye className="size-5" /> Anzeigen
            </Button>
            <Button variant="outline" className="h-14 flex-col gap-0.5 text-sm" onClick={() => showReviewLine('best')} disabled={isGood || !reviewMove?.best} data-testid="review-best">
              <Star className="size-5" /> Bester Zug
            </Button>
            <Button className="h-14 flex-col gap-0.5 text-sm" onClick={() => (atEnd ? exitReview() : goTo(ply + 1))} data-testid="review-next">
              <ChevronRight className="size-5" /> {atEnd ? 'Fertig' : 'Nächster'}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className={cn('analysis-layout grid w-full animate-in grid-cols-1 items-start gap-3 fade-in-0 md:w-auto md:grid-cols-[auto_420px] md:gap-7', variation && 'in-variation')}>
      <section className="flex flex-col gap-0.5 md:gap-1.5">
        <div className="max-md:px-3.5 md:pl-[calc(var(--evalbar)+10px)]">{bar(other(orientation))}</div>
        <div className="board-area relative flex max-md:flex-col md:gap-2.5">
          <EvalBar
            white={done ? whiteValues[evalIndex] : null}
            label={done?.evals[evalIndex] ? evalLabel(done.evals[evalIndex]!, fens[evalIndex]) : null}
            orientation={orientation}
          />
          <Board config={config} onMove={() => {}} />
          {variation && (
            <Badge className="variation-badge pointer-events-none absolute top-2.5 right-2.5 z-10 bg-brass text-brass-foreground max-md:top-8">Variante</Badge>
          )}
        </div>
        <div className="max-md:px-3.5 md:pl-[calc(var(--evalbar)+10px)]">{bar(orientation)}</div>
        <div className="grid grid-cols-4 gap-2 max-md:px-3 max-md:pt-1.5 md:grid-cols-[repeat(4,54px)_1fr] md:pl-[calc(var(--evalbar)+10px)]">
          <NavControls ply={ply} last={total} onGo={goTo} className="contents" />
          {done && (
            <Button
              size="lg"
              className="h-12 text-[15px] max-md:col-span-4"
              onClick={() => {
                if (nextError) {
                  goTo(nextError.ply - 1);
                  pickTab('fehler');
                }
              }}
              disabled={!nextError}
              data-testid="next-error"
            >
              <Flag data-icon="inline-start" />
              {nextError ? 'Nächster Fehler' : errorCount ? 'Kein weiterer Fehler' : 'Keine Fehler'}
            </Button>
          )}
        </div>
      </section>

      <section className="side-panel flex flex-col overflow-hidden max-md:mx-4 max-md:mt-3 max-md:border-t md:h-(--side-h) md:min-h-[460px] md:border-l md:pl-7" aria-label="Analyse">
        <header className="flex items-start gap-2.5 pt-3 pb-3 md:pt-0">
          <a
            className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), '-ml-2 shrink-0 text-muted-foreground max-md:hidden')}
            href={href({ page: 'partien' })}
            aria-label="Alle Partien"
            title="Alle Partien"
          >
            <ChevronLeft />
          </a>
          <div className="flex min-w-0 flex-1 items-start gap-2.5" data-testid="game-header">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="flex flex-wrap items-baseline gap-x-2.5">
                <ResultMark result={game.myResult} className="font-heading text-[28px] leading-tight">
                  {headline}
                </ResultMark>
                <span className="text-[15px] text-muted-foreground">
                  {scoreText(game.result)} durch {terminationText[game.termination]}
                </span>
              </span>
              <span className="truncate text-[15px] text-muted-foreground max-md:whitespace-nowrap md:whitespace-normal">{meta}</span>
              {game.board && (
                <span className="text-[15px] text-muted-foreground" data-testid="board-info">
                  {[OCCASION_LABELS[game.board.occasion], ...game.board.reasons.map((r) => REASON_LABELS[r])].join(', ')}
                  {game.board.note && <> – „{game.board.note}“</>}
                </span>
              )}
              {(done?.opening || game.opening || game.eco) && (
                <span className="truncate text-[15px] text-muted-foreground max-md:whitespace-nowrap md:whitespace-normal" data-testid="game-opening">
                  {done?.opening ? `${done.opening.eco}, ${done.opening.name}` : [game.eco, game.opening].filter(Boolean).join(', ')}
                </span>
              )}
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="text-muted-foreground" aria-label="Weitere Aktionen" data-testid="more-menu" />}>
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              <DropdownMenuItem onClick={() => setOrientation(other)}>
                <ArrowUpDown /> Brett drehen
              </DropdownMenuItem>
              <DropdownMenuItem onClick={exportPgn}>
                <Download /> PGN exportieren
              </DropdownMenuItem>
              {game.source === 'brett' && (
                <DropdownMenuItem onClick={() => (window.location.hash = href({ page: 'brett', id: game.id }))}>
                  <NotebookPen /> Brett-Eintrag bearbeiten
                </DropdownMenuItem>
              )}
              {game.source === 'chesscom' && game.externalId && (
                <DropdownMenuItem onClick={() => window.open(game.externalId, '_blank', 'noreferrer')}>
                  <ExternalLink /> Auf Chess.com öffnen
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <Tabs value={tab} onValueChange={(v) => pickTab(v as Tab)} className="min-h-0 flex-1 gap-0">
          <TabsList variant="line" className="h-11 w-full justify-start border-b px-0" aria-label="Ansicht">
            <TabsTrigger value="fehler" className="flex-none px-3 text-[15px]" data-testid="tab-fehler">
              Fehler
              {errorCount > 0 && <span className="font-normal text-muted-foreground tabular-nums">{errorCount}</span>}
            </TabsTrigger>
            <TabsTrigger value="bericht" className="flex-none px-3 text-[15px]" data-testid="tab-bericht">
              Bericht
            </TabsTrigger>
            <TabsTrigger value="zuege" className="flex-none px-3 text-[15px]" data-testid="tab-zuege">
              Züge
            </TabsTrigger>
            <TabsTrigger value="verlauf" className="flex-none px-3 text-[15px]" data-testid="tab-verlauf">
              Verlauf
            </TabsTrigger>
          </TabsList>

          <TabsContent value="fehler" className="flex min-h-0 animate-in flex-col gap-4 overflow-y-auto py-4 pr-1 text-base fade-in-0">
            {!done && <AnalysisBox game={game} analysis={analysis} />}
            {done && variation && (
              <VariationCard fen={fens[variation.base]} moves={variation.moves} step={variation.step} onStep={stepVariation} onClose={() => setVariation(null)} />
            )}
            {done && !variation && upcoming && (
              <ErrorCard
                move={upcoming}
                moveLabel={labels[upcoming.ply - 1]}
                fenBefore={fens[upcoming.ply - 1]}
                explanation={explainMove(upcoming, fens, done, parsed.moves[upcoming.ply - 2])}
                canShowLine={!!(done.evals[upcoming.ply - 1]?.pv?.length || upcoming.best)}
                onShowLine={() => showVariation(upcoming)}
              />
            )}
            {done && !variation && !upcoming && justPlayed && (
              <p
                className="flex flex-wrap items-center gap-x-2 gap-y-1"
                data-testid="move-note"
              >
                <span className={cn('size-2 rounded-full', classDot[justPlayed.class!])} aria-hidden />
                <strong>
                  {labels[justPlayed.ply - 1]} {classText[justPlayed.class!]}
                </strong>
                <span className="text-muted-foreground">({moveNoun(parsed.moves[justPlayed.ply - 1])})</span>
                <Button variant="link" className="h-auto p-0 text-[length:inherit] font-semibold whitespace-normal underline" onClick={() => goTo(justPlayed.ply - 1)}>
                  Stellung davor mit Pfeilen und Erklärung
                </Button>
              </p>
            )}
            {done && !variation && !upcoming && (
              <>
                {!justPlayed && <AnalysisBox game={game} analysis={analysis} />}
                <ErrorList moves={errors} labels={labels} current={ply} onPick={(m) => goTo(m.ply - 1)} />
              </>
            )}
            {done && (
              <Button variant="outline" size="sm" className="self-start" onClick={() => firstError && goTo(firstError.ply - 1)} disabled={!firstError} data-testid="first-error">
                {firstError ? 'Zum ersten Fehler' : 'Keine Fehler gefunden'}
              </Button>
            )}
          </TabsContent>
          <TabsContent value="bericht" className="flex min-h-0 animate-in flex-col gap-4 overflow-y-auto py-4 pr-1 text-base fade-in-0">
            {done ? (
              <GameReport
                game={game}
                analysis={done}
                moveText={labels}
                current={ply}
                onPick={goTo}
                onStart={() => {
                  setVariation(null);
                  setRetry(null);
                  setReview(true);
                  setPly(Math.min(1, total));
                }}
              />
            ) : (
              <AnalysisBox game={game} analysis={analysis} />
            )}
          </TabsContent>
          <TabsContent value="zuege" className="flex min-h-0 flex-col overflow-y-auto">
            <MoveList moves={parsed.moves.map((m) => m.san)} currentPly={ply} onSelect={goTo} marks={marks} />
          </TabsContent>
          <TabsContent value="verlauf" className="flex min-h-0 animate-in flex-col gap-4 overflow-y-auto py-4 pr-1 fade-in-0">
            {done ? (
              <>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[15px] text-muted-foreground tabular-nums" data-testid="eval-readout">
                  <span>{variation ? 'Bewertung vor der Variante' : 'Bewertung'}</span>
                  <strong className="text-2xl text-foreground">{done.evals[evalIndex] ? evalLabel(done.evals[evalIndex]!, fens[evalIndex]) : '–'}</strong>
                  {whiteValues[evalIndex] !== null && <span>· Gewinnchance Weiß {Math.round(whiteValues[evalIndex]!)} %</span>}
                </div>
                <EvalChart values={whiteValues} marks={marks} labels={labels} current={evalIndex} onSelect={goTo} />
                <AnalysisBox game={game} analysis={analysis} />
              </>
            ) : (
              <AnalysisBox game={game} analysis={analysis} />
            )}
          </TabsContent>
        </Tabs>
      </section>
    </div>
  );
}

type Tab = 'fehler' | 'bericht' | 'zuege' | 'verlauf';

/** Liste meiner Fehler und Patzer zum Anspringen */
function ErrorList({ moves, labels, current, onPick }: { moves: MoveAnalysis[]; labels: string[]; current: number; onPick: (m: MoveAnalysis) => void }) {
  if (moves.length === 0) return null;
  return (
    <ol className="m-0 flex list-none flex-col p-0" data-testid="error-list">
      {moves.map((m) => (
        <li key={m.ply} className="border-t first:border-t-0">
          <Button
            variant="ghost"
            className={cn(
              '-mx-2 h-auto w-[calc(100%+1rem)] flex-wrap justify-start gap-x-2.5 gap-y-1 rounded-md px-2 py-2.5 text-left text-[length:inherit] font-normal whitespace-normal',
              current === m.ply - 1 && 'bg-muted dark:bg-muted',
            )}
            onClick={() => onPick(m)}
          >
            <span className={cn('size-2 shrink-0 rounded-full', classDot[m.class!])} aria-hidden />
            <strong className="tabular-nums">{labels[m.ply - 1]}</strong>
            <span className="text-muted-foreground">
              {[classText[m.class!], m.hanging && 'Figur eingestellt', m.allowedMate && 'Matt zugelassen', m.timeTrouble && 'Zeitnot'].filter(Boolean).join(', ')}
            </span>
          </Button>
        </li>
      ))}
    </ol>
  );
}

/** Gewinnchance für Weiß in Prozent; in einer Mattstellung ist die Seite am Zug matt */
function whitePercent(ev: PositionEval, fen: string): number {
  const whiteToMove = fen.split(' ')[1] === 'w';
  if (ev.mate === 0) return whiteToMove ? 0 : 100;
  return toPercent(povChances(pov(ev, 'white')));
}

/** „+0,9“, „−1,4“, „#3“ (Weiß setzt matt), „−#2“ */
function evalLabel(ev: PositionEval, fen: string): string {
  if (ev.mate === 0) return fen.split(' ')[1] === 'w' ? '0-1' : '1-0';
  if (ev.mate !== undefined) return ev.mate > 0 ? `#${ev.mate}` : `−#${-ev.mate}`;
  const v = (ev.cp ?? 0) / 100;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1).replace('.', ',')}`;
}

/** Zusammenfassung der Analyse bzw. ihr Stand */
function AnalysisBox({ game, analysis }: { game: GameRecord; analysis: AnalysisRecord | null | undefined }) {
  const queue = useQueueState();
  if (analysis === undefined) return null;
  if (analysis?.status === 'done' && analysis.summary) {
    const sides: Side[] = game.myColor ? [game.myColor] : ['white', 'black'];
    const depth = 'depth' in analysis.limit ? `Tiefe ${analysis.limit.depth}` : `${analysis.limit.movetime} ms/Stellung`;
    return (
      <div className="flex flex-col gap-1 border-t pt-3" data-testid="analysis-summary">
        {sides.map((s) => (
          <p key={s}>
            <strong>{game.myColor ? 'Deine Fehler' : game[s].name}:</strong> {summaryText(analysis.summary![s])}
          </p>
        ))}
        <span className="text-sm text-muted-foreground">
          Stockfish, {depth}
          {analysis.baseTime === null && game.timeClass === 'daily' ? ', Fernschach: keine Zeitnot-Auswertung' : ''}
        </span>
      </div>
    );
  }
  if (analysis?.status === 'failed') return <p className="border-t pt-3 text-muted-foreground">Diese Partie konnte nicht analysiert werden.</p>;
  const running = queue.current?.gameId === game.id;
  return (
    <div className="flex flex-col items-start gap-2 text-muted-foreground" data-testid="analysis-pending">
      {running ? (
        <span>
          Wird gerade analysiert … Stellung {Math.min(queue.current!.position + 1, queue.current!.positions)} von {queue.current!.positions}
        </span>
      ) : (
        <>
          <span>Noch nicht analysiert.</span>
          <Button variant="outline" size="sm" onClick={() => analysisQueue.prioritize(game.id)}>
            Als Nächstes analysieren
          </Button>
          {queue.status === 'paused' && <span className="text-sm">Die Analyse ist pausiert (Weiter unter „Partien“).</span>}
        </>
      )}
    </div>
  );
}

