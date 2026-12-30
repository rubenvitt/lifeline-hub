import { useRef, useState, type ReactNode, type RefObject } from 'react';
import FilterKnopf from '../components/FilterKnopf';
import { countEinschraenkungen, type GesetzteWahl } from '../components/FilterBereich';
import { useHandyRahmen } from '../einsatz/neuerRahmen';

/** Was die Liste von der Taste im Seitenkopf wissen muss. */
export interface FilterImKopf {
  /** `id` der Fläche mit der Liste; auf sie zeigt die Taste (`aria-controls`). */
  flaecheId: string;
  /** Props der `Datensicht`. */
  sicht: {
    wahlenVerborgen: boolean;
    onFilterZahl: (zahl: number) => void;
    filterKnopfRef: RefObject<HTMLButtonElement | null>;
    gesetzt: readonly GesetzteWahl[];
  };
}

/**
 * „Filter“ von Betreuung und Evakuierung am Handy im neuen Rahmen: Die Taste steht im Seitenkopf wie bei
 * den Meldungen, damit über der ersten Karte keine eigene Zeile steht. Sonst gibt es beides nicht.
 */
export function useFilterImKopf(
  flaecheId: string,
  /** Was die Seite selbst eingegrenzt hat. */
  gesetzt: readonly GesetzteWahl[] = [],
): { knopf: ReactNode; liste: FilterImKopf | undefined } {
  const isHandy = useHandyRahmen() !== null;
  const [isOffen, setIsOffen] = useState(false);
  const [listenZahl, setListenZahl] = useState(0);
  const knopfRef = useRef<HTMLButtonElement>(null);
  if (!isHandy) return { knopf: null, liste: undefined };
  return {
    knopf: (
      <FilterKnopf
        ref={knopfRef}
        offen={isOffen}
        onWechsel={setIsOffen}
        zahl={countEinschraenkungen(gesetzt) + listenZahl}
        steuert={flaecheId}
      />
    ),
    liste: {
      flaecheId,
      sicht: {
        wahlenVerborgen: !isOffen,
        onFilterZahl: setListenZahl,
        filterKnopfRef: knopfRef,
        gesetzt,
      },
    },
  };
}
