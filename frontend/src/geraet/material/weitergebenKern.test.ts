import { describe, expect, it } from 'vitest';
import type { BrDetail } from '../../api/types';
import { mengeGeht, schnellwerte, weitergabeZiele, weitergebbar } from './weitergebenKern';

describe('weitergebenKern (LLH-2537)', () => {
  it('weitergebbar ist der Rest', () => {
    expect(weitergebbar({ menge: 200, ausgegeben: 0 })).toBe(200);
    expect(weitergebbar({ menge: 200, ausgegeben: 30 })).toBe(170);
    expect(weitergebbar({ menge: 5, ausgegeben: 5 })).toBe(0);
  });

  it('Schnellwerte: die drei größten Stufen unter dem Rest', () => {
    expect(schnellwerte(200)).toEqual([25, 50, 100]);
    expect(schnellwerte(30)).toEqual([5, 10, 25]);
    expect(schnellwerte(1)).toEqual([]);
    expect(schnellwerte(2)).toEqual([1]);
  });

  it('Menge geht zwischen 1 und dem Rest', () => {
    expect(mengeGeht(1, 200)).toBe(true);
    expect(mengeGeht(200, 200)).toBe(true);
    expect(mengeGeht(201, 200)).toBe(false);
    expect(mengeGeht(0, 200)).toBe(false);
    expect(mengeGeht(null, 200)).toBe(false);
    expect(mengeGeht(2.5, 200)).toBe(false);
  });

  it('Ziele: eingetroffene vor abgerufenen, je nach Zeit', () => {
    const br = {
      einheiten: [
        {
          id: 3,
          name: 'Betreuungsgruppe',
          fahrzeuge: [],
          unangemeldet: false,
          seit_at: '2026-12-09 08:00:00',
          abruf: { seit_at: '2026-12-09 09:55:00' },
        },
        {
          id: 1,
          name: 'Bergungsgruppe 2',
          fahrzeuge: [],
          unangemeldet: false,
          seit_at: '2026-12-09 09:12:00',
        },
        { id: 2, name: 'Fachgruppe Logistik', fahrzeuge: [], unangemeldet: false, seit_at: null },
        {
          id: 4,
          name: 'Wasserrettungszug',
          fahrzeuge: [],
          unangemeldet: false,
          seit_at: '2026-12-09 08:48:00',
        },
      ],
    } as unknown as Pick<BrDetail, 'einheiten'>;
    expect(weitergabeZiele(br)).toEqual([
      { id: 4, name: 'Wasserrettungszug', zustand: 'eingetroffen', seit: '2026-12-09 08:48:00' },
      { id: 1, name: 'Bergungsgruppe 2', zustand: 'eingetroffen', seit: '2026-12-09 09:12:00' },
      { id: 2, name: 'Fachgruppe Logistik', zustand: 'eingetroffen', seit: null },
      { id: 3, name: 'Betreuungsgruppe', zustand: 'abgerufen', seit: '2026-12-09 09:55:00' },
    ]);
  });
});
