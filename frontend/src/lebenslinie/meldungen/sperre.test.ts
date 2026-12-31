import { describe, expect, it } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import { rechteFuer } from '../../test/rechte';
import { meldung, PFLICHT_OFFEN } from './meldungFixture';
import { getSperre } from './sperre';

const einsatz = (teil: Partial<EinsatzAnzeige> = {}) =>
  ({
    id: 7,
    status: 'aktiv',
    meine_rechte: rechteFuer('einsatzleitung'),
    ...teil,
  }) as EinsatzAnzeige;

describe('getSperre', () => {
  it('sperrt nichts mit Recht und Netz', () => {
    expect(getSperre(einsatz(), false, meldung(1))).toBeNull();
  });

  it('nennt ohne Netz den Grund und, wie der Empfang trotzdem bestätigt wird', () => {
    expect(getSperre(einsatz(), true, meldung(1))).toBe('Ohne Verbindung nicht änderbar.');
    expect(getSperre(einsatz(), true, meldung(1, PFLICHT_OFFEN))).toBe(
      'Ohne Netz nicht möglich. Empfang bitte über Funk bestätigen.',
    );
  });

  it('sagt der Mitarbeit, was sie darf', () => {
    const mitarbeit = einsatz({ meine_rechte: ['module:meldungen:record'] });
    expect(getSperre(mitarbeit, false, meldung(1))).toBe(
      'Meldungen erfassen und eigene berichtigen geht, bearbeiten nicht.',
    );
  });

  it.each([
    ['ohne Recht', { meine_rechte: [] }, /^Nur lesen, ohne .*Meldungen/],
    ['am Spiegel', { spiegel: { gegenstelle: 'ELW 2' } }, /^Nur lesen, Spiegel von ELW 2/],
    ['nach dem Ende', { status: 'abgeschlossen' }, /^Nur lesen, .*abgeschlossen/i],
  ])('nennt %s den Grund', (_, teil, satz) => {
    expect(getSperre(einsatz(teil as Partial<EinsatzAnzeige>), false, meldung(1))).toMatch(satz);
  });
});
