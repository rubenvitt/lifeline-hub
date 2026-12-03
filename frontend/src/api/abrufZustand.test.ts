import { describe, expect, it } from 'vitest';
import {
  abrufZustand,
  angehaltenOhneStand,
  ohneStand,
  schlechtesterZustand,
  zustandNachFreigabe,
} from './abrufZustand';
import { ApiError } from './client';

const ruhig = { error: null, isError: false, isPending: false, fetchStatus: 'idle' as const };

describe('abrufZustand', () => {
  it('liest 403 als gesperrt, nicht als Fehler', () => {
    expect(abrufZustand({ ...ruhig, error: new ApiError(403, 'nein'), isError: true })).toBe(
      'gesperrt',
    );
  });

  it('liest jeden anderen Fehler als fehler', () => {
    expect(abrufZustand({ ...ruhig, error: new ApiError(500, 'kaputt'), isError: true })).toBe(
      'fehler',
    );
    expect(abrufZustand({ ...ruhig, error: new Error('Netz'), isError: true })).toBe('fehler');
  });

  it('liest Laden und Daten', () => {
    expect(abrufZustand({ ...ruhig, isPending: true, fetchStatus: 'fetching' })).toBe('laden');
    expect(abrufZustand(ruhig)).toBe('daten');
  });

  it('liest eine ohne Netz angehaltene Abfrage ohne Stand als fehler, nie als laden oder Daten', () => {
    // TanStack v5: `isLoading = isPending && isFetching`. Angehalten ist `isFetching` false,
    // `isLoading` also auch; „lädt" stünde dort bis zum nächsten Netz (LLH-2376).
    const angehalten = { ...ruhig, isPending: true, fetchStatus: 'paused' as const };
    expect(abrufZustand(angehalten)).toBe('fehler');
  });
});

describe('angehaltenOhneStand / ohneStand', () => {
  const angehalten = { data: undefined, ...ruhig, isPending: true, fetchStatus: 'paused' as const };

  it('erkennt die angehaltene Abfrage ohne Stand', () => {
    expect(angehaltenOhneStand(angehalten)).toBe(true);
    expect(angehaltenOhneStand({ ...angehalten, fetchStatus: 'fetching' })).toBe(false);
    // Mit Stand ist ein angehaltenes Nachladen kein fehlender Stand.
    expect(angehaltenOhneStand({ ...angehalten, isPending: false })).toBe(false);
  });

  it('ohneStand: gescheitert oder angehalten, jeweils ohne Daten', () => {
    expect(ohneStand(angehalten)).toBe(true);
    expect(ohneStand({ ...angehalten, isPending: false, isError: true })).toBe(true);
    expect(ohneStand({ ...angehalten, data: [], isPending: false, isError: true })).toBe(false);
    expect(ohneStand({ ...angehalten, fetchStatus: 'fetching' })).toBe(false);
  });
});

describe('schlechtesterZustand', () => {
  it('nimmt gesperrt vor fehler vor laden vor daten', () => {
    expect(schlechtesterZustand('daten', 'laden')).toBe('laden');
    expect(schlechtesterZustand('laden', 'fehler', 'daten')).toBe('fehler');
    expect(schlechtesterZustand('fehler', 'gesperrt')).toBe('gesperrt');
    expect(schlechtesterZustand('daten', 'daten')).toBe('daten');
  });
});

describe('zustandNachFreigabe', () => {
  it('ohne Freigabe gesperrt, auch wenn die Abfrage nie lief', () => {
    expect(zustandNachFreigabe({ ...ruhig, isPending: true }, false)).toBe('gesperrt');
  });

  it('bei unbekannten Freigaben laden, nie Daten', () => {
    expect(zustandNachFreigabe(ruhig, undefined)).toBe('laden');
  });

  it('bei gescheiterten Freigaben Fehler, nie ewig laden', () => {
    expect(zustandNachFreigabe({ ...ruhig, isPending: true }, undefined, true)).toBe('fehler');
  });

  it('mit Freigabe der Abrufzustand', () => {
    expect(zustandNachFreigabe(ruhig, true)).toBe('daten');
    expect(zustandNachFreigabe({ ...ruhig, error: new Error('Netz'), isError: true }, true)).toBe(
      'fehler',
    );
  });
});
