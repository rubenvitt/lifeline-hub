import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useArbeitsplatz } from './ArbeitsplatzProvider';
import type { FensterStand } from './kanal';
import { istWandPfad } from '../routing/deeplinks';
import { oeffneAufAnderemSchirm } from './andererSchirm';

/**
 * Zeigen und Öffnen im anderen Fenster (LLH-2729, Teil 3 des Epics LLH-2726).
 *
 * - **Karte nebenan:** ein anderes Fenster des Arbeitsplatzes, das zu sehen ist und die Lagekarte
 *   desselben Einsatzes zeigt; bei mehreren das zuletzt bediente. „Auf Karte zeigen“ fliegt dort
 *   hin, und das eigene Fenster bleibt stehen. Steht das eigene Fenster selbst auf dieser Karte,
 *   zeigt es selbst.
 * - **Im anderen Fenster öffnen:** das zuletzt bediente andere Fenster, das zu sehen ist; ohne eins
 *   entsteht ein neues (Desktop-App: Nebenfenster über `on_new_window`, Browser: ein Fenster statt
 *   eines Tabs).
 *
 * Ein verdeckter Tab ist nie Ziel: Dort sähe niemand, dass etwas geschieht, und hier geschähe
 * scheinbar nichts. Ohne Kanal (ein Fenster, gekoppeltes Gerät) bleibt alles wie heute.
 */

/**
 * Suchparameter von `lagekartePfad`, mit denen die Karte nur etwas zeigt. Was die Karte etwas
 * setzen lässt (`platzieren`, `zeichnen`), bleibt im eigenen Fenster.
 */
export const ZEIGE_SCHLUESSEL: ReadonlySet<string> = new Set([
  'zentrum',
  'gefahrengebiet',
  'evakuierungsbezirk',
  'abschnitt',
  'ort',
]);

const LAGEKARTE = /^\/einsaetze\/(\d+)\/lagekarte\/?$/;

/** Der Einsatz, dessen Lagekarte der Pfad (ohne Suchteil) zeigt, sonst `null`. */
export function lagekarteEinsatz(pfad: string): number | null {
  const treffer = LAGEKARTE.exec(pfad);
  if (!treffer) return null;
  const id = Number(treffer[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

const BASIS = 'http://arbeitsplatz.invalid';

/** Pfad mit Suchteil zerlegt; eine fremde Adresse ist keiner. */
function zerlegt(pfad: string): URL | null {
  if (!pfad.startsWith('/') || pfad.startsWith('//')) return null;
  try {
    const url = new URL(pfad, BASIS);
    return url.origin === BASIS ? url : null;
  } catch {
    return null;
  }
}

/**
 * Ist der Pfad ein „Auf Karte zeigen“ (Lagekarte mit nur zeigenden Parametern)? Dann der Einsatz.
 */
export function zeigeAuftrag(pfad: string): { einsatzId: number } | null {
  const url = zerlegt(pfad);
  if (!url) return null;
  const einsatzId = lagekarteEinsatz(url.pathname);
  if (einsatzId === null) return null;
  const schluessel = [...url.searchParams.keys()];
  if (schluessel.length === 0 || schluessel.some((k) => !ZEIGE_SCHLUESSEL.has(k))) return null;
  return { einsatzId };
}

/**
 * Wohin die Karte nebenan geht: ihre eigenen Parameter bleiben (etwa ein Stand der Historie),
 * die zeigenden kommen aus dem Auftrag.
 */
export function zeigeZiel(
  auftrag: string,
  hier: { pathname: string; search: string },
): { pathname: string; search: string } | null {
  const url = zerlegt(auftrag);
  if (!url) return null;
  if (url.pathname !== hier.pathname) return { pathname: url.pathname, search: url.search };
  const neu = new URLSearchParams(hier.search);
  for (const k of ZEIGE_SCHLUESSEL) neu.delete(k);
  url.searchParams.forEach((wert, k) => neu.set(k, wert));
  const text = neu.toString();
  return { pathname: url.pathname, search: text ? `?${text}` : '' };
}

/** Das zuletzt bediente sichtbare Fenster, das passt; die Wand (LLH-2730) ist nie Ziel. */
function zuletztBedient(
  andere: ReadonlyMap<string, FensterStand>,
  passt: (stand: FensterStand) => boolean,
): string | null {
  let ziel: string | null = null;
  let am = -Infinity;
  for (const [id, stand] of andere) {
    if (!stand.sichtbar || istWandPfad(stand.pfad) || !passt(stand)) continue;
    if (stand.bedientAm > am) {
      ziel = id;
      am = stand.bedientAm;
    }
  }
  return ziel;
}

/** Das Kartenfenster nebenan für diesen Einsatz, sonst `null`. */
export function kartenfensterNebenan(
  andere: ReadonlyMap<string, FensterStand>,
  einsatzId: number,
): string | null {
  return zuletztBedient(andere, (s) => lagekarteEinsatz(s.pfad) === einsatzId);
}

/** Das andere Fenster für „Im anderen Fenster öffnen“, sonst `null`. */
export function anderesFenster(andere: ReadonlyMap<string, FensterStand>): string | null {
  return zuletztBedient(andere, () => true);
}

/**
 * Ein neues Fenster mit dem Pfad. `popup` macht im Browser ein Fenster statt eines Tabs, so groß
 * wie dieses; die Desktop-App baut daraus ein Nebenfenster. Im Browser mit zweitem Schirm und
 * Freigabe (Chrome, Edge) liegt es gleich dort, so groß wie der Schirm (LLH-2732,
 * `andererSchirm.ts`). `noopener`: Es teilt nichts mit diesem, die Sitzung liegt im Cookie.
 */
export function oeffneNeuesFenster(pfad: string): void {
  const breite = Math.round(window.outerWidth || window.innerWidth);
  const hoehe = Math.round(window.outerHeight || window.innerHeight);
  const masse = breite > 0 && hoehe > 0 ? `,width=${breite},height=${hoehe}` : '';
  void oeffneAufAnderemSchirm(pfad, '_blank', 'neben', `popup,noopener${masse}`, ['noopener']);
}

export interface AndereFenster {
  /** Ein Kanal steht; ohne ihn gibt es keine anderen Fenster. */
  verbunden: boolean;
  /** Ein anderes Fenster ist zu sehen. */
  hatAnderes: boolean;
  /**
   * Zeigt einen „Auf Karte zeigen“-Pfad auf der Karte nebenan. `false`: keine da, kein solcher
   * Pfad, oder dieses Fenster zeigt die Karte selbst; dann geht der Aufrufer wie bisher.
   */
  zeigeNebenan: (pfad: string) => boolean;
  /** Öffnet den Pfad im zuletzt bedienten anderen Fenster, sonst in einem neuen. */
  imAnderenFenster: (pfad: string) => void;
}

/**
 * Zeigen und Öffnen im anderen Fenster; ohne Provider wie mit einem Fenster. Braucht keinen Router
 * (auch `Datensicht` ruft es): wo dieses Fenster steht, sagt `window.location`.
 */
export function useAndereFenster(): AndereFenster {
  const arbeitsplatz = useArbeitsplatz();
  const stand = useRef({ arbeitsplatz });
  useLayoutEffect(() => {
    stand.current = { arbeitsplatz };
  });

  const zeigeNebenan = useCallback((pfad: string) => {
    const ap = stand.current.arbeitsplatz;
    if (!ap?.verbunden) return false;
    const auftrag = zeigeAuftrag(pfad);
    if (!auftrag || lagekarteEinsatz(window.location.pathname) === auftrag.einsatzId) return false;
    const ziel = kartenfensterNebenan(ap.andere, auftrag.einsatzId);
    if (ziel === null) return false;
    ap.sende({ art: 'zeige', an: ziel, pfad });
    return true;
  }, []);

  const imAnderenFenster = useCallback((pfad: string) => {
    const ap = stand.current.arbeitsplatz;
    const ziel = ap?.verbunden ? anderesFenster(ap.andere) : null;
    if (ap && ziel !== null) ap.sende({ art: 'oeffne', an: ziel, pfad });
    else oeffneNeuesFenster(pfad);
  }, []);

  return {
    verbunden: arbeitsplatz?.verbunden ?? false,
    hatAnderes: arbeitsplatz ? anderesFenster(arbeitsplatz.andere) !== null : false,
    zeigeNebenan,
    imAnderenFenster,
  };
}

/** Ein Klick, der einem Link in diesem Fenster folgen würde (links, ohne Taste, ohne `target`). */
function zeigeLink(e: MouseEvent): string | null {
  if (e.defaultPrevented || e.button !== 0) return null;
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const ziel = e.target;
  if (!(ziel instanceof Element)) return null;
  const anker = ziel.closest('a[href]');
  if (!(anker instanceof HTMLAnchorElement)) return null;
  if ((anker.target && anker.target !== '_self') || anker.hasAttribute('download')) return null;
  if (anker.origin !== window.location.origin) return null;
  const pfad = `${anker.pathname}${anker.search}`;
  return zeigeAuftrag(pfad) ? pfad : null;
}

/**
 * Nimmt Aufträge anderer Fenster an und schickt „Auf Karte zeigen“ an die Karte nebenan. Genau
 * einmal je Fenster, unter dem Rahmen (`App.tsx`, `SitzungsLayout`), neben `useEinsatzFolgt`.
 *
 * - `zeige`: Die Lagekarte springt (ein neuer Eintrag mit den zeigenden Parametern, die Karte
 *   wendet ihn an und räumt ihn wie jeden Link-Auftrag).
 * - `oeffne`: Das Fenster geht auf den Pfad. Steht hier eine ungespeicherte Eingabe offen, fragt
 *   die Seite wie bei jedem Wegführen.
 * - Jeder Link auf „Auf Karte zeigen“ geht an die Karte nebenan, wenn es eine gibt: ein Hörer in
 *   der Einfangphase vor React, damit keine Seite einen eigenen Weg braucht. Was per `navigate`
 *   zeigt (Menüeinträge), ruft `useAndereFenster().zeigeNebenan`.
 */
export function useFensterAuftraege(): void {
  const arbeitsplatz = useArbeitsplatz();
  const abonniere = arbeitsplatz?.abonniere;
  const verbunden = arbeitsplatz?.verbunden ?? false;
  const navigate = useNavigate();
  const location = useLocation();
  const hier = useRef(location);
  useLayoutEffect(() => {
    hier.current = location;
  });
  const { zeigeNebenan } = useAndereFenster();

  useEffect(() => {
    if (!abonniere) return;
    return abonniere((n) => {
      if (n.art === 'oeffne') {
        void navigate(n.pfad);
        return;
      }
      if (n.art !== 'zeige') return;
      const ziel = zeigeZiel(n.pfad, hier.current);
      if (ziel) void navigate(ziel);
    });
  }, [abonniere, navigate]);

  useEffect(() => {
    if (!verbunden) return;
    const beimKlick = (e: MouseEvent) => {
      const pfad = zeigeLink(e);
      if (pfad === null || !zeigeNebenan(pfad)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('click', beimKlick, { capture: true });
    return () => window.removeEventListener('click', beimKlick, { capture: true });
  }, [verbunden, zeigeNebenan]);
}
