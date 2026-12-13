import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { globalKeys } from '../../api/queryKeys';
import { planungZonenFeatures } from '../../karte/KartenZeichnen';
import {
  entwurfAblage,
  entwurfAlsAblage,
  entwurfIstLeer,
  type SkizzenEntwurf,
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

describe('Entwurf der Karte ohne Einsatz (LLH-2583): zeichnen vor dem „Ablegen“', () => {
  const entwurf = (qc: QueryClient) =>
    qc.getQueryData<SkizzenEntwurf>(globalKeys.skizzeEntwurf()) as SkizzenEntwurf;

  it('legt an, ändert und löscht im Speicher, ohne Anfrage', async () => {
    const qc = new QueryClient();
    const ablage = entwurfAblage(qc);
    await ablage.zoneAnlegen({
      typ: 'absperrbereich',
      geometrie_typ: 'Polygon',
      geometrie: POLYGON,
      label: ' Festmeile ',
    });
    const { id } = await ablage.zeichenAnlegen({ lat: 51.5, lon: 9.9, zeichen_spec: '{}' });
    expect(entwurf(qc).zonen.map((z) => z.label)).toEqual(['Festmeile']);
    expect(entwurf(qc).zeichen.map((z) => z.id)).toEqual([id]);

    const zoneId = entwurf(qc).zonen[0].id;
    await ablage.zoneAendern(zoneId, { typ: 'freie_skizze', farbe: '#AA3300', notiz: 'Zufahrt' });
    expect(entwurf(qc).zonen[0]).toMatchObject({
      typ: 'freie_skizze',
      farbe: '#aa3300',
      notiz: 'Zufahrt',
    });
    // Weg von der freien Skizze geht die Farbe, wie am Server.
    await ablage.zoneAendern(zoneId, { typ: 'sperrgebiet' });
    expect(entwurf(qc).zonen[0].farbe).toBeNull();

    await ablage.zeichenAendern(id, { label: 'UHS' });
    expect(entwurf(qc).zeichen[0].label).toBe('UHS');
    await ablage.zoneLoeschen(zoneId);
    await ablage.zeichenLoeschen(id);
    expect(entwurfIstLeer(entwurf(qc))).toBe(true);
    await expect(ablage.zoneAendern(zoneId, { label: 'x' })).rejects.toThrow();
  });

  it('ein Kreis wird zum Polygon und geht beim Ablegen als Kreis', async () => {
    const qc = new QueryClient();
    const ablage = entwurfAblage(qc);
    await ablage.zoneAnlegen({
      typ: 'freie_skizze',
      kreis: { mitte_lat: 51.5, mitte_lon: 9.9, radius_m: 100 },
    });
    const zone = entwurf(qc).zonen[0];
    expect(JSON.parse(zone.geometrie).type).toBe('Polygon');
    expect(zone.kreis_radius_m).toBe(100);

    await ablage.zoneAendern(zone.id, { kreis_radius_m: 250 });
    expect(entwurf(qc).zonen[0].kreis_radius_m).toBe(250);
    expect(entwurf(qc).zonen[0].geometrie).not.toBe(zone.geometrie);

    await ablage.zeichenAnlegen({ lat: 51.6, lon: 9.8, zeichen_spec: '{"v":1}', label: 'A' });
    expect(entwurfAlsAblage('Stadtfest', entwurf(qc))).toEqual({
      name: 'Stadtfest',
      zones: [
        {
          kind: 'freie_skizze',
          circle: { center_lat: 51.5, center_lon: 9.9, radius_m: 250 },
          label: null,
          color: null,
          note: null,
        },
      ],
      symbols: [{ lat: 51.6, lon: 9.8, symbol_spec: '{"v":1}', label: 'A' }],
    });

    // Punkte bearbeitet: aus dem Kreis wird eine Fläche, die als Geometrie hinausgeht.
    await ablage.zoneAendern(zone.id, { geometrie: POLYGON });
    expect(entwurfAlsAblage('x', entwurf(qc)).zones[0]).toMatchObject({
      geometry_type: 'Polygon',
      geometry: POLYGON,
    });
  });
});
