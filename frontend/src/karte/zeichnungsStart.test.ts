import { describe, expect, it } from 'vitest';
import { PUNKT_ZOOM } from '../pages/lagekarte/startAnsicht';
import { zeichnungsStart } from './zeichnungsStart';

const flaeche = (ring: [number, number][]) => ({
  geometrie: JSON.stringify({ type: 'Polygon', coordinates: [ring] }),
});
const linie = (zug: [number, number][]) => ({
  geometrie: JSON.stringify({ type: 'LineString', coordinates: zug }),
});

describe('zeichnungsStart (LLH-2594)', () => {
  it('nichts gezeichnet → null: die Karte behält ihre Startansicht', () => {
    expect(zeichnungsStart([], [])).toBeNull();
  });

  it('ein einzelnes Zeichen → Punkt mit Ortsteil-Zoom', () => {
    expect(zeichnungsStart([], [{ lat: 53.5, lon: 10.0 }])).toEqual({
      art: 'punkt',
      lng: 10.0,
      lat: 53.5,
      zoom: PUNKT_ZOOM,
    });
  });

  it('Zonen und Zeichen → Rahmen um alles', () => {
    const start = zeichnungsStart(
      [
        flaeche([
          [9.0, 52.0],
          [9.2, 52.0],
          [9.2, 52.1],
          [9.0, 52.0],
        ]),
        linie([
          [8.8, 52.3],
          [8.9, 52.4],
        ]),
      ],
      [{ lat: 51.9, lon: 9.5 }],
    );
    expect(start).toEqual({ art: 'rahmen', west: 8.8, sued: 51.9, ost: 9.5, nord: 52.4 });
  });

  it('Kreis ohne lesbares Polygon zählt über seine Mitte', () => {
    expect(
      zeichnungsStart(
        [{ geometrie: '', kreis_mitte_lat: 48.1, kreis_mitte_lon: 11.5, kreis_radius_m: 300 }],
        [],
      ),
    ).toEqual({ art: 'punkt', lng: 11.5, lat: 48.1, zoom: PUNKT_ZOOM });
  });

  it('unlesbare Geometrie und ungültige Koordinaten zählen nicht', () => {
    expect(zeichnungsStart([{ geometrie: '{kaputt' }], [{ lat: 95, lon: 10 }])).toBeNull();
  });
});
