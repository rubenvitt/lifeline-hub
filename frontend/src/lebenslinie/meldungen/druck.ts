import type { SchrittKey } from './naechsterSchritt';
import type { MeldungSchritte } from './useMeldungSchritte';

/** Schritte mit einem Druck. Was dahinter kommt, steht je Schritt an der Taste. */
export type Druck = 'einarbeiten' | 'lesen' | 'uebernehmen' | 'erledigen' | 'oeffnen';
export const DRUCK: Record<
  Druck,
  {
    text: string;
    /** `null`: ein Schritt an der Lage, nicht an der Meldung. */
    tu: keyof Omit<MeldungSchritte, 'uebernimmVon' | 'gibAb'> | null;
    scheitert: string;
  }
> = {
  einarbeiten: {
    text: 'Eingearbeitet',
    tu: null,
    scheitert: 'nicht als eingearbeitet eingetragen',
  },
  lesen: { text: 'Gelesen', tu: 'lies', scheitert: 'nicht als gelesen eingetragen' },
  uebernehmen: { text: 'Ich übernehme das', tu: 'uebernimm', scheitert: 'nicht übernommen' },
  erledigen: { text: 'Erledigt', tu: 'erledige', scheitert: 'nicht als erledigt eingetragen' },
  oeffnen: { text: 'Wieder öffnen', tu: 'oeffneWieder', scheitert: 'nicht wieder geöffnet' },
};
export const isDruck = (key: SchrittKey): key is Druck => key in DRUCK;
