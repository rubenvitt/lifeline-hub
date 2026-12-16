import { lueckenAmBild, type Fernmeldenetz } from '../fernmeldeskizze';
import { lueckenSchluessel } from '../lueckenFolge';
import type { LueckenZiel } from '../useLueckenFolge';
import { fokusfolge } from './bedienung';

/** Ein Ziel von ‹ › in der Skizze: das Element, an dem die Lücke steht. */
export interface SkizzenLueckenZiel extends LueckenZiel {
  element: string;
}

/**
 * Die Lücken der Skizze in Lesefolge (LLH-2603): Fokusfolge der Elemente (`bedienung.ts`), je
 * Element in der Folge seiner Lückenzeile. Dieselben Lücken wie `countLuecken` (Eigenschaftstest in
 * `fernmeldenetz.test.ts`); mit `imAusschnitt` nur die des Ausschnitts.
 */
export function skizzenLueckenZiele(
  netz: Fernmeldenetz,
  imAusschnitt: (element: string) => boolean = () => true,
): SkizzenLueckenZiel[] {
  const rang = new Map(fokusfolge(netz).map((k, i) => [k, i]));
  const name = new Map(
    [...netz.stellen, ...netz.schienen].map((x) => [x.key, x.bezeichnung] as const),
  );
  return lueckenAmBild(netz)
    .flatMap(({ element, luecke }, i) =>
      element != null && imAusschnitt(element) ? [{ element, luecke, i }] : [],
    )
    .sort(
      (a, b) =>
        (rang.get(a.element) ?? Number.MAX_SAFE_INTEGER) -
          (rang.get(b.element) ?? Number.MAX_SAFE_INTEGER) || a.i - b.i,
    )
    .map(({ element, luecke }) => ({
      element,
      schluessel: lueckenSchluessel(element, luecke.art),
      name: `${name.get(element) ?? element}, ${luecke.text}`,
    }));
}
