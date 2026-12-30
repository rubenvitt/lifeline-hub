import { dauerSekunden, uebungszeit } from '../../../anzeige/dauer';
import type {
  AuswertungEinlage,
  AuswertungLaengste,
  AuswertungReaktion,
  AuswertungSchritt,
  Nachweis,
  NachweisArt,
  ReaktionStand,
} from '../../../api/types';
import { einlageNr } from './regieModell';

/**
 * Reines Modell der Auswertung (LLH-2724): Wörter und Kurzformen, die Seite und Druck teilen. Die
 * Auswertung nennt nur Nummern, Stellen und Zeiten, nie wer etwas getan hat.
 */
const NACHWEIS: Record<NachweisArt, string> = {
  meldung: 'Meldung',
  etb: 'ETB',
  auftrag: 'Auftrag',
  nachforderung: 'Nachforderung',
  lage: 'Lage zu Meldung',
  gefahr: 'Gefahr',
  zone: 'Zone',
  zeichen: 'Zeichen',
};

/** „Meldung 12“, „ETB 34“, „Nachforderung 5“ (ohne laufende Nummer die Kennung). */
export function nachweisText(n: Nachweis): string {
  return `${NACHWEIS[n.kind]} ${n.no ?? n.id}`;
}

export const STAND: Record<ReaktionStand, string> = {
  erfuellt: 'erfüllt',
  offen: 'offen',
  entfaellt: 'entfällt',
};

/** Übungszeit eines Schritts („T+12:05“), ohne Schritt ein Strich. */
export function schrittZeit(s: AuswertungSchritt | undefined | null): string {
  return s?.exercise_time_ms != null ? uebungszeit(s.exercise_time_ms) : '–';
}

/** Dauer seit dem Eingang („1 min 28 s“), ohne ein Strich. */
export function schrittDauer(s: AuswertungSchritt | undefined | null): string {
  return s?.after_ms != null ? dauerSekunden(s.after_ms) : '–';
}

/** „vorgelesen“ beim Sprechzettel, sonst „eingegangen“. */
export function eingangWort(e: Pick<AuswertungEinlage, 'output'>): string {
  return e.output === 'sprechzettel' ? 'vorgelesen' : 'eingegangen';
}

/** Was in der Spalte „Erfasst“ steht. */
export function erfasstText(e: AuswertungEinlage): string {
  const c = e.captured;
  if (!c) return '–';
  if (c.source === 'digital') return 'digital';
  if (c.record) return nachweisText(c.record);
  return c.source === 'regie' ? 'nicht erfasst' : '–';
}

/** Eine erwartete Reaktion in einer Zeile: „ETB erfüllt · ETB 34“, „von der Regie“ dazu. */
export function reaktionText(r: AuswertungReaktion, wort: string, trenner = ' · '): string {
  const teile = [`${wort} ${STAND[r.state]}`];
  if (r.proof && r.state !== 'offen') teile.push(nachweisText(r.proof));
  if (r.source === 'regie') teile.push('von der Regie');
  return teile.join(trenner);
}

/** Einer der längsten Vorgänge: „E05“ bzw. „UHS 1 · Meldung 18“. */
export function laengsteVorgang(l: AuswertungLaengste, trenner = ' · '): string {
  if (l.inject_nr != null) return `E${einlageNr(l.inject_nr)}`;
  return [l.station, l.report_no != null ? `Meldung ${l.report_no}` : null]
    .filter(Boolean)
    .join(trenner);
}

/** „1 min 40 s (E05), 1 min 10 s (UHS 1 · Meldung 18)“. */
export function laengsteText(liste: readonly AuswertungLaengste[], trenner?: string): string {
  return liste.map((l) => `${dauerSekunden(l.ms)} (${laengsteVorgang(l, trenner)})`).join(', ');
}

/** Offen ist, was nicht erledigt ist; die Oberfläche hebt es in der Bedienfarbe hervor. */
export function istOffen(e: Pick<AuswertungEinlage, 'state' | 'done'>): boolean {
  return e.state === 'eingespielt' && e.done == null;
}
