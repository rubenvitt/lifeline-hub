import { describe, expect, it } from 'vitest';
import type { UebernahmeAnzeige } from '../../api/types';
import { buildGruppen } from './gruppen';
import {
  BEI_MIR,
  BESTAETIGT,
  erledigt,
  IN_ARBEIT,
  meldung,
  MIT_AUFTRAG,
  SOFORT,
} from './meldungFixture';
import {
  addEinarbeiten,
  findNaechste,
  getBearbeiter,
  getNaechsterSchritt,
} from './naechsterSchritt';

const JETZT = new Date('2026-01-01T12:00:00Z');
const ICH = 1;
const uebernahme = (teil: Partial<UebernahmeAnzeige> = {}): UebernahmeAnzeige => ({
  id: 5,
  mine: false,
  reference_id: 1,
  reference_type: 'meldung',
  role: 'S2',
  since: '2026-01-01 11:51:00',
  until: '2026-01-01 12:06:00',
  user_name: 'M. Beispiel',
  ...teil,
});
const PFLICHT = { bestaetigung_pflicht: true } as const;
const GELESEN = { status: 'gesichtet' } as const;

describe('getNaechsterSchritt', () => {
  it.each([
    // [Stand, Meldung, Fuß, Mehr, helle Taste]
    ['neu', {}, ['lesen', 'erledigen'], ['uebernehmen'], true],
    ['gelesen', GELESEN, ['uebernehmen', 'erledigen'], [], true],
    [
      '„in Bearbeitung“ ohne Person',
      { status: 'in_bearbeitung' },
      ['uebernehmen', 'erledigen'],
      [],
      true,
    ],
    [
      'Bestätigung offen',
      { ...SOFORT, ...PFLICHT },
      ['bestaetigen'],
      ['uebernehmen', 'erledigen'],
      true,
    ],
    [
      'Bestätigung offen, schon bei jemandem',
      { ...IN_ARBEIT, ...PFLICHT },
      ['bestaetigen'],
      ['erledigen'],
      true,
    ],
    [
      'Bestätigung offen, schon erledigt',
      { ...erledigt('11:00'), ...PFLICHT },
      ['bestaetigen'],
      ['oeffnen'],
      true,
    ],
    [
      'Sofort, gelesen',
      { ...SOFORT, ...BESTAETIGT, ...GELESEN },
      ['uebernehmen', 'auftrag'],
      ['erledigen'],
      true,
    ],
    [
      'Sofort, gelesen, mit Auftrag',
      { ...SOFORT, ...GELESEN, auftrag_id: 4 },
      ['erledigen'],
      ['uebernehmen'],
      true,
    ],
    ['mit Auftrag', MIT_AUFTRAG, ['erledigen'], ['uebernehmen'], true],
    [
      'mit aufgehobenem Auftrag',
      { ...MIT_AUFTRAG, is_auftrag_aufgehoben: true },
      ['uebernehmen', 'erledigen'],
      [],
      true,
    ],
    ['mit Auftrag und bei mir', { ...MIT_AUFTRAG, ...BEI_MIR }, ['erledigen'], [], true],
    [
      'Sofort, Auftrag aufgehoben',
      { ...SOFORT, ...GELESEN, auftrag_id: 4, is_auftrag_aufgehoben: true },
      ['uebernehmen', 'auftrag'],
      ['erledigen'],
      true,
    ],
    ['bei mir', BEI_MIR, ['erledigen'], [], true],
    ['Sofort bei mir', { ...SOFORT, ...BEI_MIR }, ['erledigen', 'auftrag'], [], true],
    ['bei anderen', IN_ARBEIT, ['uebernehmenVon', 'erledigen'], [], false],
    [
      'neu, aber schon bei jemandem',
      { ...IN_ARBEIT, status: 'neu' },
      ['lesen', 'erledigen'],
      [],
      true,
    ],
    ['erledigt', erledigt('11:00'), ['oeffnen'], [], false],
  ] as const)('%s', (_, teil, fuss, mehr, hasHaupt) => {
    const schritt = getNaechsterSchritt(meldung(1, teil), undefined, {
      darf: true,
      benutzerId: ICH,
    });
    expect(schritt).toMatchObject({ fuss, mehr, hasHaupt });
  });

  it('ohne Recht gibt es keinen', () => {
    const schritt = getNaechsterSchritt(meldung(1), undefined, { darf: false, benutzerId: ICH });
    expect(schritt).toMatchObject({ fuss: [], mehr: [] });
  });

  it('die eigene Übernahme zählt auch, bevor die Meldung den Bearbeiter nennt', () => {
    const m = meldung(1, GELESEN);
    const recht = { darf: true, benutzerId: ICH };
    expect(getNaechsterSchritt(m, uebernahme({ mine: true }), recht).fuss).toEqual(['erledigen']);
    expect(getNaechsterSchritt(m, uebernahme(), recht).fuss).toEqual([
      'uebernehmenVon',
      'erledigen',
    ]);
  });
});

describe('getBearbeiter', () => {
  it('nennt die Stelle und seit wann, ohne Stelle die Person', () => {
    const m = meldung(1, IN_ARBEIT);
    const seit = '2026-01-01 11:51:00';
    expect(getBearbeiter(m, uebernahme(), ICH)).toEqual({ wer: 'S2', isIch: false, seit });
    expect(getBearbeiter(m, uebernahme({ role: 'ohne Stelle' }), ICH)).toMatchObject({
      wer: 'M. Beispiel',
    });
    expect(getBearbeiter(m, undefined, ICH)).toEqual({ wer: 'M. Beispiel', isIch: false });
    expect(getBearbeiter(meldung(1), undefined, ICH)).toBeNull();
  });
});

describe('findNaechste', () => {
  const liste = [
    meldung(1),
    meldung(2, { prioritaet: 'dringend' }),
    meldung(3, GELESEN),
    meldung(4, { ...SOFORT, ...PFLICHT, ...GELESEN }),
    meldung(5, { ...SOFORT, ...BESTAETIGT, ...GELESEN }),
  ];
  const next = (id: number, meldungen = liste) => findNaechste(buildGruppen(meldungen, JETZT), id);

  it('ist die oberste, die noch jemand lesen oder bestätigen muss, nie die offene', () => {
    expect(next(1)).toBe(4);
    expect(next(4)).toBe(2);
    expect(next(2, liste.slice(0, 3))).toBe(1);
  });

  it('fehlt, wenn alles gelesen ist', () => {
    expect(next(1, [meldung(1), meldung(3, GELESEN)])).toBeNull();
  });
});

describe('in der Sicht „Lage“', () => {
  const schritt = (teil: Parameters<typeof meldung>[1]) => {
    const m = meldung(1, teil);
    return addEinarbeiten(getNaechsterSchritt(m, undefined, { darf: true, benutzerId: ICH }));
  };

  it('kommt „Eingearbeitet“ zuerst, die Schritte an der Meldung danach', () => {
    const { fuss, mehr, hasHaupt } = schritt({});
    expect(fuss).toEqual(['einarbeiten']);
    expect(mehr).toContain('lesen');
    expect(hasHaupt).toBe(true);
  });

  it('bleibt eine offene Bestätigung davor', () => {
    expect(schritt({ ...SOFORT, ...PFLICHT }).fuss).toEqual(['bestaetigen', 'einarbeiten']);
  });

  it('steht „Von … übernehmen“ daneben, denn es fragt nach und passt nicht in „Mehr“', () => {
    expect(schritt(IN_ARBEIT).fuss).toEqual(['einarbeiten', 'uebernehmenVon']);
  });

  it('ist es auch an einer erledigten die erste Taste', () => {
    expect(schritt(erledigt('11:00'))).toEqual({
      fuss: ['einarbeiten'],
      mehr: ['oeffnen'],
      hasHaupt: true,
    });
  });
});
