import type { Meldung } from '../../api/types';
import type { Senden } from '../kraefte/useFormular';
import type { Rueckwege } from '../kraefte/useRueckwege';

/** Was alle Teile einer Akte gemeinsam haben, die an der Meldung etwas ändern. */
export interface TeilLage {
  einsatzId: number;
  meldung: Meldung;
  /** Warum gerade niemand etwas ändern kann: „ohne Netz“. */
  gesperrt?: string;
  /** An der Meldung läuft ein Schritt: So lange wartet der nächste. */
  laeuft: boolean;
  wege: Rueckwege;
  senden: Senden;
}
