import type { AbrufZustand } from '../../api/abrufZustand';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import { einheitZeilen } from '../../kraefte/meldebildRaster';
import type { FrageSchluessel, FrageTreffer, FrageWert } from '../../kraefte/tafel/fragen';
import { tafelKarten, type Tafel } from '../../kraefte/tafel/tafelKern';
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
  unvollstaendig?: string;
  laedt?: boolean;
}

/** Die Fragen, solange noch nichts geladen ist, so groß wie danach. */
export const FRAGEN_LADEN: readonly TafelFrage[] = TAFEL_FRAGEN.map((key) => ({
  key,
  text: FRAGE_TEXT[key],
  zahl: null,
  laedt: true,
}));

/** Die Listen der Mittel, aus denen „frei“ und „Ausfall“ kommen. */
type Mittel = 'Fahrzeuge' | 'Personal' | 'Material';
export type MittelStand = Record<Mittel, AbrufZustand>;

const BRAUCHT: Partial<Record<FrageSchluessel, readonly Mittel[]>> = {
  frei: ['Fahrzeuge', 'Personal'],
  ausfall: ['Fahrzeuge', 'Personal', 'Material'],
};

type Unbekannt = Exclude<AbrufZustand, 'daten'>;

type FrageStand =
  | { zustand: 'daten'; zahl: number; unvollstaendig?: string }
  | { zustand: Unbekannt; zahl: null; grund: string };

/**
 * Was eine Frage gerade weiß. Ihre Zahl sind die Blöcke der Tafel, die passen: so viele Zeilen stehen
 * unter „Offen“, und so viele zeigt sie. `werteFragen` zählt für die alte Seite Mittel und Restmengen,
 * hier stehen die im Text der Zeile.
 *
 * Fehlt eine Liste, aus der die Antwort kommt, ist „0“ nicht bekannt und jede andere Zahl nur ein
 * Mindestwert.
 */
function getFrageStand(
  key: FrageSchluessel,
  wert: FrageWert,
  mittel: MittelStand,
  passtNichtEingeteilt: (treffer: FrageTreffer) => boolean,
): FrageStand {
  if (wert.zustand !== 'daten')
    return { zustand: wert.zustand, zahl: null, grund: UNBEKANNT[wert.zustand] };
  const zahl =
    key === 'erwartet'
      ? wert.nachforderungIds.size
      : wert.einheitIds.size + (passtNichtEingeteilt(wert) ? 1 : 0);
  const listen = BRAUCHT[key] ?? [];
  if (listen.some((name) => mittel[name] === 'laden'))
    return { zustand: 'laden', zahl: null, grund: UNBEKANNT.laden };
  for (const name of listen) {
    const zustand = mittel[name];
    if (zustand === 'daten') continue;
    const grund = unbekanntText(name, zustand);
    return zahl === 0
      ? { zustand, zahl: null, grund }
      : { zustand: 'daten', zahl, unvollstaendig: grund };
  }
  return { zustand: 'daten', zahl };
}

/** Was jede Frage gerade weiß, siehe `getFrageStand`. */
export function buildFrageStaende(
  werte: Record<FrageSchluessel, FrageWert>,
  mittel: MittelStand,
  passtNichtEingeteilt: (treffer: FrageTreffer) => boolean,
): Record<FrageSchluessel, FrageStand> {
  const stand = (key: FrageSchluessel) =>
    getFrageStand(key, werte[key], mittel, passtNichtEingeteilt);
  return {
    da: stand('da'),
    frei: stand('frei'),
    ohne_auftrag: stand('ohne_auftrag'),
    rueckmeldung: stand('rueckmeldung'),
    abloesung: stand('abloesung'),
    ausfall: stand('ausfall'),
    erwartet: stand('erwartet'),
  };
}

/** Die Fragen mit ihrer Zahl. „da“ trifft alle und steht nur, wenn ein Link sie stellt. */
export function buildFragen(
  staende: Record<FrageSchluessel, FrageStand>,
  aktiv: FrageSchluessel | null,
): TafelFrage[] {
  const keys = aktiv === 'da' ? [...TAFEL_FRAGEN, aktiv] : TAFEL_FRAGEN;
  return keys.map((key) => {
    const stand = staende[key];
    const frage = { key, text: FRAGE_TEXT[key], zahl: stand.zahl };
    if (stand.zustand === 'daten') return { ...frage, unvollstaendig: stand.unvollstaendig };
    return stand.zustand === 'laden'
      ? { ...frage, laedt: true }
      : { ...frage, gesperrt: stand.grund };
  });
}

/** „Zeigt 1 von 11“: wie viele Blöcke, die gerade dastehen, nicht gedämpft sind. */
export function zeigtText(
  aktiv: ReadonlySet<FrageSchluessel>,
  treffer: FrageTreffer,
  {
    tafel,
    erwartet,
    isNichtEingeteilt,
  }: {
    tafel: Tafel;
    erwartet: readonly ErwarteteZeile[];
    /** Passt unter „Nicht eingeteilt“ etwas zur Frage? */
    isNichtEingeteilt: boolean;
  },
): string {
  const bloecke = aktiv.has('erwartet')
    ? erwartet.map((z) => treffer.nachforderungIds.has(z.nachforderung.id))
    : [
        ...einheitZeilen(tafelKarten(tafel).map((k) => k.zeile)).map(
          (z) => z.einheitId !== null && treffer.einheitIds.has(z.einheitId),
        ),
        ...(tafel.ohne.nichtEingeteilt ? [isNichtEingeteilt] : []),
      ];
  const passend = bloecke.filter(Boolean).length;
  const gesamt = bloecke.length;
  // Mehrere stellt nur ein alter Link; dann ist keine Frage der Leiste gedrückt.
  return aktiv.size > 1
    ? `Mit Hinweisen: zeigt ${passend} von ${gesamt}`
    : `Zeigt ${passend} von ${gesamt}`;
}
