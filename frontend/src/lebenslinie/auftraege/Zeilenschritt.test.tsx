import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { LESEN } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import {
  aendere,
  akte,
  gruppen,
  ort,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './auftraegeUmgebung';
import { auftrag, empfaenger, LAEUFT, VOLLZOGEN } from './auftragFixture';

// Der eine Schritt neben der Zeile.

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => setzeUngewoehnlichSperre(0));

const zeile = (id: number) =>
  waitFor(() => {
    const e = document.getElementById(`auftrag-${id}`);
    expect(e).not.toBeNull();
    return e!.closest('li')!;
  });
/** Ohne die, die nur in den Spalten der breiten Liste stehen (`Spaltenschritt.test.tsx`). */
const tasten = async (id: number) =>
  [...(await zeile(id)).querySelectorAll('.ll-zeilen-neben:not([data-nur-spalten]) button')].map(
    (b) => b.textContent,
  );
/** So lange, dass ein Aufruf, den der zweite Tipp auslöst, am Server angekommen wäre. */
const warteAufAufrufe = () => act(() => new Promise((r) => setTimeout(r, 150)));
const druecke = async (id: number, name: RegExp) =>
  userEvent.click(await within(await zeile(id)).findByRole('button', { name }));

describe('Schritt an der Zeile', () => {
  it('steht nur, wo er eindeutig ist', async () => {
    stand.auftraege = [
      auftrag(1),
      auftrag(2, { empfaenger: [empfaenger(1), empfaenger(2)] }),
      auftrag(3, VOLLZOGEN),
      auftrag(4, LAEUFT),
    ];
    renderSeite();
    await waitFor(async () => expect(await tasten(1)).toEqual(['Quittung eintragen an Auftrag 1']));
    expect(await tasten(2)).toEqual([]);
    expect(await tasten(3)).toEqual(['Abnehmen an Auftrag 3']);
    expect(await tasten(4)).toEqual([]);
  });

  it('nimmt mit einem Griff ab und quittiert mit einem Griff', async () => {
    stand.auftraege = [auftrag(1), auftrag(3, VOLLZOGEN)];
    renderSeite();
    await druecke(3, /^Abnehmen/);
    await waitFor(() => expect(quittung()).toContain('Auftrag 3 abgenommen'));
    await druecke(1, /^Quittung eintragen/);
    await waitFor(() => expect(quittung()).toContain('Auftrag 1, Trupp 1 quittiert'));
    expect(stand.schritte).toEqual(['nimmAb 3', 'quittiere 1/1']);
    expect(ort()).toBe('auftraege');
  });

  it.each([
    ['Abnehmen', VOLLZOGEN, 'nimmAb 1'],
    ['Quittung eintragen', {}, 'quittiere 1/'],
  ])(
    'ein Doppeltipp auf „%s“ trifft nicht die Zeile, die nachrückt',
    async (name, teil, schritt) => {
      setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
      stand.auftraege = [auftrag(1, teil), auftrag(2, teil)];
      renderSeite();
      await druecke(1, new RegExp(`^${name}`));
      await waitFor(() => expect(stand.schritte).toHaveLength(1));
      await waitFor(async () => expect(await tasten(2)).toHaveLength(1));
      await waitFor(() => expect(quittung()).toContain('Auftrag 1'));
      // Der zweite Tipp, sobald sich die Liste geändert hat: auf die Taste und auf die Zeile darunter.
      act(() =>
        (document.querySelector('#auftrag-2 ~ .ll-zeilen-neben button') as HTMLElement).click(),
      );
      act(() => document.getElementById('auftrag-2')!.click());
      await warteAufAufrufe();
      expect(stand.schritte).toEqual([expect.stringContaining(schritt)]);
      expect(ort()).toBe('auftraege');
    },
  );

  it('auch dann nicht, wenn die Liste erst nach langem Warten nachrückt', async () => {
    const sperre = 700;
    setzeUngewoehnlichSperre(sperre);
    let weiter = () => {};
    stand.halt = new Promise((r) => (weiter = r));
    stand.auftraege = [auftrag(1, VOLLZOGEN), auftrag(2, VOLLZOGEN)];
    renderSeite();
    await druecke(1, /^Abnehmen/);
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    // Der Riegel vom Druck selbst ist abgelaufen, bevor der Server antwortet.
    await act(() => new Promise((r) => setTimeout(r, sperre + 50)));
    weiter();
    await waitFor(() => expect(quittung()).toContain('Auftrag 1 abgenommen'));
    act(() =>
      (document.querySelector('#auftrag-2 ~ .ll-zeilen-neben button') as HTMLElement).click(),
    );
    act(() => document.getElementById('auftrag-2')!.click());
    await warteAufAufrufe();
    expect(stand.schritte).toEqual(['nimmAb 1']);
    expect(ort()).toBe('auftraege');
  });

  it('ruht kurz, wenn jemand anders den Schritt unter dem Finger wechselt, und nimmt danach an', async () => {
    setzeUngewoehnlichSperre(600);
    stand.auftraege = [auftrag(1), auftrag(2)];
    renderSeite();
    const z = await zeile(1);
    const taste = await within(z).findByRole('button', { name: /^Quittung eintragen/ });
    act(() => taste.focus());
    aendere(1, () => VOLLZOGEN);
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(taste).toHaveAccessibleName('Abnehmen an Auftrag 1'));
    expect(taste).toHaveAttribute('aria-disabled', 'true');
    act(() => taste.click());
    await warteAufAufrufe();
    expect(stand.schritte).toEqual([]);
    // Die Nachbarzeile hat sich nicht geändert.
    const nachbar = within(await zeile(2)).getByRole('button', { name: /^Quittung eintragen/ });
    expect(nachbar).not.toHaveAttribute('aria-disabled');
    await waitFor(() => expect(taste).not.toHaveAttribute('aria-disabled'));
    act(() => taste.click());
    await waitFor(() => expect(stand.schritte).toEqual(['nimmAb 1']));
  });

  it('nennt eine Ablehnung im Rahmen und in der Akte, bis es gelingt', async () => {
    stand.auftraege = [auftrag(1, VOLLZOGEN)];
    stand.ablehnung = { nimmAb: 'Störung am Server' };
    renderSeite();
    await druecke(1, /^Abnehmen/);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Auftrag 1 nicht abgenommen: Störung am Server',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    const a = await akte('Auftrag 1');
    expect(await within(a).findByRole('alert')).toHaveTextContent('Störung am Server');
    stand.ablehnung = {};
    await userEvent.click(within(a).getByRole('button', { name: 'Abnehmen' }));
    await waitFor(() => expect(within(a).queryByRole('alert')).toBeNull());
  });

  it('ohne Netz steht der Grund an der Taste', async () => {
    renderSeite();
    await waitFor(async () => expect(await tasten(1)).toHaveLength(1));
    act(() => setzeOnline(false));
    await waitFor(async () => expect(await zeile(1)).toHaveTextContent('ohne Netz'));
    await druecke(1, /^Quittung eintragen/);
    expect(stand.schritte).toEqual([]);
  });

  it('ohne Schreibrecht fehlt sie', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: LESEN };
    renderSeite();
    await waitFor(() => expect(gruppen()).toHaveLength(1));
    expect(await tasten(1)).toEqual([]);
  });
});
