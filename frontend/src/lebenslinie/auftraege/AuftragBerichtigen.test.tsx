import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Auftrag } from '../../api/types';
import { server } from '../../test/server';
import { aendere, akte, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import { auftrag, empfaenger, QUITTIERT } from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
  server.use(
    http.get('/api/incidents/7/sectors', () => HttpResponse.json([{ id: 5, name: 'Nord' }])),
    http.get('/api/incidents/7/units', () =>
      HttpResponse.json([
        { id: 1, name: 'Trupp 1' },
        { id: 4, name: 'Trupp 4' },
      ]),
    ),
  );
});

const open = async (teil: Partial<Auftrag> = {}) => {
  stand.auftraege = [auftrag(1, { berichtigbar: true, fristen_aenderbar: true, ...teil })];
  renderSeite('auftraege?auftrag=1');
  const a = await akte('Auftrag 1');
  await waitFor(() => expect(a.querySelector('.ll-akte-fuss')).not.toBeNull());
  await userEvent.click(await screen.findByRole('button', { name: 'Mehr' }));
  await userEvent.click(
    await screen.findByRole('menuitem', { name: 'Text und Empfänger berichtigen' }),
  );
  return a;
};
const text = () => screen.findByRole('textbox', { name: 'Auftrag' });
const patch = () => JSON.parse(stand.schritte[0].replace(/^berichtige 1 /, ''));
const sende = async (name = 'Berichtigen') =>
  userEvent.click(await screen.findByRole('button', { name }));

describe('Text und Empfänger berichtigen', () => {
  it('schickt nur, was sich geändert hat', async () => {
    await open();
    expect(await text()).toHaveFocus();
    await userEvent.type(await text(), ', sofort');
    await sende();
    await waitFor(() => expect(patch()).toEqual({ auftrag_text: 'Auftragstext 1, sofort' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Auftrag' })).toBeNull());
  });

  it('nimmt Empfänger weg und dazu, auch als Freitext', async () => {
    await open();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Trupp 1' }));
    const suche = screen.getByRole('textbox', { name: 'Empfänger suchen oder eintippen' });
    expect(screen.queryByRole('checkbox', { name: 'Nord' })).toBeNull();
    await userEvent.type(suche, 'nor');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Nord' }));
    expect(suche).toHaveValue('');
    await userEvent.type(suche, 'Deichgraf');
    await userEvent.click(screen.getByRole('button', { name: '„Deichgraf“ als Freitext' }));
    await sende();
    await waitFor(() =>
      expect(patch()).toEqual({
        empfaenger: [
          { empfaenger_typ: 'abschnitt', abschnitt_id: 5 },
          { empfaenger_typ: 'funktion', funktion_text: 'Deichgraf' },
        ],
      }),
    );
  });

  it('verliert nicht still, was im Suchfeld steht und nicht gewählt ist', async () => {
    await open();
    await userEvent.type(await text(), ' neu');
    const suche = screen.getByRole('textbox', { name: 'Empfänger suchen oder eintippen' });
    await userEvent.type(suche, 'Deichgraf');
    await sende();
    expect(suche).toHaveAccessibleDescription(/„Deichgraf“ ist nicht gewählt/);
    expect(stand.schritte).toEqual([]);
  });

  it('verlangt Text und Empfänger', async () => {
    await open();
    await userEvent.clear(await text());
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Trupp 1' }));
    await sende();
    expect(await text()).toHaveAccessibleDescription(/Auftrag fehlt/);
    expect(screen.getByText('Empfänger fehlt')).toBeInTheDocument();
    expect(stand.schritte).toEqual([]);
  });

  it('lehnt ab, wenn jemand anders ihn inzwischen geändert hat, und behält die Eingabe', async () => {
    const a = await open();
    await userEvent.type(await text(), ' neu');
    aendere(1, () => ({ auftrag_text: 'Fremder Text' }));
    await sende();
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Inzwischen geändert: „Fremder Text“ an Trupp 1',
    );
    expect(await text()).toHaveValue('Auftragstext 1 neu');
    expect(stand.schritte).toEqual([]);
    await sende('Trotzdem berichtigen');
    await waitFor(() => expect(patch()).toEqual({ auftrag_text: 'Auftragstext 1 neu' }));
  });

  it('behält Text und Grund, wenn jemand währenddessen quittiert', async () => {
    const a = await open();
    await userEvent.type(await text(), ' neu');
    aendere(1, () => ({ empfaenger: [empfaenger(1, QUITTIERT)], berichtigbar: false }));
    stand.ablehnung = { berichtige: 'Der Auftrag ist schon quittiert' };
    await sende();
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Der Auftrag ist schon quittiert',
    );
    await within(a).findByText(/Nach der ersten Quittung/);
    expect(await text()).toHaveValue('Auftragstext 1 neu');
    expect(within(a).getByRole('alert')).toHaveTextContent('Der Auftrag ist schon quittiert');
  });

  it('bleibt unter einer anderen Adresse der Liste stehen', async () => {
    await open();
    await userEvent.type(await text(), ' neu');
    act(() => stand.geh('/einsaetze/7/auftraege?frage=quittung&auftrag=1'));
    expect(await text()).toHaveValue('Auftragstext 1 neu');
  });

  it('sagt, wenn sich die Empfänger hier nicht ändern lassen', async () => {
    const person = {
      empfaenger_typ: 'person',
      einheit_id: null,
      snap_anzeige: 'K. Muster',
    } as const;
    const a = await open({ empfaenger: [empfaenger(1, person)] });
    expect(within(a).getByText(/lassen sich hier nicht ändern/)).toBeInTheDocument();
    await userEvent.type(await text(), '!');
    await sende();
    await waitFor(() => expect(patch()).toEqual({ auftrag_text: 'Auftragstext 1!' }));
  });
});
