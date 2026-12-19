import { describe, expect, it } from 'vitest';
import { isWeitGerollt, schwebendAbstand } from './nachOben';

describe('isWeitGerollt', () => {
  it('erst mehr als eine Fensterhöhe unter dem Anfang', () => {
    expect(isWeitGerollt(0, 800)).toBe(false);
    expect(isWeitGerollt(800, 800)).toBe(false);
    expect(isWeitGerollt(801, 800)).toBe(true);
  });
});

describe('schwebendAbstand (LLH-2615)', () => {
  const grund = { knopfHoehe: 32, luft: 8, spalt: 4 };

  it('hält „Nach oben“ frei, auch bevor er steht', () => {
    expect(schwebendAbstand({ ...grund, banner: 0 })).toBe(40);
  });

  it('rechnet ein stehendes Sammelbanner samt Spalt dazu', () => {
    expect(schwebendAbstand({ ...grund, banner: 44 })).toBe(40 + 44 + 4);
  });
});
