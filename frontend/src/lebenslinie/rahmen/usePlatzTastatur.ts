import { useEffect, type RefObject } from 'react';

const TEXTFELD =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"])';
/** Darunter passen Kopf, Feld mit Grund und Fuß mit Handschuh nicht mehr übereinander. */
const ENG = 380;

/**
 * Am Handy schiebt sich die Bildschirmtastatur über den Platz statt der Seite: Er endet dann über ihr,
 * samt Fuß mit der Haupttaste, und das Feld mit seinem Grund steht im Bild. `data-tastatur` an `bahn`
 * lässt weichen, was beim Tippen entbehrlich ist (`Akte.css`), mit dem Wert `eng` den ganzen Kopf der
 * Akte: Steht noch ein Alarm da, zählt das Feld.
 *
 * Größer wird der Versatz nur, solange ein Textfeld den Fokus hat, kleiner immer. Nimmt eine Taste den
 * Fokus, bleibt sie so lange unter dem Finger stehen, bis die Tastatur wirklich fort ist.
 */
export function usePlatzTastatur(bahn: RefObject<HTMLElement | null>, aktiv: boolean): void {
  useEffect(() => {
    const el = bahn.current;
    const vv = window.visualViewport;
    if (!aktiv || !el || !vv) return;
    let versatz = 0;
    let gezeigt: Element | null = null;
    const measure = () => {
      const vorher = versatz;
      const feld = document.activeElement;
      const isTippen = feld !== null && el.contains(feld) && feld.matches(TEXTFELD);
      // Mit zwei Fingern vergrößert ist der sichtbare Ausschnitt auch ohne Tastatur kleiner.
      const verdeckt =
        vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
      versatz = isTippen ? verdeckt : Math.min(versatz, verdeckt);
      el.style.setProperty('--ll-platz-tastatur', `${versatz}px`);
      if (versatz > 0) {
        const oben = el.firstElementChild!.getBoundingClientRect().top;
        el.setAttribute('data-tastatur', innerHeight - versatz - oben < ENG ? 'eng' : '');
      } else el.removeAttribute('data-tastatur');
      // Nur ein neues Feld oder eine andere Höhe: Wer selbst rollt, wird nicht zurückgeholt.
      if (isTippen && versatz > 0 && (feld !== gezeigt || versatz !== vorher)) showFeld(feld);
      gezeigt = versatz > 0 ? feld : null;
    };
    measure();
    el.addEventListener('focusin', measure);
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      el.removeEventListener('focusin', measure);
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
      el.style.removeProperty('--ll-platz-tastatur');
      el.removeAttribute('data-tastatur');
    };
  }, [bahn, aktiv]);
}

/** Mit Name und Grund. Passt das nicht ganz ins Bild, zählt sein Ende: das Feld und der Grund. */
function showFeld(feld: Element) {
  const huelle = feld.closest('.ll-feld') ?? feld;
  const platz = feld.closest('.ll-akte-inhalt');
  const isZuHoch = platz !== null && huelle.clientHeight > platz.clientHeight;
  huelle.scrollIntoView?.({ block: isZuHoch ? 'end' : 'nearest' });
}
