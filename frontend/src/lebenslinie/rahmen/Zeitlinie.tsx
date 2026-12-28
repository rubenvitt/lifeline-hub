import dayjs from 'dayjs';
import { useCallback, useState, type ReactNode, type RefObject } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { alsZeitpunkt } from '../../anzeige/zeitEingabe';
import type { EinsatzAnzeige } from '../../api/types';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import { handleLinkKlick } from '../../routing/linkModifier';
import { Blatt } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
import type { OffenesBlatt } from './useBlaetter';
import { useReihe } from './useReihe';
import type { Hand, Licht } from './useUmstaende';
import {
  useEintraege,
  useLinienMarken,
  type Eintraege,
  type LinienFreigaben,
} from './useZeitlinie';
import {
  MASSE,
  UNVOLLSTAENDIG,
  baueZeitlinie,
  computeFenster,
  describeFehlt,
  describeOffen,
  describeOhneEintrag,
  describeZeitlinie,
  findNaechste,
  type FehlendeQuelle,
  type LinienMarke,
  type Strich,
  type ZeitlinieBild,
} from './zeitlinieKern';
import '../bausteine/NurVorlesen.css';
import './Zeitlinie.css';

interface ZeitlinieProps extends LinienFreigaben {
  /** Fehlt, solange er lädt: Dann steht nur der Platz. */
  einsatz: EinsatzAnzeige | undefined;
  isHandy: boolean;
  licht: Licht;
  hand: Hand;
  /** Das offene Blatt des Rahmens. */
  blatt: OffenesBlatt | null;
  onBlatt: (art: 'marken', knopf: HTMLElement, bereich: undefined, gruppe: string) => void;
  /** Führt zur Sache, am offenen Platz der Seite vorbei. */
  onNavigate: (pfad: string) => void;
  onSchliessen: () => void;
}

/**
 * Die flache Zeitlinie über der Leiste der Bereiche: was war, als Balken je fünf Minuten, und was
 * kommt, als Marken. Am Handy eine Zeile mit dem Nächsten. Ob sie dasteht, entscheidet der Rahmen
 * (`hasZeitlinie`, `minHoehe`); ohne sie fragt niemand ihre Quellen ab.
 */
export function Zeitlinie({ einsatz, isHandy, ...props }: ZeitlinieProps) {
  const ende = alsZeitpunkt(einsatz?.abgeschlossen_at)?.valueOf();
  return (
    <section className="ll-zeitlinie" aria-label="Zeitlinie">
      {!einsatz ? null : isHandy ? (
        <Handyzeile einsatz={einsatz} {...props} />
      ) : ende === undefined ? (
        <LaufendeLinie einsatz={einsatz} {...props} />
      ) : (
        <AbgeschlosseneLinie einsatz={einsatz} ende={ende} {...props} />
      )}
    </section>
  );
}

type InnenProps = Omit<ZeitlinieProps, 'einsatz' | 'isHandy'> & { einsatz: EinsatzAnzeige };

function LaufendeLinie({ einsatz, freigaben, isGescheitert, ...props }: InnenProps) {
  const jetzt = useMinutenTakt();
  const { konventionen } = useAnzeigeKonventionen();
  const rechte = { freigaben, isGescheitert };
  const { marken, fehlt, isLaden } = useLinienMarken(einsatz, rechte, jetzt);
  const fenster = computeFenster({ jetzt, naechste: findNaechste(marken)?.zeit, konventionen });
  const eintraege = useEintraege(einsatz.id, rechte, fenster);
  return (
    <Linie
      {...props}
      einsatz={einsatz}
      jetzt={jetzt}
      fenster={fenster}
      eintraege={eintraege}
      marken={marken}
      // „Stand 1432“ sagt es schon für alle.
      fehlt={
        eintraege.stand === undefined ? fehlt : fehlt.filter((q) => q.grund !== 'nichtAktuell')
      }
      isMarkenLaden={isLaden}
    />
  );
}

function AbgeschlosseneLinie({
  einsatz,
  ende,
  freigaben,
  isGescheitert,
  ...props
}: InnenProps & { ende: number }) {
  const jetzt = useMinutenTakt();
  const { konventionen } = useAnzeigeKonventionen();
  const fenster = computeFenster({ jetzt, ende, konventionen });
  const eintraege = useEintraege(einsatz.id, { freigaben, isGescheitert }, fenster);
  return (
    <Linie
      {...props}
      einsatz={einsatz}
      jetzt={jetzt}
      ende={ende}
      fenster={fenster}
      eintraege={eintraege}
      marken={[]}
      fehlt={[]}
    />
  );
}

/** Misst die Breite. Ohne Layout (Test) gilt die des Fensters. */
function useBreite() {
  const [breite, setBreite] = useState(() => window.innerWidth);
  const mess = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const read = () => setBreite((bisher) => el.clientWidth || bisher);
    read();
    const beobachter = new ResizeObserver(read);
    beobachter.observe(el);
    return () => beobachter.disconnect();
  }, []);
  return [breite, mess] as const;
}

interface LinieProps extends Omit<InnenProps, keyof LinienFreigaben> {
  jetzt: number;
  ende?: number;
  fenster: ReturnType<typeof computeFenster>;
  eintraege: Eintraege;
  marken: readonly LinienMarke[];
  fehlt: readonly FehlendeQuelle[];
  isMarkenLaden?: boolean;
}

function Linie({
  einsatz,
  jetzt,
  ende,
  fenster,
  eintraege,
  marken,
  fehlt,
  isMarkenLaden,
  licht,
  hand,
  blatt,
  onBlatt,
  onNavigate,
  onSchliessen,
}: LinieProps) {
  const { konventionen } = useAnzeigeKonventionen();
  const [breite, mess] = useBreite();
  const masse = MASSE[hand];
  const zeit = (t: number) => zeitKurz(dayjs(t), konventionen, jetzt);
  const bis = ende ?? jetzt;
  const zeichne = (hinweise: { links?: string; rechts?: string }) =>
    baueZeitlinie({
      ...masse,
      ...fenster,
      from: eintraege.daten?.from,
      counts: eintraege.daten?.counts,
      stand: eintraege.stand,
      marken,
      jetzt: bis,
      jetztText: ende === undefined ? undefined : `Abgeschlossen ${zeit(ende)}`,
      breite,
      hinweise,
      konventionen,
    });
  const { zuletzt } = zeichne({});
  const stand = {
    eintraege: eintraege.zustand,
    zuletzt,
    von: fenster.gezaehltVon,
    begonnen: alsZeitpunkt(einsatz.begonnen_at)?.valueOf(),
    jetzt,
    konventionen,
  };
  const rechts = describeFehlt(fehlt);
  const bild = zeichne({
    // Beim Laden blitzte es sonst auf jeder Seite auf.
    links: eintraege.zustand === 'laedt' ? undefined : describeOhneEintrag(stand),
    rechts: rechts || undefined,
  });
  const offene = blatt?.art === 'marken' ? blatt : null;

  return (
    <>
      <p className="ll-nur-vorlesen">
        {describeZeitlinie({
          ...stand,
          stand: eintraege.stand,
          ende,
          marken,
          fehlt,
          isMarkenLaden,
        })}
      </p>
      <div ref={mess} className="ll-zeitlinie-flaeche">
        <Zeichnung bild={bild} breite={breite} hand={hand} isOffenesEnde={ende === undefined} />
        <Marken
          striche={bild.striche}
          zeit={zeit}
          grund={grundVon(hand)}
          offen={offene?.gruppe}
          onBlatt={onBlatt}
          onNavigate={onNavigate}
        />
      </div>
      {offene && (
        <Markenblatt
          key={offene.gruppe}
          knopf={offene.knopf}
          licht={licht}
          hand={hand}
          alle={marken}
          start={bild.striche.find((s) => s.key === offene.gruppe)?.marken ?? []}
          zeit={zeit}
          onNavigate={(pfad) => {
            onSchliessen();
            onNavigate(pfad);
          }}
          onSchliessen={onSchliessen}
        />
      )}
    </>
  );
}

/** Höhe einer Zeile Schrift: oben die Wörter, unten die Stunden. */
const zeileVon = (hand: Hand) => Math.ceil(MASSE[hand].schrift) + 2;
/** Auf dieser Höhe liegt die Linie. */
const grundVon = (hand: Hand) => MASSE[hand].hoehe - zeileVon(hand);

/** Alles, was niemand drückt. Der Satz davor sagt dasselbe. */
function Zeichnung({
  bild,
  breite,
  hand,
  isOffenesEnde,
}: {
  bild: ZeitlinieBild;
  breite: number;
  hand: Hand;
  /** Nach „jetzt“ geht es weiter. */
  isOffenesEnde: boolean;
}) {
  const { hoehe, schrift } = MASSE[hand];
  const zeile = zeileVon(hand);
  const grund = grundVon(hand);
  /** Grundlinie der Schrift in der oberen und der unteren Zeile. */
  const oben = schrift;
  const unten = hoehe - 3;
  const { jetzt, jetztX, bekanntX, stand, hinweise } = bild;
  const { links, rechts } = hinweise;
  const isKurz = rechts?.text === UNVOLLSTAENDIG;
  return (
    <svg className="ll-zeitlinie-bild" width={breite} height={hoehe} aria-hidden="true">
      {bild.stunden.map(({ x, text }) => (
        <g key={x} className="ll-zeitlinie-stunde">
          <path d={`M${x} ${grund}v4`} />
          {text && (
            <text x={x} y={unten} textAnchor="middle">
              {text}
            </text>
          )}
        </g>
      ))}
      <path className="ll-zeitlinie-war" d={`M0 ${grund}H${bekanntX}`} />
      {isOffenesEnde && <path className="ll-zeitlinie-kommt" d={`M${jetztX} ${grund}H${breite}`} />}
      {bild.balken.map((b) => (
        <rect
          key={b.x}
          data-balken=""
          className="ll-zeitlinie-balken"
          x={b.x}
          y={grund - b.hoehe}
          width={b.breite}
          height={b.hoehe}
        />
      ))}
      {stand && (
        <text
          className="ll-zeitlinie-stand"
          x={stand.x + stand.breite - 4}
          y={oben}
          textAnchor="end"
        >
          {stand.text}
        </text>
      )}
      {links && (
        <text className="ll-zeitlinie-hinweis" x={links.x} y={oben}>
          {links.text}
        </text>
      )}
      {rechts && (
        <g className="ll-zeitlinie-hinweis">
          {isKurz && (
            <path transform={`translate(${rechts.x + 15} ${zeile / 2 - 3})`} d={ZEICHEN.achtung} />
          )}
          <text
            x={isKurz ? rechts.x + 25 : rechts.x + rechts.breite}
            y={oben}
            textAnchor={isKurz ? 'start' : 'end'}
          >
            {rechts.text}
          </text>
        </g>
      )}
      <path className="ll-zeitlinie-jetzt" d={`M${jetztX} ${zeile}V${grund + 4}`} />
      <rect
        className="ll-zeitlinie-jetzt-grund"
        x={jetzt.x}
        y={0}
        width={jetzt.breite}
        height={zeile}
      />
      <text
        className="ll-zeitlinie-jetzt-text"
        x={jetzt.x + jetzt.breite / 2}
        y={oben}
        textAnchor="middle"
      >
        {jetzt.text}
      </text>
    </svg>
  );
}

/** Zeichen über einer Marke, dieselben wie in `Stand`: Farbe steht nie allein. */
const ZEICHEN = { alarm: 'M0 0l5 9H-5z', achtung: 'M0 0l5 5-5 5-5-5z', neutral: null };

/** Setzt einen Knopf an seinen Ort; `style=` gibt es nur in `bausteine/`. */
const placeKnopf = (s: Strich) => (el: HTMLElement | null) => {
  if (!el) return;
  el.style.setProperty('--ll-x', `${s.ziel.x}px`);
  el.style.setProperty('--ll-breite', `${s.ziel.breite}px`);
  el.style.setProperty('--ll-strich', `${s.x - s.ziel.x}px`);
  if (s.wort) el.style.setProperty('--ll-wort', `${s.wort.x - s.ziel.x}px`);
};

function Marken({
  striche,
  zeit,
  grund,
  offen,
  onBlatt,
  onNavigate,
}: {
  striche: readonly Strich[];
  zeit: (t: number) => string;
  grund: number;
  /** Die Gruppe, deren Blatt offen ist. */
  offen: string | undefined;
  onBlatt: ZeitlinieProps['onBlatt'];
  onNavigate: (pfad: string) => void;
}) {
  // Der Halt beginnt beim Nächsten: Dorthin will, wer mit Tab hineingeht.
  const { reihe, glied } = useReihe(
    striche.findIndex((s) => s.isKuenftig),
    striche.length,
  );
  if (striche.length === 0) return null;
  return (
    <ul className="ll-marken" {...reihe}>
      {striche.map((s, i) => {
        const [erste] = s.marken;
        const inhalt = (
          <>
            <svg className="ll-marke-strich" width="12" height={grund} aria-hidden="true">
              <path
                className="ll-marke-linie"
                data-kuenftig={s.isKuenftig || undefined}
                d={`M6 ${grund - 16}V${grund}`}
              />
              {ZEICHEN[s.ton] && (
                <path
                  className="ll-marke-zeichen"
                  transform={`translate(6 ${grund - 16})`}
                  d={ZEICHEN[s.ton]!}
                />
              )}
            </svg>
            {s.marken.length > 1 && !s.wort && (
              <span className="ll-marke-zahl">{s.marken.length}</span>
            )}
            {s.wort && <span className="ll-marke-wort">{s.wort.text}</span>}
          </>
        );
        if (s.marken.length > 1)
          return (
            <li key={s.key} ref={placeKnopf(s)} data-ton={s.ton}>
              <BlattKnopf
                art="marken"
                klasse="ll-marke"
                isOffen={offen === s.key}
                name={`${s.marken.length} Marken ab ${zeit(erste.zeit)}`}
                zusatz={glied(i)}
                onUmschalten={(knopf) => onBlatt('marken', knopf, undefined, s.key)}
              >
                {inhalt}
              </BlattKnopf>
            </li>
          );
        const name = `${zeit(erste.zeit)} ${erste.wort}, ${erste.lage}`;
        return (
          <li key={s.key} ref={placeKnopf(s)} data-ton={s.ton}>
            <MarkenLink
              pfad={erste.pfad}
              klasse="ll-marke"
              name={name}
              onNavigate={onNavigate}
              {...glied(i)}
            >
              {inhalt}
            </MarkenLink>
          </li>
        );
      })}
    </ul>
  );
}

/** Führt zur Sache. Ohne Freigabe bleibt sie stehen und lesbar, aber ohne Ziel. */
function MarkenLink({
  pfad,
  klasse,
  name,
  onNavigate,
  children,
  ...glied
}: {
  pfad: string | undefined;
  klasse: string;
  name?: string;
  onNavigate: (pfad: string) => void;
  children: ReactNode;
  tabIndex?: number;
  onFocus?: () => void;
}) {
  if (!pfad)
    return (
      <a
        className={klasse}
        role="link"
        aria-disabled="true"
        tabIndex={0}
        aria-label={name}
        title={name}
        {...glied}
      >
        {children}
      </a>
    );
  return (
    <a
      className={klasse}
      href={pfad}
      aria-label={name}
      title={name}
      onClick={(e) => handleLinkKlick(e, () => onNavigate(pfad))}
      {...glied}
    >
      {children}
    </a>
  );
}

/** Was hinter einer Sammelmarke liegt. Solange es offen ist, kommt nichts dazu. */
function Markenblatt({
  knopf,
  licht,
  hand,
  alle,
  start,
  zeit,
  onNavigate,
  onSchliessen,
}: {
  knopf: RefObject<HTMLElement | null>;
  licht: Licht;
  hand: Hand;
  alle: readonly LinienMarke[];
  start: readonly LinienMarke[];
  zeit: (t: number) => string;
  onNavigate: (pfad: string) => void;
  onSchliessen: () => void;
}) {
  const [keys] = useState(() => new Set(start.map((m) => m.key)));
  const marken = alle.filter((m) => keys.has(m.key));
  return (
    <div
      className="ll-marken-blatt"
      ref={(el) => {
        const links = knopf.current?.getBoundingClientRect().left ?? 0;
        el?.style.setProperty('--ll-knopf', `${links}px`);
      }}
    >
      <Blatt
        art="marken"
        knopf={knopf}
        lage="unten"
        titel={marken.length === 1 ? '1 Marke' : `${marken.length} Marken`}
        licht={licht}
        hand={hand}
        onSchliessen={onSchliessen}
      >
        {marken.length === 0 && <p className="ll-marken-leer">Davon ist nichts mehr offen.</p>}
        {marken.map((m) => (
          <MarkenLink key={m.key} pfad={m.pfad} klasse="ll-punkt" onNavigate={onNavigate}>
            <span className="ll-marken-zeit">{zeit(m.zeit)}</span>
            <span className="ll-punkt-text">{m.wort}</span>
            <span className="ll-marken-lage" data-ton={m.ton}>
              {m.lage}
            </span>
          </MarkenLink>
        ))}
      </Blatt>
    </div>
  );
}

/** So lang darf der Satz über das Fehlende am Handy sein: zwei Zeilen neben „Eintragen“ bei 360 px. */
const HANDY_SATZ = 42;

/** Am Handy eine Zeile: das Nächste, darunter, wie viel überfällig ist und ob etwas fehlt. */
function Handyzeile({ einsatz, freigaben, isGescheitert, onNavigate }: InnenProps) {
  const jetzt = useMinutenTakt();
  const { konventionen } = useAnzeigeKonventionen();
  const { marken, fehlt, isLaden } = useLinienMarken(einsatz, { freigaben, isGescheitert }, jetzt);
  const nenne = (m: LinienMarke) => `${zeitKurz(dayjs(m.zeit), konventionen, jetzt)} ${m.wort}`;
  const naechste = findNaechste(marken);
  const offen = marken.filter((m) => m.isOffen);
  const gezeigt = naechste ?? offen[0];

  if (!gezeigt) {
    const satz = describeFehlt(fehlt) || 'Nichts Weiteres vorgemerkt.';
    return (
      <p className="ll-zeitlinie-zeile">
        <span className="ll-zeitlinie-satz">
          {isLaden
            ? 'Termine werden geladen.'
            : satz.length > HANDY_SATZ
              ? `Termine ${UNVOLLSTAENDIG}.`
              : satz}
        </span>
      </p>
    );
  }
  // Kommt etwas dazu, steht es darunter: Daneben wäre am schmalen Schirm kein Platz für beides.
  const hasRest = fehlt.length > 0 || (!!naechste && offen.length > 0);
  if (!hasRest)
    return (
      <MarkenLink pfad={gezeigt.pfad} klasse="ll-zeitlinie-zeile" onNavigate={onNavigate}>
        <span className="ll-zeitlinie-satz ll-zeitlinie-naechste">
          {naechste ? `Als Nächstes ${nenne(naechste)}` : describeOffen(offen, nenne)}
        </span>
      </MarkenLink>
    );
  return (
    <MarkenLink
      pfad={gezeigt.pfad}
      klasse="ll-zeitlinie-zeile ll-zeitlinie-zu-zweit"
      onNavigate={onNavigate}
    >
      <span className="ll-zeitlinie-naechste">
        {naechste && <span className="ll-nur-vorlesen">Als Nächstes </span>}
        {nenne(gezeigt)}
      </span>{' '}
      <span className="ll-zeitlinie-rest">
        {offen.length > 0 && (
          <span
            className="ll-zeitlinie-offen"
            data-ton={offen.some((m) => m.ton === 'alarm') ? 'alarm' : 'achtung'}
          >
            {describeOffen(offen)}
          </span>
        )}{' '}
        {fehlt.length > 0 && <span className="ll-zeitlinie-luecke">{UNVOLLSTAENDIG}</span>}
      </span>
    </MarkenLink>
  );
}
