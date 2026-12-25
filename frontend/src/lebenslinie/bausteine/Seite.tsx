import {
  Activity,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { useSeitenPlatz } from '../rahmen/PlatzContext';
import { useSeite, type SeitenAngaben } from '../rahmen/SeiteContext';
import { usePlatzHoehe } from '../rahmen/usePlatzHoehe';
import { useUmstaende } from '../rahmen/useUmstaende';
import { PlatzLageContext } from './platzLage';
import './Seite.css';

type Platz = ReactElement | null | false;

interface SeiteProps extends SeitenAngaben {
  /** Der Hauptteil in seiner Form; beim Laden sein Gerippe. */
  inhalt: ReactNode;
  /** Die offene `Akte` mit dem `key` ihres Dings. */
  platz?: Platz;
  /** Schließt den Platz; die Akte darin braucht dann kein eigenes `onSchliessen`. */
  onPlatzZu?: () => void;
  /**
   * `id` der Zeile oder Taste im Inhalt, zu der `platz` gehört. Dorthin geht der Fokus beim
   * Schließen, wenn niemand sie gedrückt hat: nach dem Neuladen oder über einen Link.
   */
  zeile?: string;
}

interface Teil {
  key: string;
  teil: ReactElement;
}

interface Stand {
  offen: Teil | null;
  platz: Platz;
  /** Geschlossen, aber hier wurde etwas eingegeben: Es bleibt für das nächste Öffnen. */
  behalten: readonly Teil[];
  begonnen: readonly string[];
  /** Jemand hat eine Akte geöffnet, während der Rahmen den Platz hatte: Er weicht. */
  hatRahmenZuWeichen: boolean;
}

function nextStand(alt: Stand, platz: Platz): Stand {
  const offen = platz ? { key: platz.key ?? 'akte', teil: platz } : null;
  const isWechsel = offen?.key !== alt.offen?.key;
  const behalten = alt.behalten.filter((t) => t.key !== offen?.key);
  if (isWechsel && alt.offen && alt.begonnen.includes(alt.offen.key)) behalten.push(alt.offen);
  return {
    ...alt,
    offen,
    platz,
    behalten,
    hatRahmenZuWeichen: alt.hatRahmenZuWeichen || (isWechsel && offen !== null),
  };
}

/**
 * Eine neue Seite: Sie meldet sich am Rahmen an, trägt die Wurzel `ll` und hat neben dem Inhalt
 * genau einen Platz (Regel 19). Er steht daneben, wenn dem Inhalt 580 px bleiben, sonst an seiner
 * Stelle; das entscheidet allein die Container Query in `Seite.css`. Der Inhalt bleibt dabei immer
 * im Baum, mit Rollstand und Eingaben, und ist ersetzt weder bedienbar noch vorlesbar.
 *
 * Alarme des Rahmens gehen vor (`rahmen/RahmenPlatz.tsx`): Die Akte bleibt dahinter und kommt
 * danach zurück. Wer inzwischen eine andere öffnet, will diese sehen, dann weicht der Rahmen.
 *
 * Schließen verwirft nichts: Eine Akte, in der etwas eingegeben wurde, steht beim nächsten Öffnen
 * wieder so da, solange die Seite steht. Offen und zu gehört in die Adresse
 * (`routing/platzAdresse.ts`).
 */
export function Seite({ inhalt, platz = null, onPlatzZu, zeile, ...angaben }: SeiteProps) {
  useSeite(angaben);
  const { licht, hand } = useUmstaende();
  const rahmen = useSeitenPlatz();
  const [stand, setStand] = useState<Stand>(() => ({
    ...nextStand(
      { offen: null, platz: null, behalten: [], begonnen: [], hatRahmenZuWeichen: false },
      platz,
    ),
    hatRahmenZuWeichen: false,
  }));
  if (stand.platz !== platz) setStand(nextStand(stand, platz));
  else if (stand.hatRahmenZuWeichen && !rahmen.isBelegt)
    setStand({ ...stand, hatRahmenZuWeichen: false });

  const { offen, behalten } = stand;
  const isRahmenVorn = rahmen.isBelegt && !stand.hatRahmenZuWeichen;
  const isOffen = offen !== null || isRahmenVorn;

  const wurzel = useRef<HTMLDivElement>(null);
  const inhaltRef = useRef<HTMLDivElement>(null);
  const bahn = useRef<HTMLDivElement>(null);
  const isStatt = useIsStatt(inhaltRef, wurzel, isOffen);
  const { setStatt, raeume } = rahmen;
  usePlatzHoehe(bahn, isOffen);
  useLayoutEffect(() => setStatt(isStatt), [setStatt, isStatt]);

  // Unter dem ersetzten Inhalt rollt das Fenster weiter, ohne dass es jemand sieht. Gemerkt wird erst,
  // wenn `RollWiederherstellung` nach einem Zurück fertig ist.
  const rollstand = useRef<number | null>(null);
  useEffect(() => {
    rollstand.current = isStatt ? window.scrollY : null;
  }, [isStatt]);
  useLayoutEffect(() => {
    if (!isStatt) return;
    return () => {
      const y = rollstand.current;
      if (y !== null && window.scrollY !== y) window.scrollTo(0, y);
    };
  }, [isStatt]);

  // Wird das Fenster schmal, verschwindet der Inhalt unter dem Fokus.
  useEffect(() => {
    if (!isStatt || !isFokusVerloren(inhaltRef.current)) return;
    bahn.current?.querySelector<HTMLElement>('[data-vorn] .ll-akte')?.focus();
  }, [isStatt]);

  useEffect(() => {
    if (stand.hatRahmenZuWeichen) raeume();
  }, [stand.hatRahmenZuWeichen, raeume]);

  const letzteZeile = useRef(zeile);
  const warOffen = useRef(false);
  useEffect(() => {
    if (offen) letzteZeile.current = zeile;
  }, [zeile, offen]);
  useEffect(() => {
    // Nach der `Akte`, die ihren Auslöser zuerst versucht.
    if (warOffen.current && !isOffen && isFokusVerloren(bahn.current)) {
      const ziel = letzteZeile.current && document.getElementById(letzteZeile.current);
      (ziel || inhaltRef.current)?.focus({ preventScroll: true });
    }
    warOffen.current = isOffen;
  }, [isOffen]);

  const begin = (key: string) =>
    setStand((s) => (s.begonnen.includes(key) ? s : { ...s, begonnen: [...s.begonnen, key] }));

  return (
    <div
      ref={wurzel}
      className="ll ll-seite"
      data-licht={licht}
      data-hand={hand}
      data-offen={isOffen ? '' : undefined}
    >
      <div className="ll-seite-raster">
        <div ref={inhaltRef} className="ll-seite-inhalt" tabIndex={-1} inert={isStatt}>
          {inhalt}
        </div>
        <div ref={bahn} className="ll-platz-bahn">
          <div className="ll-platz">
            <PlatzLageContext value={{ isStatt, onSchliessen: onPlatzZu }}>
              {[...behalten, ...(offen ? [offen] : [])].map(({ key, teil }) => {
                const isDiese = key === offen?.key;
                return (
                  <div
                    key={key}
                    className="ll-platz-teil"
                    hidden={!isDiese}
                    data-vorn={isDiese && !isRahmenVorn ? '' : undefined}
                    inert={isRahmenVorn}
                    onInput={() => begin(key)}
                  >
                    <Activity mode={isDiese ? 'visible' : 'hidden'}>{teil}</Activity>
                  </div>
                );
              })}
            </PlatzLageContext>
            <div
              ref={rahmen.ort}
              className="ll-platz-teil ll-platz-rahmen"
              data-vorn={isRahmenVorn ? '' : undefined}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Der Fokus steht nirgends oder in `flaeche`, die gerade verschwunden ist. */
const isFokusVerloren = (flaeche: HTMLElement | null): boolean =>
  document.activeElement === document.body || (flaeche?.contains(document.activeElement) ?? false);

/** Hat die Container Query den Inhalt verborgen, weil der Platz an seiner Stelle steht? */
function useIsStatt(
  inhalt: RefObject<HTMLElement | null>,
  wurzel: RefObject<HTMLElement | null>,
  isOffen: boolean,
): boolean {
  const [isVerborgen, setIsVerborgen] = useState(false);
  useLayoutEffect(() => {
    if (!isOffen) return;
    const measure = () => setIsVerborgen(getComputedStyle(inhalt.current!).visibility === 'hidden');
    measure();
    const beobachter = new ResizeObserver(measure);
    beobachter.observe(wurzel.current!);
    return () => beobachter.disconnect();
  }, [inhalt, wurzel, isOffen]);
  return isOffen && isVerborgen;
}
