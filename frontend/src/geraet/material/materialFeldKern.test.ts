import { describe, expect, it } from 'vitest';
import type { EinsatzMaterial } from '../../api/types';
import {
  ausstehendJePosten,
  ausstehendText,
  bewegungMenge,
  buchungenText,
  gruppiere,
  kopfText,
  kopfZaehlung,
  bestandsTeile,
  zaehlPlatz,
} from './materialFeldKern';

function posten(ueber: Partial<EinsatzMaterial>): EinsatzMaterial {
  return {
    id: 1,
    einsatz_id: 7,
    art: 'verbrauchsgut',
    menge: 50,
    ausgegeben: 0,
    status: 'einsatzbereit',
    bezeichnung: 'Rettungsdecke',
    kategorie: 'Wärmeerhalt',
    ...ueber,
  } as EinsatzMaterial;
}

describe('gruppiere (feste Reihenfolge, LLH-2298 Board 1)', () => {
  it('trennt Verbrauchsgut und Gerät und sortiert nach Kategorie, dann Bezeichnung', () => {
    const g = gruppiere([
      posten({ id: 1, bezeichnung: 'Verbandpäckchen', kategorie: 'Verband' }),
      posten({ id: 2, bezeichnung: 'Rettungsdecke', kategorie: 'Wärmeerhalt' }),
      posten({ id: 3, bezeichnung: 'Absaugpumpe', art: 'geraet', menge: 1, kategorie: null }),
      posten({ id: 4, bezeichnung: 'Dreiecktuch', kategorie: 'Verband' }),
      posten({ id: 5, bezeichnung: 'Handschuhe', kategorie: null }),
      posten({ id: 6, bezeichnung: 'Beatmungsbeutel', art: 'geraet', kategorie: 'Atmung' }),
    ]);
    expect(g.verbrauchsgut.map((p) => p.id)).toEqual([4, 1, 2, 5]);
    // Ohne Kategorie hinter allen mit Kategorie.
    expect(g.geraet.map((p) => p.id)).toEqual([6, 3]);
  });

  it('bleibt bei gleicher Bezeichnung stabil über die Kennung', () => {
    const g = gruppiere([
      posten({ id: 9, bezeichnung: 'Decke' }),
      posten({ id: 3, bezeichnung: 'Decke' }),
    ]);
    expect(g.verbrauchsgut.map((p) => p.id)).toEqual([3, 9]);
  });
});

describe('kopfZaehlung und kopfText', () => {
  it('zählt Posten, knapp und Ausfall', () => {
    const z = kopfZaehlung([
      posten({ id: 1, ausgegeben: 45 }), // knapp
      posten({ id: 2, ausgegeben: 50 }), // aufgebraucht = Ausfall
      posten({ id: 3, art: 'geraet', menge: 1, status: 'defekt' }),
      posten({ id: 4 }),
    ]);
    expect(z).toEqual({ posten: 4, knapp: 1, ausfall: 2 });
    expect(kopfText(z)).toBe('4 Posten · 1 knapp · 2 Ausfall');
  });

  it('lässt Teile mit 0 weg', () => {
    expect(kopfText({ posten: 3, knapp: 0, ausfall: 0 })).toBe('3 Posten');
    expect(kopfText({ posten: 0, knapp: 0, ausfall: 0 })).toBe('0 Posten');
  });
});

describe('Vorgemerktes (Regel „Was vorgemerkt ist, kennt der Server noch nicht“)', () => {
  it('summiert je Posten und Art', () => {
    const je = ausstehendJePosten([
      { material_id: 1, daten: { kind: 'issue', quantity: 2 } },
      { material_id: 1, daten: { kind: 'issue', quantity: 1 } },
      { material_id: 1, daten: { kind: 'return', quantity: 4 } },
      { material_id: 2, daten: { kind: 'issue', quantity: 5 } },
    ]);
    expect(je.get(1)).toEqual({ issue: 3, return: 4 });
    expect(je.get(2)).toEqual({ issue: 5, return: 0 });
    expect(je.get(3)).toBeUndefined();
  });

  it('schreibt „−3 ausstehend“, „+2 ausstehend“ oder beides', () => {
    expect(ausstehendText({ issue: 3, return: 0 })).toBe('−3 ausstehend');
    expect(ausstehendText({ issue: 0, return: 2 })).toBe('+2 ausstehend');
    expect(ausstehendText({ issue: 3, return: 2 })).toBe('−3 +2 ausstehend');
    expect(ausstehendText({ issue: 0, return: 0 })).toBe('');
  });

  it('nennt die Zahl der Buchungen', () => {
    expect(buchungenText(1)).toBe('1 Buchung');
    expect(buchungenText(3)).toBe('3 Buchungen');
  });
});

describe('zaehlPlatz', () => {
  it('entnimmt bis zum Rest, legt bis zum Entnommenen zurück, abzüglich des Belegten', () => {
    const em = posten({ menge: 50, ausgegeben: 12 });
    expect(zaehlPlatz(em, 'issue', 0)).toBe(38);
    expect(zaehlPlatz(em, 'issue', 5)).toBe(33);
    expect(zaehlPlatz(em, 'return', 0)).toBe(12);
    expect(zaehlPlatz(em, 'return', 20)).toBe(0);
  });

  it('ein Gerät zählt nicht', () => {
    expect(zaehlPlatz(posten({ art: 'geraet', menge: 1 }), 'issue', 0)).toBe(0);
  });
});

describe('bewegungMenge', () => {
  it('Entnahme negativ, Zurücklegen positiv', () => {
    expect(bewegungMenge({ kind: 'issue', quantity: 3 })).toBe('−3');
    expect(bewegungMenge({ kind: 'return', quantity: 2 })).toBe('+2');
  });
});

describe('bestandsTeile', () => {
  const summe = (t: ReturnType<typeof bestandsTeile>) =>
    t.entnommen + t.ausstehend + t.zaehlung + t.rest;

  it('Entnehmen: entnommen, vorgemerkt, Zählung und Rest ergeben die Menge', () => {
    const t = bestandsTeile({ menge: 50, ausgegeben: 8 }, 'issue', 3, 2);
    expect(t).toEqual({ entnommen: 8, ausstehend: 2, zaehlung: 3, rest: 37 });
    expect(summe(t)).toBe(50);
  });

  it('Zurücklegen: die Zählung kommt aus dem Entnommenen', () => {
    const t = bestandsTeile({ menge: 50, ausgegeben: 8 }, 'return', 3, 0);
    expect(t).toEqual({ entnommen: 5, ausstehend: 0, zaehlung: 3, rest: 42 });
    expect(summe(t)).toBe(50);
  });

  it('nie über die Menge, auch wenn mehr gezählt als übrig ist', () => {
    const t = bestandsTeile({ menge: 10, ausgegeben: 9 }, 'issue', 5, 3);
    expect(summe(t)).toBe(10);
    expect(t.rest).toBe(0);
  });
});
