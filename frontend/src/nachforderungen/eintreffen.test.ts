import { describe, expect, it } from 'vitest';
import type { Nachforderung } from '../api/types';
import {
  alsFehlt,
  alsSperre,
  alsVorbelegung,
  eintreffenBody,
  eintreffenVorbelegung,
  type EintreffenKontext,
  type EintreffenWerte,
} from './eintreffen';
import { NUR_EINSATZ, ortVorbelegung, verbleibFelder, verbleibVorbelegung } from './verbleib';

const nf = (over: Partial<Nachforderung> = {}) => ({
  id: 4,
  art: 'RTW',
  anzahl: 2,
  status: 'unterwegs' as const,
  einheit_ids: [] as number[],
  material_ids: [] as number[],
  zusage_rufnamen: [] as string[],
  ziel_br_id: null as number | null,
  ziel_abschnitt_id: null as number | null,
  ...over,
});

const kontext = (over: Partial<EintreffenKontext> = {}): EintreffenKontext => ({
  einheitenFrei: true,
  materialFrei: true,
  raeumeFrei: true,
  abschnitteFrei: true,
  raeume: [
    { id: 3, bezeichnung: 'Nord', status: 'aktiv' },
    { id: 5, bezeichnung: 'Alt', status: 'aufgeloest' },
  ],
  abschnitte: [{ id: 8, name: 'Deich' }],
  einheiten: [],
  typen: [{ id: 2, label: 'RTW' }],
  ...over,
});

describe('Vorbelegung „Als“ (LLH-2296, LLH-2707)', () => {
  it('Einheiten bei Rufnamen, passendem Typ oder verknüpften Einheiten', () => {
    expect(alsVorbelegung(nf({ zusage_rufnamen: ['83-1'] }), kontext({ typen: [] }))).toBe(
      'einheiten',
    );
    expect(alsVorbelegung(nf(), kontext())).toBe('einheiten');
    expect(alsVorbelegung(nf({ art: 'Bootstrupp', einheit_ids: [1] }), kontext())).toBe(
      'einheiten',
    );
  });

  it('Material nur, wenn schon Material verknüpft ist', () => {
    expect(alsVorbelegung(nf({ material_ids: [9] }), kontext())).toBe('material');
    expect(alsVorbelegung(nf({ art: 'Tauchpumpe', material_ids: [9] }), kontext())).toBe(
      'material',
    );
  });

  it('unbekannte Art: nichts vorgewählt, auch wenn nur ein Weg frei ist (LLH-2707)', () => {
    expect(alsVorbelegung(nf({ art: 'Bootstrupp' }), kontext())).toBeNull();
    expect(alsVorbelegung(nf({ art: 'Sandsack' }), kontext())).toBeNull();
    expect(alsVorbelegung(nf({ art: 'Bootstrupp' }), kontext({ einheitenFrei: false }))).toBeNull();
    expect(alsVorbelegung(nf({ art: 'Bootstrupp' }), kontext({ materialFrei: false }))).toBeNull();
  });

  it('bekannte Einheit ohne freien Weg dorthin fällt nicht auf Material', () => {
    expect(alsVorbelegung(nf(), kontext({ einheitenFrei: false }))).toBeNull();
    expect(
      alsVorbelegung(nf({ anzahl: 1, einheit_ids: [1] }), kontext({ materialFrei: true })),
    ).toBe('melden');
  });

  it('nur „Nur melden“ frei: das bleibt vorgewählt', () => {
    expect(alsVorbelegung(nf(), kontext({ einheitenFrei: false, materialFrei: false }))).toBe(
      'melden',
    );
    expect(
      alsVorbelegung(
        nf({ art: 'Bootstrupp' }),
        kontext({ einheitenFrei: false, materialFrei: false }),
      ),
    ).toBe('melden');
  });

  it('ohne Wahl nennt die Taste den Grund', () => {
    expect(alsFehlt(null)).toBe('Als noch nicht gewählt');
    expect(alsFehlt('melden')).toBeNull();
    expect(eintreffenVorbelegung(nf({ art: 'Bootstrupp' }), kontext()).als).toBeNull();
  });

  it('Einheit und Material schließen sich aus, die Anzahl begrenzt', () => {
    expect(alsSperre('material', nf({ einheit_ids: [1] }), kontext())).toBe(
      'Schon als Einheit übernommen',
    );
    expect(alsSperre('einheiten', nf({ material_ids: [1] }), kontext())).toBe(
      'Schon als Material übernommen',
    );
    expect(alsSperre('einheiten', nf({ anzahl: 1, einheit_ids: [1] }), kontext())).toBe(
      'Anzahl erreicht',
    );
    expect(alsSperre('melden', nf(), kontext({ einheitenFrei: false }))).toBeNull();
  });
});

describe('Verbleib und Ort (Entscheidungen 1, 2, 4)', () => {
  it('das Ziel, wenn belegbar und das Modul bedienbar, sonst nur im Einsatz', () => {
    expect(verbleibVorbelegung(nf({ ziel_br_id: 3 }), kontext())).toBe('br:3');
    expect(verbleibVorbelegung(nf({ ziel_br_id: 5 }), kontext())).toBe(NUR_EINSATZ);
    expect(verbleibVorbelegung(nf({ ziel_br_id: 3 }), kontext({ raeumeFrei: false }))).toBe(
      NUR_EINSATZ,
    );
    expect(verbleibVorbelegung(nf({ ziel_abschnitt_id: 8 }), kontext())).toBe('abschnitt:8');
    expect(verbleibVorbelegung(nf(), kontext())).toBe(NUR_EINSATZ);
  });

  it('Ort des Materials: der Ziel-Raum, sonst ohne Ort', () => {
    expect(ortVorbelegung(nf({ ziel_br_id: 3 }), kontext())).toBe('br:3');
    expect(ortVorbelegung(nf({ ziel_abschnitt_id: 8 }), kontext())).toBe('ohne');
  });

  it('Verbleib als Felder: höchstens eines', () => {
    expect(verbleibFelder('br:3')).toEqual({ br_id: 3 });
    expect(verbleibFelder('abschnitt:8')).toEqual({ abschnitt_id: 8 });
    expect(verbleibFelder(NUR_EINSATZ)).toEqual({});
    expect(verbleibFelder('br:x')).toEqual({});
  });
});

describe('Body von POST …/arrival', () => {
  const werte = (over: Partial<EintreffenWerte>): EintreffenWerte => ({
    ...eintreffenVorbelegung(nf({ ziel_br_id: 3, zusage_rufnamen: ['83-1'] }), kontext()),
    ...over,
  });

  it('Einheiten mit Typ und Verbleib, eine bestehende verknüpft', () => {
    expect(
      eintreffenBody(werte({ einheiten: ['83-1', 'Florian 1'] }), [
        {
          id: 7,
          name: 'Florian 1',
          funkrufname: null,
          nachforderung_id: null,
          aufgeloest_at: null,
        },
      ]),
    ).toEqual({
      als: 'einheiten',
      einheiten: [{ name: '83-1' }, { einheit_id: 7 }],
      typ_id: 2,
      br_id: 3,
    });
  });

  it('Material mit Ort; ein Gerät hat Menge 1', () => {
    expect(eintreffenBody(werte({ als: 'material', art: 'verbrauchsgut', menge: 50 }), [])).toEqual(
      { als: 'material', material: { art: 'verbrauchsgut', menge: 50, br_id: 3 } },
    );
    expect(
      eintreffenBody(werte({ als: 'material', art: 'geraet', menge: 4, ort: 'ohne' }), []),
    ).toEqual({ als: 'material', material: { art: 'geraet', menge: 1 } });
  });

  it('Nur melden sendet nur die Wahl', () => {
    expect(eintreffenBody(werte({ als: 'melden' }), [])).toEqual({ als: 'melden' });
  });

  it('ohne Wahl geht nichts hinaus (LLH-2707)', () => {
    expect(() => eintreffenBody(werte({ als: null }), [])).toThrow('Als noch nicht gewählt');
  });
});
