import type { EinsatzAnzeige, EtbBaustein } from '../../api/types';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import {
  ermittlePlatzhalter,
  setzeBausteinEin,
  type BausteinFelder,
} from '../../etb/bausteinEinsetzen';

/** Eine offene Stelle aus einem Textbaustein: „[Ort]“ im Text, von `start` bis `end`. */
export interface Luecke {
  name: string;
  start: number;
  end: number;
}

/** `freie_betten` → „Freie betten“: So steht die Lücke im Text. */
const describeLuecke = (platzhalter: string): string => {
  const wort = platzhalter.replace(/_/g, ' ').trim();
  return wort.charAt(0).toLocaleUpperCase('de') + wort.slice(1);
};

/** Der Baustein mit Datum, Uhrzeit und Einsatz ausgefüllt; was nur eine Hand weiß, bleibt Lücke. */
export function fillBaustein(
  baustein: EtbBaustein,
  einsatz: EinsatzAnzeige,
  konventionen: AnzeigeKonventionen,
): BausteinFelder {
  const luecken = ermittlePlatzhalter(baustein, einsatz, konventionen).map((name) => [
    name,
    `[${describeLuecke(name)}]`,
  ]);
  return setzeBausteinEin(baustein, einsatz, Object.fromEntries(luecken), konventionen);
}

/** Die Namen aller Lücken, die diese Bausteine lassen. */
export function getLueckenNamen(
  bausteine: readonly EtbBaustein[],
  einsatz: EinsatzAnzeige,
  konventionen: AnzeigeKonventionen,
): ReadonlySet<string> {
  return new Set(
    bausteine.flatMap((b) => ermittlePlatzhalter(b, einsatz, konventionen).map(describeLuecke)),
  );
}

/** Die offenen Lücken eines Textes. Andere eckige Klammern hat jemand so gemeint. */
export function findLuecken(text: string, namen: ReadonlySet<string>): Luecke[] {
  return [...text.matchAll(/\[([^[\]\n]+)\]/g)]
    .filter((m) => namen.has(m[1]))
    .map((m) => ({ name: m[1], start: m.index, end: m.index + m[0].length }));
}

/** Setzt `stueck` an die Stelle `start` bis `end`, mit einem Leerzeichen, wo sonst Wörter klebten. */
export function insertText(
  text: string,
  { start, end }: { start: number; end: number },
  stueck: string,
): { text: string; start: number } {
  const vor = text.slice(0, start);
  const nach = text.slice(end);
  const links = vor && !/\s$/.test(vor) ? `${vor} ` : vor;
  return {
    text: links + stueck + (nach && !/^[\s.,;:!?)]/.test(nach) ? ` ${nach}` : nach),
    start: links.length,
  };
}
