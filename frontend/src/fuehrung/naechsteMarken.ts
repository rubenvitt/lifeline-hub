/**
 * Die nächsten Marken eines Einsatzes: anstehende Fristen und Termine aus mehreren Quellen, für den
 * Überblick und die Zeitlinie des Rahmens (`lebenslinie/rahmen/Zeitlinie.tsx`). Rein, die Uhr kommt
 * als `jetzt` herein. Abfragen: `useNaechsteMarken.ts`.
 *
 * Zeit: jeder Wire-String ist UTC ohne Zonenkennung, gelesen nur über {@link zeitpunkt}.
 */
import dayjs, { type Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { abloesungsMarken } from '../abloesung/einstufung';
import { relativ } from '../anzeige/dauer';
import type {
  Abloesung,
  Auftrag,
  Erinnerung,
  PegelAnzeige,
  Programmpunkt,
  WetterWarnstufe,
} from '../api/types';
import { ERINNERUNG_FAELLIG, erinnerungZustand } from '../erinnerung/erinnerungZustand';
import { lagebesprechungUeberfaellig } from '../lagebesprechung/lagebesprechungZustand';
import { prognoseOffen, wasserstandMeter } from '../pegel/pegelKennzahl';
import {
  abloesungPfad,
  auftraegePfad,
  einsatzdatenPfad,
  erinnerungenPfad,
  lagebesprechungPfad,
  meldungenPfad,
  pegelZielPfad,
  wetterPegelPfad,
} from '../routing/deeplinks';
import { istUnwetter, paarSchluessel, unwetterMarkenText } from '../wetter/unwetter';

dayjs.extend(utc);

/** Ab hier gilt eine Marke als knapp (Ton `achtung`). */
const KNAPP_MINUTEN = 30;
/** Wie viele Marken das Seitenfeld trägt; der Rest wird gezählt, nicht verschwiegen. */
const MARKEN_MAX = 6;

/** Wire-Zeit (UTC ohne Zone) → Zeitpunkt; `null` bei fehlendem oder unlesbarem Wert. */
export function zeitpunkt(wire: string | null | undefined): Dayjs | null {
  if (!wire) return null;
  const d = dayjs.utc(wire);
  return d.isValid() ? d : null;
}

function ms(wire: string | null | undefined): number | null {
  return zeitpunkt(wire)?.valueOf() ?? null;
}

/** Offen im Sinne des Überblicks: `offen` oder `in_arbeit` — dieselbe Menge wie `ist_offen()`
 *  im Modulzähler des Servers (`crates/lifeline-fachmodule/src/auftrag/mod.rs`). Das gemeinsame Fixture
 *  `tests/fixtures/verdichtung/regeln.json` hält beide gleich (LFH-550). */
export function istOffen(a: Pick<Auftrag, 'bearbeitungsstatus'>): boolean {
  return a.bearbeitungsstatus === 'offen' || a.bearbeitungsstatus === 'in_arbeit';
}

export type MarkenTon = 'neutral' | 'achtung' | 'alarm';
export type MarkenArt =
  | 'auftrag'
  | 'erinnerung'
  /** Bestätigungsfrist einer Meldung (automatische Frist, LLH-1908); `id` ist die Meldung. */
  | 'bestaetigung'
  | 'lagebesprechung'
  | 'pegelprognose'
  | 'abloesung'
  | 'unwetter'
  | 'programmpunkt';

export interface Marke {
  key: string;
  art: MarkenArt;
  /**
   * id des Auftrags, der Erinnerung, des Pegels bzw. des Programmpunkts; `null` bei
   * Lagebesprechung, Ablösung (eine
   * Ablösungsmarke fasst mehrere Schichten zusammen) und Unwetter (Warnungen tragen keine id).
   */
  id: number | null;
  /** Nur bei der Ablösung: ihre Schichten. */
  bezugIds?: readonly number[];
  zeit: string;
  text: string;
  ton: MarkenTon;
  /** Zweiter Kanal neben der Farbe: „überfällig" · „in 23 min". */
  wort: string;
}

interface MarkenAuswahl {
  marken: Marke[];
  /** Wie viele Marken hinter der Obergrenze (Vorgabe {@link MARKEN_MAX}) nicht gezeigt werden. */
  weitere: number;
}

/**
 * Ton und Wort einer Frist: überfällig `alarm`, unter {@link KNAPP_MINUTEN} `achtung`, sonst
 * `neutral`. Ausnahme ist die überfällige Lagebesprechung: sie liest Ton und Wort aus
 * `lagebesprechungUeberfaellig`, damit die Seite Lagebesprechung und diese Liste denselben Termin
 * gleich zeigen (LFH-859, `lagebesprechung/AGENTS.md`). Ebenso eine verstrichene Erinnerung: sie
 * heißt „fällig“ in Achtung wie im Abschnitt „Erinnerungen“ (`erinnerungZustand`, LLH-1749). Ein Programmpunkt ist keine Frist und
 * bleibt immer `neutral` (LLH-1570, Spec `ablaufplan`: Marke ohne Alarm).
 */
export function markenBewertung(
  zeit: Dayjs,
  jetzt: Dayjs,
  art?: MarkenArt,
  /** Nur Erinnerung und Bestätigungsfrist: fällig nach Server oder Uhr. */
  erinnerungFaellig = false,
): { ton: MarkenTon; wort: string } {
  if (art === 'lagebesprechung') {
    const ueberfaellig = lagebesprechungUeberfaellig(zeit, jetzt);
    if (ueberfaellig) return { ton: ueberfaellig.rolle, wort: ueberfaellig.label };
  }
  const abstand = zeit.valueOf() - jetzt.valueOf();
  if (art === 'erinnerung' && (erinnerungFaellig || abstand <= 0)) {
    return { ton: ERINNERUNG_FAELLIG.ton, wort: ERINNERUNG_FAELLIG.wort };
  }
  if (abstand <= 0 || (art === 'bestaetigung' && erinnerungFaellig)) {
    return { ton: 'alarm', wort: 'überfällig' };
  }
  const minuten = Math.floor(abstand / 60_000);
  const wort = abstandText(minuten);
  if (art === 'programmpunkt') return { ton: 'neutral', wort };
  return { ton: minuten < KNAPP_MINUTEN ? 'achtung' : 'neutral', wort };
}

/** „in 23 min“, unter einer Minute „in < 1 min“. */
function abstandText(minuten: number): string {
  return relativ(minuten, 'in');
}

/** „HANN. MÜNDEN (WESER)" — Station mit Gewässer, ohne Gewässer nur die Station. Rein. */
function pegelBezeichnung(p: Pick<PegelAnzeige, 'name' | 'gewaesser'>): string {
  const gewaesser = p.gewaesser?.trim();
  return gewaesser ? `${p.name} (${gewaesser})` : p.name;
}

/**
 * Anstehende Fristen aus sieben Quellen: offene Aufträge, offene Erinnerungen, nächste
 * Lagebesprechung, erwarteter Höchststand an einem maßgeblichen Pegel, fällige Ablösungen,
 * Beginn angekündigter Unwetterwarnungen und Programmpunkte der Veranstaltung (LLH-1570).
 * Aufsteigend nach Zeit, Überfälliges also oben.
 *
 * Automatische Fristen stehen am Bezug (LLH-1908, `src/AGENTS.md`, „Automatische Fristen stehen
 * am Bezug“): Die Quittierfrist eines Auftrags entfällt, wenn der Auftrag selbst eine Marke hat.
 * Die Bestätigungsfrist einer Meldung ist bei freiem Modul Meldungen eine Marke der Meldung
 * (`bestaetigung`); verstrichen heißt sie „überfällig“, denn sie ist eine Frist, kein Wecker.
 *
 * Pegel-Prognose, Unwetterbeginn und Programmpunkt sind keine Fristen, sondern Erwartungen:
 * verstrichen sind sie vorbei, nicht „überfällig", und fallen vor dem Sortieren heraus. Ein begonnenes Unwetter
 * trägt der Modulzähler weiter (LFH-663). Ablösungen kommen als eigene Quelle (je
 * Abschnitt und Minute zusammengefasst); ihre Auto-Fristen in den Erinnerungen werden deshalb
 * übersprungen, sonst stünde dieselbe Ablösung doppelt.
 */
export function naechsteMarken(
  auftraege: Auftrag[],
  erinnerungen: Erinnerung[],
  naechsteLagebesprechung: string | null | undefined,
  jetzt: Dayjs,
  pegel: readonly PegelAnzeige[] = [],
  abloesungen: readonly Abloesung[] = [],
  unwetter: readonly {
    stufe: WetterWarnstufe;
    ereignis: string;
    beginn?: string | null;
  }[] = [],
  programm: readonly Programmpunkt[] = [],
  options: { meldungenFrei?: boolean; max?: number } = {},
): MarkenAuswahl {
  const roh: {
    key: string;
    art: MarkenArt;
    id: number | null;
    bezugIds?: readonly number[];
    zeit: string;
    text: string;
    /** Nur Erinnerung und Bestätigungsfrist: der Server meldet sie fällig (`ist_faellig`), auch
     *  wenn die Uhr des Geräts nachgeht — dieselbe Regel wie der Abschnitt „Erinnerungen“
     *  (`erinnerungZustand`). */
    faellig?: boolean;
  }[] = [];
  for (const a of auftraege) {
    if (istOffen(a) && zeitpunkt(a.frist_at)) {
      roh.push({
        key: `a-${a.id}`,
        art: 'auftrag',
        id: a.id,
        zeit: a.frist_at!,
        text: a.auftrag_text,
      });
    }
  }
  for (const e of erinnerungen) {
    if (
      e.bezug_typ === 'abloesung' ||
      e.bezug_typ === 'abloesung_vorwarnung' ||
      e.bezug_typ === 'abloesung_planung'
    ) {
      continue;
    }
    const auto = e.quelle === 'auto_frist' && e.bezug_id != null;
    if (auto && e.bezug_typ === 'auftrag' && roh.some((m) => m.key === `a-${e.bezug_id}`)) {
      continue;
    }
    if (e.status === 'offen' && zeitpunkt(e.faellig_at)) {
      const faellig = erinnerungZustand(e, jetzt.valueOf()).wort === ERINNERUNG_FAELLIG.wort;
      if (auto && e.bezug_typ === 'meldung' && options.meldungenFrei) {
        roh.push({
          key: `b-${e.bezug_id}`,
          art: 'bestaetigung',
          id: e.bezug_id!,
          zeit: e.faellig_at,
          text: e.titel,
          faellig,
        });
        continue;
      }
      roh.push({
        key: `e-${e.id}`,
        art: 'erinnerung',
        id: e.id,
        zeit: e.faellig_at,
        text: e.titel,
        faellig,
      });
    }
  }
  for (const m of abloesungsMarken(abloesungen)) {
    roh.push({
      key: m.key,
      art: 'abloesung',
      id: null,
      bezugIds: m.ids,
      zeit: m.zeit,
      text: m.text,
    });
  }
  if (zeitpunkt(naechsteLagebesprechung)) {
    roh.push({
      key: 'lagebesprechung',
      art: 'lagebesprechung',
      id: null,
      zeit: naechsteLagebesprechung!,
      text: 'Lagebesprechung',
    });
  }
  for (const p of pegel) {
    const prognose = p.prognose;
    if (prognose && prognoseOffen(prognose, jetzt.valueOf()) && zeitpunkt(prognose.zeitpunkt)) {
      roh.push({
        key: `p-${p.id}`,
        art: 'pegelprognose',
        id: p.id,
        zeit: prognose.zeitpunkt,
        // Gewässer nur als Zusatz: zwei Pegel am selben Gewässer wären sonst nicht zu
        // unterscheiden.
        text: `Erwarteter Höchststand Pegel ${pegelBezeichnung(p)}: ${wasserstandMeter(prognose.hoechststand_cm)} m`,
      });
    }
  }
  for (const w of unwetter) {
    const beginn = zeitpunkt(w.beginn);
    if (!istUnwetter(w.stufe) || !beginn || !beginn.isAfter(jetzt)) continue;
    const key = `u-${paarSchluessel(w)}-${beginn.valueOf()}`;
    // Zwei Ausgaben derselben Warnung zum selben Beginn sind eine Marke.
    if (roh.some((m) => m.key === key)) continue;
    roh.push({ key, art: 'unwetter', id: null, zeit: w.beginn!, text: unwetterMarkenText(w) });
  }
  for (const p of programm) {
    const zeit = zeitpunkt(p.zeitpunkt_at);
    if (!zeit || !zeit.isAfter(jetzt)) continue;
    roh.push({
      key: `pp-${p.id}`,
      art: 'programmpunkt',
      id: p.id,
      zeit: p.zeitpunkt_at,
      text: p.bezeichnung,
    });
  }
  const sortiert = roh.sort(
    (a, b) => (ms(a.zeit) ?? 0) - (ms(b.zeit) ?? 0) || a.key.localeCompare(b.key),
  );
  const max = options.max ?? MARKEN_MAX;
  const marken = sortiert.slice(0, max).map(({ faellig, ...m }) => ({
    ...m,
    ...markenBewertung(zeitpunkt(m.zeit)!, jetzt, m.art, faellig),
  }));
  return { marken, weitere: Math.max(0, sortiert.length - max) };
}

/**
 * Ziel einer Marke. Der Pegel führt ohne freies Modul „Wetter & Pegel“ in seine Pflege, die
 * Lagebesprechung nur in ein freies Modul (LFH-888, LLH-1111).
 */
export function markenPfad(
  einsatzId: number,
  m: Marke,
  {
    wetterPegelFrei,
    lagebesprechungGesperrt,
  }: { wetterPegelFrei: boolean; lagebesprechungGesperrt: boolean },
): string | undefined {
  const id = m.id ?? undefined;
  switch (m.art) {
    case 'auftrag':
      return auftraegePfad(einsatzId, { auftrag: id });
    case 'bestaetigung':
      return meldungenPfad(einsatzId, { meldung: id });
    case 'erinnerung':
      return erinnerungenPfad(einsatzId, { erinnerung: id });
    case 'pegelprognose':
      return pegelZielPfad(einsatzId, wetterPegelFrei);
    case 'abloesung':
      return abloesungPfad(einsatzId, { ansicht: 'laufend' });
    case 'unwetter':
      return wetterPegelPfad(einsatzId);
    case 'programmpunkt':
      return einsatzdatenPfad(einsatzId);
    case 'lagebesprechung':
      return lagebesprechungGesperrt ? undefined : lagebesprechungPfad(einsatzId);
  }
}
