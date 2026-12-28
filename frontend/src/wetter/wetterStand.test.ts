import { describe, expect, it } from 'vitest';
import {
  OBERGRENZE_MS,
  VERALTET_AB_MS,
  himmelsrichtung,
  messStand,
  teileWarnungen,
  teilStand,
  warnungKennung,
} from './wetterStand';

const BERLIN = { zeitzone: 'Europe/Berlin' };
/** 2026-09-22 12:30:00 UTC = 14:30 Berlin. */
const JETZT = Date.UTC(2026, 8, 22, 12, 30, 0);
const vor = (ms: number) => new Date(JETZT - ms).toISOString();
const MIN = 60_000;

describe('messStand — aktuelle Bedingungen (LFH-864): der Stand ist die Messzeit', () => {
  // Der Abruf ist jedes Mal frisch: der Stand hängt allein an der Messzeit.
  const aktuell = (gemessenVor: number) => ({
    zustand: 'ok',
    abgerufen_at: vor(0),
    daten: { gemessen_at: vor(gemessenVor) },
  });

  it('„Messung HHMM" aus `gemessen_at`, nicht aus dem Abruf', () => {
    expect(messStand(aktuell(10 * MIN), JETZT, BERLIN)).toEqual({
      art: 'aktuell',
      stand: 'Messung 1420',
    });
  });

  it('veraltet ab 90 min nach der Messung, auch bei frischem Abruf', () => {
    expect(VERALTET_AB_MS.aktuell).toBe(90 * MIN);
    expect(messStand(aktuell(89 * MIN), JETZT, BERLIN).art).toBe('aktuell');
    expect(messStand(aktuell(91 * MIN), JETZT, BERLIN)).toEqual({
      art: 'veraltet',
      stand: 'Messung 1259',
    });
  });

  it('„Stand unbekannt" ab 3 h nach der Messung', () => {
    expect(OBERGRENZE_MS.aktuell).toBe(180 * MIN);
    expect(messStand(aktuell(179 * MIN), JETZT, BERLIN).art).toBe('veraltet');
    expect(messStand(aktuell(181 * MIN), JETZT, BERLIN)).toEqual({
      art: 'unbekannt',
      stand: 'Stand unbekannt',
    });
  });

  it('ohne lesbare Messzeit unbekannt; kein Ort bleibt eigener Zustand', () => {
    expect(messStand({ zustand: 'ok', daten: { gemessen_at: 'kaputt' } }, JETZT, BERLIN).art).toBe(
      'unbekannt',
    );
    expect(messStand({ zustand: 'ok' }, JETZT, BERLIN).art).toBe('unbekannt');
    expect(messStand({ zustand: 'kein_ort' }, JETZT, BERLIN).art).toBe('kein_ort');
  });

  it('Messzeit in der Zukunft: bis 10 min Uhrversatz aktuell, darüber unbekannt', () => {
    expect(messStand(aktuell(-10 * MIN), JETZT, BERLIN).art).toBe('aktuell');
    expect(messStand(aktuell(-10 * MIN - 1000), JETZT, BERLIN).art).toBe('unbekannt');
  });
});

describe('teilStand', () => {
  it('ok und jung: aktuell mit „Stand HHMM"', () => {
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(5 * MIN) }, 'warnungen', JETZT, BERLIN),
    ).toEqual({ art: 'aktuell', stand: 'Stand 1425' });
  });

  it('Warnungen: genau 30 min ist noch aktuell, 30 min + 1 s ist veraltet', () => {
    expect(VERALTET_AB_MS.warnungen).toBe(30 * MIN);
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(30 * MIN) }, 'warnungen', JETZT, BERLIN).art,
    ).toBe('aktuell');
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(30 * MIN + 1000) }, 'warnungen', JETZT, BERLIN),
    ).toEqual({ art: 'veraltet', stand: 'Stand 1359' });
  });

  it('Vorhersage: die Schwelle liegt bei 3 h', () => {
    expect(VERALTET_AB_MS.vorhersage).toBe(180 * MIN);
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(180 * MIN) }, 'vorhersage', JETZT, BERLIN).art,
    ).toBe('aktuell');
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(181 * MIN) }, 'vorhersage', JETZT, BERLIN).art,
    ).toBe('veraltet');
  });

  it('Obergrenze auch gegen die eigene Uhr: gehaltene Daten werden „Stand unbekannt" (6 h / 12 h)', () => {
    // Ohne neue Antwort (offline, aufgewachter Rechner) prüft das Backend nichts mehr.
    expect(OBERGRENZE_MS.warnungen).toBe(6 * 60 * MIN);
    expect(OBERGRENZE_MS.vorhersage).toBe(12 * 60 * MIN);
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(6 * 60 * MIN) }, 'warnungen', JETZT, BERLIN).art,
    ).toBe('veraltet');
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(6 * 60 * MIN + 1) }, 'warnungen', JETZT, BERLIN),
    ).toEqual({ art: 'unbekannt', stand: 'Stand unbekannt' });
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: vor(12 * 60 * MIN) }, 'vorhersage', JETZT, BERLIN)
        .art,
    ).toBe('veraltet');
    expect(
      teilStand(
        { zustand: 'ok', abgerufen_at: vor(12 * 60 * MIN + 1) },
        'vorhersage',
        JETZT,
        BERLIN,
      ).art,
    ).toBe('unbekannt');
  });

  it('Ausfall und unlesbarer Stand sind „Stand unbekannt"; kein Ort bleibt eigener Zustand', () => {
    expect(teilStand({ zustand: 'ausfall' }, 'warnungen', JETZT, BERLIN)).toEqual({
      art: 'unbekannt',
      stand: 'Stand unbekannt',
    });
    expect(
      teilStand({ zustand: 'ok', abgerufen_at: 'kaputt' }, 'warnungen', JETZT, BERLIN).art,
    ).toBe('unbekannt');
    expect(teilStand({ zustand: 'ok' }, 'warnungen', JETZT, BERLIN).art).toBe('unbekannt');
    expect(teilStand({ zustand: 'kein_ort' }, 'warnungen', JETZT, BERLIN)).toEqual({
      art: 'kein_ort',
      stand: null,
    });
    // Ohne Internet (LLH-2680): ein Zustand ohne Stand, kein „Stand unbekannt“.
    expect(teilStand({ zustand: 'abgeschaltet' }, 'vorhersage', JETZT, BERLIN)).toEqual({
      art: 'abgeschaltet',
      stand: null,
    });
    expect(messStand({ zustand: 'abgeschaltet' }, JETZT, BERLIN).art).toBe('abgeschaltet');
  });
});

describe('teileWarnungen', () => {
  it('Beginn ≤ jetzt oder unbekannt gilt jetzt, späterer Beginn ist angekündigt; Ordnung bleibt', () => {
    const a = { id: 'a', beginn: vor(60 * MIN) };
    const b = { id: 'b', beginn: new Date(JETZT).toISOString() };
    const c = { id: 'c', beginn: new Date(JETZT + 1000).toISOString() };
    const d = { id: 'd', beginn: null };
    const { giltJetzt, angekuendigt } = teileWarnungen([c, a, d, b], JETZT);
    expect(giltJetzt.map((w) => w.id)).toEqual(['a', 'd', 'b']);
    expect(angekuendigt.map((w) => w.id)).toEqual(['c']);
  });

  it('eine Warnung, deren Ende verstrichen ist, gilt nicht mehr — auch ohne neuen Abruf', () => {
    const vorbei = { id: 'vorbei', beginn: vor(120 * MIN), ende: vor(MIN) };
    const genauJetzt = { id: 'genau', beginn: vor(120 * MIN), ende: new Date(JETZT).toISOString() };
    const laeuft = {
      id: 'laeuft',
      beginn: vor(120 * MIN),
      ende: new Date(JETZT + MIN).toISOString(),
    };
    const offen = { id: 'offen', beginn: vor(MIN), ende: null };
    const { giltJetzt } = teileWarnungen([vorbei, genauJetzt, laeuft, offen], JETZT);
    // `ende ≤ jetzt` ist dieselbe Grenze wie im Backend (`quelle::gueltige`).
    expect(giltJetzt.map((w) => w.id)).toEqual(['laeuft', 'offen']);
  });

  it('legt abgelaufene Warnungen in eine eigene Liste, die zuletzt abgelaufene zuerst (LLH-2491)', () => {
    const iso = (ms: number) => new Date(JETZT + ms).toISOString();
    const a = { id: 'a', beginn: vor(240 * MIN), ende: iso(-120 * MIN) };
    const b = { id: 'b', beginn: vor(240 * MIN), ende: iso(-30 * MIN) };
    const genau = { id: 'genau', beginn: vor(240 * MIN), ende: iso(0) };
    const laeuft = { id: 'laeuft', beginn: vor(60 * MIN), ende: iso(120 * MIN) };
    const kommt = { id: 'kommt', beginn: iso(60 * MIN), ende: null };
    const { giltJetzt, angekuendigt, abgelaufen } = teileWarnungen(
      [a, laeuft, genau, kommt, b],
      JETZT,
    );
    expect(abgelaufen.map((w) => w.id)).toEqual(['genau', 'b', 'a']);
    expect(giltJetzt.map((w) => w.id)).toEqual(['laeuft']);
    expect(angekuendigt.map((w) => w.id)).toEqual(['kommt']);
  });

  it('nimmt den Verlauf des Servers dazu; die eigene Kopie derselben Warnung weicht ihm (LLH-2509)', () => {
    const iso = (ms: number) => new Date(JETZT + ms).toISOString();
    // Eigene Kopie aus `daten`, Ende vor 10 min; der Server führt sie mit derselben Kennung.
    const eigen = { id: 'eigen', kennung: 'k1', beginn: vor(240 * MIN), ende: iso(-10 * MIN) };
    const server = { id: 'server', kennung: 'k1', beginn: vor(240 * MIN), ende: iso(-10 * MIN) };
    // Aufgehoben vor 5 min, ihr Ende läge noch in der Zukunft: zählt mit der Aufhebung.
    const aufgehoben = {
      id: 'aufgehoben',
      kennung: 'k2',
      beginn: vor(240 * MIN),
      ende: iso(120 * MIN),
      aufgehoben_at: iso(-5 * MIN),
    };
    const frueh = { id: 'frueh', kennung: 'k3', beginn: vor(600 * MIN), ende: iso(-300 * MIN) };
    const { giltJetzt, abgelaufen } = teileWarnungen([eigen], JETZT, [frueh, server, aufgehoben]);
    expect(abgelaufen.map((w) => w.id)).toEqual(['aufgehoben', 'server', 'frueh']);
    expect(giltJetzt).toEqual([]);
  });

  it('erkennt eine Warnung ohne Kennung der Quelle am Inhalt wie das Backend', () => {
    const w = {
      stufe: 'maessig',
      ereignis: 'FROST',
      beginn: '2026-12-19T00:00:00Z',
      ende: '2026-12-19T08:00:00Z',
    };
    expect(warnungKennung(w)).toBe(
      'inhalt:maessig|FROST|2026-12-19T00:00:00Z|2026-12-19T08:00:00Z',
    );
    expect(warnungKennung({ ...w, kennung: 'k' })).toBe('k');
  });
});

describe('himmelsrichtung', () => {
  it('acht Sektoren, 0° und 359° sind Nord, null bleibt null', () => {
    expect(himmelsrichtung(0)).toBe('N');
    expect(himmelsrichtung(359)).toBe('N');
    expect(himmelsrichtung(45)).toBe('NO');
    expect(himmelsrichtung(90)).toBe('O');
    expect(himmelsrichtung(135)).toBe('SO');
    expect(himmelsrichtung(180)).toBe('S');
    expect(himmelsrichtung(225)).toBe('SW');
    expect(himmelsrichtung(270)).toBe('W');
    expect(himmelsrichtung(315)).toBe('NW');
    expect(himmelsrichtung(null)).toBeNull();
    expect(himmelsrichtung(undefined)).toBeNull();
  });
});
