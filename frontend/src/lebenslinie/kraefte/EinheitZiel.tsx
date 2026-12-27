import { useEffect, useRef } from 'react';
import { Wahl } from '../bausteine';
import type { VerschiebeSchritt, VerschiebeZiele, Ziel } from './verschiebeZiele';

interface EinheitZielProps {
  ziele: VerschiebeZiele;
  /** An der Einheit läuft noch ein Schritt. */
  laeuft: boolean;
  onZiel: (schritt: VerschiebeSchritt) => void;
}

/**
 * Wohin mit der Einheit: dieselben Ziele wie auf der Tafel daneben, als Liste. Hier stehen sie alle,
 * auch die in Spalten, die nicht mehr nebeneinander passen, und am Handy, wo die Tafel verdeckt ist.
 */
export function EinheitZiel({ ziele, laeuft, onZiel }: EinheitZielProps) {
  const flaeche = useRef<HTMLDivElement>(null);
  useEffect(() => {
    flaeche.current
      ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
      ?.focus({ preventScroll: true });
  }, []);
  const renderReihe = (name: string, reihe: ReadonlyMap<number | null, Ziel>) => {
    const optionen = [...reihe.values()];
    return (
      optionen.length > 0 && (
        <Wahl
          name={name}
          wert={optionen.find((z) => z.isHier) ?? null}
          ohneEntwurf
          laeuft={laeuft}
          optionen={optionen.map((z) => ({ wert: z, text: z.text, gesperrt: z.grund }))}
          onWahl={(z) => onZiel(z.schritt)}
        />
      )
    );
  };
  return (
    <div ref={flaeche} className="ll-formular ll-einheit-ziele">
      {renderReihe('In einen Abschnitt', ziele.abschnitte)}
      {renderReihe('Unter eine Einheit', ziele.einheiten)}
    </div>
  );
}
