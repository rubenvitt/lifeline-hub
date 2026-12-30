import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { uebungszeit } from '../../anzeige/dauer';
import type { Einsatzart, UebungAnzeige } from '../../api/types';
import { isUebung } from '../../einsatz/einsatzart';
import { uebungszeitJetzt } from '../../einsatz/uebungUhr';
import type { Farbrollen } from '../../theme/tokens';
import { grossMass } from '../grossbild/grossMass';
import { RAHMEN_EBENE, RAHMEN_RANG, useRahmenObenStapel } from '../rahmenOben';
import { monoStil, schriftStil, useRollen } from './rollenwerte';

/**
 * Übungsmarke (LLH-1725, Spec `uebungsmarke`; `frontend/AGENTS.md`, Rahmen, „Übung“): der EINE
 * Baustein, an dem man eine Übung erkennt, ohne den Namen zu lesen. Zwei Formen:
 *
 * - {@link UebungsMarke}: kompakter Chip vor einem Einsatznamen (Kopf, Liste, Wechsler,
 *   Lagemonitor).
 * - {@link UebungsBand}: Band über die volle Breite unter dem Kopf (Einsatzrahmen, Gerätehülle),
 *   schräg schraffiert, klebt in jeder Breite.
 *
 * Beide entscheiden selbst über {@link isUebung} und rendern sonst nichts, auch keinen
 * Platzhalter: Aufrufer reichen den Einsatz durch und prüfen nicht. Das Wort steht immer dabei
 * (WCAG 1.4.1); die Farbe allein zeigt nichts an. Erkennbar an Form und Wort, nicht am Farbton allein
 * (Violett tragen auch ETB-Entscheidung und Abschnittsflächen der Lagekarte).
 * Still: kein Ton, kein Blinken (`geraet/AGENTS.md`).
 */

type MitArt =
  { einsatzart?: Einsatzart | null; exercise?: UebungAnzeige | null } | null | undefined;

/** Das Wort; Versalien per CSS, im DOM „Übung“, damit Vorleser es nicht buchstabieren. */
const WORT = 'Übung';

/**
 * Größen der Marke: Kopf, Liste und Wechsler `klein`; der Lagemonitor liest aus Metern. `grossbild`
 * ist die Monitorgröße als mitwachsende Länge (LLH-1747, `components/grossbild/grossMass.ts`).
 */
const MARKE_SCHRIFT = { klein: 11, monitor: 28, grossbild: 28 } as const;

/** Länge einer Markengröße: im Großbild mit dem Fenster, sonst feste Pixel. */
function markenMass(groesse: keyof typeof MARKE_SCHRIFT, px: number): number | string {
  return groesse === 'grossbild' ? grossMass(px) : px;
}

function wortStil(rollen: Pick<Farbrollen, 'uebungText'>, groesse: number | string): CSSProperties {
  return {
    ...schriftStil('augenbraue'),
    // Kennzeichnung, kein Etikett: ÜBUNG steht auch im neuen Einsatzrahmen groß (dort ungesperrt).
    textTransform: 'uppercase',
    fontSize: groesse,
    fontWeight: 700,
    lineHeight: 1.2,
    color: rollen.uebungText,
    whiteSpace: 'nowrap',
  };
}

export function UebungsMarke({
  einsatz,
  groesse = 'klein',
  style,
}: {
  einsatz: MitArt;
  groesse?: keyof typeof MARKE_SCHRIFT;
  style?: CSSProperties;
}) {
  const { rollen } = useRollen();
  if (!isUebung(einsatz)) return null;
  const px = MARKE_SCHRIFT[groesse];
  return (
    <span
      data-lfh="uebung-marke"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexShrink: 0,
        paddingBlock: markenMass(groesse, Math.round(px * 0.2)),
        paddingInline: markenMass(groesse, Math.round(px * 0.5)),
        background: rollen.uebungFuellung,
        // Kante gegen dunkle Flächen; gegen helle trägt die Füllung den Umriss (D2).
        boxShadow: `inset 0 0 0 1px ${rollen.uebungKante}`,
        ...style,
      }}
    >
      <span style={wortStil(rollen, markenMass(groesse, px))}>{WORT}</span>
    </span>
  );
}

/** Hinweis, wenn der Einsatzkopf fehlt; auch die Statusleiste des Lagemonitors nennt ihn so. */
export const UNBEKANNT = 'Einsatzart nicht geladen';

/** Takt, in dem eine Hülle ohne Einsatzkopf ihn erneut lädt (Gerät, Lagemonitor). */
export const EINSATZKOPF_REFETCH_MS = 30_000;

/**
 * Höhe des flachen Bands in jeder Dichte. Am Handy Wort und beide Kanten, sonst nichts: Mehr nähme der
 * Seite quer mit Handschuh und Alarm ihre zwei Fünftel.
 */
const BAND_FLACH = { handy: 18, breit: 24 } as const;

/** Schriftgröße des Worts im Band: eine Stufe über dem Lauftext, damit es aus dem Augenwinkel trägt. */
const BAND_SCHRIFT = 13;

/**
 * `klebend` (Vorgabe): das Band klebt im Dokument-Scroll unter den übrigen Rahmenquellen und meldet
 * seine Höhe (Einsatzrahmen, D4). `false` in einer Hülle fester Höhe, die nur innen rollt
 * (Gerätehülle, D7): dort steht es im Fluss, und eine gemeldete Höhe versetzte stehende
 * Tabellenköpfe im inneren Scrollbereich.
 *
 * `flach`: in jeder Dichte gleich niedrig, am Handy noch etwas niedriger. Der neue Einsatzrahmen lässt
 * der Seite auch mit Handschuh drei Viertel der Höhe, mit Alarm zwei Drittel (`lebenslinie/AGENTS.md`).
 *
 * `regie` (LLH-2717): Pfad der Seite „Regie“; dann steht hinter der Uhr der Link „Regie“. Nur für
 * die, die die Übung leiten, und nie an einem Gerät (dort leitet niemand die Übung).
 *
 * `ohneTrenner`: der Abstand trennt statt des Mittelpunkts (neuer Einsatzrahmen).
 *
 * `unbekannt`: der Einsatzkopf ließ sich nicht laden (Gerätehülle, Server startet neu). Dann steht
 * statt nichts ein neutraler Hinweis „Einsatzart nicht geladen“, denn ohne ihn sähe eine Übung
 * still aus wie ein Realeinsatz (Review vor dem PR, LLH-1725). Liegt die Art vor, zählt nur sie.
 */
export function UebungsBand({
  einsatz,
  klebend = true,
  flach,
  ohneTrenner = false,
  unbekannt = false,
  regie,
}: {
  einsatz: MitArt;
  klebend?: boolean;
  flach?: keyof typeof BAND_FLACH;
  ohneTrenner?: boolean;
  unbekannt?: boolean;
  regie?: string;
}) {
  const aktiv = isUebung(einsatz);
  const { token, rollen } = useRollen();
  // Die Quelle meldet sich nur bei einer klebenden Übung; sonst bleibt die Summe, wie sie war.
  const { ref, oben } = useRahmenObenStapel<HTMLDivElement>(
    aktiv && klebend,
    RAHMEN_RANG.uebungsband,
  );
  if (!aktiv && unbekannt && !einsatz?.einsatzart) {
    return (
      <div
        data-lfh="uebung-unbekannt"
        style={{
          flexShrink: 0,
          paddingBlock: token.paddingXS,
          paddingInline: 'var(--lfh-seiten-polsterung)',
          textAlign: 'center',
          background: rollen.flaeche3,
          borderBlockEnd: `1px solid ${rollen.linie}`,
          color: rollen.text2,
          fontSize: BAND_SCHRIFT,
        }}
      >
        {UNBEKANNT}
      </div>
    );
  }
  if (!aktiv) return null;
  return (
    <div
      ref={ref}
      data-lfh="uebung-band"
      // Kein `role`: das Band ist Kennzeichnung, keine Meldung; Vorleser lesen das Wort im Fluss.
      style={{
        ...(klebend ? { position: 'sticky' as const, top: oben, zIndex: RAHMEN_EBENE } : {}),
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.75em',
        ...(flach
          ? { boxSizing: 'border-box' as const, height: BAND_FLACH[flach] }
          : { paddingBlock: token.paddingXS }),
        paddingInline: 'var(--lfh-seiten-polsterung)',
        background: `repeating-linear-gradient(135deg, ${rollen.uebungFuellung} 0 12px, ${rollen.uebungSchraffur} 12px 24px)`,
        borderBlock: `1px solid ${rollen.uebungKante}`,
      }}
    >
      <span style={wortStil(rollen, BAND_SCHRIFT)}>{WORT}</span>
      {einsatz?.exercise && <UebungsUhr uebung={einsatz.exercise} ohneTrenner={ohneTrenner} />}
      {regie && (
        <>
          {!ohneTrenner && <Trenner farbe={rollen.uebungText} />}
          <Link
            data-lfh="uebung-band-regie"
            to={regie}
            style={{ ...schriftStil('textKlein'), color: rollen.uebungText }}
          >
            Regie
          </Link>
        </>
      )}
    </div>
  );
}

/** Trennpunkt zwischen Wort, Übungszeit und Zustand. */
function Trenner({ farbe }: { farbe: string }) {
  return (
    <span aria-hidden style={{ color: farbe }}>
      ·
    </span>
  );
}

/**
 * Übungsuhr (LLH-2715) hinter dem Wort: läuft „· T+12:34“, angehalten „· T+12:34 · angehalten“;
 * vorbereitet und beendet nichts. Die Zeit in Mono, das Wort in der Textschrift. Im Band in
 * dessen Größe und Farbe; `erbt` (Statusleiste des Lagemonitors) übernimmt Größe und Farbe der
 * Umgebung.
 */
export function UebungsUhr({
  uebung,
  erbt = false,
  ohneTrenner = false,
}: {
  uebung: UebungAnzeige;
  erbt?: boolean;
  ohneTrenner?: boolean;
}) {
  const gestalt = { erbt, ohneTrenner };
  if (uebung.state === 'laeuft') return <LaufendeUebungsUhr uebung={uebung} {...gestalt} />;
  if (uebung.state === 'pausiert')
    return <UhrText ms={uebung.exercise_time_ms} {...gestalt} angehalten />;
  return null;
}

/** Tickt sekündlich nach der Serveruhr; nur solange die Übung läuft. */
function LaufendeUebungsUhr({
  uebung,
  ...gestalt
}: {
  uebung: UebungAnzeige;
  erbt: boolean;
  ohneTrenner: boolean;
}) {
  const jetzt = useUhr(1000);
  return <UhrText ms={uebungszeitJetzt(uebung, jetzt.valueOf())} {...gestalt} />;
}

function UhrText({
  ms,
  erbt,
  ohneTrenner,
  angehalten = false,
}: {
  ms: number;
  erbt: boolean;
  ohneTrenner: boolean;
  angehalten?: boolean;
}) {
  const { rollen } = useRollen();
  const farbe = erbt ? 'inherit' : rollen.uebungText;
  const zahl = erbt
    ? { fontFamily: monoStil('mono').fontFamily, fontVariantNumeric: 'tabular-nums' as const }
    : monoStil('mono', 500);
  const wort = erbt ? {} : schriftStil('text');
  return (
    <>
      {!ohneTrenner && <Trenner farbe={farbe} />}
      <span data-lfh="uebung-uhr" style={{ ...zahl, color: farbe }}>
        {uebungszeit(ms)}
      </span>
      {angehalten && (
        <>
          {!ohneTrenner && <Trenner farbe={farbe} />}
          <span style={{ ...wort, color: farbe }}>angehalten</span>
        </>
      )}
    </>
  );
}
