import { describe, expect, it } from 'vitest';
import type { Nachforderung } from '../api/types';
import { erwartetJeRaum, erwartetImRaum } from './erwarteteNachforderungen';

type Teil = Pick<
  Nachforderung,
  'id' | 'ziel_br_id' | 'ist_offen' | 'prioritaet' | 'angefordert_at'
>;

const nf = (id: number, ziel: number | null, mehr: Partial<Teil> = {}): Teil => ({
  id,
  ziel_br_id: ziel,
  ist_offen: true,
  prioritaet: 'normal',
  angefordert_at: `2026-12-05T10:0${id}:00`,
  ...mehr,
});

describe('Erwartete Nachforderungen eines Raums (LLH-2412)', () => {
  it('nimmt nur offene Nachforderungen mit diesem Raum als Ziel', () => {
    const alle = [nf(1, 7), nf(2, 8), nf(3, null), nf(4, 7, { ist_offen: false }), nf(5, 7)];
    expect(erwartetImRaum(alle, 7).map((n) => n.id)).toEqual([5, 1]);
  });

  it('sortiert wie die Offen-Ansicht: Priorität vor Alter, sonst neueste zuerst', () => {
    const alle = [
      nf(1, 7, { prioritaet: 'normal' }),
      nf(2, 7, { prioritaet: 'sofort' }),
      nf(3, 7, { prioritaet: 'normal' }),
    ];
    expect(erwartetImRaum(alle, 7).map((n) => n.id)).toEqual([2, 3, 1]);
  });

  it('zählt offene Nachforderungen je Raum, nicht ihre Anzahl', () => {
    const alle = [nf(1, 7), nf(2, 7), nf(3, 8), nf(4, 8, { ist_offen: false }), nf(5, null)];
    const zahl = erwartetJeRaum(alle);
    expect(zahl.get(7)).toBe(2);
    expect(zahl.get(8)).toBe(1);
    expect(zahl.has(9)).toBe(false);
    expect(zahl.size).toBe(2);
  });
});
