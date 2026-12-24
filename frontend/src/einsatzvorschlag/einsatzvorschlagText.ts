import type { AlarmDeutung, AlarmProfil, Einsatzvorschlag } from '../api/types';

// Wörter der Alarmübernahme (LLH-1192, ADR-0198). Eine Quelle für Band, Leseansicht und
// „Anbindungen“; die Anwenderdoku nennt dieselben Begriffe.

export const PROFIL_TEXT: Record<AlarmProfil, string> = {
  normalform: 'Normalform',
  boswatch: 'BOSWatch',
  fireboard: 'Fireboard',
  fe2: 'FE2',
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

/** Herkunft eines Vorschlags: Zugang und Profil, beim Probealarm nur „Probealarm“. */
export function quelleText(v: Pick<Einsatzvorschlag, 'source'>): string {
  if (v.source.kind === 'probe') return `Probealarm · ${v.source.name}`;
  return `${v.source.name} · ${PROFIL_TEXT[v.source.profile]}`;
}

/** Überschrift einer Zeile: Stichwort, sonst der Anfang der Meldung, sonst „Alarm“. */
export function vorschlagTitel(v: Pick<Einsatzvorschlag, 'stichwort' | 'meldung'>): string {
  const stichwort = v.stichwort?.trim();
  if (stichwort) return stichwort;
  const meldung = v.meldung?.trim();
  if (meldung) return meldung.length > 60 ? `${meldung.slice(0, 59)}…` : meldung;
  return 'Alarm';
}

/** Bezeichnung des neuen Einsatzes im vorbelegten Anlegedialog: Stichwort und Ort. */
export function bezeichnungAus(
  v: Pick<Einsatzvorschlag, 'stichwort' | 'meldung' | 'ort_zeile' | 'ort'>,
): string {
  const titel = vorschlagTitel(v);
  const ort = v.ort.gemeinde?.trim() || v.ort_zeile?.trim();
  return ort ? `${titel} ${ort}` : titel;
}
