import { describe, expect, it } from 'vitest';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { EinheitStatus } from '../../api/types';
import type { ErwarteteZeile } from '../erwartet';
import type { Hinweis } from '../meldebild/hinweise';
import { testZeile } from '../meldebild/testZeile';
import {
  OHNE_EINHEIT_SCHLUESSEL,
  type RasterZeile,
  type RueckmeldungAnzeige,
} from '../meldebildRaster';
import {
  aktiveTreffer,
  FRAGEN,
  personenTreffer,
  werteFragen,
  type FragenEingabe,
  type PersonQuelle,
} from './fragen';

const status = (kategorie: string) => ({ kategorie }) as unknown as EinheitStatus;

const eh = (id: number, extra: Partial<RasterZeile> = {}) =>
  testZeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, bezeichnung: `E${id}`, ...extra });

const raster: RasterZeile[] = [
  eh(1, { einheitStatus: status('verfuegbar') }),
  eh(2, { einheitStatus: status('gebunden') }),
  eh(3, { einheitStatus: status('nicht_verfuegbar') }),
];

const personal: PersonQuelle[] = [
  { id: 10, einheit_id: 1 },
  { id: 11, einheit_id: null },
  { id: 12, einheit_id: null, status_kategorie: 'nicht_verfuegbar' },
];

const rm = (zustand: RueckmeldungAnzeige['zustand'], seitMin: number | null = null) =>
  ({ zustand, letzte: null, seitMin }) as RueckmeldungAnzeige;

const hinweis = (art: Hinweis['art'], text: string, mittelKey: string | null = null): Hinweis => ({
  art,
  rolle: 'alarm',
  text,
  mittelKey,
});

const erwartet = (id: number, anzahl: number, art: string, eintreffen: string | null) =>
  ({
    schluessel: `n-${id}`,
    nachforderung: { id, anzahl, einheit_ids: [] },
    titel: art,
    art,
    wer: [],
    stufe: 'zugesagt',
    eintreffen,
    ueberfaellig: false,
  }) as unknown as ErwarteteZeile;

function eingabe(teil: Partial<FragenEingabe> = {}): FragenEingabe {
  return {
    raster,
    einheitenZustand: 'daten',
    personal: { zustand: 'daten', liste: personal },
    rueckmeldung: { zustand: 'daten', jeZeile: new Map() },
    hinweise: new Map(),
    dienstZustand: 'daten',
    erwartet: { zustand: 'daten', zeilen: [] },
    auftraegeZustand: 'daten',
    zeit: (utc) => `Z${utc}`,
    ...teil,
  };
}

describe('werteFragen (LLH-2540)', () => {
  it('„Ohne Auftrag“ nennt die Einheiten ohne laufenden Auftrag', () => {
    const auftrag = { id: 7 } as unknown as RasterZeile['auftrag'];
    const w = werteFragen(eingabe({ raster: [eh(1, { auftrag }), eh(2), eh(3)] }));
    expect(w.ohne_auftrag.zahl).toBe(2);
    expect([...w.ohne_auftrag.einheitIds]).toEqual([2, 3]);
    expect(w.ohne_auftrag.zusatz).toBe('E2 +1');
    expect(w.ohne_auftrag.ton).toBe('neutral');
  });

  it.each<[AbrufZustand, string | null]>([
    ['gesperrt', 'Aufträge nicht freigegeben'],
    ['laden', null],
    ['fehler', null],
  ])('„Ohne Auftrag“ behauptet ohne lesbare Aufträge nichts (%s)', (zustand, grund) => {
    const w = werteFragen(eingabe({ auftraegeZustand: zustand }));
    expect(w.ohne_auftrag).toMatchObject({ zustand, grund, zahl: null });
    expect(w.ohne_auftrag.einheitIds.size).toBe(0);
  });

  it('„Ohne Auftrag“ gehört nicht zur alten Fragezeile', () => {
    expect(FRAGEN).not.toContain('ohne_auftrag');
  });

  it('„Wer ist da“ zählt Personen in Einheiten; ohne Personal die Einheiten', () => {
    const w = werteFragen(eingabe());
    expect(w.da.zahl).toBe(3);
    expect(w.da.zusatz).toBe('Personen in 3 Einheiten');
    const ohne = werteFragen(eingabe({ personal: { zustand: 'gesperrt', liste: [] } }));
    expect(ohne.da.zahl).toBe(3);
    expect(ohne.da.zusatz).toBe('3 Einheiten');
    expect([...ohne.da.personalIds]).toEqual([]);
  });

  it('„Wer ist frei“ nimmt freie Einheiten und nicht eingeteilte, verfügbare Personen', () => {
    const w = werteFragen(eingabe());
    expect(w.frei.zahl).toBe(2);
    expect([...w.frei.einheitIds]).toEqual([1]);
    expect([...w.frei.personalIds]).toEqual([11]);
    expect(w.frei.zusatz).toBe('1 Einheit · 1 Person');
    expect(w.frei.ton).toBe('normal');
  });

  it('„Ohne Rückmeldung“ zählt keine und überfällige, mit Name und Dauer der ersten', () => {
    const w = werteFragen(
      eingabe({
        rueckmeldung: {
          zustand: 'daten',
          jeZeile: new Map([
            ['eh-2', rm('ueberfaellig', 40)],
            ['eh-3', rm('keine')],
            ['eh-1', rm('aktuell')],
          ]),
        },
      }),
    );
    expect(w.rueckmeldung.zahl).toBe(2);
    expect(w.rueckmeldung.zusatz).toMatch(/^E2, .*40.* \+1$/);
    expect(w.rueckmeldung.ton).toBe('alarm');
    expect([...w.rueckmeldung.einheitIds]).toEqual([2, 3]);
  });

  it('„Ablösung fällig“ und „Ausfall“ lesen die Hinweise der Karten', () => {
    const w = werteFragen(
      eingabe({
        hinweise: new Map([
          ['eh-1', [hinweis('dienst_zu_lang', 'Dienst zu lang')]],
          ['eh-2', [hinweis('ausfall_person', 'Beispiel L. ausgefallen', 'ep-10')]],
        ]),
      }),
    );
    expect(w.abloesung.zahl).toBe(1);
    expect(w.abloesung.ton).toBe('achtung');
    expect([...w.abloesung.einheitIds]).toEqual([1]);
    // eh-3 hat keinen Hinweis, aber den Status „nicht verfügbar“.
    expect(w.ausfall.zahl).toBe(2);
    expect(w.ausfall.zusatz).toBe('Beispiel L. +1');
    expect([...w.ausfall.einheitIds].sort()).toEqual([2, 3]);
    expect([...w.ausfall.personalIds]).toEqual([10]);
  });

  it('„Ausfall“ zählt Mittel ohne Einheit mit, Material eingeschlossen (LLH-2460, LLH-2609)', () => {
    const w = werteFragen(
      eingabe({
        raster: [
          eh(1, { einheitStatus: status('verfuegbar') }),
          testZeile({ key: OHNE_EINHEIT_SCHLUESSEL, art: 'einheit', bezeichnung: 'Ohne Einheit' }),
        ],
        hinweise: new Map([
          ['eh-1', [hinweis('ausfall_fahrzeug', 'RTW 83-1 nicht einsatzbereit', 'ef-7')]],
          [
            OHNE_EINHEIT_SCHLUESSEL,
            [
              hinweis('ausfall_fahrzeug', 'KTW 85-2 nicht einsatzbereit', 'ef-8'),
              hinweis('ausfall_person', 'Frei P. ausgefallen', 'ep-12'),
              { ...hinweis('material', 'Material: Trage, defekt', 'em-3'), rolle: 'achtung' },
            ],
          ],
        ]),
      }),
    );
    expect(w.ausfall.zahl).toBe(4);
    expect(w.ausfall.zusatz).toBe('RTW 83-1 +3');
    expect([...w.ausfall.einheitIds]).toEqual([1]);
    expect([...w.ausfall.personalIds]).toEqual([12]);
    expect([...w.ausfall.mittelKeys]).toEqual(['ef-8', 'ep-12', 'em-3']);
    const t = aktiveTreffer(w, new Set(['rueckmeldung', 'abloesung', 'ausfall'] as const));
    expect([...(t?.mittelKeys ?? [])]).toEqual(['ef-8', 'ep-12', 'em-3']);
  });

  it('„Ausfall“ trifft eine Einheit mit nur Materialausfall, je Posten gezählt (LLH-2609)', () => {
    const material = (text: string, key: string): Hinweis => ({
      ...hinweis('material', text, key),
      rolle: 'achtung',
    });
    const w = werteFragen(
      eingabe({
        hinweise: new Map([
          [
            'eh-1',
            [
              material('Material: Absaugpumpe, defekt', 'em-4'),
              material('Material: Trage, Desinfektion nötig', 'em-5'),
            ],
          ],
          // Nicht verfügbar ohne Fahrzeug: der Status bleibt ein eigener Grund neben dem Material.
          ['eh-3', [material('Material: Decke', 'em-6')]],
        ]),
      }),
    );
    expect(w.ausfall.zahl).toBe(4);
    expect(w.ausfall.zusatz).toBe('Absaugpumpe +3');
    expect([...w.ausfall.einheitIds].sort()).toEqual([1, 3]);
    expect([...w.ausfall.personalIds]).toEqual([]);
    expect([...w.ausfall.mittelKeys]).toEqual([]);
    // Die Ansicht „Personen“ zeigt beim Materialausfall niemanden (keine Person ausgefallen).
    expect([...(personenTreffer(w, new Set(['ausfall'] as const), personal) ?? [])]).toEqual([]);
  });

  it('„Erwartet“ summiert die Restmengen und nennt Art und Zeit der ersten', () => {
    const w = werteFragen(
      eingabe({
        erwartet: {
          zustand: 'daten',
          zeilen: [erwartet(5, 2, 'RTW', '2026-12-09T10:00:00Z'), erwartet(6, 1, 'KTW', null)],
        },
      }),
    );
    expect(w.erwartet.zahl).toBe(3);
    expect(w.erwartet.zahlText).toBe('+3');
    expect(w.erwartet.zusatz).toBe('RTW +1, Z2026-12-09T10:00:00Z');
    expect([...w.erwartet.nachforderungIds]).toEqual([5, 6]);
  });

  it('eine 0 ist neutral und ohne Zusatz', () => {
    const w = werteFragen(eingabe({ raster: [eh(2, { einheitStatus: status('gebunden') })] }));
    expect(w.rueckmeldung.zahl).toBe(0);
    expect(w.rueckmeldung.ton).toBe('neutral');
    expect(w.rueckmeldung.zusatz).toBeNull();
    expect(w.erwartet.zahlText).toBe('0');
  });

  it.each<[AbrufZustand, string | null]>([
    ['gesperrt', 'Meldungen nicht freigegeben'],
    ['laden', null],
    ['fehler', null],
  ])('ohne lesbare Quelle (%s) ist die Zahl unbekannt, nie 0', (zustand, grund) => {
    const w = werteFragen(eingabe({ rueckmeldung: { zustand, jeZeile: new Map() } }));
    expect(w.rueckmeldung.zustand).toBe(zustand);
    expect(w.rueckmeldung.zahl).toBeNull();
    expect(w.rueckmeldung.grund).toBe(grund);
    expect(w.rueckmeldung.einheitIds.size).toBe(0);
  });

  it('gesperrte Einheiten sperren alle Fragen außer „Erwartet“', () => {
    const w = werteFragen(eingabe({ einheitenZustand: 'gesperrt' }));
    for (const f of ['da', 'frei', 'rueckmeldung', 'abloesung', 'ausfall'] as const) {
      expect(w[f].zustand).toBe('gesperrt');
      expect(w[f].grund).toBe('Einheiten nicht freigegeben');
    }
    expect(w.erwartet.zustand).toBe('daten');
  });
});

describe('aktiveTreffer', () => {
  it('ist null ohne aktive Frage und vereinigt die Treffer mehrerer', () => {
    const w = werteFragen(
      eingabe({
        hinweise: new Map([['eh-2', [hinweis('dienst_zu_lang', 'Dienst zu lang')]]]),
      }),
    );
    expect(aktiveTreffer(w, new Set())).toBeNull();
    const t = aktiveTreffer(w, new Set(['frei', 'abloesung'] as const));
    expect([...(t?.einheitIds ?? [])].sort()).toEqual([1, 2]);
    expect([...(t?.personalIds ?? [])]).toEqual([11]);
  });
});

describe('personenTreffer (LLH-2547)', () => {
  const kraefte: PersonQuelle[] = [
    ...personal,
    { id: 20, einheit_id: 2 },
    { id: 30, einheit_id: 3 },
    { id: 31, einheit_id: 3 },
  ];

  it('ist null ohne aktive Frage', () => {
    expect(personenTreffer(werteFragen(eingabe()), new Set(), kraefte)).toBeNull();
  });

  it('„Wer ist frei“: freie Einheiten mit ihren Kräften und verfügbare Kräfte ohne Einheit', () => {
    const w = werteFragen(eingabe({ personal: { zustand: 'daten', liste: kraefte } }));
    expect([...(personenTreffer(w, new Set(['frei'] as const), kraefte) ?? [])].sort()).toEqual([
      10, 11,
    ]);
  });

  it('nach Einheiten gezählte Fragen treffen alle Kräfte der Einheit', () => {
    const w = werteFragen(
      eingabe({
        rueckmeldung: { zustand: 'daten', jeZeile: new Map([['eh-2', rm('keine')]]) },
        hinweise: new Map([['eh-3', [hinweis('ruhe_zu_kurz', 'Ruhe zu kurz')]]]),
      }),
    );
    expect([...(personenTreffer(w, new Set(['rueckmeldung'] as const), kraefte) ?? [])]).toEqual([
      20,
    ]);
    expect(
      [...(personenTreffer(w, new Set(['abloesung'] as const), kraefte) ?? [])].sort(),
    ).toEqual([30, 31]);
  });

  it('„Ausfall“ trifft nur die ausgefallene Person, nicht die Besatzung eines Fahrzeugs', () => {
    const w = werteFragen(
      eingabe({
        hinweise: new Map([
          ['eh-2', [hinweis('ausfall_fahrzeug', 'KTW 85-2 nicht einsatzbereit')]],
          ['eh-3', [hinweis('ausfall_person', 'Beispiel M. ausgefallen', 'ep-31')]],
        ]),
      }),
    );
    expect(w.ausfall.einheitIds.size).toBe(2);
    expect([...(personenTreffer(w, new Set(['ausfall'] as const), kraefte) ?? [])]).toEqual([31]);
  });

  it('„Erwartet“ nennt Nachforderungen und trifft keine Person', () => {
    const w = werteFragen(
      eingabe({ erwartet: { zustand: 'daten', zeilen: [erwartet(4, 2, 'RTW', null)] } }),
    );
    expect(personenTreffer(w, new Set(['erwartet'] as const), kraefte)?.size).toBe(0);
  });

  it('ohne lesbare Quelle trifft die Frage niemanden statt alle', () => {
    const w = werteFragen(eingabe({ rueckmeldung: { zustand: 'fehler', jeZeile: new Map() } }));
    expect(personenTreffer(w, new Set(['rueckmeldung'] as const), kraefte)?.size).toBe(0);
  });
});
