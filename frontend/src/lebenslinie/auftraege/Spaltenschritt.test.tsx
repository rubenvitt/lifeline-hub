import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { LESEN } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import { akte, gruppen, ort, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import { auftrag, befehl, empfaenger, ENTWURF, LAEUFT, VOLLZOGEN } from './auftragFixture';

// Die Spalten der breiten Liste: welche Taste in welcher sitzt. Ab welcher Breite sie stehen, entscheidet
// die Fläche, das prüft `e2e/lebenslinie-auftraege.spec.ts`.

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const li = (ziel: string) =>
  waitFor(() => {
    const e = document.getElementById(ziel);
    expect(e).not.toBeNull();
    return e!.closest('li')!;
  });
/** „2: Quittung eintragen“, „nur 3: Vollzug melden“: „nur“ steht allein in den Spalten. */
const platz = async (ziel: string) => {
  const zeile = await li(ziel);
  const neben = zeile.querySelector<HTMLElement>('.ll-zeilen-neben');
  if (!neben) return '';
  const nur = neben.hasAttribute('data-nur-spalten') ? 'nur ' : '';
  return `${nur}${Number(zeile.style.getPropertyValue('--ll-spalte-nr')) - 1}: ${neben.querySelector('button')!.firstChild!.textContent}`;
};

describe('Taste in der Spalte', () => {
  it('sitzt, wo der Schritt fehlt', async () => {
    stand.auftraege = [
      auftrag(1),
      auftrag(2, { empfaenger: [empfaenger(1), empfaenger(2)] }),
      auftrag(3, VOLLZOGEN),
      auftrag(4, LAEUFT),
    ];
    stand.befehle = [befehl(5), befehl(6, ENTWURF)];
    renderSeite();
    await waitFor(() => expect(gruppen()).toHaveLength(4));
    await waitFor(async () => expect(await platz('auftrag-1')).toMatch(/^2: Quittung eintragen/));
    expect(await platz('auftrag-2')).toMatch(/^nur 2: Quittungen öffnen/);
    expect(await platz('auftrag-3')).toMatch(/^4: Abnehmen/);
    expect(await platz('auftrag-4')).toMatch(/^nur 3: Vollzug melden/);
    expect(await platz('befehl-5')).toMatch(/^nur 2: Quittungen öffnen/);
    expect(await platz('befehl-6')).toMatch(/^1: Bearbeiten/);
  });

  it('„Vollzug melden“ öffnet die Akte gleich im Feld, die Zeile danach nicht mehr', async () => {
    stand.auftraege = [auftrag(4, LAEUFT)];
    renderSeite();
    await userEvent.click(
      await within(await li('auftrag-4')).findByRole('button', { name: /^Vollzug melden/ }),
    );
    const a = await akte('Auftrag 4');
    await waitFor(() =>
      expect(within(a).getByRole('textbox', { name: 'Vollzugsmeldung' })).toHaveFocus(),
    );
    expect(ort()).toBe('auftraege?auftrag=4');
    await userEvent.click(within(a).getByRole('button', { name: 'Schließen' }));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await userEvent.click(document.getElementById('auftrag-4')!);
    expect(
      within(await akte('Auftrag 4')).queryByRole('textbox', { name: 'Vollzugsmeldung' }),
    ).toBe(null);
  });

  it('ohne Netz ist sie gesperrt, zu den Quittungen führt sie weiter', async () => {
    stand.auftraege = [
      auftrag(2, { empfaenger: [empfaenger(1), empfaenger(2)] }),
      auftrag(4, LAEUFT),
    ];
    renderSeite();
    await waitFor(async () => expect(await platz('auftrag-4')).not.toBe(''));
    act(() => setzeOnline(false));
    await waitFor(async () => expect(await li('auftrag-4')).toHaveTextContent('ohne Netz'));
    await userEvent.click(
      within(await li('auftrag-2')).getByRole('button', { name: /^Quittungen öffnen/ }),
    );
    expect(await akte('Auftrag 2')).toBeInTheDocument();
  });

  it('ohne Schreibrecht steht dort, dass er fehlt', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: LESEN };
    stand.auftraege = [auftrag(1)];
    renderSeite();
    const zeile = await li('auftrag-1');
    expect(await platz('auftrag-1')).toBe('');
    expect(zeile.querySelector('.ll-auftrag-spalten')).toHaveTextContent(
      /^Erteilt \d+Quittiert fehlt$/,
    );
  });
});
