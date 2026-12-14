import type { KarteMarker } from './marker';

/**
 * Wohin die Lagekarte beim Öffnen schaut. Reihenfolge, jede Stufe nur mit echten Daten:
 * 1. Zentrum der aktiven Ansicht, wenn sie eins trägt (`zentrum_lat`/`zentrum_lon`).
 * 2. Der Einsatzort-Marker — der fachliche Bezugspunkt des Einsatzes.
 * 3. Genau ein verortetes Objekt → auf dieses.
 * 4. Mehrere verortete Objekte → Rahmen um alle.
 * 5. Nichts verortet → `null`: die Karte bleibt auf der neutralen Übersicht.
 *
 * Der Zoom kommt aus der Ansicht (`zoom`, gesät aus `karten_zoom_start`), sonst {@link PUNKT_ZOOM}.
 * Rein, damit die Entscheidung ohne WebGL prüfbar ist.
 */
export type StartAnsicht =
  | { art: 'punkt'; lng: number; lat: number; zoom: number }
  | { art: 'rahmen'; west: number; sued: number; ost: number; nord: number };

/** Zoom auf einen einzelnen Bezugspunkt: Ortsteil-Maßstab, Straßen und Gebäude lesbar. */
export const PUNKT_ZOOM = 14;

interface AnsichtZentrum {
  zentrum_lat?: number | null;
  zentrum_lon?: number | null;
  zoom?: number | null;
}

function gueltig(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function startAnsicht(
  marker: readonly Pick<KarteMarker, 'typ' | 'lat' | 'lon'>[],
  ansicht?: AnsichtZentrum | null,
): StartAnsicht | null {
  const zoom = ansicht?.zoom != null && Number.isFinite(ansicht.zoom) ? ansicht.zoom : PUNKT_ZOOM;
  const lat = ansicht?.zentrum_lat;
  const lon = ansicht?.zentrum_lon;
  if (lat != null && lon != null && gueltig(lat, lon)) return { art: 'punkt', lng: lon, lat, zoom };

  const punkte = marker.filter((m) => gueltig(m.lat, m.lon));
  const ort = punkte.find((m) => m.typ === 'einsatzort');
  if (ort) return { art: 'punkt', lng: ort.lon, lat: ort.lat, zoom };
  return punkteRahmen(punkte, zoom);
}

/**
 * Ausschnitt um Punkte: keiner → `null`, alle auf einer Stelle → Punkt mit `zoom`, sonst Rahmen um
 * alle. Ungültige Koordinaten zählen nicht. Auch für die Karte ohne Einsatz (LLH-2594,
 * `karte/zeichnungsStart.ts`).
 */
export function punkteRahmen(
  punkte: readonly { lat: number; lon: number }[],
  zoom: number = PUNKT_ZOOM,
): StartAnsicht | null {
  let west = Infinity;
  let sued = Infinity;
  let ost = -Infinity;
  let nord = -Infinity;
  for (const m of punkte) {
    if (!gueltig(m.lat, m.lon)) continue;
    west = Math.min(west, m.lon);
    ost = Math.max(ost, m.lon);
    sued = Math.min(sued, m.lat);
    nord = Math.max(nord, m.lat);
  }
  if (west === Infinity) return null;
  // Alle Punkte auf einer Stelle: ein Rahmen ohne Ausdehnung zöge fitBounds auf maxZoom.
  if (west === ost && sued === nord) return { art: 'punkt', lng: west, lat: sued, zoom };
  return { art: 'rahmen', west, sued, ost, nord };
}
