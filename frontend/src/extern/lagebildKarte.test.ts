import { describe, expect, it } from 'vitest';
import { kartenAnfrageMitSchluessel, lagebildKartenDaten } from './lagebildKarte';

/** Karte der Seite `/extern` (LLH-1496) als Eingaben der Monitorkarte. */
describe('lagebildKartenDaten', () => {
  it('ordnet Einsatzort, Zonen, Abschnitte, UHS und Zeichen zu, Unlesbares fällt weg', () => {
    const polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [8.6, 50.1],
          [8.7, 50.1],
          [8.6, 50.1],
        ],
      ],
    };
    const daten = lagebildKartenDaten({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [10.56, 52.96] },
          properties: { kind: 'einsatzort' },
        },
        {
          type: 'Feature',
          geometry: polygon,
          properties: { kind: 'zone', id: 3, typ: 'sperrgebiet' },
        },
        {
          type: 'Feature',
          geometry: polygon,
          properties: { kind: 'abschnitt', id: 4, bezeichnung: 'Nord', kurzbezeichnung: 'N' },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [10.5, 52.9] },
          properties: {
            kind: 'uhs',
            id: 5,
            bezeichnung: 'UHS 1',
            typ: 'behandlungsplatz',
            belegt: 3,
            plaetze: 8,
            wartend: 2,
          },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [10.4, 52.8] },
          properties: { kind: 'zeichen', id: 6, zeichen_spec: '{"v":1}' },
        },
        // Ohne Zeichenbeschreibung oder ohne Punkt kein Zeichen.
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [10.4, 52.8] },
          properties: { kind: 'zeichen', id: 8 },
        },
        {
          type: 'Feature',
          geometry: null,
          properties: { kind: 'zeichen', id: 9, zeichen_spec: '{}' },
        },
        { type: 'Feature', geometry: null, properties: { kind: 'uhs', id: 7 } },
      ],
    });
    expect(daten.einsatzort).toEqual({ lat: 52.96, lon: 10.56 });
    expect(daten.zonen).toEqual([
      { id: 3, typ: 'sperrgebiet', geometrie: JSON.stringify(polygon) },
    ]);
    expect(daten.abschnitte).toEqual([
      {
        id: 4,
        bezeichnung: 'Nord',
        kurzbezeichnung: 'N',
        flaeche_geojson: JSON.stringify(polygon),
      },
    ]);
    expect(daten.uhs).toHaveLength(1);
    expect(daten.uhs[0]).toMatchObject({
      id: 5,
      bezeichnung: 'UHS 1',
      belegt: 3,
      plaetze: 8,
      wartend: 2,
      lat: 52.9,
      lon: 10.5,
    });
    // LLH-2383: das Zeichen mit Ort und Zeichenbeschreibung, ohne Beschriftung.
    expect(daten.zeichen).toEqual([{ id: 6, lat: 52.8, lon: 10.4, zeichen_spec: '{"v":1}' }]);
  });

  it('Stufe „Öffentlich“: die Antwort trägt keine Zeichen, die Karte zeigt keine', () => {
    const daten = lagebildKartenDaten({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [10.56, 52.96] },
          properties: { kind: 'einsatzort' },
        },
      ],
    });
    expect(daten.zeichen).toEqual([]);
  });

  it('ohne Karte bleibt alles leer', () => {
    expect(lagebildKartenDaten(undefined)).toEqual({
      einsatzort: null,
      uhs: [],
      zonen: [],
      abschnitte: [],
      zeichen: [],
    });
  });
});

describe('kartenAnfrageMitSchluessel', () => {
  const o = window.location.origin;
  const anfrage = kartenAnfrageMitSchluessel('S');

  it('eigene Proxy-Adressen tragen den Schlüssel, root-relativ wie absolut', () => {
    expect(anfrage('/api/map/proxy/1/tile/5/6/7')).toEqual({
      url: `${o}/api/map/proxy/1/tile/5/6/7`,
      headers: { Authorization: 'Bearer S' },
    });
  });

  it('der Online-Stil hinter lfh-stil:// trägt den Schlüssel (LLH-2248)', () => {
    const stil = `lfh-stil://${o}/api/map/proxy/1/style.json`;
    expect(anfrage(stil)).toEqual({ url: stil, headers: { Authorization: 'Bearer S' } });
  });

  it('fremde Quellen bekommen keinen Schlüssel', () => {
    expect(anfrage('https://kacheln.example/1/2/3.png')).toEqual({
      url: 'https://kacheln.example/1/2/3.png',
    });
    expect(anfrage('lfh-stil://https://kacheln.example/style.json')).toEqual({
      url: 'lfh-stil://https://kacheln.example/style.json',
    });
  });
});
