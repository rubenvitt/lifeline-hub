/**
 * Die Alarmzeile „Handlungsbedarf“ (LLH-1743, Spec `lage-alarmzeile`, Change
 * `t9jjrajy-alarmzeile-was-brennt`, design.md D1/D4): EIN Kern für Überblick, Lagebild und
 * Lagemonitor. Er zählt nichts selbst. Die Eingaben kommen verdichtet aus ihren Heimaten (Regel
 * „Eine Heimat je Zahl“, `frontend/AGENTS.md`): Meldungen, Aufträge, Erinnerungen und
 * Nachforderungen aus dem Modulzähler, Vermisste aus `verdichtePersonen`, Rückmeldung je Einheit
 * aus `meldungen/rueckmeldung.ts`, Ausfall aus den Gründen der Tönung des Meldebilds
 * (`lage/ausfallJeEinheit.ts`). Am Lagemonitor kommen dieselben Eingaben vom Server
 * (`lage/alarmAusMonitor.ts`); Folge und Wortlaut sind deshalb überall gleich.
 */
import { dauer } from '../anzeige/dauer';
import type { Einstufung } from '../kraefte/zeitachse';
import dayjs, { type Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';

/** Wartezeit wie „längste“ an der UHS (LLH-1750): ohne Tage, in der ersten Minute „< 1 min“. */
function wartezeit(minuten: number): string {
  return minuten < 1 ? '< 1 min' : dauer(minuten);
}

dayjs.extend(utc);

/** Die Arten der Zeile in ihrer festen Folge (Spec, „Folge nach Dringlichkeit“). */
export const ALARM_FOLGE = [
  'sofort',
  'bestaetigung',
  'vermisst',
  'kritisch',
  'rueckmeldung',
  'ausfall',
  'auftrag',
  'dringend',
  'erinnerung',
  'nachforderung',
  'zu_lang',
  'ruhe_zu_kurz',
] as const;

export type AlarmArt = (typeof ALARM_FOLGE)[number];

/** Rolle je Art: Alarm vor Achtung; „angespannt“ kommt nie hinein. */
export const ALARM_ROLLE: Record<AlarmArt, 'alarm' | 'achtung'> = {
  sofort: 'alarm',
  bestaetigung: 'alarm',
  vermisst: 'alarm',
  kritisch: 'alarm',
  rueckmeldung: 'alarm',
  ausfall: 'alarm',
  auftrag: 'alarm',
  dringend: 'achtung',
  erinnerung: 'achtung',
  nachforderung: 'achtung',
  zu_lang: 'achtung',
  ruhe_zu_kurz: 'achtung',
};

/**
 * Stand einer Quelle. `gesperrt` ist ein Modul, das der Betrachter nicht lesen darf oder das nicht
 * freigegeben ist: es zählt nicht als unvollständig, die Zeile nennt es gedämpft als „ohne …“
 * (LLH-2277; am Lagemonitor nicht, dort ist es bewusst ausgeblendet). `veraltet` ist ein
 * vorgehaltener Stand, dessen Abruf nicht durchkam: Seine Einträge bleiben stehen, die Quelle fehlt
 * trotzdem, damit die Zeile keine Ruhe aus altem Stand meldet.
 */
export type QuellStand<T> =
  { zustand: 'daten'; wert: T; veraltet?: boolean } | { zustand: 'laden' | 'fehler' | 'gesperrt' };

/** Eine benannte Einheit oder ein Abschnitt; `id` für Sprung und Schlüssel, am Monitor `null`. */
export interface Benannt {
  id: number | null;
  name: string;
}

/**
 * Die Quelle „Dienstzeiten“ der Alarmzeile aus der Einstufung je Einheit (`buildEinstufungen`,
 * LLH-2501): in Folge der Einheitenliste wie der Server für den Lagemonitor.
 */
export function buildDienstQuelle(
  einheiten: readonly { id: number; name: string; sortier: number }[],
  einstufungen: ReadonlyMap<number, Einstufung>,
): { zuLang: Benannt[]; ruheZuKurz: Benannt[] } {
  const zuLang: Benannt[] = [];
  const ruheZuKurz: Benannt[] = [];
  for (const e of [...einheiten].sort((a, b) => a.sortier - b.sortier || a.id - b.id)) {
    const wort = einstufungen.get(e.id)?.wort;
    if (wort === 'zu_lang') zuLang.push({ id: e.id, name: e.name });
    if (wort === 'ruhe_zu_kurz') ruheZuKurz.push({ id: e.id, name: e.name });
  }
  return { zuLang, ruheZuKurz };
}

export interface AlarmQuellen {
  meldungen: QuellStand<{
    sofort_offen: number;
    sofort_aelteste_at?: string | null;
    dringend_offen: number;
    bestaetigung_ueberfaellig: number;
  }>;
  auftraege: QuellStand<{ ueberfaellig: number }>;
  erinnerungen: QuellStand<{ faellig: number }>;
  nachforderungen: QuellStand<{ ueberfaellig: number }>;
  vermisst: QuellStand<number>;
  /** Abschnitte im Lagezustand „kritisch“, in der Folge der Gliederung. */
  kritisch: QuellStand<Benannt[]>;
  /** Einheiten mit überfälliger Rückmeldung (schon geurteilt), Minuten seit der Fälligkeit. */
  rueckmeldung: QuellStand<(Benannt & { seitMin: number })[]>;
  /** Einheiten mit Ausfall; `null`, wo es die Quelle nicht gibt (Lagemonitor an einem Server vor
   *  LLH-1929). */
  ausfall: QuellStand<Benannt[]> | null;
  /** Einstufung der laufenden Dienststrecke je Einheit (LLH-2277, `stufeEin`); `null`, wo es die
   *  Quelle nicht gibt (Lagemonitor an einem älteren Server). */
  dienst: QuellStand<{ zuLang: Benannt[]; ruheZuKurz: Benannt[] }> | null;
}

/** Bezeichnung einer Quelle für „Stand unvollständig“ und „ohne …“. */
const QUELL_WORT: Record<keyof AlarmQuellen, string> = {
  meldungen: 'Meldungen',
  auftraege: 'Aufträge',
  erinnerungen: 'Erinnerungen',
  nachforderungen: 'Nachforderungen',
  vermisst: 'Betroffene',
  kritisch: 'Einsatzabschnitte',
  rueckmeldung: 'Rückmeldungen',
  ausfall: 'Ausfall',
  dienst: 'Dienstzeiten',
};

export interface AlarmEintrag {
  art: AlarmArt;
  rolle: 'alarm' | 'achtung';
  /** Was in der Zeile steht, die tragende Aussage vorn. */
  text: string;
  /** Der ganze Wortlaut ohne Kürzung (alle Namen), für Liste, `title` und Vorlesen. */
  voll: string;
  /** Kennungen der genannten Einheiten oder Abschnitte (für den Sprung), sonst leer. */
  bezug: number[];
}

/**
 * `vollstaendig`: alle erlaubten Quellen geladen. `laedt`: mindestens eine lädt noch, keine ist
 * gescheitert. `unvollstaendig`: mindestens eine ist gescheitert oder veraltet, oder die
 * Live-Verbindung ist unterbrochen. Nur `vollstaendig` ohne Eintrag darf „Kein akuter
 * Handlungsbedarf“ sagen.
 */
export type AlarmStand = 'vollstaendig' | 'laedt' | 'unvollstaendig';

export interface AlarmZeilenInhalt {
  eintraege: AlarmEintrag[];
  stand: AlarmStand;
  /** Unterbrochene Live-Verbindung, gescheiterte und veraltete Quellen, für „Stand unvollständig“. */
  fehlend: string[];
  /** Gesperrte Quellen, für die gedämpfte Marke „ohne …“ (LLH-2277). */
  gesperrt: string[];
}

/** Höchstens so viele Namen stehen in einem Eintrag, der Rest als „+n“. */
export const NAMEN_IM_EINTRAG = 2;

function mehrzahl(anzahl: number, einzahl: string, viele: string): string {
  return `${anzahl} ${anzahl === 1 ? einzahl : viele}`;
}

function namenKurz(namen: readonly string[]): string {
  const sichtbar = namen.slice(0, NAMEN_IM_EINTRAG).join(', ');
  const rest = namen.length - NAMEN_IM_EINTRAG;
  return rest > 0 ? `${sichtbar} +${rest}` : sichtbar;
}

function minutenSeit(wire: string | null | undefined, jetzt: Dayjs): number | null {
  if (!wire) return null;
  const t = dayjs.utc(wire);
  if (!t.isValid()) return null;
  return Math.max(0, Math.floor((jetzt.valueOf() - t.valueOf()) / 60_000));
}

/**
 * `liveUnterbrochen`: Ohne den Live-Strom erfährt die Seite nichts Neues, obwohl jede Quelle geladen
 * ist; sie fehlt dann als „Live-Verbindung“. Der Lagemonitor lädt im eigenen Takt und lässt es weg.
 */
export function buildAlarmZeile(
  q: AlarmQuellen,
  jetzt: Dayjs,
  {
    liveUnterbrochen = false,
    trenner = ' · ',
  }: {
    liveUnterbrochen?: boolean;
    /** Zwischen zwei Angaben (`useTrenner`): Die Texte tragen Namen, die Zeile ändert sie nicht mehr. */
    trenner?: string;
  } = {},
): AlarmZeilenInhalt {
  const je = new Map<AlarmArt, { text: string; voll: string; bezug: number[] }>();
  const setze = (art: AlarmArt, text: string, voll = text, benannt: readonly Benannt[] = []) =>
    je.set(art, {
      text,
      voll,
      bezug: benannt.flatMap((b) => (b.id != null ? [b.id] : [])),
    });

  if (q.meldungen.zustand === 'daten') {
    const m = q.meldungen.wert;
    if (m.sofort_offen > 0) {
      const seit = minutenSeit(m.sofort_aelteste_at, jetzt);
      const zahl = mehrzahl(m.sofort_offen, 'Sofortmeldung', 'Sofortmeldungen');
      setze('sofort', seit != null ? `${zahl}${trenner}älteste ${wartezeit(seit)}` : zahl);
    }
    if (m.bestaetigung_ueberfaellig > 0) {
      setze(
        'bestaetigung',
        `${mehrzahl(m.bestaetigung_ueberfaellig, 'Bestätigung', 'Bestätigungen')} überfällig`,
      );
    }
    if (m.dringend_offen > 0) setze('dringend', `${m.dringend_offen} dringend`);
  }
  if (q.vermisst.zustand === 'daten' && q.vermisst.wert > 0) {
    setze('vermisst', `${q.vermisst.wert} vermisst`);
  }
  if (q.kritisch.zustand === 'daten' && q.kritisch.wert.length > 0) {
    const namen = q.kritisch.wert.map((a) => a.name);
    setze(
      'kritisch',
      `kritisch: ${namenKurz(namen)}`,
      `kritisch: ${namen.join(', ')}`,
      q.kritisch.wert,
    );
  }
  if (q.rueckmeldung.zustand === 'daten' && q.rueckmeldung.wert.length > 0) {
    const folge = [...q.rueckmeldung.wert].sort(
      (a, b) => b.seitMin - a.seitMin || a.name.localeCompare(b.name, 'de'),
    );
    const namen = folge.map((e) => e.name);
    const laengste = `${trenner}längste ${wartezeit(folge[0].seitMin)}`;
    setze(
      'rueckmeldung',
      `Rückmeldung überfällig: ${namenKurz(namen)}${laengste}`,
      `Rückmeldung überfällig: ${namen.join(', ')}${laengste}`,
      folge,
    );
  }
  if (q.ausfall?.zustand === 'daten' && q.ausfall.wert.length > 0) {
    const namen = q.ausfall.wert.map((e) => e.name);
    setze(
      'ausfall',
      `Ausfall: ${namenKurz(namen)}`,
      `Ausfall: ${namen.join(', ')}`,
      q.ausfall.wert,
    );
  }
  if (q.auftraege.zustand === 'daten' && q.auftraege.wert.ueberfaellig > 0) {
    setze(
      'auftrag',
      `${mehrzahl(q.auftraege.wert.ueberfaellig, 'Auftrag', 'Aufträge')} überfällig`,
    );
  }
  if (q.erinnerungen.zustand === 'daten' && q.erinnerungen.wert.faellig > 0) {
    setze(
      'erinnerung',
      `${mehrzahl(q.erinnerungen.wert.faellig, 'Erinnerung', 'Erinnerungen')} fällig`,
    );
  }
  if (q.nachforderungen.zustand === 'daten' && q.nachforderungen.wert.ueberfaellig > 0) {
    setze(
      'nachforderung',
      `${mehrzahl(q.nachforderungen.wert.ueberfaellig, 'Nachforderung', 'Nachforderungen')} überfällig`,
    );
  }

  if (q.dienst?.zustand === 'daten') {
    for (const [art, wort, liste] of [
      ['zu_lang', 'zu lang', q.dienst.wert.zuLang],
      ['ruhe_zu_kurz', 'Ruhe zu kurz', q.dienst.wert.ruheZuKurz],
    ] as const) {
      if (liste.length === 0) continue;
      const namen = liste.map((e) => e.name);
      setze(art, `${wort}: ${namenKurz(namen)}`, `${wort}: ${namen.join(', ')}`, liste);
    }
  }

  const eintraege: AlarmEintrag[] = ALARM_FOLGE.flatMap((art) => {
    const e = je.get(art);
    return e ? [{ art, rolle: ALARM_ROLLE[art], ...e }] : [];
  });

  let laedt = false;
  const fehlend: string[] = liveUnterbrochen ? ['Live-Verbindung'] : [];
  const gesperrt: string[] = [];
  for (const schluessel of Object.keys(QUELL_WORT) as (keyof AlarmQuellen)[]) {
    const s = q[schluessel];
    if (s == null) continue;
    if (s.zustand === 'laden') laedt = true;
    if (s.zustand === 'fehler' || (s.zustand === 'daten' && s.veraltet))
      fehlend.push(QUELL_WORT[schluessel]);
    if (s.zustand === 'gesperrt') gesperrt.push(QUELL_WORT[schluessel]);
  }
  const stand: AlarmStand =
    fehlend.length > 0 ? 'unvollstaendig' : laedt ? 'laedt' : 'vollstaendig';
  return { eintraege, stand, fehlend, gesperrt };
}
