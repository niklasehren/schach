import { useMemo } from 'react';
import { Info } from 'lucide-react';
import type { AnalysisRecord, GameRecord } from '../../db/schema';
import { estimateStrength, recentAccuracies, STRENGTH_MIN_GAMES } from '../../stats/playStrength';
import CURVE from '../../stats/strengthCurve.json';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';

const num = (x: number) => x.toFixed(1).replace('.', ',');

/** Spielstärke aus der Genauigkeit der letzten 10–20 analysierten Partien, mit Ungenauigkeit */
export function StrengthCard({ games, analyses }: { games: GameRecord[]; analyses: Map<string, AnalysisRecord> }) {
  const recent = useMemo(() => recentAccuracies(games, analyses), [games, analyses]);
  const est = useMemo(() => estimateStrength(recent.map((r) => r.strength)), [recent]);
  // Angezeigt wird die übliche (an Chess.com angeglichene) Genauigkeit; geschätzt wird intern mit der Lichess-Formel
  const shownMean = recent.length ? recent.reduce((s, r) => s + r.accuracy, 0) / recent.length : 0;
  return (
    <div className="flex flex-col gap-1.5" data-testid="strength-card">
      <span className="flex items-center gap-1 text-[15px] text-foreground">
        Spielstärke aus deinen Partien
        <Popover>
          <PopoverTrigger render={<Button variant="ghost" size="icon-sm" className="-my-1 text-muted-foreground" aria-label="Wie wird die Spielstärke geschätzt?" data-testid="strength-info-btn" />}>
            <Info />
          </PopoverTrigger>
          <PopoverContent className="w-96 text-sm" data-testid="strength-info">
            <p>
              Die mittlere Genauigkeit deiner letzten bis zu 20 analysierten Partien (alle Konten und Partien in der App) wird mit der Genauigkeit verglichen, die
              Menschen mit einer bestimmten Chess.com-Rapid-Wertung im Schnitt erreichen – gemessen an {CURVE.sides} Spielerseiten aus echten Partien, genauso
              analysiert wie deine. Für diesen Vergleich rechnet die App die Genauigkeit intern nach der Lichess-Formel, weil sie die Spielstärken deutlicher
              unterscheidet; angezeigt wird überall die übliche, an Chess.com angeglichene Genauigkeit.
            </p>
            <p className="mt-2">
              Die Spanne ± gibt die Ungenauigkeit an: In etwa 2 von 3 Fällen liegt deine tatsächliche Spielstärke darin. Eine einzelne Partie sagt zu wenig (ihre
              Genauigkeit schwankt um rund ±{Math.round(CURVE.gameSdShown)} Punkte), deshalb gibt es pro Partie keine Elo, sondern nur die Genauigkeit. Mehr Partien machen
              die Schätzung genauer.
            </p>
          </PopoverContent>
        </Popover>
      </span>
      {est ? (
        <>
          <span className="flex items-baseline gap-2.5">
            <span className="font-heading text-[40px] leading-none tabular-nums" data-testid="strength-elo">
              {est.outside === 'below' ? `unter ${Math.round(CURVE.min / 50) * 50 + 50}` : est.outside === 'above' ? `über ${Math.floor(CURVE.max / 50) * 50}` : `≈ ${est.elo}`}
            </span>
            {!est.outside && (
              <span className="text-[15px] text-muted-foreground tabular-nums" data-testid="strength-range">
                ± {est.plusMinus} (etwa {est.low}–{est.high})
              </span>
            )}
          </span>
          <span className="text-[15px] text-muted-foreground tabular-nums">
            Elo wie bei Chess.com (Rapid), aus deinen letzten {est.games} Partien, Genauigkeit im Schnitt {num(shownMean)} %
          </span>
        </>
      ) : (
        <span className="text-[15px] text-muted-foreground" data-testid="strength-pending">
          Erscheint ab {STRENGTH_MIN_GAMES} analysierten Partien (bisher {recent.length}).
        </span>
      )}
    </div>
  );
}
