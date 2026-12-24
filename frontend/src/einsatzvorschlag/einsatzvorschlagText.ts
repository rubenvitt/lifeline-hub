import { VERANSTALTUNG_ART_TEXT } from '../api/adapter';
import type {
  AlarmDeutung,
  AlarmProfil,
  Einsatzart,
  Einsatzvorschlag,
  VeranstaltungsArt,
} from '../api/types';

// Wörter der Alarmübernahme (LLH-1192, ADR-0198). Eine Quelle für Band, Leseansicht und
// „Anbindungen“; die Anwenderdoku nennt dieselben Begriffe.

export const PROFIL_TEXT: Record<AlarmProfil, string> = {
  normalform: 'Normalform',
  boswatch: 'BOSWatch',
  fireboard: 'Fireboard',
  fe2: 'FE2',
  divera: 'Divera 24/7',
  postfach: 'Postfach',
};

/** Was aus einer Meldung wurde (`alarmmeldung.deutung`), kurz für Verlauf und „Anbindungen“. */
export const DEUTUNG_TEXT: Record<AlarmDeutung, string> = {
  vorschlag: 'Vorschlag',
  beendet: 'Vorschlag beendet',
  ohne_freigabe: 'nur abgelegt, ohne Freigabe',
  ungedeutet: 'nicht gedeutet',
  ohne_vorschlag: 'Ende ohne Vorschlag',
  veraltet: 'veraltet',
  frueher: 'wie eine frühere Meldung',
  nach_entscheidung: 'nach der Entscheidung',
};

/** Deutungen, die auf ein Problem am Absender zeigen (Ton `achtung` in „Anbindungen“). */
export function deutungAuffaellig(d: AlarmDeutung): boolean {
  return d === 'ohne_freigabe' || d === 'ungedeutet';
}

/**
 * Herkunft eines Vorschlags: Zugang und Profil, beim Probealarm „Probealarm“, bei einer
 * Veranstaltung ihre Art und der Adapter.
 */
export function quelleText(v: Pick<Einsatzvorschlag, 'source' | 'veranstaltung'>): string {
  if (v.source.kind === 'probe') return `Probealarm · ${v.source.name}`;
  if (v.veranstaltung) return `${VERANSTALTUNG_ART_TEXT[v.veranstaltung.art]} · ${v.source.name}`;
  return v.source.profile ? `${v.source.name} · ${PROFIL_TEXT[v.source.profile]}` : v.source.name;
}

/**
 * Überschrift einer Zeile: der Name einer Veranstaltung, sonst das Stichwort, sonst der Anfang
 * der Meldung, sonst „Alarm“.
 */
export function vorschlagTitel(
  v: Pick<Einsatzvorschlag, 'stichwort' | 'meldung' | 'veranstaltung'>,
): string {
  const name = v.veranstaltung?.name.trim();
  if (name) return name;
  const stichwort = v.stichwort?.trim();
  if (stichwort) return stichwort;
  const meldung = v.meldung?.trim();
  if (meldung) return meldung.length > 60 ? `${meldung.slice(0, 59)}…` : meldung;
  return 'Alarm';
}

/**
 * Bezeichnung des neuen Einsatzes im vorbelegten Anlegedialog: Stichwort und Ort, bei einer
 * Veranstaltung ihr Name.
 */
export function bezeichnungAus(
  v: Pick<Einsatzvorschlag, 'stichwort' | 'meldung' | 'ort_zeile' | 'ort' | 'veranstaltung'>,
): string {
  const titel = vorschlagTitel(v);
  if (v.veranstaltung) return titel;
  const ort = v.ort.gemeinde?.trim() || v.ort_zeile?.trim();
  return ort ? `${titel} ${ort}` : titel;
}

/**
 * Einsatzart, mit der eine Veranstaltung den Anlegedialog vorbelegt; `undefined` bei einer Art
 * ohne Gegenstück (Betreuung, Sonstiges), dann bleibt die Vorgabe des Dialogs.
 */
const EINSATZART_AUS_VERANSTALTUNG: Partial<Record<VeranstaltungsArt, Einsatzart>> = {
  sanitaetsdienst: 'sanitaetsdienst',
  uebung: 'uebung',
};

export function einsatzartAus(v: Pick<Einsatzvorschlag, 'veranstaltung'>): Einsatzart | undefined {
  return v.veranstaltung ? EINSATZART_AUS_VERANSTALTUNG[v.veranstaltung.art] : undefined;
}

/**
 * Führt dieser Vorschlag weiter zu „Helfer alarmieren“ (LLH-2580)? Nur eine echte Alarmmeldung:
 * ein Probealarm ließe sonst echte Geräte für einen Test des Einwurfs klingeln, und eine
 * Veranstaltung wird geplant, nicht alarmiert. Im Einsatz bleibt der Weg über den Kopf.
 */
export function bietetHelferAlarm(
  v: Pick<Einsatzvorschlag, 'is_test' | 'source' | 'veranstaltung'>,
): boolean {
  return !v.is_test && v.source.kind !== 'probe' && !v.veranstaltung;
}

/** Zeile am gekoppelten ELW (LLH-1679, ADR-0202): „2 Einsatzvorschläge am Hub ‹Name›“. */
export function amHubText(offen: number, hub: string): string {
  return `${offen} ${offen === 1 ? 'Einsatzvorschlag' : 'Einsatzvorschläge'} am Hub ${hub}`;
}

/**
 * Wohin „Am Hub öffnen“ führt: die Einsatzliste des Hubs. Nur eine http(s)-Adresse, sonst kein
 * Knopf.
 */
export function amHubAdresse(adresse: string | null | undefined): string | null {
  if (!adresse || !/^https?:\/\//i.test(adresse)) return null;
  return `${adresse.replace(/\/+$/, '')}/einsaetze`;
}
