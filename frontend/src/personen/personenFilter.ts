import type { Person } from '../api/types';
import { hatLuecke, istAbgeschlossen } from './personenBilanz';
import { personSichtung } from './personMeta';

/**
 * Filterkette und Sichtzustand der Betroffenen-Seite als reine Funktionen. Zwei Achsen plus
 * ein Schalter:
 *
 *  · `ansicht`    — „Zeilen", „Sichtungsraster", „Karte" oder „Anmeldung". Das Raster gruppiert
 *                   ALLE Personen nach Sichtung (samt „unverletzt" und „ohne Sichtung"), die Karte
 *                   zeigt die Fundorte, die Anmeldung die Patienten mit Transportstand und ohne
 *                   Verbleib für die Leitstelle (LLH-2552, `anmeldeliste.ts`).
 *  · `filter`     — der Personenstatus, gilt in allen Ansichten.
 *  · `nurLuecken` — Umschalter aus der Seitenleiste „Offene Felder", gilt ebenfalls überall.
 *  · `abgeschlossen` — „Abgeschlossene zeigen“ (LLH-1332, Spec `betroffene-lagedaten`): ohne ihn
 *                   fehlen übergebene, entlassene, in Notunterkunft gebrachte und verstorbene
 *                   Patienten mit Verbleib in allen Ansichten.
 *
 * Die Freitextsuche lebt NICHT hier, sondern im `Datensicht`-Primitiv — ein zweites Suchfeld
 * wäre eine zweite Wahrheit.
 */

/** Statusfilter der Seite. `'alle'` filtert nicht. */
export type PersonenFilter = 'erfasst' | 'vermisst' | 'betroffen' | 'verstorben' | 'alle';

export type PersonenAnsicht = 'zeilen' | 'raster' | 'karte' | 'anmeldung';

export interface PersonenSicht {
  ansicht: PersonenAnsicht;
  filter: PersonenFilter;
  nurLuecken: boolean;
  abgeschlossen: boolean;
}

/**
 * Vorgabe: Zeilen, ALLE, Lücken-Filter AUS. „Alle", weil eine mit Sichtung erfasste Person
 * serverseitig `betroffen` wird und unter „Erfasst" beim Erfassen verschwände. Der Lücken-Filter
 * ist eine Einstellung und steht nicht von selbst an.
 */
export const SICHT_VORGABE: PersonenSicht = {
  ansicht: 'zeilen',
  filter: 'alle',
  nurLuecken: false,
  abgeschlossen: false,
};

/**
 * Wahlen der Sicht abseits der Vorgabe, für „Filter (n)“ am Handschirm (LLH-1786): Ansicht,
 * Statusfilter und „Abgeschlossene zeigen“ — was hinter dem Knopf steht. Rein.
 */
export function sichtFilterZahl(sicht: PersonenSicht): number {
  return (
    Number(sicht.ansicht !== SICHT_VORGABE.ansicht) +
    Number(sicht.filter !== SICHT_VORGABE.filter) +
    Number(sicht.abgeschlossen !== SICHT_VORGABE.abgeschlossen)
  );
}

export const FILTER_OPTIONEN: readonly { wert: PersonenFilter; label: string }[] = [
  { wert: 'alle', label: 'Alle' },
  // Dasselbe Wort wie die Statusspalte (`personStatus`), nicht „Neu“ (LFH-963).
  { wert: 'erfasst', label: 'Erfasst' },
  { wert: 'vermisst', label: 'Vermisst' },
  { wert: 'betroffen', label: 'Betroffen' },
  { wert: 'verstorben', label: 'Verstorben' },
];

/** Trifft der Statusfilter die Person? */
function trifftFilter(p: Pick<Person, 'status'>, filter: PersonenFilter): boolean {
  return filter === 'alle' || p.status === filter;
}

/**
 * Zeilenmenge einer Sicht. Das Raster filtert NICHT nach Sichtung, es GRUPPIERT danach.
 *
 * `behalten`: Personen, deren Lücke gerade aus der Zeile geschlossen wurde (LLH-1130). Unter „Nur
 * Lücken zeigen“ bleiben sie stehen und zeigen den neuen Wert, statt unter dem Finger zu
 * verschwinden; die Seite räumt die Menge, sobald sich die Sicht ändert.
 */
export function filterPersonen(
  alle: readonly Person[],
  sicht: PersonenSicht,
  behalten?: ReadonlySet<number>,
): readonly Person[] {
  return alle.filter(
    (p) =>
      trifftFilter(p, sicht.filter) &&
      (sicht.abgeschlossen || !istAbgeschlossen(p)) &&
      (!sicht.nurLuecken || hatLuecke(p) || (behalten?.has(p.id) ?? false)),
  );
}

/**
 * Die Sicht, in der eine gerade erfasste Person SICHTBAR ist — mit so wenig Eingriff wie
 * nötig: ein unpassender Filter fällt auf „Alle", der Lücken-Filter nur, wenn die Person keine
 * Lücke hat. Die Ansicht bleibt (das Raster zeigt jede Person).
 */
export function sichtFuerNeuePerson(sicht: PersonenSicht, p: Person): PersonenSicht {
  const filter = trifftFilter(p, sicht.filter) ? sicht.filter : 'alle';
  const nurLuecken = sicht.nurLuecken && hatLuecke(p);
  if (filter === sicht.filter && nurLuecken === sicht.nurLuecken) return sicht;
  return { ...sicht, filter, nurLuecken };
}

/** Rasterschlüssel einer Person: ihre Sichtung oder `'ohne'`. */
export function rasterSchluessel(p: Pick<Person, 'aktuelle_sichtung'>): string {
  return personSichtung(p.aktuelle_sichtung) ?? 'ohne';
}

/**
 * Kandidaten für einen Vermisst-Abgleich: betroffen oder verstorben und nicht storniert — eine
 * stornierte Person stünde sonst unauffällig in der Auswahl.
 */
export function gefundenePersonen(alle: readonly Person[]): readonly Person[] {
  return alle.filter(
    (p) => (p.status === 'betroffen' || p.status === 'verstorben') && !p.storniert_at,
  );
}
