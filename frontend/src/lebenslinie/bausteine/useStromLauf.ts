import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { readRahmenOben } from '../../components/rahmenOben';
import { rahmenUntenPx } from '../../components/rahmenUnten';
import { istAmEnde, useFunkprotokollLauf } from '../../components/useFunkprotokollLauf';
import {
  EIGENE_EINGABE,
  liesStelle,
  merkeStelle,
  ROLL_FRIST_MS,
  rollSchluessel,
  type RollStelle,
} from '../../routing/rollGedaechtnis';
import { useUntenVerdeckt } from '../rahmen/useUntenVerdeckt';

/** Höhe, die der Rahmen über seine Leiste hinaus deckt; so viel weiter lässt sich die Seite rollen. */
export const VERDECKT_VAR = '--ll-strom-verdeckt';
/** So lange nach dem letzten Rollen steht fest, bei welcher Zeile Tab hält. */
const RUHE_MS = 150;

interface Anker {
  key: string;
  /** Abstand vom Anfang der Seite: Rollen ändert ihn nicht, nur was darüber dazukommt oder geht. */
  oben: number;
}

interface LaufProps {
  spalte: RefObject<HTMLElement | null>;
  /** Etwas unter der Spalte, in dem keine Zeile steht. */
  fuss: RefObject<HTMLElement | null>;
  /** Die jüngste, die älteste gezeigte Zeile und wie viele es sind. */
  juengste: string | undefined;
  aelteste: string | undefined;
  anzahl: number;
  ansicht: string | undefined;
  /** Das Ende des Stroms steht im Fenster. */
  hasEnde: boolean;
  hasZiel: boolean;
}

const zeilenIn = (spalte: HTMLElement | null) =>
  spalte ? [...spalte.querySelectorAll<HTMLElement>('[data-zeile]')] : [];

export const findZeile = (spalte: HTMLElement | null, key: string): HTMLElement | undefined =>
  spalte?.querySelector<HTMLElement>(`[data-zeile="${CSS.escape(key)}"]`) ?? undefined;

/** Tiefer lässt sich die Seite nicht rollen, auch weil sie eben kürzer wurde. */
const isAmSeitenende = () => {
  const { scrollHeight, clientHeight } = document.documentElement;
  return window.scrollY >= scrollHeight - clientHeight - 1;
};

/**
 * Die Zeilen im Bild, sonst die nächste darunter: Quer am Handy steht am Anfang keine darin. Gesucht
 * wird halbierend: Bei 3000 Zeilen kostete jede einzelne zu messen das Rollen.
 */
function readBild(spalte: HTMLElement | null): HTMLElement[] {
  const zeilen = zeilenIn(spalte);
  const oben = readRahmenOben();
  const unten = window.innerHeight - rahmenUntenPx();
  let von = 0;
  let bis = zeilen.length;
  while (von < bis) {
    const mitte = (von + bis) >> 1;
    if (zeilen[mitte].getBoundingClientRect().bottom > oben) bis = mitte;
    else von = mitte + 1;
  }
  let ende = von + 1;
  while (ende < zeilen.length && zeilen[ende].getBoundingClientRect().top < unten) ende++;
  return zeilen.slice(von, ende);
}

/**
 * Bildlauf des Stroms am Dokument. Öffnen am Ende und Mitlaufen kommen aus `useFunkprotokollLauf`, wie
 * auf der alten Seite; dazu kommt hier:
 *
 * - Was sich über der gelesenen Zeile ändert, bewegt sie nicht: Ältere davor, eine Seite, die aus dem
 *   Fenster fällt, ein Nachtrag mitten hinein.
 * - Was der Rahmen unten zusätzlich deckt, wird unter dem letzten Eintrag frei gehalten.
 * - Zurück und Neuladen führen zur gelesenen Zeile statt zu einer Pixelzahl.
 */
export function useStromLauf({
  spalte,
  fuss,
  juengste,
  aelteste,
  anzahl,
  ansicht,
  hasEnde,
  hasZiel,
}: LaufProps) {
  const schluessel = rollSchluessel(useLocation());
  const isPop = useNavigationType() === 'POP';
  const [zurueck] = useState(() => (isPop ? liesStelle(schluessel) : undefined));
  /** Bis zur ersten eigenen Eingabe hält die Seite, wohin Zurück geführt hat. */
  const rueckweg = useRef<RollStelle | undefined>(zurueck);
  const [ende] = useState(() => ({ spalte, fussVariable: VERDECKT_VAR }));
  const anker = useRef<readonly Anker[]>([]);
  const gerollt = useRef(0);
  const stelle = useRef<RollStelle | undefined>(zurueck);
  /** Rollstand und Höhe, bei denen die Seite zuletzt am Ende stand. */
  const endeBei = useRef({ gerollt: 0, unterkante: 0 });
  const [oberste, setOberste] = useState<string>();

  /**
   * Das Ende verlässt nur, wer hochrollt oder unten etwas aufklappt, nie der Rahmen: Füllt das Blatt den
   * Schirm, fehlt seine Leiste kurz in der Seite, der Browser zieht sie an ihr neues Ende, und danach
   * läge der letzte Eintrag hinter der Leiste, ohne dass noch etwas ihn hervorholte.
   */
  const checkEnde = useCallback(() => {
    const unterkante = (spalte.current?.getBoundingClientRect().bottom ?? 0) + window.scrollY;
    const { gerollt: zuletzt, unterkante: vorher } = endeBei.current;
    if (istAmEnde(ende) || (stelle.current === 'ende' && isAmSeitenende())) {
      endeBei.current = { gerollt: window.scrollY, unterkante };
      return true;
    }
    return stelle.current === 'ende' && unterkante <= vorher + 1 && window.scrollY >= zuletzt - 1;
  }, [spalte, ende]);

  const merke = useCallback(() => {
    const bild = readBild(spalte.current).map((el) => ({
      key: el.dataset.zeile!,
      top: el.getBoundingClientRect().top,
    }));
    gerollt.current = window.scrollY;
    anker.current = bild.map(({ key, top }) => ({ key, oben: top + window.scrollY }));
    if (bild.length > 0 && !rueckweg.current)
      stelle.current = checkEnde() ? 'ende' : { zeile: bild[0].key, oben: bild[0].top };
  }, [spalte, checkEnde]);

  /** Hält die gelesene Zeile. Die erste, die es noch gibt: Eine andere kann inzwischen fort sein. */
  const halte = useCallback(() => {
    const weg = rueckweg.current;
    if (weg === 'ende') return;
    let um = 0;
    if (weg) {
      const el = findZeile(spalte.current, weg.zeile);
      if (el) um = el.getBoundingClientRect().top - weg.oben;
    } else {
      for (const { key, oben } of anker.current) {
        const el = findZeile(spalte.current, key);
        if (!el) continue;
        um = el.getBoundingClientRect().top + window.scrollY - oben;
        // Wurde die Seite kürzer, hat der Browser sie schon an ihr neues Ende gezogen.
        if (um !== 0 && isAmSeitenende()) um += Math.max(0, gerollt.current - window.scrollY);
        break;
      }
    }
    if (Math.abs(um) >= 0.5) window.scrollBy?.({ top: um, behavior: 'instant' });
  }, [spalte]);

  useLayoutEffect(halte);

  const { amEnde, zumEnde } = useFunkprotokollLauf({
    // Nicht die Spalte: Der Lauf hielte dann seinen eigenen Anker neben dem hier und mäße dafür bei
    // jedem Bild alle Zeilen. Ihre Höhe beobachtet er über `ende`.
    wurzel: fuss,
    bereit: true,
    juengste,
    aelteste,
    bestand: anzahl,
    start: ansicht,
    kopfImFenster: hasEnde,
    ohneStartlauf: hasZiel || (zurueck !== undefined && zurueck !== 'ende'),
    ende,
  });

  useUntenVerdeckt(spalte, (px) => {
    const war = stelle.current === 'ende';
    const wurzel = document.documentElement.style;
    if (px > 0) wurzel.setProperty(VERDECKT_VAR, `${px}px`);
    else wurzel.removeProperty(VERDECKT_VAR);
    if (war && spalte.current) zumEnde();
    merke();
  });

  // Neben dem Bildlauf ändern sich Höhen auch so: Schrift lädt nach, ein offener Eintrag wächst.
  useEffect(() => {
    let bild = 0;
    let ruhe: ReturnType<typeof setTimeout> | undefined;
    const settle = () => setOberste(anker.current[0]?.key);
    const onRollen = () => {
      gerollt.current = window.scrollY;
      // Gleich, nicht erst im nächsten Bild: Bis dahin kann die Seite wieder länger sein.
      if (stelle.current === 'ende' && isAmSeitenende()) endeBei.current.gerollt = window.scrollY;
      cancelAnimationFrame(bild);
      bild = requestAnimationFrame(() => {
        if (rueckweg.current === 'ende') zumEnde();
        else if (rueckweg.current) halte();
        merke();
        clearTimeout(ruhe);
        ruhe = setTimeout(settle, RUHE_MS);
      });
    };
    const groesse = new ResizeObserver(() => {
      halte();
      merke();
    });
    if (spalte.current) groesse.observe(spalte.current);
    window.addEventListener('scroll', onRollen, { passive: true });
    window.addEventListener('resize', onRollen);
    return () => {
      cancelAnimationFrame(bild);
      clearTimeout(ruhe);
      groesse.disconnect();
      window.removeEventListener('scroll', onRollen);
      window.removeEventListener('resize', onRollen);
    };
  }, [spalte, halte, merke, zumEnde]);

  useEffect(() => {
    if (!rueckweg.current) return;
    const endRueckweg = () => {
      rueckweg.current = undefined;
    };
    const frist = setTimeout(endRueckweg, ROLL_FRIST_MS);
    for (const art of EIGENE_EINGABE)
      window.addEventListener(art, endRueckweg, { capture: true, passive: true });
    return () => {
      clearTimeout(frist);
      for (const art of EIGENE_EINGABE)
        window.removeEventListener(art, endRueckweg, { capture: true });
    };
  }, []);

  // Auch wenn es auf derselben Seite weitergeht, gehört die Stelle zum Eintrag davor.
  useLayoutEffect(() => {
    const schreibeStelle = () => {
      if (stelle.current) merkeStelle(schluessel, stelle.current);
    };
    window.addEventListener('pagehide', schreibeStelle);
    return () => {
      window.removeEventListener('pagehide', schreibeStelle);
      schreibeStelle();
    };
  }, [schluessel]);

  return {
    amEnde,
    zumEnde,
    oberste,
    /** Nach jedem Zeichnen und Rollen zu rufen: Von hier an gilt die neue Stelle. */
    merke,
    isRueckweg: useCallback(() => rueckweg.current !== undefined, []),
  };
}
