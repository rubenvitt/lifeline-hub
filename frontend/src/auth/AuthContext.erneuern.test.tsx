/**
 * LLH-2322: Vor der Höchstdauer erneuert die angemeldete Person ihre Anmeldung im laufenden Tab.
 * Solange das Erneuern offen ist, übernimmt dieselbe Person ohne Räumen, eine andere Person lädt
 * die Seite neu (LFH-387). Ohne offenes Erneuern bleibt alles wie bisher: der Benutzerwechsel auf
 * `/login` (`AuthContext.test.tsx`) und die bloße Nachfrage über `aktualisiere()`.
 *
 * Nacktes `render` wie in `AuthContext.unterbrechung.test.tsx`.
 */
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { setzeErwartetenBenutzer } from '../api/client';
import { lagebildLesen, lagebildLoeschenPlatte } from '../offline/lagebildSpeicher';
import { AuthProvider, useAuth } from './AuthContext';
import {
  BENUTZER_PRUEFEN,
  SITZUNG_WIEDERHERGESTELLT,
  sitzungsMeldungZuruecksetzen,
} from './sitzungsEvent';
import { sitzungEntsperren } from './sitzungsSperre';
import { erneuernSchliessen, leseErneuernOffen, oeffneErneuern } from './anmeldungEndet';
import * as neuLaden from './seiteNeuLaden';
import * as webPush from '../alarm/webPush';
import * as geraetRaeumung from '../offline/geraetRaeumung';

const anna = {
  id: 1,
  anzeigename: 'Anna Admin',
  benutzername: 'anna',
  system_rolle: 'admin',
  org_rolle: 'keine',
  aktiv: true,
  erstellt_at: '2026-05-23 10:00:00',
};
const bruno = { ...anna, id: 2, anzeigename: 'Bruno Beispiel', benutzername: 'bruno' };

let sitzung: typeof anna;
let loginAls: typeof anna;
let qc: QueryClient;
let auth: ReturnType<typeof useAuth>;

beforeEach(() => {
  sitzung = anna;
  loginAls = anna;
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(sitzung)),
    http.post('/api/auth/login', () => {
      sitzung = loginAls;
      return HttpResponse.json(loginAls);
    }),
  );
  vi.spyOn(neuLaden, 'seiteNeuLaden').mockImplementation(() => {});
  vi.spyOn(webPush, 'pushAbgleichen').mockResolvedValue(undefined as never);
});

afterEach(async () => {
  cleanup();
  erneuernSchliessen();
  sitzungEntsperren('beendet');
  sitzungsMeldungZuruecksetzen();
  setzeErwartetenBenutzer(null);
  vi.restoreAllMocks();
  await lagebildLoeschenPlatte();
});

function Sonde() {
  auth = useAuth();
  return <span data-testid="name">{auth.benutzer ? auth.benutzer.anzeigename : 'anonym'}</span>;
}

async function starte() {
  qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <Sonde />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
  await waitFor(async () => expect(await lagebildLesen()).toBeDefined());
  vi.mocked(webPush.pushAbgleichen).mockClear();
  oeffneErneuern();
}

describe('Anmeldung erneuern im laufenden Tab (LLH-2322)', () => {
  it('erneuern derselben Person räumt weder Lagebild noch Gerätedaten', async () => {
    await starte();
    const alles = vi.spyOn(geraetRaeumung, 'geraetRaeumen');
    const tab = vi.spyOn(geraetRaeumung, 'geraetTabRaeumen');
    const invalidieren = vi.spyOn(qc, 'invalidateQueries');
    const wieder = vi.fn();
    window.addEventListener(SITZUNG_WIEDERHERGESTELLT, wieder);
    await act(() => auth.login('anna', 'pw'));
    window.removeEventListener(SITZUNG_WIEDERHERGESTELLT, wieder);
    expect(alles).not.toHaveBeenCalled();
    expect(tab).not.toHaveBeenCalled();
    expect(await lagebildLesen()).toBeDefined();
    expect(invalidieren).toHaveBeenCalledWith(undefined, { cancelRefetch: false });
    expect(wieder).toHaveBeenCalledTimes(1);
    expect(neuLaden.seiteNeuLaden).not.toHaveBeenCalled();
  });

  it('erneuern gleicht Web Push ab', async () => {
    await starte();
    await act(() => auth.login('anna', 'pw'));
    expect(webPush.pushAbgleichen).toHaveBeenCalledWith(1, { nurBeiBedarf: true });
  });

  it('andere Person im Erneuern lädt die Seite neu', async () => {
    await starte();
    loginAls = bruno;
    await act(() => auth.login('bruno', 'pw'));
    expect(neuLaden.seiteNeuLaden).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
  });

  it('der Passkey-Weg erneuert ebenso', async () => {
    await starte();
    const wieder = vi.fn();
    window.addEventListener(SITZUNG_WIEDERHERGESTELLT, wieder);
    await act(() => auth.aktualisiere());
    window.removeEventListener(SITZUNG_WIEDERHERGESTELLT, wieder);
    expect(wieder).toHaveBeenCalledTimes(1);
    expect(webPush.pushAbgleichen).toHaveBeenCalledWith(1, { nurBeiBedarf: true });
    // Die erste Anmeldung hat das Erneuern geschlossen; die Person öffnet es erneut.
    oeffneErneuern();
    sitzung = bruno;
    await act(() => auth.aktualisiere());
    expect(neuLaden.seiteNeuLaden).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
  });

  it('ohne offenes Erneuern ist eine Nachfrage kein Erneuern', async () => {
    await starte();
    erneuernSchliessen();
    const wieder = vi.fn();
    window.addEventListener(SITZUNG_WIEDERHERGESTELLT, wieder);
    await act(() => auth.aktualisiere());
    window.removeEventListener(SITZUNG_WIEDERHERGESTELLT, wieder);
    expect(wieder).not.toHaveBeenCalled();
  });

  it('jede Anmeldung derselben Person gleicht Web Push ab, auch ohne Erneuern (D10)', async () => {
    await starte();
    erneuernSchliessen();
    await act(() => auth.login('anna', 'pw'));
    expect(webPush.pushAbgleichen).toHaveBeenCalledWith(1, { nurBeiBedarf: true });
    vi.mocked(webPush.pushAbgleichen).mockClear();
    await act(() => auth.aktualisiere());
    expect(webPush.pushAbgleichen).toHaveBeenCalledWith(1, { nurBeiBedarf: true });
  });

  it('ein anderer Tab übernimmt die erneuerte Sitzung über die Prüfung', async () => {
    sitzung = {
      ...anna,
      sitzung: 'alt',
      sitzung_endet_spaetestens: '2026-12-07 10:00:00',
    } as typeof anna;
    await starte();
    erneuernSchliessen();
    sitzung = {
      ...anna,
      sitzung: 'neu',
      sitzung_endet_spaetestens: '2027-01-06 10:00:00',
    } as typeof anna;
    act(() => void window.dispatchEvent(new Event(BENUTZER_PRUEFEN)));
    await waitFor(() =>
      expect(auth.benutzer?.sitzung_endet_spaetestens).toBe('2027-01-06 10:00:00'),
    );
    expect(auth.benutzer?.sitzung).toBe('neu');
    expect(neuLaden.seiteNeuLaden).not.toHaveBeenCalled();
  });

  it('eine Unterbrechung schließt das offene Erneuern', async () => {
    await starte();
    expect(leseErneuernOffen()).toBe(true);
    act(() => void auth.unterbrechen());
    expect(leseErneuernOffen()).toBe(false);
  });

  it('eine Anmeldung im laufenden Tab schließt das Erneuern', async () => {
    await starte();
    await act(() => auth.login('anna', 'pw'));
    expect(leseErneuernOffen()).toBe(false);
  });
});
