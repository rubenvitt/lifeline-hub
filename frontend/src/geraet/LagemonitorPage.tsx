import { useOhneVerbindung } from '../offline/verbindung';
import { aufServeruhr } from '../offline/serveruhr';
import { useServeruhrVersatz } from '../offline/useServeruhrVersatz';
import { useUhr } from '../abloesung/useUhr';
import { STAERKE_AUSGESCHRIEBEN, STAERKE_SCHREIBWEISE, staerkeText } from '../anzeige/staerke';
import { relativ } from '../anzeige/dauer';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAnzeigeKonventionen, useUhrDarstellung } from '../anzeige/AnzeigeKonventionenContext';
import { datenstandText } from '../components/Datenstand';
import { formatiereUhr } from '../anzeige/zeitDarstellung';
import { useAuth } from '../auth/AuthContext';
import { ladeEinsatz } from '../api/einsaetze';
import { ladeLagemonitor } from '../api/lagemonitor';
import { isNichtGeladen, isStandVeraltet } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import type {
  EinsatzAnzeige,
  LagemonitorAnzeige,
  LagemonitorKachel,
  LagemonitorSanitaetsdienst,
  Programmpunkt,
} from '../api/types';
import {
  EINSATZKOPF_REFETCH_MS,
  UNBEKANNT,
  UebungsMarke,
  UebungsUhr,
  useRollen,
} from '../components/instrument';
import { abonniereLiveStatus, leseLiveStatus } from '../live/liveStatusStore';
import { useHelligkeit, useThemeMode } from '../theme/ThemeModeProvider';
import { DARSTELLUNG_OPTIONEN, HELLIGKEIT_OPTIONEN } from '../theme/darstellungOptionen';
import { useGeraetAbmelden } from './useGeraetAbmelden';
import { isUebung } from '../einsatz/einsatzart';
import { schrift } from '../theme/tokens';
import { GROSS_BEZUG, grossMass } from '../components/grossbild/grossMass';
import { useBildschirmWach } from '../components/grossbild/useBildschirmWach';
import LagemonitorKarte, { KarteOhneZeile } from './LagemonitorKarte';
import LagemonitorLivebild from './LagemonitorLivebild';
import { AlarmZeile } from '../components/instrument';
import { alarmAusMonitor } from '../lage/alarmAusMonitor';
import { buildAlarmZeile } from '../lage/alarmZeile';
import { belegungText, istUeberbelegt, wartendText } from './lagemonitorFlaechen';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import KachelGrenze from '../components/KachelGrenze';
import { anstehendeProgrammpunkte } from '../programmpunkt/programmpunkt';
import { countsKraefteAnUhs } from '../pages/lage-dashboard/lageVerdichtung';

/** Ab diesem Alter gilt der Datenstand als veraltet (Spec `lagemonitor`, „Veralteter Stand“). */
export const VERALTET_AB_MS = 2 * 60_000;
/** So lange muss die Statusleiste gedrückt werden, bis das Gerätemenü aufgeht. */
export const LANG_DRUECKEN_MS = 3_000;
/** Ohne Eingabe schließt das Gerätemenü nach dieser Zeit. */
export const MENUE_ZU_MS = 30_000;
/**
 * Takt, in dem der Monitor das Lagebild zusätzlich zum Live-Kanal holt: Personen-Ereignisse
 * erreichen ihn nicht (sie tragen Personenkennungen), die Kopfzahlen ändern sich trotzdem.
 */
export const ABRUF_TAKT_MS = 30_000;

/**
 * Mindesthöhe der Zeile mit dem Livebild und Breite seiner Kachel bei 1920 × 1080 (LLH-2109).
 * Daneben stehen Meldungen über dem nächsten Programmpunkt („+n weitere“, Ruben 25.11.2026); trägt
 * er eine lange Bezeichnung, wächst die Zeile, und die Karte gibt die Höhe ab.
 */
const LIVEBILD_ZEILE_PX = 440;
const LIVEBILD_BREITE_PX = 600;

/**
 * So lange hebt der Monitor eine gestiegene Zahl hervor (Spec `lagemonitor`, „Neue Dringlichkeit
 * sichtbar hervorheben“, Change `kcjecn9e-benachrichtigungskonzept` D12).
 */
export const HERVORHEBUNG_MS = 60_000;

export function istVeraltet(standMs: number, jetztMs: number): boolean {
  return standMs > 0 && jetztMs - standMs > VERALTET_AB_MS;
}

/**
 * Ob `wert` gerade hervorgehoben ist: {@link HERVORHEBUNG_MS} lang nach jedem Anstieg gegenüber
 * dem zuletzt gezeigten Stand; ein weiterer Anstieg beginnt die Frist neu. Der erste Stand nach
 * dem Laden, ein gleicher und ein kleinerer Wert heben nichts hervor, und bei 0 ist nichts mehr
 * hervorzuheben. Verglichen wird im Browser, der Server liefert nur die Zahl.
 */
export function useAnstieg(wert: number | undefined): boolean {
  const vorher = useRef(wert);
  const frist = useRef<number | undefined>(undefined);
  const [an, setAn] = useState(false);
  useEffect(() => {
    const alt = vorher.current;
    vorher.current = wert;
    if (wert === undefined || alt === undefined || wert <= alt) return;
    setAn(true);
    window.clearTimeout(frist.current);
    frist.current = window.setTimeout(() => setAn(false), HERVORHEBUNG_MS);
  }, [wert]);
  useEffect(() => () => window.clearTimeout(frist.current), []);
  return an && wert !== undefined && wert > 0;
}

function Kachel({
  titel,
  zusatz,
  zusatzAlarm = false,
  zusatzVeraltet,
  children,
  style,
}: {
  titel: string;
  /** Kurzer Text rechts in der Titelzeile, ohne eigene Zeile. */
  zusatz?: string;
  /** Der Zusatz ist das Wort einer Hervorhebung und steht in der Alarmfarbe. */
  zusatzAlarm?: boolean;
  /** Der Zusatz ist ein Datenstand; älter als 2 Minuten steht er in der Achtungsfarbe (LLH-2109). */
  zusatzVeraltet?: boolean;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const { rollen } = useRollen();
  return (
    <section
      data-lfh="monitor-kachel"
      aria-label={titel}
      style={{
        background: rollen.flaeche,
        border: `1px solid ${rollen.linie}`,
        borderRadius: 8,
        padding: '16px 24px',
        minHeight: 0,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        ...style,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 24, minWidth: 0 }}>
        <h2
          style={{
            margin: 0,
            fontSize: grossMass(GROSS_BEZUG.titel),
            lineHeight: 1.2,
            fontWeight: 600,
            color: rollen.gedaempft,
          }}
        >
          {titel}
        </h2>
        {zusatz && (
          <span
            data-lfh="monitor-zusatz"
            data-veraltet={zusatzVeraltet == null ? undefined : zusatzVeraltet ? 'ja' : 'nein'}
            style={{
              marginLeft: 'auto',
              fontSize: grossMass(GROSS_BEZUG.text),
              lineHeight: 1.2,
              fontVariantNumeric: 'tabular-nums',
              fontWeight: zusatzAlarm || zusatzVeraltet ? 700 : 400,
              color: zusatzAlarm
                ? rollen.alarmText
                : zusatzVeraltet
                  ? rollen.achtungText
                  : rollen.text,
              whiteSpace: 'nowrap',
            }}
          >
            {zusatz}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

function Zahl({
  wert,
  bezeichnung,
  groesse = 'zahlKlein',
  farbe,
  zeilen = 1,
  hervorgehoben,
  beschreibung,
  notiz,
  dicht = false,
}: {
  wert: number | string;
  bezeichnung: string;
  /** Stufe der Großbild-Skala: 96 bzw. 72 px. */
  groesse?: 'zahl' | 'zahlKlein';
  farbe?: string;
  /** Zeilen der Bezeichnung; ein UHS-Name bricht um, statt in der Mitte abzureißen. */
  zeilen?: 1 | 2;
  /**
   * Nur an Zahlen, die bei einem Anstieg hervortreten ({@link useAnstieg}), und an der Belegung
   * einer überbelegten UHS (LLH-1746, solange sie es ist): Alarmfläche ohne Animation. Die Fläche
   * reicht per `box-shadow` über den Rand, damit nichts verrutscht.
   */
  hervorgehoben?: boolean;
  /** Zugängliche Beschreibung des Werts, etwa die ausgeschriebene Stärke (LLH-1750). */
  beschreibung?: string;
  /** Zweite Aussage unter der Bezeichnung, etwa „8 wartend“ einer UHS (LLH-2660). */
  notiz?: string | null;
  /**
   * Engere Zeilen bei gleicher Schrift: zwei Reihen UHS mit zweizeiligem Namen und Wartenden
   * passen sonst nicht in die Kachel (LLH-2660, gemessen in `geraet-lagemonitor.spec`).
   */
  dicht?: boolean;
}) {
  const { rollen } = useRollen();
  return (
    <div
      data-lfh="monitor-zahl"
      data-hervorgehoben={hervorgehoben === undefined ? undefined : hervorgehoben ? 'ja' : 'nein'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        ...(hervorgehoben && {
          background: rollen.alarmFuellung,
          boxShadow: `0 0 0 8px ${rollen.alarmFuellung}`,
          borderRadius: 2,
        }),
      }}
    >
      <span
        aria-description={beschreibung}
        style={{
          fontFamily: schrift.zahl,
          fontVariantNumeric: 'tabular-nums',
          fontSize: grossMass(GROSS_BEZUG[groesse]),
          lineHeight: dicht ? 0.82 : 1,
          fontWeight: 600,
          color: hervorgehoben ? rollen.alarmText : (farbe ?? rollen.text),
        }}
      >
        {wert}
      </span>
      <span
        style={
          zeilen === 1
            ? {
                fontSize: grossMass(GROSS_BEZUG.text),
                color: hervorgehoben ? rollen.alarmText : rollen.gedaempft,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }
            : {
                fontSize: grossMass(GROSS_BEZUG.text),
                lineHeight: dicht ? 1.15 : 1.2,
                color: hervorgehoben ? rollen.alarmText : rollen.gedaempft,
                display: '-webkit-box',
                WebkitLineClamp: zeilen,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                overflowWrap: 'anywhere',
              }
        }
      >
        {bezeichnung}
      </span>
      {notiz && (
        <span
          style={{
            fontSize: grossMass(GROSS_BEZUG.text),
            lineHeight: dicht ? 1.15 : 1.2,
            fontWeight: 600,
            color: hervorgehoben ? rollen.alarmText : rollen.text,
            whiteSpace: 'nowrap',
          }}
        >
          {notiz}
        </span>
      )}
    </div>
  );
}

/**
 * Kachel „Hilfeleistungen“ statt „Betroffene“, wenn am Einsatz die Reihe „Sanitätsdienst“ gewählt
 * ist (LLH-1574, design.md D6): dieselben Zahlen wie das Lagebild, SK I bleibt als Alarmbeitrag.
 */
function SanitaetsdienstKachel({
  san,
  b,
  sk1Neu,
}: {
  san: LagemonitorSanitaetsdienst;
  b: LagemonitorAnzeige['betroffene'];
  sk1Neu: boolean;
}) {
  const { rollen } = useRollen();
  return (
    <Kachel
      titel="Hilfeleistungen"
      zusatz={sk1Neu ? 'Neu in SK I' : undefined}
      zusatzAlarm={sk1Neu}
    >
      <div style={{ display: 'flex', gap: 48, alignItems: 'flex-end' }}>
        <Zahl wert={san.kontakte} bezeichnung="Kontakte" groesse="zahl" />
        <Zahl wert={san.kontakte_letzte_stunde} bezeichnung="letzte Stunde" groesse="zahl" />
        <Zahl
          wert={b.vermisst}
          bezeichnung="vermisst"
          groesse="zahl"
          farbe={b.vermisst > 0 ? rollen.achtungText : undefined}
        />
      </div>
      <div style={{ display: 'flex', gap: 32 }}>
        <Zahl wert={san.in_versorgung} bezeichnung="in Versorgung" />
        <Zahl wert={san.transporte} bezeichnung="Transporte" />
        <Zahl
          wert={b.sk1}
          bezeichnung="SK I"
          farbe={b.sk1 > 0 ? rollen.alarmText : undefined}
          hervorgehoben={sk1Neu}
        />
      </div>
    </Kachel>
  );
}

/**
 * Die Kacheln, deren Modul im Einsatz ausgeblendet ist (LLH-2072): sie fehlen ganz, wie die
 * Quellen der Alarmzeile (Regel: `geraet/AGENTS.md`, Lagemonitor). Ein älterer Server ohne Feld
 * blendet nichts aus.
 */
function ausgeblendeteKacheln(lage: LagemonitorAnzeige | undefined): Set<LagemonitorKachel> {
  return new Set(lage?.ausgeblendet ?? []);
}

/** Ob die rechte Spalte mindestens eine Kachel trägt. */
function hasRechteSpalte(aus: Set<LagemonitorKachel>): boolean {
  return !aus.has('betroffene') || !aus.has('kraefte') || !aus.has('uhs');
}

/**
 * So lang darf die Stärke sein (Zeichen, etwa „3/12/85//100“), damit sie bei 1920 × 1080 neben
 * den Einheiten in die Kachel „Kräfte“ passt (LLH-2587): 72 px JetBrains Mono sind 43,2 px je
 * Zeichen, die rechte Spalte hat rund 698 px Inhalt, „Einheiten“ samt Fuge nimmt 170 px. Ist sie
 * länger, stehen die Einheiten in der Titelzeile, und die Stärke hat die Zeile allein (bis 16).
 */
export const STAERKE_NEBEN_EINHEITEN = 12;

function einheitenText(anzahl: number): string {
  return `${anzahl} ${anzahl === 1 ? 'Einheit' : 'Einheiten'}`;
}

/** So viele UHS passen ohne Bildlauf in die Kachel; der Rest steht als „+n weitere“ im Titel. */
const UHS_SICHTBAR = 6;
/** Spalten des UHS-Rasters. */
const UHS_JE_REIHE = 3;

function Kacheln({
  lage,
  aus,
  sk1Neu,
  neuversuch,
}: {
  lage: LagemonitorAnzeige;
  /** Kacheln, die fehlen, weil ihr Modul im Einsatz ausgeblendet ist (LLH-2072). */
  aus: Set<LagemonitorKachel>;
  sk1Neu: boolean;
  /** Datenstand der Lage: Eine ausgefallene Kachel versucht es damit erneut (LLH-1958). */
  neuversuch: number;
}) {
  const { rollen } = useRollen();
  const b = lage.betroffene;
  const san = lage.sanitaetsdienst;
  const k = lage.kraefte;
  const s = k.staerke;
  // Überbelegte zuerst (LLH-1746), dann die mit den meisten Personen, ob auf einem Platz oder wartend
  // (LLH-2660): passt nicht jede UHS in die Kachel, fehlen zuerst die leeren. Eine überbelegte fällt
  // nur hinter „+n weitere“, wenn mehr als sechs es sind; die Titelzeile zählt dann trotzdem alle.
  const uhsSichtbar = [...lage.uhs]
    .sort(
      (x, y) =>
        Number(istUeberbelegt(y)) - Number(istUeberbelegt(x)) ||
        y.belegt + y.wartend - (x.belegt + x.wartend) ||
        x.bezeichnung.localeCompare(y.bezeichnung, 'de'),
    )
    .slice(0, UHS_SICHTBAR);
  const zweiReihen = uhsSichtbar.length > UHS_JE_REIHE;
  const weitere = lage.uhs.length - uhsSichtbar.length;
  const ueberbelegt = lage.uhs.filter(istUeberbelegt).length;
  // „+n weitere“ steht in der Titelzeile, damit unter zwei Reihen Namen und Wartende passen
  // (LLH-2660); neben „überbelegt“ nur „+n“, sonst liefe die Zeile aus der Kachel.
  const uhsZusatz =
    ueberbelegt > 0
      ? `${ueberbelegt} überbelegt${weitere > 0 ? ` · +${weitere}` : ''}`
      : weitere > 0
        ? `+${weitere} weitere`
        : undefined;
  // Nur aktive UHS, wie das Lagebild (LLH-1744); die Belegung zeigt weiter alle.
  const anUhs = lage.uhs
    .filter((u) => countsKraefteAnUhs(u.status))
    .reduce((summe, u) => summe + u.kraefte, 0);
  const staerke = staerkeText(s);
  const einheitenOben = staerke.length > STAERKE_NEBEN_EINHEITEN;
  return (
    <>
      {!aus.has('betroffene') && (
        <KachelGrenze
          titel={san ? 'Hilfeleistungen' : 'Betroffene'}
          form="gross"
          neuversuch={neuversuch}
        >
          {san ? (
            <SanitaetsdienstKachel san={san} b={b} sk1Neu={sk1Neu} />
          ) : (
            <Kachel
              titel="Betroffene"
              zusatz={sk1Neu ? 'Neu in SK I' : undefined}
              zusatzAlarm={sk1Neu}
            >
              <div style={{ display: 'flex', gap: 48, alignItems: 'flex-end' }}>
                <Zahl wert={b.gesamt} bezeichnung="gesamt" groesse="zahl" />
                <Zahl wert={b.patienten} bezeichnung="Patienten" groesse="zahl" />
                <Zahl
                  wert={b.vermisst}
                  bezeichnung="vermisst"
                  groesse="zahl"
                  farbe={b.vermisst > 0 ? rollen.achtungText : undefined}
                />
              </div>
              <div style={{ display: 'flex', gap: 32 }}>
                <Zahl
                  wert={b.sk1}
                  bezeichnung="SK I"
                  farbe={b.sk1 > 0 ? rollen.alarmText : undefined}
                  hervorgehoben={sk1Neu}
                />
                <Zahl wert={b.sk2} bezeichnung="SK II" />
                <Zahl wert={b.sk3} bezeichnung="SK III" />
                <Zahl wert={b.sk4} bezeichnung="SK IV" />
                <Zahl wert={b.ohne} bezeichnung="ungesichtet" />
              </div>
            </Kachel>
          )}
        </KachelGrenze>
      )}
      {/* Die Kräfte an den UHS als eine Zahl in der Titelzeile (LFH-1045): je UHS und als
          eigene Kennzahl fehlt bei 1920 × 1080 der Platz, ohne dass eine Kachel abschneidet. */}
      {!aus.has('kraefte') && (
        <KachelGrenze titel="Kräfte" form="gross" neuversuch={neuversuch}>
          <Kachel
            titel="Kräfte"
            zusatz={
              [
                einheitenOben ? einheitenText(k.einheiten) : null,
                aus.has('uhs') ? null : `${anUhs} an UHS`,
              ]
                .filter(Boolean)
                .join(' · ') || undefined
            }
          >
            <div style={{ display: 'flex', gap: 48, alignItems: 'flex-end' }}>
              {!einheitenOben && <Zahl wert={k.einheiten} bezeichnung="Einheiten" />}
              {/* Mit Summe aus der einen Formatierung (LLH-1750, Spec `lage-verdichtung`). */}
              <Zahl
                wert={staerke}
                bezeichnung={`Stärke ${STAERKE_SCHREIBWEISE}`}
                beschreibung={STAERKE_AUSGESCHRIEBEN}
              />
            </div>
          </Kachel>
        </KachelGrenze>
      )}
      {/* Überbelegung (LLH-1746): das Wort steht in der Titelzeile, die Zahl in der Alarmrolle;
          gezählt über alle UHS, auch die unter „+n weitere“. */}
      {!aus.has('uhs') && (
        <KachelGrenze
          titel="Belegung der Unfallhilfsstellen"
          form="gross"
          neuversuch={neuversuch}
          ersatzStil={{ flex: '1 1 0' }}
        >
          <Kachel
            titel="Belegung der Unfallhilfsstellen"
            zusatz={uhsZusatz}
            zusatzAlarm={ueberbelegt > 0}
            style={{ flex: '1 1 0' }}
          >
            {lage.uhs.length === 0 ? (
              <span style={{ fontSize: grossMass(GROSS_BEZUG.text), color: rollen.gedaempft }}>
                Keine Unfallhilfsstelle eingerichtet
              </span>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${UHS_JE_REIHE}, minmax(0, 1fr))`,
                  gap: zweiReihen ? '4px 32px' : '8px 32px',
                }}
              >
                {uhsSichtbar.map((u) => (
                  <div key={u.id} data-lfh="monitor-uhs" style={{ minWidth: 0 }}>
                    <Zahl
                      wert={belegungText(u)}
                      bezeichnung={u.bezeichnung}
                      zeilen={2}
                      dicht={zweiReihen}
                      notiz={wartendText(u)}
                      hervorgehoben={istUeberbelegt(u)}
                    />
                  </div>
                ))}
              </div>
            )}
          </Kachel>
        </KachelGrenze>
      )}
    </>
  );
}

/**
 * Offene Sofortmeldungen als Kopfzahl unter der Karte (D12): nur die Zahl, die der Server
 * verdichtet; der Monitor kennt weder Text noch Absender. Steigt sie, steht das Wort in der
 * Titelzeile.
 */
function MeldungenKachel({
  offen,
  neu,
  allein,
}: {
  offen: number | undefined;
  neu: boolean;
  /** Ohne Ablauf daneben nimmt die Kachel die ganze Zeile. */
  allein: boolean;
}) {
  const { rollen } = useRollen();
  return (
    <Kachel
      titel="Meldungen"
      zusatz={neu ? 'Neue Sofortmeldung' : undefined}
      zusatzAlarm={neu}
      style={{ flex: allein ? '1 1 0' : '0 0 auto' }}
    >
      <div style={{ display: 'flex' }}>
        <Zahl
          wert={offen ?? '–'}
          bezeichnung="Sofortmeldungen offen"
          farbe={offen != null && offen > 0 ? rollen.alarmText : undefined}
          hervorgehoben={neu}
        />
      </div>
    </Kachel>
  );
}

/**
 * Gerätemenü des Großbilds: Vollbild, Neu laden, Darstellung und Helligkeit mit denselben Stufen
 * wie an jedem anderen Gerät (`theme/darstellungOptionen.ts`, LLH-2333) und „Gerät abmelden …“.
 * Die Rückfrage steht im selben Dialog, in Großbild-Schrift und mit denselben Knöpfen, nicht in
 * einem antd-Modal: am Monitor ist jeder Text mindestens 28 px groß. Nach 30 s ohne Eingabe
 * schließt das Menü, auch mitten in der Rückfrage; abgemeldet wird nur mit „Abmelden“.
 */
function Geraetemenue({ onSchliessen }: { onSchliessen: () => void }) {
  const { rollen } = useRollen();
  const { modus, setModus } = useThemeMode();
  const { helligkeit, setHelligkeit } = useHelligkeit();
  const { abmelden, meldetAb } = useGeraetAbmelden();
  const [frageAbmelden, setFrageAbmelden] = useState(false);
  const zuRef = useRef<number | undefined>(undefined);
  const nachspannen = useCallback(() => {
    window.clearTimeout(zuRef.current);
    zuRef.current = window.setTimeout(onSchliessen, MENUE_ZU_MS);
  }, [onSchliessen]);
  useEffect(() => {
    nachspannen();
    return () => window.clearTimeout(zuRef.current);
  }, [nachspannen]);

  const knopf = (aktiv: boolean): CSSProperties => ({
    fontSize: grossMass(GROSS_BEZUG.text),
    minHeight: 72,
    padding: '8px 24px',
    borderRadius: 8,
    border: `2px solid ${aktiv ? rollen.marke : rollen.linieStark}`,
    background: aktiv ? rollen.bedienHover : rollen.flaeche,
    color: rollen.text,
    cursor: 'pointer',
  });
  const gefahrKnopf: CSSProperties = {
    ...knopf(false),
    border: `2px solid ${rollen.alarm}`,
    color: rollen.alarmText,
  };
  return (
    <div
      role="dialog"
      aria-label="Gerätemenü"
      onPointerDown={nachspannen}
      onKeyDown={nachspannen}
      style={{
        position: 'fixed',
        inset: 0,
        display: 'grid',
        placeItems: 'center',
        background: 'rgba(0,0,0,0.6)',
        zIndex: 10,
      }}
    >
      <div
        style={{
          background: rollen.grund,
          border: `1px solid ${rollen.linieStark}`,
          borderRadius: 12,
          padding: 32,
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
          color: rollen.text,
        }}
      >
        {frageAbmelden ? (
          <div
            role="alertdialog"
            aria-labelledby="monitor-abmelden-titel"
            aria-describedby="monitor-abmelden-text"
            style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 880 }}
          >
            <h2
              id="monitor-abmelden-titel"
              style={{ margin: 0, fontSize: grossMass(GROSS_BEZUG.titel), fontWeight: 600 }}
            >
              Gerät abmelden?
            </h2>
            <p
              id="monitor-abmelden-text"
              style={{ margin: 0, fontSize: grossMass(GROSS_BEZUG.text) }}
            >
              Der Monitor verlässt den Einsatz. Erneut koppeln nur mit neuem Code.
            </p>
            <div style={{ display: 'flex', gap: 16, justifyContent: 'flex-end' }}>
              <button
                type="button"
                autoFocus
                style={knopf(false)}
                onClick={() => setFrageAbmelden(false)}
              >
                Abbrechen
              </button>
              <button
                type="button"
                style={gefahrKnopf}
                disabled={meldetAb}
                aria-busy={meldetAb}
                onClick={() => void abmelden().finally(() => setFrageAbmelden(false))}
              >
                Abmelden
              </button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <button
                type="button"
                style={knopf(false)}
                onClick={() =>
                  void document.documentElement.requestFullscreen?.().catch(() => undefined)
                }
              >
                Vollbild
              </button>
              <button type="button" style={knopf(false)} onClick={() => window.location.reload()}>
                Neu laden
              </button>
            </div>
            <div role="group" aria-label="Darstellung" style={{ display: 'flex', gap: 16 }}>
              {DARSTELLUNG_OPTIONEN.map((m) => (
                <button
                  key={m.wert}
                  type="button"
                  aria-pressed={modus === m.wert}
                  style={knopf(modus === m.wert)}
                  onClick={() => setModus(m.wert)}
                >
                  {m.titel}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Helligkeit" style={{ display: 'flex', gap: 16 }}>
              {HELLIGKEIT_OPTIONEN.map((h) => (
                <button
                  key={h.wert}
                  type="button"
                  aria-pressed={helligkeit === h.wert}
                  style={knopf(helligkeit === h.wert)}
                  onClick={() => setHelligkeit(h.wert)}
                >
                  {h.titel}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 16, justifyContent: 'space-between' }}>
              <button type="button" style={gefahrKnopf} onClick={() => setFrageAbmelden(true)}>
                Gerät abmelden …
              </button>
              <button type="button" style={knopf(false)} onClick={onSchliessen}>
                Schließen
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const VERBINDUNG_TEXT = {
  idle: 'verbinde …',
  connecting: 'verbinde …',
  open: 'live',
  lost: 'getrennt',
} as const;

function Statusleiste({
  bezeichnung,
  einsatz,
  einsatzUnbekannt,
  einsatzName,
  standMs,
  jetzt,
  onMenue,
  aktionen,
}: {
  /** Gerät, bzw. „Wand“ (LLH-2730). */
  bezeichnung: string;
  einsatz: EinsatzAnzeige | undefined;
  einsatzUnbekannt: boolean;
  einsatzName: string | undefined;
  standMs: number;
  jetzt: number;
  /** Nach 3 s Drücken: das Gerätemenü. Die Wand hat keins. */
  onMenue?: () => void;
  /** Tasten am Ende der Leiste (Wand: „Vollbild“, „Wand schließen“). */
  aktionen?: ReactNode;
}) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const uhrArt = useUhrDarstellung();
  const ohneNetz = useOhneVerbindung();
  const verbindung = useSyncExternalStore(abonniereLiveStatus, leseLiveStatus);
  const druck = useRef<number | undefined>(undefined);
  const loslassen = () => window.clearTimeout(druck.current);
  const druecken = () => {
    loslassen();
    if (onMenue) druck.current = window.setTimeout(onMenue, LANG_DRUECKEN_MS);
  };
  useEffect(() => loslassen, []);
  const veraltet = istVeraltet(standMs, jetzt);
  return (
    <footer
      data-lfh="monitor-statusleiste"
      onPointerDown={druecken}
      onPointerUp={loslassen}
      onPointerLeave={loslassen}
      onPointerCancel={loslassen}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 48,
        padding: '0 24px',
        minHeight: 72,
        fontSize: grossMass(GROSS_BEZUG.text),
        background: rollen.kopf,
        borderTop: `1px solid ${rollen.linie}`,
        color: rollen.text,
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      {/* Übung (LLH-1725, D7): die Marke vor dem Namen, ≥ 28 px; kein Band oben, die Kachelung
          für 1920 × 1080 bleibt. Still, wie alles am Gerät. */}
      <UebungsMarke einsatz={einsatz} groesse="monitor" />
      {/* Übungsuhr (LLH-2715) neben der Marke, in der Schrift der Leiste. */}
      {isUebung(einsatz) && einsatz?.exercise && (
        <span data-lfh="monitor-uebung-uhr" style={{ display: 'inline-flex', gap: '0.5em' }}>
          <UebungsUhr uebung={einsatz.exercise} erbt />
        </span>
      )}
      {einsatzUnbekannt && <span data-lfh="uebung-unbekannt">{UNBEKANNT}</span>}
      <strong
        style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}
      >
        {einsatzName ?? 'Lagemonitor'}
      </strong>
      <span>{bezeichnung}</span>
      <span data-lfh="monitor-verbindung" data-zustand={verbindung}>
        {VERBINDUNG_TEXT[verbindung]}
      </span>
      <span
        data-lfh="monitor-datenstand"
        data-veraltet={veraltet ? 'ja' : 'nein'}
        style={{
          fontWeight: veraltet ? 700 : 400,
          color: veraltet ? rollen.alarmText : rollen.text,
          background: veraltet ? rollen.alarmFuellung : 'transparent',
          padding: '4px 12px',
          borderRadius: 6,
        }}
      >
        {standMs > 0
          ? `${veraltet ? 'Veraltet · ' : ''}${datenstandText(standMs, jetzt, { alter: true, offline: ohneNetz, konv: konventionen })}`
          : 'Kein Stand'}
      </span>
      {/* Dieselbe Uhr wie im Kopf (LLH-1750, E5): Serveruhr (LLH-2324) in der Zeitdarstellung. */}
      <span data-lfh="monitor-uhr" style={{ fontFamily: schrift.zahl }}>
        {formatiereUhr(jetzt, uhrArt)}
      </span>
      {aktionen}
    </footer>
  );
}

/**
 * Lagemonitor (LFH-892, Subtask LFH-1026; Spec `lagemonitor`): feste Kachelung ohne Bildlauf bei
 * 1920 × 1080, Karte und Kacheln ohne Bedienung, nur verdichtete Zahlen. Die Statusleiste trägt
 * Einsatz, Gerät, Verbindung und den Datenstand mit Alter; nach 3 s Drücken öffnet sie das
 * Gerätemenü. „Anzeige starten“ fordert Vollbild und Wachhalten an.
 */
dayjs.extend(utc);

/** So viele Programmpunkte trägt die Kachel „Ablauf“, wie der Server liefert (design.md D4). */
const ABLAUF_SICHTBAR = 3;

/** „in 1 h 05 min“, unter einer Minute „in < 1 min“ (dieselben Wörter wie im Überblick). */
function abstandText(zeitpunktAt: string, jetztMs: number): string {
  const minuten = Math.floor((dayjs.utc(zeitpunktAt).valueOf() - jetztMs) / 60_000);
  return relativ(minuten, 'in');
}

/**
 * Die nächsten Programmpunkte der Veranstaltung (LLH-1570, Spec `ablaufplan`): Uhrzeit,
 * Bezeichnung, Abstand, ohne Alarm. Ein verstrichener Punkt fällt mit dem Takt der Monitoruhr
 * heraus, auch zwischen zwei Abrufen; ohne anstehenden Punkt fehlt die Kachel ganz.
 */
function AblaufKachel({
  punkte,
  jetzt,
  weitere = 0,
  nachInhalt = false,
}: {
  punkte: Programmpunkt[];
  jetzt: number;
  /** Höhe nach dem Inhalt statt nach der Zeile: neben dem Livebild wächst die Zeile mit. */
  nachInhalt?: boolean;
  /** Anstehende Punkte, die nicht gezeigt werden (neben dem Livebild, LLH-2109). */
  weitere?: number;
}) {
  const { rollen } = useRollen();
  return (
    <Kachel titel="Ablauf" style={{ flex: nachInhalt ? '1 0 auto' : '1 1 0', minWidth: 0 }}>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
        {punkte.map((p) => (
          // Uhrzeit und Abstand stehen über der Bezeichnung, die die ganze Breite der Kachel hat:
          // neben der Uhrzeit bliebe ihr nach Mitternacht (Uhrzeit mit Datum) und mit breiter
          // Meldungskachel so wenig, dass sie in viele Zeilen bricht und der Karte die Höhe nimmt.
          <li
            key={p.id}
            data-lfh="monitor-ablauf"
            style={{
              display: 'grid',
              gridTemplateColumns: 'max-content minmax(0, 1fr)',
              columnGap: 24,
              alignItems: 'baseline',
              fontSize: grossMass(GROSS_BEZUG.text),
              lineHeight: 1.25,
              minWidth: 0,
            }}
          >
            <span
              style={{
                gridColumn: 1,
                gridRow: 1,
                fontFamily: schrift.zahl,
                fontVariantNumeric: 'tabular-nums',
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              <ZeitAnzeige wert={p.zeitpunkt_at} rolle="kurz" />
            </span>
            {/* Keine Kachel schneidet ihren Inhalt ab: eine lange Bezeichnung bricht um, die
                Karte darüber gibt die Höhe her. */}
            <span
              data-lfh="monitor-ablauf-bezeichnung"
              style={{ gridColumn: '1 / -1', gridRow: 2, minWidth: 0, overflowWrap: 'anywhere' }}
            >
              {p.bezeichnung}
            </span>
            <span
              style={{
                gridColumn: 2,
                gridRow: 1,
                color: rollen.gedaempft,
                whiteSpace: 'nowrap',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {abstandText(p.zeitpunkt_at, jetzt)}
            </span>
          </li>
        ))}
      </ol>
      {weitere > 0 && (
        <span style={{ fontSize: grossMass(GROSS_BEZUG.text), color: rollen.gedaempft }}>
          +{weitere} weitere
        </span>
      )}
    </Kachel>
  );
}

export default function LagemonitorPage() {
  const { geraet } = useAuth();
  const [gestartet, setGestartet] = useState(false);
  const [menueOffen, setMenueOffen] = useState(false);
  const schliesseMenue = useCallback(() => setMenueOffen(false), []);
  if (!geraet) return null;
  return (
    <LagemonitorFlaeche
      einsatzId={geraet.einsatz_id}
      bezeichnung={geraet.bezeichnung}
      gestartet={gestartet}
      onStart={() => setGestartet(true)}
      onMenue={() => setMenueOffen(true)}
    >
      {menueOffen && <Geraetemenue onSchliessen={schliesseMenue} />}
    </LagemonitorFlaeche>
  );
}

/**
 * Die Fläche des Lagemonitors: Kacheln, Karte und Statusleiste aus `situation-monitor`. Der
 * gekoppelte Monitor (`LagemonitorPage`) und die Wand einer Person (LLH-2730,
 * `arbeitsplatz/WandPage.tsx`) zeigen dieselbe Fläche aus derselben Antwort; sie unterscheiden sich
 * nur in der Statusleiste und in dem, was darüber liegt (`children`).
 */
export function LagemonitorFlaeche({
  einsatzId,
  bezeichnung,
  gestartet,
  onStart,
  onMenue,
  aktionen,
  children,
}: {
  einsatzId: number;
  bezeichnung: string;
  /** „Anzeige starten“ ist gedrückt (oder entfällt, wie an der Wand): Bildschirm bleibt an. */
  gestartet: boolean;
  /** Ohne: kein Knopf „Anzeige starten“. */
  onStart?: () => void;
  onMenue?: () => void;
  aktionen?: ReactNode;
  children?: ReactNode;
}) {
  const { rollen } = useRollen();
  // Bildschirm bleibt an (Spec `lagemonitor`): nach „Anzeige starten“; ohne `navigator.wakeLock`
  // steht der Hinweis zum Bildschirmschoner.
  const wach = useBildschirmWach(gestartet);
  // Monitoruhr nach der Serveruhr (LLH-2324), wie die Kopfzeilenuhr.
  const jetzt = useUhr(10_000).valueOf();
  const versatz = useServeruhrVersatz();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: einsatzId > 0,
    // Ohne Kopf keine Übungsmarke: bis er da ist, nachfragen (LLH-1725, wie die Gerätehülle).
    refetchInterval: (q) => (q.state.data ? false : EINSATZKOPF_REFETCH_MS),
  });
  const lageQuery = useQuery({
    queryKey: einsatzKeys.lagemonitor(einsatzId),
    queryFn: () => ladeLagemonitor(einsatzId),
    enabled: einsatzId > 0,
    refetchInterval: ABRUF_TAKT_MS,
    refetchIntervalInBackground: true,
  });
  const einsatz = einsatzQuery.data;
  const lage = lageQuery.data;
  // Ohne Netz angehalten lädt nichts (LLH-2376): „wird geladen“ stünde dort bis zum nächsten Netz.
  const lageNichtGeladen = isNichtGeladen(lageQuery);
  // Für die Alarmzeile zählt jeder Abruf, der nicht durchkam: keine Ruhe aus altem Stand.
  const lageNichtAktuell = lageNichtGeladen || isStandVeraltet(lageQuery);
  const aus = ausgeblendeteKacheln(lage);
  // Ohne Lagebild steht rechts der Hinweis „wird geladen“; ohne Kachel dort nimmt links alles.
  const rechts = lage == null || hasRechteSpalte(aus);
  // Solange eine Kachel ausgeblendet ist, gibt es keinen Stand: sonst wäre die erste Zahl nach
  // dem Wiedereinblenden ein „Anstieg“ von der 0, die der Server ausgeblendet liefert (LLH-2072).
  const sofortNeu = useAnstieg(aus.has('meldungen') ? undefined : lage?.sofortmeldungen_offen);
  const sk1Neu = useAnstieg(aus.has('betroffene') ? undefined : lage?.betroffene.sk1);
  const ablauf = anstehendeProgrammpunkte(lage?.programm ?? [], dayjs(jetzt), ABLAUF_SICHTBAR);
  // Livebild der Drohne (LLH-2109): nur mit Block `drohne`, also bei eingeschaltetem Schalter.
  const drohne = lage?.drohne;
  const { konventionen } = useAnzeigeKonventionen();
  const drohnenStandMs = drohne ? dayjs.utc(drohne.stand_at).valueOf() : 0;
  const nebenspalte = !aus.has('meldungen') || ablauf.length > 0;
  const livebildFlex = nebenspalte ? `0 0 ${LIVEBILD_BREITE_PX}px` : '1 1 0';

  const einsatzort =
    einsatz?.einsatzort_lat != null && einsatz?.einsatzort_lon != null
      ? { lat: einsatz.einsatzort_lat, lon: einsatz.einsatzort_lon }
      : null;

  return (
    <div
      className="lagemonitor"
      style={
        {
          height: '100dvh',
          overflow: 'hidden',
          display: 'grid',
          gridTemplateRows: 'minmax(0, 1fr) auto auto',
          background: rollen.grund,
          color: rollen.text,
          // Die Großbild-Skala (`components/grossbild/grossMass.ts`) fest auf ein Pixel je
          // Bezugspixel: der Monitor ist für 1920 × 1080 gekachelt, seine Abstände stehen in
          // Pixeln, und unter 72 bzw. 28 px darf nichts schrumpfen (`geraet/AGENTS.md`).
          '--lfh-gross-einheit': '1px',
        } as CSSProperties
      }
    >
      <main
        style={{
          display: 'grid',
          gridTemplateColumns: rechts ? 'minmax(0, 3fr) minmax(0, 2fr)' : 'minmax(0, 1fr)',
          gap: 16,
          padding: 16,
          minHeight: 0,
          // Keine Bedienung der Kacheln: Tippen und Ziehen bleiben wirkungslos.
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: 0 }}>
          {/* Alarmzeile „Handlungsbedarf“ (LLH-1743, Spec `lagemonitor`, „Alarmzeile ohne
            Personenbezug“): dieselben Arten, Folge und Wörter wie in Überblick und Lagebild, aus
            dem Block `alarm` der Serverantwort; 28 px, ohne Bedienung. Sie steht über der Karte,
            nicht über die volle Breite: rechts behalten Betroffene, Kräfte und UHS ihre Höhe
            (entschieden 16.11.2026). Den Ausfall zählt der Server nach (LLH-1929). */}
          <KachelGrenze titel="Handlungsbedarf" form="gross" neuversuch={lageQuery.dataUpdatedAt}>
            <AlarmZeile
              daten={buildAlarmZeile(alarmAusMonitor(lage, lageNichtAktuell), dayjs(jetzt))}
              groesse="gross"
            />
          </KachelGrenze>
          <KachelGrenze
            titel="Lagekarte"
            form="gross"
            neuversuch={lageQuery.dataUpdatedAt}
            ersatzStil={{ flex: '1 1 0' }}
          >
            <Kachel titel="Lagekarte" style={{ flex: '1 1 0' }}>
              <div style={{ flex: '1 1 0', minHeight: 0 }}>
                <LagemonitorKarte
                  einsatzort={einsatzort}
                  uhs={lage?.uhs ?? []}
                  zonen={lage?.zonen}
                  abschnitte={lage?.abschnitte}
                  zeichen={lage?.zeichen ?? undefined}
                />
              </div>
              <KarteOhneZeile />
            </Kachel>
          </KachelGrenze>
          {drohne ? (
            // Livebild der Drohne (LLH-2109, Entwurf `docs/design/2026-11-25-lagemonitor-livebild/`):
            // eine Zeile von mindestens 440 px unter der Karte, links das Bild in 16 : 9, rechts
            // daneben Meldungen über dem nächsten Programmpunkt; fehlen beide, nimmt das Livebild
            // die Zeile allein.
            <div style={{ display: 'flex', gap: 16, minHeight: LIVEBILD_ZEILE_PX, minWidth: 0 }}>
              <KachelGrenze
                titel="Livebild"
                form="gross"
                neuversuch={lageQuery.dataUpdatedAt}
                ersatzStil={{ flex: livebildFlex }}
              >
                <Kachel
                  titel="Livebild"
                  zusatz={datenstandText(drohnenStandMs, jetzt, { konv: konventionen })}
                  zusatzVeraltet={istVeraltet(drohnenStandMs, jetzt)}
                  style={{ flex: livebildFlex }}
                >
                  <LagemonitorLivebild einsatzId={einsatzId} videoKey={drohne.videos[0] ?? null} />
                </Kachel>
              </KachelGrenze>
              {nebenspalte && (
                <div
                  data-lfh="livebild-nebenspalte"
                  style={{
                    flex: '1 1 0',
                    minWidth: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                  }}
                >
                  {!aus.has('meldungen') && (
                    <KachelGrenze
                      titel="Meldungen"
                      form="gross"
                      neuversuch={lageQuery.dataUpdatedAt}
                      ersatzStil={{ flex: ablauf.length === 0 ? '1 1 0' : '0 0 auto' }}
                    >
                      <MeldungenKachel
                        offen={lage?.sofortmeldungen_offen}
                        neu={sofortNeu}
                        allein={ablauf.length === 0}
                      />
                    </KachelGrenze>
                  )}
                  {ablauf.length > 0 && (
                    <KachelGrenze
                      titel="Ablauf"
                      form="gross"
                      neuversuch={lageQuery.dataUpdatedAt}
                      ersatzStil={{ flex: '1 1 0', minWidth: 0 }}
                    >
                      <AblaufKachel
                        punkte={ablauf.slice(0, 1)}
                        jetzt={jetzt}
                        weitere={ablauf.length - 1}
                        nachInhalt
                      />
                    </KachelGrenze>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Meldungen und Ablauf teilen die untere Zeile; ohne anstehenden Programmpunkt nimmt
               „Meldungen“ sie allein (LLH-1570, design.md D4). Ohne Meldungen (Modul
               ausgeblendet, LLH-2072) nimmt „Ablauf“ die Zeile allein; fehlen beide, entfällt
               sie, und die Karte wird höher. */
            nebenspalte && (
              <div style={{ display: 'flex', gap: 16, minWidth: 0 }}>
                {!aus.has('meldungen') && (
                  <KachelGrenze
                    titel="Meldungen"
                    form="gross"
                    neuversuch={lageQuery.dataUpdatedAt}
                    ersatzStil={{ flex: ablauf.length === 0 ? '1 1 0' : '0 0 auto' }}
                  >
                    <MeldungenKachel
                      offen={lage?.sofortmeldungen_offen}
                      neu={sofortNeu}
                      allein={ablauf.length === 0}
                    />
                  </KachelGrenze>
                )}
                {ablauf.length > 0 && (
                  <KachelGrenze
                    titel="Ablauf"
                    form="gross"
                    neuversuch={lageQuery.dataUpdatedAt}
                    ersatzStil={{ flex: '1 1 0', minWidth: 0 }}
                  >
                    <AblaufKachel punkte={ablauf} jetzt={jetzt} />
                  </KachelGrenze>
                )}
              </div>
            )
          )}
        </div>
        {rechts && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: 0 }}>
            {lage ? (
              <Kacheln lage={lage} aus={aus} sk1Neu={sk1Neu} neuversuch={lageQuery.dataUpdatedAt} />
            ) : (
              <Kachel titel="Lagebild">
                <span style={{ fontSize: grossMass(GROSS_BEZUG.text) }}>
                  {lageNichtGeladen ? 'Lagebild nicht erreichbar' : 'Lagebild wird geladen …'}
                </span>
              </Kachel>
            )}
          </div>
        )}
      </main>
      {wach === 'nicht-unterstuetzt' && (
        <div
          role="note"
          data-lfh="monitor-wach-hinweis"
          style={{
            fontSize: grossMass(GROSS_BEZUG.text),
            padding: '8px 24px',
            background: rollen.achtungFuellung,
            color: rollen.text,
          }}
        >
          Dieser Browser kann den Bildschirm nicht wach halten: bitte den Bildschirmschoner am Gerät
          abschalten.
        </div>
      )}
      <Statusleiste
        bezeichnung={bezeichnung}
        einsatz={einsatz}
        einsatzUnbekannt={isNichtGeladen(einsatzQuery) && !einsatz}
        einsatzName={einsatz?.bezeichnung}
        standMs={aufServeruhr(lageQuery.dataUpdatedAt, versatz)}
        jetzt={jetzt}
        onMenue={onMenue}
        aktionen={aktionen}
      />
      {!gestartet && onStart && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            background: 'rgba(0,0,0,0.5)',
            zIndex: 5,
          }}
        >
          <button
            type="button"
            onClick={() => {
              void document.documentElement.requestFullscreen?.().catch(() => undefined);
              onStart();
            }}
            style={{
              fontSize: grossMass(GROSS_BEZUG.titel),
              minHeight: 96,
              padding: '16px 48px',
              borderRadius: 12,
              border: 'none',
              background: rollen.marke,
              color: rollen.grund,
              cursor: 'pointer',
            }}
          >
            Anzeige starten
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
