/**
 * LLH-2322: Eine Stunde vor der Höchstdauer fragt ein Hinweis einmal je Tab, ob die Person ihre
 * Anmeldung erneuern will. „Erneuern“ öffnet die Anmeldung in einem schließbaren Dialog über der
 * sichtbaren Seite; ihre Eingaben bleiben.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import type { SitzungsBenutzer } from './identitaet';
import { erneuernSchliessen, leseErneuernOffen, oeffneErneuern } from './anmeldungEndet';
import SitzungErneuernDialog from './SitzungErneuernDialog';

const STUNDE = 3_600_000;
function wire(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

let benutzer: SitzungsBenutzer;
let versatz = 0;
let online = true;
const login = vi.fn();

vi.mock('./AuthContext', async (echt) => ({
  ...(await echt<typeof import('./AuthContext')>()),
  useAuth: () => ({
    benutzer,
    unterbrechung: null,
    login,
    passwortFestlegen: vi.fn(),
    aktualisiere: vi.fn(),
  }),
}));
vi.mock('../offline/useServeruhrVersatz', () => ({ useServeruhrVersatz: () => versatz }));
vi.mock('../offline/useOnline', () => ({ useOnline: () => online }));

function person(endet: string): SitzungsBenutzer {
  return {
    id: 1,
    anzeigename: 'Anna Admin',
    benutzername: 'anna',
    sitzung_endet_spaetestens: endet,
  } as SitzungsBenutzer;
}

function zeige() {
  return render(
    <MemoryRouter>
      <SitzungErneuernDialog />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  versatz = 0;
  online = true;
  login.mockReset();
  login.mockResolvedValue({ status: 'ok' });
  server.use(
    http.get('/api/auth/providers', () =>
      HttpResponse.json([
        { id: 'passwort', typ: 'passwort', anzeigename: 'Passwort', aktiviert: true },
        { id: 'firma', typ: 'oidc', anzeigename: 'Firmen-SSO', aktiviert: true },
      ]),
    ),
  );
});

afterEach(() => {
  erneuernSchliessen();
});

describe('SitzungErneuernDialog (LLH-2322)', () => {
  it('eine Stunde vorher fragt der Hinweis einmal; „Später“ schließt ihn für diesen Tab', async () => {
    benutzer = person(wire(Date.now() + 50 * 60_000));
    const { rerender } = zeige();
    expect(await screen.findByText('Anmeldung endet bald')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneuern' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Später' }));
    await waitFor(() => expect(screen.queryByText('Anmeldung endet bald')).not.toBeInTheDocument());
    rerender(
      <MemoryRouter>
        <SitzungErneuernDialog />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Anmeldung endet bald')).not.toBeInTheDocument();
  });

  it('auf der App-Anmeldung fragt er nicht: die Seite bietet die Anmeldung selbst an', () => {
    benutzer = person(wire(Date.now() + 50 * 60_000));
    render(
      <MemoryRouter initialEntries={['/app-anmeldung?challenge=x']}>
        <SitzungErneuernDialog />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Anmeldung endet bald')).not.toBeInTheDocument();
  });

  it('mehr als eine Stunde vorher fragt er nicht', () => {
    benutzer = person(wire(Date.now() + 3 * STUNDE));
    zeige();
    expect(screen.queryByText('Anmeldung endet bald')).not.toBeInTheDocument();
  });

  it('rechnet mit der Serveruhr, nicht mit der Uhr des Geräts', async () => {
    // Das Gerät meint drei Stunden, der Server ist zwei Stunden weiter: noch eine Stunde.
    versatz = 2 * STUNDE;
    benutzer = person(wire(Date.now() + 3 * STUNDE));
    zeige();
    expect(await screen.findByText('Anmeldung endet bald')).toBeInTheDocument();
  });

  it('„Erneuern“ zeigt die Anmeldung schließbar, mit vorbelegtem Namen; Erfolg schließt', async () => {
    benutzer = person(wire(Date.now() + 50 * 60_000));
    zeige();
    await userEvent.click(await screen.findByRole('button', { name: 'Erneuern' }));
    expect(leseErneuernOffen()).toBe(true);
    const dialog = await screen.findByRole('dialog', { name: 'Anmeldung erneuern' });
    expect(within(dialog).getByLabelText('Benutzername')).toHaveValue('anna');
    expect(within(dialog).getByText(/Verlässt die Seite/)).toBeInTheDocument();
    // Schließbar: wer gerade nicht erneuern will, arbeitet weiter.
    expect(dialog.closest('.ant-modal')?.querySelector('.ant-modal-close')).not.toBeNull();
    await userEvent.type(screen.getByLabelText('Passwort'), 'pw');
    await userEvent.click(screen.getByRole('button', { name: /^Anmelden$/ }));
    await waitFor(() => expect(login).toHaveBeenCalledWith('anna', 'pw'));
    await waitFor(() => expect(leseErneuernOffen()).toBe(false));
    // Nach dem Erneuern kommt auch der Hinweis nicht wieder.
    expect(screen.queryByText('Anmeldung endet bald')).not.toBeInTheDocument();
  });

  it('ohne Netz sagt der Dialog, dass Erneuern eine Verbindung braucht', async () => {
    online = false;
    benutzer = person(wire(Date.now() + 5 * STUNDE));
    zeige();
    oeffneErneuern();
    expect(await screen.findByText(/braucht eine Verbindung zum Server/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Passwort')).not.toBeInTheDocument();
  });
});
