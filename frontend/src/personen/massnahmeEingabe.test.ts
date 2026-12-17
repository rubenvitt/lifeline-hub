import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import { BESTAETIGT_FELD } from '../geraet/BestaetigtVonFeld';
import { massnahmeEingabe } from './PatientenkopfPaneele';

dayjs.extend(utc);

/** LLH-2466: `zeitpunkt_at` ist die Durchführung, `erfasst_at` die Erfassung am Gerät. */
describe('massnahmeEingabe', () => {
  const erfasst = dayjs.utc('2026-12-17 14:05:00');

  it('schickt mit „Bestätigt von“ Durchführung und Erfassung getrennt', () => {
    expect(
      massnahmeEingabe(
        {
          art: 'blutstillung',
          durchgefuehrt: dayjs.utc('2026-12-17 13:10:00'),
          [BESTAETIGT_FELD]: 5,
        },
        erfasst,
      ),
    ).toEqual({
      art: 'blutstillung',
      zeitpunkt_at: '2026-12-17 13:10:00',
      bestaetigt_personal_id: 5,
      erfasst_at: '2026-12-17 14:05:00',
    });
  });

  it('ohne Bestätigung ohne Erfassungszeit', () => {
    expect(massnahmeEingabe({ art: 'zugang' }, erfasst)).toEqual({ art: 'zugang' });
  });
});
