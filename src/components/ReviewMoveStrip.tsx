import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MoveLabel } from '../db/schema';
import { MoveLabelIcon } from './MoveLabelIcon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type StripMove = { ply: number; number: string | null; text: string; label?: MoveLabel };

/**
 * Waagerechte Zugleiste der Partieanalyse: Züge mit Kategorie-Symbol, der aktuelle Zug wird in die Mitte gescrollt.
 * ‹ › blättern einen Halbzug; Wischen scrollt die Leiste.
 */
export function ReviewMoveStrip({ moves, current, onSelect }: { moves: StripMove[]; current: number; onSelect: (ply: number) => void }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`[data-ply="${current}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [current]);
  const last = moves.at(-1)?.ply ?? 0;
  return (
    <div className="flex items-center gap-1" data-testid="review-strip">
      <Button variant="ghost" size="icon-lg" aria-label="Zug zurück" onClick={() => onSelect(current - 1)} disabled={current <= 1}>
        <ChevronLeft className="size-5" />
      </Button>
      <ol ref={list} className="m-0 flex min-w-0 flex-1 list-none snap-x items-center gap-0.5 overflow-x-auto p-0 py-1 [scrollbar-width:none]" aria-label="Züge">
        {moves.map((m) => (
          <li key={m.ply} className="flex shrink-0 snap-center items-center">
            {m.number && <span className="pr-1 pl-1.5 text-sm text-muted-foreground tabular-nums">{m.number}</span>}
            <button
              type="button"
              data-ply={m.ply}
              data-testid="strip-move"
              aria-current={m.ply === current ? 'true' : undefined}
              className={cn(
                'flex items-center gap-1 rounded-md px-1.5 py-1 text-[15px] font-semibold whitespace-nowrap tabular-nums outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                m.ply === current && 'bg-muted ring-1 ring-brass',
              )}
              onClick={() => onSelect(m.ply)}
            >
              {m.label && <MoveLabelIcon label={m.label} className="size-4" title={false} />}
              {m.text}
            </button>
          </li>
        ))}
      </ol>
      <Button variant="ghost" size="icon-lg" aria-label="Zug vor" onClick={() => onSelect(current + 1)} disabled={current >= last}>
        <ChevronRight className="size-5" />
      </Button>
    </div>
  );
}
