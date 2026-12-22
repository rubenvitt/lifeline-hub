import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { MemoryRouter } from 'react-router';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { setzeOnline } from '../test/utils';
import { ladeAuftragKennzahlen, listeOffeneAuftraege } from '../api/auftraege';
import AuftraegeListe from './AuftraegeListe';

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ benutzer: { id: 1 } }),
  useAuthOptional: () => ({ benutzer: { id: 1 } }),
}));
vi.mock('../api/auftraege', async (orig) => ({
  ...(await orig<typeof import('../api/auftraege')>()),
  listeOffeneAuftraege: vi.fn().mockResolvedValue([]),
  ladeAuftragKennzahlen: vi.fn().mockRejectedValue(new Error('nicht im Test')),
}));

function renderListe(darfSchreiben = true, rechteGrund: string | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={['/einsaetze/1/auftraege']}>
          <CommandPaletteProvider>
            <AuftraegeListe einsatzId={1} darfSchreiben={darfSchreiben} rechteGrund={rechteGrund} />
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

/** Startfläche des leeren Bestands (LLH-2640, Variante A): erst mit gezähltem leerem Bestand. */
describe('AuftraegeListe — Startfläche (LLH-2640)', () => {
  const leer = () =>
    vi.mocked(ladeAuftragKennzahlen).mockResolvedValueOnce({
      offen: 0,
      abgeschlossen: 0,
    } as Awaited<ReturnType<typeof ladeAuftragKennzahlen>>);

  it('zeigt den Weg statt Leertext und Nullen; er öffnet „Auftrag erteilen“', async () => {
    leer();
    renderListe();
    expect(await screen.findByRole('heading', { name: 'Keine Aufträge' })).toBeInTheDocument();
    expect(screen.queryByText(/0 offen/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ersten Auftrag erteilen' }));
    expect(await screen.findByRole('dialog', { name: 'Auftrag erteilen' })).toBeInTheDocument();
  });

  it('ohne Schreibrecht steht der Weg gesperrt mit Grund', async () => {
    leer();
    renderListe(false, 'Einsatz abgeschlossen');
    const kachel = await screen.findByRole('button', { name: 'Ersten Auftrag erteilen' });
    expect(kachel).toBeDisabled();
    expect(document.getElementById(kachel.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit abgeschlossenen Aufträgen keine Startfläche', async () => {
    vi.mocked(ladeAuftragKennzahlen).mockResolvedValueOnce({
      offen: 0,
      abgeschlossen: 3,
    } as Awaited<ReturnType<typeof ladeAuftragKennzahlen>>);
    renderListe();
    expect(await screen.findByText('Keine Aufträge')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ersten Auftrag erteilen' })).toBeNull();
  });
});
