import { type AnzeigeKonventionen, formatDistanz, formatKoordinate } from '../../anzeige/format';
import type { ZoneErwartetEingabe, ZonePatch } from '../../api/lagezonen';
import type { FreiesZeichen, FreiesZeichenPatch, LageZone } from '../../api/types';
import { zoneTypLabel } from './zonenStil';

/**
 * Feld-CAS an Flächen und freien Zeichen der Karte (LLH-2745): die Altwerte eines Patches aus dem
 * Stand, den die Handlung gesehen hat, und die Wörter der Rückfrage „Zwischenzeitlich geändert“.
 * Gleiche Form wie an den Punkten der Lage (LLH-1945): nur gesendete Felder gehen mit.
 */

/**
 * Ausgang einer Änderung an Fläche oder Zeichen mit Feld-CAS: `verworfen` heißt, der frische Stand
 * liegt im Cache und die Eingabe weicht ihm; `offen` (Escape) lässt sie stehen.
 */
export type KartenSpeicherErgebnis = 'gespeichert' | 'verworfen' | 'offen';

const KREIS = ['kreis_radius_m', 'kreis_mitte_lat', 'kreis_mitte_lon'] as const;

/**
 * Altwerte der Felder, die `patch` schreibt, aus `zone`. Ein Kreis-Patch vergleicht den Kreis ganz
 * (Mitte und Radius), wie der Server es verlangt; hat die Zone keinen Kreis, geht er ohne Altwert.
 * `undefined`, wenn nichts zu vergleichen ist.
 */
export function zonenAltwert(zone: LageZone, patch: ZonePatch): ZoneErwartetEingabe | undefined {
  const e: ZoneErwartetEingabe = {};
  if (patch.typ !== undefined) e.typ = zone.typ;
  if (patch.label !== undefined) e.label = zone.label ?? null;
  if (patch.farbe !== undefined) e.farbe = zone.farbe ?? null;
  if (patch.notiz !== undefined) e.notiz = zone.notiz ?? null;
  if (patch.gefahrengebiet_id !== undefined) e.gefahrengebiet_id = zone.gefahrengebiet_id ?? null;
  if (patch.ansicht_id !== undefined) e.ansicht_id = zone.ansicht_id ?? null;
  if (patch.evakuierungsbezirk_id !== undefined)
    e.evakuierungsbezirk_id = zone.evakuierungsbezirk_id ?? null;
  if (patch.geometrie !== undefined) e.geometrie = zone.geometrie;
  const kreisPatch = KREIS.some((f) => patch[f] !== undefined);
  if (
    kreisPatch &&
    zone.kreis_radius_m != null &&
    zone.kreis_mitte_lat != null &&
    zone.kreis_mitte_lon != null
  ) {
    e.kreis_radius_m = zone.kreis_radius_m;
    e.kreis_mitte_lat = zone.kreis_mitte_lat;
    e.kreis_mitte_lon = zone.kreis_mitte_lon;
  }
  return Object.keys(e).length > 0 ? e : undefined;
}

/** Altwerte eines Zeichen-Patches aus dem gesehenen Zeichen. */
export function zeichenAltwert(
  zeichen: FreiesZeichen,
  patch: FreiesZeichenPatch,
): FreiesZeichenPatch['erwartet'] {
  const e: NonNullable<FreiesZeichenPatch['erwartet']> = {};
  if (patch.zeichen_spec !== undefined) e.zeichen_spec = zeichen.zeichen_spec ?? undefined;
  if (patch.label !== undefined) e.label = zeichen.label ?? null;
  if (patch.ansicht_id !== undefined) e.ansicht_id = zeichen.ansicht_id ?? null;
  // Eine Altzeile (Hülle aus Migration 0192) hat keine Spec: dann vergleicht nur die Bezeichnung.
  if (e.zeichen_spec === undefined) delete e.zeichen_spec;
  return Object.keys(e).length > 0 ? e : undefined;
}

/** Name der Angabe, die ein Zonen-Patch schreibt, für die Rückfrage. */
function zonenFeldEtikett(patch: ZonePatch): string {
  if (patch.geometrie !== undefined) return 'Form';
  if (KREIS.some((f) => patch[f] !== undefined)) return 'Kreis';
  if (patch.typ !== undefined) return 'Art';
  if (patch.label !== undefined) return 'Bezeichnung';
  if (patch.farbe !== undefined) return 'Farbe';
  if (patch.notiz !== undefined) return 'Notiz';
  if (patch.gefahrengebiet_id !== undefined) return 'Gefahrengebiet';
  if (patch.evakuierungsbezirk_id !== undefined) return 'Bezirk';
  if (patch.ansicht_id !== undefined) return 'Ansicht';
  return 'Fläche';
}

/** „Bezeichnung von „Sperrzone Nord““: Angabe und Zone, wie Inspector und Karte sie nennen. */
export function zonenEtikett(zone: LageZone, patch: ZonePatch): string {
  const name = zone.label?.trim() || zoneTypLabel(zone.typ);
  return `${zonenFeldEtikett(patch)} von „${name}“`;
}

/** Lesbarer Text des fremden Stands (nie leer: `leer` fängt „ohne Angabe“ vorher ab). */
export function zonenText(w: ZoneErwartetEingabe, konv?: AnzeigeKonventionen): string {
  if (w.geometrie !== undefined) return 'anders gezeichnet';
  if (w.kreis_radius_m !== undefined && w.kreis_mitte_lat !== undefined) {
    const mitte = formatKoordinate(w.kreis_mitte_lat, w.kreis_mitte_lon as number, konv);
    return `${formatDistanz(w.kreis_radius_m, konv)} um ${mitte}`;
  }
  if (w.typ !== undefined) return zoneTypLabel(w.typ);
  if (w.label != null) return w.label;
  if (w.farbe != null) return w.farbe;
  if (w.notiz != null) return w.notiz;
  // Kennungen (Gebiet, Bezirk, Ansicht) nennt der frische Stand nicht mit Namen.
  return 'anders zugeordnet';
}

/**
 * Leer heißt „ohne Angabe“ — außer bei der Ansicht: `null` ist dort „auf allen Ansichten“, eine
 * Angabe wie jede andere.
 */
export function zonenLeer(w: ZoneErwartetEingabe): boolean {
  if (w.ansicht_id !== undefined) return false;
  return Object.values(w).every((v) => v == null);
}

/** Name der Angabe eines Zeichen-Patches. */
export function zeichenEtikett(zeichen: FreiesZeichen, patch: FreiesZeichenPatch): string {
  const feld =
    patch.zeichen_spec !== undefined
      ? 'Zeichen'
      : patch.label !== undefined
        ? 'Bezeichnung'
        : 'Ansicht';
  const name = zeichen.label?.trim();
  return name ? `${feld} von „${name}“` : `${feld} des Zeichens`;
}

/** Lesbarer Text eines Zeichen-Stands. */
export function zeichenText(w: NonNullable<FreiesZeichenPatch['erwartet']>): string {
  if (w.zeichen_spec !== undefined) return 'anderes Zeichen';
  if (w.label != null) return w.label;
  return 'anders zugeordnet';
}

/** Wie {@link zonenLeer}: die Ansicht `null` ist „auf allen“. */
export function zeichenLeer(w: NonNullable<FreiesZeichenPatch['erwartet']>): boolean {
  if (w.ansicht_id !== undefined) return false;
  return Object.values(w).every((v) => v == null);
}
