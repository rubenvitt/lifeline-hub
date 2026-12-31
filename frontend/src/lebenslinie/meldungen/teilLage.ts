import type { Meldung } from '../../api/types';
import type { Senden } from '../kraefte/useFormular';
import type { Rueckwege } from '../kraefte/useRueckwege';

/** Unter welcher Adresse „In die Lage“ hält, was jemand begonnen hat. */
export const inDieLageZiel = (adresse: string): string => `${adresse}#in-die-lage`;

/** Ebenso „Text und Ort ändern“. */
export const lageAendernZiel = (adresse: string): string => `${adresse}#lage-aendern`;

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

/** `data-teil` von „In die Lage“ (`Klappe`): Dorthin springt das Kürzel L. */
export const TEIL_IN_DIE_LAGE = 'in-die-lage';
