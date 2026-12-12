import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { adminFixture } from '../test/fixtures';
import { herkunftHandler } from '../test/stammdatenHerkunft';
import { wortkatalog } from '../zeichen/wortkatalog';
import ZeichenBegriffeTab from './ZeichenBegriffeTab';

const admin = adminFixture();
const nichtAdmin = adminFixture({ system_rolle: 'keiner' });
const rtw = wortkatalog().find((e) => e.id === 'rtw')!.zeichenSpec;

const begriffe = [
  {
    id: 4,
    kuerzel: 'GW-San',
    name: 'Gerätewagen Sanität',
    suchwoerter: ['Sanitätsdienst', 'Gerätewagen'],
    beschreibung: 'Fahrzeug · Sanität',
    zeichen_spec: rtw,
  },
];

function render(benutzer: typeof admin, liste: unknown[] = begriffe) {
  server.use(
    meHandler(benutzer),
    http.get('/api/symbol-terms', () => HttpResponse.json(liste)),
  );
  return renderMitProviders(<ZeichenBegriffeTab />);
}

describe('ZeichenBegriffeTab (LLH-2579)', () => {
  it('zeigt Kürzel, Name, Beschreibung, Suchwörter und das Zeichen', async () => {
    render(admin);
    const zeile = (await screen.findByText('GW-San')).closest('tr')!;
    expect(within(zeile).getByText('Gerätewagen Sanität')).toBeInTheDocument();
    expect(within(zeile).getByText('Fahrzeug · Sanität')).toBeInTheDocument();
    expect(within(zeile).getByText('Sanitätsdienst, Gerätewagen')).toBeInTheDocument();
    expect(zeile.querySelector('svg')).not.toBeNull();
  });

  it('leer: „Keine eigenen Begriffe“', async () => {
    render(admin, []);
    expect(await screen.findByText('Keine eigenen Begriffe')).toBeInTheDocument();
  });

  it('ein Begriff, der nicht zeichnet, trägt die Marke statt des Bilds', async () => {
    render(admin, [{ ...begriffe[0], zeichen_spec: 'kaputt' }]);
    const zeile = (await screen.findByText('GW-San')).closest('tr')!;
    expect(within(zeile).getByText('zeichnet nicht')).toBeInTheDocument();
  });

  it('Nicht-Admin: Anlegen gesperrt, keine Zeilenaktionen', async () => {
    render(nichtAdmin);
    await screen.findByText('GW-San');
    expect(screen.getByRole('button', { name: 'Begriff anlegen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
  });

  it('Admin löscht nach Rückfrage', async () => {
    let geloescht = false;
    server.use(
      http.delete('/api/symbol-terms/4', () => {
        geloescht = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    render(admin);
    await screen.findByText('GW-San');
    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    await user.click(await screen.findByRole('button', { name: 'Begriff löschen' }));
    await waitFor(() => expect(geloescht).toBe(true));
  });

  it('ein Begriff vom Hub ist nur lesbar', async () => {
    server.use(herkunftHandler({ zeichen_begriff: ['4'] }));
    render(admin);
    await screen.findByText('GW-San');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull());
  });
});
