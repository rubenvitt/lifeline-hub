import type { QueryClient } from '@tanstack/react-query';
import {
  aktualisiereFreiesZeichen,
  legeFreiesZeichenAn,
  loescheFreiesZeichen,
  verschiebeFreiesZeichen,
} from '../../api/freieZeichen';
import {
  aktualisiereZone,
  legeZoneAn,
  loescheZone,
  type ZoneNeu,
  type ZonePatch,
} from '../../api/lagezonen';
import {
  createPlanSymbol,
  createPlanZone,
  deletePlanSymbol,
  deletePlanZone,
  updatePlanSymbol,
  updatePlanZone,
} from '../../api/planungen';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import type {
  FreiesZeichen,
  FreiesZeichenPatch,
  LageZone,
  NeuesFreiesZeichen,
  PlanSymbol,
  PlanSymbolPatch,
  PlanZone,
  PlanZoneBody,
  PlanZonePatch,
  ZoneTyp,
} from '../../api/types';

/**
 * Wohin die Karte zeichnet (LLH-2582, ADR-0181): an einen Einsatz (Lagekarte) oder an eine
 * Planung (Karte der Planung). Die Lagekarte und die Karte der Planung teilen Werkzeuge, Modi und
 * Quittungen (`useKartenInteraktion`); nur die Schreibwege und die Fächer, die danach frisch sein
 * müssen, stehen hier. Die Formen sind die der Lagekarte (`ZoneNeu`, `ZonePatch`,
 * `NeuesFreiesZeichen`); die Ablage der Planung setzt sie in die englischen Felder ihrer Routen um.
 *
 * Die Ablage reist mit einer laufenden Handlung: „Rückgängig“ löscht dort, wo angelegt wurde, auch
 * nach einem Wechsel des Einsatzes.
 */
export interface ZeichnungsAblage {
  /** Wohin, als Kennung (`einsatz:1`, `planung:7`): eine laufende Handlung erkennt so „ihre“ Ablage. */
  schluessel: string;
  zoneAnlegen(neu: ZoneNeu): Promise<unknown>;
  zoneAendern(id: number, patch: ZonePatch): Promise<unknown>;
  zoneLoeschen(id: number): Promise<unknown>;
  /** Fächer der Zonen frisch; `mitBezirk`: die Evakuierung zählt eine Fläche mehr. */
  zonenFrisch(mitBezirk?: boolean): Promise<unknown>;
  zeichenAnlegen(neu: NeuesFreiesZeichen): Promise<{ id: number }>;
  zeichenAendern(id: number, patch: FreiesZeichenPatch): Promise<unknown>;
  zeichenLoeschen(id: number): Promise<unknown>;
  zeichenFrisch(): Promise<unknown>;
  /** Nur am Einsatz: Ansichten gibt es an einer Planung nicht. */
  zeichenVerschieben?(id: number, ansichtId: number | null): Promise<unknown>;
}

/** Die Lagekarte eines Einsatzes: Ansicht und Bezirk gehen mit, Gefahrengebiete frisch dazu. */
export function einsatzAblage(qc: QueryClient, einsatzId: number): ZeichnungsAblage {
  return {
    schluessel: `einsatz:${einsatzId}`,
    zoneAnlegen: (neu) => legeZoneAn(einsatzId, neu),
    zoneAendern: (id, patch) => aktualisiereZone(einsatzId, id, patch),
    zoneLoeschen: (id) => loescheZone(einsatzId, id),
    // Beide Fächer: das Anlegen einer `gefahrengebiet`-Zone legt serverseitig eine neue Gruppe an.
    // Ohne die zweite Invalidierung kennt die veraltete Gebiets-Liste die `gefahrengebiet_id` der
    // frischen Zone nicht, und die Karte beschriftet „Stufe unbekannt", bis ein fremder Refetch
    // kommt (sichtbar nur bei hängendem Live-Strom).
    zonenFrisch: (mitBezirk) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: einsatzKeys.zonen(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.gefahrengebiete(einsatzId) }),
        ...(mitBezirk
          ? [qc.invalidateQueries({ queryKey: einsatzKeys.evakuierung(einsatzId) })]
          : []),
      ]),
    zeichenAnlegen: (neu) => legeFreiesZeichenAn(einsatzId, neu),
    zeichenAendern: (id, patch) => aktualisiereFreiesZeichen(einsatzId, id, patch),
    zeichenLoeschen: (id) => loescheFreiesZeichen(einsatzId, id),
    zeichenFrisch: () => qc.invalidateQueries({ queryKey: einsatzKeys.freieZeichen(einsatzId) }),
    zeichenVerschieben: (id, ansichtId) => verschiebeFreiesZeichen(einsatzId, id, ansichtId),
  };
}

/** Body einer Zone der Planung aus der Form der Lagekarte; Ansicht und Bezirk fallen weg. */
export function planZoneBody(neu: ZoneNeu): PlanZoneBody {
  return {
    kind: neu.typ,
    ...(neu.kreis
      ? {
          circle: {
            center_lat: neu.kreis.mitte_lat,
            center_lon: neu.kreis.mitte_lon,
            radius_m: neu.kreis.radius_m,
          },
        }
      : { geometry_type: neu.geometrie_typ, geometry: neu.geometrie }),
    ...(neu.label !== undefined ? { label: neu.label } : {}),
    ...(neu.farbe !== undefined ? { color: neu.farbe } : {}),
    ...(neu.notiz !== undefined ? { note: neu.notiz } : {}),
  };
}

/** Patch einer Zone der Planung; nur gesendete Felder gehen hinaus (`null` leert). */
export function planZonePatch(patch: ZonePatch): PlanZonePatch {
  const aus: PlanZonePatch = {};
  if (patch.typ !== undefined) aus.kind = patch.typ;
  if (patch.label !== undefined) aus.label = patch.label;
  if (patch.farbe !== undefined) aus.color = patch.farbe;
  if (patch.notiz !== undefined) aus.note = patch.notiz;
  if (patch.kreis_radius_m !== undefined) aus.circle_radius_m = patch.kreis_radius_m;
  if (patch.kreis_mitte_lat !== undefined) aus.circle_center_lat = patch.kreis_mitte_lat;
  if (patch.kreis_mitte_lon !== undefined) aus.circle_center_lon = patch.kreis_mitte_lon;
  if (patch.geometrie !== undefined) aus.geometry = patch.geometrie;
  return aus;
}

/** Patch eines Zeichens der Planung; nur gesendete Felder. */
export function planSymbolPatch(patch: FreiesZeichenPatch): PlanSymbolPatch {
  const aus: PlanSymbolPatch = {};
  if (patch.zeichen_spec !== undefined) aus.symbol_spec = patch.zeichen_spec;
  if (patch.label !== undefined) aus.label = patch.label;
  return aus;
}

/** Die Karte einer Planung: alles hängt unter dem Präfix der Planung (live über `planung`). */
export function planungAblage(qc: QueryClient, planungId: number): ZeichnungsAblage {
  return {
    schluessel: `planung:${planungId}`,
    zoneAnlegen: (neu) => createPlanZone(planungId, planZoneBody(neu)),
    zoneAendern: (id, patch) => updatePlanZone(planungId, id, planZonePatch(patch)),
    zoneLoeschen: (id) => deletePlanZone(planungId, id),
    zonenFrisch: () => qc.invalidateQueries({ queryKey: globalKeys.planungZonen(planungId) }),
    zeichenAnlegen: (neu) =>
      createPlanSymbol(planungId, {
        lat: neu.lat,
        lon: neu.lon,
        symbol_spec: neu.zeichen_spec,
        label: neu.label ?? null,
      }),
    zeichenAendern: (id, patch) => updatePlanSymbol(planungId, id, planSymbolPatch(patch)),
    zeichenLoeschen: (id) => deletePlanSymbol(planungId, id),
    zeichenFrisch: () => qc.invalidateQueries({ queryKey: globalKeys.planungZeichen(planungId) }),
  };
}

/** Zonentypen, die eine Planung kennt: reine Zeichnung (Entscheidung Ruben, 12.12.2026). */
export const PLANUNG_ZONEN_TYPEN: readonly ZoneTyp[] = [
  'absperrbereich',
  'absperrgrenze',
  'sperrgebiet',
  'freie_skizze',
];

/**
 * Eine Zone der Planung in der Form der Lagekarte, damit Ebene, Stil und Inspector sie ohne
 * zweite Fassung zeichnen. `einsatz_id` und `erstellt_von` sind 0: es gibt keinen Einsatz, und den Urheber zeigt die Karte nicht.
 */
export function planZoneAlsLageZone(z: PlanZone): LageZone {
  return {
    id: z.id,
    einsatz_id: 0,
    typ: z.kind,
    geometrie_typ: z.geometry_type,
    geometrie: z.geometry,
    label: z.label ?? null,
    farbe: z.color ?? null,
    notiz: z.note ?? null,
    gefahrengebiet_id: null,
    ansicht_id: null,
    evakuierungsbezirk_id: null,
    kreis_mitte_lat: z.circle_center_lat ?? null,
    kreis_mitte_lon: z.circle_center_lon ?? null,
    kreis_radius_m: z.circle_radius_m ?? null,
    erstellt_at: z.created_at,
    erstellt_von: 0,
    geaendert_at: z.updated_at,
  };
}

/** Ein Zeichen der Planung in der Form der Lagekarte (Marker, Inspector). */
export function planSymbolAlsFreiesZeichen(s: PlanSymbol): FreiesZeichen {
  return {
    id: s.id,
    einsatz_id: 0,
    lat: s.lat,
    lon: s.lon,
    zeichen_spec: s.symbol_spec,
    label: s.label ?? null,
    ansicht_id: null,
    erstellt_at: s.created_at,
    erstellt_von: 0,
    geaendert_at: s.updated_at,
  };
}
