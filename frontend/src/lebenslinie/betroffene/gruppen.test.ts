import { describe, expect, it } from 'vitest';
import type { Person } from '../../api/types';
import { buildGruppen, getSichtungszahlen, type Gliederung } from './gruppen';
import { gesichtet, person } from './personFixture';

const uhsName = (id: number) => ({ 1: 'Turnhalle', 2: 'Aula' })[id];
const gruppen = (personen: readonly Person[], gliederung: Gliederung) =>
  buildGruppen(personen, gliederung, uhsName).map((g) =>
    [`${g.titel}:`, ...g.personen.map((p) => p.registrier_nr)].join(' '),
  );

describe('getSichtungszahlen', () => {
  it('nennt jede Kategorie in der Reihe, auch ohne jemanden', () => {
    expect(getSichtungszahlen([])).toEqual({
      nichtGesichtet: 0,
      kategorien: ['sk1', 'sk2', 'sk3', 'sk4', 'tot', 'unverletzt'].map((kategorie) => ({
        kategorie,
        zahl: 0,
      })),
    });
  });

  it('zählt als „nicht gesichtet“ nur, wer angetroffen ist', () => {
    const zahlen = getSichtungszahlen([
      person(1),
      person(2, { status: 'erfasst' }),
      person(3, { status: 'vermisst' }),
      person(4, { status: 'abgemeldet' }),
      person(5, { storniert_at: '2026-12-31 18:10:00' }),
      person(6, gesichtet('sk1')),
    ]);
    expect(zahlen.nichtGesichtet).toBe(2);
    expect(zahlen.kategorien[0]).toEqual({ kategorie: 'sk1', zahl: 1 });
  });

  it('zählt auch gesichtet nur, wer angetroffen ist', () => {
    const { kategorien } = getSichtungszahlen([
      person(1, { ...gesichtet('sk2'), status: 'abgemeldet' }),
      person(2, { ...gesichtet('sk2'), storniert_at: '2026-12-31 18:10:00' }),
      person(3, { ...gesichtet('sk2'), status: 'vermisst' }),
    ]);
    expect(kategorien.every((k) => k.zahl === 0)).toBe(true);
  });

  it('nennt eine unbekannte Kategorie mit ihrem Wort, nie als „nicht gesichtet“', () => {
    const zahlen = getSichtungszahlen([person(1, gesichtet('sk5')), person(2, gesichtet('sk5'))]);
    expect(zahlen.nichtGesichtet).toBe(0);
    expect(zahlen.kategorien.slice(-1)[0]).toEqual({ kategorie: 'sk5', zahl: 2 });
    expect(zahlen.kategorien).toHaveLength(7);
  });
});

describe('buildGruppen nach Sichtung', () => {
  it('stellt nicht Gesichtete voran, dann die Reihe, danach wer nicht angetroffen ist', () => {
    expect(
      gruppen(
        [
          person(1, { status: 'abgemeldet' }),
          person(2, { status: 'vermisst' }),
          person(3, gesichtet('sk5')),
          person(4, gesichtet('unverletzt')),
          person(5, gesichtet('tot')),
          person(6, gesichtet('sk4')),
          person(7, gesichtet('sk3')),
          person(8, gesichtet('sk2')),
          person(9, gesichtet('sk1')),
          person(10),
        ],
        'sichtung',
      ),
    ).toEqual([
      'Nicht gesichtet: 10',
      'SK I, akut: 9',
      'SK II, schwer: 8',
      'SK III, leicht: 7',
      'SK IV, abwartend: 6',
      'Tot: 5',
      'Unverletzt: 4',
      'Sichtung „sk5“: 3',
      'Vermisst: 2',
      'Abgemeldet: 1',
    ]);
  });

  it('stellt innen die älteste Sichtung zuerst, ohne Sichtung die früheste Aufnahme', () => {
    expect(
      gruppen(
        [
          person(1, gesichtet('sk1', '18:30')),
          person(2, gesichtet('sk1', '18:10')),
          person(4, gesichtet('sk1', '18:10')),
          person(3, gesichtet('sk1', '18:10')),
          person(5, { erfasst_at: '2026-12-31 19:00:00' }),
          person(6, { erfasst_at: '2026-12-31 17:00:00' }),
        ],
        'sichtung',
      ),
    ).toEqual(['Nicht gesichtet: 6 5', 'SK I, akut: 2 3 4 1']);
  });

  it('lässt Stornierte weg', () => {
    expect(gruppen([person(1, { storniert_at: '2026-12-31 18:10:00' })], 'sichtung')).toEqual([]);
  });
});

describe('buildGruppen nach Ort', () => {
  it('stellt Verbleib offen voran, dann die Hilfsstellen, dann den Verbleib', () => {
    expect(
      gruppen(
        [
          person(1, { status: 'vermisst' }),
          person(2, { aktuelle_verbleib_art: 'transport' }),
          person(3, { aktuelle_uhs_id: 1 }),
          person(4, { aktuelle_uhs_id: 2 }),
          person(5),
          person(6, { aktuelle_verbleib_art: 'transport', versorgung: 'unterwegs' }),
        ],
        'ort',
      ),
    ).toEqual([
      'Verbleib offen: 5',
      'Aula: 4',
      'Turnhalle: 3',
      'Unterwegs: 6',
      'Transport: 2',
      'Vermisst: 1',
    ]);
  });

  it('nennt Hilfsstellen ohne bekannten Namen zusammen „Hilfsstelle“', () => {
    expect(
      gruppen([person(1, { aktuelle_uhs_id: 8 }), person(2, { aktuelle_uhs_id: 9 })], 'ort'),
    ).toEqual(['Hilfsstelle: 1 2']);
  });

  it('stellt innen die Dringendsten zuerst', () => {
    expect(
      gruppen([person(1, gesichtet('sk3')), person(2, gesichtet('sk1')), person(3)], 'ort'),
    ).toEqual(['Verbleib offen: 3 2 1']);
  });
});

describe('buildGruppen ohne Gliederung', () => {
  it('nennt alle in der Folge ihrer Nummern', () => {
    expect(gruppen([person(3, gesichtet('sk1')), person(1), person(2)], 'ohne')).toEqual([
      'Betroffene: 1 2 3',
    ]);
    expect(gruppen([], 'ohne')).toEqual([]);
  });
});
