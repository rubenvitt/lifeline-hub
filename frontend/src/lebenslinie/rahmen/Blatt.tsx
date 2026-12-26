import { useRef, type ReactNode, type RefObject } from 'react';
import { Akte } from '../bausteine';
import { useBlattTasten } from './useBlattTasten';
import { useLage } from './useLage';
import type { Hand, Licht } from './useUmstaende';
import './Blatt.css';

/** `alarme` steht als einziges im Seitenplatz (`RahmenPlatz.tsx`), die übrigen über der Seite. */
export type BlattArt = 'alarme' | 'eintragen' | 'einsatz' | 'marken' | 'module' | 'umstaende';

/** `id` eines Blatts, für `aria-controls` an seinen Knöpfen; der Rahmen zeigt höchstens eines. */
export const blattId = (art: BlattArt): string => `ll-blatt-${art}`;

/**
 * Finge das Blatt mitten in der Ortszeile an, schnitte es deren Tasten durch: Dann beginnt es unter
 * ihr und geht mit, wenn sie rollt, wächst oder ein Band sie schiebt. Eines, das von unten aufgeht,
 * wird dafür niedriger (`--ll-blatt-tiefer` in seiner `max-height`).
 */
function useUnterOrtszeile(flaeche: RefObject<HTMLElement | null>, lage: BlattProps['lage']) {
  useLage(() => {
    const blatt = flaeche.current!;
    const zeile = document.querySelector('[data-lfh="ll-ortszeile"]');
    if (!zeile) return;
    blatt.style.removeProperty('--ll-blatt-tiefer');
    const isVonUnten = lage === 'unten' || getComputedStyle(blatt).position === 'fixed';
    const ort = zeile.getBoundingClientRect();
    const { top } = blatt.getBoundingClientRect();
    const kopf = document.querySelector('.ll-rahmen-oben')!.getBoundingClientRect();
    if (top > Math.max(ort.top, kopf.bottom) + 1 && top < ort.bottom)
      blatt.style.setProperty(
        '--ll-blatt-tiefer',
        `${ort.bottom - (isVonUnten ? kopf.bottom : top)}px`,
      );
  });
}

interface BlattProps {
  art: BlattArt;
  /** Der Knopf, der es geöffnet hat: Esc an ihm schließt, und Tab zwischen beiden lässt es offen. */
  knopf: RefObject<HTMLElement | null>;
  /**
   * Am Rechner unter dem Kopf links, rechts oder über die Breite, `unten` über der Zeitlinie; `ganz`
   * füllt den Platz der Seite, `fuss` geht bei jeder Größe vom unteren Rand auf.
   */
  lage: 'links' | 'rechts' | 'breit' | 'unten' | 'ganz' | 'fuss';
  titel: string;
  kopf?: ReactNode;
  /** Die Tasten unten, die Haupttaste zuerst. */
  fuss?: ReactNode;
  licht: Licht;
  hand: Hand;
  onSchliessen: () => void;
  children: ReactNode;
}

/**
 * Ein Blatt des Rahmens: klappt unter dem Kopf auf, das der Zeitlinie über ihr, am Handy jedes von
 * unten über den Bereichen. Es trägt eine eigene Wurzel und liegt über der Seite, ohne sie zu
 * sperren.
 */
export function Blatt({
  art,
  knopf,
  lage,
  titel,
  kopf,
  fuss = null,
  licht,
  hand,
  onSchliessen,
  children,
}: BlattProps) {
  const flaeche = useRef<HTMLDivElement>(null);
  useBlattTasten(flaeche, knopf, onSchliessen);
  useUnterOrtszeile(flaeche, lage);
  return (
    <div
      ref={flaeche}
      id={blattId(art)}
      className={`ll ll-blatt ll-blatt-${lage}`}
      data-ll-blatt={art}
      data-licht={licht}
      data-hand={hand}
    >
      <Akte titel={titel} kopf={kopf} onSchliessen={onSchliessen} fuss={fuss} ausloeser={knopf}>
        {children}
      </Akte>
    </div>
  );
}
