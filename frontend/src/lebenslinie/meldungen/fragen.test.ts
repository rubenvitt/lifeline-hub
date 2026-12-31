import { describe, expect, it } from 'vitest';
import type { Meldung } from '../../api/types';
import {
  buildFragen,
  eingrenzungText,
  filterMeldungen,
  findMeldungen,
  passtZurFrage,
} from './fragen';
import { buildGruppen } from './gruppen';
import { erledigt, IN_ARBEIT, meldung, MIT_AUFTRAG, SOFORT } from './meldungFixture';

const ids = (liste: readonly Meldung[]) => liste.map((m) => m.id);
const OFFENE = [
  meldung(1, SOFORT),
  meldung(2, { lagerelevant: true }),
  meldung(3, { status: 'gesichtet' }),
  meldung(4, { status: 'in_bearbeitung' }),
  meldung(5, { ...IN_ARBEIT, lagerelevant: true }),
];

describe('passtZurFrage', () => {
  it.each([
    ['neu', [1, 2]],
    ['ohne_bearbeiter', [3, 4]],
    ['in_arbeit', [5]],
    ['erledigt', []],
    [null, [1, 2, 3, 4, 5]],
  ] as const)('%s', (frage, erwartet) => {
    expect(ids(OFFENE.filter((m) => passtZurFrage(frage, m)))).toEqual(erwartet);
  });

  it('sagt zu einer Meldung mit Auftrag dasselbe wie die Gruppe und die Zahl', () => {
    const geltend = meldung(1, MIT_AUFTRAG);
    const aufgehoben = meldung(2, { ...MIT_AUFTRAG, is_auftrag_aufgehoben: true });
    const liste = [geltend, aufgehoben];
    expect(ids(liste.filter((m) => passtZurFrage('in_arbeit', m)))).toEqual([1]);
    expect(ids(liste.filter((m) => passtZurFrage('ohne_bearbeiter', m)))).toEqual([2]);
    expect(buildGruppen(liste, new Date()).map((g) => [g.key, ids(g.meldungen)])).toEqual([
      ['gelesen', [2]],
      ['arbeit', [1]],
    ]);
    const zahl = Object.fromEntries(
      buildFragen({ offene: liste, lage: { zahl: 0 }, erledigt: { zahl: 0 } }).map((f) => [
        f.key,
        f.zahl,
      ]),
    );
    expect(zahl).toMatchObject({ in_arbeit: 1, ohne_bearbeiter: 1 });
  });

  it('nimmt Erledigtes nur unter „erledigt“ und ohne Frage', () => {
    const fertig = meldung(9, { ...erledigt('11:00'), lagerelevant: true });
    expect(
      (['neu', 'ohne_bearbeiter', 'in_arbeit', 'erledigt', null] as const).filter((f) =>
        passtZurFrage(f, fertig),
      ),
    ).toEqual(['erledigt', null]);
  });
});

describe('buildFragen', () => {
  const zahlen = (f: ReturnType<typeof buildFragen>) => f.map((x) => `${x.text} ${x.zahl ?? '—'}`);

  it('zählt die offenen und nimmt „Lage“ und „erledigt“, wie sie kommen', () => {
    expect(
      zahlen(buildFragen({ offene: OFFENE, lage: { zahl: 12 }, erledigt: { zahl: 340 } })),
    ).toEqual(['neu 2', 'ohne Bearbeiter 2', 'in Arbeit 1', 'Lage 12', 'erledigt 340']);
  });

  it('zeigt eine Zahl, die niemand kennt, nie als 0', () => {
    const laden = buildFragen({ offene: 'laden', lage: 'laden', erledigt: 'laden' });
    expect(laden.map((f) => [f.zahl, f.laedt])).toEqual(Array(5).fill([null, true]));
    const fehlt = buildFragen({ offene: 'fehler', lage: 'fehler', erledigt: { zahl: 3 } });
    expect(fehlt.map((f) => f.gesperrt ?? f.zahl)).toEqual([...Array(4).fill('nicht geladen'), 3]);
    const abgelehnt = buildFragen({ offene: [], lage: 'gesperrt', erledigt: 'gesperrt' });
    for (const i of [3, 4])
      expect(abgelehnt[i]).toMatchObject({ zahl: null, gesperrt: 'keine Freigabe' });
  });

  it('sperrt eine Frage, deren Seite nicht freigegeben ist', () => {
    const fragen = buildFragen({
      offene: OFFENE,
      lage: { zahl: 2 },
      erledigt: { zahl: 3 },
      gesperrt: (f) => (f === 'lage' ? 'keine Freigabe' : undefined),
    });
    expect(fragen.filter((f) => f.gesperrt).map((f) => [f.key, f.zahl])).toEqual([['lage', null]]);
  });
});

describe('Eingrenzung aus einem Link', () => {
  it('behält, was `?nur=` und `?richtung=` meinen', () => {
    const liste = [
      meldung(1, SOFORT),
      meldung(2, { prioritaet: 'dringend', richtung: 'extern' }),
      meldung(3, { bestaetigung_pflicht: true, ist_ueberfaellig: true }),
      meldung(4, { status: 'gesichtet', richtung: 'extern' }),
    ];
    const treffer = (nur?: Parameters<typeof filterMeldungen>[1]['nur'], richtung = 'alle') =>
      ids(filterMeldungen(liste, { nur, richtung: richtung as 'alle' }));
    expect(treffer('sofort')).toEqual([1]);
    expect(treffer('dringend')).toEqual([2]);
    expect(treffer('bestaetigung')).toEqual([3]);
    expect(treffer('unbearbeitet')).toEqual([1, 2, 3]);
    expect(treffer(undefined, 'extern')).toEqual([2, 4]);
    expect(treffer('dringend', 'intern')).toEqual([]);
  });

  it('nennt sie als Satz', () => {
    expect(eingrenzungText({ nur: 'dringend', richtung: 'alle' }, 3, 13)).toBe(
      '3 von 13, nur ungelesene dringende',
    );
    expect(eingrenzungText({ nur: 'sofort', richtung: 'extern' }, 1, null)).toBe(
      '1 von —, nur unbestätigte Sofortmeldungen, nur von außen',
    );
    expect(eingrenzungText({ richtung: 'alle' }, 3, 13)).toBeNull();
    expect(eingrenzungText({ nur: 'dringend', richtung: 'alle' }, null, 13)).toMatch(/^— von 13,/);
  });
});

describe('findMeldungen', () => {
  const liste = [
    meldung(1, { absender: 'Zugführer Süd', inhalt: 'Keller läuft voll', lfd_nr: 40 }),
    meldung(2, { absender: 'Trupp 40', inhalt: 'Pumpe steht', lfd_nr: 7 }),
    meldung(3, { absender: 'Leitstelle', inhalt: 'Straße gesperrt', lfd_nr: 140 }),
  ];
  it.each([
    ['', [1, 2, 3]],
    ['  ', [1, 2, 3]],
    ['sued', [1]],
    ['STRASSE', [3]],
    ['trupp pumpe', [2]],
    ['trupp keller', []],
    ['40', [1, 2]],
    ['Nr. 40', [1]],
    ['140', [3]],
  ])('„%s“', (text, erwartet) => {
    expect(ids(findMeldungen(liste, text))).toEqual(erwartet);
  });
});
