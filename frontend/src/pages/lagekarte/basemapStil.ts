import type { StyleSpecification } from 'maplibre-gl';
import type { KarteServerConfig, OfflineRegion, OnlineStyle } from '../../api/karte';
import { onlineStilAdresse } from './onlineStilProtokoll';

export type BasemapModus = 'online' | 'offline' | 'blind';
export type KartenTheme = 'light' | 'dark';
/** Karten-lokale Theme-Wahl (LFH-197): 'auto' folgt dem App-Theme, 'light'/'dark' überschreiben es. */
export type KartenThemeWahl = KartenTheme | 'auto';
/** Löst die karten-lokale Theme-Wahl gegen das aktuelle App-Theme auf. */
export function loeseKartenTheme(wahl: KartenThemeWahl, appTheme: KartenTheme): KartenTheme {
  return wahl === 'auto' ? appTheme : wahl;
}

const FARBEN: Record<KartenTheme, Record<string, string>> = {
  light: {
    hintergrund: '#e8e8e8',
    erde: '#f5f5f3',
    // Landnutzung nach Shortbread-`kind` gestaffelt (statt einfarbig): Grün/Wald, Acker, Wohnen,
    // Gewerbe, Friedhof, Sand.
    gruen: '#dfeacb',
    wald: '#d3e2ba',
    acker: '#f0efe1',
    wohn: '#efece6',
    gewerbe: '#e9e3dd',
    friedhof: '#dbe4d2',
    sand: '#f1e7cf',
    site: '#ece9e4',
    wasser: '#a8cdf0',
    wasserLinie: '#7bb0e4',
    gebaeude: '#e2ddd6',
    strasse: '#ffffff',
    strasseKante: '#dad8d2',
    bahn: '#c6c2bb',
    pfad: '#cdcac2',
    grenze: '#c39cc3',
    label: '#3a3a3a',
    labelWasser: '#3f6ea8',
    labelHalo: '#ffffff',
  },
  dark: {
    hintergrund: '#0f1115',
    erde: '#15181d',
    gruen: '#1a2417',
    wald: '#1f2c19',
    acker: '#191c15',
    wohn: '#1a1d22',
    gewerbe: '#1e2128',
    friedhof: '#172015',
    sand: '#25241b',
    site: '#1b1e24',
    wasser: '#15233f',
    wasserLinie: '#33578c',
    gebaeude: '#23262b',
    strasse: '#33373d',
    strasseKante: '#41454c',
    bahn: '#3a3e45',
    pfad: '#2b2e34',
    grenze: '#5a3f5a',
    label: '#d6d6d6',
    labelWasser: '#8fb4e0',
    labelHalo: '#0f1115',
  },
};

/** Background-only-Style: rendert immer, auch ganz ohne Tiles ("Blind-Modus"). */
export function blindStyle(theme: KartenTheme): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: 'hintergrund',
        type: 'background',
        paint: { 'background-color': FARBEN[theme].hintergrund },
      },
    ],
  } as StyleSpecification;
}

/** Glyphen-Vorlage des Offline-Stils: der eigene, eingebettete Server (`assets/karten/fonts/`). */
export const OFFLINE_GLYPHS = '/api/map/offline/fonts/{fontstack}/{range}.pbf';

/** Sprite des Offline-Stils, ebenfalls vom eigenen Server (`assets/karten/sprites/`). */
const OFFLINE_SPRITE = '/api/map/offline/sprites/basemap';

/**
 * Offline-Vektor-Style über die selbst-servierten Shortbread-MBTiles-Kacheln. Je Region eine eigene
 * Vector-Source `basemap-{karte_id}` plus ein Layer-Set mit region-suffixierten IDs; alle Regionen
 * werden gemeinsam gezeichnet, mit einem gemeinsamen Hintergrund und geteilten Glyphs/Sprite.
 * Überlappen zwei Regionen (Welt-Übersicht unter einem Regional-Pack), zeichnen sich gleiche
 * Features doppelt — optisch unkritisch.
 */
export function offlineStyle(theme: KartenTheme, regionen: OfflineRegion[]): StyleSpecification {
  const f = FARBEN[theme];
  const sources: Record<string, unknown> = {};
  // Ein gemeinsamer Hintergrund ganz unten; je Region das volle Layer-Set darüber.
  const layers: Array<Record<string, unknown>> = [
    { id: 'hintergrund', type: 'background', paint: { 'background-color': f.erde } },
  ];
  for (const r of regionen) {
    const src = `basemap-${r.karte_id}`;
    // `tiles_url` bleibt root-relativ mit literalen {z}/{x}/{y}: `new URL()` percent-kodierte die
    // Platzhalter, MapLibre ersetzte sie nie → 0 Tiles. Absolutiert wird die substituierte URL im
    // Worker durch den globalen `transformRequest` (`absolutiereProxyAnfrage`, Kartenflaeche.tsx).
    // `maxzoom` je Region (Pflicht im Schema): Regional-Packs 14, die Welt-Übersicht 6 — darüber
    // überzoomt MapLibre die grobe Welt als Kontext.
    sources[src] = {
      type: 'vector',
      tiles: [r.tiles_url],
      minzoom: 0,
      maxzoom: r.maxzoom,
      attribution: '© OpenStreetMap contributors',
    };
    layers.push(...regionLayers(f, src, `-${r.karte_id}`));
  }
  return {
    version: 8,
    glyphs: OFFLINE_GLYPHS,
    // Absolut, anders als Glyphen und Kacheln (LFH-781): MapLibre parst die Sprite-URL vor jedem
    // `transformRequest` mit `new URL(url)` ohne Basis (`normalizeSpriteURL`). Root-relativ meldet
    // es „Invalid sprite URL … must be absolute" als `error` und lädt kein Sprite.
    sprite: absolutiereProxyAnfrage(OFFLINE_SPRITE).url,
    sources,
    layers,
  } as StyleSpecification;
}

/**
 * Das vollständige Shortbread-Layer-Set einer Offline-Region (Source `src`), alle IDs mit `suffix`
 * eindeutig gemacht, damit mehrere Regionen im selben Style koexistieren. source-layer- Namen und
 * `kind`-Vokabulare sind gegen das reale Shortbread-Schema verifiziert; einen 'landuse'-Layer gibt
 * es dort nicht (→ 'land'). Bewusst nicht gerendert (Clutter): pois, addresses, aerialways,
 * public_transport, street_labels_points, streets_polygons_labels, boundary_labels.
 */
function regionLayers(
  f: Record<string, string>,
  src: string,
  suffix: string,
): Array<Record<string, unknown>> {
  const label = {
    'text-color': f.label,
    'text-halo-color': f.labelHalo,
    'text-halo-width': 1.2,
  } as const;
  const wasserLabel = {
    'text-color': f.labelWasser,
    'text-halo-color': f.labelHalo,
    'text-halo-width': 1.1,
  } as const;
  const textFeld = ['coalesce', ['get', 'name_de'], ['get', 'name']] as const;
  // Reihenfolge = Zeichenreihenfolge (unten → oben): Flächen, Wasser, Gebäude, Straßen, Grenzen, Labels.
  const layers = [
    // Meer/Ozean (eigener Layer 'ocean', ein großes Polygon je Küstenkachel) als Wasser-Fill ganz
    // unten.
    {
      id: 'ozean',
      source: src,
      'source-layer': 'ocean',
      type: 'fill',
      paint: { 'fill-color': f.wasser },
    },

    // --- Landnutzung nach kind gestaffelt ---
    {
      id: 'land',
      source: src,
      'source-layer': 'land',
      type: 'fill',
      paint: {
        'fill-color': [
          'match',
          ['get', 'kind'],
          ['forest', 'wood'],
          f.wald,
          [
            'grass',
            'meadow',
            'grassland',
            'scrub',
            'heath',
            'park',
            'village_green',
            'garden',
            'orchard',
            'allotments',
            'greenfield',
            'plant_nursery',
            'greenhouse_horticulture',
            'recreation_ground',
            'pitch',
            'playground',
            'wet_meadow',
            'swamp',
          ],
          f.gruen,
          ['farmland', 'farmyard'],
          f.acker,
          ['residential'],
          f.wohn,
          [
            'industrial',
            'commercial',
            'retail',
            'railway',
            'quarry',
            'landfill',
            'brownfield',
            'garages',
            'construction',
          ],
          f.gewerbe,
          ['cemetery', 'grave_yard'],
          f.friedhof,
          ['sand', 'beach'],
          f.sand,
          f.erde,
        ],
      },
    },
    // Areale (Parkplätze, Schul-/Klinikgelände …) dezent grau unterlegen.
    {
      id: 'sites',
      source: src,
      'source-layer': 'sites',
      type: 'fill',
      minzoom: 13,
      paint: { 'fill-color': f.site, 'fill-opacity': 0.55 },
    },

    // --- Gewässer ---
    {
      id: 'wasser',
      source: src,
      'source-layer': 'water_polygons',
      type: 'fill',
      paint: { 'fill-color': f.wasser },
    },
    // Dämme (Flächen) + Piers/Molen (begehbar → straßenfarben) über der Wasserfläche.
    {
      id: 'staudamm_flaechen',
      source: src,
      'source-layer': 'dam_polygons',
      type: 'fill',
      minzoom: 12,
      paint: { 'fill-color': f.gebaeude },
    },
    {
      id: 'pier_flaechen',
      source: src,
      'source-layer': 'pier_polygons',
      type: 'fill',
      minzoom: 13,
      paint: { 'fill-color': f.strasse },
    },
    {
      // Linien-Gewässer: Bäche, Flüsse, Gräben.
      id: 'wasser_linien',
      source: src,
      'source-layer': 'water_lines',
      type: 'line',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': f.wasserLinie,
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          9,
          ['match', ['get', 'kind'], ['river', 'canal'], 0.8, 0.3],
          14,
          ['match', ['get', 'kind'], ['river', 'canal'], 2.2, ['stream'], 1.2, 0.7],
          17,
          ['match', ['get', 'kind'], ['river', 'canal'], 4, ['stream'], 2, 1.2],
        ],
      },
    },
    // Fährverbindungen (gestrichelt) + Damm-/Pier-Linien.
    {
      id: 'faehren',
      source: src,
      'source-layer': 'ferries',
      type: 'line',
      minzoom: 9,
      paint: {
        'line-color': f.wasserLinie,
        'line-dasharray': [2, 2],
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 14, 1.2],
      },
    },
    {
      id: 'staudamm_linien',
      source: src,
      'source-layer': 'dam_lines',
      type: 'line',
      minzoom: 13,
      paint: { 'line-color': f.strasseKante, 'line-width': 1 },
    },
    {
      id: 'pier_linien',
      source: src,
      'source-layer': 'pier_lines',
      type: 'line',
      minzoom: 14,
      paint: { 'line-color': f.strasseKante, 'line-width': 1.4 },
    },

    // --- Bebauung / Bauwerke ---
    // Brücken-Deck bodenfarben unterlegen, damit darüber laufende Straßen sauber ablesbar sind.
    {
      id: 'bruecken',
      source: src,
      'source-layer': 'bridges',
      type: 'fill',
      minzoom: 14,
      paint: { 'fill-color': f.erde, 'fill-opacity': 0.85 },
    },
    {
      id: 'gebaeude',
      source: src,
      'source-layer': 'buildings',
      type: 'fill',
      minzoom: 13,
      paint: { 'fill-color': f.gebaeude },
    },
    // Fußgängerzonen/Plätze als Fläche (Straßen-Linien laufen darüber).
    {
      id: 'strassen_flaechen',
      source: src,
      'source-layer': 'street_polygons',
      type: 'fill',
      minzoom: 14,
      paint: { 'fill-color': f.strasse },
    },

    // --- Straßen (Zeichenreihenfolge: Bahn/Wege unten, Hauptstraßen oben) ---
    {
      id: 'bahn',
      source: src,
      'source-layer': 'streets',
      type: 'line',
      filter: ['==', ['get', 'kind'], 'rail'],
      paint: {
        'line-color': f.bahn,
        'line-dasharray': [3, 2],
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 16, 1.6],
      },
    },
    {
      id: 'wege',
      source: src,
      'source-layer': 'streets',
      type: 'line',
      minzoom: 13,
      filter: [
        'match',
        ['get', 'kind'],
        ['path', 'track', 'footway', 'steps', 'cycleway', 'bridleway'],
        true,
        false,
      ],
      paint: {
        'line-color': f.pfad,
        'line-dasharray': [2, 1.5],
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 17, 1.4],
      },
    },
    {
      id: 'strassen_neben',
      source: src,
      'source-layer': 'streets',
      type: 'line',
      filter: [
        'match',
        ['get', 'kind'],
        ['residential', 'unclassified', 'living_street', 'service', 'pedestrian'],
        true,
        false,
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': f.strasse,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 14, 1.4, 17, 4],
      },
    },
    {
      id: 'strassen_haupt_kante',
      source: src,
      'source-layer': 'streets',
      type: 'line',
      filter: [
        'match',
        ['get', 'kind'],
        ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'],
        true,
        false,
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': f.strasseKante,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 14, 4.5, 17, 9],
      },
    },
    {
      id: 'strassen_haupt',
      source: src,
      'source-layer': 'streets',
      type: 'line',
      filter: [
        'match',
        ['get', 'kind'],
        ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'],
        true,
        false,
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': f.strasse,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 14, 3, 17, 7],
      },
    },

    // --- Verwaltungsgrenzen (gestrichelt, dezent) ---
    {
      id: 'grenzen',
      source: src,
      'source-layer': 'boundaries',
      type: 'line',
      filter: ['all', ['has', 'admin_level'], ['<=', ['to-number', ['get', 'admin_level']], 8]],
      paint: {
        'line-color': f.grenze,
        'line-opacity': 0.6,
        'line-dasharray': [3, 2],
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 12, 1.4],
      },
    },

    // --- Beschriftung ---
    {
      id: 'wasser_linien_namen',
      source: src,
      'source-layer': 'water_lines_labels',
      type: 'symbol',
      layout: {
        'symbol-placement': 'line',
        'text-field': textFeld,
        'text-font': ['Noto Sans Regular'],
        'text-size': 10,
      },
      paint: wasserLabel,
    },
    {
      id: 'wasser_flaechen_namen',
      source: src,
      'source-layer': 'water_polygons_labels',
      type: 'symbol',
      layout: { 'text-field': textFeld, 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
      paint: wasserLabel,
    },
    {
      id: 'strassennamen',
      source: src,
      'source-layer': 'street_labels',
      type: 'symbol',
      layout: {
        'symbol-placement': 'line',
        'text-field': textFeld,
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
      },
      paint: label,
    },
    {
      id: 'orte',
      source: src,
      'source-layer': 'place_labels',
      type: 'symbol',
      layout: {
        'text-field': textFeld,
        'text-font': ['Noto Sans Regular'],
        'text-size': [
          'match',
          ['get', 'kind'],
          ['city'],
          15,
          ['town'],
          13,
          ['village'],
          11,
          ['suburb', 'neighbourhood', 'hamlet'],
          10,
          12,
        ],
      },
      paint: label,
    },
  ];
  // Region-suffixierte IDs: gleiche Layer-Struktur, aber je Region eindeutig (MapLibre verlangt
  // eindeutige Layer-IDs über den ganzen Style).
  return layers.map((l) => ({ ...l, id: `${l.id}${suffix}` }));
}

/** Default-Modus nach Verfügbarkeit: online → offline → blind. */
export function defaultModus(config: KarteServerConfig | undefined): BasemapModus {
  if (config && config.online_styles.length > 0) return 'online';
  if (config?.offline_verfuegbar) return 'offline';
  return 'blind';
}

/**
 * Verpackt ein Raster-Tile-Template (`{z}/{x}/{y}`) in einen MapLibre-Raster-Style, online (proxied
 * Upstream) wie offline (aktive Raster-MBTiles). Die URL geht verbatim durch (`transformRequest`
 * absolutiert im Worker); die Attribution läuft config-autoritativ (`aktuelleAttribution`), nicht
 * über die Source.
 */
function rasterStyle(tilesUrl: string, tileSize = 256): StyleSpecification {
  return {
    version: 8,
    sources: {
      raster: { type: 'raster', tiles: [tilesUrl], tileSize },
    },
    layers: [{ id: 'raster', type: 'raster', source: 'raster' }],
  } as StyleSpecification;
}

/**
 * `transformRequest` für MapLibre: absolutiert root-relative URLs (`/api/map/proxy/…`) gegen die
 * Origin — im Web-Worker ohne Dokument-Base-URL scheiterten sie mit „Failed to parse URL". Absolute
 * URLs bleiben unangetastet, protokoll-relative `//host` sind ausgenommen.
 */
export function absolutiereProxyAnfrage(url: string): { url: string } {
  // String-Konkatenation statt `new URL()`: Letzteres percent-kodierte `{z}`/`{x}`/`{y}` (defensiv
  // — MapLibre ruft transformRequest mit substituierten URLs).
  if (url.startsWith('/') && !url.startsWith('//')) {
    return { url: window.location.origin + url };
  }
  return { url };
}

/**
 * Style für einen Online-View: Vektor → `lfh-stil://`-Adresse, Raster → verpackter Raster-Style.
 * Den Vektorstil lädt der Handler aus `onlineStilProtokoll.ts`, der das root-relative Sprite der
 * Proxy-Umschreibung absolut setzt (LLH-2248); die Karte muss ihn vorher anmelden.
 */
export function baueOnlineStyle(stil: OnlineStyle): StyleSpecification | string {
  if (stil.typ === 'raster') return rasterStyle(stil.url);
  // Relative Proxy-URLs gegen die Origin absolutieren (idempotent): der Handler holt sie per
  // `fetch`, und das Sprite wird gegen genau diese URL aufgelöst.
  return onlineStilAdresse(new URL(stil.url, window.location.origin).href);
}

/**
 * Wählt den Style passend zu Modus + Theme + Verfügbarkeit. Im Online-Modus wird der
 * übergebene View verwendet; fehlt er → Blind-Style. Offline → Shortbread-Style.
 */
export function baueBasemapStyle(
  modus: BasemapModus,
  theme: KartenTheme,
  config: KarteServerConfig | undefined,
  onlineStil: OnlineStyle | undefined,
): StyleSpecification | string {
  if (modus === 'online' && onlineStil) return baueOnlineStyle(onlineStil);
  if (modus === 'offline') {
    // Alle bereiten Vektor-Regionen gemeinsam in einem Style. Raster-Offline-Karten laufen über den
    // Kompat-Pfad `offline_tiles_url` (erste Region).
    const vektorRegionen = (config?.offline_regionen ?? []).filter((r) => r.format !== 'raster');
    if (vektorRegionen.length > 0) return offlineStyle(theme, vektorRegionen);
    // Kompat/Fallback für Configs ohne offline_regionen (alte Backends) oder Raster-Offline-Karten.
    if (config?.offline_tiles_url) {
      return config.offline_format === 'raster'
        ? rasterStyle(config.offline_tiles_url)
        : offlineStyle(theme, [
            // Regional-Pack-Default: der Kompat-Pfad kennt keine Regions-Angabe.
            {
              karte_id: 0,
              name: '',
              tiles_url: config.offline_tiles_url,
              attribution: config.offline_attribution,
              format: 'vektor',
              maxzoom: 14,
            },
          ]);
    }
  }
  return blindStyle(theme);
}

/**
 * Helligkeit der tatsächlich gezeichneten Grundlage (LLH-1486), das Thema der taktischen Zeichen
 * (`markerIconKey`). Folgt derselben Wahl wie `baueBasemapStyle`: Blindstil und Offline-Vektorstil
 * färbt `theme`, sie sind so hell oder dunkel wie das aufgelöste Kartenthema. Eine Online-Karte und
 * eine Raster-Offline-Karte bringen ihr eigenes Bild mit und folgen dem Thema nicht: hell, außer die
 * Online-Quelle ist als dunkel markiert (`dunkel`), dann auch am Tag dunkel.
 */
export function grundlageTheme(
  modus: BasemapModus,
  theme: KartenTheme,
  config: KarteServerConfig | undefined,
  onlineStil: OnlineStyle | undefined,
): KartenTheme {
  if (modus === 'online' && onlineStil) return onlineStil.dunkel ? 'dark' : 'light';
  if (modus === 'offline') {
    const vektorRegionen = (config?.offline_regionen ?? []).filter((r) => r.format !== 'raster');
    if (vektorRegionen.length > 0) return theme;
    if (config?.offline_tiles_url && config.offline_format === 'raster') return 'light';
  }
  return theme;
}

/**
 * Config-autoritative Pflicht-Attribution des aktiven Views. Online: die des Views; offline: die
 * Lizenz der aktiven Offline-Karte (auch ohne Netz rechtlich sichtbar); blind: keine.
 */
export function aktuelleAttribution(
  modus: BasemapModus,
  onlineStil: OnlineStyle | undefined,
  config: KarteServerConfig | undefined,
): string | null {
  // `?? null`: `attribution` ist absent statt null (`?: string | null`).
  if (modus === 'online' && onlineStil) return onlineStil.attribution ?? null;
  if (modus === 'offline') {
    // Über alle sichtbaren Regionen dedupliziert (meist identisch, © OSM/ODbL). Fallback: das
    // Kompat-Feld `offline_attribution`.
    const regionen = config?.offline_regionen ?? [];
    const uniq = [...new Set(regionen.map((r) => r.attribution).filter((a): a is string => !!a))];
    if (uniq.length > 0) return uniq.join(' · ');
    return config?.offline_attribution ?? null;
  }
  return null;
}
