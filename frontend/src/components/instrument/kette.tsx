import {
  cloneElement,
  createElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useRuhigeGestalt } from '../../einsatz/neuerRahmen';

/**
 * Angaben nebeneinander: im bisherigen Rahmen mit Mittelpunkt („4 Abschnitte · 31 Einheiten“), im
 * neuen mit Komma (Regel: `lebenslinie/AGENTS.md`, „Ruhige Gestalt“). Wer selbst zusammensetzt,
 * nimmt {@link useTrenner}; ein Baustein, der eine fertige Kette bekommt, {@link useOhneMittelpunkt}.
 *
 * Was ein Mensch geschrieben hat, bleibt Zeichen für Zeichen stehen, auch ein Mittelpunkt darin: In einer
 * Kette steht es in {@link Wortlaut}, in einem Text setzt der Aufrufer den Trenner selbst.
 */
const PUNKT = ' · ';
const KOMMA = ', ';

/** Der Trenner zwischen zwei Angaben. */
export const useTrenner = (): string => (useRuhigeGestalt() ? KOMMA : PUNKT);

/** Ein Punkt mit Abstand trennt Angaben; „a·b“ und die Ladepunkte „····“ sind Text. */
const TRENNPUNKT = /(?<!·)(?:\s+·(?!·)\s*|·\s+|^·$)/g;
const ohnePunkte = (text: string): string => text.replace(TRENNPUNKT, KOMMA);

/**
 * Ersetzt in einer fertigen Kette die Mittelpunkte durch Kommas, auch in Fragmenten und
 * HTML-Elementen. In ein eigenes Bauteil sieht sie nicht hinein: Das nimmt selbst den Trenner.
 */
export function ohneMittelpunkt(knoten: ReactNode): ReactNode {
  if (typeof knoten === 'string') return ohnePunkte(knoten);
  if (Array.isArray(knoten)) return knoten.map(ohneMittelpunkt);
  if (!isValidElement(knoten)) return knoten;
  if (typeof knoten.type !== 'string' && knoten.type !== Fragment) return knoten;
  const { children } = (knoten as ReactElement<{ children?: ReactNode }>).props;
  if (children == null) return knoten;
  const neu = ohneMittelpunkt(children);
  return Array.isArray(neu)
    ? cloneElement(knoten, undefined, ...neu)
    : cloneElement(knoten, undefined, neu);
}

const unveraendert = <T extends ReactNode>(knoten: T): ReactNode => knoten;

/** Nimmt einer fertigen Kette im neuen Rahmen die Mittelpunkte, sonst gibt er sie zurück. */
export const useOhneMittelpunkt = (): ((knoten: ReactNode) => ReactNode) =>
  useRuhigeGestalt() ? ohneMittelpunkt : unveraendert;

/** Text eines Menschen (Name, Ort, Meldung) in einer Kette: {@link ohneMittelpunkt} sieht nicht hinein. */
export function Wortlaut({ children }: { children: ReactNode }): ReactNode {
  return children;
}

/** Eine Kette, die eine Seite selbst zusammensetzt: im neuen Rahmen ohne Mittelpunkte. */
export function Kette({ children }: { children: ReactNode }): ReactNode {
  const ergebnis = useOhneMittelpunkt()(children);
  // Feste Kinder, keine Liste: Als Fragment braucht keins einen Schlüssel.
  return Array.isArray(ergebnis) ? createElement(Fragment, null, ...ergebnis) : ergebnis;
}

/** Wort und was dazugehört: „Einheiten · 2 ohne Ausgabe“, im neuen Rahmen „Einheiten: 2 ohne Ausgabe“. */
export function KopfKette({ children }: { children: string }): ReactNode {
  return useRuhigeGestalt() ? ohnePunkte(children.replace(PUNKT, ': ')) : children;
}

/** Überschrift mit ihrer Anzahl: „Mit Ausgabe · 3“, im neuen Rahmen „Mit Ausgabe (3)“. */
export function WortMitZahl({ wort, zahl }: { wort: string; zahl: number }): ReactNode {
  return useRuhigeGestalt() ? `${wort} (${zahl})` : `${wort}${PUNKT}${zahl}`;
}
