/**
 * Umrechnung Chess.com-Rapid ↔ Lichess-Rapid für die Kalibrierung der Bot-Stärke (Block B).
 * Quelle: chessgoals.com/rating-comparison (Stand Juli 2026; Chess.com-Rapid n ≈ 10 156, Lichess-Rapid n ≈ 1 066,
 * Streuung ±115 bzw. ±90). Die Seite verknüpft beide über Chess.com-Blitz; die Paare unten sind daraus zusammengesetzt.
 * Unter Chess.com 815 und über 2110 gibt es keine Daten: dort wird mit der Steigung der ersten bzw. letzten
 * fünf Zeilen geradlinig fortgesetzt (unsicherer, siehe PLAN.md).
 */
const PAIRS: [chesscom: number, lichess: number][] = [
  [815, 1290],
  [905, 1360],
  [995, 1425],
  [1085, 1490],
  [1170, 1555],
  [1255, 1615],
  [1340, 1680],
  [1420, 1740],
  [1500, 1795],
  [1580, 1850],
  [1655, 1905],
  [1730, 1960],
  [1800, 2015],
  [1870, 2065],
  [1935, 2115],
  [1995, 2165],
  [2055, 2215],
  [2110, 2260],
];

function interpolate(x: number, pts: [number, number][]): number {
  if (x <= pts[0][0]) {
    const [a, b] = [pts[0], pts[4]];
    return a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  }
  const last = pts.length - 1;
  if (x >= pts[last][0]) {
    const [a, b] = [pts[last - 4], pts[last]];
    return b[1] + ((x - b[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  }
  const i = pts.findIndex((p) => p[0] >= x);
  const [a, b] = [pts[i - 1], pts[i]];
  return a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
}

export const chesscomToLichess = (rapid: number) => interpolate(rapid, PAIRS);
export const lichessToChesscom = (rapid: number) =>
  interpolate(
    rapid,
    PAIRS.map(([c, l]) => [l, c]),
  );
