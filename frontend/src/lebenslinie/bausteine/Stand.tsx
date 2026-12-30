import type { ReactNode } from 'react';
import './Stand.css';

interface StandProps {
  /**
   * `handeln`: Warten schadet, und niemand kümmert sich. `beachten`: noch ist Zeit. `fehlt`: noch
   * nicht so, das Wort sagt „fehlt“. `ruhig`: alles andere.
   */
  art: 'handeln' | 'beachten' | 'ruhig' | 'fehlt';
  /** Jemand hat es. Wer und seit wann, steht als Text daneben (Regel 21). */
  inArbeit?: boolean;
  /** Der Zustand als Wort. */
  children: ReactNode;
}

const ZEICHEN = { handeln: 'M5 0l5 9.5H0z', beachten: 'M5 0l5 5-5 5-5-5z' };

/** Ein Zustand als Wort und Form. Die Farbe folgt aus dem Zustand, sie ist nie eine Angabe. */
export function Stand({ art, inArbeit, children }: StandProps) {
  const zeichen = art === 'handeln' || art === 'beachten' ? ZEICHEN[art] : undefined;
  return (
    <span className="ll-stand" data-art={art} data-in-arbeit={inArbeit ? '' : undefined}>
      {zeichen && (
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d={zeichen} fill="currentColor" />
        </svg>
      )}
      {children}
    </span>
  );
}
