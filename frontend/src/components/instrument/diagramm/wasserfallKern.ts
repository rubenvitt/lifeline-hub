/**
 * Vorgangs-Wasserfall des Diagramm-Baukastens (LLH-2360, ADR-0139): je Vorgang eine Zeile, je
 * Phase eine Spanne, damit sichtbar wird, wo ein Vorgang hängt. Rein; Festlegungen in
 * `wasserfallKern.test.ts`, gezeichnet von `Wasserfall.tsx` über `spannenGeometrie`.
 *
 *  - **Phasen aus Zeitstempeln** ({@link phasenAusStempeln}): je erreichter Stufe eine Phase vom
 *    vorigen Stand bis zu ihrem Zeitstempel. Fehlt ein Zwischenschritt, geht seine Phase in der
 *    nächsten auf (keine Lücke im Balken); die Ablesung nennt ihn „ohne“. Die erste nicht
 *    erreichte Stufe ist offen und reicht bis jetzt. Eine zurückgenommene Stufe hat keinen
 *    Zeitstempel mehr und ist damit wieder offen.
 *  - **Abbruch** (abgelehnt, zurückgezogen, aufgehoben): keine offene Phase; die Zeile endet mit
 *    einer Strecke vom letzten Stand bis zum Abbruch und trägt rechts das Wort statt der Dauer.
 *  - **Fenster** vom frühesten Beginn bis jetzt, mindestens eine Stunde, mit kleinem Rand rechts,
 *    damit die Jetzt-Linie nicht am Rand klebt.
 */
import { dauer } from '../../../anzeige/dauer';
import type { Phase } from './spannen';
import type { Zeitfenster } from './zeitskala';

const STUNDE_MS = 60 * 60_000;
/** Rand rechts der Jetzt-Linie, Anteil der Spanne. */
const RAND = 0.02;

export interface Abbruch {
  zeit: number;
  /** „abgelehnt“, „zurückgezogen“, „aufgehoben“. */
  wort: string;
}

export interface Vorgangszeile<T extends string> {
  /** Erster Zeitpunkt des Vorgangs (angefordert, erteilt). */
  beginn: number;
  /** Phasen in Folge, lückenlos; höchstens die letzte ist offen. */
  phasen: readonly Phase<T>[];
  /** Ende ohne Abschluss; dann ist keine Phase offen. */
  abbruch?: Abbruch | null;
}

export type Zeilenstand = 'offen' | 'fertig' | 'abbruch';

/** Eine Stufe mit dem Zeitstempel, mit dem sie erreicht ist; `null`: nicht (mehr) erreicht. */
export interface Stempel<T extends string> {
  ton: T;
  bis: number | null;
}

export function phasenAusStempeln<T extends string>(
  beginn: number,
  stufen: readonly Stempel<T>[],
  abgebrochen = false,
): Phase<T>[] {
  let letzteBekannte = -1;
  stufen.forEach((s, i) => {
    if (s.bis != null) letzteBekannte = i;
  });
  const phasen: Phase<T>[] = [];
  let start = beginn;
  for (let i = 0; i < stufen.length; i++) {
    const { ton, bis } = stufen[i];
    if (bis != null) {
      const ende = Math.max(bis, start);
      phasen.push({ von: start, bis: ende, ton });
      start = ende;
    } else if (i > letzteBekannte) {
      if (!abgebrochen) phasen.push({ von: start, bis: null, ton });
      break;
    }
  }
  return phasen;
}

/**
 * Phasen nach dem Stand des Vorgangs: `erreicht` ist die Zahl der Stufen, die sein Status trägt.
 * Ein Zeitstempel über dem Stand gilt nicht; eine erreichte Stufe ohne Zeitstempel (Altbestand)
 * geht in der nächsten Phase auf, statt offen zu erscheinen, und ist jede Stufe erreicht, ist
 * nichts offen. Abgebrochen zählen alle Zeitstempel, die da sind.
 */
export function phasenNachStand<T extends string>(
  beginn: number,
  stufen: readonly Stempel<T>[],
  erreicht: number,
  abgebrochen = false,
): Phase<T>[] {
  const grenze = abgebrochen ? stufen.length : Math.min(erreicht, stufen.length);
  const phasen = phasenAusStempeln(
    beginn,
    stufen.map((s, i) => ({ ton: s.ton, bis: i < grenze ? s.bis : null })),
    abgebrochen,
  );
  const letzte = phasen[phasen.length - 1];
  if (letzte && letzte.bis == null) {
    const i = stufen.findIndex((s) => s.ton === letzte.ton);
    // Erreicht, aber ohne Zeitstempel: die offene Phase ist die nach dem Stand.
    if (i < grenze) {
      if (grenze >= stufen.length) phasen.pop();
      else phasen[phasen.length - 1] = { ...letzte, ton: stufen[grenze].ton };
    }
  }
  return phasen;
}

export function zeilenStand<T extends string>(z: Vorgangszeile<T>): Zeilenstand {
  if (z.abbruch) return 'abbruch';
  const letzte = z.phasen[z.phasen.length - 1];
  return letzte && letzte.bis == null ? 'offen' : 'fertig';
}

/** Ende der Zeile: Abbruch, Ende der letzten Phase, bei offener jetzt. */
function zeilenEnde<T extends string>(z: Vorgangszeile<T>, jetzt: number): number {
  if (z.abbruch) return z.abbruch.zeit;
  const letzte = z.phasen[z.phasen.length - 1];
  if (!letzte) return z.beginn;
  return letzte.bis ?? jetzt;
}

export function zeilenDauerMs<T extends string>(z: Vorgangszeile<T>, jetzt: number): number {
  return Math.max(0, zeilenEnde(z, jetzt) - z.beginn);
}

const dauerText = (ms: number) => dauer(Math.floor(ms / 60_000));

/** Was rechts neben der Zeile steht: Dauer, offen mit Dauer bis jetzt, oder das Abbruchwort. */
export function zeilenWert<T extends string>(
  z: Vorgangszeile<T>,
  jetzt: number,
): { text: string; offen: boolean } {
  if (z.abbruch) return { text: z.abbruch.wort, offen: false };
  return { text: dauerText(zeilenDauerMs(z, jetzt)), offen: zeilenStand(z) === 'offen' };
}

/** Strecke vom letzten Stand bis zum Abbruch; `null` ohne Abbruch. */
export function abbruchStrecke<T extends string>(
  z: Vorgangszeile<T>,
): { von: number; bis: number } | null {
  if (!z.abbruch) return null;
  const letzte = z.phasen[z.phasen.length - 1];
  const von = letzte?.bis ?? z.beginn;
  return { von, bis: Math.max(von, z.abbruch.zeit) };
}

export function wasserfallFenster<T extends string>(
  zeilen: readonly Vorgangszeile<T>[],
  jetzt: number,
): Zeitfenster | null {
  if (zeilen.length === 0) return null;
  let von = Math.min(...zeilen.map((z) => z.beginn));
  const bis = Math.max(jetzt, ...zeilen.map((z) => zeilenEnde(z, jetzt)));
  if (bis - von < STUNDE_MS) von = bis - STUNDE_MS;
  return { von, bis: bis + (bis - von) * RAND };
}

/** Eine Zeile der Ablesung: je Stufe der Reihe, dazu der Abbruch (ohne `ton`). */
export interface PhasenAblesezeile<T extends string> {
  ton?: T;
  wort: string;
  wert: string;
}

/**
 * Ablesung einer Zeile, je Stufe der `reihe`: erreichte mit Beginn–Ende und Dauer, die offene
 * mit „seit“ und Dauer bis jetzt, eine übersprungene „ohne“, eine nicht erreichte „—“.
 */
export function phasenAblesung<T extends string>(
  z: Vorgangszeile<T>,
  reihe: readonly T[],
  worte: Record<T, string>,
  jetzt: number,
  uhr: (ms: number) => string,
): PhasenAblesezeile<T>[] {
  const erreicht = new Set(z.phasen.map((p) => p.ton));
  const spaeteste = Math.max(-1, ...z.phasen.map((p) => reihe.indexOf(p.ton)));
  const zeilen: PhasenAblesezeile<T>[] = reihe.map((ton, i) => {
    const p = z.phasen.find((x) => x.ton === ton);
    if (p) {
      const wert =
        p.bis == null
          ? `seit ${uhr(p.von)} · offen ${dauerText(jetzt - p.von)}`
          : `${uhr(p.von)}–${uhr(p.bis)} · ${dauerText(p.bis - p.von)}`;
      return { ton, wort: worte[ton], wert };
    }
    return { ton, wort: worte[ton], wert: !erreicht.has(ton) && i < spaeteste ? 'ohne' : '—' };
  });
  if (z.abbruch) zeilen.push({ wort: z.abbruch.wort, wert: uhr(z.abbruch.zeit) });
  return zeilen;
}

/** Platz einer Beschriftung der Achse („2000“ in Mono mit Abstand). */
const BESCHRIFTUNG_PX = 56;

/**
 * Stundenschritt der Achse: höchstens acht Beschriftungen, und nur so viele, wie nebeneinander
 * Platz haben (am Handy liefen sie sonst ineinander).
 */
export function stundenSchritt(spanneMs: number, breite: number): number {
  const stunden = spanneMs / 3_600_000;
  const hoechstens = Math.max(1, Math.min(8, Math.floor(breite / BESCHRIFTUNG_PX)));
  for (const s of [1, 2, 3, 4, 6, 12]) if (stunden / s <= hoechstens) return s;
  return 24;
}
