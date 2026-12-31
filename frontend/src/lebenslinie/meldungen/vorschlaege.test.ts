import { describe, expect, it } from 'vitest';
import type { ReportSuggestion } from '../../api/types';
import { meldung, vorschlag } from './meldungFixture';
import {
  describeHerkunft,
  findVerbleib,
  findVorschlaege,
  groupByZugang,
  isAbgelaufen,
  toNeueMeldung,
  zeitVon,
} from './vorschlaege';

// Rechenregeln für ungeprüfte Eingänge. Was die Seite damit tut, prüft `VorschlagAkte.test.tsx`.

const V = vorschlag(1, {
  sent_at: '2026-01-01 10:00:00',
  received_at: '2026-01-01 10:01:00',
});
const HERKUNFT = {
  adapter: 'meshtastic',
  kennung: '!a1b2c3d1',
  name: 'Nord-1',
  signiert: false,
};
const uebernommen = { inhalt: 'Funktext 1', maschinen_herkunft: HERKUNFT };

describe('describeHerkunft', () => {
  it('nennt Weg, Absender und Signatur ohne Mittelpunkt, einen fremden Namen immer als Zitat', () => {
    expect(describeHerkunft(V.source)).toEqual({
      weg: 'Mesh',
      wer: 'Knoten „Nord-1“',
      kennung: '!a1b2c3d1',
      signatur: 'nicht signiert',
    });
    expect(
      describeHerkunft({ adapter: 'sms', sender_id: '0151', sender_name: ' ', signed: true }),
    ).toEqual({
      weg: 'sms',
      wer: 'Absender 0151',
      kennung: null,
      signatur: 'laut Quelle signiert',
    });
  });
  it('liest auch die Herkunft einer übernommenen Meldung', () => {
    expect(describeHerkunft(HERKUNFT)).toEqual(describeHerkunft(V.source));
  });
});

describe('zeitVon', () => {
  it('nimmt die Zeit der Quelle', () => expect(zeitVon(V)).toBe('2026-01-01 10:00:00'));
  it.each([
    ['ohne sie', undefined],
    ['wenn sie in der Zukunft liegt', '2026-01-01 10:20:00'],
    ['wenn sie über zwölf Stunden zurückliegt', '2025-12-31 21:00:00'],
  ])('nimmt die des Empfangs, %s', (_, sent_at) =>
    expect(zeitVon({ ...V, sent_at })).toBe('2026-01-01 10:01:00'),
  );
  it('lässt einer Uhr ein paar Minuten Vorlauf', () =>
    expect(zeitVon({ ...V, sent_at: '2026-01-01 10:04:00' })).toBe('2026-01-01 10:04:00'));
});

describe('isAbgelaufen', () => {
  it('zwölf Stunden nach dem Empfang', () => {
    expect(isAbgelaufen(V, new Date('2026-01-01T22:00:59Z'))).toBe(false);
    expect(isAbgelaufen(V, new Date('2026-01-01T22:01:00Z'))).toBe(true);
  });
});

describe('toNeueMeldung', () => {
  it('belegt vor wie das alte Formular', () => {
    expect(toNeueMeldung(V, null, 'cid')).toEqual({
      absender: 'Nord-1',
      inhalt: 'Funktext 1',
      meldeweg: 'funk',
      meldungsart: 'sonstige',
      prioritaet: 'normal',
      richtung: 'intern',
      ereigniszeit: '2026-01-01 10:00:00',
      bestaetigung_pflicht: false,
      client_id: 'cid',
    });
  });
  it('setzt die eigene Stelle als Empfänger ein, wenn eine eingestellt ist', () => {
    expect(toNeueMeldung(V, { von: 'EL', an: 'Florian EL' }, 'cid').empfaenger).toBe('Florian EL');
  });
});

describe('findVerbleib', () => {
  const at = { ereigniszeit: '2026-01-01 10:00:00' };
  it('erkennt die Meldung an Herkunft, Zeit und Wortlaut', () => {
    const m = meldung(9, { ...at, ...uebernommen });
    expect(findVerbleib(V, [meldung(1), m])).toEqual({ meldung: m, isSicher: true });
  });
  it('erkennt auch, was jemand nach dem Verfall als neue Meldung erfasste', () => {
    const m = meldung(9, { ...at, inhalt: 'Funktext 1', absender: 'Nord-1' });
    expect(findVerbleib(V, [m])).toEqual({ meldung: m, isSicher: true });
  });
  it.each([
    ['anderem Wortlaut', { ...at, ...uebernommen, inhalt: 'Funktext 1, berichtigt' }],
    ['anderer Zeit', { ...uebernommen, ereigniszeit: '2026-01-01 08:00:00' }],
  ])('sagt bei %s nur, dass sie es sein kann', (_, teil) => {
    expect(findVerbleib(V, [meldung(9, teil)])?.isSicher).toBe(false);
  });
  it('zieht die sichere der möglichen vor', () => {
    const moeglich = meldung(8, { ...uebernommen, ereigniszeit: '2026-01-01 08:00:00' });
    const sicher = meldung(9, { ...at, ...uebernommen });
    expect(findVerbleib(V, [moeglich, sicher])?.meldung.id).toBe(9);
  });
  it.each([
    [
      'einem anderen Knoten',
      { ...at, ...uebernommen, maschinen_herkunft: { ...HERKUNFT, kennung: '!ffff' } },
    ],
    [
      'derselben Quelle mit anderem Inhalt zu anderer Zeit',
      { ...uebernommen, inhalt: 'anders', ereigniszeit: '2026-01-01 08:00:00' },
    ],
  ])('hält eine Meldung von %s nicht dafür', (_, teil) => {
    expect(findVerbleib(V, [meldung(9, teil)])).toBeNull();
  });
});

describe('groupByZugang', () => {
  it('fasst zusammen, was von einem Zugang mindestens zweimal dasteht', () => {
    const sued = { id: 'z2', name: 'Süd' };
    const liste: ReportSuggestion[] = [
      vorschlag(1),
      vorschlag(2, { access: sued }),
      vorschlag(3),
      vorschlag(4, { access: undefined }),
      vorschlag(5, { access: undefined }),
    ];
    expect(
      groupByZugang(liste).map(({ zugang, vorschlaege }) => [
        zugang.name,
        ...vorschlaege.map((v) => v.id),
      ]),
    ).toEqual([['Brücke Nord', 1, 3]]);
  });
});

describe('findVorschlaege', () => {
  const liste = [vorschlag(1), vorschlag(2, { text: 'Öl auf der Straße' })];
  it.each([
    ['oel', [2]],
    ['öl straße', [2]],
    ['nord-1', [1]],
    ['mesh', [1, 2]],
    ['c3d2', [2]],
    ['c3', []],
    ['', [1, 2]],
  ])('sucht „%s“ in Wortlaut, Absender und Quelle', (text, ids) => {
    expect(findVorschlaege(liste, text).map((v) => v.id)).toEqual(ids);
  });
});
