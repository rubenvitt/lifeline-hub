import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { einsatzKeys } from '../api/queryKeys';
import type {
  EinsatzFahrzeug,
  Einheit,
  ExterneStelle,
  Fahrzeug,
  KrankenhausAuswahl,
} from '../api/types';
import { AuthProvider } from '../auth/AuthContext';
import { adminFixture, benutzerFixture, freigabenFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { neuerQueryClient } from '../test/utils';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import {
  externeStellenAlsVorschlaege,
  fahrzeugeAlsVorschlaege,
  krankenhaeuserAlsVorschlaege,
  funkrufnamenAusEinsatz,
  ladeZuletzt,
  merkeZuletzt,
  useExterneStellenQuelle,
  useFunkrufnamenEinsatz,
  useZuletztQuelle,
  ZULETZT_MAX,
  zuletztRaeumen,
} from './vorschlagsquellen';

const fz = (f: Partial<EinsatzFahrzeug>) => f as EinsatzFahrzeug;
const stamm = (f: Partial<Fahrzeug>) => f as Fahrzeug;
const stelle = (s: Partial<ExterneStelle>) =>
  ({ aktiv: true, zustaendig: false, art: 'sonstige', ...s }) as ExterneStelle;

describe('funkrufnamenAusEinsatz', () => {
  it('Fahrzeuge mit OPTA in Klammern und Einheiten, ohne Doppel, alphabetisch; Demo markiert', () => {
    expect(
      funkrufnamenAusEinsatz(
        [
          fz({ id: 1, funkrufname: 'Zebra', opta: 'Z 1', ist_demo: false }),
          fz({ id: 2, funkrufname: 'Demo-RTW', opta: null, ist_demo: true }),
        ],
        [{ id: 9, name: 'Anton' } as Einheit, { id: 8, name: 'Anton' } as Einheit],
      ),
    ).toEqual([
      { label: 'Anton', wert: 'Anton' },
      { label: 'Demo-RTW', wert: 'Demo-RTW', demo: true },
      { label: 'Zebra (Z 1)', wert: 'Zebra (Z 1)' },
    ]);
  });
});

describe('fahrzeugeAlsVorschlaege', () => {
  it('nimmt den Funkrufnamen wie im Einsatz (mit OPTA), trägt die Referenz und die Demo-Marke', () => {
    expect(
      fahrzeugeAlsVorschlaege([
        stamm({ id: 3, funkrufname: 'ELW 1', opta: '11/10', ist_demo: false }),
        stamm({ id: 4, funkrufname: 'Demo-ELW', opta: null, ist_demo: true }),
      ]),
    ).toEqual([
      {
        label: 'ELW 1 (11/10)',
        wert: 'ELW 1 (11/10)',
        ref: { quelle: 'fahrzeugeStammdaten', id: 3 },
      },
      {
        label: 'Demo-ELW',
        wert: 'Demo-ELW',
        ref: { quelle: 'fahrzeugeStammdaten', id: 4 },
        demo: true,
      },
    ]);
  });
});

describe('externeStellenAlsVorschlaege', () => {
  it('Bezeichnung und, wenn gepflegt, Funkrufname; inaktive Stellen fallen weg', () => {
    expect(
      externeStellenAlsVorschlaege([
        stelle({ id: 1, bezeichnung: 'ILS Musterkreis', funkrufname: 'Leitstelle Musterkreis' }),
        stelle({ id: 2, bezeichnung: 'Polizei', aktiv: false }),
      ]),
    ).toEqual([
      {
        label: 'ILS Musterkreis',
        wert: 'ILS Musterkreis',
        ref: { quelle: 'externeStellen', id: 1 },
      },
      {
        label: 'Leitstelle Musterkreis · ILS Musterkreis',
        wert: 'Leitstelle Musterkreis',
        ref: { quelle: 'externeStellen', id: 1 },
      },
    ]);
  });
});

describe('krankenhaeuserAlsVorschlaege (LLH-2551)', () => {
  const KH: KrankenhausAuswahl[] = [
    { id: 1, name: 'Klinikum Nord', location: 'Nordstadt', specialties: ['innere'] },
    { id: 2, name: 'Kinderklinik', specialties: ['kinder', 'unfallchirurgie'] },
    { id: 3, name: 'St. Marien', location: 'Süd', specialties: [] },
    { id: 4, name: 'Unfallklinik', specialties: ['unfallchirurgie'] },
  ];

  it('die zur Fachrichtung passenden zuerst, sonst in der Folge des Servers; übernommen wird der Name', () => {
    const v = krankenhaeuserAlsVorschlaege(KH, 'unfallchirurgie');
    expect(v.map((x) => x.wert)).toEqual([
      'Kinderklinik',
      'Unfallklinik',
      'Klinikum Nord',
      'St. Marien',
    ]);
    expect(v.map((x) => x.label)).toEqual([
      'Kinderklinik · Unfallchirurgie',
      'Unfallklinik · Unfallchirurgie',
      'Klinikum Nord · Nordstadt',
      'St. Marien · Süd',
    ]);
    expect(v[0].ref).toEqual({ quelle: 'krankenhaeuser', id: 2 });
  });

  it('ohne Fachrichtung am Transport bleibt die Folge des Servers', () => {
    expect(krankenhaeuserAlsVorschlaege(KH, null).map((x) => x.wert)).toEqual([
      'Klinikum Nord',
      'Kinderklinik',
      'St. Marien',
      'Unfallklinik',
    ]);
    expect(krankenhaeuserAlsVorschlaege([], 'kinder')).toEqual([]);
  });
});

describe('Zuletzt verwendet (am Gerät)', () => {
  it('merkt neueste vorn, ohne Doppel und Leeres, höchstens ZULETZT_MAX', () => {
    merkeZuletzt('funkrufname', 'ELW 1', '  ');
    merkeZuletzt('funkrufname', 'Polizei', 'elw 1 ');
    expect(ladeZuletzt('funkrufname')).toEqual(['elw 1', 'Polizei']);
    for (let i = 0; i < ZULETZT_MAX + 3; i++) merkeZuletzt('funkrufname', `Stelle ${i}`);
    expect(ladeZuletzt('funkrufname')).toHaveLength(ZULETZT_MAX);
    expect(ladeZuletzt('funkrufname')[0]).toBe(`Stelle ${ZULETZT_MAX + 2}`);
  });

  it('übersteht einen fremden Wert im Speicher und das Räumen beim Abmelden', () => {
    localStorage.setItem('lfh:stammdatenfeld:zuletzt:funkrufname', '{kaputt');
    expect(ladeZuletzt('funkrufname')).toEqual([]);
    merkeZuletzt('funkrufname', 'ELW 1');
    merkeZuletzt('anderes', 'X');
    zuletztRaeumen();
    expect(ladeZuletzt('funkrufname')).toEqual([]);
    expect(ladeZuletzt('anderes')).toEqual([]);
  });

  it('die Quelle folgt dem Merken ohne Neuladen', () => {
    const { result } = renderHook(() => useZuletztQuelle('funkrufname'));
    expect(result.current.eintraege).toEqual([]);
    act(() => merkeZuletzt('funkrufname', 'ELW 1'));
    expect(result.current).toMatchObject({
      id: 'zuletztVerwendet',
      gruppe: 'zuletzt',
      eintraege: [{ label: 'ELW 1', wert: 'ELW 1' }],
    });
  });
});

describe('useExterneStellenQuelle', () => {
  function wrapper(client = neuerQueryClient()) {
    return ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  }

  it('bietet die Übernahme mit Stammdaten-Recht an und legt als „Sonstige“ an', async () => {
    let angelegt: unknown;
    server.use(
      meHandler(adminFixture()),
      http.get('/api/external-agencies', () => HttpResponse.json([])),
      http.post('/api/external-agencies', async ({ request }) => {
        angelegt = await request.json();
        return HttpResponse.json(stelle({ id: 77, bezeichnung: 'Polizei' }), { status: 201 });
      }),
    );
    const { result } = renderHook(() => useExterneStellenQuelle({ uebernahme: true }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.uebernahme?.gesperrt).toBeNull());
    expect(result.current.uebernahme?.ziel).toBe('Externe Stellen');
    await expect(result.current.uebernahme!.anlegen('Polizei')).resolves.toMatchObject({ id: 77 });
    expect(angelegt).toEqual({ bezeichnung: 'Polizei', art: 'sonstige' });
  });

  it('sperrt die Übernahme ohne Recht mit dem Grund der Stammdaten-Seiten', async () => {
    server.use(
      meHandler(benutzerFixture({ id: 2, org_rolle: 'fuehrungskraft' })),
      http.get('/api/external-agencies', () => HttpResponse.json([])),
    );
    const { result } = renderHook(() => useExterneStellenQuelle({ uebernahme: true }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.uebernahme?.gesperrt).toBe(STAMMDATEN_RECHTE_TEXT));
  });

  it('ohne Übernahme (ETB) nur Vorschläge', async () => {
    server.use(
      http.get('/api/external-agencies', () =>
        HttpResponse.json([stelle({ id: 1, bezeichnung: 'ILS Musterkreis' })]),
      ),
    );
    const { result } = renderHook(() => useExterneStellenQuelle({ uebernahme: false }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.eintraege).toHaveLength(1));
    expect(result.current.uebernahme).toBeUndefined();
  });
});

describe('useFunkrufnamenEinsatz', () => {
  function wrapper(client = neuerQueryClient()) {
    return ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }

  it('fragt Fahrzeuge und Einheiten nur mit Modulrecht ab (kein 403, LLH-1839)', async () => {
    const abgefragt: string[] = [];
    let freigabenGeladen = false;
    server.use(
      http.get('/api/incidents/4/module-access', () => {
        freigabenGeladen = true;
        return HttpResponse.json(
          freigabenFixture({ fahrzeuge: { zugriff: false }, einheiten: { zugriff: false } }),
        );
      }),
      http.get('/api/incidents/4/vehicles', () => {
        abgefragt.push('fahrzeuge');
        return HttpResponse.json([]);
      }),
      http.get('/api/incidents/4/units', () => {
        abgefragt.push('einheiten');
        return HttpResponse.json([]);
      }),
    );
    renderHook(() => useFunkrufnamenEinsatz(4), { wrapper: wrapper() });
    await waitFor(() => expect(freigabenGeladen).toBe(true));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(abgefragt).toEqual([]);
  });

  it('zeigt nach Entzug des Modulrechts keine Namen aus dem Cache mehr', async () => {
    const client = neuerQueryClient();
    client.setQueryData(einsatzKeys.einheiten(4), [{ id: 1, name: 'Florian 3' } as Einheit]);
    server.use(
      http.get('/api/incidents/4/module-access', () =>
        HttpResponse.json(
          freigabenFixture({ fahrzeuge: { zugriff: false }, einheiten: { zugriff: false } }),
        ),
      ),
    );
    const { result } = renderHook(() => useFunkrufnamenEinsatz(4), { wrapper: wrapper(client) });
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.modulFreigaben(4))?.status).toBe('success'),
    );
    expect(result.current).toEqual([]);
  });

  it('schlägt mit Modulrecht Funkrufnamen aus Fahrzeugen und Einheiten vor', async () => {
    server.use(
      http.get('/api/incidents/4/module-access', () => HttpResponse.json(freigabenFixture())),
      http.get('/api/incidents/4/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/4/units', () =>
        HttpResponse.json([{ id: 1, name: 'Florian 3' } as Einheit]),
      ),
    );
    const { result } = renderHook(() => useFunkrufnamenEinsatz(4), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.map((v) => v.wert)).toEqual(['Florian 3']));
  });
});
