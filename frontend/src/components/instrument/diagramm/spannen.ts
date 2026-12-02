/**
 * Spannenbalken des Diagramm-Baukastens (LLH-2359, ADR-0139): je Vorgang eine Zeile, je Phase
 * ein Balken auf der Zeitachse (Vorgangs-Wasserfall LLH-2360, Kräfteverlauf LLH-2297,
 * Einsatzdauer LLH-2362). Rein; Festlegungen in `spannen.test.ts`.
 *
 *  - **Eine offene Phase reicht bis jetzt** und ist als offen markiert (gestrichelt gezeichnet):
 *    Sie hat kein Ende, nur ein „bisher“.
 *  - Was vor oder nach dem Fenster liegt, wird am Rand abgeschnitten und so markiert; ein Balken
 *    ganz außerhalb entfällt. Mindestbreite 1 px, damit eine kurze Phase nicht verschwindet.
 *  - Die Dauer einer Zeile läuft vom Beginn der ersten Phase bis zum Ende der letzten, bei
 *    offener letzter Phase bis jetzt.
 */
import { zeitX, type Zeitfenster } from './zeitskala';

export interface Phase<T extends string> {
  von: number;
  /** `null`: noch offen. */
  bis: number | null;
  ton: T;
}

export interface Phasenbalken<T extends string> {
  x0: number;
  x1: number;
  ton: T;
  offen: boolean;
  /** Links bzw. rechts am Fensterrand abgeschnitten. */
  abgeschnittenLinks: boolean;
  abgeschnittenRechts: boolean;
}

export interface Spannenzeile<T extends string> {
  /** Oberkante der Zeile. */
  y: number;
  /** Oberkante und Höhe des Balkens, mittig in der Zeile. */
  balkenY: number;
  balkenHoehe: number;
  balken: Phasenbalken<T>[];
  /** Beginn bis Ende (offen: bis jetzt) in ms; `null` ohne Phase. */
  dauerMs: number | null;
  offen: boolean;
}

export function spannenGeometrie<T extends string>(
  zeilen: readonly (readonly Phase<T>[])[],
  fenster: Zeitfenster,
  jetzt: number,
  breite: number,
  { zeilenHoehe, balkenHoehe }: { zeilenHoehe: number; balkenHoehe: number },
): Spannenzeile<T>[] {
  const hoch = Math.min(balkenHoehe, zeilenHoehe);
  return zeilen.map((phasen, i) => {
    const y = i * zeilenHoehe;
    const balken: Phasenbalken<T>[] = [];
    for (const p of phasen) {
      const ende = p.bis ?? jetzt;
      const roh0 = zeitX(fenster, p.von, breite);
      const roh1 = zeitX(fenster, ende, breite);
      if (roh1 < 0 || roh0 > breite || !(ende >= p.von)) continue;
      const x0 = Math.max(0, roh0);
      const x1 = Math.max(x0 + 1, Math.min(breite, roh1));
      balken.push({
        x0,
        x1,
        ton: p.ton,
        offen: p.bis == null,
        abgeschnittenLinks: roh0 < 0,
        abgeschnittenRechts: roh1 > breite,
      });
    }
    const letzte = phasen[phasen.length - 1];
    const offen = letzte != null && letzte.bis == null;
    const dauerMs = phasen.length ? (letzte.bis ?? jetzt) - phasen[0].von : null;
    return { y, balkenY: y + (zeilenHoehe - hoch) / 2, balkenHoehe: hoch, balken, dauerMs, offen };
  });
}
