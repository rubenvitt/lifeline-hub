import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import { findSeiten, getGesetztes, isZu, planeUnten } from './schreibzeileKern';

dayjs.extend(utc);

describe('planeUnten', () => {
  const plane = (
    hand: 'maus' | 'hand' | 'handschuh',
    breite: number,
    hoehe: number,
    anders: { hasLinie?: boolean; hasEintragen?: boolean } = {},
  ) => {
    const { isMitLinie, ort } = planeUnten({
      hand,
      istSchmal: breite < 768,
      istRechner: breite >= 1366,
      istNiedrigerAls: (h) => hoehe < h,
      hasLinie: true,
      hasEintragen: true,
      ...anders,
    });
    return [isMitLinie, ort];
  };

  it.each([
    // Am Rechner weicht erst die Linie, dann wird die Reihe zur Taste im Kopf.
    ['maus', 1440, 900, true, 'reihe'],
    ['maus', 1440, 640, true, 'reihe'],
    ['maus', 1440, 639, false, 'reihe'],
    ['maus', 1440, 500, false, 'reihe'],
    ['maus', 1440, 499, false, 'kopf'],
    ['hand', 1440, 720, true, 'reihe'],
    ['hand', 1440, 719, false, 'reihe'],
    ['hand', 1440, 639, false, 'kopf'],
    ['handschuh', 1920, 1000, true, 'reihe'],
    ['handschuh', 1920, 999, false, 'reihe'],
    ['handschuh', 1920, 719, false, 'kopf'],
    // Am Tablet und am Handy hängt „Eintragen“ nie an der Höhe.
    ['hand', 1280, 720, true, 'leiste'],
    ['maus', 1280, 640, false, 'leiste'],
    ['hand', 844, 390, false, 'leiste'],
    ['handschuh', 1280, 720, false, 'leiste'],
    ['hand', 390, 844, true, 'linie'],
    ['hand', 390, 664, false, 'leiste'],
    ['handschuh', 390, 844, false, 'leiste'],
  ] as const)('%s bei %i×%i: Linie %s, Eintragen %s', (hand, breite, hoehe, linie, ort) => {
    expect(plane(hand, breite, hoehe)).toEqual([linie, ort]);
  });

  it('ohne „Eintragen“ steht die Linie so früh wie sonst', () => {
    const ohne = { hasEintragen: false };
    expect(plane('maus', 1440, 500, ohne)).toEqual([true, null]);
    expect(plane('hand', 1440, 540, ohne)).toEqual([true, null]);
    expect(plane('hand', 1440, 539, ohne)).toEqual([false, null]);
    expect(plane('handschuh', 1440, 720, ohne)).toEqual([true, null]);
    expect(plane('hand', 390, 844, ohne)).toEqual([true, null]);
  });

  it('ohne Linie rückt „Eintragen“ am Handy in die Leiste', () => {
    expect(plane('hand', 390, 844, { hasLinie: false })).toEqual([false, 'leiste']);
  });
});

describe('isZu', () => {
  it.each([
    ['personen', true],
    ['chat', true],
    ['infotelefon', true],
    ['material', false],
    [undefined, false],
  ])('%s: %s', (modul, erwartet) => expect(isZu(modul)).toBe(erwartet));
});

describe('findSeiten', () => {
  const standard = { von: 'ELW 1', an: 'ELW 1' };
  const find = (
    typ: 'meldung' | 'anordnung' | 'lage',
    metadaten = {},
    s: typeof standard | null = standard,
  ) => findSeiten({ typ, metadaten, standard: s, isEntschieden: true, bearbeitet: null });

  it('zeigt die Seite, die niemand vorgibt', () => {
    expect(find('meldung')).toEqual(['von']);
    expect(find('anordnung')).toEqual(['an']);
    expect(find('lage')).toEqual([]);
  });

  it('zeigt auch, was sonst ungesehen mitginge', () => {
    expect(find('meldung', { an: 'EA Nord' })).toEqual(['von', 'an']);
    expect(find('lage', { von: 'Pegel Süd' })).toEqual(['von']);
  });

  it('ohne eigenen Rufnamen stehen beide da, aber erst, wenn das bekannt ist', () => {
    expect(find('meldung', {}, null)).toEqual(['von', 'an']);
    const offen = { typ: 'meldung', metadaten: {}, standard: null, bearbeitet: null } as const;
    expect(findSeiten({ ...offen, isEntschieden: false })).toEqual(['von']);
  });

  it('behält ein Feld, in dem gerade geschrieben wird', () => {
    const args = { typ: 'lage', metadaten: {}, standard, isEntschieden: true } as const;
    expect(findSeiten({ ...args, bearbeitet: 'an' })).toEqual(['an']);
  });
});

describe('getGesetztes', () => {
  it('nennt in fester Folge, was jemand gesetzt hat', () => {
    expect(getGesetztes({ metadaten: { von: 'EA Nord' } })).toEqual([]);
    expect(getGesetztes({ metadaten: { veranlassung: '' } })).toEqual([]);
    expect(
      getGesetztes({
        metadaten: { veranlassung: 'EA Nord informiert', meldeweg: 'funk' },
        nurProtokollieren: true,
        zahlDateien: 2,
      }),
    ).toEqual(['meldeweg', 'veranlassung', 'eingang', 'dateien']);
  });

  it('auch von Hand an ist gesetzt; ohne Eingang für diese Art steht er nicht da', () => {
    expect(getGesetztes({ metadaten: {}, nurProtokollieren: false })).toEqual(['eingang']);
    expect(
      getGesetztes({ metadaten: {}, nurProtokollieren: false, isEingangMoeglich: false }),
    ).toEqual([]);
  });
});
