import type { Map as MapLibreMap, GeoJSONSource } from 'maplibre-gl';
import type { GeoJsonPolygon, GeoJsonGeometry, GeoPunkt } from './geo';
import type { ZoneStil } from './zonenStil';
import { wendeKartenDatenAn } from './kartenDaten';
import { sorgeFuerFachebeneLayer, setzeFachebeneDaten } from './fachebenenLayer';
import type { FachebeneDef } from './fachebenen';
import type { FeatureCollection } from '../../api/fachebenen';
import type { Gefahrentyp, Warnstufe, ZoneTyp } from '../../api/types';
import type { KartenTheme } from './basemapStil';
import { markerIconKey } from './markerIcons';
import { gefahrTz, type TzProps } from './taktischesZeichen';
import { synchronisiereBildLayer, type BildOverlay } from './bildLayer';
import { sorgeFuerFremdebeneLayer, type AktiveFremdebene } from './fremdebenenLayer';
import { deckkraftImFokus, reAnlegenMarker, type MarkerFeatureCollection } from './markerLayer';
import { farbenDunkel } from '../../theme/tokens';
import { plakettenBildId, plakettenSchrift, zonenPlakette, type Plakette } from './plakette';

// Die Plakette ist ein eigenes Modul (Marker brauchen sie auch, `markerLayer` → `kartenLayer` wäre
// ein Importkreis); die Bestandsimporte laufen weiter über diesen Re-Export.
export { PLAKETTE_PRAEFIX, plakettenBild, plakettenBildId, zonenPlakette } from './plakette';

export interface AktiveFachebene {
  def: FachebeneDef;
  daten: FeatureCollection;
  /** Ebenenfarbe des aktiven Modus (`fachebeneFarbe`, LFH-593). */
  farbe: string;
  /** Durchmesser der Trefferzone je Punkt = `token.controlHeight` der Dichtestufe (LFH-600). */
  treffer: number;
  /** Nur Rasterebenen (`def.darstellung === 'raster'`, LLH-2021): Deckkraft in Prozent. */
  deckkraft?: number;
}

/**
 * Zentrale (Re-)Anlage der entitätslosen Karten-Layer (Abschnittsflächen + Zonen). Hier und nicht
 * in `Kartenflaeche.tsx`, weil nur `import type` von maplibre-gl nötig ist — so ist die Sequenz
 * nach einem Style-Wechsel in jsdom prüfbar.
 */

export interface ZoneFeature {
  id: number;
  geometrie: GeoJsonGeometry;
  /** Kartenbeschriftung: Name mit Stufe, Räumungszustand oder Radius (`zonenStil.ts`). */
  label: string | null;
  /** Gespeicherte Bezeichnung der Zone ohne Zusätze — der Export nimmt sie als Namen. */
  rohLabel?: string | null;
  /**
   * Gefahrenzone mit Gebiet: Stufe aus dem Nachschlag, `'unbekannt'` ohne Nachschlag (LFH-357).
   * Bei anderen Zonen ungesetzt.
   */
  warnstufe?: Warnstufe | 'unbekannt';
  /** Gefahrenzone mit Gebiet: die führende Gefahr (LLH-2306), ihr Zeichen steht über der Plakette. */
  gefahr?: Gefahrentyp;
  /** Kreiszone (LLH-1043): Mitte und Radius, die Geometrie ist das Vieleck. */
  kreis?: { mitte: GeoPunkt; radiusM: number };
  /** Zonentyp — Kennung im Flächen-Auswahlmenü, wenn die Zone keine Bezeichnung trägt (LFH-812). */
  typ?: ZoneTyp;
  stil: ZoneStil;
  /** Gefahrenzone: Umriss gestrichelt. Nur Darstellung. */
  gestrichelt?: boolean;
  /** Farben der Beschriftungsplakette aus den Rollen des aktiven Modus. Ohne Angabe: Nacht. */
  plakette?: ZonenPlakette;
}

/** Farben der Beschriftungsplakette — für Zonen und Marker (`plakette.ts`). */
export type ZonenPlakette = Plakette;

export type FlaechenFeatureCollection = {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id: number;
    /** `gedaempft`: Fläche eines fremden Abschnitts im Fokus (LLH-1057), nur Deckkraft. */
    properties: { id: number; label: string; gedaempft: boolean };
    geometry: GeoJsonPolygon;
  }[];
};

export type ZonenFeatureCollection = {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: number;
    properties: {
      id: number;
      label: string;
      /** Zonentyp oder leer (LFH-812). */
      typ: string;
      fillColor: string;
      fillOpacity: number;
      lineColor: string;
      lineWidth: number;
      gestrichelt: boolean;
      textFarbe: string;
      plakette: string;
      /** Bildschlüssel des Gefahrzeichens (`ez|…`) oder leer (LLH-2306). */
      zeichen: string;
    };
    geometry: GeoJsonGeometry;
  }>;
};

/** Eine Abschnittsfläche, wie die Karte sie bekommt. */
export interface AbschnittFlaeche {
  id: number;
  label: string;
  polygon: GeoJsonPolygon;
  /** Fremder Abschnitt im Fokus (LLH-1057, `abschnittFokus.ts`): gedämpft, nicht entfernt. */
  gedaempft?: true;
}

export function baueFlaechenFc(
  flaechen: readonly AbschnittFlaeche[] | undefined,
): FlaechenFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (flaechen ?? []).map((f) => ({
      type: 'Feature',
      id: f.id,
      properties: { id: f.id, label: f.label, gedaempft: f.gedaempft === true },
      geometry: f.polygon,
    })),
  };
}

/**
 * Zeichenquellen der Gefahrengebiete (LLH-2306) für `baueZeichenRegistry`: dieselbe Form wie ein
 * Marker, damit Bildschlüssel und Registry aus einer Quelle (`markerIconKey`) kommen.
 */
export function zonenZeichenQuellen(
  zonen: readonly ZoneFeature[] | undefined,
): Array<{ typ: 'schaden'; tz: TzProps }> {
  return (zonen ?? []).flatMap((z) =>
    z.gefahr ? [{ typ: 'schaden' as const, tz: gefahrTz(z.gefahr) }] : [],
  );
}

function gefahrZeichenSchluessel(gefahr: Gefahrentyp, kartenTheme: KartenTheme) {
  return markerIconKey({ typ: 'schaden', tz: gefahrTz(gefahr) }, kartenTheme);
}

export function baueZonenFc(
  zonen: ZoneFeature[] | undefined,
  kartenTheme: KartenTheme = 'light',
): ZonenFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (zonen ?? []).map((z) => {
      const plakette = z.plakette ?? zonenPlakette(farbenDunkel);
      return {
        type: 'Feature' as const,
        id: z.id,
        properties: {
          id: z.id,
          label: z.label ?? '',
          typ: z.typ ?? '',
          fillColor: z.stil.fillColor,
          fillOpacity: z.stil.fillOpacity,
          lineColor: z.stil.lineColor,
          lineWidth: z.stil.lineWidth,
          gestrichelt: z.gestrichelt ?? false,
          textFarbe: plakette.text,
          plakette: plakettenBildId(plakette),
          zeichen: z.gefahr ? (gefahrZeichenSchluessel(z.gefahr, kartenTheme) ?? '') : '',
        },
        geometry: z.geometrie,
      };
    }),
  };
}

/** Farbe der Abschnittsflächen; auch die Beschriftung der Flächen auf dem Lagemonitor. */
export const ABSCHNITT_FARBE = '#722ed1';

/** Idempotent: legt Source + fill/line-Layer für Abschnittsflächen an (Style-Wechsel entfernt sie). */
export function sorgeFuerAbschnittLayer(map: MapLibreMap, daten: FlaechenFeatureCollection) {
  if (!map.getSource('abschnitte')) {
    map.addSource('abschnitte', { type: 'geojson', data: daten as never });
  }
  if (!map.getLayer('abschnitte-fill')) {
    map.addLayer({
      id: 'abschnitte-fill',
      type: 'fill',
      source: 'abschnitte',
      paint: { 'fill-color': ABSCHNITT_FARBE, 'fill-opacity': deckkraftImFokus(0.15) },
    });
  }
  if (!map.getLayer('abschnitte-line')) {
    map.addLayer({
      id: 'abschnitte-line',
      type: 'line',
      source: 'abschnitte',
      paint: {
        'line-color': ABSCHNITT_FARBE,
        'line-width': 2,
        'line-opacity': deckkraftImFokus(1),
      },
    });
  }
}

/**
 * Satz der Zonenbeschriftung: Großbuchstaben, im neuen Einsatzrahmen gemischt. MapLibre liest kein
 * CSS, also wird der Schalter aus `theme/randkante.ts` hier gelesen.
 */
function zonenSatz(map: MapLibreMap) {
  const isGemischt =
    getComputedStyle(map.getContainer()).getPropertyValue('--lfh-versal').trim() === 'none';
  return isGemischt ? {} : { 'text-transform': 'uppercase' as const, 'text-letter-spacing': 0.06 };
}

/** Idempotent: Source + fill/line/label-Layer für Zonen (datengetriebenes Paint; Style-Wechsel entfernt sie). */
export function sorgeFuerZonenLayer(map: MapLibreMap, daten: ZonenFeatureCollection) {
  if (!map.getSource('zonen')) {
    map.addSource('zonen', { type: 'geojson', data: daten as never });
  }
  if (!map.getLayer('zonen-fill')) {
    map.addLayer({
      id: 'zonen-fill',
      type: 'fill',
      source: 'zonen',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': ['get', 'fillColor'], 'fill-opacity': ['get', 'fillOpacity'] },
    });
  }
  // Durchgezogen und gestrichelt als zwei gefilterte Layer statt eines datengetriebenen
  // `line-dasharray`: Arrays lassen sich nicht aus Properties lesen, und ein abgelehnter Layer
  // fehlt still. Der Klick-Handler hängt an `zonen-line` — gestrichelt sind nur Gefahrengebiete,
  // und die werden über `zonen-fill` angeklickt.
  if (!map.getLayer('zonen-line')) {
    map.addLayer({
      id: 'zonen-line',
      type: 'line',
      source: 'zonen',
      filter: ['!=', ['get', 'gestrichelt'], true],
      paint: { 'line-color': ['get', 'lineColor'], 'line-width': ['get', 'lineWidth'] },
    });
  }
  if (!map.getLayer('zonen-line-gestrichelt')) {
    map.addLayer({
      id: 'zonen-line-gestrichelt',
      type: 'line',
      source: 'zonen',
      filter: ['==', ['get', 'gestrichelt'], true],
      paint: {
        'line-color': ['get', 'lineColor'],
        'line-width': ['get', 'lineWidth'],
        'line-dasharray': [3, 2],
      },
    });
  }
  // Plakette (9-Slice-Bild, `icon-text-fit`) statt Halo, Versalien per `text-transform`. Die
  // Schrift wählt `plakettenSchrift` je Glyphen-Server: Mono nur offline, wo der eigene Server sie
  // führt (eine fremde Familie beantwortet er mit 404).
  if (!map.getLayer('zonen-label')) {
    const schrift = plakettenSchrift(map.getStyle());
    map.addLayer({
      id: 'zonen-label',
      type: 'symbol',
      source: 'zonen',
      filter: ['!=', ['get', 'label'], ''],
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 10,
        ...zonenSatz(map),
        ...(schrift ? { 'text-font': schrift } : {}),
        'symbol-placement': 'point',
        'icon-image': ['get', 'plakette'],
        'icon-text-fit': 'both',
        'icon-text-fit-padding': [3, 6, 3, 6],
      },
      paint: { 'text-color': ['get', 'textFarbe'] },
    });
  }
  // Zeichen der führenden Gefahr über der Plakette (LLH-2306), am selben Ankerpunkt. Kein
  // Klickziel: die Fläche bleibt das Ziel (`klickziel.ts`). Das Bild legt `kartenbildResolver` an.
  if (!map.getLayer('zonen-zeichen')) {
    map.addLayer({
      id: 'zonen-zeichen',
      type: 'symbol',
      source: 'zonen',
      filter: ['!=', ['get', 'zeichen'], ''],
      layout: {
        'symbol-placement': 'point',
        'icon-image': ['get', 'zeichen'],
        'icon-size': 1,
        'icon-anchor': 'bottom',
        // Über der Plakette (10 px Schrift + Polster), nicht auf ihr.
        'icon-offset': [0, -12],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
  }
}

/** Beide Layer-Gruppen idempotent anlegen UND die aktuellen Daten einspielen (setData). */
export function reAnlegenAlles(
  map: MapLibreMap,
  flaechen: FlaechenFeatureCollection,
  zonen: ZonenFeatureCollection,
  fachebenen: AktiveFachebene[] = [],
  bilder: BildOverlay[] = [],
  marker?: MarkerFeatureCollection,
  einsatzort?: MarkerFeatureCollection,
  fremdebenen: AktiveFremdebene[] = [],
) {
  // Bilder zuerst, ohne beforeId (abschnitte-fill gibt es noch nicht); Abschnitte und Zonen legen
  // sich danach darüber.
  synchronisiereBildLayer(map, bilder);
  sorgeFuerAbschnittLayer(map, flaechen);
  (map.getSource('abschnitte') as GeoJSONSource | undefined)?.setData(flaechen as never);
  sorgeFuerZonenLayer(map, zonen);
  (map.getSource('zonen') as GeoJSONSource | undefined)?.setData(zonen as never);
  // Fremdebenen (LLH-2099) legen sich vor `abschnitte-fill`: über die Bilder, unter die eigenen.
  for (const fr of fremdebenen) sorgeFuerFremdebeneLayer(map, fr.id, fr.daten, fr.farbe);
  for (const fe of fachebenen) {
    sorgeFuerFachebeneLayer(map, fe.def, fe.daten, fe.farbe, fe.treffer);
    setzeFachebeneDaten(map, fe.def.key, fe.daten);
  }
  // Marker zuletzt (= oberste Layer; sorgeFuerMarkerLayer pinnt sie zusätzlich nach oben).
  if (marker && einsatzort) reAnlegenMarker(map, marker, einsatzort);
}

/**
 * Nach `setStyle` sind alle Custom-Sources/Layer weg. Die Re-Anlage hängt nicht an `styledata` +
 * `isStyleLoaded()` — beim Online-Wechsel bleibt dieses Event aus, bis die Tiles geladen sind —,
 * sondern an der Warteschlange von `wendeKartenDatenAn` (Schlüssel `stil-neuaufbau`).
 * `getFlaechen`/`getZonen` werden erst im vertagten Lauf gelesen.
 */
export function planeReAnlegenNachStyle(
  map: MapLibreMap,
  getFlaechen: () => FlaechenFeatureCollection,
  getZonen: () => ZonenFeatureCollection,
  getFachebenen: () => AktiveFachebene[] = () => [],
  getBilder: () => BildOverlay[] = () => [],
  getMarker?: () => MarkerFeatureCollection,
  getEinsatzort?: () => MarkerFeatureCollection,
  getFremdebenen: () => AktiveFremdebene[] = () => [],
) {
  wendeKartenDatenAn(map, 'stil-neuaufbau', () =>
    reAnlegenAlles(
      map,
      getFlaechen(),
      getZonen(),
      getFachebenen(),
      getBilder(),
      getMarker?.(),
      getEinsatzort?.(),
      getFremdebenen(),
    ),
  );
}
