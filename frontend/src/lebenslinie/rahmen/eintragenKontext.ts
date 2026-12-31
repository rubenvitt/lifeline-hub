import { createContext, useContext } from 'react';
import type { EtbEintragAnzeige } from '../../api/types';

export interface EintragenVorgabe {
  /** Beginnt die Berichtigung dieses Eintrags. Ob sie erlaubt ist, sagt `darfBerichtigen` (`etb/`). */
  berichtigt?: EtbEintragAnzeige;
}

export interface Eintragen {
  /**
   * Öffnet „Eintragen“ und setzt den Fokus in den Text. Ein begonnener Eintrag steht wieder da; eine
   * Berichtigung legt ihn so lange beiseite.
   */
  open: (vorgabe?: EintragenVorgabe) => void;
}

/** Vom Rahmen gestellt. */
export const EintragenContext = createContext<Eintragen | null>(null);

/**
 * „Eintragen“ von einer Seite aus, für `?neu=1` und „Berichtigen“. `null`, wo niemand eintragen darf:
 * ohne Recht, im abgeschlossenen Einsatz und auf Seiten ohne Schreibzeile. Dort fehlt dann die Taste.
 */
export const useEintragen = (): Eintragen | null => useContext(EintragenContext);
