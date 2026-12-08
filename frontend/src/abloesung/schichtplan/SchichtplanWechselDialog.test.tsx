import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SchichtplanWechselVorlage } from '../../api/types';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import SchichtplanWechselDialog from './SchichtplanWechselDialog';

const PFAD = '/api/incidents/1/reliefs/shift-plan';

const uhsVorlage: SchichtplanWechselVorlage = {
  block_id: 5,
  art: 'uhs',
  zeitpunkt: '2026-11-14 17:00:00',
  uhs_id: 3,
  uhs: 'Markt',
  kommen: [
    { art: 'stamm', personal_id: 40, einsatz_personal_id: null, name: 'Ben' },
    {
      art: 'einsatz',
      einsatz_personal_id: 22,
      name: 'Finn',
      andere_uhs: 'Bahnhof',
    },
  ],
  gehen: [{ art: null, einsatz_personal_id: 21, name: 'Anna' }],
  bleiben: [{ art: 'einsatz', einsatz_personal_id: 23, name: 'Dana' }],
  uebersprungen: [],
  schon_in_pause: [],
  pruefen: [],
  wechsel: [],
};

function render(vorlage: SchichtplanWechselVorlage) {
  server.use(http.get(`${PFAD}/blocks/5/handovers`, () => HttpResponse.json(vorlage)));
  const onSchliessen = vi.fn();
  renderMitProviders(
    <SchichtplanWechselDialog einsatzId={1} blockId={5} onSchliessen={onSchliessen} />,
  );
  return { onSchliessen };
}

describe('SchichtplanWechselDialog', () => {
  it('belegt den Wechsel an der UHS vor und schickt die Auswahl', async () => {
    let rumpf: unknown = null;
    server.use(
      http.post(`${PFAD}/blocks/5/handovers`, async ({ request }) => {
        rumpf = await request.json();
        return HttpResponse.json({ id: 9 }, { status: 201 });
      }),
    );
    const { onSchliessen } = render(uhsVorlage);
    const dialog = await screen.findByRole('dialog');
    const ben = await within(dialog).findByRole('checkbox', { name: 'Ben · neu im Einsatz' });
    expect(ben).toBeChecked();
    const finn = within(dialog).getByRole('checkbox', { name: 'Finn · von Bahnhof' });
    expect(within(dialog).getByRole('checkbox', { name: 'Anna' })).toBeChecked();
    expect(within(dialog).getByText('Dana')).toBeInTheDocument();
    await userEvent.click(finn);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Wechsel vollziehen' }));
    await waitFor(() => expect(onSchliessen).toHaveBeenCalled());
    expect(rumpf).toEqual({
      art: 'uhs',
      kommen: [{ art: 'stamm', personal_id: 40 }],
      gehen: [21],
    });
  });

  it('sperrt die Pause ohne gekennzeichneten Status mit Grund', async () => {
    render({
      ...uhsVorlage,
      art: 'pause_beginn',
      uhs: null,
      uhs_id: null,
      kommen: [{ art: 'einsatz', einsatz_personal_id: 21, name: 'Anna' }],
      gehen: [],
      bleiben: [],
      uebersprungen: [{ art: 'stamm', personal_id: 41, einsatz_personal_id: null, name: 'Cora' }],
      gesperrt: 'Kein Personalstatus ist als Pause gekennzeichnet',
    });
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('Kein Personalstatus ist als Pause gekennzeichnet'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Cora')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Pause beginnen' })).toBeDisabled();
  });

  it('nennt beim Beginn, wer schon in Pause ist, und was das Ende ihm gibt', async () => {
    render({
      ...uhsVorlage,
      art: 'pause_beginn',
      uhs: null,
      uhs_id: null,
      pause_status: 'Pause',
      kommen: [{ art: 'einsatz', einsatz_personal_id: 21, name: 'Anna' }],
      gehen: [],
      bleiben: [],
      schon_in_pause: [
        { art: 'einsatz', einsatz_personal_id: 22, name: 'Cora', status_zurueck: 'im Einsatz' },
        { art: 'einsatz', einsatz_personal_id: 23, name: 'Dora' },
        {
          art: 'einsatz',
          einsatz_personal_id: 24,
          name: 'Emil',
          pause_bis: '2026-11-14 19:00:00',
        },
      ],
    });
    const dialog = await screen.findByRole('dialog');
    const schon = await within(dialog).findByText('Schon in Pause');
    const liste = schon.parentElement as HTMLElement;
    expect(liste).toHaveTextContent('Cora → im Einsatz');
    expect(liste).toHaveTextContent('Dora → von Hand prüfen');
    expect(liste).toHaveTextContent(/Emil · Pause bis 142000/);
    expect(within(dialog).getByRole('button', { name: 'Pause beginnen' })).toBeEnabled();
  });

  it('nennt beim Ende, wessen Status von Hand zu prüfen ist', async () => {
    render({
      ...uhsVorlage,
      art: 'pause_ende',
      uhs: null,
      uhs_id: null,
      kommen: [{ art: null, einsatz_personal_id: 22, name: 'Cora', status_zurueck: 'im Einsatz' }],
      gehen: [],
      bleiben: [],
      pruefen: [{ art: null, einsatz_personal_id: 23, name: 'Dora', status: 'Pause' }],
    });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Cora → im Einsatz')).toBeInTheDocument();
    const pruefen = within(dialog).getByText('Von Hand prüfen').parentElement as HTMLElement;
    expect(pruefen).toHaveTextContent('Dora');
  });

  it('nimmt einen vollzogenen Wechsel zurück', async () => {
    let zurueck = false;
    server.use(
      http.post(`${PFAD}/handovers/9/undo`, () => {
        zurueck = true;
        return HttpResponse.json({ id: 9 });
      }),
    );
    render({
      ...uhsVorlage,
      art: null,
      wechsel: [
        {
          id: 9,
          art: 'uhs',
          planschicht_id: 5,
          uhs_id: 3,
          zeitpunkt: '2026-11-14 17:00:00',
          vollzogen_at: '2026-11-14 17:02:00',
        },
      ],
    });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Vollzogen' })).toBeDisabled();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Zurücknehmen' }));
    // Die Rückfrage bringt einen zweiten Knopf gleichen Namens (im Portal, also dahinter).
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Zurücknehmen' })).toHaveLength(2),
    );
    await userEvent.click(screen.getAllByRole('button', { name: 'Zurücknehmen' })[1]);
    await waitFor(() => expect(zurueck).toBe(true));
  });
});
