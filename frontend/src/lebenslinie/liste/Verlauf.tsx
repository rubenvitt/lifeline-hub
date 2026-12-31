import type { ReactNode } from 'react';
import './Verlauf.css';

export interface VerlaufEintrag {
  /** Zeitpunkt vom Server; fehlt er, ist es nicht geschehen. */
  at: string | null | undefined;
  was: string;
  /** Eine Taste dazu: „Zurücknehmen“ am letzten Schritt. */
  neben?: ReactNode;
}

/** Was mit einem Ding geschah, das Neueste zuerst. Gleichzeitiges steht umgekehrt zu `eintraege`. */
export function Verlauf({
  eintraege,
  zeit,
}: {
  eintraege: readonly VerlaufEintrag[];
  /** Schreibt einen Zeitpunkt vom Server kurz. */
  zeit: (utc: string) => string;
}) {
  return (
    <ol className="ll-verlauf" aria-label="Verlauf">
      {eintraege
        .filter((e): e is VerlaufEintrag & { at: string } => !!e.at)
        .reverse()
        .sort((a, b) => b.at.localeCompare(a.at))
        .map(({ at, was, neben }, i) => (
          // Zwei gleichnamige Stellen quittieren mit demselben Wort.
          <li key={i}>
            <span>{zeit(at)}</span>{' '}
            <span className="ll-verlauf-was">
              {was}
              {neben}
            </span>
          </li>
        ))}
    </ol>
  );
}
