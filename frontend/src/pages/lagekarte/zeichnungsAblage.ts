import type { QueryClient } from '@tanstack/react-query';
import {
  aktualisiereFreiesZeichen,
  legeFreiesZeichenAn,
  listeFreieZeichen,
  loescheFreiesZeichen,
  verschiebeFreiesZeichen,
} from '../../api/freieZeichen';
import {
  aktualisiereZone,
  legeZoneAn,
  listeZonen,
  loescheZone,
  type ZoneNeu,
  type ZonePatch,
} from '../../api/lagezonen';
import {
  createPlanSymbol,
  createPlanZone,
  deletePlanSymbol,
  deletePlanZone,
  listPlanSymbole,
  listPlanZonen,
  updatePlanSymbol,
  updatePlanZone,
} from '../../api/planungen';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import {
  aendereSkizzeSymbol,
  aendereSkizzeZone,
  legeSkizzeSymbolAn,
  legeSkizzeZoneAn,
  listSkizzeSymbole,
  listSkizzeZonen,
  loescheSkizzeSymbol,
  loescheSkizzeZone,
} from '../../api/skizzen';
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
  SkizzeAblegenBody,
  ZoneTyp,
} from '../../api/types';
import { serverJetztMs } from '../../offline/serveruhr';
import { kreisPolygon } from './geo';

/**
 * Wohin die Karte zeichnet (LLH-2582, ADR-0181; LLH-2583, ADR-0182): an einen Einsatz
 * (Lagekarte), an eine Planung (Karte der Planung), an eine Skizze oder in den Entwurf der Karte
 * ohne Einsatz. Die Lagekarte und die Karte der Planung teilen Werkzeuge, Modi und
 * Quittungen (`useKartenInteraktion`); nur die Schreibwege und die Fächer, die danach frisch sein
 * müssen, stehen hier. Die Formen sind die der Lagekarte (`ZoneNeu`, `ZonePatch`,
 * `NeuesFreiesZeichen`); die Ablage der Planung setzt sie in die englischen Felder ihrer Routen um.
 *
 * Die Ablage reist mit einer laufenden Handlung: „Rückgängig“ löscht dort, wo angelegt wurde, auch
 * nach einem Wechsel des Einsatzes.
 */
export interface ZeichnungsAblage {
  /**
   * Wohin, als Kennung (`einsatz:1`, `planung:7`, `skizze:3`, `entwurf`): eine laufende Handlung
   * erkennt so „ihre“ Ablage.
   */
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
  /**
   * Lädt die Zone frisch (am Cache vorbei, in der Form der Lagekarte) und legt die Liste im Cache
   * ab: der Stand für die Rückfrage „Zwischenzeitlich geändert“ (LLH-2745). `undefined`: gelöscht.
   */
  zoneLaden(id: number): Promise<LageZone | undefined>;
  /** Wie {@link zoneLaden}, für ein Zeichen. */
  zeichenLaden(id: number): Promise<FreiesZeichen | undefined>;
  /** Nur am Einsatz: Ansichten gibt es an einer Planung nicht. */
  zeichenVerschieben?(
    id: number,
    ansichtId: number | null,
    erwartet?: FreiesZeichenPatch['erwartet'],
  ): Promise<unknown>;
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
    zeichenVerschieben: (id, ansichtId, erwartet) =>
      verschiebeFreiesZeichen(einsatzId, id, ansichtId, erwartet),
    zoneLaden: (id) =>
      qc
        .fetchQuery({
          queryKey: einsatzKeys.zonen(einsatzId),
          queryFn: () => listeZonen(einsatzId),
          staleTime: 0,
        })
        .then((zonen) => zonen.find((z) => z.id === id)),
    zeichenLaden: (id) =>
      qc
        .fetchQuery({
          queryKey: einsatzKeys.freieZeichen(einsatzId),
          queryFn: () => listeFreieZeichen(einsatzId),
          staleTime: 0,
        })
        .then((zeichen) => zeichen.find((z) => z.id === id)),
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
  const e = patch.erwartet;
  if (e) {
    const expected: NonNullable<PlanZonePatch['expected']> = {};
    if (e.typ !== undefined) expected.kind = e.typ;
    if (e.label !== undefined) expected.label = e.label;
    if (e.farbe !== undefined) expected.color = e.farbe;
    if (e.notiz !== undefined) expected.note = e.notiz;
    if (e.geometrie !== undefined) expected.geometry = e.geometrie;
    if (e.kreis_radius_m !== undefined) expected.circle_radius_m = e.kreis_radius_m;
    if (e.kreis_mitte_lat !== undefined) expected.circle_center_lat = e.kreis_mitte_lat;
    if (e.kreis_mitte_lon !== undefined) expected.circle_center_lon = e.kreis_mitte_lon;
    aus.expected = expected;
  }
  return aus;
}

/** Patch eines Zeichens der Planung; nur gesendete Felder. */
export function planSymbolPatch(patch: FreiesZeichenPatch): PlanSymbolPatch {
  const aus: PlanSymbolPatch = {};
  if (patch.zeichen_spec !== undefined) aus.symbol_spec = patch.zeichen_spec;
  if (patch.label !== undefined) aus.label = patch.label;
  const e = patch.erwartet;
  if (e) {
    aus.expected = {
      ...(e.zeichen_spec !== undefined ? { symbol_spec: e.zeichen_spec } : {}),
      ...(e.label !== undefined ? { label: e.label } : {}),
    };
  }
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
    zoneLaden: (id) =>
      qc
        .fetchQuery({
          queryKey: globalKeys.planungZonen(planungId),
          queryFn: () => listPlanZonen(planungId),
          staleTime: 0,
        })
        .then((zonen) => gefunden(zonen, id, planZoneAlsLageZone)),
    zeichenLaden: (id) =>
      qc
        .fetchQuery({
          queryKey: globalKeys.planungZeichen(planungId),
          queryFn: () => listPlanSymbole(planungId),
          staleTime: 0,
        })
        .then((zeichen) => gefunden(zeichen, id, planSymbolAlsFreiesZeichen)),
  };
}

/** Der Eintrag mit der Kennung, umgesetzt in die Form der Lagekarte. */
function gefunden<T extends { id: number }, A>(
  liste: T[],
  id: number,
  alsLage: (t: T) => A,
): A | undefined {
  const t = liste.find((x) => x.id === id);
  return t && alsLage(t);
}

/** Zone einer Planung oder Skizze: dieselben Felder, nur die Kennung der Ablage heißt anders. */
export type ZeichnungsZone = Omit<PlanZone, 'plan_id'> & { plan_id?: number; sketch_id?: number };
/** Zeichen einer Planung oder Skizze. */
export type ZeichnungsSymbol = Omit<PlanSymbol, 'plan_id'> & {
  plan_id?: number;
  sketch_id?: number;
};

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
export function planZoneAlsLageZone(z: ZeichnungsZone): LageZone {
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
export function planSymbolAlsFreiesZeichen(s: ZeichnungsSymbol): FreiesZeichen {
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

/** Eine Skizze (LLH-2583, ADR-0182): Routen wie an der Planung, unter `/api/sketches/{id}`. */
export function skizzeAblage(qc: QueryClient, skizzeId: number): ZeichnungsAblage {
  return {
    schluessel: `skizze:${skizzeId}`,
    zoneAnlegen: (neu) => legeSkizzeZoneAn(skizzeId, planZoneBody(neu)),
    zoneAendern: (id, patch) => aendereSkizzeZone(skizzeId, id, planZonePatch(patch)),
    zoneLoeschen: (id) => loescheSkizzeZone(skizzeId, id),
    // Die Liste zählt Zonen und Zeichen mit: der ganze Präfix der Skizze und die Liste.
    zonenFrisch: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: globalKeys.skizze(skizzeId) }),
        qc.invalidateQueries({ queryKey: globalKeys.skizzen(), exact: true }),
      ]),
    zeichenAnlegen: (neu) =>
      legeSkizzeSymbolAn(skizzeId, {
        lat: neu.lat,
        lon: neu.lon,
        symbol_spec: neu.zeichen_spec,
        label: neu.label ?? null,
      }),
    zeichenAendern: (id, patch) => aendereSkizzeSymbol(skizzeId, id, planSymbolPatch(patch)),
    zeichenLoeschen: (id) => loescheSkizzeSymbol(skizzeId, id),
    zeichenFrisch: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: globalKeys.skizze(skizzeId) }),
        qc.invalidateQueries({ queryKey: globalKeys.skizzen(), exact: true }),
      ]),
    zoneLaden: (id) =>
      qc
        .fetchQuery({
          queryKey: globalKeys.skizzeZonen(skizzeId),
          queryFn: () => listSkizzeZonen(skizzeId),
          staleTime: 0,
        })
        .then((zonen) => gefunden(zonen, id, planZoneAlsLageZone)),
    zeichenLaden: (id) =>
      qc
        .fetchQuery({
          queryKey: globalKeys.skizzeZeichen(skizzeId),
          queryFn: () => listSkizzeSymbole(skizzeId),
          staleTime: 0,
        })
        .then((zeichen) => gefunden(zeichen, id, planSymbolAlsFreiesZeichen)),
  };
}

/**
 * Was an `/karte` gezeichnet ist, bevor es als Skizze abgelegt wird (LLH-2583): nur im Speicher
 * der Sitzung, in der Form der Lagekarte. Kennungen zählen lokal hoch.
 */
export interface SkizzenEntwurf {
  zonen: LageZone[];
  zeichen: FreiesZeichen[];
  naechsteId: number;
}

export const LEERER_ENTWURF: SkizzenEntwurf = { zonen: [], zeichen: [], naechsteId: 1 };

export function entwurfIstLeer(e: SkizzenEntwurf | undefined): boolean {
  return !e || (e.zonen.length === 0 && e.zeichen.length === 0);
}

const leerZuNull = (t: string | null | undefined): string | null => {
  const s = t?.trim();
  return s ? s : null;
};

/** Farbe nur an der freien Skizze, klein geschrieben wie am Server. */
const farbeFuer = (typ: ZoneTyp, farbe: string | null | undefined): string | null =>
  typ === 'freie_skizze' && farbe ? farbe.toLowerCase() : null;

const kreisText = (lat: number, lon: number, radiusM: number) =>
  JSON.stringify(kreisPolygon({ lat, lon }, radiusM));

/** Legt eine Zone im Entwurf an, wie der Server sie anlegen würde (Kreis als Polygon). */
export function entwurfZone(neu: ZoneNeu, id: number, jetzt: string): LageZone {
  const kreis = neu.kreis;
  return {
    id,
    einsatz_id: 0,
    typ: neu.typ,
    geometrie_typ: kreis ? 'Polygon' : (neu.geometrie_typ ?? 'Polygon'),
    geometrie: kreis
      ? kreisText(kreis.mitte_lat, kreis.mitte_lon, kreis.radius_m)
      : (neu.geometrie ?? ''),
    label: leerZuNull(neu.label),
    farbe: farbeFuer(neu.typ, neu.farbe),
    notiz: leerZuNull(neu.notiz),
    gefahrengebiet_id: null,
    ansicht_id: null,
    evakuierungsbezirk_id: null,
    kreis_mitte_lat: kreis?.mitte_lat ?? null,
    kreis_mitte_lon: kreis?.mitte_lon ?? null,
    kreis_radius_m: kreis?.radius_m ?? null,
    erstellt_at: jetzt,
    erstellt_von: 0,
    geaendert_at: jetzt,
  };
}

/** Wendet einen Patch der Lagekarte auf eine Zone des Entwurfs an. */
export function entwurfZoneAendern(z: LageZone, patch: ZonePatch, jetzt: string): LageZone {
  const typ = patch.typ ?? z.typ;
  const aus: LageZone = { ...z, typ, geaendert_at: jetzt };
  if (patch.label !== undefined) aus.label = leerZuNull(patch.label);
  if (patch.notiz !== undefined) aus.notiz = leerZuNull(patch.notiz);
  aus.farbe = farbeFuer(typ, patch.farbe !== undefined ? patch.farbe : z.farbe);
  if (patch.geometrie !== undefined) {
    aus.geometrie = patch.geometrie;
    aus.kreis_mitte_lat = null;
    aus.kreis_mitte_lon = null;
    aus.kreis_radius_m = null;
  } else if (
    z.kreis_radius_m != null &&
    (patch.kreis_radius_m !== undefined || patch.kreis_mitte_lat !== undefined)
  ) {
    aus.kreis_radius_m = patch.kreis_radius_m ?? z.kreis_radius_m;
    aus.kreis_mitte_lat = patch.kreis_mitte_lat ?? z.kreis_mitte_lat;
    aus.kreis_mitte_lon = patch.kreis_mitte_lon ?? z.kreis_mitte_lon;
    aus.geometrie = kreisText(
      aus.kreis_mitte_lat as number,
      aus.kreis_mitte_lon as number,
      aus.kreis_radius_m,
    );
  }
  return aus;
}

/** Body für „Ablegen“: ein Kreis geht als Kreis hinaus, der Server rechnet das Polygon. */
export function entwurfAlsAblage(name: string, e: SkizzenEntwurf): SkizzeAblegenBody {
  return {
    name,
    zones: e.zonen.map((z) => ({
      kind: z.typ,
      ...(z.kreis_mitte_lat != null && z.kreis_mitte_lon != null && z.kreis_radius_m != null
        ? {
            circle: {
              center_lat: z.kreis_mitte_lat,
              center_lon: z.kreis_mitte_lon,
              radius_m: z.kreis_radius_m,
            },
          }
        : { geometry_type: z.geometrie_typ as 'Polygon' | 'LineString', geometry: z.geometrie }),
      label: z.label,
      color: z.farbe,
      note: z.notiz,
    })),
    symbols: e.zeichen.map((s) => ({
      lat: s.lat,
      lon: s.lon,
      symbol_spec: s.zeichen_spec ?? '',
      label: s.label,
    })),
  };
}

/** Der Entwurf der Karte ohne Einsatz: schreibt in den Speicher statt an den Server. */
export function entwurfAblage(qc: QueryClient): ZeichnungsAblage {
  const key = globalKeys.skizzeEntwurf();
  const aendere = <T>(f: (e: SkizzenEntwurf, jetzt: string) => [SkizzenEntwurf, T]): T => {
    const alt = qc.getQueryData<SkizzenEntwurf>(key) ?? LEERER_ENTWURF;
    const [neu, ergebnis] = f(alt, new Date(serverJetztMs()).toISOString());
    qc.setQueryData(key, neu);
    return ergebnis;
  };
  const fehlt = () => Promise.reject(new Error('Nicht mehr im Entwurf'));
  return {
    schluessel: 'entwurf',
    zoneAnlegen: async (neu) =>
      aendere((e, jetzt) => {
        const zone = entwurfZone(neu, e.naechsteId, jetzt);
        return [{ ...e, zonen: [...e.zonen, zone], naechsteId: e.naechsteId + 1 }, zone];
      }),
    zoneAendern: (id, patch) => {
      const da = qc.getQueryData<SkizzenEntwurf>(key)?.zonen.some((z) => z.id === id);
      if (!da) return fehlt();
      return Promise.resolve(
        aendere((e, jetzt) => {
          const zonen = e.zonen.map((z) => (z.id === id ? entwurfZoneAendern(z, patch, jetzt) : z));
          return [{ ...e, zonen }, zonen.find((z) => z.id === id)];
        }),
      );
    },
    zoneLoeschen: async (id) =>
      aendere((e) => [{ ...e, zonen: e.zonen.filter((z) => z.id !== id) }, undefined]),
    zonenFrisch: () => Promise.resolve(),
    zeichenAnlegen: async (neu) =>
      aendere((e, jetzt) => {
        const zeichen: FreiesZeichen = {
          id: e.naechsteId,
          einsatz_id: 0,
          lat: neu.lat,
          lon: neu.lon,
          zeichen_spec: neu.zeichen_spec,
          label: leerZuNull(neu.label),
          ansicht_id: null,
          erstellt_at: jetzt,
          erstellt_von: 0,
          geaendert_at: jetzt,
        };
        return [{ ...e, zeichen: [...e.zeichen, zeichen], naechsteId: e.naechsteId + 1 }, zeichen];
      }),
    zeichenAendern: (id, patch) => {
      const da = qc.getQueryData<SkizzenEntwurf>(key)?.zeichen.some((z) => z.id === id);
      if (!da) return fehlt();
      return Promise.resolve(
        aendere((e, jetzt) => {
          const zeichen = e.zeichen.map((z) =>
            z.id === id
              ? {
                  ...z,
                  ...(patch.zeichen_spec !== undefined ? { zeichen_spec: patch.zeichen_spec } : {}),
                  ...(patch.label !== undefined ? { label: leerZuNull(patch.label) } : {}),
                  geaendert_at: jetzt,
                }
              : z,
          );
          return [{ ...e, zeichen }, undefined];
        }),
      );
    },
    zeichenLoeschen: async (id) =>
      aendere((e) => [{ ...e, zeichen: e.zeichen.filter((z) => z.id !== id) }, undefined]),
    zeichenFrisch: () => Promise.resolve(),
    // Den Entwurf schreibt nur diese Sitzung: er hat keinen fremden Stand, `erwartet` bleibt ohne
    // Wirkung.
    zoneLaden: async (id) => qc.getQueryData<SkizzenEntwurf>(key)?.zonen.find((z) => z.id === id),
    zeichenLaden: async (id) =>
      qc.getQueryData<SkizzenEntwurf>(key)?.zeichen.find((z) => z.id === id),
  };
}
