import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { mitProzessZone } from '../test/prozessZone';
import { anderesJahrGrund } from './anderesJahrGrund';

dayjs.extend(utc);

describe('anderesJahrGrund (LLH-2691)', () => {
  mitProzessZone('UTC');
  const konv = { zeitzone: 'Europe/Berlin' };
  const jetzt = dayjs.utc('2026-12-28 03:35:00');

  it('nennt das Jahr, wenn es nicht das laufende der Anzeigezone ist', () => {
    // „28.12. 0600“ um 0435 liest der Parser als den 28.12. des Vorjahrs.
    expect(anderesJahrGrund(dayjs.utc('2025-12-28 05:00:00'), konv, jetzt)).toBe(
      'liegt im Jahr 2025',
    );
    expect(anderesJahrGrund(dayjs.utc('2027-01-02 05:00:00'), konv, jetzt)).toBe(
      'liegt im Jahr 2027',
    );
    // 0010 am 1. Januar in Berlin, in UTC noch das alte Jahr.
    expect(anderesJahrGrund(dayjs.utc('2025-12-31 23:10:00'), konv, jetzt)).toBeNull();
    expect(anderesJahrGrund(jetzt, konv, jetzt)).toBeNull();
    expect(anderesJahrGrund(null, konv, jetzt)).toBeNull();
  });

  it('fragt in der Silvesternacht nicht nach gestern', () => {
    const neujahr = dayjs.utc('2026-12-31 23:35:00');
    expect(anderesJahrGrund(dayjs.utc('2026-12-31 22:50:00'), konv, neujahr)).toBeNull();
    expect(anderesJahrGrund(dayjs.utc('2026-12-30 22:50:00'), konv, neujahr)).toBe(
      'liegt im Jahr 2026',
    );
  });
});
