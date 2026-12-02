import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { listeBefehle } from '../api/befehle';
import GeraetBefehle from './GeraetBefehle';

vi.mock('../api/befehle', () => ({
  ladeBefehl: vi.fn(),
  listeBefehle: vi.fn(),
  nimmBefehlQuittungZurueck: vi.fn(),
  quittiereBefehlEmpfang: vi.fn(),
}));

/**
 * Einsatzbefehle am Gerät (LLH-2376): ohne Netz und ohne Stand fehlen sie nicht still, sondern
 * stehen als „nicht geladen“ da. Ohne Befehle mit Stand bleibt der Abschnitt leer wie bisher.
 */
describe('GeraetBefehle', () => {
  afterEach(() => setzeOnline(true));

  const probe = () => <GeraetBefehle einsatzId={1} darfSchreiben={false} isEigen={() => false} />;

  it('ohne Netz und ohne Stand: Ladefehler statt stillem Fehlen', async () => {
    setzeOnline(false);
    renderMitProviders(probe());
    expect(
      await screen.findByText('Einsatzbefehle konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(listeBefehle).not.toHaveBeenCalled();
  });

  it('mit Netz und ohne Befehle: nichts', async () => {
    vi.mocked(listeBefehle).mockResolvedValue([]);
    const { container } = renderMitProviders(probe());
    await vi.waitFor(() => expect(listeBefehle).toHaveBeenCalled());
    expect(screen.queryByText('Einsatzbefehle konnten nicht geladen werden')).toBeNull();
    expect(container.querySelector('[data-lfh="geraet-befehle"]')).toBeNull();
  });
});
