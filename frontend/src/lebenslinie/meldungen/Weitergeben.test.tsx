import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setzeOnline } from '../../test/utils';
import { meldung } from './meldungFixture';
import { akte, renderSeite, resetStand, stand } from './meldungenUmgebung';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => setzeOnline(true));

const oeffne = async () =>
  userEvent.click(await screen.findByRole('button', { name: /^Weitergeben an/ }));
const waehle = async (name: string) => userEvent.click(await screen.findByRole('radio', { name }));

describe('Weitergeben an', () => {
  it('setzt mit einem Druck die Stelle, und die Akte nennt sie', async () => {
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await oeffne();
    // Nur Stellen, die eine Meldung annehmen; „Fachberater“ ist keine.
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'Einsatzleitung',
      'S2 – Lage',
      'S3 – Einsatz',
    ]);
    await waehle('S3 – Einsatz');
    await waitFor(() => expect(stand.schritte).toEqual(['aendere 1 {"empfaenger_funktion":"s3"}']));
    await waitFor(() => expect(offen).toHaveTextContent('an S3'));
  });

  it('hat sie inzwischen jemand anders weitergegeben, steht das da, statt es zu überschreiben', async () => {
    renderSeite('meldungen?meldung=1');
    await oeffne();
    stand.meldungen = [meldung(1, { empfaenger_funktion: 's2' })];
    await waehle('S3 – Einsatz');
    expect(await screen.findByRole('alert')).toHaveTextContent('Inzwischen geändert: S2 – Lage');
    expect(stand.schritte).toEqual([]);
    await waehle('S3 – Einsatz');
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
  });

  it('ohne Netz steht der Grund daran', async () => {
    renderSeite('meldungen?meldung=1');
    await screen.findByRole('button', { name: /^Weitergeben an/ });
    act(() => setzeOnline(false));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Weitergeben an/ })).toHaveAccessibleDescription(
        /ohne Netz/,
      ),
    );
  });
});
