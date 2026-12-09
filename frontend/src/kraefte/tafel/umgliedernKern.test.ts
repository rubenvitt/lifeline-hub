import { describe, expect, it } from 'vitest';
import type { Einheit, EinsatzFahrzeug, EinsatzPersonal, Einsatzabschnitt } from '../../api/types';
import { testZeile } from '../meldebild/testZeile';
import type { RasterZeile } from '../meldebildRaster';
import {
  aufloesenFolge,
  entlassenFolge,
  gegenschritt,
  istWirksam,
  namenAus,
  fahrzeugSperre,
  personZiele,
  quittungText,
  unterstellZiele,
  wendeEinheitAn,
  wendePersonAn,
  zugZuSchritt,
  type Schritt,
} from './umgliedernKern';

const ab = (id: number, name = `A${id}`) =>
  ({ id, einsatz_id: 1, ueber_abschnitt_id: null, name, sortier: id }) as Einsatzabschnitt;

const eh = (
  id: number,
  name: string,
  abschnitt_id: number | null = null,
  ueber_einheit_id: number | null = null,
  extra: Partial<Einheit> = {},
) =>
  ({
    id,
    einsatz_id: 1,
    name,
    abschnitt_id,
    ueber_einheit_id,
    abschnitt_name: abschnitt_id != null ? `A${abschnitt_id}` : null,
    ...extra,
  }) as unknown as Einheit;

const fz = (id: number, einheit_id: number | null, funkrufname: string) =>
  ({ id, einsatz_id: 1, einheit_id, funkrufname }) as EinsatzFahrzeug;

const ep = (id: number, einheit_id: number | null, fahrzeug_id: number | null = null) =>
  ({ id, einsatz_id: 1, name: `P${id}`, einheit_id, fahrzeug_id }) as EinsatzPersonal;

const einheiten = [
  eh(1, 'Zug 1', 10),
  eh(2, 'Betreuungsgruppe', null, 1),
  eh(3, 'Logistik', 11),
  eh(4, 'Trupp A', null, 2),
  eh(5, 'Alt', 10, null, { aufgeloest_at: '2026-12-09T06:00:00Z' }),
];
const fahrzeuge = [
  fz(20, 2, 'Musterstadt 19-1'),
  fz(21, 3, 'Musterstadt 52-1'),
  fz(22, 3, 'Musterstadt 52-2'),
];
const abschnitte = [ab(10, 'Betreuung'), ab(11, 'Logistik')];
const namen = namenAus(einheiten, fahrzeuge, abschnitte);

const person = (von: [number | null, number | null], nach: [number | null, number | null]) =>
  ({
    art: 'person',
    epId: 7,
    name: 'Tim Exempel',
    von: { unit_id: von[0], vehicle_id: von[1] },
    nach: { unit_id: nach[0], vehicle_id: nach[1] },
  }) as const satisfies Schritt;

describe('quittungText (LLH-2541)', () => {
  it('nennt Person und Ziel, mit Fahrzeug im Funkrufkurz', () => {
    expect(quittungText(person([null, null], [2, null]), namen)).toBe(
      'Tim Exempel → Betreuungsgruppe',
    );
    expect(quittungText(person([3, null], [2, 20]), namen)).toBe(
      'Tim Exempel → Betreuungsgruppe (19-1)',
    );
    expect(quittungText(person([2, 20], [null, null]), namen)).toBe(
      'Tim Exempel → Nicht eingeteilt',
    );
  });

  it('sagt, wenn die Führung der verlassenen Einheit endet (Rückgängig setzt sie nicht wieder ein)', () => {
    const mitFuehrung = namenAus(
      einheiten.map((e) => (e.id === 2 ? { ...e, fuehrer_id: 7 } : e)),
      fahrzeuge,
      abschnitte,
    );
    expect(quittungText(person([2, 20], [3, null]), mitFuehrung)).toBe(
      'Tim Exempel → Logistik · Führung von Betreuungsgruppe endet',
    );
    // Wechsel nur des Fahrzeugs in derselben Einheit: die Führung bleibt.
    expect(quittungText(person([2, 20], [2, null]), mitFuehrung)).toBe(
      'Tim Exempel → Betreuungsgruppe',
    );
  });

  it('nennt Abschnitt und Unterstellung einer Einheit', () => {
    const abschnitt = (nach: number | null): Schritt => ({
      art: 'abschnitt',
      eid: 2,
      name: 'Betreuungsgruppe',
      von: 10,
      nach,
    });
    expect(quittungText(abschnitt(11), namen)).toBe('Betreuungsgruppe → Logistik');
    expect(quittungText(abschnitt(null), namen)).toBe('Betreuungsgruppe → Ohne Abschnitt');
    const unter = (nach: number | null): Schritt => ({
      art: 'unterstellen',
      eid: 2,
      name: 'Betreuungsgruppe',
      von: 3,
      nach,
    });
    expect(quittungText(unter(1), namen)).toBe('Betreuungsgruppe → unter Zug 1');
    expect(quittungText(unter(null), namen)).toBe('Betreuungsgruppe → Keiner Einheit unterstellt');
  });
});

describe('gegenschritt und istWirksam', () => {
  it('tauscht von und nach', () => {
    const s = person([3, 21], [2, 20]);
    expect(gegenschritt(s)).toEqual({ ...s, von: s.nach, nach: s.von });
    const a: Schritt = { art: 'abschnitt', eid: 2, name: 'B', von: 10, nach: null };
    expect(gegenschritt(a)).toEqual({ ...a, von: null, nach: 10 });
  });

  it('ist unwirksam bei gleichem Stand', () => {
    expect(istWirksam(person([2, null], [2, null]))).toBe(false);
    expect(istWirksam(person([2, null], [2, 20]))).toBe(true);
    expect(istWirksam({ art: 'unterstellen', eid: 2, name: 'B', von: 1, nach: 1 })).toBe(false);
    expect(istWirksam({ art: 'abschnitt', eid: 2, name: 'B', von: null, nach: 10 })).toBe(true);
  });
});

describe('personZiele', () => {
  it('gruppiert aktive Einheiten nach Abschnitt, je „ohne Fahrzeug“ und ihre Fahrzeuge', () => {
    const gruppen = personZiele(einheiten, fahrzeuge, abschnitte, {
      unit_id: null,
      vehicle_id: null,
    });
    expect(gruppen.map((g) => g.titel)).toEqual(['Betreuung', 'Logistik']);
    expect(gruppen[0].ziele.map((z) => [z.einheitId, z.fahrzeugId, z.tiefe])).toEqual([
      [1, null, 0],
      [2, null, 1],
      [2, 20, 1],
      [4, null, 2],
    ]);
    expect(gruppen[1].ziele.map((z) => z.fahrzeugId)).toEqual([null, 21, 22]);
    expect(gruppen[0].ziele[2]).toMatchObject({ einheit: 'Betreuungsgruppe', fahrzeug: '19-1' });
  });

  it('lässt den eigenen Platz weg und sperrt ohne Fahrzeugrecht die Fahrzeuge mit Grund', () => {
    const gruppen = personZiele(
      einheiten,
      fahrzeuge,
      abschnitte,
      { unit_id: 2, vehicle_id: null },
      'ohne Schreibrecht in Fahrzeuge',
    );
    const alle = gruppen.flatMap((g) =>
      g.ziele.map((z) => [z.einheitId, z.fahrzeugId, z.gesperrt]),
    );
    expect(alle).toEqual([
      [1, null, null],
      [2, 20, 'ohne Schreibrecht in Fahrzeuge'],
      [4, null, null],
      [3, null, null],
      [3, 21, 'ohne Schreibrecht in Fahrzeuge'],
      [3, 22, 'ohne Schreibrecht in Fahrzeuge'],
    ]);
  });
  it('sitzt die Person auf einem Fahrzeug, sperrt fehlendes Fahrzeugrecht jedes Ziel', () => {
    const g = 'ohne Schreibrecht in Fahrzeuge';
    const gruppen = personZiele(
      einheiten,
      fahrzeuge,
      abschnitte,
      { unit_id: 2, vehicle_id: 20 },
      g,
    );
    const gesperrt = gruppen.flatMap((x) => x.ziele.map((z) => z.gesperrt));
    expect(gesperrt.length).toBeGreaterThan(0);
    expect(gesperrt.every((x) => x === g)).toBe(true);
    expect(fahrzeugSperre({ unit_id: 2, vehicle_id: 20 }, g)).toBe(g);
    expect(fahrzeugSperre({ unit_id: 2, vehicle_id: null }, g)).toBeNull();
    expect(fahrzeugSperre({ unit_id: 2, vehicle_id: 20 }, null)).toBeNull();
  });
});

describe('unterstellZiele', () => {
  it('nimmt die Einheit selbst und ihre Nachfahren aus (kein Zyklus)', () => {
    expect(unterstellZiele(einheiten, abschnitte, 2).map((o) => o.id)).toEqual([1, 3]);
    expect(unterstellZiele(einheiten, abschnitte, 1).map((o) => o.id)).toEqual([3]);
  });
});

describe('optimistisch anwenden', () => {
  it('setzt Einheit und Fahrzeug der Person', () => {
    const liste = [ep(7, 3, 21), ep(8, 3)];
    const neu = wendePersonAn(liste, person([3, 21], [2, 20]));
    expect(neu[0]).toMatchObject({ einheit_id: 2, fahrzeug_id: 20 });
    expect(neu[1]).toBe(liste[1]);
  });

  it('setzt Abschnitt oder Obereinheit der Einheit', () => {
    const a = wendeEinheitAn(
      einheiten,
      {
        art: 'abschnitt',
        eid: 2,
        name: 'B',
        von: null,
        nach: 11,
      },
      namen,
    );
    expect(a[1]).toMatchObject({ abschnitt_id: 11, abschnitt_name: 'Logistik' });
    const u = wendeEinheitAn(
      einheiten,
      {
        art: 'unterstellen',
        eid: 2,
        name: 'B',
        von: 1,
        nach: null,
      },
      namen,
    );
    expect(u[1].ueber_einheit_id).toBeNull();
    expect(u[0]).toBe(einheiten[0]);
  });
});

describe('aufloesenFolge', () => {
  const p = (id: number) => testZeile({ key: `ep-${id}`, art: 'person', mittelId: id });
  const karte = (kinder: RasterZeile[]) =>
    testZeile({ key: 'eh-2', art: 'einheit', einheitId: 2, children: kinder });

  it('zählt Personen auch auf Fahrzeugen und nennt Fahrzeuge im Funkrufkurz', () => {
    const k = karte([
      testZeile({
        key: 'ef-20',
        art: 'fahrzeug',
        bezeichnung: 'Musterstadt 19-1',
        children: [p(1), p(2)],
      }),
      testZeile({ key: 'ofz-2', art: 'ohne-fahrzeug', children: [p(3)] }),
      testZeile({ key: 'eh-4', art: 'einheit', einheitId: 4, children: [p(9)] }),
    ]);
    expect(aufloesenFolge(k, 1)).toBe(
      '3 Personen und 19-1 werden frei, 1 Untereinheit rückt eine Ebene hoch.',
    );
  });

  it('spricht Einzahl, Material und lässt leere Teile weg', () => {
    const k = karte([
      p(1),
      testZeile({
        key: 'mtl-2',
        art: 'material-gruppe',
        children: [testZeile({ key: 'em-1', art: 'material' })],
      }),
    ]);
    expect(aufloesenFolge(k, 0)).toBe('1 Person und 1 Materialposten werden frei.');
    expect(aufloesenFolge(karte([]), 2)).toBe('2 Untereinheiten rücken eine Ebene hoch.');
    expect(aufloesenFolge(karte([]), 0)).toBe('Die Einheit ist leer.');
  });

  it('zählt viele Fahrzeuge statt sie aufzuzählen', () => {
    const f = (id: number) =>
      testZeile({ key: `ef-${id}`, art: 'fahrzeug', bezeichnung: `M ${id}-1` });
    expect(aufloesenFolge(karte([f(1), f(2)]), 0)).toBe('1-1 und 2-1 werden frei.');
    expect(aufloesenFolge(karte([f(1), f(2), f(3), f(4)]), 0)).toBe('4 Fahrzeuge werden frei.');
  });
});

describe('zugZuSchritt', () => {
  const tim = {
    art: 'person',
    epId: 7,
    name: 'Tim Exempel',
    von: { unit_id: 3, vehicle_id: 21 },
  } as const;
  const karte = { art: 'karte', eid: 2, name: 'Betreuungsgruppe', von: 10 } as const;

  it('setzt eine Person in Einheit, auf Fahrzeug oder frei', () => {
    expect(zugZuSchritt(tim, { art: 'einheit', eid: 2 })).toMatchObject({
      nach: { unit_id: 2, vehicle_id: null },
    });
    expect(zugZuSchritt(tim, { art: 'fahrzeug', eid: 2, efId: 20 })).toMatchObject({
      nach: { unit_id: 2, vehicle_id: 20 },
    });
    expect(zugZuSchritt(tim, { art: 'frei' })).toMatchObject({
      nach: { unit_id: null, vehicle_id: null },
    });
  });

  it('gibt einer Karte den Abschnitt der Spalte', () => {
    expect(zugZuSchritt(karte, { art: 'abschnitt', abschnittId: 11 })).toEqual({
      art: 'abschnitt',
      eid: 2,
      name: 'Betreuungsgruppe',
      von: 10,
      nach: 11,
    });
    expect(zugZuSchritt(karte, { art: 'abschnitt', abschnittId: null })).toMatchObject({
      nach: null,
    });
  });

  it('bedeutet nichts für Karte auf Karte, Person auf Spalte und den eigenen Platz', () => {
    expect(zugZuSchritt(karte, { art: 'einheit', eid: 3 })).toBeNull();
    expect(zugZuSchritt(karte, { art: 'frei' })).toBeNull();
    expect(zugZuSchritt(karte, { art: 'abschnitt', abschnittId: 10 })).toBeNull();
    expect(zugZuSchritt(tim, { art: 'abschnitt', abschnittId: 11 })).toBeNull();
    expect(zugZuSchritt(tim, { art: 'einheit', eid: 3 })).toBeNull();
    expect(zugZuSchritt(tim, { art: 'fahrzeug', eid: 3, efId: 21 })).toBeNull();
  });
});

describe('entlassenFolge', () => {
  const umfang = (o: Partial<Parameters<typeof entlassenFolge>[0]> = {}) => ({
    einheiten: [{ id: 2, name: 'Betreuungsgruppe' }],
    personal: [],
    fahrzeuge: [],
    material: [],
    ...o,
  });

  it('nennt Personen, Fahrzeuge im Funkrufkurz und Material', () => {
    expect(
      entlassenFolge(
        umfang({
          personal: [1, 2, 3],
          fahrzeuge: [{ id: 20, funkrufname: 'Musterstadt 19-1' }],
          material: [7, 8],
        }),
      ),
    ).toBe('3 Personen, 19-1 und 2 Materialposten verlassen den Einsatz.');
  });

  it('spricht Einzahl bei einem einzelnen Teil', () => {
    expect(entlassenFolge(umfang({ personal: [1] }))).toBe('1 Person verlässt den Einsatz.');
    expect(
      entlassenFolge(umfang({ fahrzeuge: [{ id: 20, funkrufname: 'Musterstadt 19-1' }] })),
    ).toBe('19-1 verlässt den Einsatz.');
    expect(entlassenFolge(umfang({ material: [7, 8] }))).toBe(
      '2 Materialposten verlassen den Einsatz.',
    );
  });

  it('nennt Untereinheiten, die mit aufgelöst werden, und die leere Einheit', () => {
    expect(
      entlassenFolge(
        umfang({
          einheiten: [
            { id: 2, name: 'Betreuungsgruppe' },
            { id: 4, name: 'Trupp 2' },
          ],
          personal: [1, 2],
        }),
      ),
    ).toBe('2 Personen verlassen den Einsatz. «Trupp 2» wird mit aufgelöst.');
    expect(entlassenFolge(umfang())).toBe('Die Einheit ist leer.');
    expect(
      entlassenFolge(
        umfang({
          einheiten: [1, 2, 3, 4, 5].map((id) => ({ id, name: `E${id}` })),
        }),
      ),
    ).toBe('Die Einheit ist leer. 4 Untereinheiten werden mit aufgelöst.');
  });

  it('fasst viele Fahrzeuge zusammen', () => {
    const fahrzeuge = [1, 2, 3, 4].map((id) => ({ id, funkrufname: `Musterstadt 19-${id}` }));
    expect(entlassenFolge(umfang({ fahrzeuge }))).toBe('4 Fahrzeuge verlassen den Einsatz.');
  });
});
