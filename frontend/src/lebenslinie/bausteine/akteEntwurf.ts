import { createContext, use, useId } from 'react';

interface AkteEntwurf {
  /** Steht in `quelle` etwas, das beim Schließen verloren ginge? */
  melde: (quelle: string, isBegonnen: boolean) => void;
  verwerfen: (weiter?: () => void) => void;
}

/** Der Grund, den eine Eingabe mit `laeuft` beim Vorlesen nennt. Sichtbar steht er an der Taste. */
export const WIRD_GESPEICHERT = 'Wird gespeichert';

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
 *   nächsten Öffnen wieder da. Es meint die Akte, in der es gerufen wird, vom Öffnen bis zum
 *   Verwerfen: Steht inzwischen eine andere da, auch eine neue mit demselben `key`, oder ist die Seite
 *   verlassen, schließt es nichts, ruft `weiter` nicht und räumt nur den Entwurf auf. Alarme davor
 *   bleiben.
 * - `verwerfen(weiter)` ruft statt zu schließen `weiter`: `() => open(pfad)` öffnet eine andere Akte;
 *   steht danach dasselbe Ding im Platz, beginnt es leer („Speichern und noch eine“), gleich mit
 *   welchen Filtern. `() => undefined` lässt sie mit ihrem Inhalt offen. `open` muss darin sofort
 *   laufen, nicht nach einem `await`.
 * - **Nie in den Optionen von `mutate` oder `mutateAsync`**: Schließt jemand die Akte vor der Antwort,
 *   ruft TanStack die Rückrufe des einzelnen Aufrufs nicht mehr, und das Gespeicherte kommt als
 *   Entwurf wieder. Es geht `useMutation({ onSuccess: () => verwerfen() })` oder
 *   `await mutateAsync(…); verwerfen();` (Wächter `verwerfen.guard.test.ts`).
 * - **Solange `isPending` gilt, sind Felder und Speichertasten gesperrt**, mit `laeuft`; die Haupttaste
 *   sagt es mit `laeuftText`. Was gesendet wurde, weiß nur die Seite: `verwerfen` nähme auch mit, was
 *   bis zur Antwort dazukam, und ein zweiter Druck sendete noch einmal. Nach der Antwort sperrt die
 *   `Seite` selbst, bis das neue Bild steht.
 * - Grenzen: `isPending` gilt erst mit dem nächsten Bild; was in diesen Millisekunden nach dem Druck
 *   getippt wird, steht im Feld, ist aber nicht gesendet und geht mit `verwerfen`. Eine begonnene
 *   `Angabe` sendet nur ihr eigenes „Übernehmen“; auch sie geht mit. Nach „Bleiben“ in einer
 *   Verlassen-Rückfrage gilt das Gespeicherte als erledigt, bis jemand etwas ändert: Der nächste
 *   Filter leert es, auch wenn ein zweites Speichern desselben Textes scheiterte.
 * - `begin()` meldet eine Eingabe, die nicht aus `Feld`, `Wahl` oder `Angabe` kommt.
 */
export function useAkteEntwurf() {
  const begin = useBegin();
  const entwurf = use(AkteEntwurfContext);
  if (!entwurf) throw new Error('useAkteEntwurf gehört in ein Bauteil in der Akte einer Seite');
  return { begin, verwerfen: entwurf.verwerfen };
}
