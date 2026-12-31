import { describe, expect, it } from 'vitest';
import {
  ABGENOMMEN,
  AUFGEHOBEN,
  auftrag,
  befehl,
  empfaenger,
  ENTWURF,
  LAEUFT,
  QUITTIERT,
  VOLLZOGEN,
} from './auftragFixture';
import {
  getBefehlSchritt,
  getSchritt,
  isAltDringend,
  isBefehlAlt,
  isQuittungUeberfaellig,
  isVollzugUeberfaellig,
} from './schritt';

const IN_ARBEIT = { bearbeitungsstatus: 'in_arbeit' } as const;

describe('getSchritt', () => {
  it.each([
    ['ohne Quittung', auftrag(1), 'quittung'],
    [
      'halb quittiert',
      auftrag(1, { empfaenger: [empfaenger(1, QUITTIERT), empfaenger(2)] }),
      'quittung',
    ],
    ['in Arbeit ohne Quittung', auftrag(1, IN_ARBEIT), 'quittung'],
    ['quittiert', auftrag(1, LAEUFT), 'laeuft'],
    ['quittiert und in Arbeit', auftrag(1, { ...LAEUFT, ...IN_ARBEIT }), 'laeuft'],
    ['ohne Empfänger', auftrag(1, { empfaenger: [] }), 'laeuft'],
    ['vollzogen', auftrag(1, { ...LAEUFT, ...VOLLZOGEN }), 'abnahme'],
    ['vollzogen ohne Quittung', auftrag(1, VOLLZOGEN), 'abnahme'],
    ['abgenommen ohne Quittung', auftrag(1, ABGENOMMEN), 'abgenommen'],
    ['aufgehoben ohne Quittung', auftrag(1, AUFGEHOBEN), 'aufgehoben'],
    // Der Vollzug bleibt am aufgehobenen Auftrag stehen.
    ['aufgehoben nach dem Vollzug', auftrag(1, { ...VOLLZOGEN, ...AUFGEHOBEN }), 'aufgehoben'],
  ] as const)('%s', (_, a, erwartet) => {
    expect(getSchritt(a)).toBe(erwartet);
  });
});

describe('Überfällig ist nur, was der Server so nennt und noch fehlt', () => {
  const beide = { quittierfrist_ueberschritten: true, erledigungsfrist_ueberschritten: true };
  it.each([
    ['ohne Quittung', auftrag(1, beide), true, true],
    ['läuft', auftrag(1, { ...LAEUFT, ...beide }), false, true],
    ['vollzogen ohne Quittung', auftrag(1, { ...VOLLZOGEN, ...beide }), false, false],
    ['aufgehoben', auftrag(1, { ...AUFGEHOBEN, ...beide }), false, false],
    // Die Uhr des Browsers macht nichts rot.
    [
      'Frist längst vorbei, Server schweigt',
      auftrag(1, { frist_at: '2020-01-01 00:00:00' }),
      false,
      false,
    ],
  ])('%s', (_, a, quittung, vollzug) => {
    expect([isQuittungUeberfaellig(a), isVollzugUeberfaellig(a)]).toEqual([quittung, vollzug]);
  });
});

describe('isAltDringend', () => {
  const um = (zeit: string) => new Date(`2026-01-01T${zeit}Z`);
  it.each([
    ['nach 14:59 min', auftrag(1), um('10:14:59'), false],
    ['nach 15 min', auftrag(1), um('10:15:00'), true],
    ['dringend nach 5 min', auftrag(1, { prioritaet: 'dringend' }), um('10:05:00'), false],
    ['sofort nach 4:59 min', auftrag(1, { prioritaet: 'sofort' }), um('10:04:59'), false],
    ['sofort nach 5 min', auftrag(1, { prioritaet: 'sofort' }), um('10:05:00'), true],
    ['mit Frist', auftrag(1, { frist_at: '2026-01-01 12:00:00' }), um('11:00:00'), false],
    [
      'nur mit Erledigungsfrist',
      auftrag(1, { erledigungsfrist_at: '2026-01-01 12:00:00' }),
      um('11:00:00'),
      true,
    ],
    ['quittiert', auftrag(1, LAEUFT), um('11:00:00'), false],
    ['vollzogen ohne Quittung', auftrag(1, VOLLZOGEN), um('11:00:00'), false],
  ])('%s', (_, a, jetzt, erwartet) => {
    expect(isAltDringend(a, jetzt)).toBe(erwartet);
  });

  it('gilt auch für einen Befehl, ab der Freigabe', () => {
    expect(isBefehlAlt(befehl(1), um('10:14:59'))).toBe(false);
    expect(isBefehlAlt(befehl(1), um('10:15:00'))).toBe(true);
    expect(isBefehlAlt(befehl(1, ENTWURF), um('12:00:00'))).toBe(false);
  });
});

describe('getBefehlSchritt', () => {
  const alle = befehl(1).verteiler.map((e) => ({ ...e, ...QUITTIERT }));
  it.each([
    ['Entwurf', befehl(1, ENTWURF), 'entwurf'],
    ['freigegeben', befehl(1), 'quittung'],
    ['halb quittiert', befehl(1, { verteiler: [alle[0], befehl(1).verteiler[1]] }), 'quittung'],
    ['ganz quittiert', befehl(1, { verteiler: alle }), 'abgeschlossen'],
    ['ohne Verteiler', befehl(1, { verteiler: [] }), 'abgeschlossen'],
    // Eine neuere Fassung gilt: Diese quittiert niemand mehr.
    ['ersetzt', befehl(1, { is_quittierbar: false }), 'abgeschlossen'],
  ] as const)('%s', (_, b, erwartet) => {
    expect(getBefehlSchritt(b)).toBe(erwartet);
  });
});
