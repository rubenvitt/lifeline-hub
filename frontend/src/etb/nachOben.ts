import { useCallback, useEffect, useState } from 'react';
import { useRahmenOben } from '../components/rahmenOben';
import { useEtbKopfHoehe } from './etbKopfKleben';

/**
 * „Nach oben“ im ETB: in Funkprotokoll-Ordnung öffnet die Seite am Ende (`etb/AGENTS.md`,
 * Funkprotokoll-Ordnung), Filterleiste und „Ältere laden“ stehen oben. Der Knopf erscheint erst,
 * wenn mehr als eine Fensterhöhe darüber liegt — kürzer erreicht man sie mit einem Wisch.
 */
export function isWeitGerollt(scrollY: number, fensterHoehe: number): boolean {
  return scrollY > fensterHoehe;
}

/** Folgt dem Bildlauf am Dokument; gemessen nur im Zuhörer, gedrosselt auf einen Rahmen. */
export function useWeitGerollt(): boolean {
  const [weit, setWeit] = useState(false);
  useEffect(() => {
    let frame = 0;
    const measure = () => setWeit(isWeitGerollt(window.scrollY, window.innerHeight));
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return weit;
}

/**
 * Ab welchem Anteil ein Knopf als ganz unter dem Rahmen gilt. Knapp unter 1: Chromium meldet für ein
 * ganz enthaltenes Ziel auf Bruchteil-Pixeln mitunter 0,999…, und ein Pixel Überlappung verdeckt
 * nichts.
 */
export const GANZ_FREI_AB = 0.98;

/**
 * Passt der Knopf ganz zwischen den klebenden Kopf oben (`--lfh-rahmen-oben` samt klebendem
 * Seitenkopf, dazu Filterleiste und Spaltenkopf des ETB, wenn sie kleben, kwc2yszv D8) und die Erfassungsleiste unten (LLH-1386)?
 * Die Überlagerung der Zeitachse hängt über der Leiste und
 * stapelt nach oben: ist die Leiste hoch (Hinweise, Anhangliste, Berichtigungswarnung) und das
 * Fenster niedrig, rutscht „Nach oben“ ganz hinter den Kopf und bliebe dort ein Tab-Stopp, den
 * niemand sieht. Dann steht er unsichtbar (`visibility: hidden`: kein Tab-Stopp, kein Vorleser,
 * aber weiter vermessen), bis wieder Platz ist.
 *
 * Gemessen über einen `IntersectionObserver`, dessen Wurzel oben um den Rahmen gekürzt ist: er
 * meldet jede Lageänderung — Bildlauf, Fenstergröße, wachsende Leiste, eintreffendes Banner —
 * ohne eigene Zuhörer. Ohne ihn (jsdom) gilt der Knopf als frei.
 */
export function useNachObenPasst(): [boolean, (el: HTMLElement | null) => void] {
  // Kleben Filterleiste und Spaltenkopf des ETB mit (kwc2yszv D8), gehören sie zum Kopf; den
  // Seitenkopf zählt die Rahmenhöhe schon (zjt7c073 D5).
  const rahmenOben = useRahmenOben() + useEtbKopfHoehe();
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [passt, setPasst] = useState(true);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const beobachter = new IntersectionObserver(
      (eintraege) => {
        const letzter = eintraege[eintraege.length - 1];
        setPasst(letzter.isIntersecting && letzter.intersectionRatio >= GANZ_FREI_AB);
      },
      { rootMargin: `-${rahmenOben}px 0px 0px 0px`, threshold: [0, GANZ_FREI_AB, 1] },
    );
    beobachter.observe(el);
    return () => beobachter.disconnect();
  }, [el, rahmenOben]);
  return [passt, setEl];
}

/**
 * Springt an den Seitenanfang, ohne Bewegung wie `rolleAnsEnde` in
 * `components/useFunkprotokollLauf.ts`: ein weicher Lauf über ein langes Tagebuch dauert, und
 * die Medienabfrage für reduzierte Bewegung gehört `useViewport` (`useViewport.guard.test.ts`).
 */
export function scrollNachOben() {
  window.scrollTo?.({ top: 0, behavior: 'instant' });
}

/**
 * Platz der schwebenden Elemente über der Erfassung beim Fokus-Scroll (LLH-2615, WCAG 2.4.11).
 * Vorwärts getabbt rollt der Browser ein Ziel bis `--lfh-etb-fokusabstand` über den unteren Rand,
 * und genau dort steht „Nach oben“, rechts in der Spalte der ⋮-Knöpfe: ein ⋮ lag ganz dahinter.
 * `index.css` rechnet diese Variable deshalb in den Fokusabstand der Zeitachse dazu, und der
 * Platzhalter am Ende der Zeitachse ist so hoch wie sie.
 */
export const SCHWEBEND_ABSTAND = '--lfh-etb-schwebend-abstand';

/**
 * Wie hoch {@link SCHWEBEND_ABSTAND} ist: Platz für „Nach oben“ IMMER, auch bevor der Knopf
 * steht (Ruben 19.12.2026). Er erscheint erst nach dem Rollen, also mitten im Tab, der ihn
 * einblendet; ein dann wachsender Abstand käme einen Schritt zu spät (wie LLH-2614). Dazu das
 * Sammelbanner des Zuflusses (`banner`, gemessen, 0 ohne), solange es steht, mit dem Spalt
 * zwischen beiden. `luft` trennt Ziel und Knopf: mit der Leiste „Alarme und Eingänge“ steht die
 * Überlagerung um genau diese Luft über ihr (`marginSM`), das Ziel dann bündig darunter.
 *
 * Nicht der Hinweis auf Nachträge am selben Platz: er lebt nur am Ende und nicht eingefroren, und
 * jeder Fokus in der Zeitachse friert sie ein, er steht also nie neben einem ihrer Ziele. Zählte
 * er, schöbe der wachsende Platzhalter die Seite vom Ende, der Hinweis verschwände, der Platz
 * schrumpfte, und er käme wieder (gemessen als Schleife in `e2e/etb-ordnung.spec.ts`).
 */
export function schwebendAbstand({
  banner,
  knopfHoehe,
  luft,
  spalt,
}: {
  banner: number;
  knopfHoehe: number;
  luft: number;
  spalt: number;
}): number {
  return knopfHoehe + luft + (banner > 0 ? banner + spalt : 0);
}

/**
 * Callback-Ref für die Überlagerung der Zeitachse: misst sie per ResizeObserver und schreibt
 * {@link SCHWEBEND_ABSTAND} an `<html>`, beim Aushängen weg (das Wurzelelement überlebt die Route,
 * wie in `components/fokusabstandUnten.ts`). Ohne ResizeObserver (jsdom) einmal gemessen.
 */
export function useSchwebendAbstand({
  knopfHoehe,
  luft,
  spalt,
}: {
  knopfHoehe: number;
  luft: number;
  spalt: number;
}): (el: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (spalte: HTMLElement | null) => {
      if (!spalte) return undefined;
      const wurzel = document.documentElement;
      const aktualisiere = () => {
        // Das Banner des Zuflusses steht unmittelbar in der Überlagerung, das der Nachträge in
        // einer eigenen Hülle (`EtbZeitachse`).
        const banner = spalte.querySelector<HTMLElement>(':scope > [data-lfh="sammelbanner"]');
        const wert = `${schwebendAbstand({
          banner: banner?.getBoundingClientRect().height ?? 0,
          knopfHoehe,
          luft,
          spalt,
        })}px`;
        if (wurzel.style.getPropertyValue(SCHWEBEND_ABSTAND) !== wert) {
          wurzel.style.setProperty(SCHWEBEND_ABSTAND, wert);
        }
      };
      aktualisiere();
      // Aus dem Beobachter einen Rahmen später geschrieben: die Variable ändert den Platzhalter
      // und damit die Größe anderer beobachteter Knoten; im Rückruf selbst meldete der Browser
      // „ResizeObserver loop completed with undelivered notifications“.
      let rahmen = 0;
      const beobachter =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              cancelAnimationFrame(rahmen);
              rahmen = requestAnimationFrame(aktualisiere);
            });
      beobachter?.observe(spalte);
      return () => {
        beobachter?.disconnect();
        cancelAnimationFrame(rahmen);
        wurzel.style.removeProperty(SCHWEBEND_ABSTAND);
      };
    },
    [knopfHoehe, luft, spalt],
  );
}
