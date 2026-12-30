import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { RueckwegZeile } from './RueckwegZeile';
import './Schritte.css';

interface SchrittMeldungProps extends ComponentProps<typeof RueckwegZeile> {
  /** Woran die letzten Schritte scheiterten (`useHandlung`). */
  gruende: readonly string[];
}

/**
 * Was zuletzt an einem Teil der Akte geschah und was nicht ging, oben an ihm: Die Zeile, an der es
 * begann, kann dann schon weg sein.
 */
export function SchrittMeldung({ gruende, ...rueckweg }: SchrittMeldungProps) {
  const letzter = useRef<HTMLParagraphElement>(null);
  const grund = gruende[gruende.length - 1];
  useLayoutEffect(() => {
    if (grund) letzter.current?.scrollIntoView?.({ block: 'nearest' });
  }, [grund]);
  return (
    <>
      <RueckwegZeile {...rueckweg} />
      {gruende.map((g) => (
        <p
          key={g}
          ref={g === grund ? letzter : undefined}
          role="alert"
          className="ll-akte-satz ll-akte-ablehnung"
        >
          {g}
        </p>
      ))}
    </>
  );
}
