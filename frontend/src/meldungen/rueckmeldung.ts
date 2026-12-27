/**
 * Rückmeldung je Einheit/Abschnitt — reine Ableitungen über `GET …/reports/check-ins`.
 *
 * Als Rückmeldung zählt JEDE an die Einheit gebundene Meldung, gleich welcher Art. Die
 * Fälligkeit setzt der Server; der Vergleich mit „jetzt" liegt hier, damit die Anzeige mit der
 * Seitenuhr umschlägt.
 *
 * - `aktuell`: Uhrzeit, neutral.
 * - `ueberfaellig`: Uhrzeit, `alarm` — die letzte Rückmeldung ist älter als die Frist. Seit
 *   LLH-1741 Alarm statt Achtung: eine Einheit, von der man nichts mehr hört, ist ein Signal
 *   (ein Zustand, eine Rolle; Meldebild und Überblick lesen dieselbe Karte).
 * - `keine`: „Keine Rückmeldung", `alarm` — eingetroffen, aber noch nie eine Rückmeldung.
 * - `ohne_pflicht`: „—", neutral — noch nie eine Rückmeldung, aber niemand erwartet eine
 *   (LLH-2612): nur angelegt oder alarmiert, oder abgelöst bzw. entlassen, ohne je
 *   zurückgemeldet zu haben.
 *
 * Ohne jede Rückmeldung läuft die Frist ab dem Eintreffen der offenen Periode (LLH-2277,
 * `seit_eintreffen` der Antwort): nach ihr ist die Einheit `ueberfaellig` wie nach einer
 * Rückmeldung, davor `keine`. Wer weder in `einheiten` noch in `seit_eintreffen` steht, hat nach
 * der Regel des Servers (`Periodenlage`, `pflichten` in `crates/lifeline-fachmodule/src/meldung/rueckmeldung.rs`) keine
 * Rückmeldepflicht: `ohne_pflicht`. Der Client leitet das aus der Antwort ab, statt eine zweite
 * Regel zu führen.
 *
 * Eine ruhende Einheit (`ruht`, LLH-2512: abgelöst, entlassen, erneut nur alarmiert) ist nie
 * überfällig, von ihr erwartet niemand eine Rückmeldung; sie steht als `aktuell` mit der Uhrzeit
 * ihrer letzten. Trifft sie neu ein, rechnet der Server die Fälligkeit ab dem Eintreffen.
 */
import dayjs, { type Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type {
  LetzteRueckmeldung,
  MeldungMeldeweg,
  RueckmeldungSeitEintreffen,
  Rueckmeldungen,
} from '../api/types';
import type { Statusrolle } from '../theme/statusFarben';

dayjs.extend(utc);

export type RueckmeldungZustand = 'aktuell' | 'ueberfaellig' | 'keine' | 'ohne_pflicht';

/** Zustand → Rolle. Exhaustiv, damit ein vierter Zustand den Build bricht. */
export const RUECKMELDUNG_ROLLE: Record<RueckmeldungZustand, Statusrolle> = {
  aktuell: 'neutral',
  ueberfaellig: 'alarm',
  keine: 'alarm',
  ohne_pflicht: 'neutral',
};

/** Überfällig oder eingetroffen ohne Rückmeldung: die Zustände, die eine Zeile tönen. */
export function istRueckmeldungAlarm(z: RueckmeldungZustand): boolean {
  return RUECKMELDUNG_ROLLE[z] === 'alarm';
}

/** Zweiter Kanal zur Farbe (WCAG 1.4.1) — im zugänglichen Namen bzw. Tooltip. */
export const RUECKMELDUNG_WORT: Record<RueckmeldungZustand, string> = {
  aktuell: 'Rückmeldung in der Frist',
  ueberfaellig: 'Rückmeldung überfällig',
  keine: 'keine Rückmeldung',
  ohne_pflicht: 'keine Rückmeldung erwartet',
};

/** Inhalt für den häufigsten Fall: die Einheit meldet sich, es hat sich nichts geändert. */
export const RUECKMELDUNG_INHALT = 'Lage unverändert';

export const MELDEWEG_WORT: Record<MeldungMeldeweg, string> = {
  funk: 'Funk',
  telefon: 'Telefon',
  persoenlich: 'Persönlich',
  sonstige: 'Sonstige',
};

/** Die Frist, die gilt: ab der letzten Rückmeldung, ohne sie ab dem Eintreffen (LLH-2277). */
function frist(
  r: LetzteRueckmeldung | null | undefined,
  seit: RueckmeldungSeitEintreffen | null | undefined,
): { faellig_at: string } | null {
  return r ?? seit ?? null;
}

/**
 * Zustand einer (möglicherweise fehlenden) letzten Rückmeldung zum Zeitpunkt `jetzt`. `seit`:
 * ohne Rückmeldung die Frist ab dem Eintreffen; vor ihrem Ablauf bleibt es `keine`. Fehlen beide,
 * erwartet niemand eine Rückmeldung (`ohne_pflicht`, LLH-2612).
 */
export function rueckmeldungZustand(
  r: LetzteRueckmeldung | null | undefined,
  jetzt: Dayjs,
  seit?: RueckmeldungSeitEintreffen | null,
): RueckmeldungZustand {
  if (!r) {
    if (!seit) return 'ohne_pflicht';
    const f = dayjs.utc(seit.faellig_at);
    return f.isValid() && f.valueOf() <= jetzt.valueOf() ? 'ueberfaellig' : 'keine';
  }
  if (r.ruht) return 'aktuell';
  const faellig = dayjs.utc(r.faellig_at);
  if (!faellig.isValid()) return 'ueberfaellig';
  return faellig.valueOf() <= jetzt.valueOf() ? 'ueberfaellig' : 'aktuell';
}

/**
 * Ganze Minuten seit der Fälligkeit einer Rückmeldung (LLH-1741: „Rückm. überfällig seit 47 min“),
 * nie negativ; `null` ohne Rückmeldung, bei ruhender Einheit oder ohne lesbare Fälligkeit.
 * Zeitbasis ist die Seitenuhr.
 */
export function rueckmeldungUeberfaelligSeit(
  r: LetzteRueckmeldung | null | undefined,
  jetzt: Dayjs,
  seit?: RueckmeldungSeitEintreffen | null,
): number | null {
  if (r?.ruht) return null;
  const f = frist(r, seit);
  if (!f) return null;
  const faellig = dayjs.utc(f.faellig_at);
  if (!faellig.isValid()) return null;
  return Math.max(0, Math.floor((jetzt.valueOf() - faellig.valueOf()) / 60_000));
}

/** Letzte Rückmeldung je Einheit-id. Leere Map, solange keine Daten da sind. */
export function rueckmeldungJeEinheit(
  daten: Rueckmeldungen | null | undefined,
): Map<number, LetzteRueckmeldung> {
  return new Map((daten?.einheiten ?? []).map((r) => [r.bezug_id, r]));
}

/** Frist ab dem Eintreffen je Einheit-id (LLH-2277). Leere Map ohne Daten. */
export function seitEintreffenJeEinheit(
  daten: Rueckmeldungen | null | undefined,
): Map<number, RueckmeldungSeitEintreffen> {
  return new Map((daten?.seit_eintreffen ?? []).map((s) => [s.einheit_id, s]));
}

function juenger(a: LetzteRueckmeldung, b: LetzteRueckmeldung): LetzteRueckmeldung {
  const ta = dayjs.utc(a.ereigniszeit).valueOf();
  const tb = dayjs.utc(b.ereigniszeit).valueOf();
  if (ta !== tb) return ta > tb ? a : b;
  return a.meldung_id >= b.meldung_id ? a : b;
}

/**
 * Jüngste Rückmeldung eines Teilbaums: direkt an einen der Abschnitte gebundene Meldungen UND
 * Meldungen der Einheiten darin (der Server liefert beide Listen getrennt).
 */
export function letzteImTeilbaum(
  daten: Rueckmeldungen | null | undefined,
  abschnittIds: ReadonlySet<number>,
  einheitIds: ReadonlySet<number>,
): LetzteRueckmeldung | null {
  let beste: LetzteRueckmeldung | null = null;
  for (const r of daten?.abschnitte ?? []) {
    if (abschnittIds.has(r.bezug_id)) beste = beste ? juenger(beste, r) : r;
  }
  for (const r of daten?.einheiten ?? []) {
    if (einheitIds.has(r.bezug_id)) beste = beste ? juenger(beste, r) : r;
  }
  return beste;
}
