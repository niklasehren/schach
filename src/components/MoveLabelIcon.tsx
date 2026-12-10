import type { MoveLabel } from '../db/schema';
import { LABEL_TEXT } from '../analysis/labels';
import { cn } from '@/lib/utils';

/**
 * Symbol je Zug-Kategorie: runde Plakette mit Zeichen, damit die Bedeutung nie nur an der Farbe hängt.
 * Dieselbe Grafik für Übersicht, Zugleiste, Kommentar und Brett (dort über chessground customSvg).
 * Farben unabhängig vom Hell/Dunkel-Modus (die Plakette liegt auch auf dem Brett); geprüft: Zeichen gegen Fläche ≥ 4,5 : 1,
 * ähnliche Flächen bei Rot-Grün-Schwäche haben verschiedene Zeichen. Fehlerfarben wie die bisherigen Markierungen
 * (Patzer rot, Fehler orange, Ungenauigkeit blau).
 */
export const LABEL_STYLE: Record<MoveLabel, { fill: string; ink: string }> = {
  brilliant: { fill: '#e0b24f', ink: '#1c1f1b' },
  great: { fill: '#1d5a43', ink: '#ffffff' },
  best: { fill: '#2f7d4f', ink: '#ffffff' },
  excellent: { fill: '#7fbf8f', ink: '#13261b' },
  good: { fill: '#b9b6ab', ink: '#1c1f1b' },
  book: { fill: '#d6c49a', ink: '#1c1f1b' },
  inaccuracy: { fill: '#2f6aa8', ink: '#ffffff' },
  mistake: { fill: '#b4600a', ink: '#ffffff' },
  miss: { fill: '#7d3c8c', ink: '#ffffff' },
  blunder: { fill: '#b3261e', ink: '#ffffff' },
};

const TEXT: Partial<Record<MoveLabel, string>> = { brilliant: '!!', great: '!', inaccuracy: '?!', mistake: '?', blunder: '??' };

// Linien-Symbole (Lucide, ISC-Lizenz), 24er-Raster
const LUCIDE: Partial<Record<MoveLabel, { d: string; fill?: boolean }>> = {
  best: {
    fill: true,
    d: 'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z',
  },
  excellent: {
    d: 'M7 10v12 M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z',
  },
  good: { d: 'M20 6 9 17l-5-5' },
  book: { d: 'M12 7v14 M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z' },
  miss: { d: 'M18 6 6 18 M6 6l12 12' },
};

/** Plakette als SVG-Inhalt im Raster 0–100 (Kreis mit Zeichen) */
export function labelBadgeSvg(label: MoveLabel): string {
  const { fill, ink } = LABEL_STYLE[label];
  const circle = `<circle cx="50" cy="50" r="46" fill="${fill}" stroke="rgba(0,0,0,0.45)" stroke-width="5"/>`;
  const text = TEXT[label];
  if (text) {
    const size = text.length > 1 ? 58 : 66;
    return `${circle}<text x="50" y="52" text-anchor="middle" dominant-baseline="central" font-family="Instrument Sans Variable, system-ui, sans-serif" font-weight="800" font-size="${size}" letter-spacing="-3" fill="${ink}">${text}</text>`;
  }
  const icon = LUCIDE[label]!;
  const paint = icon.fill ? `fill="${ink}" stroke="${ink}" stroke-width="1"` : `fill="none" stroke="${ink}" stroke-width="2.6"`;
  return `${circle}<g transform="translate(21 21) scale(2.42)"><path d="${icon.d}" ${paint} stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

/** Plakette oben rechts auf einem Brettfeld (chessground customSvg, Feld = 0–100) */
export function labelBoardSvg(label: MoveLabel): string {
  return `<g transform="translate(60 -6) scale(0.44)">${labelBadgeSvg(label)}</g>`;
}

export function MoveLabelIcon({ label, className, title }: { label: MoveLabel; className?: string; title?: string | false }) {
  const t = title === false ? undefined : (title ?? LABEL_TEXT[label]);
  return (
    <svg
      viewBox="0 0 100 100"
      className={cn('inline-block size-5 shrink-0', className)}
      role={t ? 'img' : undefined}
      aria-label={t}
      aria-hidden={t ? undefined : true}
      data-label={label}
      dangerouslySetInnerHTML={{ __html: labelBadgeSvg(label) }}
    />
  );
}
