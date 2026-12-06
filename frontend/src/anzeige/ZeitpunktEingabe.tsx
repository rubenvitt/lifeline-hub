/**
 * Zeiteingabe in der Anzeigezone (LFH-692, Fähigkeit `zeiteingabe`; Regel: `frontend/AGENTS.md`,
 * „Zeiteingabe in der Anzeigezone“). Jede Zeiteingabe der Oberfläche läuft über diese Bausteine
 * (Guard `zeitEingabe.guard.test.ts`).
 *
 * Textfeld zuerst (`openspec/changes/archive/2026-10-17-ri685cfi-zeiteingabe-tippen-schnellwahl/design.md`, D1–D8):
 * - Getippt wird taktisch („1430“, „101430“, „101430okt26“), deutsch, ISO oder relativ („-5“,
 *   „+2h“, „j“); die eine Deutung ist `zeitParser.ts`. Das Feld zeigt seinen Wert in der
 *   wirksamen Zeitdarstellung (`161430okt26` bzw. `16.10.26 14:30`, LLH-2278), beim Tippen
 *   daneben die Deutung oder den Grund.
 * - Enter übernimmt (und das Formular sendet wie gewohnt), Verlassen übernimmt eine lesbare
 *   Eingabe, Escape verwirft. Unlesbares wird nie übernommen und nie still korrigiert: Enter sendet
 *   dann nicht, und beim Verlassen bleibt der Text samt Grund stehen (LLH-1768, löst D3 ab). Der
 *   Grund geht an die Eingabesperre darüber (`components/instrument/eingabeSperre.tsx`): ein
 *   Formular mit `Feld` sendet dann nicht, statt still den alten Wert zu senden.
 * - Liegt der geltende Wert gestern oder morgen, steht das am Feld, auch nach der Übernahme
 *   (LLH-1768): „1700“ um 17:59 in einem Fristfeld ist morgen.
 * - Ein Ereignisfeld nennt eine Zeit in der Zukunft in Achtung („in 10 min“), beim Tippen an der
 *   Deutung und danach am geltenden Wert (LLH-2426, `frontend/AGENTS.md`, „Knapp voraus bleibt
 *   heute“): ungewöhnlich, nicht verboten. Ein Feld mit harter Grenze (`keineZukunftstage`)
 *   übernimmt sie nicht und nennt den Grund.
 * - Ein Fristfeld, das eine knapp vergangene Zeit nach vorn legt („1750“ um 17:59 ist morgen),
 *   nennt das in Achtung mit Abstand („morgen · in 23 h 51 min“), beim Tippen und am übernommenen
 *   Wert, bis er sich ändert (LLH-2469).
 * - `value`/`onChange` tauschen ABSOLUTE Zeitpunkte; `onChange` feuert nur bei einem anderen
 *   Zeitpunkt, ein unberührtes Feld behält den gelesenen (Spec: „Unverändertes Speichern
 *   verschiebt nichts“).
 * - „Jetzt“, relative Eingaben und die Schnellwahl messen an der Serveruhr (LFH-895).
 * - Weicht die Anzeigezone von der Browserzone ab, steht die Zone am Feld und im Kalender.
 * - Der Kalender ist ein Nebenweg ({@link ZeitKalender}); passt er nicht sicher neben das Feld,
 *   steht er als Blatt am unteren Rand (LFH-953, LFH-1076, {@link zeitPanelAmFeldAb}).
 */
import { Button, Input, Popover, Space, theme, type InputRef } from 'antd';
import type { Dayjs } from 'dayjs';
import type { Zeitdarstellung } from '../api/types';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  type Ref,
} from 'react';
import {
  monoStil,
  schriftStil,
  Stapel,
  useEingabeSperre,
  useRollen,
  useSperrStelleZeigtGrund,
} from '../components/instrument';
import { useViewport, type AbBreitePunkt } from '../components/useViewport';
import { IconKalender } from '../icons';
import { serverJetzt } from '../offline/serveruhr';
import { useAnzeigeKonventionen } from './AnzeigeKonventionenContext';
import { datum, uhrzeit, zeitpunkt, ZEITDARSTELLUNG_VORGABE } from './zeitDarstellung';
import { ZeitKalender } from './ZeitKalender';
import { ZeitSchnellwahlKnoepfe } from './ZeitSchnellwahlKnoepfe';
import { deuteZeit, type Deutung, type ZeitArt } from './zeitParser';
import { browserZone, effektiveZone, istZukunftstag, zuWanduhr } from './zeitEingabe';
import { zukunftKurz } from './zukunftGrund';
import './ZeitpunktEingabe.css';

export type { ZeitArt } from './zeitParser';

/**
 * Was das Feld neben der Eingabe sagt: der Grund einer unlesbaren Eingabe, die Deutung beim Tippen
 * („= 171430okt26 · gestern“) oder „gestern“/„morgen“ am geltenden Wert. In einem Ereignisfeld
 * steht statt des Tags der Abstand einer Zeit in der Zukunft („in 10 min“), dann mit
 * `ungewoehnlich` (LLH-2426): der Aufrufer zeigt ihn in Achtung. Ebenso nennt ein Fristfeld eine
 * knapp vergangene Zeit, die es nach vorn gelegt hat, mit Abstand („morgen · in 23 h 51 min“,
 * LLH-2469).
 */
export interface ZeitHinweis {
  art: 'grund' | 'deutung' | 'tag';
  text: string;
  /**
   * Die Zeit liegt in einem Ereignisfeld in der Zukunft, oder ein Fristfeld hat eine knapp
   * vergangene Zeit nach vorn gelegt (LLH-2469); fehlt sonst.
   */
  ungewoehnlich?: true;
}

/** Kanonischer Name einer Zone (Aliasse wie `Etc/UTC` → `UTC`), damit der Hinweis nicht flackert. */
function kanonisch(zone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
}

export interface ZeitEingabeKontext {
  /** Effektive Anzeigezone; `null` = Browserzone. */
  zone: string | null;
  /** Zu nennende Zone, wenn sie von der Browserzone abweicht, sonst `null`. */
  zonenHinweis: string | null;
  /**
   * Wirksame Zeitdarstellung (Gerät vor Einsatz vor Organisation, im Druck ohne Gerät): das Feld
   * zeigt seinen Wert so wie jede andere Zeit daneben (LLH-2278).
   */
  darstellung: Zeitdarstellung;
  /** Liegt der Kalendertag einer Wanduhr nach „heute“ der Anzeigezone? */
  istZukunftstag: (wanduhr: Dayjs) => boolean;
}

/** Zone und Wandlung der aktuellen Anzeige-Konventionen. */
export function useZeitEingabe(): ZeitEingabeKontext {
  const { konventionen } = useAnzeigeKonventionen();
  const zone = effektiveZone(konventionen.zeitzone);
  const zonenHinweis = zone && kanonisch(zone) !== kanonisch(browserZone()) ? zone : null;
  const darstellung = konventionen.zeitdarstellung ?? ZEITDARSTELLUNG_VORGABE;
  return useMemo(
    () => ({
      zone,
      zonenHinweis,
      darstellung,
      istZukunftstag: (w) => istZukunftstag(w, zone),
    }),
    [zone, zonenHinweis, darstellung],
  );
}

/** Klasse des Blatts; die Regeln stehen in `ZeitpunktEingabe.css`. */
export const ZEIT_BLATT = 'lfh-zeit-blatt';

/**
 * Ab welcher Breite der Kalender sicher neben dem Feld steht, je Stufe (LFH-1076); `null`: nie.
 * Gemessen wurde das alte Panel (Kalender und Uhrzeit nebeneinander: 437 / 797 / 1191 px); der
 * Kalender ist schmaler, die Schwellen bleiben als sichere Seite. Popover kippen nur zur anderen
 * Feldkante, sie schieben nicht. Die Stufe kommt aus dem Token, nicht aus `useDichte()`, damit
 * Kalender und Weiche unter einem lokalen Theme nicht auseinanderlaufen; abgeleitet wird sie nie
 * aus Einsatz oder Rolle (`frontend/AGENTS.md`, „Die Stufe folgt dem Gerät“).
 */
export function zeitPanelAmFeldAb(token: { controlHeight: number }): AbBreitePunkt | null {
  if (token.controlHeight >= 72) return null;
  if (token.controlHeight >= 48) return 'xxl';
  return 'md';
}

/**
 * Lage des Kalenders: Blatt oder am Feld, dort mit fester Breite. Zehn Steuerhöhen tragen sieben
 * Tagesspalten samt Rand (kompakt 320 px, komfortabel 500 px; `handschuh` steht nie am Feld).
 */
function useKalenderLage(): {
  istBlatt: boolean;
  istBeruehrung: boolean;
  breiteAmFeld: number;
} {
  const { abBreite, istBeruehrung } = useViewport();
  const { token } = theme.useToken();
  const ab = zeitPanelAmFeldAb(token);
  return {
    istBlatt: ab === null || !abBreite(ab),
    istBeruehrung,
    breiteAmFeld: token.controlHeight * 10 + 20,
  };
}

/** Liegt der Zeitpunkt am heutigen Tag der Anzeigezone (nach der Serveruhr)? */
function istHeute(zeitpunkt: Dayjs, zone: string | null): boolean {
  return zuWanduhr(zeitpunkt, zone).isSame(zuWanduhr(serverJetzt(), zone), 'day');
}

/** „gestern“ oder „morgen“, wenn der Zeitpunkt am Vortag bzw. Folgetag der Anzeigezone liegt. */
function tagNachbar(
  zeitpunkt: Dayjs,
  zone: string | null,
  jetzt: Dayjs,
): 'gestern' | 'morgen' | null {
  const tage = zuWanduhr(zeitpunkt, zone)
    .startOf('day')
    .diff(zuWanduhr(jetzt, zone).startOf('day'), 'day');
  return tage === -1 ? 'gestern' : tage === 1 ? 'morgen' : null;
}

/** Gleicher Zeitpunkt (am Instant) oder beide leer. */
function gleich(a: Dayjs | null | undefined, b: Dayjs | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.valueOf() === b.valueOf();
}

/**
 * Text des Felds für einen Wert, in der wirksamen Darstellung (LLH-2278): ein Tag ohne Uhrzeit
 * (`nurTag`) wie {@link datum} (`10okt26` bzw. `10.10.26`), heute mit `kurz` nur die Uhrzeit,
 * sonst der volle Zeitpunkt. Der Parser liest jede dieser Formen zurück.
 */
function feldText(
  wert: Dayjs,
  z: Pick<ZeitEingabeKontext, 'zone' | 'darstellung'>,
  form: 'tag' | 'kurz' | 'zeitpunkt',
): string {
  const konv = { zeitzone: z.zone, zeitdarstellung: z.darstellung };
  if (form === 'tag') return datum(wert, konv);
  if (form === 'kurz' && istHeute(wert, z.zone)) return uhrzeit(wert, konv);
  return zeitpunkt(wert, konv);
}

export interface ZeitpunktEingabeProps {
  value?: Dayjs | null;
  defaultValue?: Dayjs | null;
  onChange?: (zeitpunkt: Dayjs | null) => void;
  /** Ausdrücklich übernommen: Enter, Schnellwahl oder „Übernehmen“ im Kalender (nicht Verlassen). */
  onOk?: (zeitpunkt: Dayjs | null) => void;
  /**
   * Grund einer beim Verlassen verworfenen, unlesbaren Eingabe; `null`, sobald er weicht (Tippen,
   * Wahl, Escape). Für Formulare, die dann nicht senden wollen (ETB, LLH-1866); ohne ihn gilt die
   * Spec `zeiteingabe` unverändert: gesendet wird der geltende Wert.
   */
  onDiscard?: (grund: string | null) => void;
  /**
   * Das Feld zeigt seinen Hinweis nicht selbst, sondern meldet ihn (`null`, wenn keiner steht); der
   * Aufrufer zeigt ihn und verweist per `aria-describedby` darauf. Für schmale Felder, in denen der
   * Hinweis die Eingabe verdrängte (ETB-Feldzeile, LLH-1917). Der rote Rahmen bleibt am Feld.
   */
  onHinweis?: (hinweis: ZeitHinweis | null) => void;
  /**
   * Der Aufrufer nennt eine Zeit in der Zukunft am geltenden Wert selbst (etwa über
   * `InlineAngabe ungewoehnlich`); das Feld nennt sie dann nur noch beim Tippen (LLH-2426).
   */
  ohneZukunftHinweis?: boolean;
  /** Ereignis (Vergangenheit) oder Frist (Zukunft): wohin eine Uhrzeit ohne Tag fällt. */
  art?: ZeitArt;
  /** Tage nach „heute“ (Kalender der Anzeigezone) sind nicht wählbar; ohne `art` = Ereignis. */
  keineZukunftstage?: boolean;
  /** Schnellwahl der Feldart zusätzlich als Knopfreihe unter dem Feld (sonst nur im Kalender). */
  schnellwahl?: boolean;
  /** Nur ein Kalendertag, keine Uhrzeit (Anzeige `TT.MM.JJJJ`). */
  nurTag?: boolean;
  /**
   * Am heutigen Tag der Anzeigezone nur die Uhrzeit zeigen („1912“), sonst die DTG (ETB-Feldzeile,
   * Change `kwc2yszv-etb-neuentwurf`): das Feld ist dort schmal, und ein Eintrag ist fast immer von
   * heute. Getippt wird unverändert.
   */
  kurzAnzeige?: boolean;
  /**
   * Der Kalenderknopf liegt nicht in der Tab-Folge (ETB-Feldzeile: Tab läuft Zeit → Von → An →
   * Meldeweg, Spec `etb-schnellerfassung-tastatur`). Mit Maus und Finger bleibt er erreichbar; die
   * Tastatur tippt die Zeit.
   */
  kalenderOhneTabstopp?: boolean;
  /** Eine bloße Uhrzeit liegt am Tag dieses Zeitpunkts und danach (Ende eines Zeitraums). */
  bezug?: Dayjs | null;
  /** `false`: Leeren ist keine gültige Eingabe. */
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  /** `Form.Item` meldet einen Prüffehler darüber; ein eigener Grund des Felds geht vor. */
  'aria-invalid'?: boolean | 'true' | 'false';
  autoFocus?: boolean;
  style?: CSSProperties;
  className?: string;
  status?: 'error' | 'warning';
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: (e: FocusEvent<HTMLInputElement>) => void;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
  /** Kalender offen (gesteuert); `onOpenChange` meldet ihn (`InlineAngabe` unterscheidet Escape). */
  open?: boolean;
  onOpenChange?: (offen: boolean) => void;
  ref?: Ref<InputRef>;
  [daten: `data-${string}`]: string | number | undefined;
}

/** Ein Zeitpunkt (Datum + Uhrzeit) in der Anzeigezone. */
export function ZeitpunktEingabe(props: ZeitpunktEingabeProps) {
  const {
    value,
    defaultValue,
    onChange,
    onOk,
    onDiscard,
    onHinweis,
    ohneZukunftHinweis,
    art,
    keineZukunftstage,
    schnellwahl,
    nurTag,
    kurzAnzeige,
    kalenderOhneTabstopp,
    bezug,
    allowClear,
    disabled,
    placeholder,
    id,
    autoFocus,
    style,
    className,
    status,
    onKeyDown,
    onFocus,
    onBlur,
    open,
    onOpenChange,
    ref,
    'aria-label': ariaLabel,
    'aria-describedby': beschriebenVon,
    'aria-invalid': ariaInvalid,
    ...daten
  } = props;
  const z = useZeitEingabe();
  const { rollen } = useRollen();
  const { istBlatt, istBeruehrung, breiteAmFeld } = useKalenderLage();
  // Form.Item reicht `value` immer durch, auch als `undefined` — der Schlüssel entscheidet.
  const gesteuert = Object.prototype.hasOwnProperty.call(props, 'value');
  const [intern, setIntern] = useState<Dayjs | null | undefined>(defaultValue);
  const wert = gesteuert ? value : intern;
  /** Getippter Text; `null` = es wird nicht getippt, das Feld zeigt den Wert. */
  const [text, setText] = useState<string | null>(null);
  /** Grund einer verworfenen Eingabe, bis erneut getippt wird. */
  const [discarded, setDiscardedState] = useState<string | null>(null);
  /**
   * Der übernommene Zeitpunkt (ms), wenn ihn ein Fristfeld aus einer knapp vergangenen Eingabe nach
   * vorn gelegt hat (LLH-2469): solange er gilt, steht der Abstand in Achtung.
   */
  const [knappVorbeiWert, setKnappVorbeiWert] = useState<number | null>(null);
  // Gemeldet wird im Ereignis selbst, nicht in einem Effekt: das Verwerfen geschieht beim Verlassen
  // (`mousedown` auf einen Knopf), und dessen `click` muss den Grund schon kennen (LLH-1866).
  const discardReported = useRef<string | null>(null);
  const meldeSperre = useEingabeSperre();
  function setDiscarded(grund: string | null) {
    setDiscardedState(grund);
    if (discardReported.current === grund) return;
    discardReported.current = grund;
    onDiscard?.(grund);
    meldeSperre(grund);
  }
  // Nennt die Stelle darüber (Fehlerzeile des Formularfelds) den gemeldeten Grund, nennt das Feld
  // ihn nicht noch einmal.
  const stelleZeigtGrund = useSperrStelleZeigtGrund();
  const [offenIntern, setOffenIntern] = useState(false);
  const offen = open ?? offenIntern;
  const hinweisId = useId();
  /** Name des Felds für den Kalender-Knopf: mehrere Zeitfelder stehen oft nebeneinander. */
  const feldName = ariaLabel;
  const feldRef = useRef<InputRef | null>(null);
  // Ein neuer Wert von außen (etwa `/zeit` im ETB) ersetzt, was verworfen wurde: der Grund gilt
  // dann nicht mehr (Review B2 zu LLH-1866). Der eigene Weg über `melde` räumt ihn schon selbst.
  const wertKey = wert ? wert.valueOf() : null;
  const prevWert = useRef(wertKey);
  useEffect(() => {
    if (prevWert.current === wertKey) return;
    prevWert.current = wertKey;
    if (knappVorbeiWert !== null && wertKey !== knappVorbeiWert) setKnappVorbeiWert(null);
    if (discardReported.current != null) {
      // Der stehende, unlesbare Text weicht dem neuen Wert (LLH-1768).
      setText(null);
      setDiscarded(null);
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `setDiscarded` meldet nur weiter
  }, [wertKey]);
  // Die Ref des Aufrufers bekommt das Feld EINMAL je Einhängen: antds `Input` erneuert sein Handle
  // bei jedem Rendern (`useImperativeHandle` ohne Abhängigkeiten, React ruft die Ref dabei mit
  // `null` und dem neuen Handle), und eine fokussierende Ref wie die des ETB-Chips
  // (früher der Zeit-Chip des ETB, `fokusOhneRollen`) holte sich sonst nach jedem Blur den Fokus zurück.
  useLayoutEffect(() => {
    if (!ref) return;
    const setze = (el: InputRef | null) => {
      if (typeof ref === 'function') ref(el);
      else (ref as RefObject<InputRef | null>).current = el;
    };
    setze(feldRef.current);
    return () => setze(null);
  }, [ref]);
  /**
   * Nach dem Kalender zurück ins Feld, sonst stünde der Fokus auf `<body>`. Nicht bei
   * Fingerbedienung: dort ginge die Bildschirmtastatur auf.
   */
  function zurueckInsFeld() {
    if (!istBeruehrung) feldRef.current?.focus({ preventScroll: true });
  }

  const anzeige = wert
    ? feldText(wert, z, nurTag ? 'tag' : kurzAnzeige ? 'kurz' : 'zeitpunkt')
    : '';
  const deutung: Deutung | null =
    text === null || text === anzeige
      ? null
      : deuteZeit(text, {
          zone: z.zone,
          jetzt: serverJetzt(),
          art,
          keineZukunftstage,
          bezug,
          nurTag,
        });
  const leerVerboten = deutung?.ok && deutung.zeitpunkt === null && allowClear === false;
  const grund = deutung && !deutung.ok ? deutung.grund : leerVerboten ? 'Angabe fehlt' : discarded;

  function melde(neu: Dayjs | null) {
    if (gleich(neu, wert)) return;
    if (!gesteuert) setIntern(neu);
    onChange?.(neu);
  }

  /** Den getippten Text übernehmen; `false`, wenn er nicht lesbar ist. */
  function uebernimmText(): Dayjs | null | false {
    if (!deutung) {
      // Der gezeigte Wert wird ausdrücklich bestätigt: ein Grund einer früher verworfenen Eingabe
      // gilt nicht mehr (LLH-1866, D1a).
      setText(null);
      setDiscarded(null);
      return wert ?? null;
    }
    if (!deutung.ok || leerVerboten) return false;
    melde(deutung.zeitpunkt);
    setKnappVorbeiWert(
      deutung.knappVorbei && deutung.zeitpunkt ? deutung.zeitpunkt.valueOf() : null,
    );
    setText(null);
    setDiscarded(null);
    return deutung.zeitpunkt;
  }

  function oeffne(o: boolean) {
    setOffenIntern(o);
    onOpenChange?.(o);
  }

  function ausWahl(neu: Dayjs) {
    melde(neu);
    setKnappVorbeiWert(null);
    setText(null);
    setDiscarded(null);
    onOk?.(neu);
  }

  /** „gestern“/„morgen“ am geltenden Wert, solange nicht getippt wird (LLH-1768). */
  const tagHinweis =
    wert && !nurTag && deutung === null ? tagNachbar(wert, z.zone, serverJetzt()) : null;
  // Ein Ereignis in der Zukunft ist ungewöhnlich (LLH-2426): der Abstand geht dem Tag vor.
  const istEreignis = art === 'ereignis' || (art === undefined && keineZukunftstage === true);
  const voraus = (zeit: Dayjs | null | undefined) =>
    istEreignis && !nurTag ? zukunftKurz(zeit, serverJetzt()) : null;
  const vorausGetippt = deutung?.ok ? voraus(deutung.zeitpunkt) : null;
  const vorausAmWert = deutung === null && !ohneZukunftHinweis ? voraus(wert) : null;
  // Eine Frist knapp vorbei liegt jetzt morgen (LLH-2469): Tag und Abstand, damit der Sprung auffällt.
  const knappGetippt =
    deutung?.ok && deutung.knappVorbei
      ? [deutung.hinweis, zukunftKurz(deutung.zeitpunkt, serverJetzt())].filter(Boolean).join(' · ')
      : null;
  const knappAmWert =
    deutung === null && wertKey !== null && wertKey === knappVorbeiWert
      ? [tagHinweis, zukunftKurz(wert, serverJetzt())].filter(Boolean).join(' · ')
      : null;
  const hinweis: ZeitHinweis | null = grund
    ? { art: 'grund', text: grund }
    : deutung?.ok && deutung.zeitpunkt
      ? {
          art: 'deutung',
          text: `= ${feldText(deutung.zeitpunkt, z, nurTag ? 'tag' : 'zeitpunkt')}${
            vorausGetippt
              ? ` · ${vorausGetippt}`
              : knappGetippt
                ? ` · ${knappGetippt}`
                : deutung.hinweis
                  ? ` · ${deutung.hinweis}`
                  : ''
          }`,
          ...(vorausGetippt || knappGetippt ? { ungewoehnlich: true as const } : {}),
        }
      : vorausAmWert
        ? { art: 'tag', text: vorausAmWert, ungewoehnlich: true }
        : knappAmWert
          ? { art: 'tag', text: knappAmWert, ungewoehnlich: true }
          : tagHinweis
            ? { art: 'tag', text: tagHinweis }
            : null;
  // Gemeldet wird nur ein anderer Hinweis; beim Aushängen steht keiner mehr.
  const onHinweisRef = useRef(onHinweis);
  useLayoutEffect(() => {
    onHinweisRef.current = onHinweis;
  });
  const hinweisArt = hinweis?.art ?? null;
  const hinweisWort = hinweis?.text ?? null;
  const hinweisUngewoehnlich = hinweis?.ungewoehnlich === true;
  useEffect(() => {
    onHinweisRef.current?.(
      hinweisArt && hinweisWort !== null
        ? {
            art: hinweisArt,
            text: hinweisWort,
            ...(hinweisUngewoehnlich ? { ungewoehnlich: true as const } : {}),
          }
        : null,
    );
  }, [hinweisArt, hinweisWort, hinweisUngewoehnlich]);
  useEffect(() => () => onHinweisRef.current?.(null), []);
  const grundImFormular = stelleZeigtGrund && discarded !== null && grund === discarded;
  const hinweisText = onHinweis || grundImFormular ? '' : (hinweis?.text ?? '');
  // Das Suffix steht IMMER im DOM: antds `Input` baut sein Gerüst um, sobald ein Suffix kommt oder
  // geht, und das Feld verlöre mitten im Tippen den Fokus.
  // Mono nur für die reine Deutung („= 231430nov26“); „gestern“/„morgen“ sind Wörter (ADR-0094).
  const hinweisInMono =
    hinweis?.art === 'deutung' && !(deutung?.ok && deutung.hinweis) && !hinweisUngewoehnlich;
  const suffix = (
    <span
      id={hinweisId}
      aria-live="polite"
      // Prüfgriff der Sorte „ungewöhnlich“ wie am `UngewoehnlichHinweis`: Achtung, nie Rot.
      data-ungewoehnlich={hinweisUngewoehnlich && hinweisText ? '' : undefined}
      style={{
        ...(grund ? {} : hinweisInMono ? monoStil('monoKlein') : schriftStil('textKlein')),
        color: grund
          ? rollen.alarmText
          : hinweisUngewoehnlich
            ? rollen.achtungText
            : rollen.gedaempft,
      }}
    >
      {hinweisText}
    </span>
  );

  const beschreibung = [beschriebenVon, hinweisText ? hinweisId : undefined]
    .filter(Boolean)
    .join(' ');

  const kalender = (
    <ZeitKalender
      wert={wert}
      zone={z.zone}
      zonenHinweis={z.zonenHinweis}
      darstellung={z.darstellung}
      jetzt={serverJetzt}
      art={art}
      keineZukunftstage={keineZukunftstage}
      nurTag={nurTag}
      fokusUhrzeit={!istBeruehrung}
      breite={istBlatt ? undefined : breiteAmFeld}
      onUebernehmen={(neu) => {
        ausWahl(neu);
        oeffne(false);
        zurueckInsFeld();
      }}
      onAbbrechen={() => {
        oeffne(false);
        zurueckInsFeld();
      }}
    />
  );

  const feld = (
    <Space.Compact block={style?.width === '100%'} style={style} className={className}>
      <Input
        {...daten}
        ref={feldRef}
        id={id}
        aria-label={ariaLabel}
        aria-describedby={beschreibung || undefined}
        aria-invalid={grund ? true : ariaInvalid}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={placeholder}
        status={grund ? 'error' : status}
        value={text ?? anzeige}
        prefix={
          z.zonenHinweis ? (
            <span style={{ ...monoStil('monoFein'), color: rollen.gedaempft }}>
              {z.zonenHinweis}
            </span>
          ) : undefined
        }
        suffix={suffix}
        style={{ ...monoStil('monoGross') }}
        onFocus={(e) => {
          e.target.select();
          onFocus?.(e);
        }}
        onChange={(e) => {
          setText(e.target.value);
          setDiscarded(null);
        }}
        onKeyDown={(e) => {
          const speichern = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's';
          if (e.key === 'Enter') {
            const neu = uebernimmText();
            if (neu === false) e.preventDefault();
            else onOk?.(neu);
          } else if (speichern && text !== null) {
            // Strg/⌘+S speichert ohne Verlassen des Felds (`command-palette/befehle.ts`); die
            // getippte Zeit gilt dann wie bei Enter, eine unlesbare sperrt das Speichern.
            if (uebernimmText() === false) e.preventDefault();
          } else if (e.key === 'Escape' && text !== null) {
            // Nur die Eingabe zurück, nicht den ganzen Dialog (Spec „Escape verwirft“): die
            // Tastaturebene der App liest `defaultPrevented`. `InlineAngabe` schließt die Zeile
            // weiter, wie es Escape dort immer tut.
            e.preventDefault();
            setText(null);
            setDiscarded(null);
          } else if (e.key === 'Escape' && discarded !== null) {
            // Ohne Tippen nimmt Escape den Grund der verworfenen Eingabe zurück (LLH-1866, D1a); der
            // Tastendruck gehört dann dem Feld, wie oben.
            e.preventDefault();
            setDiscarded(null);
          }
          onKeyDown?.(e);
        }}
        onBlur={(e) => {
          // Unlesbares bleibt stehen und sperrt (LLH-1768); der Formularwert bleibt der geltende.
          if (text !== null && uebernimmText() === false) setDiscarded(grund);
          onBlur?.(e);
        }}
      />
      <Popover
        open={offen && !disabled}
        onOpenChange={oeffne}
        trigger="click"
        placement="bottomRight"
        arrow={false}
        destroyOnHidden
        classNames={istBlatt ? { root: ZEIT_BLATT } : undefined}
        content={kalender}
      >
        <Button
          aria-label={`${nurTag ? 'Kalender' : 'Kalender und Uhrzeit'}${
            feldName ? ` zu ${feldName}` : ''
          }`}
          aria-haspopup="dialog"
          aria-expanded={offen}
          tabIndex={kalenderOhneTabstopp ? -1 : undefined}
          disabled={disabled}
          icon={<IconKalender />}
        />
      </Popover>
    </Space.Compact>
  );

  if (!schnellwahl) return feld;
  return (
    // `start`: Feld und Knöpfe behalten ihre Breite; die Breite des Felds kommt über `style`.
    <Stapel abstand="xs" ausrichten="start">
      {feld}
      <ZeitSchnellwahlKnoepfe art={art} disabled={disabled} onWahl={ausWahl} />
    </Stapel>
  );
}

export type Zeitraum = [Dayjs | null, Dayjs | null];

export interface ZeitraumEingabeProps extends Pick<
  ZeitpunktEingabeProps,
  'art' | 'disabled' | 'allowClear' | 'id' | 'style' | 'className' | 'status'
> {
  value?: Zeitraum | null;
  onChange?: (zeitraum: Zeitraum | null) => void;
  /** Namen der beiden Felder; Vorgabe „Beginn“ und „Ende“. */
  placeholder?: [string, string];
  [daten: `data-${string}`]: string | number | undefined;
}

/**
 * Ein Zeitraum aus zwei Zeitfeldern (D7). Ein Ende ohne Tag liegt am Tag des Beginns, sonst am
 * Folgetag (Spec `zeiteingabe`, „Ende eines Zeitraums ohne Tag“). Der Wert bleibt das Tupel.
 */
export function ZeitraumEingabe({
  value,
  onChange,
  placeholder = ['Beginn', 'Ende'],
  id,
  style,
  className,
  ...rest
}: ZeitraumEingabeProps) {
  const { token } = theme.useToken();
  const [von, bis] = value ?? [null, null];
  const endeRef = useRef<InputRef | null>(null);
  // Halbe Tupel bleiben stehen, damit das andere Ende beim Tippen nicht verloren geht; die
  // Pflichtprüfung des Aufrufers verlangt beide Enden (`verpflegung/VerpflegungDialoge.tsx`).
  const melde = (neu: Zeitraum) => onChange?.(neu[0] || neu[1] ? neu : null);
  return (
    <div
      id={id ? `${id}-zeitraum` : undefined}
      className={className}
      style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginSM, ...style }}
    >
      <div style={{ flex: '1 1 14ch', minWidth: 0 }}>
        <ZeitpunktEingabe
          {...rest}
          id={id}
          aria-label={placeholder[0]}
          placeholder={placeholder[0]}
          style={{ width: '100%' }}
          value={von ?? null}
          onChange={(d) => melde([d, bis ?? null])}
          onKeyDown={(e) => {
            // Enter im Beginn führt ins leere Ende, statt das Formular halb abzusenden.
            if (e.key === 'Enter' && !e.defaultPrevented && !bis) {
              e.preventDefault();
              endeRef.current?.focus();
            }
          }}
        />
      </div>
      <div style={{ flex: '1 1 14ch', minWidth: 0 }}>
        <ZeitpunktEingabe
          {...rest}
          ref={endeRef}
          aria-label={placeholder[1]}
          placeholder={placeholder[1]}
          style={{ width: '100%' }}
          bezug={von ?? null}
          value={bis ?? null}
          onChange={(d) => melde([von ?? null, d])}
        />
      </div>
    </div>
  );
}
