import { describe, expect, it } from 'vitest';
import type { EinsatzAnzeige, LagebesprechungStand, Person } from '../api/types';
import { baueLagebild, type Rohdaten } from '../pages/lage-dashboard/lagebild';
import { sichtungText, vorbereitungsZeilen, type VorbereitungsQuellen } from './vorbereitung';

const BERLIN = { zeitzone: 'Europe/Berlin' };
const JETZT = Date.UTC(2026, 5, 11, 12, 0, 0);

const person = (p: Partial<Person>) =>
  ({ status: 'erfasst', aktuelle_sichtung: null, ...p }) as Person;

const roh = (over: Partial<Rohdaten> = {}): Rohdaten => ({
  einsatz: {
    id: 1,
    bezeichnung: 'Hochwasser',
    begonnen_at: '2026-06-11 05:19:00',
    abgeschlossen_at: null,
    status: 'aktiv',
    lagekennzahlen: [],
  } as unknown as EinsatzAnzeige,
  personen: [
    person({ aktuelle_sichtung: 'sk1' }),
    person({ aktuelle_sichtung: 'sk3' }),
    person({ status: 'vermisst', erfasst_at: '2026-06-11 11:00:00' }),
  ],
  uhs: [],
  schaeden: [],
  gefahren: [
    { id: 1, hoechste_warnstufe: 'hoch' },
    { id: 2, hoechste_warnstufe: 'keine' },
  ] as unknown as Rohdaten['gefahren'],
  lageberichte: [],
  einheiten: [],
  personal: [
    { id: 1, staerke_position: 'fuehrer', status_kategorie: 'verfuegbar' },
    { id: 2, staerke_position: 'mannschaft', status_kategorie: 'verfuegbar' },
  ] as unknown as Rohdaten['personal'],
  fahrzeuge: [],
  material: [],
  abschnitte: [],
  pegel: [],
  evakuierung: { zustand: 'laden' },
  ...over,
});

const alleDa = {
  personen: 'daten',
  kraefte: 'daten',
  gefahren: 'daten',
  lageberichte: 'daten',
  besprechung: 'daten',
} as const;

const besprechung = {
  anzahl_lagebesprechungen: 3,
  letzte_lagebesprechung: {
    id: 3,
    lfd_nr: 3,
    einsatz_id: 1,
    abgehalten_at: '2026-06-11 11:30:00',
    entschluss: 'x',
    erfasst_at: '2026-06-11 11:31:00',
    erfasst_von_id: 1,
    etb_eintrag_id: 9,
  },
  naechste_lagebesprechung_at: '2026-06-11 12:30:00',
} as LagebesprechungStand;

function quellen(over: Partial<VorbereitungsQuellen> = {}): VorbereitungsQuellen {
  return {
    lagebild: baueLagebild(roh(), JETZT, BERLIN),
    zustand: alleDa,
    auftraege: { zustand: 'daten', zahl: { offen: 5, in_arbeit: 2, ueberfaellig: 1 } },
    meldungen: {
      zustand: 'daten',
      zahl: {
        offen: 3,
        ungesehen: 1,
        bestaetigung_ueberfaellig: 0,
        sofort_offen: 0,
        dringend_offen: 0,
        vorschlaege_offen: 0,
      },
    },
    nachforderungen: {
      zustand: 'daten',
      zahl: { offen: 5, angefordert: 1, zugesagt: 2, unterwegs: 2, ueberfaellig: 0 },
    },
    besprechung,
    ...over,
  };
}

const zeile = (zeilen: ReturnType<typeof vorbereitungsZeilen>, schluessel: string) =>
  zeilen.find((z) => z.schluessel === schluessel)!;

describe('vorbereitungsZeilen (LFH-550)', () => {
  it('zeigt dieselben Werte wie das Lagebild des Dashboards — rechnet keine eigene Zahl', () => {
    const lagebild = baueLagebild(roh(), JETZT, BERLIN);
    const zeilen = vorbereitungsZeilen(quellen({ lagebild }), BERLIN);
    const imBand = (e: string) => lagebild.kennzahlen.find((k) => k.etikett === e)!;
    expect(zeile(zeilen, 'betroffene').wert).toBe(imBand('Betroffene').wert);
    expect(zeile(zeilen, 'vermisste').wert).toBe(imBand('Vermisste').wert);
    expect(zeile(zeilen, 'kraefte').wert).toBe(imBand('Kräfte').wert);
    expect(zeile(zeilen, 'kraefte').notiz).toBe(imBand('Kräfte').notiz);
    expect(zeile(zeilen, 'betroffene').wert).toBe('3');
    expect(zeile(zeilen, 'kraefte').wert).toBe('2');
    expect(zeile(zeilen, 'sichtung').wert).toBe(
      [
        'SK\u00a0I\u00a01',
        'SK\u00a0II\u00a00',
        'SK\u00a0III\u00a01',
        'SK\u00a0IV\u00a00',
        'ohne\u00a0Sichtung\u00a01',
      ].join('\u00a0· '),
    );
    expect(zeile(zeilen, 'warnstufe')).toMatchObject({
      wert: 'hoch',
      notiz: '1 Gebiet mit Warnstufe',
    });
  });

  it('Aufträge und Meldungen aus dem Modulzähler, mit dem Wortlaut des Führungsstands', () => {
    const zeilen = vorbereitungsZeilen(quellen(), BERLIN);
    expect(zeile(zeilen, 'auftraege')).toMatchObject({ wert: '5', notiz: '1 überfällig' });
    expect(zeile(zeilen, 'meldungen')).toMatchObject({ wert: '3', notiz: '1 neu' });
  });

  // LLH-1078: die offenen Nachforderungen, je Stufe als Notiz.
  it('Nachforderungen offen aus dem Modulzähler, je Stufe als Notiz', () => {
    const zeilen = vorbereitungsZeilen(quellen(), BERLIN);
    expect(zeile(zeilen, 'nachforderungen')).toMatchObject({
      titel: 'Nachforderungen offen',
      wert: '5',
      notiz: '1 angefordert · 2 zugesagt · 2 unterwegs',
      quelle: 'Nachforderungen',
    });
    const gesperrt = vorbereitungsZeilen(
      quellen({ nachforderungen: { zustand: 'gesperrt' } }),
      BERLIN,
    );
    expect(zeile(gesperrt, 'nachforderungen')).toMatchObject({
      wert: '—',
      notiz: 'nicht freigegeben',
    });
  });

  it('feste Reihenfolge wie das Dashboard, jede Zeile mit Quelle', () => {
    const zeilen = vorbereitungsZeilen(quellen(), BERLIN);
    expect(zeilen.map((z) => z.schluessel)).toEqual([
      'betroffene',
      'vermisste',
      'sichtung',
      'kraefte',
      'warnstufe',
      'auftraege',
      'meldungen',
      'nachforderungen',
      'lagebericht',
      'besprechung',
      'termin',
    ]);
    expect(zeilen.map((z) => z.quelle)).toEqual([
      'Betroffene',
      'Betroffene',
      'Betroffene',
      'Kräfteübersicht',
      'Gefahren',
      'Aufträge/Befehle',
      'Meldungen',
      'Nachforderungen',
      'Lageberichte',
      'Lagebesprechung',
      'Lagebesprechung',
    ]);
  });

  it('Betroffene gesperrt: „—“ mit Grund, nie 0; die übrigen Zeilen bleiben', () => {
    const zeilen = vorbereitungsZeilen(
      quellen({ zustand: { ...alleDa, personen: 'gesperrt' } }),
      BERLIN,
    );
    for (const s of ['betroffene', 'vermisste', 'sichtung']) {
      expect(zeile(zeilen, s)).toMatchObject({
        wert: '—',
        notiz: 'nicht freigegeben',
        zustand: 'gesperrt',
      });
    }
    expect(zeile(zeilen, 'kraefte').wert).toBe('2');
  });

  it('ein Modul fehlt im Zähler: „nicht freigegeben“', () => {
    const zeilen = vorbereitungsZeilen(quellen({ meldungen: { zustand: 'gesperrt' } }), BERLIN);
    expect(zeile(zeilen, 'meldungen')).toMatchObject({ wert: '—', notiz: 'nicht freigegeben' });
  });

  it('ohne Lagebild lädt jede Zeile', () => {
    const zeilen = vorbereitungsZeilen(quellen({ lagebild: null }), BERLIN);
    expect(zeilen.every((z) => z.zustand === 'laden' && z.wert === '—')).toBe(true);
  });

  it('letzte Besprechung und nächster Termin aus dem Modul Lagebesprechung', () => {
    const zeilen = vorbereitungsZeilen(quellen(), BERLIN);
    expect(zeile(zeilen, 'besprechung')).toMatchObject({ wert: 'Nr. 3' });
    expect(zeile(zeilen, 'besprechung').notiz).toContain('abgehalten');
    expect(zeile(zeilen, 'termin').wert).not.toBe('kein Termin');
    const ohne = vorbereitungsZeilen(
      quellen({
        besprechung: {
          ...besprechung,
          letzte_lagebesprechung: null,
          naechste_lagebesprechung_at: null,
        },
      }),
      BERLIN,
    );
    expect(zeile(ohne, 'besprechung').wert).toBe('keine');
    expect(zeile(ohne, 'termin').wert).toBe('kein Termin');
  });
});

describe('sichtungText (LFH-978)', () => {
  const sk = { sk1: 1, sk2: 3, sk3: 6, sk4: 1, tot: 2, unverletzt: 4, ohne: 1 };

  it('bricht nur hinter dem Punkt: geschützt davor, normales Leerzeichen danach', () => {
    const text = sichtungText(sk);
    expect(text.split('\u00a0· ')).toHaveLength(7);
    // Das einzige normale Leerzeichen steht je Trenner hinter dem Punkt.
    expect(text.match(/ /g)).toHaveLength(6);
    expect(text).not.toMatch(/ ·/);
    for (const teil of text.split('\u00a0· ')) expect(teil, teil).not.toMatch(/[ \t\n]/);
  });

  it('hält Kennung und Zahl jedes Teils mit geschütztem Leerzeichen zusammen', () => {
    expect(sichtungText(sk).split('\u00a0· ')).toEqual([
      'SK\u00a0I\u00a01',
      'SK\u00a0II\u00a03',
      'SK\u00a0III\u00a06',
      'SK\u00a0IV\u00a01',
      'tot\u00a02',
      'unverletzt\u00a04',
      'ohne\u00a0Sichtung\u00a01',
    ]);
  });
});
