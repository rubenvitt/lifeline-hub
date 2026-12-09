import { describe, expect, it } from 'vitest';
import { PZC_LISTEN } from '../test/pzcListen';
import {
  dringlichkeitAusSichtung,
  erlaubteDringlichkeiten,
  indikationOptionen,
  lebensalter,
  pzcAlter,
  pzcAlterZiffern,
  pzcAnzeige,
  pzcCode,
  pzcStandText,
} from './pzc';

const LISTEN = PZC_LISTEN.lists;
const HEUTE = '2026-12-09';

describe('lebensalter', () => {
  it('zählt vollendete Jahre, der Geburtstag selbst zählt mit', () => {
    expect(lebensalter('1959-12-09', HEUTE)).toBe(67);
    expect(lebensalter('1959-12-10', HEUTE)).toBe(66);
    expect(lebensalter('1960-01-01', HEUTE)).toBe(66);
  });

  it('ein Säugling ist 0, ein Datum nach heute oder in alter Schreibweise ist kein Alter', () => {
    expect(lebensalter('2026-03-01', HEUTE)).toBe(0);
    expect(lebensalter('2026-12-10', HEUTE)).toBeNull();
    expect(lebensalter('09.12.1959', HEUTE)).toBeNull();
  });

  it('der 29. Februar vollendet im Gemeinjahr am 1. März', () => {
    expect(lebensalter('2000-02-29', '2025-02-28')).toBe(24);
    expect(lebensalter('2000-02-29', '2025-03-01')).toBe(25);
  });
});

describe('pzcAlter und Ziffern', () => {
  it('das Geburtsdatum geht vor dem geschätzten Alter, ohne beides kein Alter', () => {
    expect(pzcAlter({ geburtsdatum: '1959-12-09', alter_geschaetzt: 40 }, HEUTE)).toBe(67);
    expect(pzcAlter({ geburtsdatum: 'Sommer 59', alter_geschaetzt: 40 }, HEUTE)).toBe(40);
    expect(pzcAlter({ geburtsdatum: null, alter_geschaetzt: null }, HEUTE)).toBeNull();
    expect(pzcAlter({}, HEUTE)).toBeNull();
  });

  it('Säugling 00, einstellig mit Null, ab 99 „99“', () => {
    expect(pzcAlterZiffern(0)).toBe('00');
    expect(pzcAlterZiffern(7)).toBe('07');
    expect(pzcAlterZiffern(99)).toBe('99');
    expect(pzcAlterZiffern(104)).toBe('99');
  });
});

describe('pzcAnzeige', () => {
  const person = { geburtsdatum: '1959-12-09', alter_geschaetzt: null };

  it('bildet den Code in drei Gruppen und den Klartext', () => {
    const a = pzcAnzeige(
      { indikation: '332', dringlichkeit: 1, liste: 'ost-1.1' },
      person,
      LISTEN,
      HEUTE,
    );
    expect(a?.code).toBe('332 67 1');
    expect(a?.klartext).toBe('STEMI / „OMI“ · 67 J · Notfall');
    expect(a?.fehlt).toEqual([]);
  });

  it('der Wortlaut kommt aus der gespeicherten Liste, nicht aus einer anderen', () => {
    const a = pzcAnzeige(
      { indikation: '332', dringlichkeit: 2, liste: 'by-2023-12' },
      person,
      LISTEN,
      HEUTE,
    );
    expect(a?.indikationText).toBe('STEMI');
  });

  it('ohne Indikation und Dringlichkeit gibt es keinen Code', () => {
    expect(pzcAnzeige({}, person, LISTEN, HEUTE)).toBeNull();
    expect(pzcAnzeige({ liste: 'ost-1.1' }, person, LISTEN, HEUTE)).toBeNull();
  });

  it('eine Lücke bleibt im Code als Strich und im Klartext als Wort', () => {
    const ohneAlter = pzcAnzeige(
      { indikation: '131', dringlichkeit: 1, liste: 'ost-1.1' },
      { geburtsdatum: null, alter_geschaetzt: null },
      LISTEN,
      HEUTE,
    );
    expect(ohneAlter?.code).toBe('131 –– 1');
    expect(ohneAlter?.fehlt).toEqual(['Alter']);
    expect(ohneAlter?.klartext).toBe(
      'Reanimation laufend / intermittierend · Alter fehlt · Notfall',
    );

    const nurDringlichkeit = pzcAnzeige({ dringlichkeit: 3 }, person, LISTEN, HEUTE);
    expect(nurDringlichkeit?.code).toBe('––– 67 3');
    expect(nurDringlichkeit?.fehlt).toEqual(['Indikation']);
    expect(nurDringlichkeit?.klartext).toBe('Indikation fehlt · 67 J · ambulant');

    const nurIndikation = pzcAnzeige(
      { indikation: '332', liste: 'ost-1.1' },
      { alter_geschaetzt: 0 },
      LISTEN,
      HEUTE,
    );
    expect(nurIndikation?.code).toBe('332 00 –');
    expect(nurIndikation?.klartext).toBe('STEMI / „OMI“ · 0 J · Dringlichkeit fehlt');
  });

  it('ohne geladene Liste steht der Code ohne Wortlaut', () => {
    const a = pzcAnzeige(
      { indikation: '332', dringlichkeit: 1, liste: 'ost-1.1' },
      person,
      undefined,
      HEUTE,
    );
    expect(a?.code).toBe('332 67 1');
    expect(a?.klartext).toBe('67 J · Notfall');
  });
});

describe('Vorschlag, Sperre und Auswahl', () => {
  it('SK I bis III schlagen 1 bis 3 vor, SK IV, tot und unverletzt nichts', () => {
    expect(dringlichkeitAusSichtung('sk1')).toBe(1);
    expect(dringlichkeitAusSichtung('sk2')).toBe(2);
    expect(dringlichkeitAusSichtung('sk3')).toBe(3);
    for (const sk of ['sk4', 'tot', 'unverletzt', null, undefined] as const) {
      expect(dringlichkeitAusSichtung(sk)).toBeNull();
    }
  });

  it('eine eingeschränkte Indikation erlaubt nur ihre Dringlichkeiten', () => {
    expect(erlaubteDringlichkeiten(pzcCode(LISTEN, 'ost-1.1', '332'))).toEqual([1]);
    expect(erlaubteDringlichkeiten(pzcCode(LISTEN, 'by-2023-12', '332'))).toEqual([1, 2, 3]);
    expect(erlaubteDringlichkeiten(undefined)).toEqual([1, 2, 3]);
  });

  it('die Auswahl gruppiert nach der Liste und nennt Nummer und Wortlaut', () => {
    const optionen = indikationOptionen(LISTEN[1]);
    expect(optionen.map((g) => g.label)).toEqual(['Reanimation', 'Erkrankungen – Brustschmerz']);
    expect(optionen[1].options[0]).toMatchObject({ value: '332', label: '332 STEMI / „OMI“' });
  });
});

describe('pzcStandText', () => {
  it('nennt Indikation und Dringlichkeit ohne Alter', () => {
    expect(pzcStandText({ indikation: '332', dringlichkeit: 1 })).toBe('PZC 332 · Notfall');
    expect(pzcStandText({ dringlichkeit: 2 })).toBe('PZC stationär');
    expect(pzcStandText({ indikation: '131' })).toBe('PZC 131');
    expect(pzcStandText({})).toBeNull();
  });
});
