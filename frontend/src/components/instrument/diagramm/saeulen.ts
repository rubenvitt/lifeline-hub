/**
 * Gestapelte Säulen des Diagramm-Baukastens (LLH-2359, ADR-0139). Rein; Festlegungen in
 * `saeulen.test.ts`.
 *
 *  - Je Band eine Säule über die volle Bandbreite, zwischen den Bändern eine Lücke.
 *  - Teile stapeln in der Folge des Aufrufers von unten nach oben; zwischen zwei Teilen eine Fuge
 *    (Fugenraster), leere Teile entfallen.
 *  - Jeder Teil ist mindestens {@link MINDEST_TEIL} px hoch: eine 1 neben einer 40 bleibt sichtbar.
 *  - Nur das obere Ende ist rund; die Säule steht auf der Grundlinie, mit `sockel` auf dem
 *    Sockelwert ihres Bands (schwebende Schritte des Bilanz-Wasserfalls, LLH-2361).
 */
import { obenRundRechteck } from './pfade';
import type { Wertskala } from './wertskala';

/** Kleinste Höhe eines Teils in px. */
export const MINDEST_TEIL = 2;
/** Radius des oberen Endes in px. */
const RADIUS = 3;

export interface Saeulenteil<K extends string> {
  schluessel: K;
  y: number;
  hoehe: number;
  /** SVG-Pfad (oberster Teil oben rund). */
  d: string;
}

export interface Saeule<K extends string> {
  x: number;
  breite: number;
  /** Oberkante des Stapels; ohne Teile die Grundlinie. */
  oben: number;
  teile: Saeulenteil<K>[];
}

/**
 * Säulen für `baender` (je Band die Werte je Schlüssel) im Feld `breite` über der Grundlinie
 * `hoehe`. `skala` rechnet Werte in Höhen (Skala über dieselbe Höhe, ab 0).
 */
export function saeulenGeometrie<K extends string>(
  baender: readonly Readonly<Record<K, number>>[],
  folge: readonly K[],
  breite: number,
  hoehe: number,
  skala: Wertskala,
  {
    luecke = 2,
    fuge = 2,
    sockel,
    hoechstBreite,
  }: {
    luecke?: number;
    fuge?: number;
    /** Wert, auf dem die Säule je Band steht. */
    sockel?: readonly number[];
    /** Breiteste Säule in px; schmaler als ihr Feld steht sie in dessen Mitte. */
    hoechstBreite?: number;
  } = {},
): Saeule<K>[] {
  const n = baender.length;
  const b = n > 0 ? Math.max(0, (breite - luecke * (n - 1)) / n) : 0;
  return baender.map((werte, i) => {
    const breit = hoechstBreite != null ? Math.min(b, hoechstBreite) : b;
    const x = i * (b + luecke) + (b - breit) / 2;
    const sichtbar = folge.filter((k) => werte[k] > 0);
    const boden = sockel?.[i] ? skala.y(sockel[i]) : hoehe;
    let unterkante = boden;
    const teile = sichtbar.map((schluessel, j) => {
      const h = Math.max(MINDEST_TEIL, hoehe - skala.y(werte[schluessel]));
      const y = unterkante - h;
      unterkante = y - fuge;
      const r = j === sichtbar.length - 1 ? RADIUS : 0;
      return { schluessel, y, hoehe: h, d: obenRundRechteck(x, y, breit, h, r) };
    });
    return { x, breite: breit, oben: teile.length ? teile[teile.length - 1].y : boden, teile };
  });
}
