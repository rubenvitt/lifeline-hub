import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderMitProviders, setzeOnline } from '../test/utils';
import StelleBetroffene from './StelleBetroffene';

const api = vi.hoisted(() => ({ listePersonen: vi.fn() }));
vi.mock('../api/einsatzPerson', () => api);

const LEER = 'Niemand namentlich hier untergebracht';

describe('StelleBetroffene — „Betroffene hier“ (LLH-1044)', () => {
  beforeEach(() => {
    api.listePersonen.mockReset();
  });

  it('ohne Person an der Stelle: benannter Leerzustand, kein Fehler', async () => {
    api.listePersonen.mockResolvedValue([]);
    renderMitProviders(<StelleBetroffene einsatzId={1} stelleId={8} />);
    expect(await screen.findByText(LEER)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ein Ladefehler ist kein Leerzustand', async () => {
    api.listePersonen.mockRejectedValue(new Error('500'));
    renderMitProviders(<StelleBetroffene einsatzId={1} stelleId={8} />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(LEER)).toBeNull();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('ohne Netz, ohne Stand: Fehlerzustand statt „Niemand namentlich hier untergebracht“', async () => {
      setzeOnline(false);
      api.listePersonen.mockResolvedValue([]);
      renderMitProviders(<StelleBetroffene einsatzId={1} stelleId={8} />);
      expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.queryByText(LEER)).toBeNull();
      expect(api.listePersonen).not.toHaveBeenCalled();
    });
  });
});
