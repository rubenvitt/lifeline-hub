import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Auftrag } from '../../api/types';
import { akte, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import {
  ABGENOMMEN,
  AUFGEHOBEN,
  auftrag,
  empfaenger,
  QUITTIERT,
  VOLLZOGEN,
} from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const open = async (teil: Partial<Auftrag>) => {
  stand.auftraege = [auftrag(1, teil)];
  renderSeite('auftraege?auftrag=1');
  const a = await akte('Auftrag 1');
  const an = await within(a).findByRole('region', { name: 'Empfänger' });
  await waitFor(() => expect(a.querySelector('.ll-akte-fuss')).not.toBeNull());
  return an;
};
const zurueck = (an: HTMLElement) => within(an).queryAllByRole('button', { name: /^Zurücknehmen/ });

describe('Empfänger', () => {
  it('stellt vorn hin, wer abgelehnt hat', async () => {
    const abgelehnt = { ...QUITTIERT, abgelehnt_at: '2026-01-01 10:10:00' };
    const an = await open({ empfaenger: [empfaenger(1), empfaenger(2, abgelehnt)] });
    expect(within(an).getAllByRole('listitem')[0]).toHaveTextContent(/^Trupp 2/);
  });

  it('trägt an einem ein; die anderen bleiben offen', async () => {
    const an = await open({ empfaenger: [empfaenger(1), empfaenger(2)] });
    await userEvent.click(
      within(an).getByRole('button', { name: 'Quittung eintragen für Trupp 2' }),
    );
    await waitFor(() => expect(stand.schritte).toEqual(['quittiere 1/2']));
    await waitFor(() => expect(an).toHaveTextContent('1 von 2 quittiert'));
    expect(
      within(an).getByRole('button', { name: 'Quittung eintragen für Trupp 1' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['läuft', {}],
    ['vollzogen', VOLLZOGEN],
    ['abgenommen', ABGENOMMEN],
  ])('nimmt eine Quittung dauerhaft zurück, wenn er %s', async (_, teil) => {
    const an = await open({ ...teil, empfaenger: [empfaenger(1, QUITTIERT)] });
    await waitFor(() => expect(zurueck(an)).toHaveLength(1));
    await userEvent.click(zurueck(an)[0]);
    await waitFor(() => expect(stand.schritte).toEqual(['undoQuittung 1/1']));
  });

  it.each([
    ['an einem aufgehobenen Auftrag', AUFGEHOBEN, QUITTIERT],
    ['nach „angenommen“ in der Helfer-App', {}, { ...QUITTIERT, angenommen_at: 'x' }],
    ['nach „abgelehnt“ in der Helfer-App', {}, { ...QUITTIERT, abgelehnt_at: 'x' }],
    ['nach „erledigt“ in der Helfer-App', {}, { ...QUITTIERT, erledigt_at: 'x' }],
  ])('bietet es nicht an, wo der Server ablehnt: %s', async (_, teil, e) => {
    const an = await open({ ...teil, empfaenger: [empfaenger(1, e), empfaenger(2, QUITTIERT)] });
    const erwartet = teil === AUFGEHOBEN ? 0 : 1;
    await waitFor(() => expect(zurueck(an)).toHaveLength(erwartet));
  });

  // Sonst käme eine Quittung, die jemand dort versehentlich zurücknimmt, nicht wieder hinein.
  it.each([
    ['Vollzug', VOLLZOGEN],
    ['Abnahme', ABGENOMMEN],
  ])('nimmt auch nach %s noch eine späte Quittung an', async (_, teil) => {
    const an = await open(teil);
    await userEvent.click(
      await within(an).findByRole('button', { name: 'Quittung eintragen für Trupp 1' }),
    );
    await waitFor(() => expect(stand.schritte).toEqual(['quittiere 1/1']));
  });
});
