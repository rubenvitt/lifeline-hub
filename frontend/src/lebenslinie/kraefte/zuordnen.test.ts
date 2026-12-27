import { describe, expect, it } from 'vitest';
import type { EinsatzFahrzeug, EinsatzPersonal, Fahrzeug, Personal } from '../../api/types';
import { namenAus } from '../../kraefte/tafel/umgliedernKern';
import { einheit, person } from './kraefteFixture';
import { buildKraefte, findKraefte, folgeText, neueKraefte, type KraefteQuellen } from './zuordnen';

const EINHEITEN = [einheit(1, 'San-Zug', 10, { fuehrer_id: 1 }), einheit(2, 'Betreuung', 11)];
const fz = (id: number, funkrufname: string, einheit_id: number | null, teil = {}) =>
  ({ id, funkrufname, einheit_id, fahrzeug_id: null, ...teil }) as unknown as EinsatzFahrzeug;
const leute = (id: number, einheit_id: number | null, teil: Partial<EinsatzPersonal> = {}) => ({
  ...person(id, einheit_id),
  ...teil,
});
const FAHRZEUGE = [fz(20, 'Rotkreuz 83-1', 1), fz(21, 'Rotkreuz 83-2', null)];
const quellen = (teil: Partial<KraefteQuellen> = {}): KraefteQuellen => ({
  einheitId: 2,
  personal: [],
  fahrzeuge: [],
  stammPersonal: [],
  stammFahrzeuge: [],
  vergeben: { personal: new Set(), fahrzeuge: new Set() },
  namen: namenAus(EINHEITEN, FAHRZEUGE, []),
  ...teil,
});
const stammPerson = (id: number, name: string, labels: string[] = [], teil = {}) =>
  ({
    id,
    name,
    dienststatus: 'in_dienst',
    ist_demo: false,
    qualifikationen: labels.map((label, i) => ({ id: i + 1, label })),
    ...teil,
  }) as unknown as Personal;

describe('buildKraefte', () => {
  it('ordnet: nicht eingeteilt, aus dem Stamm, dann bei anderer Einheit', () => {
    const kraefte = buildKraefte(
      quellen({
        personal: [leute(1, 1), leute(2, null), leute(3, 2)],
        fahrzeuge: FAHRZEUGE,
        stammPersonal: [stammPerson(50, 'Zoe Stamm')],
        stammFahrzeuge: [
          { id: 60, funkrufname: 'Akkon 1', dienststatus: 'in_dienst' } as unknown as Fahrzeug,
        ],
      }),
    );
    expect(kraefte.map((k) => [k.herkunft, k.name])).toEqual([
      ['frei', 'Person 2'],
      ['frei', 'Rotkreuz 83-2'],
      ['stamm', 'Akkon 1'],
      ['stamm', 'Zoe Stamm'],
      ['andere', 'Person 1'],
      ['andere', 'Rotkreuz 83-1'],
    ]);
  });

  it('nennt bei einer Person, was sie kann, und wo sie ist', () => {
    const [p] = buildKraefte(
      quellen({
        personal: [leute(1, 1, { personal_id: 50, einsatzfunktion: 'Melder' })],
        stammPersonal: [stammPerson(50, 'Person 1', ['Notarzt'])],
      }),
    );
    expect(p.neben).toBe('Melder, Notarzt, San-Zug');
  });

  it('lässt weg, wer schon im Einsatz, entlassen oder außer Dienst ist', () => {
    const kraefte = buildKraefte(
      quellen({
        personal: [
          leute(1, null, { personal_id: 50 }),
          leute(4, null, { beendet_at: '2026-01-01 10:00:00' }),
        ],
        stammPersonal: [
          stammPerson(50, 'Person 1'),
          stammPerson(51, 'Entlassen'),
          stammPerson(52, 'Weg', [], { dienststatus: 'ausser_dienst' }),
        ],
        vergeben: { personal: new Set([51]), fahrzeuge: new Set() },
      }),
    );
    expect(kraefte.map((k) => k.name)).toEqual(['Person 1']);
  });

  it('stellt Demo-Daten hinter die echten und nennt sie so', () => {
    const kraefte = buildKraefte(
      quellen({
        stammPersonal: [stammPerson(1, 'Anna', [], { ist_demo: true }), stammPerson(2, 'Bea')],
      }),
    );
    expect(kraefte.map((k) => [k.name, k.neben])).toEqual([
      ['Bea', ''],
      ['Anna', 'Demo'],
    ]);
  });
});

describe('findKraefte', () => {
  const kraefte = buildKraefte(
    quellen({
      stammPersonal: [stammPerson(1, 'Jörg Muster', ['Notarzt']), stammPerson(2, 'Bea Bach')],
    }),
  );
  it('findet auch über die Qualifikation, ohne Umlaut und in jeder Folge der Worte', () => {
    expect(findKraefte(kraefte, 'notarzt').map((k) => k.name)).toEqual(['Jörg Muster']);
    expect(findKraefte(kraefte, 'muster joerg').map((k) => k.name)).toEqual(['Jörg Muster']);
    expect(findKraefte(kraefte, '  ')).toHaveLength(2);
  });
});

describe('neueKraefte', () => {
  it('bietet an, was es noch nicht gibt', () => {
    expect(neueKraefte([], ' Meier ', { person: true, fahrzeug: true }).map((k) => k.name)).toEqual(
      ['Meier', 'Meier'],
    );
    expect(neueKraefte([], '', { person: true, fahrzeug: true })).toEqual([]);
  });
  it('bietet niemanden an, der schon dasteht', () => {
    const da = buildKraefte(quellen({ personal: [leute(5, null)] }));
    expect(neueKraefte(da, 'person 5', { person: true, fahrzeug: false })).toEqual([]);
  });
});

describe('folgeText', () => {
  const alle = quellen({
    personal: [leute(1, 1, { fahrzeug_id: 20 }), leute(2, null), leute(3, 1, { fahrzeug_id: 20 })],
    fahrzeuge: FAHRZEUGE,
  });
  const text = (name: string) =>
    folgeText(
      buildKraefte(alle).find((k) => k.name === name)!,
      alle,
    );
  it('nennt, wen es wo wegnimmt', () => {
    expect(text('Person 1')).toBe(
      'Kommt von San-Zug, Rotkreuz 83-1. Die Führung von San-Zug endet. Lässt sich nicht zurücknehmen.',
    );
    expect(text('Rotkreuz 83-1')).toBe(
      'Kommt von San-Zug, mit Person 3. Person 1 führt San-Zug und bleibt dort.',
    );
  });
  it('sagt bei Freien nichts', () => {
    expect(text('Person 2')).toBeUndefined();
  });
});
