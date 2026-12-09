import { describe, expect, it } from 'vitest';
import type { Einsatzabschnitt } from '../../api/types';
import { buildAbschnittGruppen, OHNE_ABSCHNITT, qualifikationenVon } from './personenGruppen';

const abschnitte = [
  { id: 2, name: 'Süd', ueber_abschnitt_id: null },
  { id: 1, name: 'Nord', ueber_abschnitt_id: null },
  { id: 3, name: 'Nord-Ost', ueber_abschnitt_id: 1 },
] as unknown as Einsatzabschnitt[];

const einheiten = [
  { id: 10, ueber_einheit_id: null, abschnitt_id: 1, abschnitt_name: 'Nord' },
  { id: 11, ueber_einheit_id: 10, abschnitt_id: null, abschnitt_name: null },
  { id: 12, ueber_einheit_id: null, abschnitt_id: null, abschnitt_name: null },
  { id: 13, ueber_einheit_id: null, abschnitt_id: 3, abschnitt_name: 'Nord-Ost' },
];

describe('buildAbschnittGruppen', () => {
  it('ordnet eine Person dem Abschnitt ihrer Einheit zu, auch geerbt', () => {
    const g = buildAbschnittGruppen(einheiten, abschnitte)!;
    expect(g.schluessel({ einheit_id: 10 })).toBe('abschnitt:1');
    expect(g.schluessel({ einheit_id: 11 })).toBe('abschnitt:1');
    expect(g.schluessel({ einheit_id: 13 })).toBe('abschnitt:3');
  });

  it('stellt ohne Einheit oder ohne Abschnitt in „ohne Abschnitt“ und diese Gruppe zuerst', () => {
    const g = buildAbschnittGruppen(einheiten, abschnitte)!;
    expect(g.schluessel({ einheit_id: null })).toBe(OHNE_ABSCHNITT);
    expect(g.schluessel({ einheit_id: 12 })).toBe(OHNE_ABSCHNITT);
    expect(g.reihenfolge[0]).toBe(OHNE_ABSCHNITT);
    expect(g.etikett(OHNE_ABSCHNITT, 1)).toBe('ohne Abschnitt');
  });

  it('folgt der Rangfolge der Abschnitte, Eltern vor Kindern', () => {
    const g = buildAbschnittGruppen(einheiten, abschnitte)!;
    expect(g.reihenfolge).toEqual([OHNE_ABSCHNITT, 'abschnitt:2', 'abschnitt:1', 'abschnitt:3']);
    expect(g.etikett('abschnitt:3', 1)).toBe('Nord-Ost');
  });

  it('nennt einen Abschnitt, den nur die Einheit kennt, mit deren Namen', () => {
    const g = buildAbschnittGruppen(einheiten, [])!;
    expect(g.etikett('abschnitt:1', 1)).toBe('Nord');
    expect(g.reihenfolge).toContain('abschnitt:3');
  });

  it('gruppiert ohne geladene Einheiten nicht', () => {
    expect(buildAbschnittGruppen(undefined, abschnitte)).toBeNull();
  });
});

describe('qualifikationenVon', () => {
  it('teilt die Qualifikationen am Komma', () => {
    expect(qualifikationenVon({ funktion: 'Sanitäter, Gruppenführer' })).toEqual([
      'Sanitäter',
      'Gruppenführer',
    ]);
  });

  it('liefert ohne Qualifikation nichts', () => {
    expect(qualifikationenVon({ funktion: null })).toEqual([]);
    expect(qualifikationenVon({ funktion: ' ' })).toEqual([]);
  });
});
