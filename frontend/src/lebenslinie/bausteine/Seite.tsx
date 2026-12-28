import {
  Activity,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { useLocation } from 'react-router';
import { goOhneDruck, type PlatzAdresse } from '../../routing/platzAdresse';
import { getRollZiel } from '../../routing/rollGedaechtnis';
import { useOffeneEingabeMelden } from '../../arbeitsplatz/offeneEingabe';
import { useViewport } from '../../components/useViewport';
import { useSeitenPlatz } from '../rahmen/PlatzContext';
import { useSeite, type SeitenAngaben } from '../rahmen/SeiteContext';
import { usePlatzHoehe } from '../rahmen/usePlatzHoehe';
import { usePlatzTastatur } from '../rahmen/usePlatzTastatur';
import { useUmstaende } from '../rahmen/useUmstaende';
import { isAmHandy } from '../rahmen/useWeichen';
import { AkteEntwurfContext } from './akteEntwurf';
import { letzterAusloeser } from './ausloeser';
import { PlatzLageContext } from './platzLage';
import { useEndQuittung } from './Quittung';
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

/**
 * Eine Akte vom Öffnen, bis sie den Baum verlässt; ein Entwurf behält sie über das Schließen hinaus.
 * Was in ihr gerufen wird, meint sie und keine spätere mit demselben `key`.
 */
interface Teil {
  nr: number;
  key: string;
  teil: ReactElement;
  /** `quelle` jeder Eingabe, die noch etwas enthält. */
  begonnen: readonly string[];
  /**
   * Erledigt, und ein Schritt ist unterwegs: der Eintrag (`location.key`), an dem sie noch steht. Bis
   * dahin bleibt sie im Bild und nimmt nichts mehr an (`refuse`), danach beginnt auch derselbe `key`
   * leer. Eine neue Eingabe hebt es auf: Sie gelingt erst, wenn der Schritt nicht zustande kam
   * (Verlassen-Rückfrage, „Bleiben“).
   */
  erledigtBei?: string;
}

interface Stand {
  offen: Teil | null;
  platz: Platz;
  /** Geschlossen, aber hier wurde etwas eingegeben: Es bleibt für das nächste Öffnen. */
  behalten: readonly Teil[];
  naechsteNr: number;
}

function nextStand(alt: Stand, platz: Platz): Stand {
  const key = platz ? (platz.key ?? 'akte') : null;
  if (platz && alt.offen?.key === key)
    return { ...alt, platz, offen: { ...alt.offen, teil: platz } };
  const behalten = alt.behalten.filter((t) => t.key !== key);
  if (alt.offen && alt.offen.begonnen.length > 0) behalten.push(alt.offen);
  if (!platz || key === null) return { ...alt, platz, offen: null, behalten };
  const entwurf = alt.behalten.find((t) => t.key === key);
  return {
    platz,
    offen: { nr: alt.naechsteNr, begonnen: [], ...entwurf, key, teil: platz },
    behalten,
    naechsteNr: alt.naechsteNr + 1,
  };
}

/** Die offene Akte ist erledigt: Steht dasselbe Ding weiter im Platz, beginnt es leer. */
const renew = (alt: Stand, platz: Platz): Stand => nextStand({ ...alt, offen: null }, platz);

const LEER: Stand = { offen: null, platz: null, behalten: [], naechsteNr: 0 };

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
  const { key: eintrag } = useLocation();
  const [stand, setStand] = useState<Stand>(() => nextStand(LEER, platz));
  // Ein anderes Fenster zieht dieses erst in seinen Einsatz nach, wenn hier nichts mehr verloren ginge.
  useOffeneEingabeMelden(
    [stand.offen, ...stand.behalten].some((t) => t !== null && t.begonnen.length > 0),
  );
  const erledigtBei = stand.offen?.erledigtBei;
  if (erledigtBei !== undefined && erledigtBei !== eintrag) setStand(renew(stand, platz));
  else if (stand.platz !== platz) setStand(nextStand(stand, platz));

  const { offen, behalten } = stand;
  const isRahmenVorn = rahmen.isBelegt;
  const isOffen = offen !== null || isRahmenVorn;

  const wurzel = useRef<HTMLDivElement>(null);
  const inhaltRef = useRef<HTMLDivElement>(null);
  const bahn = useRef<HTMLDivElement>(null);
  const rollstand = useRef<Rollstand | null>(null);
  // Vor dem nächsten Bild: Mit ihm nimmt der Rahmen am Handy seine untere Leiste weg (`data-handy`), die
  // Seite wird kürzer, und ganz unten schiebt sie der Browser.
  const isStatt = useIsStatt(inhaltRef, wurzel, isOffen, () => {
    rollstand.current = { y: window.scrollY, anker: readAnker(zeile) };
  });
  const isHandy = isAmHandy(useViewport()) && isStatt;
  const { setStatt, setOpener, raeume } = rahmen;
  usePlatzHoehe(bahn, isOffen, isHandy);
  usePlatzTastatur(bahn, isOffen && isHandy);
  useLayoutEffect(() => setStatt(isStatt), [setStatt, isStatt]);
  useLayoutEffect(() => {
    setOpener(adresse?.openAkte ?? null);
    return () => setOpener(null);
  });

  // Unter dem ersetzten Inhalt rollt das Fenster weiter, ohne dass es jemand sieht. Nach Zurück oder
  // Neuladen rollt `RollWiederherstellung` erst, wenn die Daten da sind; bis dahin gilt ihr Ziel.
  // Zurück im Inhalt zählt die Zeile vor der Zahl: Kam über ihr etwas dazu, steht sie wieder, wo sie
  // im Bild stand.
  useEffect(() => {
    const ziel = getRollZiel();
    if (isStatt && ziel !== undefined) rollstand.current = { y: ziel, anker: null };
  }, [isStatt]);
  useLayoutEffect(() => {
    if (!isStatt) return;
    return () => {
      if (!rollstand.current) return;
      const { y, anker } = rollstand.current;
      rollstand.current = null;
      const jetzt = anker && getRect(anker.id);
      const ziel = jetzt ? window.scrollY + jetzt.top - anker.oben : y;
      if (window.scrollY !== ziel) window.scrollTo(0, ziel);
    };
  }, [isStatt]);

  // Wird das Fenster schmal, verschwindet der Inhalt unter dem Fokus.
  useEffect(() => {
    if (!isStatt || !isFokusVerloren(inhaltRef.current)) return;
    bahn.current?.querySelector<HTMLElement>('[data-vorn] .ll-akte')?.focus();
  }, [isStatt]);

  // Jemand hat eine Akte geöffnet: Der Rahmen weicht, und sie bekommt den Fokus, auch wenn sie schon
  // hinter ihm stand.
  const endQuittung = useEndQuittung();
  const gezeigt = useRef(geoeffnet);
  const ausloeser = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!geoeffnet || geoeffnet === gezeigt.current) return;
    endQuittung();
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
  }, [geoeffnet, isRahmenVorn, raeume, endQuittung]);
  // Auch die Alarme sind eine Akte in diesem Platz.
  useEffect(() => {
    if (isRahmenVorn) endQuittung();
  }, [isRahmenVorn, endQuittung]);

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

  const melde = useCallback((nr: number, quelle: string, isBegonnen: boolean) => {
    setStand((s) => {
      const alt = [s.offen, ...s.behalten].find((t) => t?.nr === nr);
      if (!alt || alt.begonnen.includes(quelle) === isBegonnen) return s;
      const begonnen = isBegonnen
        ? [...alt.begonnen, quelle]
        : alt.begonnen.filter((q) => q !== quelle);
      const update = (t: Teil) => (t === alt ? { ...t, begonnen, erledigtBei: undefined } : t);
      return { ...s, offen: s.offen && update(s.offen), behalten: s.behalten.map(update) };
    });
  }, []);
  // Gerufen wird es oft erst nach dem Speichern: Es zählt, was dann im Bild steht. Wer die Seite
  // verlassen hat, hat hier nichts mehr im Bild (auch nicht hinter einer verborgenen `Activity`).
  const imBild = useRef<{ nr?: number; eintrag: string; close?: () => void } | null>(null);
  useLayoutEffect(() => {
    imBild.current = { nr: offen?.nr, eintrag, close: adresse?.close };
    return () => {
      imBild.current = null;
    };
  });
  const verwerfen = useCallback((nr: number, weiter?: () => void) => {
    const bild = imBild.current;
    const folge = bild?.nr === nr ? goOhneDruck(weiter ?? bild.close ?? (() => undefined)) : null;
    setStand((s) => {
      const ohne = { ...s, behalten: s.behalten.filter((t) => t.nr !== nr) };
      if (s.offen?.nr !== nr) return ohne;
      if (!bild || folge === 'gleich') return renew(ohne, s.platz);
      const erledigt = folge === 'weiter' ? bild.eintrag : undefined;
      return { ...ohne, offen: { ...s.offen, begonnen: [], erledigtBei: erledigt } };
    });
  }, []);

  /**
   * Die Antwort ist da, das neue Bild noch nicht, und die Sperre des Speicherns ist schon weg: Ein
   * Zeichen brächte das Gespeicherte als Entwurf zurück, ein Druck sendete es noch einmal. Wartet
   * eine Verlassen-Rückfrage, kann sie als Zeile in der Akte stehen: Klick und Taste gehen dann.
   */
  const refuse = (e: SyntheticEvent<HTMLElement>) => {
    if (erledigtBei === undefined || !adresse?.isUnterwegs()) return;
    // React reicht auch Ereignisse aus Fenstern herauf, die in der Akte aufgingen, etwa „Bleiben“.
    if (!e.currentTarget.contains(e.target as Node)) return;
    const isDruck = e.type === 'click' || e.type === 'keydown';
    if (isDruck && adresse.isGefragt()) return;
    e.stopPropagation();
    // Ein Formular schickte sonst der Browser selbst ab und lüde die Seite neu.
    if (e.type === 'click' || e.type === 'submit') e.preventDefault();
  };

  return (
    <div
      ref={wurzel}
      className="ll ll-seite"
      data-licht={licht}
      data-hand={hand}
      data-offen={isOffen ? '' : undefined}
      data-handy={isHandy ? '' : undefined}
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
                isHandy,
                onSchliessen: adresse?.close,
                isHinten: isRahmenVorn,
                isOhneAusloeser: geoeffnet === null && (zeile ?? adresse) !== undefined,
              }}
            >
              {[...behalten, ...(offen ? [offen] : [])].map(({ nr, teil }) => {
                const isDiese = nr === offen?.nr;
                return (
                  <div
                    key={nr}
                    className="ll-platz-teil"
                    hidden={!isDiese}
                    data-vorn={isDiese && !isRahmenVorn ? '' : undefined}
                    inert={isRahmenVorn}
                    onChangeCapture={refuse}
                    onClickCapture={refuse}
                    onKeyDownCapture={refuse}
                    onSubmitCapture={refuse}
                  >
                    <Entwurf nr={nr} melde={melde} verwerfen={verwerfen}>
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

/** Bindet, was in der Akte gerufen wird, an sie. */
function Entwurf({
  nr,
  melde,
  verwerfen,
  children,
}: {
  nr: number;
  melde: (nr: number, quelle: string, isBegonnen: boolean) => void;
  verwerfen: (nr: number, weiter?: () => void) => void;
  children: ReactNode;
}) {
  const entwurf = useMemo(
    () => ({
      melde: (quelle: string, isBegonnen: boolean) => melde(nr, quelle, isBegonnen),
      verwerfen: (weiter?: () => void) => verwerfen(nr, weiter),
    }),
    [nr, melde, verwerfen],
  );
  return <AkteEntwurfContext value={entwurf}>{children}</AkteEntwurfContext>;
}

interface Rollstand {
  y: number;
  /** Die Zeile der Akte, wenn sie beim Öffnen im Bild stand, und wie weit unter dessen Oberkante. */
  anker: { id: string; oben: number } | null;
}

/** Wo ein Element steht; `null`, wenn es weg oder zugeklappt ist. */
function getRect(id: string): DOMRect | null {
  const rect = document.getElementById(id)?.getBoundingClientRect();
  return rect && rect.height > 0 ? rect : null;
}

function readAnker(id: string | undefined): Rollstand['anker'] {
  const rect = id ? getRect(id) : null;
  if (!id || !rect || rect.bottom <= 0 || rect.top >= window.innerHeight) return null;
  return { id, oben: rect.top };
}

/** Der Fokus steht nirgends oder in `flaeche`, die gerade verschwunden ist. */
const isFokusVerloren = (flaeche: HTMLElement | null): boolean =>
  document.activeElement === document.body || (flaeche?.contains(document.activeElement) ?? false);

/**
 * Hat die Container Query den Inhalt verborgen, weil der Platz an seiner Stelle steht? `onVerborgen`
 * läuft, sobald es so ist, noch bevor jemand davon weiß.
 */
function useIsStatt(
  inhalt: RefObject<HTMLElement | null>,
  wurzel: RefObject<HTMLElement | null>,
  isOffen: boolean,
  onVerborgen: () => void,
): boolean {
  const [isVerborgen, setIsVerborgen] = useState(false);
  const meldeVerborgen = useEffectEvent(onVerborgen);
  useLayoutEffect(() => {
    if (!isOffen) return;
    let war = false;
    const measure = () => {
      const ist = getComputedStyle(inhalt.current!).visibility === 'hidden';
      if (ist && !war) meldeVerborgen();
      war = ist;
      setIsVerborgen(ist);
    };
    measure();
    const beobachter = new ResizeObserver(measure);
    beobachter.observe(wurzel.current!);
    return () => {
      beobachter.disconnect();
      // Sonst gälte es beim nächsten Öffnen schon im ersten Bild, vor `onVerborgen`.
      setIsVerborgen(false);
    };
  }, [inhalt, wurzel, isOffen]);
  return isOffen && isVerborgen;
}
