import type { Auftrag } from '../../api/types';
import type { Senden } from '../kraefte/useFormular';
import type { Rueckwege } from '../kraefte/useRueckwege';

/** Was alle Teile einer Akte gemeinsam haben, die am Auftrag etwas ändern. */
export interface AuftragLage {
  einsatzId: number;
  auftrag: Auftrag;
  /** Ohne Recht fehlen die Tasten ganz. */
  darf: boolean;
  /** Warum gerade niemand etwas ändern kann: „ohne Netz“. */
  gesperrt?: string;
  /** Am Auftrag läuft ein Schritt, oder sein Stand ist nicht bekannt: So lange wartet der nächste. */
  laeuft: boolean;
  zeit: (utc: string) => string;
  wege: Rueckwege;
  senden: Senden;
}

/** Ein Schritt mit einem Druck; die Akte nennt unten, woran er scheiterte. */
export type SendSchritt = (vorgang: string, scheitert: string, tu: () => Promise<void>) => void;

/** Die Teile der Akte, in denen jemand schreibt. */
export type SchreibTeil = 'vollzug' | 'aufheben' | 'ort' | 'berichtigen';

/**
 * Worunter ein Teil hält, was jemand begonnen hat: der Auftrag, nie die Adresse der Akte. Mit ihr hinge
 * das Getippte an Frage, Eingrenzung und Suche.
 */
export const teilZiel = (einsatzId: number, auftragId: number, teil: SchreibTeil): string =>
  `einsatz-${einsatzId}/auftrag-${auftragId}/${teil}`;
