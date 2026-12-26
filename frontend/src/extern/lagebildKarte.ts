import type {
  GeoJsonFeatureCollection,
  LagemonitorAbschnitt,
  LagemonitorUhs,
  LagemonitorZone,
  UhsTyp,
  ZoneTyp,
} from '../api/types';

import type { MonitorPunkt } from '../geraet/LagemonitorKarte';
import type { MonitorZeichen } from '../geraet/monitorZeichen';
import { absolutiereProxyAnfrage } from '../pages/lagekarte/basemapStil';
import { stilUrlAus } from '../pages/lagekarte/onlineStilProtokoll';

/** Was die Monitorkarte aus der Karte der Antwort zeichnet. */
export interface LagebildKartenDaten {
  einsatzort: MonitorPunkt | null;
  uhs: LagemonitorUhs[];
  zonen: LagemonitorZone[];
  abschnitte: LagemonitorAbschnitt[];
  /** Taktische Zeichen ohne Beschriftung (LLH-2383); die Stufe „Öffentlich“ bringt keine mit. */
  zeichen: MonitorZeichen[];
}

function punktAus(geometry: unknown): MonitorPunkt | null {
  const g = geometry as { type?: unknown; coordinates?: unknown } | null | undefined;
  if (g?.type !== 'Point' || !Array.isArray(g.coordinates)) return null;
  const [lon, lat] = g.coordinates as unknown[];
  return typeof lon === 'number' && typeof lat === 'number' ? { lat, lon } : null;
}

const zahl = (wert: unknown): number => (typeof wert === 'number' ? wert : 0);
const text = (wert: unknown): string | null => (typeof wert === 'string' ? wert : null);

/**
 * Die Karte der Seite `/extern` (LLH-1496) als Eingaben der Monitorkarte
 * (`geraet/LagemonitorKarte.tsx`): Einsatzort, UHS mit Belegung, Gefahrenzonen und
 * Abschnittsflächen und die taktischen Zeichen (LLH-2383, ohne Beschriftung). Unbekannte Arten,
 * unlesbare Geometrien und Zeichen ohne Zeichenbeschreibung fallen still weg.
 */
export function lagebildKartenDaten(
  karte: GeoJsonFeatureCollection | null | undefined,
): LagebildKartenDaten {
  const daten: LagebildKartenDaten = {
    einsatzort: null,
    uhs: [],
    zonen: [],
    abschnitte: [],
    zeichen: [],
  };
  for (const f of karte?.features ?? []) {
    const p = f.properties ?? {};
    const id = zahl(p.id);
    switch (p.kind) {
      case 'einsatzort':
        daten.einsatzort = punktAus(f.geometry);
        break;
      case 'zone':
        if (f.geometry && typeof p.typ === 'string') {
          daten.zonen.push({ id, typ: p.typ as ZoneTyp, geometrie: JSON.stringify(f.geometry) });
        }
        break;
      case 'abschnitt':
        if (f.geometry) {
          daten.abschnitte.push({
            id,
            bezeichnung: text(p.bezeichnung) ?? '',
            kurzbezeichnung: text(p.kurzbezeichnung),
            flaeche_geojson: JSON.stringify(f.geometry),
          });
        }
        break;
      case 'zeichen': {
        const ort = punktAus(f.geometry);
        const spec = text(p.zeichen_spec);
        if (ort && spec) daten.zeichen.push({ id, lat: ort.lat, lon: ort.lon, zeichen_spec: spec });
        break;
      }
      case 'uhs': {
        const ort = punktAus(f.geometry);
        if (ort) {
          daten.uhs.push({
            id,
            bezeichnung: text(p.bezeichnung) ?? '',
            belegt: zahl(p.belegt),
            plaetze: zahl(p.plaetze),
            wartend: zahl(p.wartend),
            // Die Monitorkarte zeigt nur Bezeichnung und Belegung; Kräfte, Art und Zustand
            // trägt die Karte nicht.
            kraefte: 0,
            typ: (text(p.typ) ?? 'sonstige') as UhsTyp,
            status: 'aktiv',
            lat: ort.lat,
            lon: ort.lon,
          });
        }
        break;
      }
    }
  }
  return daten;
}

/**
 * `transformRequest` der Karte auf `/extern`: Der Karten-Proxy nimmt den Schlüssel des Links wie
 * eine Sitzung; er geht nur an die eigenen Proxy-Adressen, nie an eine fremde Kachelquelle. Der
 * Online-Stil kommt als `lfh-stil://<Stil-URL>` (LLH-2248): geprüft wird die Stil-URL dahinter,
 * sonst lüde der Stil ohne Schlüssel und scheiterte.
 */
export function kartenAnfrageMitSchluessel(
  schluessel: string,
): (url: string) => { url: string; headers?: Record<string, string> } {
  return (url) => {
    const r = absolutiereProxyAnfrage(url);
    return stilUrlAus(r.url).startsWith(`${window.location.origin}/api/map/proxy/`)
      ? { ...r, headers: { Authorization: `Bearer ${schluessel}` } }
      : r;
  };
}
