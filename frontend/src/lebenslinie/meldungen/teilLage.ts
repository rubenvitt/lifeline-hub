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

type TeilZiel = (lage: Pick<TeilLage, 'einsatzId' | 'meldung'>) => string;

/**
 * Worunter „In die Lage“ hält, was jemand begonnen hat: die Meldung, nie die Adresse der Akte. Mit ihr
 * hinge das Getippte an Frage und Eingrenzung.
 */
export const inDieLageZiel: TeilZiel = ({ einsatzId, meldung }) =>
  `einsatz-${einsatzId}/meldung-${meldung.id}/in-die-lage`;

/** Ebenso „Text und Ort ändern“. */
export const lageAendernZiel: TeilZiel = ({ einsatzId, meldung }) =>
  `einsatz-${einsatzId}/meldung-${meldung.id}/lage-aendern`;

/** `data-teil` von „In die Lage“ (`Klappe`): Dorthin springt das Kürzel L. */
export const TEIL_IN_DIE_LAGE = 'in-die-lage';
