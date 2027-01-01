import { useEffect, useEffectEvent, type RefObject } from 'react';
import { readRahmenOben } from '../../components/rahmenOben';
import { rahmenUntenPx } from '../../components/rahmenUnten';

/**
 * Was über den unteren Rand des Rahmens hinaus aufgeht und nicht in `--lfh-rahmen-unten` zählt. Die
 * Quittung fehlt mit Absicht: Sie geht nach zehn Sekunden, und eine Seite, die für sie hin und her
 * rückt, stört mehr als sie deckt.
 */
const AUFGEHEND = [
  '.ll-blatt-fuss',
  '.ll-schreibzeile .ll-schreibfeld-stapel',
  '.ll-schreibzeile .ll-schreibdazu-felder',
].join(', ');

/** Bleibt darüber weniger frei, ist das Blatt der ganze Schirm, und es gibt nichts freizuhalten. */
const FREI_MINDESTENS_PX = 96;

/** Bis wohin `flaeche` unten frei ist und wie viel davon über die Leiste des Rahmens hinaus fehlt. */
function measure(flaeche: HTMLElement): { oben: number; px: number } {
  const { left, right } = flaeche.getBoundingClientRect();
  const leiste = document.querySelector('.ll-rahmen-unten');
  let oben = window.innerHeight - rahmenUntenPx();
  const vor = oben;
  // Die Bildschirmtastatur; vergrößert jemand die Seite, ist der Ausschnitt aus anderem Grund kleiner.
  const vv = window.visualViewport;
  if (vv && vv.scale <= 1.01) oben = Math.min(oben, vv.offsetTop + vv.height);
  for (const teil of leiste ? [leiste, ...leiste.querySelectorAll(AUFGEHEND)] : []) {
    const r = teil.getBoundingClientRect();
    if (r.height > 0 && r.left < right && r.right > left) oben = Math.min(oben, r.top);
  }
  if (oben - readRahmenOben() < FREI_MINDESTENS_PX) return { oben: vor, px: 0 };
  return { oben, px: Math.max(0, Math.round(vor - oben)) };
}

/**
 * Misst, wie viel der Rahmen unten über seine Leiste hinaus deckt: das Blatt „Eintragen“, der nach
 * oben wachsende Text der Schreibzeile, die Bildschirmtastatur. `onWechsel` läuft vor dem nächsten
 * Bild, sobald sich die untere Grenze verschiebt, auch weil die Leiste selbst oder das Fenster sich
 * ändert, und mit 0 beim Abbau.
 */
export function useUntenVerdeckt(
  flaeche: RefObject<HTMLElement | null>,
  onWechsel: (px: number) => void,
): void {
  const melde = useEffectEvent(onWechsel);
  useEffect(() => {
    let war = { oben: -1, px: 0 };
    let bild = 0;
    const check = () => {
      if (!flaeche.current) return;
      const ist = measure(flaeche.current);
      if (ist.px === war.px && Math.abs(ist.oben - war.oben) < 1) return;
      war = ist;
      melde(ist.px);
    };
    const vormerken = () => {
      cancelAnimationFrame(bild);
      bild = requestAnimationFrame(check);
    };
    const groesse = new ResizeObserver(vormerken);
    const leiste = document.querySelector('.ll-rahmen-unten');
    const beobachte = () => {
      groesse.disconnect();
      if (!leiste) return;
      groesse.observe(leiste);
      for (const teil of leiste.querySelectorAll(AUFGEHEND)) groesse.observe(teil);
    };
    const baum = new MutationObserver(() => {
      beobachte();
      vormerken();
    });
    // `style` trägt dort den Versatz der Tastatur.
    if (leiste)
      baum.observe(leiste, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'data-tastatur', 'data-hand'],
      });
    beobachte();
    check();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', vormerken);
    vv?.addEventListener('scroll', vormerken);
    window.addEventListener('resize', vormerken);
    return () => {
      cancelAnimationFrame(bild);
      groesse.disconnect();
      baum.disconnect();
      vv?.removeEventListener('resize', vormerken);
      vv?.removeEventListener('scroll', vormerken);
      window.removeEventListener('resize', vormerken);
      melde(0);
    };
  }, [flaeche]);
}
