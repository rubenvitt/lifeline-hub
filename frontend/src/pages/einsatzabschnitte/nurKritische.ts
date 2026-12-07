import type { Einsatzabschnitt } from '../../api/types';
import type { GliederungKnoten } from './gliederungDragKern';

/**
 * Ist dieser Abschnitt kritisch? Die eine Regel für die Alarmzeile („kritisch: …“,
 * `lage/useAlarmZeile.ts`) und für die Gliederung unter `?nur=kritisch` (LLH-2428, ADR-0161).
 */
export function isKritisch(a: Pick<Einsatzabschnitt, 'lagezustand'>): boolean {
  return a.lagezustand === 'kritisch';
}

/**
 * Die Gliederung, eingegrenzt auf die kritischen Abschnitte und ihre Vorfahren (LLH-2428,
 * ADR-0161): das Ziel des Hinweises „n Abschnitte kritisch“. Die Vorfahren bleiben, damit der Ort
 * in der Gliederung lesbar ist; Geschwister und Kinder ohne kritischen Nachfahren fallen weg.
 * `kritisch` kommt aus dem frischen Bestand, nicht aus dem gehaltenen Baum: der Lagezustand ist
 * Inhalt, kein Ort.
 */
export function nurKritische(
  knoten: readonly GliederungKnoten[],
  kritisch: ReadonlySet<number>,
): GliederungKnoten[] {
  return knoten.flatMap((k) => {
    const kinder = nurKritische(k.kinder, kritisch);
    return kritisch.has(k.abschnitt.id) || kinder.length > 0 ? [{ ...k, kinder }] : [];
  });
}

/** Der erste kritische Abschnitt in Gliederungsfolge (Tiefe zuerst), sonst `null`. */
export function ersterKritischer(
  knoten: readonly GliederungKnoten[],
  kritisch: ReadonlySet<number>,
): number | null {
  for (const k of knoten) {
    if (kritisch.has(k.abschnitt.id)) return k.abschnitt.id;
    const darunter = ersterKritischer(k.kinder, kritisch);
    if (darunter != null) return darunter;
  }
  return null;
}
