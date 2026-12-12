/**
 * LLH-2493 (ADR-0165): ein gekoppeltes Gerät startet ohne Netz aus seinem eigenen Stand. Ohne
 * Serverbestätigung übernimmt es keine Konten früherer Kopplungen (LLH-1331), und eine 401 nach
 * der Rückkehr des Servers räumt die Platte.
 *
 * Bewusst mit nacktem `render` statt `renderMitProviders`: der Test-Rahmen bringt selbst einen
 * AuthProvider mit.
 */
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import type { MeAntwort } from '../api/types';
import { setzeErwartetenBenutzer } from '../api/client';
import { merkeGeraet } from '../geraet/geraetMarke';
import {
  lagebildAnlegen,
  lagebildLesen,
  lagebildLoeschenPlatte,
} from '../offline/lagebildSpeicher';
import { AuthProvider, useAuth } from './AuthContext';
import { setzeSpeicherKennung } from './identitaet';
import { BENUTZER_PRUEFEN, sitzungsMeldungZuruecksetzen } from './sitzungsEvent';

const kopplung = vi.hoisted(() => ({ bestaetigt: vi.fn() }));
vi.mock('../offline/fruehereKopplung', async (original) => {
  const echt = await original<typeof import('../offline/fruehereKopplung')>();
  return {
    ...echt,
    confirmGeraetKonto: (...args: Parameters<typeof echt.confirmGeraetKonto>) => {
      kopplung.bestaetigt(...args);
      return echt.confirmGeraetKonto(...args);
    },
  };
});

const TABLET = {
  id: 9,
  benutzername: 'geraet-3',
  anzeigename: 'UHS Nord · Tablet 1',
  system_rolle: 'keine',
  org_rolle: 'keine',
  aktiv: true,
  erstellt_at: '2026-12-01 10:00:00',
  geraet: {
    kopplung_id: 3,
    einsatz_id: 5,
    ansicht: 'uhs-tablet',
    bezeichnung: 'Tablet 1',
    laeuft_ab_at: '2099-01-01T00:00:00Z',
    stelle_id: 2,
    uhs_id: 2,
  },
} as unknown as MeAntwort;

/** `TABLET`, 401 oder Netzfehler. */
let sitzung: 'tablet' | 'abgelaufen' | 'netz';
/** Ende der Kopplung, wie der Server es gerade nennt. */
let ende: string;

beforeEach(() => {
  ende = TABLET.geraet!.laeuft_ab_at;
  server.use(
    http.get('/api/auth/me', () => {
      if (sitzung === 'netz') return HttpResponse.error();
      if (sitzung === 'abgelaufen') return HttpResponse.json({ error: 'x' }, { status: 401 });
      return HttpResponse.json({ ...TABLET, geraet: { ...TABLET.geraet!, laeuft_ab_at: ende } });
    }),
  );
});

afterEach(async () => {
  cleanup();
  sitzungsMeldungZuruecksetzen();
  setzeErwartetenBenutzer(null);
  setzeSpeicherKennung(undefined);
  merkeGeraet(false);
  kopplung.bestaetigt.mockReset();
  await lagebildLoeschenPlatte();
});

function Sonde() {
  const { benutzer, laedt, geraet } = useAuth();
  return (
    <div>
      <span data-testid="laedt">{laedt ? 'lädt' : 'fertig'}</span>
      <span data-testid="name">{benutzer ? benutzer.anzeigename : 'anonym'}</span>
      <span data-testid="ansicht">{geraet?.ansicht ?? '—'}</span>
    </div>
  );
}

async function starte() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Sonde />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('laedt')).toHaveTextContent('fertig'));
}

async function geraetStandAnlegen() {
  await lagebildAnlegen({
    benutzer: TABLET,
    bestaetigtAt: Date.now(),
    buster: __APP_VERSION__,
    client: {
      timestamp: Date.now(),
      buster: __APP_VERSION__,
      clientState: { queries: [], mutations: [] },
    },
  });
  merkeGeraet(true);
}

describe('Gerät startet ohne Netz (LLH-2493)', () => {
  it('meldet das Gerät aus seinem Stand an, ohne frühere Konten zu übernehmen', async () => {
    await geraetStandAnlegen();
    sitzung = 'netz';
    await starte();
    expect(screen.getByTestId('name')).toHaveTextContent('UHS Nord · Tablet 1');
    expect(screen.getByTestId('ansicht')).toHaveTextContent('uhs-tablet');
    expect(kopplung.bestaetigt).not.toHaveBeenCalled();
  });

  it('räumt die Platte, wenn der Server danach die Sitzung ablehnt', async () => {
    await geraetStandAnlegen();
    sitzung = 'netz';
    await starte();
    // Vorbedingung: das Gerät ist aus seinem Stand angemeldet, der Kopf liegt auf der Platte.
    expect(screen.getByTestId('name')).toHaveTextContent('UHS Nord · Tablet 1');
    expect(await lagebildLesen()).toBeDefined();
    sitzung = 'abgelaufen';
    act(() => void window.dispatchEvent(new Event(BENUTZER_PRUEFEN)));
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('anonym'));
    await waitFor(async () => expect(await lagebildLesen()).toBeUndefined());
  });

  it('übernimmt frühere Konten weiter, wenn der Server das Gerät bestätigt', async () => {
    sitzung = 'tablet';
    await starte();
    expect(screen.getByTestId('ansicht')).toHaveTextContent('uhs-tablet');
    // Speicherkennung je Konto und instanzweit (LLH-2378); das Tablet hier trägt keine.
    expect(kopplung.bestaetigt).toHaveBeenCalledWith(9, TABLET.geraet, undefined, undefined);
  });

  it('schreibt ein verlängertes Ende der Kopplung in den Kopf (Review LLH-2493)', async () => {
    sitzung = 'tablet';
    ende = '2099-01-01T00:00:00Z';
    await starte();
    await waitFor(async () =>
      expect((await lagebildLesen())?.benutzer.geraet?.laeuft_ab_at).toBe(ende),
    );
    ende = '2099-06-01T00:00:00Z';
    act(() => void window.dispatchEvent(new Event(BENUTZER_PRUEFEN)));
    await waitFor(async () =>
      expect((await lagebildLesen())?.benutzer.geraet?.laeuft_ab_at).toBe('2099-06-01T00:00:00Z'),
    );
  });
});
