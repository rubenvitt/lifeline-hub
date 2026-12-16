import { describe, expect, it } from 'vitest';
import type { FernmeldeFassung } from '../api/types';
import {
  fassungStatus,
  geltendeFassung,
  geltendFuerSicht,
  naechsteNummer,
  vergleichsFassung,
} from './fassungStand';

function fassung(
  nummer: number,
  gueltig_ab: string,
  ausschnitt: string | null = null,
): FernmeldeFassung {
  return {
    id: nummer,
    einsatz_id: 7,
    nummer,
    gueltig_ab,
    plaene: ['kommunikationsplan'],
    ausschnitt,
    ausschnitt_name: ausschnitt ? 'EA 1 Sanitätsdienst' : null,
    seit_nummer: null,
    aenderungen: [],
    luecken: 0,
    stand_at: gueltig_ab,
    schema_version: 1,
    erstellt_von: 1,
    erstellt_at: gueltig_ab,
  };
}

const JETZT = Date.parse('2026-12-15T12:00:00Z');

describe('fassungStatus', () => {
  it('je Ausschnitt gilt die höchste erreichte Nummer, eine spätere kommt, ältere sind abgelöst', () => {
    const liste = [
      fassung(1, '2026-12-15 08:00:00'),
      fassung(2, '2026-12-15 10:00:00', 'ab-4'),
      fassung(3, '2026-12-15 11:00:00'),
      fassung(4, '2026-12-16 06:00:00'),
    ];
    const s = fassungStatus(liste, JETZT);
    expect([...s.entries()]).toEqual([
      [1, 'abgeloest'],
      [2, 'gilt'],
      [3, 'gilt'],
      [4, 'kommt'],
    ]);
    expect(geltendeFassung(liste, null, JETZT)?.nummer).toBe(3);
    expect(geltendeFassung(liste, 'ab-4', JETZT)?.nummer).toBe(2);
    expect(geltendeFassung(liste, 'ab-5', JETZT)).toBeNull();
  });

  it('eine höhere Nummer mit früherem „gültig ab“ löst eine spätere niedrigere ab', () => {
    const liste = [fassung(1, '2026-12-16 06:00:00'), fassung(2, '2026-12-15 09:00:00')];
    expect([...fassungStatus(liste, JETZT).entries()]).toEqual([
      [1, 'abgeloest'],
      [2, 'gilt'],
    ]);
  });
});

describe('vergleichsFassung', () => {
  const liste = [
    fassung(1, '2026-12-15 08:00:00'),
    fassung(2, '2026-12-15 09:00:00', 'ab-4'),
    fassung(3, '2026-12-15 10:00:00'),
  ];

  it('vergleicht mit der letzten desselben Ausschnitts', () => {
    expect(vergleichsFassung(liste, 'ab-4')?.nummer).toBe(2);
    expect(vergleichsFassung(liste, null)?.nummer).toBe(3);
  });

  it('ohne eigene mit der letzten Gesamtfassung, ohne jede mit keiner', () => {
    expect(vergleichsFassung(liste, 'ab-9')?.nummer).toBe(3);
    expect(vergleichsFassung([fassung(1, '2026-12-15 08:00:00', 'ab-4')], 'ab-9')).toBeNull();
    expect(vergleichsFassung([], null)).toBeNull();
  });
});

describe('naechsteNummer', () => {
  it('zählt je Einsatz weiter', () => {
    expect(naechsteNummer([])).toBe(1);
    expect(naechsteNummer([fassung(3, '2026-12-15 08:00:00'), fassung(1, 'x')])).toBe(4);
  });
});

describe('geltendFuerSicht', () => {
  it('ein Abschnitt nimmt die neuere von eigener und Gesamtfassung', () => {
    const liste = [
      fassung(1, '2026-12-15 08:00:00'),
      fassung(2, '2026-12-15 10:00:00', 'ab-4'),
      fassung(3, '2026-12-15 11:00:00'),
      fassung(4, '2026-12-15 11:30:00', 'ab-5'),
    ];
    expect(geltendFuerSicht(liste, null, JETZT)?.nummer).toBe(3);
    expect(geltendFuerSicht(liste, 'ab-4', JETZT)?.nummer).toBe(3);
    expect(geltendFuerSicht(liste, 'ab-5', JETZT)?.nummer).toBe(4);
    expect(geltendFuerSicht(liste, 'ab-6', JETZT)?.nummer).toBe(3);
    expect(geltendFuerSicht([fassung(2, '2026-12-15 10:00:00', 'ab-4')], 'ab-6', JETZT)).toBeNull();
  });
});
