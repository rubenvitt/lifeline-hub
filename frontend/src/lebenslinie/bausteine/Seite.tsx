import {
  Activity,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { goOhneDruck, type PlatzAdresse } from '../../routing/platzAdresse';
import { getRollZiel } from '../../routing/rollGedaechtnis';
import { useSeitenPlatz } from '../rahmen/PlatzContext';
import { useSeite, type SeitenAngaben } from '../rahmen/SeiteContext';
import { usePlatzHoehe } from '../rahmen/usePlatzHoehe';
import { useUmstaende } from '../rahmen/useUmstaende';
import { AkteEntwurfContext } from './akteEntwurf';
import { letzterAusloeser } from './ausloeser';
import { PlatzLageContext } from './platzLage';
import './Seite.css';

type Platz = ReactElement | null | false;

interface SeiteProps extends SeitenAngaben {
  /** Der Hauptteil in seiner Form; beim Laden sein Gerippe. */
  inhalt: ReactNode;
  /** Die offene `Akte` mit dem `key` ihres Dings, oder das Bauteil, das sie zeichnet. */
  platz?: Platz;
  /** Aus `usePlatzAdresse`. Schließt den Platz; die Akte braucht kein eigenes `onSchliessen`. */
  adresse?: PlatzAdresse;
  /**
   * `id` der Zeile oder Taste im Inhalt, zu der `platz` gehört. Dorthin geht der Fokus beim
   * Schließen, wenn niemand die Akte aufgedrückt hat: nach Zurück, Neuladen oder über einen Link.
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
  /** Welche Eingabe (`quelle`) welcher Akte noch etwas enthält. */
  begonnen: readonly { akte: string; quelle: string }[];
  /** Wie oft eine Akte an ihrer Adresse leer neu begann („Speichern und noch eine“), je `key`. */
  runden: Readonly<Record<string, number>>;
}

function nextStand(alt: Stand, platz: Platz): Stand {
  const offen = platz ? { key: platz.key ?? 'akte', teil: platz } : null;
  const isWechsel = offen?.key !== alt.offen?.key;
  const behalten = alt.behalten.filter((t) => t.key !== offen?.key);
  if (isWechsel && alt.offen && alt.begonnen.some((b) => b.akte === alt.offen!.key))
    behalten.push(alt.offen);
  return { ...alt, offen, platz, behalten };
}

const LEER: Stand = { offen: null, platz: null, behalten: [], begonnen: [], runden: {} };

/**
 * Eine neue Seite: Sie meldet sich am Rahmen an, trägt die Wurzel `ll` und hat neben dem Inhalt
 * genau einen Platz (Regel 19). Er steht daneben, wenn dem Inhalt 580 px bleiben, sonst an seiner
 * Stelle; das entscheidet allein die Container Query in `Seite.css`. Der Inhalt bleibt dabei immer
 * im Baum, mit Rollstand und Eingaben, und ist ersetzt weder bedienbar noch vorlesbar.
 *
 * Alarme des Rahmens gehen vor (`rahmen/RahmenPlatz.tsx`): Die Akte bleibt dahinter und kommt
 * danach zurück. Nur wer inzwischen eine Akte öffnet, will diese sehen, dann weicht der Rahmen;
 * eine, die mit den Daten von selbst kommt, bleibt dahinter.
 *
 * Schließen verwirft nichts: Eine Akte, in der etwas eingegeben wurde, steht beim nächsten Öffnen
 * wieder so da, solange die Seite steht. Weg ist sie erst mit `verwerfen` (`akteEntwurf.ts`); das
 * kommt oft mit einer Antwort, und die schließt keine Alarme.
 * Offen und zu gehört in die Adresse (`routing/platzAdresse.ts`).
 */
export function Seite({ inhalt, platz = null, adresse, zeile, ...angaben }: SeiteProps) {
  // Zwei Dinge ohne `key` teilten sich eine Akte, samt Eingaben.
  if (import.meta.env.DEV && platz && platz.key === null)
    throw new Error('Der `platz` einer Seite braucht den `key` seines Dings');
  useSeite(angaben);
  const { licht, hand } = useUmstaende();
  const rahmen = useSeitenPlatz();
  const geoeffnet = adresse?.geoeffnet ?? null;
  const [stand, setStand] = useState<Stand>(() => nextStand(LEER, platz));
  if (stand.platz !== platz) setStand(nextStand(stand, platz));

  const { offen, behalten, runden } = stand;
  const isRahmenVorn = rahmen.isBelegt;
  const isOffen = offen !== null || isRahmenVorn;

  const wurzel = useRef<HTMLDivElement>(null);
  const inhaltRef = useRef<HTMLDivElement>(null);
  const bahn = useRef<HTMLDivElement>(null);
  const isStatt = useIsStatt(inhaltRef, wurzel, isOffen);
  const { setStatt, setOpener, raeume } = rahmen;
  usePlatzHoehe(bahn, isOffen);
  useLayoutEffect(() => setStatt(isStatt), [setStatt, isStatt]);
  useLayoutEffect(() => {
    setOpener(adresse?.openAkte ?? null);
    return () => setOpener(null);
  });

  // Unter dem ersetzten Inhalt rollt das Fenster weiter, ohne dass es jemand sieht. Nach Zurück oder
  // Neuladen rollt `RollWiederherstellung` erst, wenn die Daten da sind; bis dahin gilt ihr Ziel.
  const rollstand = useRef<number | null>(null);
  useEffect(() => {
    rollstand.current = isStatt ? (getRollZiel() ?? window.scrollY) : null;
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

  // Jemand hat eine Akte geöffnet: Der Rahmen weicht, und sie bekommt den Fokus, auch wenn sie schon
  // hinter ihm stand.
  const gezeigt = useRef(geoeffnet);
  const ausloeser = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!geoeffnet || geoeffnet === gezeigt.current) return;
    if (isRahmenVorn) {
      raeume();
      return;
    }
    gezeigt.current = geoeffnet;
    const gedrueckt = letzterAusloeser();
    ausloeser.current =
      gedrueckt instanceof HTMLElement && gedrueckt !== document.body ? gedrueckt : null;
    const akte = bahn.current?.querySelector<HTMLElement>('[data-vorn] .ll-akte');
    if (!akte?.contains(document.activeElement)) akte?.focus({ preventScroll: true });
  }, [geoeffnet, isRahmenVorn, raeume]);

  const letzteZeile = useRef(zeile);
  const warOffen = useRef(false);
  useEffect(() => {
    if (offen) letzteZeile.current = zeile;
  }, [zeile, offen]);
  useEffect(() => {
    // Nach der `Akte`, die ihren Auslöser zuerst versucht.
    if (warOffen.current && !isOffen && isFokusVerloren(bahn.current)) {
      const ziel = letzteZeile.current ? document.getElementById(letzteZeile.current) : null;
      const gedrueckt = ausloeser.current?.isConnected ? ausloeser.current : null;
      (ziel ?? gedrueckt ?? inhaltRef.current)?.focus({ preventScroll: true });
      // Über einen Link geöffnet, stand die Liste noch nie bei ihr.
      ziel?.scrollIntoView?.({ block: 'nearest' });
    }
    warOffen.current = isOffen;
  }, [isOffen]);

  const melde = useCallback((akte: string, quelle: string, isBegonnen: boolean) => {
    setStand((s) => {
      const isDiese = (b: Stand['begonnen'][number]) => b.akte === akte && b.quelle === quelle;
      if (s.begonnen.some(isDiese) === isBegonnen) return s;
      const begonnen = isBegonnen
        ? [...s.begonnen, { akte, quelle }]
        : s.begonnen.filter((b) => !isDiese(b));
      return { ...s, begonnen };
    });
  }, []);
  // Gerufen wird es oft erst nach dem Speichern: Es zählt, was dann offen ist.
  const aktuell = useRef({ offen, close: adresse?.close });
  useLayoutEffect(() => {
    aktuell.current = { offen, close: adresse?.close };
  });
  const verwerfen = useCallback((akte: string, weiter?: () => void) => {
    const { offen: vorn, close } = aktuell.current;
    const isNochEine = vorn?.key === akte && goOhneDruck(weiter ?? close ?? (() => undefined));
    setStand((s) => ({
      ...s,
      begonnen: s.begonnen.filter((b) => b.akte !== akte),
      behalten: s.behalten.filter((t) => t.key !== akte),
      runden: isNochEine ? { ...s.runden, [akte]: (s.runden[akte] ?? 0) + 1 } : s.runden,
    }));
  }, []);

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
            <PlatzLageContext
              value={{
                isStatt,
                onSchliessen: adresse?.close,
                isHinten: isRahmenVorn,
                // „Speichern und noch eine“ lag in der alten Akte und ist kein Auslöser.
                isOhneAusloeser:
                  geoeffnet === null
                    ? (zeile ?? adresse) !== undefined
                    : offen !== null && (runden[offen.key] ?? 0) > 0,
              }}
            >
              {[...behalten, ...(offen ? [offen] : [])].map(({ key, teil }) => {
                const isDiese = key === offen?.key;
                return (
                  <div
                    key={`${key}:${runden[key] ?? 0}`}
                    className="ll-platz-teil"
                    hidden={!isDiese}
                    data-vorn={isDiese && !isRahmenVorn ? '' : undefined}
                    inert={isRahmenVorn}
                  >
                    <Entwurf akte={key} melde={melde} verwerfen={verwerfen}>
                      <Activity mode={isDiese ? 'visible' : 'hidden'}>{teil}</Activity>
                    </Entwurf>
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

/** Bindet, was in der Akte gemeldet wird, an ihren `key`. */
function Entwurf({
  akte,
  melde,
  verwerfen,
  children,
}: {
  akte: string;
  melde: (akte: string, quelle: string, isBegonnen: boolean) => void;
  verwerfen: (akte: string, weiter?: () => void) => void;
  children: ReactNode;
}) {
  const entwurf = useMemo(
    () => ({
      melde: (quelle: string, isBegonnen: boolean) => melde(akte, quelle, isBegonnen),
      verwerfen: (weiter?: () => void) => verwerfen(akte, weiter),
    }),
    [akte, melde, verwerfen],
  );
  return <AkteEntwurfContext value={entwurf}>{children}</AkteEntwurfContext>;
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
