import { afterEach, describe, expect, it, vi } from 'vitest';
import { mitArbeitsmodus } from '../routing/deeplinks';
import {
  ARBEITSMODUS_SCHLUESSEL,
  arbeitsmodusKennung,
  arbeitsmodusLesen,
  arbeitsmodusSchreiben,
} from './arbeitsmodus';
import { modulRegistry } from './modulRegistry';

describe('Arbeitsmodus: Zustand je Tab (LLH-2305)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('merkt Einsatz und Modul im sessionStorage und entfernt sie mit null', () => {
    arbeitsmodusSchreiben('7:etb');
    expect(arbeitsmodusLesen()).toBe('7:etb');
    expect(sessionStorage.getItem(ARBEITSMODUS_SCHLUESSEL)).toBe('7:etb');
    arbeitsmodusSchreiben(null);
    expect(arbeitsmodusLesen()).toBeNull();
  });

  it('wirft nicht, wenn der Speicher wirft', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('gesperrt');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('gesperrt');
    });
    expect(arbeitsmodusLesen()).toBeNull();
    expect(() => arbeitsmodusSchreiben('7:etb')).not.toThrow();
  });

  it('unterscheidet Einsätze und Module in der Kennung', () => {
    expect(arbeitsmodusKennung(7, 'etb')).toBe('7:etb');
    expect(arbeitsmodusKennung(7, 'etb')).not.toBe(arbeitsmodusKennung(8, 'etb'));
    expect(arbeitsmodusKennung(7, 'etb')).not.toBe(arbeitsmodusKennung(7, 'lagekarte'));
  });

  it('hängt den Einstieg an einen Pfad mit und ohne Suchteil', () => {
    expect(mitArbeitsmodus('/einsaetze/7/etb')).toBe('/einsaetze/7/etb?arbeitsmodus=1');
    expect(mitArbeitsmodus('/einsaetze/7/etb?typ=lage')).toBe(
      '/einsaetze/7/etb?typ=lage&arbeitsmodus=1',
    );
  });

  it('ist nur für Lagekarte und ETB freigeschaltet', () => {
    expect(
      modulRegistry
        .filter((m) => m.arbeitsmodus)
        .map((m) => m.key)
        .sort(),
    ).toEqual(['etb', 'lagekarte']);
  });
});
