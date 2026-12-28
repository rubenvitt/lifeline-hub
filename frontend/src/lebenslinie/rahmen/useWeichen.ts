import { useLayoutEffect, useRef, type RefObject } from 'react';
import { setRahmenObenAnteil } from '../../components/rahmenOben';
import type { useViewport } from '../../components/useViewport';

/** Am Handy, auch quer: Hier weicht die Ortszeile, und das Übungsband ist flacher. */
export const isAmHandy = ({
  istSchmal,
  istNiedrigerAls,
}: Pick<ReturnType<typeof useViewport>, 'istSchmal' | 'istNiedrigerAls'>): boolean =>
  istSchmal || istNiedrigerAls(500);

/**
 * Die Höhe der Zeile, solange sie ganz hinter dem Kopf steht, sonst 0. Mit `--lfh-rahmen-oben`
 * zusammen ist es immer die ganze Höhe: Der Fokusabstand (`index.css`) rechnet mit beidem, denn wer
 * ein Ziel darüber anspringt, rollt nach oben und holt die Zeile hervor.
 */
export const WEG_VAR = '--ll-ort-weg';
/**
 * Umgekehrt: ihre Höhe, solange etwas von ihr zu sehen ist. Daran hängt, was selbst an der Kopfhöhe
 * klebt (`Rahmen.css`).
 */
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
 *
 * Je Rollschritt ändert sich nur ihr eigenes `top`. Was unter ihr klebt, erfährt nur, ob etwas von
 * ihr zu sehen ist oder nichts, und steht so lange unter ihrer ganzen Höhe: Eine Variable am `<html>`
 * rechnet den Stil der ganzen Seite neu, auf einer langen Tabelle am Handy mehr als ein Bild lang.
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
    let seite = html.scrollHeight;
    let gemeldet: string | null = null;

    const draw = () => {
      const hoehe = e.offsetHeight;
      const isMitTastatur = e.querySelector(':focus-visible') !== null;
      if (isMitTastatur && !isStatt) weg.current = 0;
      weg.current = Math.min(weg.current, hoehe);
      const jetzt = isMitTastatur ? 0 : isStatt ? hoehe : weg.current;
      e.style.top = `calc(var(--lfh-kopf-oben, 0px) - ${jetzt}px)`;
      const sicht = jetzt < hoehe ? hoehe : 0;
      if (gemeldet === `${sicht}/${hoehe}`) return;
      gemeldet = `${sicht}/${hoehe}`;
      // Unter einer Akte kommt sie auch beim Rollen nach oben nicht hervor.
      html.style.setProperty(WEG_VAR, `${isStatt ? 0 : hoehe - sicht}px`);
      html.style.setProperty(SICHT_VAR, `${sicht}px`);
      setRahmenObenAnteil(key, sicht);
    };
    const handleScroll = () => {
      const nach = readRolle();
      const wuchs = html.scrollHeight - seite;
      seite += wuchs;
      const isVomBrowser = wuchs !== 0 && Math.abs(nach - letzte - wuchs) <= 1;
      if (!isStatt && !isVomBrowser)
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
    // Wächst über dem Bild etwas, verschiebt der Browser den Rollstand, damit es ruhig steht. Das hat
    // niemand gerollt. Meist rechnet er vor den Beobachtern, und das Ereignis dazu kommt im nächsten
    // Bild; fragt vorher jemand nach einer Lage, kommt es zuerst (`isVomBrowser`).
    const inhalt = new ResizeObserver(() => {
      letzte = readRolle();
      seite = html.scrollHeight;
    });
    inhalt.observe(e.parentElement!);
    window.addEventListener('scroll', handleScroll, { passive: true });
    e.addEventListener('focusin', draw);
    e.addEventListener('focusout', draw);
    return () => {
      beobachter.disconnect();
      inhalt.disconnect();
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
