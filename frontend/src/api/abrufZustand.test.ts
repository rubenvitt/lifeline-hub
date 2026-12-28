import { describe, expect, it } from 'vitest';
import {
  abrufZustand,
  angehaltenOhneStand,
  istAblehnung,
  isNichtGeladen,
  isStandVeraltet,
  ohneStand,
  schlechtesterZustand,
  zustandNachFreigabe,
} from './abrufZustand';
import { ApiError, NetzFehler } from './client';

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

describe('isNichtGeladen', () => {
  const alt = [1];
  const eigene503 = new ApiError(503, 'x', { vomAnwendungsserver: true });

  // Ein Verbindungs- oder Serverfehler sagt nichts über den Stand auf dem Gerät: Er bleibt lesbar,
  // auch im `abrufZustand` (LLH-2673). Nur eine Ablehnung (401, 403, 404) verdrängt ihn.
  it.each<[string, unknown, Error, boolean]>([
    ['Netzfehler mit Stand', alt, new NetzFehler(), false],
    ['Netzfehler mit leerem Stand', [], new NetzFehler(), false],
    ['Gateway ohne Server mit Stand', alt, new ApiError(502, 'x'), false],
    ['Netzfehler ohne Stand', undefined, new NetzFehler(), true],
    ['503 des eigenen Servers mit Stand', alt, eigene503, false],
    ['500 mit Stand', alt, new ApiError(500, 'x'), false],
    ['429 mit Stand', alt, new ApiError(429, 'x'), false],
    ['500 ohne Stand', undefined, new ApiError(500, 'x'), true],
    ['503 des eigenen Servers ohne Stand', undefined, eigene503, true],
    ['401 mit Stand', alt, new ApiError(401, 'x'), true],
    ['403 mit Stand', alt, new ApiError(403, 'x'), true],
    ['404 mit Stand', alt, new ApiError(404, 'x'), true],
    ['403 ohne Stand', undefined, new ApiError(403, 'x'), true],
    ['404 ohne Stand', undefined, new ApiError(404, 'x'), true],
  ])('%s', (_fall, data, error, erwartet) => {
    const q = { ...ruhig, data, error, isError: true };
    expect(isNichtGeladen(q)).toBe(erwartet);
    expect(abrufZustand(q) !== 'daten').toBe(erwartet);
  });

  it('lädt sie oder ist sie da, ist sie nicht „nicht geladen“; ohne Netz angehalten ohne Stand schon', () => {
    const leer = { ...ruhig, data: undefined, isPending: true };
    expect(isNichtGeladen({ ...ruhig, data: alt })).toBe(false);
    expect(isNichtGeladen({ ...ruhig, data: alt, fetchStatus: 'paused' })).toBe(false);
    expect(isNichtGeladen({ ...leer, fetchStatus: 'fetching' })).toBe(false);
    expect(isNichtGeladen({ ...leer, fetchStatus: 'paused' })).toBe(true);
  });
});

describe('istAblehnung', () => {
  it.each<[unknown, boolean]>([
    [new ApiError(401, 'x'), true],
    [new ApiError(403, 'x'), true],
    [new ApiError(404, 'x'), true],
    [new ApiError(500, 'x'), false],
    [new ApiError(503, 'x', { vomAnwendungsserver: true }), false],
    [new ApiError(409, 'x'), false],
    [new NetzFehler(), false],
    [new Error('x'), false],
  ])('%o → %s', (fehler, erwartet) => expect(istAblehnung(fehler)).toBe(erwartet));
});

describe('isStandVeraltet', () => {
  const alt = { ...ruhig, data: [1] };
  it.each<[string, Parameters<typeof isStandVeraltet>[0], boolean]>([
    ['am Netz gescheitert', { ...alt, isError: true, error: new NetzFehler() }, true],
    ['Gateway ohne Server', { ...alt, isError: true, error: new ApiError(504, 'x') }, true],
    ['ohne Netz angehalten', { ...alt, fetchStatus: 'paused' }, true],
    [
      'neuer Versuch nach dem Scheitern',
      { ...alt, isError: true, error: new NetzFehler(), fetchStatus: 'fetching' },
      true,
    ],
    ['geladen', alt, false],
    ['lädt still nach', { ...alt, fetchStatus: 'fetching' }, false],
    // Ein gestörter Server lässt den Stand stehen, aber alt (LLH-2673).
    ['500', { ...alt, isError: true, error: new ApiError(500, 'x') }, true],
    [
      '503 des eigenen Servers',
      { ...alt, isError: true, error: new ApiError(503, 'x', { vomAnwendungsserver: true }) },
      true,
    ],
    // Ohne Daten oder nach einer Ablehnung ist der Stand nicht veraltet, sondern nicht geladen.
    ['ohne Daten', { ...alt, data: undefined, isError: true, error: new NetzFehler() }, false],
    ['403', { ...alt, isError: true, error: new ApiError(403, 'x') }, false],
    ['404', { ...alt, isError: true, error: new ApiError(404, 'x') }, false],
  ])('%s', (_fall, q, erwartet) => expect(isStandVeraltet(q)).toBe(erwartet));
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
