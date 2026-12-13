import { describe, expect, it } from 'vitest';
import { planungZonenFeatures } from '../../karte/PlanungZeichnen';
import {
  planSymbolAlsFreiesZeichen,
  planSymbolPatch,
  planZoneAlsLageZone,
  planZoneBody,
  planZonePatch,
} from './zeichnungsAblage';

const POLYGON = JSON.stringify({
  type: 'Polygon',
  coordinates: [
    [
      [9.9, 51.5],
      [9.91, 51.5],
      [9.91, 51.51],
      [9.9, 51.5],
    ],
  ],
});

describe('Ablage der Planung (LLH-2582): Formen der Lagekarte auf die Felder der Planung', () => {
  it('eine gezeichnete Fläche geht mit Geometrie, ohne Ansicht und Bezirk', () => {
    expect(
      planZoneBody({
        typ: 'absperrbereich',
        geometrie_typ: 'Polygon',
        geometrie: POLYGON,
        label: 'Festmeile',
        ansicht_id: 3,
      }),
    ).toEqual({
      kind: 'absperrbereich',
      geometry_type: 'Polygon',
      geometry: POLYGON,
      label: 'Festmeile',
    });
  });

  it('ein Kreis geht als Mitte und Radius, ohne Geometrie', () => {
    expect(
      planZoneBody({
        typ: 'sperrgebiet',
        geometrie_typ: 'Polygon',
        geometrie: POLYGON,
        kreis: { mitte_lat: 51.5, mitte_lon: 9.9, radius_m: 150 },
      }),
    ).toEqual({
      kind: 'sperrgebiet',
      circle: { center_lat: 51.5, center_lon: 9.9, radius_m: 150 },
    });
  });

  it('ein Patch trägt nur gesendete Felder, null leert', () => {
    expect(planZonePatch({ label: null, kreis_radius_m: 200 })).toEqual({
      label: null,
      circle_radius_m: 200,
    });
    expect(planSymbolPatch({ zeichen_spec: '{"a":1}' })).toEqual({ symbol_spec: '{"a":1}' });
  });

  it('Zone und Zeichen der Planung zeichnen wie die der Lagekarte', () => {
    const zone = planZoneAlsLageZone({
      id: 1,
      plan_id: 7,
      kind: 'sperrgebiet',
      geometry_type: 'Polygon',
      geometry: POLYGON,
      label: 'Bühne',
      color: null,
      note: null,
      circle_center_lat: 51.5,
      circle_center_lon: 9.9,
      circle_radius_m: 100,
      created_at: '2026-12-12T08:00:00Z',
      updated_at: '2026-12-12T08:00:00Z',
    });
    const [feature] = planungZonenFeatures([zone]);
    expect(feature.typ).toBe('sperrgebiet');
    expect(feature.kreis?.radiusM).toBe(100);
    expect(feature.label).toBe('Bühne · r = 100 m');

    const zeichen = planSymbolAlsFreiesZeichen({
      id: 2,
      plan_id: 7,
      lat: 51.5,
      lon: 9.9,
      symbol_spec: '{}',
      label: null,
      created_at: '2026-12-12T08:00:00Z',
      updated_at: '2026-12-12T08:00:00Z',
    });
    expect(zeichen).toMatchObject({ id: 2, lat: 51.5, lon: 9.9, zeichen_spec: '{}', label: null });
  });
});
