import type { FreiesZeichen, LageZone } from '../api/types';
import { kreisAusZone, parseGeometry } from '../pages/lagekarte/geo';
import { punkteRahmen, type StartAnsicht } from '../pages/lagekarte/startAnsicht';

/**
 * Startausschnitt der Karte ohne Einsatz (LLH-2594): ein Rahmen um alle Zonen und freien Zeichen
 * einer Skizze, Planung oder des Entwurfs. Nichts gezeichnet → `null`, die Karte behält ihre
 * Startansicht. Ein Kreis zählt über sein Polygon; fehlt es, über die Mitte. Rein, damit die
 * Entscheidung ohne WebGL prüfbar ist; angewandt wird sie wie auf der Lagekarte genau einmal
 * (`startAnsicht` der `Kartenflaeche`).
 */
export function zeichnungsStart(
  zonen: readonly Pick<
    LageZone,
    'geometrie' | 'kreis_mitte_lat' | 'kreis_mitte_lon' | 'kreis_radius_m'
  >[],
  freieZeichen: readonly Pick<FreiesZeichen, 'lat' | 'lon'>[],
): StartAnsicht | null {
  const punkte: { lat: number; lon: number }[] = [];
  for (const z of zonen) {
    const g = parseGeometry(z.geometrie);
    const zuege = g ? (g.type === 'Polygon' ? g.coordinates : [g.coordinates]) : [];
    let gezaehlt = false;
    for (const zug of zuege) {
      for (const [lon, lat] of zug) {
        punkte.push({ lat, lon });
        gezaehlt = true;
      }
    }
    const kreis = gezaehlt ? null : kreisAusZone(z);
    if (kreis) punkte.push(kreis.mitte);
  }
  for (const s of freieZeichen) punkte.push({ lat: s.lat, lon: s.lon });
  return punkteRahmen(punkte);
}
