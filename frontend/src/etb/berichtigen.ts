import type { EinsatzAnzeige, EtbEintragAnzeige } from '../api/types';
import { darfErfassungBeantragen, nurErfassen } from '../einsatz/schreibrecht';

type Eintrag = Pick<EtbEintragAnzeige, 'erfasser_id' | 'meldung_in_lage'>;

/**
 * Wer nur erfasst (Mitarbeit, LLH-1817), berichtigt nur Eigenes und nicht, was als Meldung in der Lage
 * steht (LLH-2008). Dieselbe Regel hat der Server (`src/routes/etb.rs`, `erfassen`).
 */
export const isEigenerAusserhalbDerLage = (eintrag: Eintrag, benutzerId: number | null): boolean =>
  eintrag.erfasser_id === benutzerId && eintrag.meldung_in_lage !== true;

/** Darf diese Person den Eintrag berichtigen, am Spiegel auch als Antrag? Sonst gibt es keine Taste. */
export const darfBerichtigen = (
  einsatz: EinsatzAnzeige,
  eintrag: Eintrag,
  benutzerId: number | null,
): boolean =>
  darfErfassungBeantragen(einsatz, 'etb') &&
  (!nurErfassen(einsatz, 'etb') || isEigenerAusserhalbDerLage(eintrag, benutzerId));
