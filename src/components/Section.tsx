import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

/**
 * Abschnitt ohne Kasten: Abstand und eine feine Linie darüber (beim ersten Abschnitt einer Seite keine).
 * Ersetzt die shadcn-Karten auf den Seiten – keine Kästen in Kästen.
 */
export function Section({ className, ...props }: ComponentProps<'section'>) {
  return <section className={cn('flex flex-col gap-5 border-t pt-8 first:border-t-0 first:pt-0', className)} {...props} />;
}

export function SectionHeader({ className, ...props }: ComponentProps<'header'>) {
  return <header className={cn('flex flex-col gap-1', className)} {...props} />;
}

export function SectionTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 className={cn('font-heading text-[28px] leading-tight font-normal', className)} {...props} />;
}

export function SectionDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('max-w-[68ch] text-[15px] leading-relaxed text-muted-foreground', className)} {...props} />;
}

export function SectionContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-4', className)} {...props} />;
}

/** Seitenkopf: große Überschrift, optional ruhige Zeile darunter */
export function PageTitle({ children, sub, className }: { children: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <header className={cn('flex flex-col gap-1', className)}>
      <h1 className="font-heading text-[52px] leading-none font-normal md:text-[64px]">{children}</h1>
      {sub && <p className="text-[15px] text-muted-foreground">{sub}</p>}
    </header>
  );
}

/** Feldbeschriftung in normaler Schreibweise (statt kleiner Großbuchstaben) */
export const fieldLabel = 'text-[15px] font-semibold text-foreground';

type Option<T extends string> = { value: T; label: ReactNode; ariaLabel?: string };

/**
 * Ruhige Auswahl (eine Option) auf Basis der shadcn-ToggleGroup: die gewählte Option dezent hinterlegt,
 * Messing bleibt den Aktionen vorbehalten. Eine Option ist immer gewählt (erneutes Antippen hebt sie nicht auf).
 * Rolle „group“ mit aria-pressed, damit Screenreader und Tests sie wie bisher finden.
 */
export function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
  labelledBy,
  disabled,
  className,
  itemClassName,
}: {
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <ToggleGroup
      value={[value]}
      onValueChange={(next: string[]) => {
        if (next.length > 0 && next[0] !== value) onChange(next[0] as T);
      }}
      disabled={disabled}
      aria-label={label}
      aria-labelledby={labelledBy}
      spacing={1}
      className={cn('flex-wrap', className)}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          aria-label={o.ariaLabel}
          className={cn(
            'h-auto min-h-10 gap-2 rounded-md px-3 py-1.5 text-[15px] font-normal text-muted-foreground aria-pressed:border-transparent aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:text-foreground',
            itemClassName,
          )}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
