import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Drawing } from '@einsatzzeichen/schema';
import type { KartenTheme } from '../pages/lagekarte/basemapStil';
import {
  baueZeichenRegistry,
  markerIconKey,
  ZEICHEN_KARTEN_PX,
} from '../pages/lagekarte/markerIcons';

/**
 * Taktische Zeichen der Monitorkarte (LLH-2383): die einsatzweiten freien Zeichen der Lagekarte,
 * ohne Beschriftung, im Lagemonitor (Block `zeichen` von `situation-monitor`) und im Lagebild für
 * Externe (Features `kind: "zeichen"` der `karte`). Gezeichnet wie auf der Lagekarte: über den
 * einen Leseadapter (`zeichen/freiesZeichen.ts`, `markerIconKey`), als Bild `ez|…` einer
 * Symbol-Ebene, nachts mit dem Render-Theme `dark` (LLH-1141). Eine Spec, die nicht zeichnet, wird
 * zum Platzhalter-Punkt wie dort.
 */

/** Ein Zeichen, wie die Monitorkarte es bekommt: Ort und Zeichenbeschreibung, kein Name. */
export interface MonitorZeichen {
  id: number;
  lat: number;
  lon: number;
  zeichen_spec: string;
}

/**
 * Kantenlänge eines Zeichens auf dem Lagemonitor in px: doppelt so groß wie auf der Lagekarte,
 * wie die Großbild-Schrift (28 px) gegenüber der Kartenschrift steht; aus der Entfernung lesbar.
 */
export const GROSS_ZEICHEN_PX = 2 * ZEICHEN_KARTEN_PX;

export const MONITOR_ZEICHEN_QUELLE = 'monitor-zeichen';
export const MONITOR_ZEICHEN_EBENE = 'monitor-zeichen';

interface ZeichenFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: { id: number; icon: string };
}

export interface MonitorZeichenDaten {
  fc: { type: 'FeatureCollection'; features: ZeichenFeature[] };
  /** Bildschlüssel → Zeichnung, für den Bild-Resolver (`kartenbildResolver`). */
  registry: Map<string, Drawing>;
}

/** Features der Ebene und die Zeichnungen ihrer Bilder, unter dem Kartenthema. */
export function monitorZeichenDaten(
  zeichen: readonly MonitorZeichen[],
  kartenTheme: KartenTheme,
): MonitorZeichenDaten {
  const marker = zeichen.map((z) => ({
    z,
    mk: { typ: 'freies_zeichen' as const, freiesZeichen: { zeichen_spec: z.zeichen_spec } },
  }));
  const features: ZeichenFeature[] = [];
  for (const { z, mk } of marker) {
    const icon = markerIconKey(mk, kartenTheme);
    if (!icon) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [z.lon, z.lat] },
      properties: { id: z.id, icon },
    });
  }
  return {
    fc: { type: 'FeatureCollection', features },
    registry: baueZeichenRegistry(
      marker.map((m) => m.mk),
      kartenTheme,
    ),
  };
}

/**
 * Quelle und Ebene der Zeichen anlegen, falls sie fehlen, und die Ebene nach oben legen: über
 * Abschnittsflächen und Zonen. Die Marken (UHS, Abschnittsname, Einsatzort) sind DOM-Marker und
 * liegen ohnehin darüber.
 */
export function sorgeFuerZeichenEbene(map: MapLibreMap, daten: MonitorZeichenDaten['fc']) {
  if (!map.getSource(MONITOR_ZEICHEN_QUELLE)) {
    map.addSource(MONITOR_ZEICHEN_QUELLE, { type: 'geojson', data: daten as never });
  }
  if (!map.getLayer(MONITOR_ZEICHEN_EBENE)) {
    map.addLayer({
      id: MONITOR_ZEICHEN_EBENE,
      type: 'symbol',
      source: MONITOR_ZEICHEN_QUELLE,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
  } else {
    map.moveLayer(MONITOR_ZEICHEN_EBENE);
  }
}
