import { describe, expect, it } from 'vitest';
import { uebungszeitJetzt } from './uebungUhr';

const START = Date.parse('2026-12-28T12:00:00.000Z');

describe('uebungszeitJetzt (LLH-2715)', () => {
  it('zählt im Lauf ab dem Start weiter', () => {
    const uebung = {
      id: 1,
      state: 'laeuft' as const,
      exercise_time_ms: 60_000,
      running_since: '2026-12-28T12:00:00.000Z',
    };
    expect(uebungszeitJetzt(uebung, START + 694_000)).toBe(754_000);
    // Serveruhr hinter dem Start: nie unter den Stand.
    expect(uebungszeitJetzt(uebung, START - 5_000)).toBe(60_000);
  });

  it('steht angehalten und vorbereitet still', () => {
    expect(
      uebungszeitJetzt({ id: 1, state: 'pausiert', exercise_time_ms: 90_000 }, START + 1e6),
    ).toBe(90_000);
    expect(
      uebungszeitJetzt({ id: 1, state: 'vorbereitet', exercise_time_ms: 0 }, START + 1e6),
    ).toBe(0);
  });
});
