import { useLayoutEffect, useRef, useState } from 'react';
import { planTafel } from './tafelPlan';

/** Die Tasten am Rand, gemessen am Mindestmaß einer Spalte: „Personensuche“ passt ungebrochen. */
const RAND_ANTEIL = 0.55;

type Plan = NonNullable<ReturnType<typeof planTafel>> & { rand: number };

const spaltenIn = (flaeche: Element) => [...flaeche.children] as HTMLElement[];
const flaecheIn = (tafel: HTMLElement) => tafel.firstElementChild as HTMLElement;

/** Rollt die Fläche an den Halt, an dem `spalte` ganz dasteht. */
function rollTo(spalte: HTMLElement) {
  const flaeche = spalte.parentElement!;
  let halt: Element | null = spalte;
  while (halt && !halt.hasAttribute('data-halt')) halt = halt.previousElementSibling;
  if (!halt) return;
  const erste = flaeche.firstElementChild as HTMLElement;
  flaeche.scrollLeft = (halt as HTMLElement).offsetLeft - erste.offsetLeft;
}

/**
 * Holt die Spalte um `element` ganz ins Bild, falls sie es nicht ist, und hält sie dort, auch wenn die
 * Tafel gleich danach schmaler wird (eine Akte geht auf). `scrollIntoView` allein kann zwischen zwei
 * Halten enden und zum falschen springen.
 */
export function showSpalte(element: Element): void {
  const spalte = element.closest<HTMLElement>('.ll-tafel-spalte');
  const flaeche = spalte?.parentElement;
  if (!spalte || !flaeche) return;
  for (const s of spaltenIn(flaeche)) s.toggleAttribute('data-anker', s === spalte);
  const { left, right } = spalte.getBoundingClientRect();
  const platz = flaeche.getBoundingClientRect();
  if (left < platz.left - 1 || right > platz.right + 1) rollTo(spalte);
}

/**
 * Setzt den Fokus auf eine Stelle, die ihn sonst nicht annimmt; Tab führt von dort weiter. Er zeigt nur,
 * wo man ist: Auf der Kräftetafel trägt sie `data-fokus-frei`, sonst hielte er sie an. Bliebe der
 * `tabindex`, setzte ihn auch jeder Tipp auf Text in ihr.
 */
export function focusStelle(stelle: HTMLElement): void {
  stelle.tabIndex = -1;
  const listener = () => {
    // Geht der Fokus nur in ein anderes Fenster, kommt er von dort hierher zurück.
    if (document.activeElement === stelle) return;
    stelle.removeAttribute('tabindex');
    stelle.removeEventListener('blur', listener);
  };
  stelle.addEventListener('blur', listener);
  stelle.focus({ preventScroll: true });
}

function measurePlan(tafel: HTMLElement): Plan | null {
  const flaeche = flaecheIn(tafel);
  const stil = getComputedStyle(flaeche);
  // Verborgen oder ohne Layout: nichts zu messen. Untereinander passt alles.
  const spalten = spaltenIn(flaeche);
  if (tafel.clientWidth === 0 || stil.flexDirection === 'column' || spalten.length === 0)
    return null;
  // Dasselbe Maß steht im CSS an einer gefüllten als kleinste, an einer leeren als größte Breite.
  const { minWidth, maxWidth } = getComputedStyle(spalten[0]);
  const mindest = parseFloat(spalten[0].hasAttribute('data-leer') ? maxWidth : minWidth);
  const rand = Math.round(mindest * RAND_ANTEIL);
  const plan = planTafel({
    breite: tafel.clientWidth - 2 * parseFloat(stil.paddingLeft),
    luecke: parseFloat(stil.columnGap),
    rand,
    spalten: spalten.map((s) => {
      const isLeer = s.hasAttribute('data-leer');
      return { isLeer, breite: isLeer ? s.getBoundingClientRect().width : mindest };
    }),
  });
  return plan && { ...plan, rand };
}

/** Welche Spalten zugleich dastehen, wo die Tafel hält und an welchem Halt sie gerade steht. */
export function useTafelSeiten() {
  const tafel = useRef<HTMLDivElement>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [seite, setSeite] = useState(0);
  /** In einer schmalen Fläche (`Tafel.css`). */
  const [isUntereinander, setIsUntereinander] = useState(false);

  // Nach jedem Zeichnen: Eine Spalte kann leer geworden sein, eine Überschrift länger.
  useLayoutEffect(() => {
    const measure = () => {
      const neu = measurePlan(tafel.current!);
      setPlan((alt) => (JSON.stringify(alt) === JSON.stringify(neu) ? alt : neu));
      const { flexDirection } = getComputedStyle(flaecheIn(tafel.current!));
      setIsUntereinander(flexDirection === 'column');
    };
    measure();
    const beobachter = new ResizeObserver(measure);
    beobachter.observe(tafel.current!);
    // Auch die Hand ändert das Maß, ohne dass die Tafel breiter wird.
    const kopf = tafel.current!.querySelector('.ll-tafel-kopf');
    if (kopf) beobachter.observe(kopf);
    return () => beobachter.disconnect();
  });

  useLayoutEffect(() => {
    const flaeche = flaecheIn(tafel.current!);
    if (!plan) return setSeite(0);
    const spalten = spaltenIn(flaeche);
    const read = () => {
      const [links, ...halte] = [0, ...plan.seiten.map((s) => s.von)].map(
        (i) => spalten[i].offsetLeft,
      );
      const abstaende = halte.map((h) => Math.abs(h - links - flaeche.scrollLeft));
      const jetzt = abstaende.indexOf(Math.min(...abstaende));
      setSeite(jetzt);
      const { von, bis } = plan.seiten[jetzt];
      const anker = spalten.findIndex((s) => s.hasAttribute('data-anker'));
      if (anker < von || anker > bis)
        spalten.forEach((s, i) => s.toggleAttribute('data-anker', i === von));
    };
    rollTo(spalten.find((s) => s.hasAttribute('data-anker')) ?? spalten[0]);
    read();
    flaeche.addEventListener('scroll', read, { passive: true });
    return () => flaeche.removeEventListener('scroll', read);
  }, [plan]);

  /** Der Fokus geht mit: Tab führt danach in die erste neue Spalte. */
  const open = (index: number) => {
    const spalte = spaltenIn(flaecheIn(tafel.current!))[index];
    showSpalte(spalte);
    focusStelle(spalte);
  };

  return { tafel, plan, seite, open, isUntereinander };
}
