import type { EinlageAusgabe, Einlageweg, UebungEinlage } from '../../../api/types';

/**
 * Reines Modell der Regie (LLH-2717): wie die Einlagen nach der Übungszeit in „Fällig“,
 * „Kommend“ und „Gelaufen“ fallen. Der Server kennt nur `offen`, `eingespielt` und
 * `uebersprungen`; fällig ist eine offene Einlage, deren Zeit die Uhr erreicht hat.
 */
export interface RegieGruppen {
  /** Offen, Zeit erreicht; älteste zuerst. */
  faellig: UebungEinlage[];
  /** Offen, Zeit noch nicht erreicht; nächste zuerst. */
  kommend: UebungEinlage[];
  /** Eingespielt oder übersprungen; zuletzt erledigte zuerst. */
  gelaufen: UebungEinlage[];
}

export function gruppiere(einlagen: readonly UebungEinlage[], uhrMs: number): RegieGruppen {
  const faellig: UebungEinlage[] = [];
  const kommend: UebungEinlage[] = [];
  const gelaufen: UebungEinlage[] = [];
  for (const e of einlagen) {
    if (e.state !== 'offen') gelaufen.push(e);
    else if (e.at_ms <= uhrMs) faellig.push(e);
    else kommend.push(e);
  }
  const nachZeit = (a: UebungEinlage, b: UebungEinlage) => a.at_ms - b.at_ms || a.nr - b.nr;
  faellig.sort(nachZeit);
  kommend.sort(nachZeit);
  gelaufen.sort(
    (a, b) =>
      (b.done_at ?? '').localeCompare(a.done_at ?? '') ||
      (b.done_exercise_time_ms ?? 0) - (a.done_exercise_time_ms ?? 0) ||
      b.nr - a.nr,
  );
  return { faellig, kommend, gelaufen };
}

/** Die nächste offene Einlage nach der Uhr; Ziel von „Zur nächsten Einlage“. */
export function naechsteEinlage(
  einlagen: readonly UebungEinlage[],
  uhrMs: number,
): UebungEinlage | undefined {
  return gruppiere(einlagen, uhrMs).kommend[0];
}

/**
 * Vorgabe des Ausgabewegs wie im Server (`wirksame_ausgabe`): im Selbstlauf alles digital,
 * sonst digital nur für Einlagen auf dem Weg „digital“.
 */
export function vorgabeAusgabe(selbstlauf: boolean, weg: Einlageweg): EinlageAusgabe {
  return selbstlauf || weg === 'digital' ? 'digital' : 'sprechzettel';
}

/** Die Wahl, die an den Server geht: die Vorgabe als `null`, damit sie Vorgabe bleibt. */
export function ausgabeWahl(wert: EinlageAusgabe, vorgabe: EinlageAusgabe): EinlageAusgabe | null {
  return wert === vorgabe ? null : wert;
}

/** Wer die Einlage sendet: die Rolle, sonst der freie Name. */
export function absender(e: Pick<UebungEinlage, 'from'>): string {
  return e.from.role ?? e.from.name ?? '—';
}

/** Ohne Empfänger geht die Einlage an die Einsatzleitung (wie der Server). */
export const EMPFAENGER_VORGABE = 'Einsatzleitung';

export function empfaenger(e: Pick<UebungEinlage, 'to'>): string {
  return e.to?.trim() || EMPFAENGER_VORGABE;
}

/** Nummer der Einlage zweistellig, wie im Regieplan. */
export function einlageNr(nr: number): string {
  return String(nr).padStart(2, '0');
}
