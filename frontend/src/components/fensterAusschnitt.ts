/**
 * Virtualisierung über den BILDLAUF DER SEITE (LFH-949, Entscheidung Ruben 07.10.2026). Große Listen
 * rendern nur ihren Sichtbereich plus einen Überhang; Platzhalter oben und unten tragen die Höhe der
 * übrigen, damit die Bildlaufleiste der Seite ehrlich bleibt.
 *
 * Gerechnet wird gegen `window`, nicht gegen einen eigenen Container: stehende Kopfzeile
 * (`useRahmenOben`), Überlauf-Gates und das Tablet ohne Bildlauf im Bildlauf bleiben, wie sie sind.
 * Das schließt antds `virtual` aus (braucht `scroll.y`). Keine Bibliothek: die Rechnung ist eine
 * Präfixsumme, die Tabelle braucht ihre Platzhalterzeilen ohnehin selbst.
 *
 * Höhen werden GEMESSEN, über die Abstände der gerenderten Einträge zueinander; so zählen
 * Aufklappbereich und Baumkinder zu ihrem Eintrag. Ungemessene Einträge schätzt das Mittel der
 * gemessenen. Eine Messung von 0 (jsdom, verborgen) gilt als nicht gemessen.
 *
 * Herleitung: `/mnt/project-files/lfh-949/design.md`, D1–D3.
 */
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Key,
  type RefObject,
} from 'react';

/** Wie weit über und unter dem Sichtbereich noch gerendert wird (px). */
export const AUSSCHNITT_UEBERHANG = 800;

/** Attribut am Element jedes gerenderten Eintrags; trägt dessen Schlüssel. */
export const FENSTER_EINTRAG = 'data-fenster-eintrag';
/** Attribut am Platzhalter hinter dem letzten gerenderten Eintrag (Messende). */
export const FENSTER_ENDE = 'data-fenster-ende';

export interface AusschnittEingabe {
  /** Gemessene Höhe je Eintrag in Folge; `undefined` oder 0 = nicht gemessen. */
  hoehen: readonly (number | undefined)[];
  schaetzung: number;
  /** Sichtbereich relativ zum Anfang des ersten Eintrags (px). */
  sichtVon: number;
  sichtBis: number;
  ueberhang: number;
  /** Index eines Eintrags, der im Ausschnitt stehen MUSS (Deeplink); sonst `null`. */
  anker: number | null;
}

export interface Ausschnitt {
  /** Erster gerenderter Index. */
  von: number;
  /** Erster NICHT mehr gerenderter Index. */
  bis: number;
  /** Höhe des Platzhalters oben bzw. unten (px). */
  oben: number;
  unten: number;
  gesamt: number;
}

export function berechneAusschnitt(e: AusschnittEingabe): Ausschnitt {
  const n = e.hoehen.length;
  if (n === 0) return { von: 0, bis: 0, oben: 0, unten: 0, gesamt: 0 };
  const hoehe = (i: number) => {
    const h = e.hoehen[i];
    return h != null && h > 0 ? h : e.schaetzung;
  };
  // Präfixsumme: anfang[i] = Oberkante von Eintrag i, anfang[n] = Gesamthöhe.
  const anfang = new Array<number>(n + 1);
  anfang[0] = 0;
  for (let i = 0; i < n; i++) anfang[i + 1] = anfang[i] + hoehe(i);
  const gesamt = anfang[n];

  const spanne = Math.max(0, e.sichtBis - e.sichtVon);
  let sichtVon = e.sichtVon;
  if (e.anker != null && e.anker >= 0 && e.anker < n) {
    const mitte = anfang[e.anker] + hoehe(e.anker) / 2;
    const innen = anfang[e.anker] >= e.sichtVon - e.ueberhang && mitte <= e.sichtBis + e.ueberhang;
    // Ein Anker außerhalb zentriert den Ausschnitt auf sich, statt ihn bis zu sich zu dehnen.
    if (!innen) sichtVon = mitte - spanne / 2;
  }
  // Hinter dem Ende (Liste geschrumpft): die letzten Einträge bleiben stehen.
  sichtVon = Math.min(sichtVon, Math.max(0, gesamt - spanne));
  const unterkante = sichtVon - e.ueberhang;
  const oberkante = sichtVon + spanne + e.ueberhang;

  let von = 0;
  while (von < n - 1 && anfang[von + 1] <= unterkante) von++;
  let bis = von + 1;
  while (bis < n && anfang[bis] < oberkante) bis++;
  return { von, bis, oben: anfang[von], unten: gesamt - anfang[bis], gesamt };
}

interface FensterArgs {
  /** Schlüssel aller Einträge in Folge. */
  schluessel: readonly Key[];
  /** Unter der Schwelle `false`: dann rendert alles, ohne Messung und Zuhörer. */
  aktiv: boolean;
  /** Startschätzung, bis etwas gemessen ist. */
  schaetzung: number;
  /** Element, an dem der erste Eintrag beginnt (oberer Platzhalter). */
  start: RefObject<HTMLElement | null>;
  /** Wurzel, in der die Einträge gesucht werden. */
  wurzel: RefObject<HTMLElement | null>;
  /** Schlüssel des Eintrags, der gerendert und gezeigt werden muss (Deeplink). */
  anker?: Key | null;
  ueberhang?: number;
}

/**
 * Der Hook zum Rechenteil. Liefert den Ausschnitt; der Aufrufer rendert `schluessel.slice(von, bis)`,
 * setzt {@link FENSTER_EINTRAG} an jeden Eintrag, {@link FENSTER_ENDE} an den unteren Platzhalter und
 * hängt `start` an den oberen.
 */
export function useFensterAusschnitt({
  schluessel,
  aktiv,
  schaetzung,
  start,
  wurzel,
  anker = null,
  ueberhang = AUSSCHNITT_UEBERHANG,
}: FensterArgs): Ausschnitt {
  const hoehen = useRef(new Map<Key, number>());
  /*
   * Die Sicht steht in einem Ref, nicht im Zustand (LLH-2703): Ein Rollschritt ändert sie fast
   * immer, den Ausschnitt aber selten. Als Zustand renderte jeder Schritt den Verwender neu, die
   * ganze Tabelle (im Handy-Querformat mit 4-facher Drosselung 150 ms je Schritt im
   * Produktionsbau, 600 ms im Dev-Server). Jetzt rechnen Bildlauf und Messung den Ausschnitt selbst
   * und rendern nur, wenn er sich ändert.
   */
  const sicht = useRef({ von: 0, bis: fensterHoehe() });
  // Version: steigt, wenn eine Messung oder der Bildlauf den Ausschnitt ändert.
  const [, setVersion] = useState(0);
  /*
   * Den neuen Ausschnitt rendert eine Transition: React stückelt die Arbeit, das Rollen läuft
   * weiter, und der Überhang trägt die Zeilen, bis er steht. Solange eine aussteht, plant der
   * Bildlauf keine zweite (jede neue begänne den Render von vorn); der Commit prüft nach.
   */
  const ausstehend = useRef(false);
  const imHintergrund = useCallback(() => {
    if (ausstehend.current) return;
    ausstehend.current = true;
    startTransition(() => setVersion((v) => v + 1));
  }, []);
  // Der Anker gilt, bis jemand rollt: nach `scrollIntoView` steht die Sicht ohnehin um ihn herum.
  // Schon im ersten Render gesetzt, damit ein `scrolleZurZeile` des Verwenders die Zeile findet.
  const [aktiverAnker, setAktiverAnker] = useState<Key | null>(anker);
  useEffect(() => {
    setAktiverAnker(anker);
  }, [anker]);

  const schaetzwert = mittel(hoehen.current) ?? schaetzung;
  const ankerIndex = aktiverAnker == null ? -1 : schluessel.indexOf(aktiverAnker);
  // Die Sicht dieses Renders: Gegen sie prüft die Messung, was die Höhen allein ändern.
  const sichtImRender = sicht.current;
  const ausschnitt = aktiv
    ? berechneAusschnitt({
        hoehen: schluessel.map((k) => hoehen.current.get(k)),
        schaetzung: schaetzwert,
        sichtVon: sichtImRender.von,
        sichtBis: sichtImRender.bis,
        ueberhang,
        anker: ankerIndex >= 0 ? ankerIndex : null,
      })
    : { von: 0, bis: schluessel.length, oben: 0, unten: 0, gesamt: 0 };

  // Was der letzte Commit gezeigt hat; dagegen prüfen Bildlauf und Messung, ob ein Render nötig ist.
  const gezeigt = useRef<Gezeigt | null>(null);
  useLayoutEffect(() => {
    gezeigt.current = {
      ausschnitt,
      sicht: sichtImRender,
      schluessel,
      schaetzung,
      anker: aktiverAnker,
      ueberhang,
    };
    if (!ausstehend.current) return;
    // Gerollt, während die Transition lief: steht der Ausschnitt noch nicht, gleich die nächste.
    ausstehend.current = false;
    if (aktiv && vergleiche(gezeigt.current, hoehen.current, sicht.current) !== 'gleich') {
      imHintergrund();
    }
  });

  const leseSicht = useCallback(() => {
    const oben = start.current?.getBoundingClientRect().top ?? 0;
    return { von: -oben, bis: fensterHoehe() - oben };
  }, [start]);

  // Bildlauf und Größe: höchstens einmal je Bild, und nur ein Render, wenn sich der AUSSCHNITT
  // ändert (Einträge oder Platzhalter), nicht schon, wenn sich die Sicht bewegt.
  useEffect(() => {
    if (!aktiv) return;
    let bild = 0;
    const lauf = () => {
      if (bild) return;
      bild = requestAnimationFrame(() => {
        bild = 0;
        sicht.current = leseSicht();
        const g = gezeigt.current;
        if (g?.anker != null) setAktiverAnker(null);
        else if (g == null || vergleiche(g, hoehen.current, sicht.current) !== 'gleich') {
          imHintergrund();
        }
      });
    };
    sicht.current = leseSicht();
    ausstehend.current = false;
    setVersion((v) => v + 1);
    window.addEventListener('scroll', lauf, { passive: true });
    window.addEventListener('resize', lauf);
    return () => {
      window.removeEventListener('scroll', lauf);
      window.removeEventListener('resize', lauf);
      if (bild) cancelAnimationFrame(bild);
    };
  }, [aktiv, leseSicht, imHintergrund]);

  /*
   * Messen nach jedem Render: Abstand von Eintrag zu Eintrag, der letzte bis zum Messende. Ohne
   * Abhängigkeiten, weil jeder Render Höhen ändern kann (Aufklappen, geänderter Inhalt); die
   * Schleife endet, weil nur eine Änderung über 1 px neu rendert.
   *
   * Sofort (vor dem nächsten Bild) nur, wenn sich Einträge oder der obere Platzhalter verschieben:
   * das sähe man. Weicht nur der untere Platzhalter ab (eine neue Zeile ist anders hoch als
   * geschätzt), liegt alles darunter außer Sicht; das trägt die Transition nach (LLH-2703). Sonst
   * folgte jedem neuen Ausschnitt ein zweiter, blockierender Render der ganzen Tabelle.
   */
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- misst bewusst nach jedem Render
  useLayoutEffect(() => {
    if (!aktiv || !wurzel.current) return;
    const eintraege = Array.from(
      wurzel.current.querySelectorAll<HTMLElement>(`[${FENSTER_EINTRAG}]`),
    );
    const ende = wurzel.current.querySelector<HTMLElement>(`[${FENSTER_ENDE}]`);
    let geaendert = false;
    eintraege.forEach((el, i) => {
      const k = el.getAttribute(FENSTER_EINTRAG);
      if (k == null) return;
      const naechstes = eintraege[i + 1] ?? ende;
      if (!naechstes) return;
      const h = naechstes.getBoundingClientRect().top - el.getBoundingClientRect().top;
      if (!(h > 0)) return;
      const schluesselEcht = schluesselZu(k, schluessel);
      const alt = hoehen.current.get(schluesselEcht);
      if (alt == null || Math.abs(alt - h) > 1) {
        hoehen.current.set(schluesselEcht, h);
        geaendert = true;
      }
    });
    if (!geaendert) return;
    const g = gezeigt.current;
    // Gegen die Sicht des Renders: ist seither gerollt worden, plant das der Commit oben nach.
    const ergebnis = g == null ? 'anders' : vergleiche(g, hoehen.current, g.sicht);
    if (ergebnis === 'anders') setVersion((v) => v + 1);
    else if (ergebnis === 'unten') imHintergrund();
  });

  // Der Deeplink steht jetzt im DOM: ins Bild damit (jsdom kennt `scrollIntoView` nicht).
  useLayoutEffect(() => {
    if (!aktiv || aktiverAnker == null || !wurzel.current) return;
    const el = wurzel.current.querySelector<HTMLElement>(
      `[${FENSTER_EINTRAG}="${CSS.escape(String(aktiverAnker))}"]`,
    );
    el?.scrollIntoView?.({ block: 'center' });
  }, [aktiv, aktiverAnker, wurzel]);

  return ausschnitt;
}

interface Gezeigt {
  ausschnitt: Ausschnitt;
  /** Die Sicht, mit der der Ausschnitt gerechnet wurde. */
  sicht: { von: number; bis: number };
  schluessel: readonly Key[];
  schaetzung: number;
  anker: Key | null;
  ueberhang: number;
}

/**
 * Wie sich der Ausschnitt zu den jetzigen Höhen und der jetzigen Sicht vom gezeigten unterschiede:
 * `anders` mit anderen Einträgen oder einem oberen Platzhalter, der um mehr als 1 px abweicht (wie
 * die Messung), `unten` nur im unteren Platzhalter, sonst `gleich`.
 */
function vergleiche(
  g: Gezeigt,
  hoehen: ReadonlyMap<Key, number>,
  sicht: { von: number; bis: number },
): 'gleich' | 'unten' | 'anders' {
  const ankerIndex = g.anker == null ? -1 : g.schluessel.indexOf(g.anker);
  const neu = berechneAusschnitt({
    hoehen: g.schluessel.map((k) => hoehen.get(k)),
    schaetzung: mittel(hoehen) ?? g.schaetzung,
    sichtVon: sicht.von,
    sichtBis: sicht.bis,
    ueberhang: g.ueberhang,
    anker: ankerIndex >= 0 ? ankerIndex : null,
  });
  const alt = g.ausschnitt;
  if (neu.von !== alt.von || neu.bis !== alt.bis || Math.abs(neu.oben - alt.oben) > 1) {
    return 'anders';
  }
  return Math.abs(neu.unten - alt.unten) > 1 ? 'unten' : 'gleich';
}

function fensterHoehe(): number {
  return typeof window === 'undefined' ? 0 : window.innerHeight;
}

function mittel(werte: ReadonlyMap<Key, number>): number | null {
  if (werte.size === 0) return null;
  let summe = 0;
  for (const w of werte.values()) summe += w;
  return summe / werte.size;
}

/** Das Attribut ist ein String; numerische Schlüssel kommen als Zahl zurück. */
function schluesselZu(text: string, schluessel: readonly Key[]): Key {
  const zahl = Number(text);
  return text !== '' && Number.isFinite(zahl) && schluessel.includes(zahl) ? zahl : text;
}
