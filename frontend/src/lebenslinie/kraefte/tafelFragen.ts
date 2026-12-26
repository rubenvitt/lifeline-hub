import type { AbrufZustand } from '../../api/abrufZustand';
import type { FrageSchluessel, FrageTreffer, FrageWert } from '../../kraefte/tafel/fragen';
import { UNBEKANNT, unbekanntText } from './kraefteText';

/** Die Fragen dieser Tafel; die alte Seite hat ihre eigene Liste (`FRAGEN`). */
const TAFEL_FRAGEN: readonly FrageSchluessel[] = [
  'frei',
  'ohne_auftrag',
  'rueckmeldung',
  'abloesung',
  'ausfall',
  'erwartet',
];

export const FRAGE_TEXT: Record<FrageSchluessel, string> = {
  da: 'da',
  frei: 'frei',
  ohne_auftrag: 'ohne Auftrag',
  rueckmeldung: 'ohne Rückmeldung',
  abloesung: 'Ablösung fällig',
  ausfall: 'Ausfall',
  erwartet: 'erwartet',
};

interface TafelFrage {
  key: FrageSchluessel;
  text: string;
  zahl: number | null;
  gesperrt?: string;
  laedt?: boolean;
}

/** Die Fragen, solange noch nichts geladen ist, so groß wie danach. */
export const FRAGEN_LADEN: readonly TafelFrage[] = TAFEL_FRAGEN.map((key) => ({
  key,
  text: FRAGE_TEXT[key],
  zahl: null,
  laedt: true,
}));

/**
 * Die Fragen mit ihrer Zahl aus `werteFragen`. „da“ trifft alle und steht nur, wenn ein Link sie
 * stellt. `mittel` nennt den Stand der Listen, aus denen ein Ausfall kommt: Fehlt eine, ist „0“ nicht
 * bekannt.
 */
export function buildFragen(
  werte: Record<FrageSchluessel, FrageWert>,
  aktiv: FrageSchluessel | null,
  mittel: readonly (readonly [string, AbrufZustand])[],
): TafelFrage[] {
  const keys = aktiv === 'da' ? [...TAFEL_FRAGEN, aktiv] : TAFEL_FRAGEN;
  return keys.map((key) => {
    const { zustand, zahl } = werte[key];
    const frage = { key, text: FRAGE_TEXT[key], zahl };
    if (zustand !== 'daten')
      return zustand === 'laden'
        ? { ...frage, zahl: null, laedt: true }
        : { ...frage, zahl: null, gesperrt: UNBEKANNT[zustand] };
    if (key !== 'ausfall' || zahl !== 0) return frage;
    const fehlt = mittel.find(([, z]) => z === 'gesperrt' || z === 'fehler');
    if (fehlt && fehlt[1] !== 'daten')
      return { ...frage, zahl: null, gesperrt: unbekanntText(fehlt[0], fehlt[1]) };
    return mittel.some(([, z]) => z === 'laden') ? { ...frage, zahl: null, laedt: true } : frage;
  });
}

/** „Zeigt 1 von 11“: wie viele Blöcke der Tafel nicht gedämpft sind. */
export function zeigtText(
  aktiv: ReadonlySet<FrageSchluessel>,
  treffer: FrageTreffer,
  alle: {
    einheiten: number;
    erwartet: number;
    hasNichtEingeteilt: boolean;
    /** Passt unter „Nicht eingeteilt“ etwas zur Frage? */
    isNichtEingeteilt: boolean;
  },
): string {
  const [passend, gesamt] = aktiv.has('erwartet')
    ? [treffer.nachforderungIds.size, alle.erwartet]
    : [
        treffer.einheitIds.size + (alle.isNichtEingeteilt ? 1 : 0),
        alle.einheiten + (alle.hasNichtEingeteilt ? 1 : 0),
      ];
  // Mehrere stellt nur ein alter Link; dann ist keine Frage der Leiste gedrückt.
  return aktiv.size > 1
    ? `Mit Hinweisen: zeigt ${passend} von ${gesamt}`
    : `Zeigt ${passend} von ${gesamt}`;
}
