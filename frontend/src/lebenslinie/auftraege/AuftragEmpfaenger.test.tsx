import { act, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Auftrag } from '../../api/types';
import { setzeUngewoehnlichSperre } from '../../components/ungewoehnlichRiegel';
import { aendere, akte, renderSeite, resetStand, stand } from './auftraegeUmgebung';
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

/** So lange, dass ein Aufruf, den der zweite Tipp auslöst, am Server angekommen wäre. */
const warteAufAufrufe = () => act(() => new Promise((r) => setTimeout(r, 150)));

describe('Ruhe nach einem Schritt', () => {
  beforeEach(() => setzeUngewoehnlichSperre(600));
  afterEach(() => setzeUngewoehnlichSperre(0));

  it('Der zweite Tipp trifft nicht den Nachbarn; die Taste zeigt es, und danach nimmt sie an', async () => {
    const an = await open({ empfaenger: [empfaenger(1), empfaenger(2)] });
    const taste = (n: number) =>
      within(an).getByRole('button', { name: `Quittung eintragen für Trupp ${n}` });
    const nachbar = taste(1);
    act(() => taste(2).click());
    await waitFor(() => expect(an).toHaveTextContent('1 von 2 quittiert'));
    expect(nachbar).toHaveAttribute('aria-disabled', 'true');
    act(() => nachbar.click());
    await warteAufAufrufe();
    expect(stand.schritte).toEqual(['quittiere 1/2']);
    await waitFor(() => expect(nachbar).not.toHaveAttribute('aria-disabled'));
    act(() => nachbar.click());
    await waitFor(() => expect(stand.schritte).toEqual(['quittiere 1/2', 'quittiere 1/1']));
  });

  it('gilt ebenso im Verlauf, wo unter dem Vollzug der Beginn steht', async () => {
    const an = await open({
      ...VOLLZOGEN,
      in_arbeit_at: '2026-01-01 10:20:00',
      empfaenger: [empfaenger(1, QUITTIERT)],
    });
    const verlauf = within(an.closest<HTMLElement>('.ll-akte')!).getByRole('region', {
      name: 'Verlauf',
    });
    const zurueckIn = () => within(verlauf).getByRole('button', { name: 'Zurücknehmen' });
    act(() => zurueckIn().click());
    await waitFor(() => expect(verlauf).not.toHaveTextContent('Vollzogen'));
    expect(zurueckIn()).toHaveAttribute('aria-disabled', 'true');
    act(() => zurueckIn().click());
    await warteAufAufrufe();
    expect(stand.schritte).toEqual(['undoVollzug 1']);
  });

  it('gilt auch, wenn jemand anders etwas ändert und die Tasten rutschen', async () => {
    // Zu dritt bleibt unten dieselbe Taste stehen: Nur die Liste sagt, dass sich etwas geändert hat.
    const an = await open({ empfaenger: [1, 2, 3].map((n) => empfaenger(n)) });
    aendere(1, () => ({ empfaenger: [empfaenger(1, QUITTIERT), empfaenger(2), empfaenger(3)] }));
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(an).toHaveTextContent('1 von 3 quittiert'));
    const [weg] = zurueck(an);
    expect(weg).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(weg).not.toHaveAttribute('aria-disabled'));
  });

  it('gilt nach einer Ablehnung, denn auch ihr Text schiebt die Tasten', async () => {
    stand.ablehnung = { quittiere: 'Störung am Server' };
    const an = await open({ empfaenger: [empfaenger(1), empfaenger(2)] });
    const taste = (n: number) =>
      within(an).getByRole('button', { name: `Quittung eintragen für Trupp ${n}` });
    act(() => taste(2).click());
    await within(an.closest<HTMLElement>('.ll-akte')!).findByRole('alert');
    expect(taste(1)).toHaveAttribute('aria-disabled', 'true');
    expect(taste(1)).toHaveAttribute('aria-busy', 'true');
    await waitFor(() => expect(taste(1)).not.toHaveAttribute('aria-disabled'));
  });

  it('zeigt beim Öffnen nichts davon', async () => {
    const an = await open({ empfaenger: [empfaenger(1), empfaenger(2)] });
    for (const t of within(an).getAllByRole('button'))
      expect(t).not.toHaveAttribute('aria-disabled');
  });
});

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
