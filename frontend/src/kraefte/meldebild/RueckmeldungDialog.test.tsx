import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RueckmeldungDialog, { rueckmeldungVorbelegung } from './RueckmeldungDialog';
import { renderMitProviders } from '../../test/utils';
import { ApiError } from '../../api/client';
import type { Einheit } from '../../api/types';

vi.mock('../../auth/AuthContext', async (original) => ({
  ...(await original<typeof import('../../auth/AuthContext')>()),
  useAuth: () => ({ benutzer: { id: 1 } }),
  useAuthOptional: () => null,
}));
const erfasseMeldungOfflineFaehig = vi.fn();
vi.mock('../../offline/schreiben', () => ({
  erfasseMeldungOfflineFaehig: (...a: unknown[]) => erfasseMeldungOfflineFaehig(...a),
}));

const ZUG = { einheitId: 3, bezeichnung: '1. Zug', funkrufname: 'Rotkreuz Musterstadt 1' };
const EINHEITEN = [{ id: 3, name: '1. Zug' }] as unknown as Einheit[];

beforeEach(() => {
  erfasseMeldungOfflineFaehig.mockReset().mockResolvedValue({
    zustand: 'gesendet',
    daten: { id: 50, lfd_nr: 12 },
  });
});

describe('rueckmeldungVorbelegung (LLH-2274)', () => {
  it('belegt Einheit, Absender, Art, Meldeweg und Inhalt vor', () => {
    expect(rueckmeldungVorbelegung(ZUG)).toEqual({
      von: 'einheit:3',
      absender: 'Rotkreuz Musterstadt 1',
      meldungsart: 'rueckmeldung',
      meldeweg: 'funk',
      inhalt: 'Lage unverändert',
    });
  });

  it('nimmt ohne Funkrufnamen die Bezeichnung als Absender', () => {
    expect(rueckmeldungVorbelegung({ ...ZUG, funkrufname: null }).absender).toBe('1. Zug');
    expect(rueckmeldungVorbelegung({ ...ZUG, funkrufname: '  ' }).absender).toBe('1. Zug');
  });
});

describe('RueckmeldungDialog (LLH-2274)', () => {
  function zeige(onSchliessen = vi.fn()) {
    renderMitProviders(
      <RueckmeldungDialog
        einsatzId={7}
        einheit={ZUG}
        einheiten={EINHEITEN}
        abschnitte={[]}
        ohneLagemeldungsart={false}
        onSchliessen={onSchliessen}
      />,
    );
    return onSchliessen;
  }

  it('erfasst die vorbelegte Rückmeldung der Einheit und schließt', async () => {
    const onSchliessen = zeige();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Rückmeldung 1. Zug')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Inhalt / Wortlaut')).toHaveValue('Lage unverändert');
    expect(within(dialog).getByLabelText('Absender')).toHaveValue('Rotkreuz Musterstadt 1');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(1));
    const [benutzerId, einsatzId, daten] = erfasseMeldungOfflineFaehig.mock.calls[0];
    expect(benutzerId).toBe(1);
    expect(einsatzId).toBe(7);
    expect(daten).toMatchObject({
      einheit_id: 3,
      absender: 'Rotkreuz Musterstadt 1',
      meldungsart: 'rueckmeldung',
      meldeweg: 'funk',
      inhalt: 'Lage unverändert',
    });
    await waitFor(() => expect(onSchliessen).toHaveBeenCalled());
  });

  it('zeigt eine Ablehnung im Dialog und bleibt offen', async () => {
    erfasseMeldungOfflineFaehig.mockRejectedValue(new ApiError(422, 'Einheit ist aufgelöst'));
    const onSchliessen = zeige();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    expect(await within(dialog).findByText(/Einheit ist aufgelöst/)).toBeInTheDocument();
    expect(onSchliessen).not.toHaveBeenCalled();
  });

  it('ist ohne Einheit zu', () => {
    renderMitProviders(
      <RueckmeldungDialog
        einsatzId={7}
        einheit={null}
        einheiten={EINHEITEN}
        abschnitte={[]}
        ohneLagemeldungsart={false}
        onSchliessen={vi.fn()}
      />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
