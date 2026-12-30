import { createContext } from 'react';

interface PlatzLage {
  /** Die Fläche steht an Stelle des Inhalts, nicht daneben: Ihre Taste führt „‹ zurück“ zu ihm. */
  isStatt: boolean;
  /**
   * Am Handy, auch quer, statt des Inhalts einer neuen Seite: Ihr Kopf ist dann auch die Ortszeile,
   * und der untere Rand des Rahmens weicht.
   */
  isHandy?: boolean;
  /** Schließt den Platz, wenn die Fläche selbst nichts anderes sagt. */
  onSchliessen?: () => void;
  /** Der Rahmen steht davor (Alarme): Der Fokus bleibt dort. */
  isHinten?: boolean;
  /**
   * Niemand hat sie gedrückt (Zurück, Neuladen, Link, Antwort auf ein Speichern): Beim Schließen
   * führt die `Seite` den Fokus.
   */
  isOhneAusloeser?: boolean;
}

/** Was eine `Akte` über den Platz wissen muss, in dem sie steht. */
export const PlatzLageContext = createContext<PlatzLage>({ isStatt: false });
