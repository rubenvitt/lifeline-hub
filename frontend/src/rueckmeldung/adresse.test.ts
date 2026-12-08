import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  beendeHuelle,
  starteAndroidHuelle,
  starteIosHuelle,
  starteMacHuelle,
  starteWindowsHuelle,
} from '../test/huelle';
import type { RouteObject } from 'react-router';
import {
  RUECKMELDUNG_EMAIL,
  routenMuster,
  rueckmeldungsAngaben,
  rueckmeldungsMailto,
} from './adresse';

const routen: RouteObject[] = [
  {
    path: '/',
    children: [
      { path: '/login' },
      {
        path: '/einsatz/:id',
        children: [{ index: true }, { path: 'etb' }, { path: 'personen/:personId' }],
      },
      { path: '/geraet', children: [{ path: ':id', children: [{ path: 'br/:brId' }] }] },
      { path: '*' },
    ],
  },
];

describe('routenMuster (LLH-1549)', () => {
  it('ersetzt Kennungen durch die Platzhalter der Route', () => {
    expect(routenMuster(routen, '/einsatz/7f3a/etb')).toBe('/einsatz/:id/etb');
    expect(routenMuster(routen, '/einsatz/7f3a/personen/p-99')).toBe(
      '/einsatz/:id/personen/:personId',
    );
    expect(routenMuster(routen, '/geraet/abc/br/42')).toBe('/geraet/:id/br/:brId');
  });

  it('Index- und Fangrouten', () => {
    expect(routenMuster(routen, '/einsatz/7f3a')).toBe('/einsatz/:id');
    expect(routenMuster(routen, '/gibt/es/nicht')).toBe('/*');
    expect(routenMuster([{ path: '/login' }], '/anderes')).toBe('');
  });
});

describe('rueckmeldungsAngaben (LLH-2285)', () => {
  it('Version, Oberfläche und Muster je Zeile, ohne Kennungen', () => {
    const angaben = rueckmeldungsAngaben({
      version: '1.0.0-beta.1',
      pfad: '/einsatz/7f3a/etb',
      routen,
      huelle: true,
    });
    expect(angaben).toBe(
      'Version: 1.0.0-beta.1\nOberfläche: Desktop-App\nBereich der App: /einsatz/:id/etb',
    );
    expect(angaben).not.toContain('7f3a');
  });

  it('ohne Routen fehlt nur der Bereich', () => {
    const angaben = rueckmeldungsAngaben({
      version: '1.0.0',
      pfad: '/einsatz/7f3a',
      routen: null,
      huelle: false,
    });
    expect(angaben).toBe('Version: 1.0.0\nOberfläche: Browser');
  });

  it('am gekoppelten Gerät steht das Gerät vor der Oberfläche', () => {
    const angaben = rueckmeldungsAngaben({
      version: '1.0.0',
      pfad: '/',
      routen: null,
      huelle: false,
      geraet: true,
    });
    expect(angaben).toContain('Oberfläche: Gekoppeltes Gerät · Browser');
  });
});

describe('rueckmeldungsMailto (LLH-2285)', () => {
  const angaben = 'Version: 1.0.0\nOberfläche: Browser\nBereich der App: /einsatz/:id/etb';

  it('an die Rückmeldeadresse mit Betreff „Rückmeldung“', () => {
    const link = rueckmeldungsMailto(angaben);
    expect(RUECKMELDUNG_EMAIL).toBe('rueckmeldung@lifeline-hub.de');
    expect(link.startsWith('mailto:rueckmeldung@lifeline-hub.de?')).toBe(true);
    expect(link).toContain('subject=R%C3%BCckmeldung');
  });

  it('trägt die Angaben im Text, Umbrüche und Leerzeichen kodiert', () => {
    const link = rueckmeldungsMailto(angaben);
    expect(link).toContain('%0A');
    expect(link).not.toContain('+');
    const body = new URLSearchParams(link.split('?')[1]).get('body');
    expect(body?.startsWith(angaben)).toBe(true);
  });
});

describe('Oberfläche der Rückmeldung je Hülle (t39ltxxi)', () => {
  afterEach(beendeHuelle);

  const oberflaeche = () =>
    /^Oberfläche: (.*)$/m.exec(
      rueckmeldungsAngaben({ version: '1.0.0', pfad: '/', routen: null }),
    )?.[1];

  it('nennt in der iOS-Hülle die iOS-App (ausgeliefertes Init-Skript)', () => {
    starteIosHuelle({ bruecke: { postMessage: vi.fn() } });
    expect(oberflaeche()).toBe('iOS-App');
  });

  it('nennt in der Android-Hülle die Android-App (ausgeliefertes Init-Skript)', () => {
    starteAndroidHuelle({ bruecke: { postMessage: vi.fn() } });
    expect(oberflaeche()).toBe('Android-App');
  });

  it('nennt in einer Desktop-Hülle ohne Plattform (vor LLH-1982) weiter die Desktop-App', () => {
    starteMacHuelle(undefined, { ohneKennung: true });
    expect(oberflaeche()).toBe('Desktop-App');
  });

  it('nennt in der macOS-Hülle die Desktop-App (macOS)', () => {
    starteMacHuelle();
    expect(oberflaeche()).toBe('Desktop-App (macOS)');
  });

  it('nennt in der Windows-Hülle die Desktop-App (Windows)', () => {
    starteWindowsHuelle();
    expect(oberflaeche()).toBe('Desktop-App (Windows)');
  });

  it('nennt in einer Hülle mit unbekannter Plattform die Desktop-App', () => {
    starteWindowsHuelle(undefined, { platform: 'linux' });
    expect(oberflaeche()).toBe('Desktop-App');
  });

  it('nennt im Browser den Browser', () => {
    expect(oberflaeche()).toBe('Browser');
  });
});
