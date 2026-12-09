import { useEffect, useState } from 'react';
import { getSetting, setSetting } from '../db/games';
import { useLive } from '../db/useLive';
import { USERNAME_KEY } from '../chesscom/account';
import { importChessCom, ImportError, isValidUsername } from '../chesscom/importer';
import { href } from '../app/router';
import { Section, SectionContent, SectionDescription, SectionHeader, SectionTitle } from '@/components/Section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type State = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; added: number | null; note?: string } | { kind: 'error'; message: string };

/**
 * Mein Chess.com-Konto: von hier holt der Import neue Partien; Wertungskurve und Spielstärke-Empfehlung nutzen seine Wertung.
 * Partien früherer Konten bleiben und zählen weiter für Analyse, Puzzles und Statistik.
 */
export function ChessComAccountCard() {
  const saved = useLive(() => getSetting<string>(USERNAME_KEY).then((n) => n ?? ''), []);
  const [name, setName] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });
  useEffect(() => {
    if (saved !== undefined) setName((cur) => cur || saved);
  }, [saved]);

  const trimmed = name.trim();
  const changed = saved !== undefined && trimmed.toLowerCase() !== saved.trim().toLowerCase();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidUsername(trimmed)) {
      setState({ kind: 'error', message: 'Bitte einen gültigen Chess.com-Benutzernamen eingeben (Buchstaben, Ziffern, _ oder -).' });
      return;
    }
    setState({ kind: 'saving' });
    try {
      // Erst prüfen und die letzten zwei Monate holen; einen Namen, den es nicht gibt, nicht speichern
      const summary = await importChessCom(trimmed, 'last2');
      await setSetting(USERNAME_KEY, trimmed);
      setState({ kind: 'saved', added: summary.added });
    } catch (err) {
      if (err instanceof ImportError && err.kind !== 'notFound' && err.kind !== 'invalidName') {
        // Chess.com gerade nicht erreichbar: trotzdem speichern, der automatische Import holt die Partien später
        await setSetting(USERNAME_KEY, trimmed);
        setState({ kind: 'saved', added: null, note: err.message });
      } else {
        setState({ kind: 'error', message: err instanceof Error ? err.message : 'Speichern fehlgeschlagen.' });
      }
    }
  }

  return (
    <Section data-testid="chesscom-account">
      <SectionHeader>
        <SectionTitle>Chess.com-Konto</SectionTitle>
        <SectionDescription>
          Von diesem Konto holt die App neue Partien; Wertungskurve und Spielstärke-Empfehlung nutzen seine Wertung. Partien früherer Konten bleiben gespeichert und
          zählen weiter für Analyse, Puzzles und Statistik.
        </SectionDescription>
      </SectionHeader>
      <SectionContent>
        <form className="flex flex-col gap-3" onSubmit={save}>
          <Label htmlFor="chesscom-name" className="text-[15px] font-semibold">
            Benutzername
          </Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="chesscom-name"
              className="h-11 max-w-xs text-base"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setState({ kind: 'idle' });
              }}
              placeholder="z. B. dein Chess.com-Name"
              data-testid="chesscom-name"
            />
            <Button type="submit" size="lg" className="h-11" disabled={!changed || !trimmed || state.kind === 'saving'} data-testid="chesscom-save">
              {state.kind === 'saving' ? 'Prüft …' : 'Übernehmen'}
            </Button>
          </div>
          <p className="text-[15px] text-muted-foreground" role="status" data-testid="chesscom-status">
            {state.kind === 'saved' &&
              (state.added === null
                ? `Gespeichert. ${state.note ?? ''} Neue Partien kommen beim nächsten automatischen Import.`
                : `Gespeichert: ${trimmed}. ${state.added === 1 ? '1 neue Partie' : `${state.added} neue Partien`} aus den letzten zwei Monaten geladen.`)}
            {state.kind === 'error' && <span className="text-destructive">{state.message}</span>}
            {state.kind === 'idle' && saved ? (
              <>
                Aktuell: <strong className="font-semibold text-foreground">{saved}</strong>. Ältere Partien holst du über den{' '}
                <a className="text-brass-text underline-offset-3 hover:underline" href={href({ page: 'import' })}>
                  Import
                </a>
                .
              </>
            ) : null}
          </p>
        </form>
      </SectionContent>
    </Section>
  );
}
