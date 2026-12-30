import {
  IconGebaeudegruppe,
  IconPersonen,
  IconPfote,
  IconSchild,
  IconSpross,
  type Icon,
} from '../../icons';
import type { GefahrBewertung, Gefahrentyp, Schutzobjekt, Warnstufe } from '../../api/types';

/** Was Raster und Handyliste der Gefahrenmatrix gemeinsam über eine Zelle wissen. */

/**
 * Symbol + Kurzform je Schutzobjekt; das Kurzwort ist der zweite Kanal. Exportiert für den
 * Matrixauszug der Palettenvorschau.
 */
export const SPALTENKOPF: Record<Schutzobjekt, { icon: Icon; kurz: string }> = {
  menschen: { icon: IconPersonen, kurz: 'Mensch' },
  tiere: { icon: IconPfote, kurz: 'Tier' },
  umwelt: { icon: IconSpross, kurz: 'Umwelt' },
  sachwerte: { icon: IconGebaeudegruppe, kurz: 'Sache' },
  einsatzkraefte: { icon: IconSchild, kurz: 'Kraft' },
};

/**
 * Zellzustände ohne gesetzte Stufe — EINE Quelle für Matrix, Auszug und Legende, damit dieselbe
 * Zelle überall dasselbe Zeichen trägt.
 *
 * „keine“ ist die Vorgabe (LLH-1090, Spec `gefahrenmatrix`, fortgeschrieben aus LFH-969): eine
 * gültige Zelle ohne Bewertung zeigt „–“ wie eine ausdrücklich auf „keine“ gesetzte, mit demselben
 * Namen und derselben Kennung. Die Sorge von LFH-969 („sonst sähe eine offene Beurteilung aus wie
 * eine Entwarnung“) trägt jetzt die Beurteilung am Gefahrengebiet („unbestätigt“,
 * `GefahrenBeurteilung`), nicht mehr eine leere Zelle.
 */
export function zellStufe(zelle: GefahrBewertung | undefined): Warnstufe {
  return zelle?.warnstufe ?? 'keine';
}

/** Zelle, solange die Matrix lädt: noch keine Aussage, auch nicht „keine“. */
export const ZELLE_LAEDT = { label: 'lädt', kuerzel: '' } as const;

/** Die eine Schreibweise der Zell-Identität — auch für den Schlüssel der laufenden Mutation. */
export function zellSchluessel(typ: Gefahrentyp, objekt: Schutzobjekt): string {
  return `${typ}×${objekt}`;
}
