import { describe, expect, it } from 'vitest';
import { verschmelzeGehaltene, type KanalPosten } from './kanalBedienung';
import type { SprechgruppenTeilnehmer, SprechgruppenZeile } from './sprechgruppenplan';

/** Haltefolge der Kanalbelegung (LLH-2413): was nach „Aus … lösen“ wieder eingesetzt wird. */

const TEILNEHMER: SprechgruppenTeilnehmer = {
  art: 'einheit',
  key: 'eh-1',
  id: 1,
  name: '1. Zug',
  rufname: null,
  ziel: null,
};

const zeile = (id: number, teilnehmer: SprechgruppenTeilnehmer[]): SprechgruppenZeile => ({
  key: `sg-${id}`,
  id,
  bezeichnung: String(id),
  betriebsart: 'DMO',
  bedingung: 'DMO',
  hinweis: null,
  herkunft: 'einsatzlokal',
  teilnehmer: { art: 'vollstaendig', teilnehmer },
});

const posten = (z: SprechgruppenZeile): KanalPosten => ({ id: 1, zeile: z, t: TEILNEHMER, pos: 0 });

describe('verschmelzeGehaltene', () => {
  it('setzt die Zeile mit dem gehaltenen Teilnehmer wieder ein, solange die Sprechgruppe im Netz steht', () => {
    const z = zeile(505, [TEILNEHMER]);
    const ergebnis = verschmelzeGehaltene([], [posten(z)], new Set([505]));
    expect(ergebnis.map((r) => r.id)).toEqual([505]);
  });

  it('setzt die Zeile einer aus dem Netz entfernten Sprechgruppe nicht wieder ein', () => {
    const z = zeile(505, [TEILNEHMER]);
    expect(verschmelzeGehaltene([], [posten(z)], new Set())).toEqual([]);
  });

  it('ohne Netzangabe bleibt es beim Wiedereinsetzen', () => {
    const z = zeile(505, [TEILNEHMER]);
    expect(verschmelzeGehaltene([], [posten(z)])).toHaveLength(1);
  });
});
