/**
 * Die Pegel-Kennzahl — reine Ableitung aus der Liste der maßgeblichen Pegel, für das
 * Kennzahlenband des Lage-Dashboards und die Warnstufen-Kennzahl des Überblicks (deshalb
 * außerhalb beider Seitenverzeichnisse). Leitpegel ist der ERSTE (Backend liefert sortiert).
 *
 * Festlegungen, jede in `pegelKennzahl.test.ts` gepinnt:
 *
 *  - **Meter, zwei Nachkommastellen, deutsches Komma** („6,84"), auch unter
 *    `einheiten: 'imperial'`: ein amtlicher Messwert in Fuß wäre mit keiner Hochwassermeldung
 *    vergleichbar.
 *  - **Trend auf ganze cm/h**, Richtung als WORT (WCAG 1.4.1): „steigend +9 cm/h",
 *    „fallend −3 cm/h" (U+2212), „gleichbleibend" bei |Trend| < 1, „Trend unbekannt".
 *  - **Datenstand** „Stand 1405" in der Anzeigezone, an anderem Tag mit Tag davor („212350“):
 *    die Rolle „kurz“ des Formatkerns gegen `jetzt` (LLH-1061).
 *    `zeitpunkt` ist RFC 3339 MIT Versatz: das Alter rechnet `Date.parse`, NICHT
 *    `wireAlsEpoche` (die hängt ein `Z` an und liefert `NaN`).
 *  - **Älter als 60 min → „veraltet"** plus Ton `achtung`: die Quelle misst im 15-min-Raster,
 *    eine Stunde ohne Messung heißt, der Abruf scheitert.
 *  - **Ausfall**: „—", „Stand unbekannt", Ton `achtung`.
 *  - **Keiner festgelegt**: „—", „kein Pegel festgelegt", Ton `neutral` (offene Einrichtung).
 *  - **Mehrere**: Zusatz „+n weitere".
 *  - **Prognose**: ein noch offener erwarteter Höchststand steht als „Prognose 7,10 m bis
 *    1800" hinter dem Datenstand, auch bei Ausfall. Eine abgelaufene fällt weg (vorbei ist
 *    nicht „überfällig"). Ohne Prognose ist die Notiz byte-gleich zur Fassung ohne sie.
 */
import type { PegelAnzeige, PegelPrognose } from '../api/types';
import { DEFAULT_KONVENTIONEN, type AnzeigeKonventionen } from '../anzeige/format';
import { zeitKurz } from '../anzeige/zeitDarstellung';

/** Ab diesem Alter ist eine Messung „veraltet". */
const PEGEL_VERALTET_MS = 60 * 60_000;

export const KEIN_PEGEL = 'kein Pegel festgelegt';
export const PEGEL_STAND_UNBEKANNT = 'Stand unbekannt';

/** Der Server läuft ohne Internet (LLH-2680): keine Messung, und das ist kein Ausfall. */
export const PEGEL_ABGESCHALTET = 'Auf diesem Server abgeschaltet';
const TREND_UNBEKANNT = 'Trend unbekannt';
export const VERALTET = 'veraltet';

/** Echtes Minuszeichen (U+2212) — der Bindestrich ist kein Rechenzeichen. */
const MINUS = '−';

const METER = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
});

/** Wasserstand in cm → Meter mit zwei Nachkommastellen („684" → „6,84"). Rein. */
export function wasserstandMeter(cm: number): string {
  const text = METER.format(cm / 100);
  // `-0,00` gibt es nicht; ein negativer Pegelstand trägt das echte Minuszeichen.
  if (/^-0,00$/.test(text)) return '0,00';
  return text.replace(/^-/, MINUS);
}

export type TrendRichtung = 'steigend' | 'fallend' | 'gleichbleibend';

/** Richtung aus dem Trend in cm/h; `null` ohne Trend. |t| < 1 ist gleichbleibend. Rein. */
export function trendRichtung(t: number | null | undefined): TrendRichtung | null {
  if (t == null || !Number.isFinite(t)) return null;
  if (Math.abs(t) < 1) return 'gleichbleibend';
  return t > 0 ? 'steigend' : 'fallend';
}

/** „steigend +9 cm/h" · „fallend −3 cm/h" · „gleichbleibend" · „Trend unbekannt". Rein. */
export function trendText(t: number | null | undefined): string {
  const richtung = trendRichtung(t);
  if (richtung == null) return TREND_UNBEKANNT;
  if (richtung === 'gleichbleibend') return richtung;
  const betrag = Math.round(Math.abs(t as number));
  return `${richtung} ${richtung === 'steigend' ? '+' : MINUS}${betrag} cm/h`;
}

/**
 * Zeit des Datenstands in der Rolle „kurz“: am selben Tag wie `jetzt` die Uhrzeit (`1405`), sonst
 * mit Tag (`212350`). Gegen `jetzt` statt gegen die Maschinenuhr, damit die reine Funktion
 * pinnbar bleibt. Rein.
 */
export function standZeit(
  zeitpunkt: string,
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
): string {
  return zeitKurz(zeitpunkt, konv, jetzt);
}

/** Messzeitpunkt (RFC 3339 mit Versatz) als Epoche; `NaN` bei Unlesbarem. Rein. */
export function messEpoche(zeitpunkt: string): number {
  return Date.parse(zeitpunkt);
}

/** Wire-Zeit der Prognose (UTC ohne Zonenkennung, `YYYY-MM-DD HH:MM:SS`) als Epoche; `NaN`
 *  bei Unlesbarem. Rein. */
function prognoseEpoche(zeitpunkt: string): number {
  return Date.parse(`${zeitpunkt.trim().replace(' ', 'T')}Z`);
}

/** Ist die Prognose noch offen (Zeitpunkt nach `jetzt`)? Unlesbar zählt als abgelaufen. Rein. */
export function prognoseOffen(p: PegelPrognose, jetzt: number): boolean {
  const t = prognoseEpoche(p.zeitpunkt);
  return Number.isFinite(t) && t > jetzt;
}

/** „Prognose 7,10 m bis 18:00" — an anderem Tag mit Tag davor. Rein. */
export function prognoseText(
  p: PegelPrognose,
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
): string {
  return `Prognose ${wasserstandMeter(p.hoechststand_cm)} m bis ${standZeit(p.zeitpunkt, jetzt, konv)}`;
}

/** Prognose-Teil der Notiz, nur solange sie offen ist. */
function prognoseTeil(leit: PegelAnzeige, jetzt: number, konv: AnzeigeKonventionen): string[] {
  const p = leit.prognose;
  return p && prognoseOffen(p, jetzt) ? [prognoseText(p, jetzt, konv)] : [];
}

/** Der Fall, den die Kennzahl zeigt — für Aufrufer, die daran ein Ziel oder einen Ton hängen. */
type PegelFall = 'messung' | 'ausfall' | 'keiner';

interface PegelKennzahl {
  fall: PegelFall;
  wert: string;
  einheit?: string;
  notiz: string;
  ton: 'neutral' | 'achtung';
  /** Nur im Fall `messung`: älter als {@link PEGEL_VERALTET_MS}. */
  veraltet: boolean;
}

interface Leitmessung {
  meter: string;
  trend: number | null | undefined;
  veraltet: boolean;
  zeitpunkt: string;
}

/** Leitpegel und seine brauchbare Messung (unlesbarer Zeitpunkt zählt als Ausfall). */
function leitmessung(leit: PegelAnzeige, jetzt: number): Leitmessung | null {
  const m = leit.messung;
  if (!m) return null;
  const epoche = messEpoche(m.zeitpunkt);
  if (!Number.isFinite(epoche) || !Number.isFinite(m.wasserstand_cm)) return null;
  return {
    meter: wasserstandMeter(m.wasserstand_cm),
    trend: m.trend_cm_pro_h,
    veraltet: jetzt - epoche > PEGEL_VERALTET_MS,
    zeitpunkt: m.zeitpunkt,
  };
}

/**
 * Eine Station für sich (Modulseite „Wetter & Pegel“): dieselben Regeln wie die Kennzahl, je
 * Pegel statt nur für den Leitpegel. Die Kennzahl baut darauf auf, damit die Schwellen an einer
 * Stelle stehen.
 */
interface PegelZeile {
  fall: Exclude<PegelFall, 'keiner'>;
  name: string;
  gewaesser: string | null;
  wert: string;
  /** Nur im Fall `messung`. */
  einheit?: 'm';
  /** „steigend +9 cm/h" …; `null` bei Ausfall (dort gibt es keinen Trend, nicht „unbekannt"). */
  trend: string | null;
  richtung: TrendRichtung | null;
  /** „Stand 14:05" bzw. bei Ausfall „Stand unbekannt". */
  stand: string;
  veraltet: boolean;
  ton: 'neutral' | 'achtung';
  /** „Prognose 7,10 m bis 18:00", solange sie offen ist, sonst `null`. */
  prognose: string | null;
}

/** Ableitung für EINE Station. Rein. */
export function pegelZeile(
  p: PegelAnzeige,
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
): PegelZeile {
  const kopf = {
    name: p.name,
    gewaesser: p.gewaesser?.trim() || null,
    prognose: prognoseTeil(p, jetzt, konv)[0] ?? null,
  };
  const m = leitmessung(p, jetzt);
  if (!m && p.abgeschaltet) {
    // Ohne Internet (LLH-2680): wie ein Ausfall ohne Wert, aber ohne Achtung.
    return {
      ...kopf,
      fall: 'ausfall',
      wert: '—',
      trend: null,
      richtung: null,
      stand: PEGEL_ABGESCHALTET,
      veraltet: false,
      ton: 'neutral',
    };
  }
  if (!m) {
    return {
      ...kopf,
      fall: 'ausfall',
      wert: '—',
      trend: null,
      richtung: null,
      stand: PEGEL_STAND_UNBEKANNT,
      veraltet: false,
      ton: 'achtung',
    };
  }
  return {
    ...kopf,
    fall: 'messung',
    wert: m.meter,
    einheit: 'm',
    trend: trendText(m.trend),
    richtung: trendRichtung(m.trend),
    stand: `Stand ${standZeit(m.zeitpunkt, jetzt, konv)}`,
    veraltet: m.veraltet,
    ton: m.veraltet ? 'achtung' : 'neutral',
  };
}

/** Kennzahl für das Band des Lage-Dashboards. `pegel` in Reihenfolge, erster = Leitpegel. Rein. */
export function pegelKennzahl(
  pegel: readonly PegelAnzeige[],
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
): PegelKennzahl {
  const leit = pegel[0];
  if (!leit) {
    return { fall: 'keiner', wert: '—', notiz: KEIN_PEGEL, ton: 'neutral', veraltet: false };
  }
  const z = pegelZeile(leit, jetzt, konv);
  const ort = z.gewaesser ?? z.name;
  const weitere = pegel.length > 1 ? [`+${pegel.length - 1} weitere`] : [];
  const prognose = z.prognose ? [z.prognose] : [];
  if (z.fall === 'ausfall') {
    return {
      fall: 'ausfall',
      wert: z.wert,
      notiz: [ort, z.stand, ...prognose, ...weitere].join(' · '),
      ton: z.ton,
      veraltet: false,
    };
  }
  return {
    fall: 'messung',
    wert: z.wert,
    einheit: z.einheit,
    notiz: [
      ort,
      z.trend ?? TREND_UNBEKANNT,
      z.stand,
      ...(z.veraltet ? [VERALTET] : []),
      ...prognose,
      ...weitere,
    ].join(' · '),
    ton: z.ton,
    veraltet: z.veraltet,
  };
}

/**
 * Breiteste Form der kurzen Notiz (Ziffern als `0` wie bei `metaPlatzhalter`): zweistellige Meter
 * und das längste Trendwort. Der Überblick hält ihren Platz im Seitenkopf, solange der Pegel lädt
 * (LLH-2085), und danach (LLH-2684): Eine Notiz, die schmaler oder breiter ankam als der frühere
 * Platzhalter „Pegel 0,00 m steigend“, ließ den Kopf an der Umbruchkante springen („veraltet“ und
 * „fallend“ zogen ihn zusammen, „gleichbleibend“ und „Stand unbekannt“ brachen ihn um). Jede Form
 * von {@link pegelNotizKurz} ist höchstens so lang, gemessen in `e2e/pegel-pruefliste.spec.ts`.
 */
export const PEGEL_NOTIZ_RESERVE = 'Pegel 00,00 m gleichbleibend';

/**
 * Kurze Notiz für die Warnstufen-Kennzahl des Überblicks: „Pegel 6,84 m steigend". Ohne Pegel
 * `null`, bei Ausfall „Pegel: Stand unbekannt". Das Wort „veraltet" ist hier der einzige Kanal,
 * weil die Kennzahl der Warnstufe gehört.
 *
 * Veraltet steht es an der Stelle des Trends („Pegel 6,84 m veraltet", LLH-2102): Der Trend
 * einer Messung von vor über einer Stunde sagt nichts über jetzt, und die Notiz bleibt so nie
 * breiter als {@link PEGEL_NOTIZ_RESERVE}. Mit angehängtem „· veraltet" brach der Kopf bei
 * 768 px beim Eintreffen um. Trend und Stand des veralteten Pegels zeigen Lagebild und „Wetter &
 * Pegel". Rein.
 */
export function pegelNotizKurz(pegel: readonly PegelAnzeige[], jetzt: number): string | null {
  const leit = pegel[0];
  if (!leit) return null;
  const m = leitmessung(leit, jetzt);
  if (!m) return `Pegel: ${leit.abgeschaltet ? 'abgeschaltet' : PEGEL_STAND_UNBEKANNT}`;
  const zusatz = m.veraltet ? VERALTET : trendRichtung(m.trend);
  return `Pegel ${m.meter} m${zusatz ? ` ${zusatz}` : ''}`;
}
