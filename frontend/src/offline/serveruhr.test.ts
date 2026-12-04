import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  abonniereServeruhr,
  angezeigterVersatzMs,
  aufServeruhr,
  datenstandAufServeruhr,
  merkeServerzeit,
  serverJetzt,
  serverJetztMs,
  serveruhrVersatzMs,
  serveruhrVergessenFuerTests,
} from './serveruhr';

const SERVER = Date.parse('2026-10-01T10:00:00Z');
const MINUTE = 60_000;

/** Antwort, deren `Date` die Serverzeit `serverMs` nennt (Sekunden abgeschnitten wie bei hyper). */
function antwort(serverMs: number, weitere: Record<string, string> = {}): Response {
  return new Response(null, {
    headers: { Date: new Date(serverMs).toUTCString(), ...weitere },
  });
}

/** Abstand von `serverJetzt()` zur Serverzeit `SERVER` in ms. */
function abweichung(): number {
  return serverJetzt().valueOf() - SERVER;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  serveruhrVergessenFuerTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Versatz zur Serveruhr (LFH-705)', () => {
  it('rechnet eine 5 min vorgehende Geräteuhr auf die Serverzeit zurück', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
  });

  it('rechnet auch eine nachgehende Geräteuhr vor', () => {
    vi.setSystemTime(SERVER - 3 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
  });

  it('nimmt die Mitte der Sekunde, weil Date abgeschnitten ist', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER + 900)); // Date nennt 10:00:00, nicht 10:00:00.900
    expect(abweichung()).toBe(500);
  });

  it('ohne Messung gilt die Geräteuhr', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    expect(abweichung()).toBe(5 * MINUTE);
  });

  it('korrigiert unterhalb der Rauschgrenze von 5 s nicht', () => {
    vi.setSystemTime(SERVER + 3_000);
    merkeServerzeit(antwort(SERVER));
    expect(abweichung()).toBe(3_000);
  });

  it('korrigiert ab der Rauschgrenze', () => {
    vi.setSystemTime(SERVER + 6_000);
    merkeServerzeit(antwort(SERVER));
    expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
  });

  it('die jüngste Messung ersetzt die ältere', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    // Die Geräteuhr wird gestellt und geht jetzt 2 min nach.
    vi.setSystemTime(SERVER - 2 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
  });

  it('nimmt den Empfangszeitpunkt der Antwort, nicht den Aufrufzeitpunkt', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE + 10_000);
    merkeServerzeit(antwort(SERVER), SERVER + 5 * MINUTE);
    // Seit dem Empfang sind 10 s vergangen, auch auf der Serveruhr.
    expect(serverJetzt().valueOf() - (SERVER + 10_000)).toBe(500);
  });

  it('übersteht ein Neuladen über localStorage', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    serveruhrVergessenFuerTests({ speicherBehalten: true });
    expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
  });

  it('nimmt die jüngere Messung eines anderen Tabs aus localStorage', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER)); // dieser Tab: Versatz −5 min
    // Eine Minute später misst ein anderer Tab einen anderen Versatz (−2 min).
    vi.setSystemTime(SERVER + 6 * MINUTE);
    localStorage.setItem(
      'lifeline-serveruhr',
      JSON.stringify({ versatzMs: -2 * MINUTE, gemessenAt: Date.now() }),
    );
    expect(serverJetzt().valueOf()).toBe(Date.now() - 2 * MINUTE);
  });

  it('behält die eigene Messung, wenn localStorage eine ältere trägt', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    localStorage.setItem(
      'lifeline-serveruhr',
      JSON.stringify({ versatzMs: -2 * MINUTE, gemessenAt: Date.now() - 60_000 }),
    );
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('QuotaExceeded'); // die eigene Messung landet nur im Speicher
    });
    merkeServerzeit(antwort(SERVER));
    vi.restoreAllMocks();
    expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
  });

  it('vergisst den Versatz nach 24 h', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    serveruhrVergessenFuerTests({ speicherBehalten: true });
    vi.setSystemTime(SERVER + 5 * MINUTE + 24 * 60 * MINUTE + 1);
    expect(serverJetzt().valueOf()).toBe(Date.now());
  });

  it('ein Messwert aus der Zukunft der Geräteuhr gilt nicht', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    serveruhrVergessenFuerTests({ speicherBehalten: true });
    // Die Uhr wurde zurückgestellt: das Alter der Messung ist negativ und nicht bestimmbar.
    vi.setSystemTime(SERVER);
    expect(serverJetzt().valueOf()).toBe(Date.now());
  });

  it('verwirft einen unlesbaren gespeicherten Wert', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    localStorage.setItem('lifeline-serveruhr', '{kaputt');
    expect(abweichung()).toBe(5 * MINUTE);
    localStorage.setItem('lifeline-serveruhr', JSON.stringify({ versatzMs: 'x', gemessenAt: 1 }));
    expect(abweichung()).toBe(5 * MINUTE);
  });

  it('ein werfender localStorage bricht nichts', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceeded');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    try {
      expect(() => merkeServerzeit(antwort(SERVER))).not.toThrow();
      // Die Messung im Speicher gilt trotzdem.
      expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('misst nicht ohne oder mit unlesbarem Date', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(new Response(null));
    merkeServerzeit(new Response(null, { headers: { Date: 'gestern' } }));
    expect(abweichung()).toBe(5 * MINUTE);
  });
});

describe('Antworten aus dem Browser-Cache (LFH-705, D2)', () => {
  const NICHT_GEMESSEN: Record<string, Record<string, string>> = {
    'max-age > 0': { 'Cache-Control': 'private, max-age=300' },
    's-maxage > 0': { 'Cache-Control': 'public, s-maxage=60' },
    immutable: { 'Cache-Control': 'public, immutable' },
    Expires: { Expires: 'Thu, 01 Oct 2026 11:00:00 GMT' },
    'Last-Modified (heuristische Frische)': { 'Last-Modified': 'Wed, 30 Sep 2026 10:00:00 GMT' },
  };
  for (const [fall, kopf] of Object.entries(NICHT_GEMESSEN)) {
    it(`misst nicht bei ${fall}`, () => {
      vi.setSystemTime(SERVER + 5 * MINUTE);
      merkeServerzeit(antwort(SERVER, kopf));
      expect(abweichung()).toBe(5 * MINUTE);
    });
  }

  const GEMESSEN: Record<string, Record<string, string>> = {
    'ohne Cache-Header': {},
    'no-cache mit Last-Modified': {
      'Cache-Control': 'no-cache',
      'Last-Modified': 'Wed, 30 Sep 2026 10:00:00 GMT',
    },
    'no-store': { 'Cache-Control': 'no-store' },
    'max-age=0 mit Expires': {
      'Cache-Control': 'max-age=0',
      Expires: 'Thu, 01 Oct 2026 11:00:00 GMT',
    },
    'nur ETag': { ETag: '"abc"' },
  };
  for (const [fall, kopf] of Object.entries(GEMESSEN)) {
    it(`misst ${fall}`, () => {
      vi.setSystemTime(SERVER + 5 * MINUTE);
      merkeServerzeit(antwort(SERVER, kopf));
      expect(Math.abs(abweichung())).toBeLessThanOrEqual(1_000);
    });
  }
});

describe('Seltener in localStorage schreiben (LFH-942, design.md D4)', () => {
  const SCHLUESSEL = 'lifeline-serveruhr';

  function zaehleSchreiben() {
    const echt = Storage.prototype.setItem;
    return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      k: string,
      v: string,
    ) {
      echt.call(this, k, v);
    });
  }
  const schreibungen = (spion: ReturnType<typeof zaehleSchreiben>) =>
    spion.mock.calls.filter(([k]) => k === SCHLUESSEL).length;

  afterEach(() => vi.restoreAllMocks());

  it('50 Antworten mit stabilem Versatz schreiben höchstens einmal', () => {
    const spion = zaehleSchreiben();
    for (let i = 0; i < 50; i++) {
      // Je Antwort 5 s weiter, auf beiden Uhren: der Versatz bleibt stabil.
      vi.setSystemTime(SERVER + 5 * MINUTE + i * 5_000);
      merkeServerzeit(antwort(SERVER + i * 5_000));
    }
    expect(schreibungen(spion)).toBe(1);
  });

  it('ein Versatzsprung über 1 s schreibt sofort', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    const spion = zaehleSchreiben();
    // Die Geräteuhr wird 2 min vorgestellt.
    vi.setSystemTime(SERVER + 7 * MINUTE + 1_000);
    merkeServerzeit(antwort(SERVER + 1_000));
    expect(schreibungen(spion)).toBe(1);
    const gespeichert = JSON.parse(localStorage.getItem(SCHLUESSEL)!);
    expect(gespeichert.versatzMs).toBe(-7 * MINUTE + 500);
  });

  it('eine Abweichung bis 1 s schreibt nicht', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    const spion = zaehleSchreiben();
    vi.setSystemTime(SERVER + 5 * MINUTE + 60_000 + 900);
    merkeServerzeit(antwort(SERVER + 60_000));
    expect(schreibungen(spion)).toBe(0);
  });

  it('eine gespeicherte Messung älter als 10 min wird erneuert', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    const spion = zaehleSchreiben();
    vi.setSystemTime(SERVER + 15 * MINUTE);
    merkeServerzeit(antwort(SERVER + 10 * MINUTE));
    expect(schreibungen(spion)).toBe(0);
    vi.setSystemTime(SERVER + 15 * MINUTE + 1_000);
    merkeServerzeit(antwort(SERVER + 10 * MINUTE + 1_000));
    expect(schreibungen(spion)).toBe(1);
    expect(JSON.parse(localStorage.getItem(SCHLUESSEL)!).gemessenAt).toBe(Date.now());
  });

  it('eine frische Messung eines anderen Tabs erspart das Schreiben', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    localStorage.setItem(
      SCHLUESSEL,
      JSON.stringify({ versatzMs: -5 * MINUTE + 500, gemessenAt: Date.now() - 60_000 }),
    );
    const spion = zaehleSchreiben();
    merkeServerzeit(antwort(SERVER));
    expect(schreibungen(spion)).toBe(0);
  });

  it('serverJetzt() nutzt weiter die jüngste Messung des Tabs, auch ungeschrieben', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    // 9 min später, Versatz genau 1 s anders: nicht geschrieben, im Tab aber übernommen.
    vi.setSystemTime(SERVER + 14 * MINUTE);
    merkeServerzeit(antwort(SERVER + 9 * MINUTE - 1_000));
    expect(JSON.parse(localStorage.getItem(SCHLUESSEL)!).gemessenAt).toBe(SERVER + 5 * MINUTE);
    expect(serverJetzt().valueOf() - Date.now()).toBe(-5 * MINUTE - 500);
  });
});

describe('Versatz für die Anzeige (LLH-2324)', () => {
  it('serveruhrVersatzMs nennt den Versatz, nach dem serverJetzt() rechnet', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    expect(serveruhrVersatzMs()).toBe(0);
    merkeServerzeit(antwort(SERVER));
    expect(serveruhrVersatzMs()).toBe(-5 * MINUTE + 500);
    expect(serverJetzt().valueOf()).toBe(Date.now() + serveruhrVersatzMs());
  });

  it('unter der Rauschgrenze ist der Versatz 0', () => {
    vi.setSystemTime(SERVER + 3_000);
    merkeServerzeit(antwort(SERVER));
    expect(serveruhrVersatzMs()).toBe(0);
  });

  it('meldet eine neue Messung den Abonnenten, Sekundenrauschen nicht', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    const gemeldet = vi.fn();
    const ab = abonniereServeruhr(gemeldet);
    try {
      expect(angezeigterVersatzMs()).toBe(0);
      merkeServerzeit(antwort(SERVER));
      expect(gemeldet).toHaveBeenCalledTimes(1);
      expect(angezeigterVersatzMs()).toBe(-5 * MINUTE + 500);
      // Eine Sekunde später, dieselbe Uhr: Rauschen des `Date`-Kopfs, keine Meldung.
      vi.setSystemTime(SERVER + 5 * MINUTE + 1_000);
      merkeServerzeit(antwort(SERVER + 1_900));
      expect(gemeldet).toHaveBeenCalledTimes(1);
      expect(angezeigterVersatzMs()).toBe(-5 * MINUTE + 500);
      // Die Geräteuhr wird gestellt: der Versatz fällt unter die Rauschgrenze, gemeldet wird 0.
      vi.setSystemTime(SERVER + 2_000);
      merkeServerzeit(antwort(SERVER + 2_000));
      expect(gemeldet).toHaveBeenCalledTimes(2);
      expect(angezeigterVersatzMs()).toBe(0);
    } finally {
      ab();
    }
  });

  it('meldet die Messung eines anderen Tabs über das storage-Ereignis', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    const gemeldet = vi.fn();
    const ab = abonniereServeruhr(gemeldet);
    try {
      expect(angezeigterVersatzMs()).toBe(0);
      const wert = JSON.stringify({ versatzMs: -5 * MINUTE, gemessenAt: Date.now() });
      localStorage.setItem('lifeline-serveruhr', wert);
      window.dispatchEvent(new StorageEvent('storage', { key: 'lifeline-serveruhr' }));
      expect(gemeldet).toHaveBeenCalledTimes(1);
      expect(angezeigterVersatzMs()).toBe(-5 * MINUTE);
      window.dispatchEvent(new StorageEvent('storage', { key: 'anderer-schluessel' }));
      expect(gemeldet).toHaveBeenCalledTimes(1);
    } finally {
      ab();
    }
  });

  it('aufServeruhr rechnet einen Gerätezeitstempel um und lässt 0 stehen', () => {
    expect(aufServeruhr(SERVER + 5 * MINUTE, -5 * MINUTE)).toBe(SERVER);
    expect(aufServeruhr(0, -5 * MINUTE)).toBe(0);
  });
});

describe('Serveruhr für Helfer, Druck und Übernahme (LLH-2417)', () => {
  it('serverJetztMs nennt dieselbe Zeit wie serverJetzt()', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    expect(serverJetztMs()).toBe(serverJetzt().valueOf());
    expect(serverJetztMs()).toBe(SERVER + 500);
  });

  it('datenstandAufServeruhr rechnet einen Datenstand um, ohne Stand gilt jetzt', () => {
    vi.setSystemTime(SERVER + 5 * MINUTE);
    merkeServerzeit(antwort(SERVER));
    // Abgerufen vor 2 min Gerätezeit.
    expect(datenstandAufServeruhr(SERVER + 3 * MINUTE).valueOf()).toBe(SERVER - 2 * MINUTE + 500);
    expect(datenstandAufServeruhr(0).valueOf()).toBe(SERVER + 500);
    expect(datenstandAufServeruhr(undefined).valueOf()).toBe(SERVER + 500);
  });

  it('liest eine neue Messung eines anderen Tabs trotz Zwischenspeicher sofort', () => {
    const SCHLUESSEL = 'lifeline-serveruhr';
    vi.setSystemTime(SERVER + 5 * MINUTE);
    localStorage.setItem(
      SCHLUESSEL,
      JSON.stringify({ versatzMs: -5 * MINUTE, gemessenAt: Date.now() - 60_000 }),
    );
    expect(serverJetztMs()).toBe(SERVER);
    expect(serverJetztMs()).toBe(SERVER);
    localStorage.setItem(
      SCHLUESSEL,
      JSON.stringify({ versatzMs: -4 * MINUTE, gemessenAt: Date.now() - 30_000 }),
    );
    expect(serverJetztMs()).toBe(SERVER + MINUTE);
  });
});
