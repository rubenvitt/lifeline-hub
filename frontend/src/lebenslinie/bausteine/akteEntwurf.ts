import { createContext, use, useId } from 'react';

interface AkteEntwurf {
  /** Steht in `quelle` etwas, das beim Schließen verloren ginge? */
  melde: (quelle: string, isBegonnen: boolean) => void;
  verwerfen: (weiter?: () => void) => void;
}

/** Die Akte im Platz einer `Seite`, zu der eine Eingabe gehört; `null` außerhalb. */
export const AkteEntwurfContext = createContext<AkteEntwurf | null>(null);

/**
 * Für Bausteine, deren Wert der Aufrufer hält (`Feld`, `Wahl`): meldet beim ersten Tippen oder
 * Wählen, dass die Akte etwas enthält. Was daraus wird, weiß nur er; es gilt bis `verwerfen`.
 */
export function useBegin(): () => void {
  const quelle = useId();
  const entwurf = use(AkteEntwurfContext);
  return () => entwurf?.melde(quelle, true);
}

/**
 * Die Eingaben der Akte, in der das Bauteil steht. Es muss selbst im `platz` der `Seite` stehen,
 * also die `Akte` zeichnen oder in ihr liegen.
 *
 * - `verwerfen()` ist Pflicht, sobald die Eingaben erledigt sind: nach dem Speichern und bei
 *   „Verwerfen“. Es schließt die Akte, und sie verlässt den Baum; sonst stünde das Gespeicherte beim
 *   nächsten Öffnen wieder da. Mit `weiter` geschieht das statt zu schließen, etwa die neue Einheit
 *   öffnen. Ist inzwischen eine andere Akte offen, bleibt diese stehen.
 * - `begin()` meldet eine Eingabe, die nicht aus `Feld`, `Wahl` oder `Angabe` kommt.
 */
export function useAkteEntwurf() {
  const begin = useBegin();
  const entwurf = use(AkteEntwurfContext);
  if (!entwurf) throw new Error('useAkteEntwurf gehört in ein Bauteil in der Akte einer Seite');
  return { begin, verwerfen: entwurf.verwerfen };
}
