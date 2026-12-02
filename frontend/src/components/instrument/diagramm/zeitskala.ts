/**
 * Zeitskala des Diagramm-Baukastens (LLH-2359, ADR-0139): Zeitfenster, Lage auf der x-Achse,
 * Jetzt-Linie und Stunden-Ticks. Rein, ohne React; jede Festlegung in `zeitskala.test.ts`.
 *
 * Festlegungen:
 *  - **Ein Fenster ist fest**, nicht die Spanne der Daten, wo die Zeit selbst Aussage ist:
 *    {@link fensterBisJuengstem} (Pegel: 24 h bis zum jüngsten Punkt) und {@link stundenFenster}
 *    (Lagebild-Verlauf: n volle Stunden bis zur laufenden). Eine junge Reihe steht dann rechts,
 *    statt gedehnt; sonst sähe ein Anstieg über drei Stunden aus wie einer über einen Tag.
 *  - {@link fensterUeber} spannt erste bis letzte Meldung (Stufenlinie): dort ist die Reihe
 *    selbst das Thema, ein festes Fenster ließe sie zur Linie am Rand schrumpfen.
 *  - **Stunden gelten in der Anzeigezone.** Grenzen sind dort und in UTC dieselben Augenblicke,
 *    außer bei Zonen mit halbem Versatz; deshalb über die Zone.
 */
import dayjs from 'dayjs';
import { inZone, type AnzeigeKonventionen } from '../../../anzeige/format';
import { stunde as stundeDerZone } from '../../../anzeige/zeitDarstellung';

const STUNDE_MS = 60 * 60_000;

/** Ein Zeitfenster in ms seit Epoche (UTC), `von < bis`. */
export interface Zeitfenster {
  von: number;
  bis: number;
}

/** Festes Fenster der Breite `dauerMs`, das am jüngsten Zeitpunkt endet. */
export function fensterBisJuengstem(juengster: number, dauerMs: number): Zeitfenster {
  return { von: juengster - dauerMs, bis: juengster };
}

/** Fenster über die Spanne `t0`–`t1`; `null` ohne Spanne (ein Zeitpunkt ist keine Achse). */
export function fensterUeber(t0: number, t1: number): Zeitfenster | null {
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return null;
  return { von: t0, bis: t1 };
}

/** Lage eines Zeitpunkts im Feld `0 … breite`; außerhalb des Fensters außerhalb des Felds. */
export function zeitX(fenster: Zeitfenster, t: number, breite: number): number {
  return ((t - fenster.von) / (fenster.bis - fenster.von)) * breite;
}

/** Lage der Jetzt-Linie; `null`, wenn jetzt nicht im Fenster liegt. */
export function jetztX(fenster: Zeitfenster, jetzt: number, breite: number): number | null {
  if (jetzt < fenster.von || jetzt > fenster.bis) return null;
  return zeitX(fenster, jetzt, breite);
}

/** Eine volle Stunde als Band einer Säulenreihe. */
export interface Stundenband {
  /** Beginn der Stunde in ms (UTC). */
  beginn: number;
  /** Stunde der Anzeigezone, zweistellig („14“). */
  stunde: string;
  /** Die Stunde läuft noch (das letzte Band). */
  laufend: boolean;
}

/**
 * Festes Fenster aus `anzahl` vollen Stunden der Anzeigezone, das mit der laufenden Stunde endet
 * (das Fenster reicht bis zu ihrem Ende), dazu die Stunden als Bänder, älteste zuerst.
 */
export function stundenFenster(
  jetzt: number,
  anzahl: number,
  konv: AnzeigeKonventionen,
): { fenster: Zeitfenster; baender: Stundenband[] } {
  const jetztWire = dayjs(jetzt).utc().format('YYYY-MM-DD HH:mm:ss');
  const laufendBeginn = inZone(jetztWire, konv).startOf('hour').valueOf();
  const von = laufendBeginn - (anzahl - 1) * STUNDE_MS;
  const baender = Array.from({ length: anzahl }, (_, i) => {
    const beginn = von + i * STUNDE_MS;
    return { beginn, stunde: stundeDerZone(dayjs(beginn), konv), laufend: i === anzahl - 1 };
  });
  return { fenster: { von, bis: laufendBeginn + STUNDE_MS }, baender };
}

/** Index des Stundenbands, in das `t` fällt; `null` außerhalb des Fensters. */
export function bandVon(fenster: Zeitfenster, anzahl: number, t: number): number | null {
  if (!Number.isFinite(t) || t < fenster.von || t >= fenster.bis) return null;
  return Math.min(
    anzahl - 1,
    Math.floor((t - fenster.von) / ((fenster.bis - fenster.von) / anzahl)),
  );
}

/** Ein Tick der Zeitachse: Zeitpunkt und Beschriftung (Stunde der Anzeigezone). */
export interface Zeittick {
  t: number;
  stunde: string;
}

/**
 * Volle Stunden im Fenster (einschließlich der Ränder), jede `schritt`-te nach der Uhr der
 * Anzeigezone (bei `schritt` 2: 08, 10, 12 …, nicht „jede zweite ab Fensterbeginn“).
 */
export function stundenTicks(
  fenster: Zeitfenster,
  konv: AnzeigeKonventionen,
  schritt = 1,
): Zeittick[] {
  const anfangWire = dayjs(fenster.von).utc().format('YYYY-MM-DD HH:mm:ss');
  const erste = inZone(anfangWire, konv).startOf('hour');
  let t = erste.valueOf() < fenster.von ? erste.valueOf() + STUNDE_MS : erste.valueOf();
  const ticks: Zeittick[] = [];
  for (; t <= fenster.bis; t += STUNDE_MS) {
    const stunde = stundeDerZone(dayjs(t), konv);
    if (Number(stunde) % schritt === 0) ticks.push({ t, stunde });
  }
  return ticks;
}
