import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../api/client';
import type { Sprechgruppe } from '../api/types';
import { renderMitProviders } from '../test/utils';
import type { SkizzenAktionen } from './skizzenAktionen';
import SprechgruppeBearbeitenDialog from './SprechgruppeBearbeitenDialog';

/** Dialog „Sprechgruppe bearbeiten“ (LLH-2413): was er vorbelegt und was er sendet. */

const SG: Sprechgruppe = {
  id: 5,
  bezeichnung: '505',
  betriebsart: 'DMO',
  aktiv: true,
  einsatz_lokal: true,
  sortier: 5,
  hinweis: 'Zugfunk',
  netz: 'Gateway',
  sicherheit: null,
};

function zeige(o: { aendere?: SkizzenAktionen['aendereSprechgruppe']; ohneWeg?: string } = {}) {
  const aendere = vi.fn<SkizzenAktionen['aendereSprechgruppe']>(
    o.aendere ?? (async (id) => ({ ...SG, id })),
  );
  const onSchliessen = vi.fn();
  const aktionen = o.ohneWeg
    ? null
    : ({ aendereSprechgruppe: aendere } as unknown as SkizzenAktionen);
  const baue = (sprechgruppe: Sprechgruppe) => (
    <SprechgruppeBearbeitenDialog
      sprechgruppe={sprechgruppe}
      aktionen={aktionen}
      gesperrtGrund={o.ohneWeg ?? null}
      onSchliessen={onSchliessen}
    />
  );
  const { rerender } = renderMitProviders(baue(SG));
  return { aendere, onSchliessen, neueProp: (sg: Sprechgruppe) => rerender(baue(sg)) };
}

const speichern = () => userEvent.click(screen.getByRole('button', { name: 'Speichern' }));

describe('SprechgruppeBearbeitenDialog', () => {
  it('ist mit den Werten der Sprechgruppe vorbelegt', async () => {
    zeige();
    expect(await screen.findByLabelText('Bezeichnung')).toHaveValue('505');
    expect(screen.getByRole('radio', { name: /DMO/ })).toBeChecked();
    expect(screen.getByLabelText('Hinweis')).toHaveValue('Zugfunk');
    expect(screen.getByLabelText('Netz')).toHaveValue('Gateway');
    expect(screen.getByLabelText('Sicherheit')).toHaveValue('');
  });

  it('sendet nur die geänderte Bezeichnung und schließt', async () => {
    const { aendere, onSchliessen } = zeige();
    const feld = await screen.findByLabelText('Bezeichnung');
    await userEvent.clear(feld);
    await userEvent.type(feld, '312');
    await speichern();
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
    expect(aendere).toHaveBeenCalledTimes(1);
    expect(aendere).toHaveBeenCalledWith(5, { bezeichnung: '312' });
  });

  it('vergleicht gegen den Stand beim Öffnen: eine fremde Umbenennung wird nicht zurückgedreht', async () => {
    const { aendere, neueProp } = zeige();
    await screen.findByLabelText('Bezeichnung');
    // Ein anderer Arbeitsplatz benennt um, das Live-Ereignis ändert die Prop.
    neueProp({ ...SG, bezeichnung: '506' });
    await userEvent.clear(screen.getByLabelText('Netz'));
    await userEvent.type(screen.getByLabelText('Netz'), 'Relais');
    await speichern();
    await waitFor(() => expect(aendere).toHaveBeenCalledWith(5, { netz: 'Relais' }));
    expect(screen.getByLabelText('Bezeichnung')).toHaveValue('505');
  });

  it('sendet ein geleertes Netz als null', async () => {
    const { aendere } = zeige();
    await userEvent.clear(await screen.findByLabelText('Netz'));
    await speichern();
    await waitFor(() => expect(aendere).toHaveBeenCalledWith(5, { netz: null }));
  });

  it('sendet die gewechselte Betriebsart', async () => {
    const { aendere } = zeige();
    await userEvent.click(await screen.findByRole('radio', { name: /TMO/ }));
    await speichern();
    await waitFor(() => expect(aendere).toHaveBeenCalledWith(5, { betriebsart: 'TMO' }));
  });

  it('ohne Änderung schließt „Speichern“ ohne Anfrage', async () => {
    const { aendere, onSchliessen } = zeige();
    await screen.findByLabelText('Bezeichnung');
    await speichern();
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
    expect(aendere).not.toHaveBeenCalled();
  });

  it('bei 409 steht der Text über der Aktionszeile, der Dialog bleibt offen', async () => {
    const text = 'Sprechgruppe „312“ (DMO) gibt es in diesem Einsatz schon';
    const { onSchliessen } = zeige({ aendere: () => Promise.reject(new ApiError(409, text)) });
    const feld = await screen.findByLabelText('Bezeichnung');
    await userEvent.clear(feld);
    await userEvent.type(feld, '312');
    await speichern();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(onSchliessen).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Sprechgruppe bearbeiten' })).toBeInTheDocument();
  });

  it('ohne Schreibweg ist „Speichern“ gesperrt und der Grund sichtbar', async () => {
    zeige({ ohneWeg: 'Ohne Verbindung nicht änderbar' });
    expect(await screen.findByText('Ohne Verbindung nicht änderbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  });
});
