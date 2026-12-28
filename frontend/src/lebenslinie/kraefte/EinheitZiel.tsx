import { useEffect, useRef } from 'react';
import { Wahl } from '../bausteine';
import { useUmstaende } from '../rahmen/useUmstaende';
import type { VerschiebeSchritt, VerschiebeZiele, Ziel } from './verschiebeZiele';
import type { ZielAngaben } from './zielAngaben';

interface EinheitZielProps {
  ziele: VerschiebeZiele;
  /** Stärke und Lage je Ziel. Mit der Maus stehen sie auf der Tafel daneben. */
  angaben: ZielAngaben;
  /** An der Einheit läuft noch ein Schritt. */
  laeuft: boolean;
  onZiel: (schritt: VerschiebeSchritt) => void;
}

/**
 * Wohin mit der Einheit: dieselben Ziele wie auf der Tafel daneben, als Liste. Hier stehen sie alle,
 * auch die in Spalten, die nicht mehr nebeneinander passen, und am Handy, wo die Tafel verdeckt ist.
 */
export function EinheitZiel({ ziele, angaben, laeuft, onZiel }: EinheitZielProps) {
  const { hand } = useUmstaende();
  const flaeche = useRef<HTMLDivElement>(null);
  useEffect(() => {
    flaeche.current
      ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
      ?.focus({ preventScroll: true });
  }, []);
  const renderReihe = (
    name: string,
    reihe: ReadonlyMap<number | null, Ziel>,
    angabeZu: (nach: number | null) => string | undefined,
  ) => {
    const optionen = [...reihe.values()];
    return (
      optionen.length > 0 && (
        <Wahl
          name={name}
          wert={optionen.find((z) => z.isHier) ?? null}
          ohneEntwurf
          laeuft={laeuft}
          optionen={[...reihe].map(([nach, z]) => {
            const angabe = hand === 'maus' ? undefined : angabeZu(nach);
            // Ein gesperrtes Ziel nennt neben sich den Grund; wo sie heute steht, auch das Übrige.
            const isNurGrund = z.grund !== undefined && !z.isHier;
            return {
              wert: z,
              text: z.text,
              zusatz: isNurGrund ? undefined : angabe,
              gesperrt: z.grund,
            };
          })}
          onWahl={(z) => onZiel(z.schritt)}
        />
      )
    );
  };
  return (
    <div ref={flaeche} className="ll-formular ll-einheit-ziele">
      {renderReihe('In einen Abschnitt', ziele.abschnitte, (nach) =>
        // „Wie San-Zug“ ist kein Abschnitt.
        nach === null && ziele.einheiten.has(null) ? undefined : angaben.abschnitte.get(nach),
      )}
      {renderReihe('Unter eine Einheit', ziele.einheiten, (nach) =>
        nach === null ? undefined : angaben.einheiten.get(nach),
      )}
    </div>
  );
}
