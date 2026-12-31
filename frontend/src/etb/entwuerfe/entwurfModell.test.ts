import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { EtbEntwurf } from './entwurfModell';
import {
  buildBerichtigung,
  entwurfLabel,
  findVermisste,
  isUnveraendert,
  istLeer,
  werteZuPatch,
  zuWerte,
} from './entwurfModell';

dayjs.extend(utc);

function entwurf(over: Partial<EtbEntwurf> = {}): EtbEntwurf {
  return {
    id: 'a',
    benutzer_id: 1,
    einsatz_id: 7,
    inhalt: '',
    typ: 'meldung',
    erstellt_at: '2026-06-22T10:00:00.000Z',
    geaendert_at: '2026-06-22T10:00:00.000Z',
    ...over,
  };
}

describe('zuWerte', () => {
  it('wandelt ereigniszeit (ISO) zurück in ein dayjs-Objekt', () => {
    const w = zuWerte(
      entwurf({ ereigniszeit: '2026-06-22T08:30:00.000Z', von: 'ELW 1', typ: 'lage', inhalt: 'X' }),
    );
    expect(w.inhalt).toBe('X');
    expect(w.typ).toBe('lage');
    expect(w.metadaten.von).toBe('ELW 1');
    expect(dayjs.isDayjs(w.metadaten.ereigniszeit)).toBe(true);
    expect(w.metadaten.ereigniszeit!.toISOString()).toBe('2026-06-22T08:30:00.000Z');
  });
  it('lässt ereigniszeit weg, wenn nicht gesetzt', () => {
    expect(zuWerte(entwurf()).metadaten.ereigniszeit).toBeUndefined();
  });
});

describe('werteZuPatch', () => {
  it('serialisiert ein dayjs-ereigniszeit zu ISO und lässt leere Felder weg', () => {
    const patch = werteZuPatch({
      inhalt: 'Lage',
      typ: 'meldung',
      metadaten: {
        von: 'ELW 1',
        ereigniszeit: dayjs.utc('2026-06-22T08:30:00.000Z'),
        an: '' as unknown as string,
      },
    });
    expect(patch).toMatchObject({
      inhalt: 'Lage',
      typ: 'meldung',
      von: 'ELW 1',
      ereigniszeit: '2026-06-22T08:30:00.000Z',
    });
    expect(patch.an).toBeUndefined();
  });
});

describe('entwurfLabel', () => {
  it('nimmt die erste nicht-leere Zeile, gekürzt', () => {
    expect(entwurfLabel(entwurf({ inhalt: '  \nPumpe läuft\nZeile 2' }))).toBe('Pumpe läuft');
    expect(entwurfLabel(entwurf({ inhalt: 'x'.repeat(50) }))).toBe(`${'x'.repeat(30)} …`);
  });
  it('fällt auf „Neuer Eintrag" zurück, wenn leer', () => {
    expect(entwurfLabel(entwurf({ inhalt: '   ' }))).toBe('Neuer Eintrag');
  });
});

describe('istLeer', () => {
  it('true bei leerem Inhalt und ohne Metadaten', () => {
    expect(istLeer({ inhalt: '   ', typ: 'meldung', metadaten: {} })).toBe(true);
  });
  it('false sobald Inhalt oder ein Metadatenfeld gesetzt ist', () => {
    expect(istLeer({ inhalt: 'x', typ: 'meldung', metadaten: {} })).toBe(false);
    expect(istLeer({ inhalt: '', typ: 'meldung', metadaten: { von: 'ELW 1' } })).toBe(false);
  });
});

describe('„Auch in den Meldungseingang“ im Entwurf (LLH-1037, kwc2yszv D4)', () => {
  it('liest `nur_protokollieren` dreiwertig: fehlt = Vorgabe, true/false = Handwahl', () => {
    expect(zuWerte(entwurf()).nurProtokollieren).toBeUndefined();
    const aus = zuWerte(entwurf({ typ: 'lage', nur_protokollieren: true }));
    expect(aus.nurProtokollieren).toBe(true);
    expect(werteZuPatch(aus).nur_protokollieren).toBe(true);
    const an = zuWerte(entwurf({ typ: 'lage', nur_protokollieren: false }));
    expect(an.nurProtokollieren).toBe(false);
    expect(werteZuPatch(an).nur_protokollieren).toBe(false);
    expect(
      werteZuPatch({ ...aus, nurProtokollieren: undefined }).nur_protokollieren,
    ).toBeUndefined();
  });
  it('ein alter Entwurf mit `nur_protokollieren: true` bleibt eine Handwahl „aus“', () => {
    expect(zuWerte(entwurf({ typ: 'meldung', nur_protokollieren: true })).nurProtokollieren).toBe(
      true,
    );
  });
  it('ein Entwurf nur mit gesetztem Schalter bleibt leer', () => {
    expect(istLeer({ inhalt: '', typ: 'lage', metadaten: {}, nurProtokollieren: true })).toBe(true);
    expect(istLeer({ inhalt: '', typ: 'lage', metadaten: {}, nurProtokollieren: false })).toBe(
      true,
    );
  });
});

describe('Berichtigung als Entwurf', () => {
  const eintrag = {
    id: 910,
    lfd_nr: 184,
    inhalt: 'Pegel 3,20 m ',
    von: 'EA Nord',
    an: null,
    meldeweg: 'funk' as const,
  };
  const berichtigung = (over: Partial<EtbEntwurf> = {}) =>
    entwurf({ ...buildBerichtigung(eintrag), ...over });

  it('übernimmt Von, An, Weg und den Wortlaut Zeichen für Zeichen, dazu den Bezug', () => {
    expect(buildBerichtigung(eintrag)).toMatchObject({
      typ: 'berichtigung',
      inhalt: 'Pegel 3,20 m ',
      von: 'EA Nord',
      an: undefined,
      meldeweg: 'funk',
      berichtigt: { id: 910, laufende_nummer: 184 },
    });
  });

  it('ist unverändert, bis Wortlaut, Seite, Weg, Zeit oder Veranlassung anders sind', () => {
    expect(isUnveraendert(berichtigung())).toBe(true);
    // Der Server kürzt den Rand ohnehin.
    expect(isUnveraendert(berichtigung({ inhalt: ' Pegel 3,20 m' }))).toBe(true);
    for (const over of [
      { inhalt: 'Pegel 3,40 m' },
      { inhalt: '' },
      { von: undefined },
      { an: 'ELW 1' },
      { meldeweg: 'telefon' as const },
      { veranlassung: 'Nachfrage' },
      { ereigniszeit: '2026-06-22T10:00:00.000Z' },
    ])
      expect(isUnveraendert(berichtigung(over)), JSON.stringify(over)).toBe(false);
  });

  it('ein gewöhnlicher Entwurf ist nie eine unveränderte Berichtigung', () => {
    expect(isUnveraendert(entwurf())).toBe(false);
    expect(isUnveraendert(entwurf({ berichtigt: null }))).toBe(false);
  });
});

describe('Dateien, die nach dem Neuladen fehlen', () => {
  it('sind die gemerkten Namen ohne die gewählten, gleiche Namen einzeln gezählt', () => {
    expect(findVermisste(undefined, [])).toEqual([]);
    expect(findVermisste(['Pegel.jpg'], [])).toEqual(['Pegel.jpg']);
    // Fotos vom iPhone heißen alle gleich.
    expect(findVermisste(['image.jpg', 'image.jpg', 'a.pdf'], ['image.jpg'])).toEqual([
      'image.jpg',
      'a.pdf',
    ]);
    expect(findVermisste(['a.pdf'], ['b.pdf', 'a.pdf'])).toEqual([]);
  });
});
