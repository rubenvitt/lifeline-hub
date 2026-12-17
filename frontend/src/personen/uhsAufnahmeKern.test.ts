import { describe, expect, it } from 'vitest';
import type { Uhs, UhsPlatz } from '../api/types';
import {
  OHNE_PLATZ,
  aufgeloesteUhsOptionen,
  istUnveraendert,
  platzWahlOptionen,
  uhsWahlOptionen,
  vorgewaehlterPlatz,
} from './uhsAufnahmeKern';

function uhs(teil: Partial<Uhs> & Pick<Uhs, 'id' | 'bezeichnung'>): Uhs {
  return { status: 'aktiv', storniert_at: null, typ: 'behandlungsplatz', ...teil } as Uhs;
}

function platz(teil: Partial<UhsPlatz> & Pick<UhsPlatz, 'id' | 'bezeichnung'>): UhsPlatz {
  return {
    uhs_id: 1,
    typ: 'bett',
    verfuegbarkeit: 'frei',
    reserviert_fuer_person_id: null,
    storniert_at: null,
    ...teil,
  } as UhsPlatz;
}

describe('uhsWahlOptionen', () => {
  it('zeigt aktive vor geplanten, geplante mit Marke, ohne aufgelöste und stornierte', () => {
    const optionen = uhsWahlOptionen([
      uhs({ id: 1, bezeichnung: 'BHP 10' }),
      uhs({ id: 2, bezeichnung: 'BHP 2', status: 'geplant' }),
      uhs({ id: 3, bezeichnung: 'BHP 9' }),
      uhs({ id: 4, bezeichnung: 'Alt', status: 'aufgeloest' }),
      uhs({ id: 5, bezeichnung: 'Weg', storniert_at: '2026-12-05 10:00:00' }),
    ]);
    expect(optionen.map((o) => [o.value, o.label, o.geplant])).toEqual([
      [3, 'BHP 9', false],
      [1, 'BHP 10', false],
      [2, 'BHP 2 · geplant', true],
    ]);
  });
});

describe('aufgeloesteUhsOptionen (LLH-2506)', () => {
  const liste = [
    uhs({ id: 1, bezeichnung: 'BHP 10', status: 'aufgeloest' }),
    uhs({ id: 2, bezeichnung: 'BHP 2', status: 'aufgeloest' }),
    uhs({ id: 3, bezeichnung: 'BHP 9' }),
    uhs({ id: 4, bezeichnung: 'Weg', status: 'aufgeloest', storniert_at: '2026-12-05 10:00:00' }),
  ];

  it('nennt beim Suchen die aufgelösten UHS gesperrt mit Grund, nach Namen', () => {
    expect(aufgeloesteUhsOptionen(liste, 'BHP')).toEqual([
      { value: -4, label: 'BHP 2 · aufgelöst', disabled: true },
      { value: -3, label: 'BHP 10 · aufgelöst', disabled: true },
    ]);
  });

  it('ohne Suche keine; Werte stoßen nie an „anlegen“ (−1) oder eine UHS', () => {
    expect(aufgeloesteUhsOptionen(liste, '  ')).toEqual([]);
    expect(
      aufgeloesteUhsOptionen([uhs({ id: 0, bezeichnung: 'X', status: 'aufgeloest' })], 'X'),
    ).toEqual([{ value: -2, label: 'X · aufgelöst', disabled: true }]);
  });
});

describe('platzWahlOptionen', () => {
  const plaetze = [
    platz({ id: 11, bezeichnung: 'Bett 2' }),
    platz({ id: 10, bezeichnung: 'Bett 1' }),
    platz({ id: 12, bezeichnung: 'Bett 3', verfuegbarkeit: 'aufbereitung' }),
    platz({
      id: 13,
      bezeichnung: 'Trage 1',
      verfuegbarkeit: 'reserviert',
      reserviert_fuer_person_id: 7,
    }),
    platz({
      id: 14,
      bezeichnung: 'Trage 2',
      verfuegbarkeit: 'reserviert',
      reserviert_fuer_person_id: 8,
    }),
    platz({ id: 15, bezeichnung: 'Bett 4', storniert_at: '2026-12-05 10:00:00' }),
    platz({ id: 16, bezeichnung: 'Bett 5', verfuegbarkeit: 'defekt' }),
  ];

  it('beginnt mit dem Wartebereich und sperrt nicht belegbare Plätze mit Grund', () => {
    const optionen = platzWahlOptionen({
      plaetze,
      belegt: new Set([11]),
      personId: 7,
      uhsId: 1,
      aktuell: null,
    });
    expect(optionen.map((o) => [o.value, o.label, o.disabled])).toEqual([
      [OHNE_PLATZ, 'Wartebereich (ohne Platz)', false],
      [10, 'Bett 1', false],
      [11, 'Bett 2 · belegt', true],
      [12, 'Bett 3 · in Aufbereitung', true],
      [16, 'Bett 5 · defekt', true],
      [13, 'Trage 1 · für diese Person reserviert', false],
      [14, 'Trage 2 · reserviert', true],
    ]);
  });

  it('nennt den Platz, auf dem die Person gerade liegt, als „derzeit hier“ und sperrt ihn', () => {
    const optionen = platzWahlOptionen({
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })],
      belegt: new Set([10]),
      personId: 7,
      uhsId: 1,
      aktuell: { uhsId: 1, platzId: 10 },
    });
    expect(optionen[1]).toMatchObject({
      value: 10,
      label: 'Bett 1 · derzeit hier',
      disabled: true,
    });
  });

  it('sperrt den Platz einer anderen UHS nicht nach dem aktuellen Platz der Person', () => {
    const optionen = platzWahlOptionen({
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', uhs_id: 2 })],
      belegt: new Set(),
      personId: 7,
      uhsId: 2,
      aktuell: { uhsId: 1, platzId: 10 },
    });
    expect(optionen[1]).toMatchObject({ value: 10, label: 'Bett 1', disabled: false });
  });

  it('nennt den Wartebereich „derzeit hier“, wenn die Person dort wartet, und lässt ihn wählbar', () => {
    const hier = platzWahlOptionen({
      plaetze: [],
      belegt: new Set(),
      personId: 7,
      uhsId: 1,
      aktuell: { uhsId: 1, platzId: null },
    });
    expect(hier[0]).toMatchObject({
      value: OHNE_PLATZ,
      label: 'Wartebereich (ohne Platz) · derzeit hier',
      disabled: false,
    });
    const anderswo = platzWahlOptionen({
      plaetze: [],
      belegt: new Set(),
      personId: 7,
      uhsId: 2,
      aktuell: { uhsId: 1, platzId: null },
    });
    expect(anderswo[0].label).toBe('Wartebereich (ohne Platz)');
  });
});

describe('vorgewaehlterPlatz', () => {
  it('wählt den für die Person reservierten Platz, sonst den Wartebereich', () => {
    expect(
      vorgewaehlterPlatz(
        [
          platz({
            id: 13,
            bezeichnung: 'Trage 1',
            verfuegbarkeit: 'reserviert',
            reserviert_fuer_person_id: 7,
          }),
        ],
        7,
      ),
    ).toBe(13);
    expect(vorgewaehlterPlatz([platz({ id: 10, bezeichnung: 'Bett 1' })], 7)).toBe(OHNE_PLATZ);
  });
});

describe('istUnveraendert', () => {
  it('erkennt dieselbe UHS mit demselben Platz, auch den Wartebereich', () => {
    expect(istUnveraendert({ uhsId: 1, platzId: null }, 1, OHNE_PLATZ)).toBe(true);
    expect(istUnveraendert({ uhsId: 1, platzId: 10 }, 1, 10)).toBe(true);
    expect(istUnveraendert({ uhsId: 1, platzId: 10 }, 1, OHNE_PLATZ)).toBe(false);
    expect(istUnveraendert({ uhsId: 1, platzId: null }, 2, OHNE_PLATZ)).toBe(false);
    expect(istUnveraendert(null, 1, OHNE_PLATZ)).toBe(false);
  });
});
