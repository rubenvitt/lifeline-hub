import { describe, expect, it } from 'vitest';
import type { RasterZeile } from '../meldebildRaster';
import { testZeile } from './testZeile';
import type { RueckmeldungAnzeige } from '../meldebildRaster';
import type { Einstufung } from '../zeitachse';
import { alleHinweise, hinweiseDerEinheit } from './hinweise';

const zeile = testZeile;

const ktw = zeile({
  key: 'ef-2',
  art: 'fahrzeug',
  bezeichnung: 'Rotkreuz Musterstadt 85-2',
  zusatz: 'KTW',
  kategorie: 'nicht_verfuegbar',
  ausfall: true,
});
const lena = zeile({ key: 'ep-7', art: 'person', bezeichnung: 'Lena Beispiel', ausfall: true });
const rucksack = zeile({
  key: 'em-3',
  art: 'material',
  bezeichnung: 'Sanitätsrucksack',
  status: { ton: 'achtung', wort: 'Desinfektion nötig ×1', code: null },
  ausfall: true,
});
const gesund = zeile({ key: 'ef-1', art: 'fahrzeug', bezeichnung: 'Rotkreuz Musterstadt 64-1' });

const einheit = (id: number, kinder: RasterZeile[], name = `Einheit ${id}`) =>
  zeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, bezeichnung: name, children: kinder });

const ueberfaellig: RueckmeldungAnzeige = { zustand: 'ueberfaellig', letzte: null, seitMin: 40 };
const keine: RueckmeldungAnzeige = { zustand: 'keine', letzte: null, seitMin: null };

describe('hinweiseDerEinheit', () => {
  it('Fahrzeug nicht einsatzbereit: Typ und Funkrufname-Kurzform', () => {
    expect(hinweiseDerEinheit(einheit(1, [gesund, ktw]), null)).toEqual([
      {
        art: 'ausfall_fahrzeug',
        rolle: 'alarm',
        text: 'KTW 85-2 nicht einsatzbereit',
        mittelKey: 'ef-2',
      },
    ]);
  });

  it('Fahrzeug ohne Typ: nur der Funkrufname', () => {
    const fz = { ...ktw, zusatz: null };
    expect(hinweiseDerEinheit(einheit(1, [fz]), null)[0].text).toBe('85-2 nicht einsatzbereit');
  });

  it('Person ausgefallen, auch auf einem Fahrzeug und unter „Ohne Fahrzeug“', () => {
    const fz = { ...gesund, children: [lena] };
    const ofz = zeile({
      key: 'ofz-1',
      art: 'ohne-fahrzeug',
      children: [{ ...lena, key: 'ep-8', bezeichnung: 'Clara Muster' }],
    });
    expect(hinweiseDerEinheit(einheit(1, [fz, ofz]), null)).toEqual([
      {
        art: 'ausfall_person',
        rolle: 'alarm',
        text: 'Lena Beispiel ausgefallen',
        mittelKey: 'ep-7',
      },
      {
        art: 'ausfall_person',
        rolle: 'alarm',
        text: 'Clara Muster ausgefallen',
        mittelKey: 'ep-8',
      },
    ]);
  });

  it('Material und Beladung: Bezeichnung und Zustand, Achtung', () => {
    const material = zeile({ key: 'mtl-1', art: 'material-gruppe', children: [rucksack] });
    const beladung = zeile({
      key: 'bel-1',
      art: 'material-gruppe',
      children: [
        {
          ...rucksack,
          key: 'em-4',
          bezeichnung: 'Stromerzeuger',
          status: { ton: 'alarm', wort: 'defekt · 1 von 2 übrig', code: null },
        },
      ],
    });
    const fz = { ...gesund, children: [beladung] };
    expect(hinweiseDerEinheit(einheit(1, [fz, material]), null)).toEqual([
      {
        art: 'material',
        rolle: 'achtung',
        text: 'Material: Stromerzeuger, defekt',
        mittelKey: 'em-4',
      },
      {
        art: 'material',
        rolle: 'achtung',
        text: 'Material: Sanitätsrucksack, Desinfektion nötig',
        mittelKey: 'em-3',
      },
    ]);
  });

  it('Rückmeldung überfällig mit Dauer', () => {
    expect(hinweiseDerEinheit(einheit(1, []), ueberfaellig)).toEqual([
      {
        art: 'rueckmeldung_ueberfaellig',
        rolle: 'alarm',
        text: 'Rückmeldung überfällig, 40 min',
        mittelKey: null,
      },
    ]);
  });

  it('Rückmeldung nie', () => {
    expect(hinweiseDerEinheit(einheit(1, []), keine)[0]).toMatchObject({
      art: 'rueckmeldung_keine',
      text: 'Keine Rückmeldung',
    });
  });

  it('Reihenfolge: Ausfall, Rückmeldung, Material', () => {
    const material = zeile({ key: 'mtl-1', art: 'material-gruppe', children: [rucksack] });
    const arten = hinweiseDerEinheit(einheit(1, [material, ktw]), keine).map((h) => h.art);
    expect(arten).toEqual(['ausfall_fahrzeug', 'rueckmeldung_keine', 'material']);
  });

  it('Mittel einer Untereinheit zählen nicht bei der Obereinheit', () => {
    expect(hinweiseDerEinheit(einheit(1, [einheit(2, [ktw])]), null)).toEqual([]);
  });

  it('keine Gründe: leer', () => {
    expect(hinweiseDerEinheit(einheit(1, [gesund]), null)).toEqual([]);
  });
});

describe('alleHinweise', () => {
  it('rekursiv, mit der Einheit, die es betrifft', () => {
    const raster = [einheit(1, [gesund, einheit(2, [ktw], 'Sanitätsgruppe UHS')], 'Zug')];
    const r = new Map([['eh-1', ueberfaellig]]);
    expect(alleHinweise(raster, r)).toEqual([
      expect.objectContaining({
        einheitId: 1,
        einheitKey: 'eh-1',
        einheit: 'Zug',
        art: 'rueckmeldung_ueberfaellig',
      }),
      expect.objectContaining({
        einheitId: 2,
        einheitKey: 'eh-2',
        einheit: 'Sanitätsgruppe UHS',
        art: 'ausfall_fahrzeug',
      }),
    ]);
  });

  it('„Ohne Einheit“ trägt keine Hinweise', () => {
    const ohne = zeile({
      key: 'eh-ohne',
      art: 'einheit',
      bezeichnung: 'Ohne Einheit',
      children: [ktw],
    });
    expect(alleHinweise([ohne], new Map())).toEqual([]);
  });
});

describe('Dienstzeiten (LLH-2501)', () => {
  const stufe = (
    wort: Einstufung['wort'],
    streckeMinuten: number,
    ruheMinuten: number | null,
  ): Einstufung => ({ wort, streckeBeginnAt: '2026-12-06 01:00:00', streckeMinuten, ruheMinuten });

  it('Dienst zu lang: Achtung, Dauer der Strecke, ohne Mittel', () => {
    expect(hinweiseDerEinheit(einheit(1, []), null, stufe('zu_lang', 800, null))).toEqual([
      {
        art: 'dienst_zu_lang',
        rolle: 'achtung',
        text: 'Dienst zu lang, 13 h 20 min',
        mittelKey: null,
      },
    ]);
  });

  it('Ruhe zu kurz: mit der Ruhe davor, ohne Wert nur das Wort', () => {
    expect(hinweiseDerEinheit(einheit(1, []), null, stufe('ruhe_zu_kurz', 60, 300))[0]).toEqual({
      art: 'ruhe_zu_kurz',
      rolle: 'achtung',
      text: 'Ruhe zu kurz, 5 h',
      mittelKey: null,
    });
    expect(hinweiseDerEinheit(einheit(1, []), null, stufe('ruhe_zu_kurz', 60, null))[0].text).toBe(
      'Ruhe zu kurz',
    );
  });

  it('Reihenfolge: Ausfall, Rückmeldung, Dienst, Material', () => {
    const h = hinweiseDerEinheit(
      einheit(1, [ktw, rucksack]),
      ueberfaellig,
      stufe('zu_lang', 800, null),
    );
    expect(h.map((x) => x.art)).toEqual([
      'ausfall_fahrzeug',
      'rueckmeldung_ueberfaellig',
      'dienst_zu_lang',
      'material',
    ]);
  });

  it('ohne Einstufung kein Dienst-Hinweis', () => {
    expect(hinweiseDerEinheit(einheit(1, []), null, null)).toEqual([]);
  });

  it('alleHinweise liest die Einstufung je Einheit', () => {
    const e = alleHinweise(
      [einheit(1, [], 'Gruppe A'), einheit(2, [])],
      new Map(),
      new Map([[1, stufe('zu_lang', 800, null)]]),
    );
    expect(e.map((x) => [x.einheitId, x.art])).toEqual([[1, 'dienst_zu_lang']]);
  });
});
