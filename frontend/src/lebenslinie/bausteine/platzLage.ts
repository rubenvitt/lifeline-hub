import { createContext } from 'react';

interface PlatzLage {
  /** Die Fläche steht an Stelle des Inhalts, nicht daneben: Ihre Taste führt „‹ zurück“ zu ihm. */
  isStatt: boolean;
  /** Schließt den Platz, wenn die Fläche selbst nichts anderes sagt. */
  onSchliessen?: () => void;
}

/** Was eine `Akte` über den Platz wissen muss, in dem sie steht. */
export const PlatzLageContext = createContext<PlatzLage>({ isStatt: false });
