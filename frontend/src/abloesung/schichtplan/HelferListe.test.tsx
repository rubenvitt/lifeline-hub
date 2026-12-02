import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { listeVon, oeffne } from '../../test/auswahlListe';
import HelferListe from './HelferListe';

const api = { create: vi.fn(), update: vi.fn(), delete: vi.fn() };
const cache = { invalidate: vi.fn(() => Promise.resolve()) };

describe('HelferListe — ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('Kaltstart ohne Netz: das Feld „Qualifikationen“ nennt den Ausfall statt einer leeren Liste', async () => {
    setzeOnline(false);
    renderMitProviders(
      <HelferListe helfer={[]} bloecke={[]} api={api} cache={cache} dataLfh="schichtplan-helfer" />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Helfer anlegen' }));
    await oeffne('Qualifikationen');
    expect(
      within(listeVon('Qualifikationen')!).getByText(
        'Qualifikationen konnten nicht geladen werden',
      ),
    ).toBeInTheDocument();
  });
});
