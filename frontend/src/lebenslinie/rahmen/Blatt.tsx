import { useRef, type ReactNode, type RefObject } from 'react';
import { Akte } from '../bausteine';
import { useBlattTasten } from './useBlattTasten';
import type { Hand, Licht } from './useUmstaende';
import './Blatt.css';

export type BlattArt = 'einsatz' | 'module' | 'umstaende';

/** `id` eines Blatts, für `aria-controls` an seinen Knöpfen; der Rahmen zeigt höchstens eines. */
export const blattId = (art: BlattArt): string => `ll-blatt-${art}`;

interface BlattProps {
  art: BlattArt;
  /** Der Knopf, der es geöffnet hat: Esc an ihm schließt, und Tab zwischen beiden lässt es offen. */
  knopf: RefObject<HTMLElement | null>;
  /** Am Rechner unter dem Kopf links, rechts oder über die Breite; `ganz` füllt den Platz der Seite. */
  lage: 'links' | 'rechts' | 'breit' | 'ganz';
  titel: string;
  kopf?: ReactNode;
  licht: Licht;
  hand: Hand;
  onSchliessen: () => void;
  children: ReactNode;
}

/**
 * Ein Blatt des Rahmens: klappt unter dem Kopf auf, am Handy von unten über den Bereichen. Es trägt
 * eine eigene Wurzel und liegt über der Seite, ohne sie zu sperren.
 */
export function Blatt({
  art,
  knopf,
  lage,
  titel,
  kopf,
  licht,
  hand,
  onSchliessen,
  children,
}: BlattProps) {
  const flaeche = useRef<HTMLDivElement>(null);
  useBlattTasten(flaeche, knopf, onSchliessen);
  return (
    <div
      ref={flaeche}
      id={blattId(art)}
      className={`ll ll-blatt ll-blatt-${lage}`}
      data-ll-blatt={art}
      data-licht={licht}
      data-hand={hand}
    >
      <Akte titel={titel} kopf={kopf} onSchliessen={onSchliessen} fuss={null}>
        {children}
      </Akte>
    </div>
  );
}
