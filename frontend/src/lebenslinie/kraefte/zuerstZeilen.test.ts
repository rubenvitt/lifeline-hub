import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { Hinweis } from '../../kraefte/meldebild/hinweise';
import { testZeile } from '../../kraefte/meldebild/testZeile';
import {
  OHNE_EINHEIT_SCHLUESSEL,
  type RasterZeile,
  type RueckmeldungAnzeige,
} from '../../kraefte/meldebildRaster';
import { werteFragen, type FragenEingabe } from '../../kraefte/tafel/fragen';
import { zuerstZeilen } from './zuerstZeilen';

dayjs.extend(utc);

const eh = (id: number, name: string, teil: Partial<RasterZeile> = {}) =>
  testZeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, bezeichnung: name, ...teil });

const raster = [
  eh(1, 'San-Zug', {
    children: [
      eh(2, 'Rettungsstaffel'),
      testZeile({ key: 'ef-1', art: 'fahrzeug', mittelId: 1, bezeichnung: 'KTW 85-2' }),
    ],
  }),
  eh(3, 'Hundestaffel'),
  testZeile({ key: OHNE_EINHEIT_SCHLUESSEL, art: 'einheit', bezeichnung: 'Ohne Einheit' }),
];

const rueckmeldung = (
  zustand: RueckmeldungAnzeige['zustand'],
  letzte?: { ereigniszeit: string; faellig_at: string },
) => ({ zustand, seitMin: null, letzte: letzte ?? null }) as RueckmeldungAnzeige;

const erwartet = (id: number, teil: Partial<ErwarteteZeile> = {}) =>
  ({
    schluessel: `nf-${id}`,
    nachforderung: { id, anzahl: 1, einheit_ids: [] },
    titel: '1× Betreuungsgruppe',
    art: 'Betreuungsgruppe',
    wer: ['Rotkreuz 2/20-1'],
    stufe: 'zugesagt',
    eintreffen: '2026-12-26 19:45:00',
    ueberfaellig: false,
    ...teil,
  }) as unknown as ErwarteteZeile;

const hinweis = (art: Hinweis['art'], text: string, mittelKey: string | null = null): Hinweis => ({
  art,
  rolle: 'achtung',
  text,
  mittelKey,
});

function zeilen({
  rueckmeldungen = [],
  fristen = [],
  hinweise = [],
  erwartete = [],
  meldungen = 'daten',
}: {
  rueckmeldungen?: [string, RueckmeldungAnzeige][];
  fristen?: [number, { faellig_at: string }][];
  hinweise?: [string, Hinweis[]][];
  erwartete?: ErwarteteZeile[];
  meldungen?: AbrufZustand;
}) {
  const eingabe: FragenEingabe = {
    raster,
    einheitenZustand: 'daten',
    personal: { zustand: 'daten', liste: [] },
    rueckmeldung: { zustand: meldungen, jeZeile: new Map(rueckmeldungen) },
    hinweise: new Map(hinweise),
    dienstZustand: 'daten',
    erwartet: { zustand: 'daten', zeilen: erwartete },
    auftraegeZustand: 'daten',
    zeit: (wert) => wert,
  };
  return zuerstZeilen({
    fragen: werteFragen(eingabe),
    raster,
    rueckmeldung: eingabe.rueckmeldung.jeZeile,
    fristen: new Map(fristen),
    hinweise: eingabe.hinweise,
    kurznamen: new Map(),
    erwartet: erwartete,
    zeit: (wert) => dayjs.utc(wert).format('HHmm'),
  });
}

describe('zuerstZeilen', () => {
  it('nennt die überfällige Rückmeldung mit Zeichen und seit wann', () => {
    expect(
      zeilen({
        rueckmeldungen: [
          [
            'eh-2',
            rueckmeldung('ueberfaellig', {
              ereigniszeit: '2026-12-26 18:15:00',
              faellig_at: '2026-12-26 19:15:00',
            }),
          ],
          ['eh-3', rueckmeldung('ueberfaellig')],
        ],
        fristen: [[3, { faellig_at: '2026-12-26 18:40:00' }]],
      }),
    ).toEqual([
      {
        art: 'rueckmeldung',
        id: 3,
        stand: 'handeln',
        wort: 'überfällig',
        text: 'Hundestaffel hat sich noch nicht gemeldet, fällig seit 1840',
      },
      {
        art: 'rueckmeldung',
        id: 2,
        stand: 'handeln',
        wort: 'überfällig',
        text: 'Rettungsstaffel hat sich seit 1815 nicht gemeldet, fällig seit 1915',
      },
    ]);
  });

  it('stellt Überfälliges vor Gelbes und Gelbes vor Erwartetes, das bald zuerst', () => {
    const liste = zeilen({
      rueckmeldungen: [
        ['eh-2', rueckmeldung('ueberfaellig')],
        ['eh-3', rueckmeldung('keine')],
      ],
      fristen: [
        [2, { faellig_at: '2026-12-26 18:40:00' }],
        [3, { faellig_at: '2026-12-26 19:50:00' }],
      ],
      hinweise: [
        ['eh-1', [hinweis('ausfall_fahrzeug', 'KTW 85-2 nicht einsatzbereit', 'ef-1')]],
        ['eh-3', [hinweis('dienst_zu_lang', 'Dienst zu lang, 13 h')]],
      ],
      erwartete: [
        erwartet(4),
        erwartet(5, { ueberfaellig: true, eintreffen: '2026-12-26 18:30:00' }),
        erwartet(6, { eintreffen: null, art: 'KTW', titel: '2× KTW', wer: [] }),
      ],
    });
    expect(liste.map((z) => [z.stand, z.wort, z.text])).toEqual([
      ['handeln', 'überfällig', '1× Betreuungsgruppe, Rotkreuz 2/20-1, erwartet um 1830'],
      ['handeln', 'überfällig', 'Rettungsstaffel hat sich noch nicht gemeldet, fällig seit 1840'],
      ['beachten', 'Ablösung fällig', 'Hundestaffel: Dienst zu lang, 13 h'],
      ['beachten', 'Ausfall', 'San-Zug: KTW 85-2 nicht einsatzbereit'],
      ['ruhig', 'erwartet', '1× Betreuungsgruppe, Rotkreuz 2/20-1, um 1945'],
      ['ruhig', 'erwartet', 'Hundestaffel, erste Rückmeldung bis 1950'],
      ['ruhig', 'erwartet', '2× KTW, Zeit offen'],
    ]);
    expect(liste.map((z) => [z.art, z.id])).toEqual([
      ['eintreffen', 5],
      ['rueckmeldung', 2],
      ['abloesung', 3],
      ['ausfall', 1],
      ['eintreffen', 4],
      ['rueckmeldung', 3],
      ['eintreffen', 6],
    ]);
  });

  it('nennt ausgefallene Personen als Zahl und was ohne Einheit ausfiel', () => {
    expect(
      zeilen({
        hinweise: [
          [
            'eh-3',
            [
              hinweis('ausfall_person', 'Beispiel, Kim ausgefallen', 'ep-1'),
              hinweis('ausfall_person', 'Muster, Alex ausgefallen', 'ep-2'),
            ],
          ],
          [
            OHNE_EINHEIT_SCHLUESSEL,
            [hinweis('ausfall_fahrzeug', 'RTW 83-9 nicht einsatzbereit', 'ef-9')],
          ],
        ],
      }).map((z) => [z.id, z.text]),
    ).toEqual([
      [3, 'Hundestaffel: 2 Personen ausgefallen'],
      [null, 'Nicht eingeteilt: RTW 83-9 nicht einsatzbereit'],
    ]);
  });

  it('nennt mehrere Fahrzeuge einer Einheit als Menge, in einer Zeile', () => {
    expect(
      zeilen({
        hinweise: [
          [
            'eh-3',
            [
              hinweis('ausfall_fahrzeug', 'KTW 85-2 nicht einsatzbereit', 'ef-8'),
              hinweis('ausfall_fahrzeug', 'RTW 83-9 nicht einsatzbereit', 'ef-9'),
              hinweis('material', 'Material: Trage, Desinfektion nötig', 'em-1'),
            ],
          ],
        ],
      }).map((z) => z.text),
    ).toEqual([
      'Hundestaffel: 2 Fahrzeuge ausgefallen (KTW 85-2, RTW 83-9), Material: Trage, Desinfektion nötig',
    ]);
  });

  it('nennt eine Einheit ohne Mittel, die als Ganzes ausfällt', () => {
    const aus = { kategorie: 'nicht_verfuegbar' } as RasterZeile['einheitStatus'];
    raster[1].einheitStatus = aus;
    expect(zeilen({}).map((z) => z.text)).toEqual(['Hundestaffel nicht einsatzbereit']);
    raster[1].einheitStatus = null;
  });

  it('behauptet ohne lesbare Rückmeldungen nichts', () => {
    expect(
      zeilen({ meldungen: 'gesperrt', rueckmeldungen: [['eh-2', rueckmeldung('ueberfaellig')]] }),
    ).toEqual([]);
  });
});
