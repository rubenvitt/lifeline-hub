import { createContext } from 'react';

interface PlatzLage {
  /** Die Fläche steht an Stelle des Inhalts, nicht daneben: Ihre Taste führt „‹ zurück“ zu ihm. */
  isStatt: boolean;
  /** Schließt den Platz, wenn die Fläche selbst nichts anderes sagt. */
  onSchliessen?: () => void;
  /** Der Rahmen steht davor (Alarme): Der Fokus bleibt dort. */
  isHinten?: boolean;
  /** Zurück, Neuladen, ein Link von anderswo: Die `Seite` führt den Fokus zur Zeile. */
  isOhneAusloeser?: boolean;
}

/** Was eine `Akte` über den Platz wissen muss, in dem sie steht. */
export const PlatzLageContext = createContext<PlatzLage>({ isStatt: false });
