import { useEffect, type RefObject } from 'react';

const TEXTFELD =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"])';
/** Darunter passen Kopf, Feld mit Grund und Fuß mit Handschuh nicht mehr übereinander. */
const ENG = 380;
/** So viel kürzer wird ein Fenster nur durch die Tastatur; die Adresszeile nimmt höchstens 60 px. */
const TASTATUR = 100;
/** Schmaler steht ein Handy hochkant (`Akte.css`): So niedrig ist es dann nur über der Tastatur. */
const QUER = 600;

/**
 * Am Handy nimmt die Bildschirmtastatur dem Platz Höhe, auf zwei Wegen: iOS schiebt sie über die Seite;
 * der Platz endet dann mit einem Versatz über ihr, samt Fuß mit der Haupttaste. Android kann stattdessen
 * das Fenster verkleinern; dann ist er von selbst kürzer. In beiden Fällen steht das Feld mit seinem Grund
 * im Bild, und `data-tastatur` an `bahn` lässt weichen, was beim Tippen entbehrlich ist (`Akte.css`), mit
 * dem Wert `eng` den ganzen Kopf der Akte: Steht noch ein Alarm da, zählt das Feld.
 *
 * Es beginnt nur, solange ein Textfeld den Fokus hat, und größer wird der Versatz auch nur dann, kleiner
 * immer. Nimmt eine Taste den Fokus, bleibt sie so lange unter dem Finger stehen, bis die Tastatur
 * wirklich fort ist.
 */
export function usePlatzTastatur(bahn: RefObject<HTMLElement | null>, aktiv: boolean): void {
  useEffect(() => {
    const el = bahn.current;
    const vv = window.visualViewport;
    if (!aktiv || !el || !vv) return;
    let versatz = 0;
    let isOffen = false;
    /** So hoch war das Fenster in dieser Breite schon. */
    let voll = { breite: innerWidth, hoehe: innerHeight };
    /** Feld und sichtbare Höhe, für die es zuletzt ins Bild geholt wurde. */
    let gezeigt: { feld: Element | null; hoehe: number } | null = null;
    const measure = () => {
      const feld = document.activeElement;
      const isTippen = feld !== null && el.contains(feld) && feld.matches(TEXTFELD);
      // Mit zwei Fingern vergrößert ist der sichtbare Ausschnitt auch ohne Tastatur kleiner.
      const ueberlagert = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height));
      const verdeckt = ueberlagert && Math.max(0, Math.round(ueberlagert - vv.offsetTop));
      versatz = isTippen ? verdeckt : Math.min(versatz, verdeckt);
      el.style.setProperty('--ll-platz-tastatur', `${versatz}px`);

      const oben = el.firstElementChild!.getBoundingClientRect().top;
      voll = {
        breite: innerWidth,
        hoehe: voll.breite === innerWidth ? Math.max(voll.hoehe, innerHeight) : innerHeight,
      };
      const isVerkleinert =
        voll.hoehe - innerHeight >= TASTATUR || (innerWidth < QUER && innerHeight - oben < ENG);
      isOffen = (isTippen || isOffen) && (ueberlagert > 0 || isVerkleinert);
      const hoehe = innerHeight - ueberlagert;
      if (isOffen) el.setAttribute('data-tastatur', hoehe - oben < ENG ? 'eng' : '');
      else el.removeAttribute('data-tastatur');

      // Nur ein neues Feld oder eine andere Höhe: Wer selbst rollt, auch den Ausschnitt über der
      // Tastatur, wird nicht zurückgeholt.
      if (isOffen && isTippen && (feld !== gezeigt?.feld || hoehe !== gezeigt.hoehe))
        showFeld(feld);
      gezeigt = isOffen ? { feld, hoehe } : null;
    };
    measure();
    el.addEventListener('focusin', measure);
    window.addEventListener('resize', measure);
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      el.removeEventListener('focusin', measure);
      window.removeEventListener('resize', measure);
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
