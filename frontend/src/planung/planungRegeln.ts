import type { FormRule } from 'antd';
import { ABLOESUNG_RHYTHMUS_MAX_MINUTEN, PLANUNG_ZEITRAUM_MAX_TAGE } from '../api/eingabegrenzen';
import type { Zeitraum } from '../anzeige/ZeitpunktEingabe';
import { dauerMinuten, dauerRegel } from '../abloesung/dauer';

/**
 * Prüfungen der Vorplanung wie der Server (LLH-1585, `planung::repo::check_zeitraum`,
 * `abloesung::schichtplan::{MAX_DIENST_BEREICH, MIN_RUHE_BEREICH}`).
 */

/** Höchstdauer im Dienst ohne eigenen Wert (Server: 720 min). */
export const MAX_DIENST_VORGABE = 720;
/** Mindestruhe ohne eigenen Wert (Server: 480 min). */
export const MIN_RUHE_VORGABE = 480;

const TAG_MS = 24 * 60 * 60_000;
/**
 * Spiel beim Zählen der Tage: über das Ende der Sommerzeit dauern 14 Kalendertage 14 Tage und
 * eine Stunde. Ohne das Spiel nennte der Hinweis einen Tag zu viel.
 */
const ZEITUMSTELLUNG_MS = 60 * 60_000;

/**
 * Bis zu so vielen Tagen ist ein Zeitraum üblich (LLH-2425). Nur Oberfläche: der Server nimmt
 * längere an, die Rückfrage stellt {@link zeitraumUngewoehnlich}.
 */
export const PLANUNG_ZEITRAUM_UEBLICH_TAGE = 14;

/**
 * Ein Zeitraum, der möglich, aber vermutlich ein Versehen ist (`frontend/AGENTS.md`, „Drei Sorten
 * Grenze“): länger als {@link PLANUNG_ZEITRAUM_UEBLICH_TAGE} Tage (mit einer Stunde Spiel für die
 * Zeitumstellung). Der Grund nennt die angefangenen Tage. Was {@link zeitraumRegel} sperrt (unvollständig, verkehrt, über
 * `PLANUNG_ZEITRAUM_MAX_TAGE`), ist nicht ungewöhnlich.
 */
export function zeitraumUngewoehnlich(z: Zeitraum | null | undefined): string | null {
  if (!z || !z[0] || !z[1]) return null;
  const dauer = z[1].valueOf() - z[0].valueOf();
  if (dauer <= PLANUNG_ZEITRAUM_UEBLICH_TAGE * TAG_MS + ZEITUMSTELLUNG_MS) return null;
  // Über der Sperre nennt die Regel den Grund; zwei Hinweise am selben Feld wären einer zu viel.
  if (dauer > PLANUNG_ZEITRAUM_MAX_TAGE * TAG_MS) return null;
  const tage = Math.ceil((dauer - ZEITUMSTELLUNG_MS) / TAG_MS);
  return `umfasst ${tage} Tage, üblich sind höchstens ${PLANUNG_ZEITRAUM_UEBLICH_TAGE}`;
}

/** Beginn und Ende, Ende nach Beginn, höchstens `PLANUNG_ZEITRAUM_MAX_TAGE` Tage (Sperre). */
export const zeitraumRegel: FormRule = {
  validator: (_, z: Zeitraum | null | undefined) => {
    if (!z || !z[0] || !z[1]) return Promise.reject(new Error('Beginn und Ende angeben'));
    const dauer = z[1].valueOf() - z[0].valueOf();
    if (dauer <= 0) return Promise.reject(new Error('Das Ende muss nach dem Beginn liegen'));
    if (dauer > PLANUNG_ZEITRAUM_MAX_TAGE * TAG_MS)
      return Promise.reject(new Error(`Höchstens ${PLANUNG_ZEITRAUM_MAX_TAGE} Tage`));
    return Promise.resolve();
  },
};

export const maxDienstRegel = dauerRegel({ pflicht: false, min: 60, max: 1_440 });
export const minRuheRegel = dauerRegel({ pflicht: false, min: 0, max: 1_440 });
/**
 * Schichtlänge eines Postens wie die Länge je Schicht beim Erzeugen (10 min bis 7 Tage, Raster
 * 5 min; Server `zerlegung::pruefe_laenge`). Über 24 h fragt der Dialog nach (LLH-2424).
 */
export const schichtlaengeRegeln: FormRule[] = [
  dauerRegel({ pflicht: false, min: 10, max: ABLOESUNG_RHYTHMUS_MAX_MINUTEN }),
  {
    validator: (_, wert: string | undefined) => {
      const m = dauerMinuten(wert);
      return m != null && m % 5 !== 0
        ? Promise.reject(new Error('Auf volle 5 Minuten'))
        : Promise.resolve();
    },
  },
];
