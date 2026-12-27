import { useLayoutEffect, useRef, type RefObject } from 'react';
import { setRahmenObenAnteil } from '../../components/rahmenOben';

/**
 * So viel der Zeile steht gerade hinter dem Kopf und kommt beim Rollen nach oben hervor, in px. Mit `--lfh-rahmen-oben` zusammen ist es
 * immer die ganze Höhe: Der Fokusabstand (`index.css`) rechnet mit beidem, denn wer ein Ziel darüber
 * anspringt, rollt nach oben und holt die Zeile hervor.
 */
export const WEG_VAR = '--ll-ort-weg';
/** So viel der Zeile ist zu sehen. Daran hängt, was selbst an der Kopfhöhe klebt (`Rahmen.css`). */
export const SICHT_VAR = '--ll-ort-sicht';

/** Wie weit die Zeile hinter dem Kopf steht, nachdem die Seite von `von` nach `nach` gerollt ist. */
export const nextWeg = ({
  weg,
  von,
  nach,
  hoehe,
}: {
  weg: number;
  von: number;
  nach: number;
  hoehe: number;
}): number => Math.min(hoehe, Math.max(0, weg + nach - von));

/**
 * Am Handy klebt die Ortszeile unter dem Kopf und weicht hinter ihn, so weit die Seite nach unten
 * rollt; nach oben kommt sie um denselben Weg wieder. Sie folgt dem Finger, nichts läuft von selbst,
 * und ihr Platz im Fluss bleibt: Der Inhalt springt nicht. Mit der Tastatur erreicht, steht sie ganz
 * da. Steht eine Akte statt der Liste (`isStatt`), bleibt sie weg, sonst läge sie über deren Kopf.
 */
export function useWeichen(
  zeile: RefObject<HTMLElement | null>,
  aktiv: boolean,
  isStatt: boolean,
): void {
  const weg = useRef(0);
  useLayoutEffect(() => {
    if (!aktiv) return;
    const e = zeile.current!;
    const html = document.documentElement;
    const key = Symbol('ortszeile');
    // Über den Rand hinaus federt die Seite zurück; das hat niemand gerollt.
    const readRolle = () =>
      Math.max(0, Math.min(window.scrollY, html.scrollHeight - html.clientHeight));
    let letzte = readRolle();
    let gezeichnet: string | null = null;

    const draw = () => {
      const hoehe = e.offsetHeight;
      const isMitTastatur = e.querySelector(':focus-visible') !== null;
      if (isMitTastatur && !isStatt) weg.current = 0;
      weg.current = Math.min(weg.current, hoehe);
      const jetzt = isMitTastatur ? 0 : isStatt ? hoehe : weg.current;
      if (gezeichnet === `${jetzt}/${hoehe}`) return;
      gezeichnet = `${jetzt}/${hoehe}`;
      e.style.top = `calc(var(--lfh-kopf-oben, 0px) - ${jetzt}px)`;
      // Unter einer Akte kommt sie auch beim Rollen nach oben nicht hervor.
      html.style.setProperty(WEG_VAR, `${isStatt ? 0 : jetzt}px`);
      html.style.setProperty(SICHT_VAR, `${hoehe - jetzt}px`);
      setRahmenObenAnteil(key, hoehe - jetzt);
    };
    const handleScroll = () => {
      const nach = readRolle();
      if (!isStatt)
        weg.current = nextWeg({ weg: weg.current, von: letzte, nach, hoehe: e.offsetHeight });
      letzte = nach;
      draw();
    };

    draw();
    let bild = 0;
    const beobachter = new ResizeObserver(() => {
      cancelAnimationFrame(bild);
      bild = requestAnimationFrame(draw);
    });
    beobachter.observe(e);
    window.addEventListener('scroll', handleScroll, { passive: true });
    e.addEventListener('focusin', draw);
    e.addEventListener('focusout', draw);
    return () => {
      beobachter.disconnect();
      cancelAnimationFrame(bild);
      window.removeEventListener('scroll', handleScroll);
      e.removeEventListener('focusin', draw);
      e.removeEventListener('focusout', draw);
      e.style.top = '';
      html.style.removeProperty(WEG_VAR);
      html.style.removeProperty(SICHT_VAR);
      setRahmenObenAnteil(key, null);
    };
  }, [zeile, aktiv, isStatt]);
}
