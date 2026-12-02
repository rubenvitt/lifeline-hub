import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import ErfassungsAnhaenge, { type ErfassungsAnhangQuelle } from './ErfassungsAnhaenge';

/**
 * Zustände des Bausteins „Fotos und Dateien“. Die Formen an Schaden, Tier, UHS und Person decken
 * deren Tests ab (`pages/schaeden/SchadenAnhaenge.test.tsx`, `pages/personen/PersonAnhaenge.test.tsx`).
 */
function quelle(liste: ErfassungsAnhangQuelle['liste']): ErfassungsAnhangQuelle {
  return {
    queryKey: ['test', 'anhaenge'],
    liste,
    ablegen: vi.fn(),
    entfernen: vi.fn(),
    downloadPfad: (id) => `/api/test/${id}`,
  };
}

function zeige(q: ErfassungsAnhangQuelle) {
  return renderMitProviders(
    <ErfassungsAnhaenge
      einsatzId={1}
      bezug="Schaden S-003"
      quelle={q}
      darfSchreiben
      gesperrt={false}
    />,
  );
}

describe('ErfassungsAnhaenge — Zustände', () => {
  it('ohne Ablage: „Noch keine Fotos oder Dateien“, kein Fehler', async () => {
    zeige(quelle(() => Promise.resolve([])));
    expect(await screen.findByText('Noch keine Fotos oder Dateien')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('ohne Netz, ohne Stand: Fehlerzustand statt „Noch keine Fotos oder Dateien“', async () => {
      setzeOnline(false);
      const liste = vi.fn(() => Promise.resolve([]));
      zeige(quelle(liste));
      const alarm = await screen.findByRole('alert');
      expect(within(alarm).getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText('Noch keine Fotos oder Dateien')).toBeNull();
      expect(screen.queryByText(/^0 Dateien$/)).toBeNull();
      expect(liste).not.toHaveBeenCalled();
    });
  });
});
