import { useEffect, type RefObject } from 'react';

const TEXTFELD =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"])';
/** Darunter passen Kopf, Feld mit Grund und Fuß mit Handschuh nicht mehr übereinander. */
const ENG = 380;
/** So viel kürzer wird ein Fenster nur durch die Tastatur; die Adresszeile nimmt höchstens 60 px. */
const TASTATUR = 100;
/** Schmaler steht ein Handy hochkant (`Akte.css`): So niedrig ist es dort meist nur über der Tastatur. */
const QUER = 600;

/**
 * Am Handy nimmt die Bildschirmtastatur dem Platz Höhe, auf zwei Wegen: iOS schiebt sie über die Seite;
 * der Platz endet dann mit einem Versatz über ihr, samt Fuß mit der Haupttaste. Android kann stattdessen
 * das Fenster verkleinern; dann ist er von selbst kürzer. In beiden Fällen steht das Feld mit seinem Grund
 * im Bild, und `data-tastatur` an `bahn` lässt weichen, was beim Tippen entbehrlich ist (`Akte.css`), mit
 * dem Wert `eng` den ganzen Kopf der Akte: Steht noch ein Alarm da, zählt das Feld.
 *
 * Es beginnt nur, solange ein Textfeld den Fokus hat, und größer wird der Versatz auch nur dann, kleiner
 * immer. Nimmt eine Taste den Fokus, bleibt alles unter dem Finger stehen, bis er losgelassen hat; danach
 * gilt nur noch, was wirklich verdeckt. Ein niedriges Fenster allein ist keine Tastatur.
 *
 * Bekannte Grenze: Wechselt Android zu einer deutlich niedrigeren Tastatur (ab `TASTATUR`), gilt sie als
 * geschlossen, bis sie das Fenster wieder verkleinert.
 */
export function usePlatzTastatur(bahn: RefObject<HTMLElement | null>, aktiv: boolean): void {
  useEffect(() => {
    const el = bahn.current;
    const vv = window.visualViewport;
    if (!aktiv || !el || !vv) return;
    let versatz = 0;
    let isOffen = false;
    /** Ein Finger oder die Maus drückt gerade. */
    let isGedrueckt = false;
    /** Steht aus, solange der Browser den Griff noch meldet (Fokus, Klick). */
    let nachGriff: number | undefined;
    const startFenster = (sichtbar: number) => ({
      breite: innerWidth,
      hoehe: innerHeight,
      /** So hoch ist es ohne Tastatur, soweit bekannt. */
      voll: innerHeight,
      /** So wenig war davon zu sehen, seit die Tastatur zuletzt schloss. */
      tief: sichtbar,
      /** Die Tastatur ging in dieser Breite schon auf oder zu: `voll` stimmt. */
      isBekannt: false,
    });
    let fenster = startFenster(innerHeight);
    /** Feld und sichtbare Höhe, für die es zuletzt ins Bild geholt wurde. */
    let gezeigt: { feld: Element | null; hoehe: number } | null = null;

    const updateFenster = (sichtbar: number, hasTextfeld: boolean) => {
      if (fenster.breite !== innerWidth) fenster = startFenster(sichtbar);
      else if (sichtbar - fenster.tief >= TASTATUR)
        fenster = { ...startFenster(sichtbar), isBekannt: true };
      // Ohne Textfeld hat nicht die Tastatur es verkleinert, sondern jemand den Bildschirm geteilt.
      else if (!hasTextfeld && innerHeight < fenster.hoehe) fenster.voll = innerHeight;
      fenster.hoehe = innerHeight;
      fenster.voll = Math.max(fenster.voll, innerHeight);
      fenster.tief = Math.min(fenster.tief, sichtbar);
      fenster.isBekannt ||= fenster.voll - sichtbar >= TASTATUR;
    };

    const measure = () => {
      const feld = document.activeElement;
      const hasTextfeld = feld !== null && feld.matches(TEXTFELD);
      const isTippen = hasTextfeld && el.contains(feld);
      // Mit zwei Fingern vergrößert ist der sichtbare Ausschnitt auch ohne Tastatur kleiner.
      const ueberlagert = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height));
      const verdeckt = ueberlagert && Math.max(0, Math.round(ueberlagert - vv.offsetTop));
      versatz = isTippen ? verdeckt : Math.min(versatz, verdeckt);
      el.style.setProperty('--ll-platz-tastatur', `${versatz}px`);

      const oben = el.firstElementChild!.getBoundingClientRect().top;
      const hoehe = innerHeight - ueberlagert;
      updateFenster(hoehe, hasTextfeld);
      // Ging die Akte erst über der Tastatur auf, war das Fenster nie höher zu sehen.
      const isVermutet = !fenster.isBekannt && innerWidth < QUER && innerHeight - oben < ENG;
      const isVerkleinert = fenster.voll - innerHeight >= TASTATUR || isVermutet;
      const isImGriff = isGedrueckt || nachGriff !== undefined;
      isOffen =
        (isTippen || isOffen) && (ueberlagert > 0 || (isVerkleinert && (isTippen || isImGriff)));
      if (isOffen) el.setAttribute('data-tastatur', hoehe - oben < ENG ? 'eng' : '');
      else el.removeAttribute('data-tastatur');

      // Nur ein neues Feld oder eine andere Höhe: Wer selbst rollt, auch den Ausschnitt über der
      // Tastatur, wird nicht zurückgeholt.
      if (isOffen && isTippen && (feld !== gezeigt?.feld || hoehe !== gezeigt.hoehe))
        showFeld(feld);
      gezeigt = isOffen ? { feld, hoehe } : null;
    };

    // Beim Antippen wandert der Fokus vor dem Klick, und von Feld zu Feld ist er dazwischen nirgends:
    // Gemessen wird, wenn der Browser alles davon gemeldet hat.
    const measureNachGriff = () => {
      window.clearTimeout(nachGriff);
      nachGriff = window.setTimeout(() => {
        nachGriff = undefined;
        measure();
      });
    };
    const press = () => {
      isGedrueckt = true;
    };
    const release = () => {
      isGedrueckt = false;
      measureNachGriff();
    };
    measure();
    el.addEventListener('focusin', measure);
    el.addEventListener('focusout', measureNachGriff);
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('resize', measure);
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      window.clearTimeout(nachGriff);
      el.removeEventListener('focusin', measure);
      el.removeEventListener('focusout', measureNachGriff);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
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
