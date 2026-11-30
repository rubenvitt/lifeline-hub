import { describe, it, expect } from 'vitest';
import {
  aufklappbareSchluessel,
  baueMeldebildRaster,
  einheitBand,
  einheitFunkrufname,
  einheitZeilen,
  einheitStatusAnzeige,
  fahrzeugStatus,
  fmsWort,
  istProblemZeile,
  toenungsGruende,
  einheitenTreffer,
  grundWort,
  istRueckmeldungProblem,
  keineRueckmeldungZelle,
  offeneAuftraegeJeEinheit,
  rueckmeldungDerZeile,
  personalBand,
  OHNE_EINHEIT_SCHLUESSEL,
  type RasterEingabe,
  type RasterZeile,
} from './meldebildRaster';
import { staerkeText } from '../anzeige/staerke';
import { verdichte } from './kraeftebild';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { rueckmeldungJeEinheit } from '../meldungen/rueckmeldung';
import type {
  Auftrag,
  Einheit,
  EinheitStatus,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Einsatzabschnitt,
  FahrzeugStatus,
  LetzteRueckmeldung,
  Rueckmeldungen,
} from '../api/types';

dayjs.extend(utc);

// ── Fixtures (nur die gelesenen Felder zählen; der Rest ist Typ-Pflicht) ──────────

const ab = (id: number, ueber: number | null = null, name = `A${id}`) =>
  ({ id, einsatz_id: 1, ueber_abschnitt_id: ueber, name, sortier: id }) as Einsatzabschnitt;

const eh = (
  id: number,
  abschnitt_id: number | null,
  ueber_einheit_id: number | null = null,
  extra: Partial<Einheit> = {},
) =>
  ({
    id,
    einsatz_id: 1,
    abschnitt_id,
    abschnitt_name: null,
    ueber_einheit_id,
    typ_label: 'Gruppe',
    name: `E${id}`,
    sortier: id,
    fahrzeug_mitglieder: [],
    personal_mitglieder: [],
    material_mitglieder: [],
    tz_fachaufgabe: null,
    tz_organisation: null,
    ...extra,
  }) as unknown as Einheit;

const p = (
  id: number,
  einheit_id: number | null,
  kat: EinsatzPersonal['status_kategorie'] = 'gebunden',
  pos: EinsatzPersonal['staerke_position'] = 'mannschaft',
) =>
  ({
    id,
    einsatz_id: 1,
    einheit_id,
    name: `P${id}`,
    funktion: null,
    staerke_position: pos,
    status_kategorie: kat,
    status_label: null,
  }) as EinsatzPersonal;

const fz = (
  id: number,
  einheit_id: number | null,
  status_id: number | null,
  kat: EinsatzFahrzeug['status_kategorie'] = null,
) =>
  ({
    id,
    einsatz_id: 1,
    einheit_id,
    funkrufname: `F${id}`,
    fahrzeugtyp: 'LF',
    status_id,
    status_label: null,
    status_kategorie: kat,
  }) as EinsatzFahrzeug;

const mt = (id: number, einheit_id: number | null) =>
  ({
    id,
    einsatz_id: 1,
    einheit_id,
    bezeichnung: `M${id}`,
    menge: 2,
    status: 'defekt',
    art: 'verbrauchsgut',
    ausgegeben: 0,
  }) as EinsatzMaterial;

/** Katalog wie im Seed: das Label trägt die Ziffer selbst. */
const KATALOG: FahrzeugStatus[] = [
  { id: 101, label: '2 – Frei auf Wache', kategorie: 'verfuegbar', fms_anker: 2, sortier: 20 },
  { id: 103, label: '3 – Auf Anfahrt', kategorie: 'gebunden', fms_anker: 3, sortier: 30 },
  { id: 104, label: '4 – Am Einsatzort', kategorie: 'gebunden', fms_anker: 4, sortier: 40 },
  {
    id: 106,
    label: '6 – Nicht einsatzbereit',
    kategorie: 'nicht_verfuegbar',
    fms_anker: 6,
    sortier: 60,
  },
  { id: 120, label: 'Werkstatt', kategorie: 'nicht_verfuegbar', fms_anker: null, sortier: 5 },
] as FahrzeugStatus[];

const auftrag = (
  id: number,
  einheitIds: number[],
  bearbeitungsstatus: Auftrag['bearbeitungsstatus'],
  erteilt_at: string,
  extra: Partial<Auftrag> = {},
) =>
  ({
    id,
    lfd_nr: id,
    auftrag_text: `Auftrag ${id}`,
    bearbeitungsstatus,
    erteilt_at,
    ist_ueberfaellig: false,
    empfaenger: einheitIds.map((einheit_id, i) => ({ id: id * 10 + i, einheit_id })),
    ...extra,
  }) as unknown as Auftrag;

const eingabe = (e: Partial<RasterEingabe>): RasterEingabe => ({
  abschnitte: [],
  einheiten: [],
  personal: [],
  fahrzeuge: [],
  material: [],
  statusKatalog: KATALOG,
  auftraege: [],
  ...e,
});

const alleBlaetter = (zeilen: RasterZeile[]) => zeilen.flatMap((z) => z.children ?? []);
const alleZeilen = (zeilen: readonly RasterZeile[]): RasterZeile[] =>
  zeilen.flatMap((z) => [z, ...alleZeilen(z.children ?? [])]);

// ── Raster ────────────────────────────────────────────────────────────────────

describe('baueMeldebildRaster', () => {
  it('eine Zeile je Einheit, Abschnitt als Spalte, Mittel als Kinder', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        abschnitte: [ab(10, null, 'Nord')],
        einheiten: [eh(1, 10)],
        personal: [p(1, 1)],
        fahrzeuge: [fz(1, 1, 104)],
        material: [mt(1, 1)],
      }),
    );
    expect(raster).toHaveLength(1);
    expect(raster[0]).toMatchObject({ key: 'eh-1', art: 'einheit', abschnitt: 'Nord' });
    // Eigene Mittel als Gruppen (D5): das Fahrzeug, die Person ohne Fahrzeug, das Material.
    expect(raster[0].children?.map((k) => k.art)).toEqual([
      'fahrzeug',
      'ohne-fahrzeug',
      'material-gruppe',
    ]);
    expect(raster[0].children?.[1].children?.map((k) => k.key)).toEqual(['ep-1']);
    expect(raster[0].children?.[2].children?.map((k) => k.key)).toEqual(['em-1']);
  });

  it('nur aktive Kräfte: keine aufgelöste Einheit, keine Entlassene, die Waise bleibt (LLH-1079)', () => {
    // Gr 2 ist aufgelöst, ihre Untereinheit 3 zeigt noch auf sie; P2 ist entlassen.
    const raster = baueMeldebildRaster(
      eingabe({
        abschnitte: [ab(10)],
        einheiten: [
          eh(1, 10),
          eh(2, null, 1, { aufgeloest_at: '2026-10-13 15:00:00' }),
          eh(3, null, 2),
        ],
        personal: [
          p(1, 1),
          { ...p(2, 1), beendet_at: '2026-10-13 14:00:00', beendet_als: 'entlassen' },
          p(3, 3),
        ],
      }),
    );
    const keys = alleZeilen(raster).map((z) => z.key);
    expect(keys).not.toContain('eh-2');
    expect(keys).not.toContain('ep-2');
    expect(raster.map((z) => z.key)).toEqual(['eh-1', 'eh-3']);
    expect(raster.map((z) => z.staerke?.gesamt)).toEqual([1, 1]);
  });

  it('jede Kraft genau einmal — auch Untereinheiten und Kräfte ohne Einheit', () => {
    const e = eingabe({
      abschnitte: [ab(10)],
      einheiten: [eh(1, 10), eh(2, null, 1)],
      personal: [p(1, 1, 'gebunden', 'fuehrer'), p(2, 2), p(3, null), p(4, 999)],
      fahrzeuge: [fz(1, 1, 104), fz(2, 2, 101), fz(3, null, null)],
      material: [mt(1, null)],
    });
    const raster = baueMeldebildRaster(e);

    // Die Untereinheit ist ein Kind, keine Wurzel; die Elternzeile kumuliert, also summieren
    // sich die WURZELN auf die Verdichtung der Rohlisten (Seitenkopf).
    expect(raster.map((z) => z.key)).toEqual(['eh-1', OHNE_EINHEIT_SCHLUESSEL]);
    const summe = { fuehrer: 0, unterfuehrer: 0, mannschaft: 0, gesamt: 0 };
    for (const z of raster) {
      summe.fuehrer += z.staerke!.fuehrer;
      summe.unterfuehrer += z.staerke!.unterfuehrer;
      summe.mannschaft += z.staerke!.mannschaft;
      summe.gesamt += z.staerke!.gesamt;
    }
    expect(staerkeText(summe)).toBe(staerkeText(verdichte(e.personal, e.fahrzeuge, []).staerke));

    const blattSchluessel = alleZeilen(raster)
      .filter((z) => z.key.startsWith('ep-') || z.key.startsWith('ef-') || z.key.startsWith('em-'))
      .map((z) => z.key);
    expect([...blattSchluessel].sort()).toEqual(
      ['ep-1', 'ep-2', 'ep-3', 'ep-4', 'ef-1', 'ef-2', 'ef-3', 'em-1'].sort(),
    );
    expect(new Set(blattSchluessel).size).toBe(blattSchluessel.length);
    // Alle Schlüssel sind eindeutig, auch die der Gruppenzeilen.
    const alle = alleZeilen(raster).map((z) => z.key);
    expect(new Set(alle).size).toBe(alle.length);

    // Unzugeordnetes (auch mit verwaister einheit_id 999) sammelt „Ohne Einheit" am Ende.
    const ohne = raster[raster.length - 1];
    expect(ohne.einheitId).toBeNull();
    expect(
      alleZeilen(ohne.children ?? [])
        .map((z) => z.key)
        .filter((k) => /^e[pfm]-/.test(k))
        .sort(),
    ).toEqual(['ef-3', 'em-1', 'ep-3', 'ep-4']);
  });

  it('ohne unzugeordnete Mittel gibt es keine Zeile „Ohne Einheit"', () => {
    const raster = baueMeldebildRaster(eingabe({ einheiten: [eh(1, null)], personal: [p(1, 1)] }));
    expect(raster.map((z) => z.key)).toEqual(['eh-1']);
  });

  it('ordnet nach Abschnitt (Eltern vor Kindern), Untereinheit direkt unter ihrer Einheit', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        abschnitte: [ab(20, null, 'Süd'), ab(10, null, 'Nord'), ab(11, 20, 'Süd-West')],
        einheiten: [eh(3, null), eh(1, 11), eh(2, 20), eh(4, null, 2)],
      }),
    );
    expect(raster.map((z) => z.key)).toEqual(['eh-2', 'eh-1', 'eh-3']);
    // Die Untereinheit steht eingerückt unter ihrer Einheit und erbt deren Abschnitt; der
    // Nebentext ist ihr Typ, die Unterstellung zeigt der Baum.
    expect(raster[0].children?.map((z) => z.key)).toEqual(['eh-4']);
    expect(raster[0].children?.[0]).toMatchObject({ abschnitt: 'Süd', zusatz: 'Gruppe' });
    expect(raster[2].abschnitt).toBeNull();
  });

  it('verdichtet Fahrzeuge UND Personal der Einheit auf bereit / gebunden / Ausfall', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(1, null)],
        personal: [p(1, 1, 'verfuegbar'), p(2, 1, 'nicht_verfuegbar'), p(3, 1, null)],
        fahrzeuge: [fz(1, 1, 104, 'gebunden'), fz(2, 1, 106, 'nicht_verfuegbar')],
      }),
    );
    expect(raster[0].verteilung).toEqual({ bereit: 1, gebunden: 1, ausfall: 2, ohne: 1 });
  });

  it('ohne gepflegten Rufnamen: nur bei genau EINEM Fahrzeugmitglied der Einheit', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [
          eh(1, null, null, {
            fahrzeug_mitglieder: [{ ef_id: 1, funkrufname: 'FL HM 12/44' }],
          } as never),
          eh(2, null, null, {
            fahrzeug_mitglieder: [
              { ef_id: 2, funkrufname: 'A' },
              { ef_id: 3, funkrufname: 'B' },
            ],
          } as never),
          eh(3, null),
        ],
      }),
    );
    expect(raster.map((z) => z.funkrufname)).toEqual(['FL HM 12/44', null, null]);
    expect(einheitFunkrufname({})).toBeNull();
  });

  it('der gepflegte Rufname der Einheit (LFH-614) gewinnt über jede Ableitung', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [
          eh(1, null, null, {
            funkrufname: 'Heros 3/1',
            fahrzeug_mitglieder: [{ ef_id: 1, funkrufname: 'FL HM 12/44' }],
          } as never),
          eh(2, null, null, {
            funkrufname: 'Florian HM 1',
            fahrzeug_mitglieder: [
              { ef_id: 2, funkrufname: 'A' },
              { ef_id: 3, funkrufname: 'B' },
            ],
          } as never),
          eh(3, null, null, { funkrufname: 'Kater 7' } as never),
        ],
      }),
    );
    expect(raster.map((z) => z.funkrufname)).toEqual(['Heros 3/1', 'Florian HM 1', 'Kater 7']);
  });
});

// ── Kräftebaum (LLH-1025) ───────────────────────────────────────────────────

describe('Kategorie und Ausfall der Mittelzeilen (LLH-2241)', () => {
  it('Fahrzeug: Kategorie aus dem Katalog, Ausfall bei „nicht verfügbar“', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(1, null)],
        fahrzeuge: [fz(1, 1, 104), fz(2, 1, 106, 'gebunden')],
      }),
    );
    const zeilen = alleZeilen(raster);
    expect(zeilen.find((z) => z.key === 'ef-1')).toMatchObject({
      kategorie: 'gebunden',
      ausfall: false,
    });
    expect(zeilen.find((z) => z.key === 'ef-2')).toMatchObject({
      kategorie: 'nicht_verfuegbar',
      ausfall: true,
    });
  });

  it('Person und Material: Ausfall; Einheit selbst nie', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(1, null)],
        personal: [p(1, 1, 'nicht_verfuegbar'), p(2, 1)],
        material: [mt(1, 1)],
      }),
    );
    const zeilen = alleZeilen(raster);
    expect(zeilen.find((z) => z.key === 'ep-1')).toMatchObject({
      kategorie: 'nicht_verfuegbar',
      ausfall: true,
    });
    expect(zeilen.find((z) => z.key === 'ep-2')?.ausfall).toBe(false);
    expect(zeilen.find((z) => z.key === 'em-1')?.ausfall).toBe(true);
    expect(zeilen.find((z) => z.key === 'eh-1')).toMatchObject({ kategorie: null, ausfall: false });
  });
});

describe('Kennzeichen „nicht übernommen“ (LLH-1075, design.md D14)', () => {
  it('eine Einheit mit offener Übernahme trägt es, eine übernommene nicht', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [
          eh(1, null, null, { nicht_uebernommen_seit: '2026-10-16T12:00:00Z', unangemeldet: true }),
          eh(2, null, null, { unangemeldet: true }),
        ],
      }),
    );
    const je = new Map(alleZeilen(raster).map((z) => [z.key, z.isNichtUebernommen]));
    expect(je.get('eh-1')).toBe(true);
    expect(je.get('eh-2')).toBe(false);
  });
});

describe('Raster als Kräftebaum', () => {
  /** Zug 1/1/2 mit zwei Gruppen je 0/1/8. */
  const zugMitGruppen = () => {
    const personal = [
      p(1, 1, 'gebunden', 'fuehrer'),
      p(2, 1, 'gebunden', 'unterfuehrer'),
      p(3, 1),
      p(4, 1),
      ...[2, 3].flatMap((g) => [
        p(g * 100, g, 'gebunden', 'unterfuehrer'),
        ...Array.from({ length: 8 }, (_, i) => p(g * 100 + i + 1, g)),
      ]),
    ];
    return eingabe({
      einheiten: [eh(1, null, null, { name: 'Zug 1' }), eh(2, null, 1), eh(3, null, 1)],
      personal,
    });
  };

  it('eine abgestellte Gruppe steht als Wurzel mit „aus …“, der Zug zählt sie nicht (LLH-1744)', () => {
    const e = zugMitGruppen();
    // Zug 1 und Gr 2 in Abschnitt 10; Gr 3 selbst im Abschnitt 20.
    const abgestellt = eingabe({
      ...e,
      abschnitte: [ab(10), ab(20)],
      einheiten: [eh(1, 10, null, { name: 'Zug 1' }), eh(2, null, 1), eh(3, 20, 1)],
    });
    const wurzeln = baueMeldebildRaster(abgestellt).filter((z) => z.art === 'einheit');
    expect(wurzeln.map((z) => z.key)).toEqual(['eh-1', 'eh-3']);
    expect(staerkeText(wurzeln[0].staerke)).toBe('1/2/10//13');
    expect(wurzeln[0].abgestelltAus).toBeNull();
    expect(staerkeText(wurzeln[1].staerke)).toBe('0/1/8//9');
    expect(wurzeln[1].abgestelltAus).toBe('Zug 1');
    expect(wurzeln[1].abschnitt).toBe('A20');
  });

  it('die Elternzeile kumuliert, Kinder tragen ihre eigene Teilsumme, Σ Wurzeln = Kopf', () => {
    const e = zugMitGruppen();
    const [zug] = baueMeldebildRaster(e);
    expect(staerkeText(zug.staerke)).toBe('1/3/18//22');
    const gruppen = zug.children!.filter((z) => z.art === 'einheit');
    expect(gruppen.map((z) => staerkeText(z.staerke))).toEqual(['0/1/8//9', '0/1/8//9']);
    expect(staerkeText(zug.staerke)).toBe(staerkeText(verdichte(e.personal, [], []).staerke));
  });

  it('Mittelverteilung und Tönung bleiben eigen (D3)', () => {
    const e = eingabe({
      einheiten: [eh(1, null), eh(2, null, 1)],
      personal: [p(1, 1, 'verfuegbar'), p(2, 2, 'nicht_verfuegbar')],
    });
    const [zug] = baueMeldebildRaster(e);
    expect(zug.verteilung).toEqual({ bereit: 1, gebunden: 0, ausfall: 0, ohne: 0 });
    expect(istProblemZeile(zug)).toBe(false);
    const gruppe = zug.children!.find((z) => z.art === 'einheit')!;
    expect(istProblemZeile(gruppe)).toBe(true);
  });

  it('eigene Mittel vor Untereinheiten; Besatzung unter dem Fahrzeug, EF zuerst', () => {
    const e = eingabe({
      einheiten: [eh(1, null, null, { fuehrer_id: 3 }), eh(2, null, 1)],
      personal: [
        { ...p(1, 1, 'gebunden', 'mannschaft'), fahrzeug_id: 1 },
        { ...p(3, 1, 'gebunden', 'fuehrer'), fahrzeug_id: 1 },
        p(4, 1),
      ],
      fahrzeuge: [
        { ...fz(1, 1, 104), soll_besatzung: { fuehrer: 1, unterfuehrer: 1, mannschaft: 2 } },
      ],
    });
    const [zug] = baueMeldebildRaster(e);
    expect(zug.children!.map((z) => z.key)).toEqual(['ef-1', 'ofz-1', 'eh-2']);
    const fahrzeug = zug.children![0];
    expect(fahrzeug.staerke).toBeNull();
    expect(fahrzeug.besatzung).toMatchObject({
      ist: { fuehrer: 1, unterfuehrer: 0, mannschaft: 1 },
      soll: { fuehrer: 1, unterfuehrer: 1, mannschaft: 2 },
      urteil: 'unterbesetzt',
      fremd: [],
    });
    expect(fahrzeug.children!.map((z) => [z.key, z.person?.isFuehrer])).toEqual([
      ['ep-3', true],
      ['ep-1', false],
    ]);
    const ohne = zug.children![1];
    expect(ohne).toMatchObject({
      art: 'ohne-fahrzeug',
      bezeichnung: 'Ohne Fahrzeug',
      staerke: null,
    });
    expect(ohne.gruppe).toEqual({ anzahl: 1, ausfall: 0 });
  });

  it('ohne Fahrzeug hängt das Personal direkt unter der Einheit (D5)', () => {
    const [zug] = baueMeldebildRaster(eingabe({ einheiten: [eh(1, null)], personal: [p(1, 1)] }));
    expect(zug.children!.map((z) => [z.key, z.art])).toEqual([['ep-1', 'person']]);
    expect(zug.children![0].staerke).toBeNull();
  });

  // LLH-1067, Spec `personal-einsatzangaben`, „Meldebild“: die Einsatzfunktion vor der Qualifikation.
  it('nennt an der Personenzeile die Einsatzfunktion, sonst die Qualifikation', () => {
    const [zug] = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(1, null)],
        personal: [
          { ...p(1, 1), funktion: 'Notfallsanitäterin', einsatzfunktion: 'Gruppenführerin' },
          { ...p(2, 1), funktion: 'Notfallsanitäterin' },
        ],
      }),
    );
    expect(zug.children!.map((z) => z.zusatz)).toEqual(['Gruppenführerin', 'Notfallsanitäterin']);
  });

  it('Person auf fremdem Fahrzeug: einmal bei ihrer Einheit mit „fährt auf“', () => {
    const e = eingabe({
      einheiten: [eh(1, null, null, { name: 'Gr 1' }), eh(2, null, null, { name: 'Gr 2' })],
      personal: [
        { ...p(1, 1), fahrzeug_id: 9 },
        { ...p(2, 2), fahrzeug_id: 9 },
      ],
      fahrzeuge: [{ ...fz(9, 2, 104), funkrufname: 'Florian 2' }],
    });
    const raster = baueMeldebildRaster(e);
    const gr1 = raster[0];
    expect(gr1.children!.map((z) => z.key)).toEqual(['ep-1']);
    expect(gr1.children![0].person).toMatchObject({ faehrtAuf: 'Florian 2' });
    const fahrzeug = raster[1].children![0];
    expect(fahrzeug.besatzung?.fremd).toEqual([{ einheit: 'Gr 1', anzahl: 1 }]);
    expect(fahrzeug.children!.map((z) => z.key)).toEqual(['ep-2']);
  });

  it('Material ist eine Gruppenzeile mit Posten und Ausfall; Ausfall tönt die Einheit', () => {
    const e = eingabe({
      einheiten: [eh(1, null)],
      material: [
        mt(1, 1),
        { ...mt(2, 1), status: 'einsatzbereit' },
        { ...mt(3, 1), status: 'im_einsatz' },
      ],
    });
    const [zug] = baueMeldebildRaster(e);
    const gruppe = zug.children![0];
    expect(gruppe).toMatchObject({ key: 'mtl-1', art: 'material-gruppe', bezeichnung: 'Material' });
    expect(gruppe.gruppe).toEqual({ anzahl: 3, ausfall: 1 });
    expect(gruppe.children!.map((z) => z.art)).toEqual(['material', 'material', 'material']);
    expect(zug.materialAusfall).toBe(1);
    expect(istProblemZeile(zug)).toBe(true);
    expect(toenungsGruende(zug, null).map(grundWort)).toEqual(['1 Ausfall Material']);
  });

  it('ein Posten zeigt Status und Menge über materialPosten; aufgebraucht ist Ausfall (LLH-1224)', () => {
    const e = eingabe({
      einheiten: [eh(1, null)],
      material: [
        { ...mt(1, 1), status: 'einsatzbereit', menge: 50, ausgegeben: 50 },
        { ...mt(2, 1), status: 'im_einsatz', menge: 50, ausgegeben: 20 },
        { ...mt(3, 1), status: 'einsatzbereit', art: 'geraet', menge: 1 },
      ],
    });
    const [zug] = baueMeldebildRaster(e);
    const posten = zug.children![0].children!;
    expect(posten.map((z) => [z.status?.wort, z.status?.ton])).toEqual([
      ['aufgebraucht ×50', 'alarm'],
      ['im Einsatz · 30 von 50 übrig', 'bedien'],
      ['einsatzbereit ×1', 'normal'],
    ]);
    expect(zug.materialAusfall).toBe(1);
  });

  /** LLH-1225 D14: Beladung unter dem Fahrzeug, nach der Besatzung. */
  it('Beladung ist eine Gruppenzeile unter dem Fahrzeug nach der Besatzung; sie tönt die Einheit', () => {
    const am = (id: number, ort: Partial<EinsatzMaterial>, status: EinsatzMaterial['status']) =>
      ({
        ...mt(id, null),
        einsatz_fahrzeug_id: null,
        uhs_id: null,
        br_id: null,
        ...ort,
        status,
      }) as EinsatzMaterial;
    const e = eingabe({
      einheiten: [eh(1, null)],
      personal: [{ ...p(1, 1, 'gebunden'), fahrzeug_id: 5 } as EinsatzPersonal],
      fahrzeuge: [fz(5, 1, null)],
      material: [
        am(1, { einheit_id: 1 }, 'einsatzbereit'),
        am(2, { einsatz_fahrzeug_id: 5 }, 'defekt'),
        am(3, { einsatz_fahrzeug_id: 5 }, 'einsatzbereit'),
        am(4, { uhs_id: 3 }, 'defekt'),
      ],
    });
    const [zug] = baueMeldebildRaster(e);
    const [fahrzeug, material] = zug.children!;
    expect(fahrzeug.children!.map((z) => z.key)).toEqual(['ep-1', 'bel-5']);
    const beladung = fahrzeug.children![1];
    expect(beladung).toMatchObject({ art: 'material-gruppe', bezeichnung: 'Beladung' });
    expect(beladung.gruppe).toEqual({ anzahl: 2, ausfall: 1 });
    expect(beladung.children!.map((z) => [z.key, z.status?.wort])).toEqual([
      ['em-2', 'defekt ×2'],
      ['em-3', 'einsatzbereit ×2'],
    ]);
    // Die Gruppe „Material“ zählt nur ihre Posten; die Einheit tönt durch die Beladung.
    expect(material).toMatchObject({ key: 'mtl-1', bezeichnung: 'Material' });
    expect(material.gruppe).toEqual({ anzahl: 1, ausfall: 0 });
    expect(zug.materialAusfall).toBe(1);
    expect(istProblemZeile(zug)).toBe(true);
    expect(toenungsGruende(zug, null).map(grundWort)).toEqual(['1 Ausfall Material']);
    // Material an der UHS steht nicht im Baum.
    expect(alleZeilen([zug]).some((z) => z.key === 'em-4')).toBe(false);
  });

  it('die Kachel „keine Rückmeldung“ zählt auch Untereinheiten', () => {
    const raster = baueMeldebildRaster(eingabe({ einheiten: [eh(1, null), eh(2, null, 1)] }));
    expect(einheitZeilen(raster).map((z) => z.key)).toEqual(['eh-1', 'eh-2']);
    expect(
      keineRueckmeldungZelle(raster, { frist_min: 60, einheiten: [], abschnitte: [] })?.wert,
    ).toBe(2);
  });
});

// ── Status der Mittel ────────────────────────────────────────────────────────

describe('fahrzeugStatus', () => {
  const katalog = new Map(KATALOG.map((s) => [s.id, s]));

  it('trägt den FMS-Code und das Wort ohne doppelte Ziffer', () => {
    expect(fahrzeugStatus(fz(1, null, 104, 'gebunden'), katalog)).toEqual({
      ton: 'neutral',
      wort: 'Am Einsatzort',
      code: 'S4',
    });
  });

  it('Ton aus der Kategorie — „am Einsatzort" ist neutral, weder gelb noch blau', () => {
    // Der Vertrag (`statusKategorie.gebunden`) sagt `neutral`, wie auf der Fahrzeugseite
    // (Spec `statusrollen`, eon26eat D1).
    expect(fahrzeugStatus(fz(1, null, 104), katalog).ton).toBe('neutral');
    expect(fahrzeugStatus(fz(1, null, 101), katalog).ton).toBe('normal');
    expect(fahrzeugStatus(fz(1, null, 106), katalog).ton).toBe('alarm');
  });

  it('Sprechwunsch (S5, S0) ist gelb, gleich welche Kategorie (eon26eat D2)', () => {
    // Die einzige Ausnahme vom Ton aus der Kategorie: FMS 5 und 0 verlangen eine Antwort, ihre
    // Bedeutung legt der Funkstandard fest, nicht der Mandant.
    const mitSprechwunsch = new Map(
      [
        ...KATALOG,
        { id: 105, label: '5 – Sprechwunsch', kategorie: 'gebunden', fms_anker: 5, sortier: 50 },
        {
          id: 100,
          label: '0 – Prio. Sprechwunsch',
          kategorie: 'gebunden',
          fms_anker: 0,
          sortier: 1,
        },
      ].map((s) => [s.id, s as FahrzeugStatus]),
    );
    expect(fahrzeugStatus(fz(1, null, 105), mitSprechwunsch)).toMatchObject({
      ton: 'achtung',
      code: 'S5',
    });
    expect(fahrzeugStatus(fz(1, null, 100), mitSprechwunsch).ton).toBe('achtung');
    // Gegenprobe: derselbe Katalog, S4 bleibt neutral.
    expect(fahrzeugStatus(fz(1, null, 104), mitSprechwunsch).ton).toBe('neutral');
  });

  it('ohne Anker kein Code, ohne Status neutral mit Wort', () => {
    expect(fahrzeugStatus(fz(1, null, 120), katalog)).toEqual({
      ton: 'alarm',
      wort: 'Werkstatt',
      code: null,
    });
    expect(fahrzeugStatus(fz(1, null, null), katalog)).toEqual({
      ton: 'neutral',
      wort: 'ohne Status',
      code: null,
    });
  });

  it('fällt ohne Katalog auf Label und Kategorie am Fahrzeug zurück', () => {
    const f = { ...fz(1, null, 104, 'gebunden'), status_label: '4 – Am Einsatzort' };
    expect(fahrzeugStatus(f, new Map())).toEqual({
      ton: 'neutral',
      wort: '4 – Am Einsatzort',
      code: null,
    });
  });

  it('fmsWort schneidet nur ein zum Anker passendes Präfix ab', () => {
    expect(fmsWort('4 – Am Einsatzort', 4)).toBe('Am Einsatzort');
    expect(fmsWort('4 - Am Einsatzort', 4)).toBe('Am Einsatzort');
    expect(fmsWort('4 – Am Einsatzort', 3)).toBe('4 – Am Einsatzort');
    expect(fmsWort('Werkstatt', null)).toBe('Werkstatt');
  });
});

// ── Einheitenstatus ───────────────────────────────────────────────────────────

const wert = (k: FahrzeugStatus) => ({
  status_id: k.id,
  label: k.label,
  kategorie: k.kategorie,
  fms_anker: k.fms_anker ?? undefined,
  sortier: k.sortier,
});
const [S2, S3, S4, S6, WERKSTATT] = KATALOG;
const st = {
  fahrzeuge: (k: FahrzeugStatus, seit = '2026-09-22 09:12:00'): EinheitStatus => ({
    quelle: 'fahrzeuge',
    status: wert(k),
    kategorie: k.kategorie,
    seit,
    verteilung: [],
  }),
  hand: (k: FahrzeugStatus): EinheitStatus => ({
    quelle: 'hand',
    status: wert(k),
    kategorie: k.kategorie,
    seit: '2026-09-22 08:00:00',
    verteilung: [],
  }),
  gemischt: (kategorie?: FahrzeugStatus['kategorie']): EinheitStatus => ({
    quelle: 'gemischt',
    kategorie,
    verteilung: [{ status: wert(S3), anzahl: 1 }, { status: wert(S4), anzahl: 2 }, { anzahl: 1 }],
  }),
  ohne: (): EinheitStatus => ({ quelle: 'ohne', verteilung: [] }),
};

describe('einheitStatusAnzeige', () => {
  it('abgeleitet und von Hand: Code, Wort ohne Ziffernpräfix, Ton aus der Kategorie', () => {
    expect(einheitStatusAnzeige(st.fahrzeuge(S4))).toEqual({
      ton: 'neutral',
      code: 'S4',
      wort: 'Am Einsatzort',
      verteilung: null,
    });
    expect(einheitStatusAnzeige(st.hand(S2))).toMatchObject({ ton: 'normal', code: 'S2' });
  });

  it('gemischt erfindet keinen Status: Wort „gemischt", Verteilung als Text', () => {
    const a = einheitStatusAnzeige(st.gemischt());
    expect(a).toEqual({
      ton: 'neutral',
      code: null,
      wort: 'gemischt',
      verteilung: '1× S3 · 2× S4 · 1× ohne Status',
    });
    // Eine GEMEINSAME Kategorie trägt den Ton — S3 und S4 sind beide gebunden, also neutral
    // (Spec `statusrollen`); eine gemeinsame Kategorie mit eigenem Ton färbt dagegen.
    expect(einheitStatusAnzeige(st.gemischt('gebunden')).ton).toBe('neutral');
    expect(einheitStatusAnzeige(st.gemischt('nicht_verfuegbar')).ton).toBe('alarm');
  });

  it('ohne Status: neutral und so benannt', () => {
    expect(einheitStatusAnzeige(st.ohne())).toMatchObject({ ton: 'neutral', wort: 'ohne Status' });
  });
});

describe('Raster trägt den Einheitenstatus', () => {
  it('Einheitenzeile: Status, „Seit", Handstatus nur ohne Fahrzeug; Fahrzeugzeile: status_seit', () => {
    const mitFzg = eh(1, null, null, {
      status: st.fahrzeuge(S4),
      fahrzeug_mitglieder: [{ ef_id: 1, funkrufname: 'F1' }],
    } as Partial<Einheit>);
    const ohneFzg = eh(2, null, null, { status: st.hand(S2) } as Partial<Einheit>);
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [mitFzg, ohneFzg],
        fahrzeuge: [{ ...fz(1, 1, 104, 'gebunden'), status_seit: '2026-09-22 09:12:00' }],
      }),
    );
    const [z1, z2] = raster;
    expect(z1.status).toMatchObject({ code: 'S4', wort: 'Am Einsatzort' });
    expect(z1.seit).toBe('2026-09-22 09:12:00');
    expect(z1.handStatus).toBe(false);
    expect(z1.children?.[0].seit).toBe('2026-09-22 09:12:00');
    expect(z2.handStatus).toBe(true);
    expect(z2.einheitStatus?.quelle).toBe('hand');
  });

  it('der Status kommt vom Server, nicht aus den (gefilterten) Fahrzeuglisten', () => {
    // Die Einheit trägt S4, die Fahrzeugliste ist weggefiltert — der Status darf nicht kippen.
    const e = eh(1, null, null, {
      status: st.fahrzeuge(S4),
      fahrzeug_mitglieder: [{ ef_id: 1, funkrufname: 'F1' }],
    } as Partial<Einheit>);
    const [z] = baueMeldebildRaster(eingabe({ einheiten: [e] }));
    expect(z.status).toMatchObject({ code: 'S4' });
    expect(z.handStatus).toBe(false);
  });
});

describe('einheitBand', () => {
  it('zählt Einheiten je Status in Katalogfolge, Hand und Fahrzeug gleich, gemischt und ohne hinten', () => {
    const band = einheitBand([
      eh(1, null, null, { status: st.fahrzeuge(S4) } as Partial<Einheit>),
      eh(2, null, null, { status: st.hand(S4) } as Partial<Einheit>),
      eh(3, null, null, { status: st.hand(S2) } as Partial<Einheit>),
      eh(4, null, null, { status: st.fahrzeuge(WERKSTATT) } as Partial<Einheit>),
      eh(5, null, null, { status: st.gemischt('gebunden') } as Partial<Einheit>),
      eh(6, null, null, { status: st.ohne() } as Partial<Einheit>),
      eh(7, null, null, { status: st.fahrzeuge(S6) } as Partial<Einheit>),
    ]);
    expect(band.map((z) => [z.code, z.wert, z.wort, z.ton])).toEqual([
      [null, 1, 'Werkstatt', 'alarm'],
      ['S2', 1, 'Frei auf Wache', 'normal'],
      ['S4', 2, 'Am Einsatzort', 'neutral'],
      ['S6', 1, 'Nicht einsatzbereit', 'alarm'],
      [null, 1, 'gemischt', 'neutral'],
      [null, 1, 'ohne Status', 'neutral'],
    ]);
    // Jede Einheit genau einmal — das Band summiert sich auf die Einheitenzahl.
    expect(band.reduce((s, z) => s + z.wert, 0)).toBe(7);
  });

  it('keine Einheiten — kein Band', () => {
    expect(einheitBand([])).toEqual([]);
  });
});

describe('personalBand', () => {
  it('vier Eimer in fester Folge, nur belegte, Ton aus dem Vertrag', () => {
    const band = personalBand([
      p(1, null, null),
      p(2, null, 'nicht_verfuegbar'),
      p(3, null, 'verfuegbar'),
      p(4, null, 'verfuegbar'),
    ]);
    expect(band.map((z) => [z.wort, z.wert, z.ton])).toEqual([
      ['verfügbar', 2, 'normal'],
      ['nicht verfügbar', 1, 'alarm'],
      ['ohne Status', 1, 'neutral'],
    ]);
  });
});

// ── Aufträge ────────────────────────────────────────────────────────────────

describe('offeneAuftraegeJeEinheit', () => {
  it('nimmt je Einheit den jüngsten OFFENEN Auftrag', () => {
    const m = offeneAuftraegeJeEinheit([
      auftrag(1, [1], 'offen', '2026-09-21T08:00:00'),
      auftrag(2, [1], 'in_arbeit', '2026-09-21T09:00:00'),
      // jünger, aber erledigt — beschreibt nicht mehr, was die Einheit tut
      auftrag(3, [1], 'vollzogen', '2026-09-21T10:00:00'),
      auftrag(4, [1], 'abgenommen', '2026-09-21T11:00:00'),
    ]);
    expect(m.get(1)).toMatchObject({ id: 2, nr: 2, inArbeit: true, text: 'Auftrag 2' });
  });

  it('ein Auftrag an mehrere Einheiten zählt bei jeder; Empfänger ohne Einheit zählen nicht', () => {
    const a = auftrag(5, [1, 2], 'offen', '2026-09-21T08:00:00');
    (a.empfaenger as unknown as { einheit_id: number | null }[]).push({ einheit_id: null });
    const m = offeneAuftraegeJeEinheit([a]);
    expect([...m.keys()].sort()).toEqual([1, 2]);
  });

  it('bei gleichem Zeitpunkt gewinnt die höhere id', () => {
    const m = offeneAuftraegeJeEinheit([
      auftrag(7, [1], 'offen', '2026-09-21T08:00:00'),
      auftrag(6, [1], 'offen', '2026-09-21T08:00:00'),
    ]);
    expect(m.get(1)?.id).toBe(7);
  });

  it('landet im Raster an der Einheitenzeile, nie an einer Mittelzeile', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(1, null), eh(2, null)],
        personal: [p(1, 1)],
        auftraege: [auftrag(9, [1], 'offen', '2026-09-21T08:00:00', { ist_ueberfaellig: true })],
      }),
    );
    expect(raster[0].auftrag).toMatchObject({ id: 9, ueberfaellig: true });
    expect(raster[1].auftrag).toBeNull();
    expect(alleBlaetter(raster).every((z) => z.auftrag === null)).toBe(true);
  });
});

// ── Problemtönung und Aufklappen ─────────────────────────────────────────────

describe('istProblemZeile', () => {
  it('trifft genau die Einheiten mit Ausfall', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(1, null), eh(2, null), eh(3, null)],
        personal: [p(1, 1, 'nicht_verfuegbar'), p(2, 2, 'gebunden')],
        fahrzeuge: [fz(1, 3, 106, 'nicht_verfuegbar')],
      }),
    );
    expect(raster.map(istProblemZeile)).toEqual([true, false, true]);
    // Eine Einheit ohne Mittel mit Handstatus „nicht verfügbar" ist ebenso eine.
    const [hand] = baueMeldebildRaster(
      eingabe({ einheiten: [eh(9, null, null, { status: st.hand(S6) } as Partial<Einheit>)] }),
    );
    expect(istProblemZeile(hand)).toBe(true);
    // Eine einzelne ausgefallene Mittelzeile tönt nicht — sie trägt ihren Status als Chip.
    expect(alleBlaetter(raster).some(istProblemZeile)).toBe(false);
  });

  it('nennt den Ausfall als Wort, nicht aber einen Status „nicht verfügbar“ (sein Chip sagt es)', () => {
    const raster = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(1, null), eh(2, null), eh(3, null)],
        personal: [p(1, 1, 'nicht_verfuegbar'), p(2, 2, 'gebunden')],
        fahrzeuge: [fz(1, 3, 106, 'nicht_verfuegbar')],
      }),
    );
    expect(raster.map((z) => toenungsGruende(z, null).map(grundWort))).toEqual([
      ['1 Ausfall'],
      [],
      ['1 Ausfall'],
    ]);
    const [hand] = baueMeldebildRaster(
      eingabe({
        einheiten: [eh(9, null, null, { status: st.hand(S6) } as Partial<Einheit>)],
        personal: [p(3, 9, 'nicht_verfuegbar')],
      }),
    );
    expect(toenungsGruende(hand, null)).toEqual([]);
  });
});

describe('aufklappbareSchluessel', () => {
  it('liefert nur Zeilen mit Kindern', () => {
    const raster = baueMeldebildRaster(
      eingabe({ einheiten: [eh(1, null), eh(2, null)], personal: [p(1, 2)] }),
    );
    expect(aufklappbareSchluessel(raster)).toEqual(['eh-2']);
  });
});

// ── Rückmeldung ───────────────────────────────────────────────────────────────

describe('Rückmeldung je Rasterzeile', () => {
  const JETZT = dayjs.utc('2026-09-22 12:00:00');
  const rm = (bezug_id: number, faellig_at: string): LetzteRueckmeldung => ({
    bezug_id,
    meldung_id: bezug_id * 100,
    lfd_nr: bezug_id,
    ereigniszeit: '2026-09-22 11:00:00',
    inhalt: 'Lage unverändert',
    meldeweg: 'funk',
    faellig_at,
  });
  /** E1 in der Frist, E2 überfällig, E3 nie zurückgemeldet. */
  const DATEN: Rueckmeldungen = {
    frist_min: 60,
    einheiten: [rm(1, '2026-09-22 12:30:00'), rm(2, '2026-09-22 11:59:00')],
    abschnitte: [],
  };
  const raster = baueMeldebildRaster(
    eingabe({
      einheiten: [eh(1, null), eh(2, null), eh(3, null)],
      // Ein Fahrzeug ohne Einheit erzeugt die synthetische Zeile „Ohne Einheit".
      fahrzeuge: [fz(9, 1, null), fz(10, null, null)],
    }),
  );
  const zeile = (key: string) => raster.find((z) => z.key === key)!;
  const je = rueckmeldungJeEinheit(DATEN);

  it('unterscheidet in der Frist, überfällig und nie zurückgemeldet', () => {
    expect(rueckmeldungDerZeile(zeile('eh-1'), je, JETZT)).toEqual({
      zustand: 'aktuell',
      letzte: DATEN.einheiten[0],
      seitMin: null,
    });
    expect(rueckmeldungDerZeile(zeile('eh-2'), je, JETZT)).toEqual({
      zustand: 'ueberfaellig',
      letzte: DATEN.einheiten[1],
      seitMin: 1,
    });
    expect(rueckmeldungDerZeile(zeile('eh-3'), je, JETZT)).toEqual({
      zustand: 'keine',
      letzte: null,
      seitMin: null,
    });
  });

  it('schlägt mit der Uhr um, ohne neue Daten', () => {
    const spaeter = dayjs.utc('2026-09-22 12:31:00');
    expect(rueckmeldungDerZeile(zeile('eh-1'), je, spaeter)?.zustand).toBe('ueberfaellig');
  });

  it('„Ohne Einheit" und Mittelzeilen tragen keine Rückmeldung — auch nicht „keine"', () => {
    expect(rueckmeldungDerZeile(zeile(OHNE_EINHEIT_SCHLUESSEL), je, JETZT)).toBeNull();
    const mittel = zeile('eh-1').children![0];
    expect(mittel.art).toBe('fahrzeug');
    expect(rueckmeldungDerZeile(mittel, je, JETZT)).toBeNull();
  });

  it('tönt überfällig und nie, nicht aber in der Frist oder ohne Anzeige', () => {
    const urteil = (key: string) =>
      istRueckmeldungProblem(rueckmeldungDerZeile(zeile(key), je, JETZT));
    expect(urteil('eh-1')).toBe(false);
    expect(urteil('eh-2')).toBe(true);
    expect(urteil('eh-3')).toBe(true);
    expect(istRueckmeldungProblem(null)).toBe(false);
  });

  it('begründet die Tönung mit einem Grund je Rückmeldungszustand, überfällig mit Dauer', () => {
    const gruende = (key: string, jetzt = JETZT) =>
      toenungsGruende(zeile(key), rueckmeldungDerZeile(zeile(key), je, jetzt));
    expect(gruende('eh-1')).toEqual([]);
    expect(gruende('eh-2')).toEqual([{ art: 'rueckmeldung_ueberfaellig', seitMin: 1 }]);
    expect(gruende('eh-3')).toEqual([{ art: 'rueckmeldung_keine' }]);
    // Die Dauer wächst mit der Seitenuhr (fällig 11:59).
    expect(gruende('eh-2', dayjs.utc('2026-09-22 12:46:00')).map(grundWort)).toEqual([
      'Rückm. überfällig seit 47 min',
    ]);
    expect(gruende('eh-2', dayjs.utc('2026-09-22 14:04:00')).map(grundWort)).toEqual([
      'Rückm. überfällig seit 2 h 05 min',
    ]);
    expect(gruende('eh-3').map(grundWort)).toEqual(['keine Rückm.']);
  });

  it('in der ersten Minute „seit < 1 min“, nie „seit 0 min“ (Review)', () => {
    expect(grundWort({ art: 'rueckmeldung_ueberfaellig', seitMin: 0 })).toBe(
      'Rückm. überfällig seit < 1 min',
    );
    expect(grundWort({ art: 'rueckmeldung_ueberfaellig', seitMin: 0, einheiten: 2 })).toBe(
      '2 Einh. Rückm. überfällig, längste seit < 1 min',
    );
    // Ab der ersten vollen Minute die Dauer.
    expect(grundWort({ art: 'rueckmeldung_ueberfaellig', seitMin: 1 })).toBe(
      'Rückm. überfällig seit 1 min',
    );
  });

  it('fasst mehrere Einheiten eines Abschnitts zusammen (LLH-1739)', () => {
    expect(grundWort({ art: 'rueckmeldung_ueberfaellig', seitMin: 47, einheiten: 1 })).toBe(
      'Rückm. überfällig seit 47 min',
    );
    expect(grundWort({ art: 'rueckmeldung_ueberfaellig', seitMin: 47, einheiten: 3 })).toBe(
      '3 Einh. Rückm. überfällig, längste seit 47 min',
    );
    expect(grundWort({ art: 'rueckmeldung_keine', einheiten: 1 })).toBe('keine Rückm.');
    expect(grundWort({ art: 'rueckmeldung_keine', einheiten: 2 })).toBe('2 Einh. ohne Rückm.');
  });

  it('gibt Ausfall und Material als Anzahl, mit Wort in der Einzahl wie im Meldebild', () => {
    expect(grundWort({ art: 'ausfall', anzahl: 2 })).toBe('2 Ausfall');
    expect(grundWort({ art: 'ausfall_material', anzahl: 1 })).toBe('1 Ausfall Material');
  });

  it('die Kachel zählt NUR nie zurückgemeldete Einheiten — überfällige nicht', () => {
    expect(keineRueckmeldungZelle(raster, DATEN)).toEqual({
      schluessel: 'rueckmeldung-keine',
      code: null,
      wert: 1,
      wort: 'keine Rückmeldung',
      ton: 'alarm',
    });
  });

  it('die synthetische Zeile „Ohne Einheit" zählt nicht mit', () => {
    // Alle drei Einheiten haben zurückgemeldet — übrig bliebe nur „Ohne Einheit".
    const alle: Rueckmeldungen = {
      ...DATEN,
      einheiten: [1, 2, 3].map((id) => rm(id, '2026-09-22 13:00:00')),
    };
    expect(keineRueckmeldungZelle(raster, alle)).toBeNull();
  });

  it('zählt über die übergebenen (gefilterten) Zeilen, nicht über den ganzen Einsatz', () => {
    expect(keineRueckmeldungZelle([zeile('eh-1'), zeile('eh-2')], DATEN)).toBeNull();
  });
});

// ── Einheiten-Filter (LLH-1792) ───────────────────────────────────────────────

describe('einheitenTreffer', () => {
  const JETZT = dayjs.utc('2026-09-22 12:00:00');
  const rm = (bezug_id: number, faellig_at: string): LetzteRueckmeldung => ({
    bezug_id,
    meldung_id: bezug_id * 100,
    lfd_nr: bezug_id,
    ereigniszeit: '2026-09-22 11:00:00',
    inhalt: 'Lage unverändert',
    meldeweg: 'funk',
    faellig_at,
  });
  /** E1 in der Frist, E2 überfällig, E3 nie zurückgemeldet. */
  const RUECKMELDUNGEN: Rueckmeldungen = {
    frist_min: 60,
    einheiten: [rm(1, '2026-09-22 12:30:00'), rm(2, '2026-09-22 11:59:00')],
    abschnitte: [],
  };
  const EINHEITEN = [eh(1, null), eh(2, null), eh(3, null)];
  /** E1 mit laufendem Auftrag, E2 nur mit erledigtem. */
  const AUFTRAEGE = [
    auftrag(1, [1], 'in_arbeit', '2026-09-22T08:00:00'),
    auftrag(2, [2], 'vollzogen', '2026-09-22T08:00:00'),
  ];
  const treffer = (
    f: { ohneAuftrag?: boolean; rueckmeldungFehlt?: boolean },
    quellen: {
      auftraege?: Auftrag[] | null;
      rueckmeldungen?: Rueckmeldungen | null;
      jetzt?: dayjs.Dayjs;
    } = {},
  ) => {
    const ergebnis = einheitenTreffer({
      einheiten: EINHEITEN,
      ohneAuftrag: f.ohneAuftrag ?? false,
      rueckmeldungFehlt: f.rueckmeldungFehlt ?? false,
      auftraege: quellen.auftraege === undefined ? AUFTRAEGE : quellen.auftraege,
      rueckmeldungen:
        quellen.rueckmeldungen === undefined ? RUECKMELDUNGEN : quellen.rueckmeldungen,
      jetzt: quellen.jetzt ?? JETZT,
    });
    return ergebnis == null ? null : [...ergebnis].sort();
  };

  it('ohne gesetzten Schalter kein Einheiten-Filter', () => {
    expect(treffer({})).toBeNull();
  });

  it('„ohne Auftrag“ trifft Einheiten ohne offenen oder laufenden Auftrag', () => {
    expect(treffer({ ohneAuftrag: true })).toEqual([2, 3]);
  });

  it('„Rückmeldung fehlt oder überfällig“ trifft überfällige und nie zurückgemeldete', () => {
    expect(treffer({ rueckmeldungFehlt: true })).toEqual([2, 3]);
  });

  it('schlägt mit der Seitenuhr um', () => {
    expect(
      treffer({ rueckmeldungFehlt: true }, { jetzt: dayjs.utc('2026-09-22 12:31:00') }),
    ).toEqual([1, 2, 3]);
  });

  it('beide gesetzt verlangen beide Bedingungen', () => {
    const auftraege = [auftrag(1, [3], 'offen', '2026-09-22T08:00:00')];
    expect(treffer({ ohneAuftrag: true, rueckmeldungFehlt: true }, { auftraege })).toEqual([2]);
  });

  it('eine nicht lesbare Quelle macht ihren Schalter unwirksam, nie alle oder keine', () => {
    expect(treffer({ ohneAuftrag: true }, { auftraege: null })).toBeNull();
    expect(treffer({ rueckmeldungFehlt: true }, { rueckmeldungen: null })).toBeNull();
    // Der andere Schalter wirkt weiter.
    expect(
      treffer({ ohneAuftrag: true, rueckmeldungFehlt: true }, { rueckmeldungen: null }),
    ).toEqual([2, 3]);
  });
});

describe('keineRueckmeldungZelle mit Einheiten-Filter (LLH-1792)', () => {
  it('zählt nur die Treffer, nicht die Rahmen-Obereinheit', () => {
    const raster = baueMeldebildRaster(eingabe({ einheiten: [eh(1, null), eh(2, null, 1)] }));
    const daten: Rueckmeldungen = { frist_min: 60, einheiten: [], abschnitte: [] };
    expect(keineRueckmeldungZelle(raster, daten)?.wert).toBe(2);
    expect(keineRueckmeldungZelle(raster, daten, new Set([2]))?.wert).toBe(1);
  });
});
