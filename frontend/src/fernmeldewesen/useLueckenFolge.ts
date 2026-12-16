import { useCallback, useRef, useState, type RefObject } from 'react';
import { lueckenAnsage, lueckenImDom, naechsteLuecke } from './lueckenFolge';

/**
 * ‹ › im Kopf der Pläne (LLH-2603): springt mit dem Fokus von Lücke zu Lücke. Regeln in
 * `fernmeldewesen/lueckenFolge.ts`. Die Ansage nach dem Sprung liest der Kopf vor (`aria-live`).
 */
export interface LueckenFolge {
  vor: () => void;
  zurueck: () => void;
  /** Ansage des letzten Sprungs, leer vor dem ersten. */
  ansage: string;
}

function nameVon(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Die Folge aus dem DOM: alle Elemente mit `data-luecke` unter `wurzel`, in DOM-Folge (Organigramm,
 * Funkplan-Tabelle). Der Stand ist die Lücke, die den Fokus hält oder enthält; sonst die zuletzt
 * angesprungene.
 */
export function useLueckenFolgeImDom(wurzel: RefObject<Element | null>): LueckenFolge {
  const zuletzt = useRef<string | null>(null);
  const [ansage, setAnsage] = useState('');
  const springe = useCallback(
    (richtung: 1 | -1) => {
      const w = wurzel.current;
      if (!w) return;
      const liste = lueckenImDom(w);
      const aktiv = document.activeElement;
      let aktuell = liste.findIndex((el) => aktiv != null && (el === aktiv || el.contains(aktiv)));
      if (aktuell < 0 && zuletzt.current != null) {
        aktuell = liste.findIndex((el) => el.getAttribute('data-luecke') === zuletzt.current);
      }
      const i = naechsteLuecke(liste.length, aktuell < 0 ? null : aktuell, richtung);
      if (i == null) return;
      const el = liste[i];
      zuletzt.current = el.getAttribute('data-luecke');
      el.focus();
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      setAnsage(lueckenAnsage(i, liste.length, nameVon(el)));
    },
    [wurzel],
  );
  return {
    vor: useCallback(() => springe(1), [springe]),
    zurueck: useCallback(() => springe(-1), [springe]),
    ansage,
  };
}

export interface LueckenZiel {
  /** `<element>:<art>` (`lueckenFolge.ts:lueckenSchluessel`). */
  schluessel: string;
  /** Für die Ansage, z. B. „EA 4, kein Telefon“. */
  name: string;
}

/**
 * Die Folge aus einer Liste, wenn der Plan seine Lücken nicht als DOM-Elemente führt (Skizze: die
 * Fläche wählt und fokussiert das Element selbst, roving tabindex). `springe` bekommt das Ziel.
 */
export function useLueckenFolgeListe<Z extends LueckenZiel>(
  ziele: readonly Z[],
  springe: (ziel: Z) => void,
): LueckenFolge {
  const zuletzt = useRef<string | null>(null);
  const [ansage, setAnsage] = useState('');
  const geh = useCallback(
    (richtung: 1 | -1) => {
      const aktuell = ziele.findIndex((z) => z.schluessel === zuletzt.current);
      const i = naechsteLuecke(ziele.length, aktuell < 0 ? null : aktuell, richtung);
      if (i == null) return;
      const z = ziele[i];
      zuletzt.current = z.schluessel;
      springe(z);
      setAnsage(lueckenAnsage(i, ziele.length, z.name));
    },
    [ziele, springe],
  );
  return {
    vor: useCallback(() => geh(1), [geh]),
    zurueck: useCallback(() => geh(-1), [geh]),
    ansage,
  };
}
