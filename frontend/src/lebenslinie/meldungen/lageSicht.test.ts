import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import type { LageMeldung } from '../../api/types';
import { LAGE_GESEHEN_MAX } from '../../api/meldungen';
import { LEERER_FILTER, type LageFilter } from '../../lagemeldungen/zeitachse';
import { alsZeitpunkt } from '../../anzeige/zeitEingabe';
import {
  buildLageGruppen,
  describeLageFilter,
  describeLageKonflikt,
  filterLage,
  findLage,
  findNachtraege,
  getNaechsteEinzuarbeiten,
  getNachtragVon,
  toEinarbeiten,
} from './lageSicht';
import { meldung } from './meldungFixture';
import { EINGEARBEITET, lageVon } from './meldungenUmgebung';

const lage = (id: number, teil: Partial<LageMeldung> = {}) =>
  lageVon(meldung(id, { ereigniszeit: `2026-01-01 10:0${id}:00` }), teil);
const filter = (teil: Partial<LageFilter>): LageFilter => ({ ...LEERER_FILTER, ...teil });
const ids = (liste: readonly LageMeldung[]) => liste.map((l) => l.meldung_id);

const LB = { von: '2026-01-01 10:03:00', abgehaltenAt: '2026-01-01 10:03:42' };
const BEZUG = {
  jetzt: dayjs.utc('2026-01-01T12:00:00Z'),
  zone: 'UTC',
  letzteLb: LB.von,
  darstellung: 'taktisch' as const,
};

describe('Gruppen', () => {
  it('stellt, was noch einzuarbeiten ist, voran: das Älteste zuerst, Eingearbeitetes das Neueste', () => {
    const gruppen = buildLageGruppen([
      lage(3),
      lage(1),
      lage(2, EINGEARBEITET),
      lage(4, EINGEARBEITET),
    ]);
    expect(gruppen.map((g) => [g.titel, ids(g.eintraege)])).toEqual([
      ['Noch einarbeiten', [1, 3]],
      ['In der Lage', [4, 2]],
    ]);
  });

  it('lässt eine leere Gruppe weg', () => {
    expect(buildLageGruppen([lage(1, EINGEARBEITET)]).map((g) => g.key)).toEqual(['eingearbeitet']);
    expect(buildLageGruppen([])).toEqual([]);
  });

  it('nennt als nächste die oberste, die noch offen ist, nie die eben offene', () => {
    const gruppen = buildLageGruppen([lage(1), lage(2), lage(3, EINGEARBEITET)]);
    expect(getNaechsteEinzuarbeiten(gruppen, 1)).toBe(2);
    expect(getNaechsteEinzuarbeiten(gruppen, 2)).toBe(1);
    expect(getNaechsteEinzuarbeiten(buildLageGruppen([lage(1), lage(3, EINGEARBEITET)]), 1)).toBe(
      null,
    );
  });
});

describe('Was „Bis hier eingearbeitet“ schickt', () => {
  it('nur die offenen aus dem, was dasteht, in ihrer Folge', () => {
    const gruppen = buildLageGruppen([lage(3), lage(1), lage(2, EINGEARBEITET)]);
    expect(toEinarbeiten(gruppen)).toEqual({ ids: [1, 3], uebrig: 0 });
  });

  it('höchstens so viele, wie der Server nimmt, die obersten; der Rest bleibt', () => {
    const viele = Array.from({ length: LAGE_GESEHEN_MAX + 3 }, (_, i) =>
      lageVon(meldung(i + 1, { ereigniszeit: '2026-01-01 10:00:00' })),
    );
    const { ids: kennungen, uebrig } = toEinarbeiten(buildLageGruppen(viele));
    expect(kennungen).toEqual(ids(viele).slice(0, LAGE_GESEHEN_MAX));
    expect(uebrig).toBe(3);
  });
});

describe('Eingrenzen und Suchen', () => {
  const alle = [
    lage(1, { ort: 'Mühlbachweg' }),
    lage(2, { lat: 50, lon: 7, meldungsart: 'anfrage' }),
    lage(3, { is_von_geraet: true, richtung: 'extern' }),
  ];

  it.each([
    [{ von: '2026-01-01 10:02:00' }, [2, 3]],
    [{ bis: '2026-01-01 10:02:00' }, [1, 2]],
    [{ ort: 'mit' }, [2]],
    [{ ort: 'ohne' }, [1, 3]],
    [{ herkunft: 'geraet' }, [3]],
    [{ herkunft: 'uebernommen' }, [2]],
  ] as const)('%o', (teil, erwartet) => {
    expect(ids(filterLage(alle, filter(teil), 'alle'))).toEqual(erwartet);
  });

  it('hält auch die Richtung aus dem Link', () => {
    expect(ids(filterLage(alle, LEERER_FILTER, 'extern'))).toEqual([3]);
  });

  it.each([
    ['mühlbach', [1]],
    ['trupp 2', [2]],
    ['Nr. 103', [3]],
    ['wortlaut', [1, 2, 3]],
    ['', [1, 2, 3]],
  ])('sucht in Text, Ort, Absender und Nummer: „%s“', (text, erwartet) => {
    expect(ids(findLage(alle, text))).toEqual(erwartet);
  });

  it('sagt, was gilt und wie viele es trifft', () => {
    expect(describeLageFilter(LEERER_FILTER, 'alle', BEZUG, 3, 3)).toBeNull();
    const seitLb = filter({ von: LB.von });
    expect(describeLageFilter(seitLb, 'alle', BEZUG, 2, 12)).toBe(
      '2 von 12, seit der Lagebesprechung um 1003',
    );
    expect(describeLageFilter(filter({ von: '2026-01-01 00:00:00' }), 'alle', BEZUG, 2, 12)).toBe(
      '2 von 12, heute',
    );
    expect(
      describeLageFilter(
        filter({ von: '2026-01-01 08:00:00', bis: '2026-01-01 09:30:00', ort: 'mit' }),
        'extern',
        BEZUG,
        null,
        null,
      ),
    ).toBe('— von —, 0800 bis 0930, mit Punkt auf der Karte, nur von außen');
    expect(
      describeLageFilter(filter({ ort: 'ohne', herkunft: 'geraet' }), 'alle', BEZUG, 1, 2),
    ).toBe('1 von 2, ohne Punkt auf der Karte, von einem Gerät');
    expect(describeLageFilter(filter({ herkunft: 'uebernommen' }), 'alle', BEZUG, 1, 2)).toBe(
      '1 von 2, aus anderen Meldungen',
    );
  });
});

describe('Nachträge', () => {
  const spaet = { erstellt_at: '2026-01-01 10:30:00' };
  const alle = [lage(1, spaet), lage(2, { erstellt_at: '2026-01-01 10:02:30' }), lage(4, spaet)];

  it('sind, was davor geschah und erst danach in die Lage kam', () => {
    expect(ids(findNachtraege(alle, filter({ von: LB.von }), 'alle', LB))).toEqual([1]);
  });

  it('gibt es nur unter „seit der Lagebesprechung“', () => {
    for (const f of [
      LEERER_FILTER,
      filter({ von: '2026-01-01 10:02:59' }),
      filter({ von: LB.von, bis: '2026-01-01 11:00:00' }),
    ])
      expect(findNachtraege(alle, f, 'alle', LB)).toEqual([]);
    expect(
      findNachtraege(alle, filter({ von: LB.von }), 'alle', { von: null, abgehaltenAt: null }),
    ).toEqual([]);
  });

  it('halten sich an die übrigen Filter', () => {
    const f = filter({ von: LB.von, ort: 'mit' });
    expect(findNachtraege(alle, f, 'alle', LB)).toEqual([]);
    expect(findNachtraege(alle, filter({ von: LB.von }), 'extern', LB)).toEqual([]);
  });

  it('führen den Zeitraum auf die volle Minute des frühesten', () => {
    const von = getNachtragVon([
      lage(1, { ereigniszeit: '2026-01-01 08:10:35' }),
      lage(2, { ereigniszeit: '2026-01-01 09:00:00' }),
    ]);
    expect(alsZeitpunkt(von)!.toISOString()).toBe('2026-01-01T08:10:00.000Z');
  });
});

describe('Konflikt beim Ändern', () => {
  const GESEHEN = { text: 'Deich hält', ort: 'Deich Nord', lat: null, lon: null };

  it.each([
    [{ text: 'Deich bricht' }, { lage_text: 'neu' }, 'Deich bricht'],
    [{ ort: 'Deich Süd' }, { lage_ort: 'neu' }, 'Ort Deich Süd'],
    [{ ort: null, lat: 50, lon: 7 }, { lat: 1, lon: 1 }, 'Ort nur als Punkt'],
    [{ ort: null }, { lage_ort: 'neu' }, 'ohne Ort'],
  ])('nennt den fremden Stand: %o', (fremd, patch, text) => {
    expect(describeLageKonflikt(GESEHEN, { ...GESEHEN, ...fremd }, patch)).toBe(text);
  });

  it('ist keiner, wenn jemand anders etwas anderes geändert hat', () => {
    const fremd = { ...GESEHEN, ort: 'Deich Süd' };
    expect(describeLageKonflikt(GESEHEN, fremd, { lage_text: 'neu' })).toBeNull();
    const fremderText = { ...GESEHEN, text: 'Deich bricht' };
    expect(describeLageKonflikt(GESEHEN, fremderText, { lage_ort: 'neu' })).toBeNull();
    expect(describeLageKonflikt(GESEHEN, { ...GESEHEN }, { lage_ort: 'neu' })).toBeNull();
    expect(
      describeLageKonflikt({ text: 'a' }, { text: 'a', ort: null, lat: null }, { lat: 1, lon: 1 }),
    ).toBeNull();
  });
});
