import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { merkeRouten } from '../rueckmeldung/adresse';
import { ERWARTETER_BENUTZER_HEADER, setzeErwartetenBenutzer } from './client';
import {
  CLIENT_FEHLER_MELDUNG_MAX,
  CLIENT_FEHLER_PFAD,
  CLIENT_FEHLER_STACK_MAX,
  meldeClientFehler,
} from './clientFehler';

/** Die Routen wie in `App.tsx`, verschachtelt: Muster entstehen erst über die Kette. */
const ROUTEN = [
  {
    path: '/',
    children: [
      {
        path: 'einsaetze/:id',
        children: [{ path: 'personen/:personId' }, { path: 'etb' }],
      },
    ],
  },
];

interface Bericht {
  route: string;
  version: string;
  meldung: string;
  stack: string;
}

let fetchMock: ReturnType<typeof vi.fn>;

function berichte(): Bericht[] {
  return fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));
}

beforeEach(() => {
  fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
  vi.stubGlobal('fetch', fetchMock);
  merkeRouten(ROUTEN);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setzeErwartetenBenutzer(null);
  merkeRouten([]);
});

describe('meldeClientFehler', () => {
  it('meldet jedes Fehlerobjekt genau einmal, auch bei doppeltem Aufruf', async () => {
    const fehler = new Error('kaputt');
    await meldeClientFehler(fehler, '/einsaetze/7/etb');
    await meldeClientFehler(fehler, '/einsaetze/7/etb');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await meldeClientFehler(new Error('kaputt'), '/einsaetze/7/etb');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('nennt das Routenmuster, nicht die Kennungen aus dem Pfad', async () => {
    await meldeClientFehler(new Error('kaputt'), '/einsaetze/7/personen/42?tab=x#oben');

    const [bericht] = berichte();
    expect(bericht.route).toBe('/einsaetze/:id/personen/:personId');
    const roh = (fetchMock.mock.calls[0][1] as RequestInit).body as string;
    expect(roh).not.toContain('/einsaetze/7');
    expect(roh).not.toContain('personen/42');
    expect(roh).not.toContain('tab=x');
  });

  it('schickt ohne passende Route ein leeres Muster statt des Pfads', async () => {
    merkeRouten([]);
    await meldeClientFehler(new Error('kaputt'), '/einsaetze/7/personen/42');

    expect(berichte()[0].route).toBe('');
  });

  // Die Grenzen selbst koppelt `tests/client_fehler.rs` an den Server: er liest sie aus dieser
  // Datei, eine einseitige Änderung wird dort rot.
  it('trägt Version, Fehlerart und Stack, gekürzt auf ihre Grenzen', async () => {
    const fehler = new Error('kaputt');
    fehler.name = 'm'.repeat(CLIENT_FEHLER_MELDUNG_MAX + 100);
    fehler.stack = 's'.repeat(CLIENT_FEHLER_STACK_MAX + 100);
    await meldeClientFehler(fehler, '/einsaetze/7/etb');

    const [bericht] = berichte();
    expect(bericht.version).toBe(__APP_VERSION__);
    expect(bericht.meldung).toBe('m'.repeat(CLIENT_FEHLER_MELDUNG_MAX));
    expect(bericht.stack).toBe('s'.repeat(CLIENT_FEHLER_STACK_MAX));
  });

  it('kürzt nach Zeichen und zerteilt kein Zeichen außerhalb der Grundebene', async () => {
    const fehler = new Error('kaputt');
    fehler.name = '🚑'.repeat(CLIENT_FEHLER_MELDUNG_MAX + 1);
    await meldeClientFehler(fehler, '/einsaetze/7/etb');

    expect(berichte()[0].meldung).toBe('🚑'.repeat(CLIENT_FEHLER_MELDUNG_MAX));
  });

  /**
   * LLH-2206 (Security-Review FE-06): die Meldung eines Wurfs kann Daten tragen
   * (`throw new Error(\`Person ${name} …\`)`). Gesendet wird nur die Fehlerart, und der Stack
   * verliert seine Kopfzeile `${name}: ${message}` (V8).
   */
  describe('ohne den Text des Wurfs (LLH-2206)', () => {
    it('sendet von einem Error nur die Art, der Stack beginnt beim ersten Aufrufort', async () => {
      await meldeClientFehler(
        new Error('Person Müller, Erika: Allergie Penicillin'),
        '/einsaetze/7/etb',
      );

      const [bericht] = berichte();
      expect(bericht.meldung).toBe('Error');
      expect(bericht.stack).toMatch(/^\s+at /);
      expect(JSON.stringify(bericht)).not.toContain('Müller');
      expect(JSON.stringify(bericht)).not.toContain('Penicillin');
    });

    it('lässt auch eine mehrzeilige Meldung ganz aus dem Stack', async () => {
      await meldeClientFehler(
        new TypeError('Person Müller\ngeboren 01.02.1970\nAllergie Penicillin'),
        '/einsaetze/7/etb',
      );

      const [bericht] = berichte();
      expect(bericht.meldung).toBe('TypeError');
      expect(bericht.stack).toMatch(/^\s+at /);
      for (const teil of ['Müller', '1970', 'Penicillin']) {
        expect(JSON.stringify(bericht)).not.toContain(teil);
      }
    });

    it('trifft die Kopfzeile auch, wenn die Art erst nach dem Bau benannt wird', async () => {
      // V8 schreibt die Kopfzeile beim Bau: `Error: …`, obwohl `name` danach anders lautet.
      class AbrufFehler extends Error {
        constructor(meldung: string) {
          super(meldung);
          this.name = 'AbrufFehler';
        }
      }
      await meldeClientFehler(new AbrufFehler('Person Müller'), '/einsaetze/7/etb');

      const [bericht] = berichte();
      expect(bericht.meldung).toBe('AbrufFehler');
      expect(JSON.stringify(bericht)).not.toContain('Müller');
    });

    it('behält einen Stack ohne Kopfzeile (Firefox, Safari)', async () => {
      const fehler = new Error('Person Müller');
      fehler.stack =
        'zeichne@https://lfh.example/assets/app.js:1:2\nrender@https://lfh.example/assets/app.js:3:4';
      await meldeClientFehler(fehler, '/einsaetze/7/etb');

      const [bericht] = berichte();
      expect(bericht.stack).toBe(fehler.stack);
      expect(JSON.stringify(bericht)).not.toContain('Müller');
    });

    it('sendet einen Stack nie, wenn er die Meldung anderswo trägt', async () => {
      const fehler = new Error('Person Müller');
      fehler.stack = 'zeichne@https://lfh.example/assets/app.js:1:2 Person Müller';
      await meldeClientFehler(fehler, '/einsaetze/7/etb');

      expect(berichte()[0].stack).toBe('');
    });

    it('sendet von einer geworfenen Zeichenkette nur die Art', async () => {
      await meldeClientFehler('Person Müller', '/einsaetze/7/etb');

      const [bericht] = berichte();
      expect(bericht.meldung).toBe('Wurf ohne Error-Objekt (string)');
      expect(bericht.stack).toBe('');
      expect(JSON.stringify(bericht)).not.toContain('Müller');
    });
  });

  it('sendet per POST mit keepalive, Sitzungscookie und den Schreibköpfen', async () => {
    setzeErwartetenBenutzer(5);
    await meldeClientFehler(new Error('kaputt'), '/einsaetze/7/etb');

    const [pfad, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(pfad).toBe(CLIENT_FEHLER_PFAD);
    expect(init.method).toBe('POST');
    expect(init.keepalive).toBe(true);
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      [ERWARTETER_BENUTZER_HEADER]: '5',
    });
  });

  it('meldet auch einen Wurf ohne Error-Objekt, ohne dessen Inhalt zu senden', async () => {
    await meldeClientFehler({ name: 'Erika Mustermann' }, '/einsaetze/7/etb');

    const [bericht] = berichte();
    expect(bericht.meldung).toBe('Wurf ohne Error-Objekt (object)');
    expect(JSON.stringify(bericht)).not.toContain('Mustermann');
  });

  it('wirft nicht, wenn das Netz fehlt oder der Server ablehnt', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(meldeClientFehler(new Error('offline'), '/einsaetze/7/etb')).resolves.toBe(
      undefined,
    );

    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })));
    await expect(meldeClientFehler(new Error('abgemeldet'), '/einsaetze/7/etb')).resolves.toBe(
      undefined,
    );

    fetchMock.mockImplementation(() => {
      throw new TypeError('fetch fehlt');
    });
    await expect(meldeClientFehler(new Error('synchron'), '/einsaetze/7/etb')).resolves.toBe(
      undefined,
    );
  });
});
