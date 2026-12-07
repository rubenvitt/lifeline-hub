import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { MemoryRouter } from 'react-router';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { setzeOnline } from '../test/utils';
import { listeOffeneAuftraege } from '../api/auftraege';
import AuftraegeListe from './AuftraegeListe';

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ benutzer: { id: 1 } }),
  useAuthOptional: () => ({ benutzer: { id: 1 } }),
}));
vi.mock('../api/auftraege', async (orig) => ({
  ...(await orig<typeof import('../api/auftraege')>()),
  listeOffeneAuftraege: vi.fn().mockResolvedValue([]),
}));

function renderListe() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={['/einsaetze/1/auftraege']}>
          <CommandPaletteProvider>
            <AuftraegeListe einsatzId={1} darfSchreiben />
          </CommandPaletteProvider>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>,
  );
}

describe('AuftraegeListe — ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('Kaltstart ohne Netz: Ladefehler mit erneutem Abruf statt endlosem Skelett', async () => {
    setzeOnline(false);
    renderListe();
    expect(await screen.findByText('Aufträge konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    expect(screen.queryByText('Keine Aufträge')).toBeNull();
    expect(listeOffeneAuftraege).not.toHaveBeenCalled();
  });
});

describe('AuftraegeListe — Leerzustand mit Fachzeile (LLH-2291)', () => {
  it('nennt unter „Keine Aufträge“ dieselbe Fachzeile wie der Umschalter der Seite', async () => {
    renderListe();
    expect(await screen.findByText('Keine Aufträge')).toBeInTheDocument();
    expect(
      screen.getByText('Eine Aufgabe an eine Stelle · quittiert, vollzogen, abgenommen'),
    ).toBeInTheDocument();
  });
});
