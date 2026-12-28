import { useEffect } from 'react';
import { useOhneVerbindung } from '../offline/verbindung';
import {
  beendePraesenz,
  meldePraesenz,
  PRAESENZ_TAKT_MS,
  type PraesenzSchluessel,
} from './praesenz';

/**
 * Lebenszeichen, solange `isOffen` gilt; Ende beim Schließen, Aushängen und Verlassen der Seite
 * (`keepalive`). Ohne Verbindung keine.
 */
export function usePraesenzMelden(s: PraesenzSchluessel | undefined, isOffen: boolean): void {
  const ohneNetz = useOhneVerbindung();
  // Als Text, damit ein neues Objekt gleichen Inhalts den Takt nicht neu startet.
  const text = s ? JSON.stringify(s) : null;
  useEffect(() => {
    if (!isOffen || text === null || ohneNetz) return;
    const schluessel = JSON.parse(text) as PraesenzSchluessel;
    // Lehnt der Server die Meldung ab (412, 403, 404), hört der Takt auf (Entwurf D5).
    const melden = () =>
      void meldePraesenz(schluessel).then((weiter) => {
        if (!weiter) window.clearInterval(takt);
      });
    const takt = window.setInterval(melden, PRAESENZ_TAKT_MS);
    melden();
    let beendet = false;
    const verlassen = () => {
      beendet = true;
      beendePraesenz(schluessel, true);
    };
    window.addEventListener('pagehide', verlassen);
    return () => {
      window.clearInterval(takt);
      window.removeEventListener('pagehide', verlassen);
      if (!beendet) beendePraesenz(schluessel);
    };
  }, [isOffen, text, ohneNetz]);
}
