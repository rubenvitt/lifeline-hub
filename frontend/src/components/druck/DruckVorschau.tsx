import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { DruckKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { SCHREIBWEISEN, schreibweiseParam, type Schreibweise } from '../../anzeige/schreibweise';
import { BisherigContext } from '../../einsatz/neuerRahmen';
import { useAdressWert } from '../../routing/useAdressWert';
import { BISHERIG } from '../../theme/randkante';

interface DruckVorschauWahl {
  wahl: Schreibweise;
  setzeWahl: (wahl: Schreibweise) => void;
}

const DruckVorschauKontext = createContext<DruckVorschauWahl | null>(null);

/** Die Wahl der umgebenden Druckansicht; `null` außerhalb einer Druckansicht. */
export function useDruckVorschau(): DruckVorschauWahl | null {
  return useContext(DruckVorschauKontext);
}

/**
 * Rahmen einer Druckansicht mit eigener Seite (LLH-2435): die Schreibweise der Zeiten steht in der
 * Adresse (`?schreibweise=`, fehlt = die des Einsatzes) wie Filter und Auswahl, und alles darin
 * zeigt am Bildschirm schon, was aufs Papier kommt. Die Wahl am Gerät wirkt hier nie. Der
 * `DruckKnopf` darin stellt den Baustein „Schreibweise“ neben sich.
 */
export default function DruckVorschau({ children }: { children: ReactNode }) {
  const [wahl, setzeWahl] = useAdressWert('schreibweise', SCHREIBWEISEN, 'einsatz');
  const wert = useMemo(() => ({ wahl, setzeWahl }), [wahl, setzeWahl]);
  return (
    <DruckVorschauKontext.Provider value={wert}>
      <DruckKonventionen zeitdarstellung={schreibweiseParam(wahl)}>
        {/* Auch im neuen Einsatzrahmen zeigt die Druckansicht, was aufs Papier kommt. */}
        <div {...BISHERIG} style={{ display: 'contents' }}>
          <BisherigContext value>{children}</BisherigContext>
        </div>
      </DruckKonventionen>
    </DruckVorschauKontext.Provider>
  );
}
