import dayjs, { type Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { AlarmEmpfaengerAnzeige } from '../../api/types';
import { dauer } from '../../anzeige/dauer';

dayjs.extend(utc);

// Reine Logik der Rückmeldeübersicht eines Helfer-Alarms (LLH-2567, ADR-0176).

/**
 * Wie weit der Alarm beim Gerät ist. Ein Gerät ohne Verbindung und ohne Push beim Auslösen heißt
 * „nicht erreichbar“, nie „alarmiert“ (Anti-Ziel des Entwurfs); sah es den Alarm später doch,
 * gilt der spätere Stand.
 */
export function zustellText(r: AlarmEmpfaengerAnzeige): string {
  if (r.seen_at) return 'gesehen';
  if (r.delivered_at) return 'zugestellt';
  if (r.handed_over_at) return 'übergeben';
  return r.reachable ? 'wird gesendet' : 'nicht erreichbar';
}

/** Die Antwort in den Worten der App. */
export function antwortText(r: AlarmEmpfaengerAnzeige): string {
  switch (r.response) {
    case 'coming':
      return 'Komme';
    case 'coming_in':
      return r.minutes == null ? 'Komme später' : `Komme in ${dauer(r.minutes)}`;
    case 'not_coming':
      return 'Komme nicht';
    default:
      return 'ohne Antwort';
  }
}

/** Erwartete Ankunft bei „Komme in X min“: Antwortzeit plus Minuten (UTC). */
export function ankunft(r: AlarmEmpfaengerAnzeige): Dayjs | null {
  if (r.response !== 'coming_in' || r.minutes == null || !r.responded_at) return null;
  return dayjs.utc(r.responded_at).add(r.minutes, 'minute');
}

/** „Komme nicht“, aber noch am Einsatz angemeldet (bestätigte Kopplung bleibt stehen). */
export function hatWiderspruch(r: AlarmEmpfaengerAnzeige): boolean {
  return r.response === 'not_coming' && r.joined;
}

export interface AlarmZaehlung {
  kommen: number;
  kommenNicht: number;
  ohneAntwort: number;
  /** Ohne Antwort und beim Auslösen nicht erreichbar. */
  nichtErreichbar: number;
}

/** Hat das Gerät den Alarm (oder hätte es ihn bekommen können)? Sonst „nicht erreichbar“. */
export function erreicht(r: AlarmEmpfaengerAnzeige): boolean {
  return r.reachable || !!(r.handed_over_at || r.delivered_at || r.seen_at);
}

function gruppe(r: AlarmEmpfaengerAnzeige): keyof AlarmZaehlung {
  if (r.response === 'coming' || r.response === 'coming_in') return 'kommen';
  if (r.response === 'not_coming') return 'kommenNicht';
  return erreicht(r) ? 'ohneAntwort' : 'nichtErreichbar';
}

export function alarmZaehlung(liste: readonly AlarmEmpfaengerAnzeige[]): AlarmZaehlung {
  const z: AlarmZaehlung = { kommen: 0, kommenNicht: 0, ohneAntwort: 0, nichtErreichbar: 0 };
  for (const r of liste) z[gruppe(r)] += 1;
  return z;
}

const RANG: Record<keyof AlarmZaehlung, number> = {
  kommen: 0,
  ohneAntwort: 1,
  nichtErreichbar: 2,
  kommenNicht: 3,
};

/** Wann jemand da ist, der kommt: „Komme“ sofort ab der Antwort, sonst die Ankunft. */
function ankunftMs(r: AlarmEmpfaengerAnzeige): number {
  const a = ankunft(r) ?? (r.responded_at ? dayjs.utc(r.responded_at) : null);
  return a ? a.valueOf() : Number.MAX_SAFE_INTEGER;
}

/** Wer kommt (früheste Ankunft zuerst), ohne Antwort, nicht erreichbar, wer nicht kommt. */
export function empfaengerSortiert(
  liste: readonly AlarmEmpfaengerAnzeige[],
): AlarmEmpfaengerAnzeige[] {
  return [...liste].sort(
    (a, b) =>
      RANG[gruppe(a)] - RANG[gruppe(b)] ||
      ankunftMs(a) - ankunftMs(b) ||
      a.name.localeCompare(b.name, 'de'),
  );
}
