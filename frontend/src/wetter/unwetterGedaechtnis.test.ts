import { afterEach, describe, expect, it, vi } from 'vitest';
import { erkenneNeue } from './unwetter';
import {
  clearWarnungen,
  GEDAECHTNIS_PRAEFIX,
  ladeGedaechtnis,
  markUnwetterGesehen,
  speichereGedaechtnis,
  vergissRueckfall,
} from './unwetterGedaechtnis';

const EINTRAG = { 'schwer|DAUERREGEN': { stufe: 'schwer' as const, gesehenAt: 1000 } };

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  vergissRueckfall();
});

describe('Unwetter-Gedächtnis', () => {
  it('liest, was es schrieb, unter dem Schlüssel je Person und Einsatz', () => {
    speichereGedaechtnis(7, 42, EINTRAG);
    expect(localStorage.getItem(`${GEDAECHTNIS_PRAEFIX}:7:42`)).not.toBeNull();
    expect(ladeGedaechtnis(7, 42)).toEqual(EINTRAG);
  });

  it('trennt Personen und Einsätze', () => {
    speichereGedaechtnis(7, 42, EINTRAG);
    expect(ladeGedaechtnis(8, 42)).toEqual({});
    expect(ladeGedaechtnis(7, 43)).toEqual({});
  });

  it('kaputtes JSON und fremde Formen gelten als leer, ungültige Einträge fallen weg', () => {
    localStorage.setItem(`${GEDAECHTNIS_PRAEFIX}:7:42`, '{kaputt');
    expect(ladeGedaechtnis(7, 42)).toEqual({});
    localStorage.setItem(`${GEDAECHTNIS_PRAEFIX}:7:42`, '[1,2]');
    expect(ladeGedaechtnis(7, 42)).toEqual({});
    localStorage.setItem(
      `${GEDAECHTNIS_PRAEFIX}:7:42`,
      JSON.stringify({
        ...EINTRAG,
        'x|A': { stufe: 'orkan', gesehenAt: 1 },
        'x|B': { stufe: 'schwer', gesehenAt: 'gestern' },
      }),
    );
    expect(ladeGedaechtnis(7, 42)).toEqual(EINTRAG);
  });

  it('ohne localStorage: Rückfall auf den Tab, kein Fehler nach außen', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('gesperrt');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('gesperrt');
    });
    expect(ladeGedaechtnis(7, 42)).toEqual({});
    speichereGedaechtnis(7, 42, EINTRAG);
    expect(ladeGedaechtnis(7, 42)).toEqual(EINTRAG);
    expect(ladeGedaechtnis(7, 43)).toEqual({});
  });

  it('volles Kontingent bei vorhandenem Schlüssel: der neue Stand gilt, nicht der alte', () => {
    speichereGedaechtnis(7, 42, EINTRAG);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const neu = { ...EINTRAG, 'schwer|GEWITTER': { stufe: 'schwer' as const, gesehenAt: 2000 } };
    speichereGedaechtnis(7, 42, neu);
    expect(ladeGedaechtnis(7, 42)).toEqual(neu);
  });
});

describe('nach dem Abmelden und Wiederanmelden', () => {
  const extrem = { stufe: 'extrem' as const, ereignis: 'ORKANBÖEN' };
  const schwer = { stufe: 'schwer' as const, ereignis: 'DAUERREGEN' };
  const wire = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const MIN = 60_000;
  const jetzt = Date.now();
  /** „extrem“ vor 20 Minuten gerufen und gesehen, dann abgemeldet; der Ort steht seit einer Stunde. */
  const abgemeldet = () => {
    const { gedaechtnis } = erkenneNeue({}, [extrem], jetzt - 20 * MIN, wire(jetzt - 60 * MIN));
    speichereGedaechtnis(7, 42, gedaechtnis);
    markUnwetterGesehen(7, 42);
    clearWarnungen(() => true);
    return ladeGedaechtnis(7, 42);
  };

  it('ist „schwer“ am verlegten Ort keine Herabstufung und ruft', () => {
    const r = erkenneNeue(abgemeldet(), [schwer], jetzt, wire(jetzt - 10 * MIN));
    expect(r.neu).toBe(schwer);
  });

  it('ruft ohne Verlegung nichts neu, auch nicht die Herabstufung', () => {
    const seit = wire(jetzt - 60 * MIN);
    expect(erkenneNeue(abgemeldet(), [extrem], jetzt, seit).neu).toBeNull();
    expect(erkenneNeue(abgemeldet(), [schwer], jetzt, seit).neu).toBeNull();
  });

  it('gilt eine Verlegung in derselben Sekunde als Verlegung: lieber ein Ruf mehr', () => {
    expect(erkenneNeue(abgemeldet(), [schwer], jetzt, wire(jetzt - 20 * MIN)).neu).toBe(schwer);
  });
});
