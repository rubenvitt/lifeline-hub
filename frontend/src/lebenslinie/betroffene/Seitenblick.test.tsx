import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { armRiegel } from '../../test/riegel';
import { setzeOnline } from '../../test/utils';
import { gruppen, ort, renderSeite, stand } from './betroffeneUmgebung';
import {
  blick,
  einzelne,
  flaeche,
  inBlick,
  openBlick,
  quittung,
  reload,
  resetBlick,
  sichten,
  waehle,
} from './blickUmgebung';
import { person } from './personFixture';

beforeEach(() => {
  localStorage.clear();
  return resetBlick();
});
afterEach(() => {
  setzeOnline(true);
  vi.restoreAllMocks();
});

describe('Nach einer Ablehnung der Liste', () => {
  it('403: nichts von der Person, keine Handlung, aber der Grund; der Text kommt mit dem Recht wieder', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.type(inBlick().getByRole('textbox', { name: 'Notiz' }), 'friert');
    stand.stoerung = 403;
    await reload();
    await waitFor(() => expect(blick()).toHaveTextContent(/keine Freigabe/));
    for (const was of ['R-001', 'Muster', 'Kopfplatzwunde', 'friert'])
      expect(document.body).not.toHaveTextContent(was);
    expect(inBlick().queryByRole('radio')).toBeNull();
    expect(inBlick().queryByRole('button', { name: /sichten|erfassen|Akte/ })).toBeNull();
    stand.stoerung = undefined;
    await reload();
    expect(await inBlick().findByRole('textbox', { name: 'Notiz' })).toHaveValue('friert');
  });

  it('500: Der alte Stand trägt, und die Wahl bleibt', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    stand.stoerung = 500;
    await reload();
    await screen.findByText(/^Stand /);
    expect(blick()).toHaveTextContent('Kopfplatzwunde');
    expect(flaeche('SK I, akut')).toBeChecked();
    expect(sichten()).not.toHaveAttribute('aria-disabled');
  });
});

describe('Öffnen und Blättern', () => {
  it('ein Tipp öffnet den Seitenblick, ohne die Person zu laden', async () => {
    renderSeite();
    await openBlick(/R-001/);
    expect(ort()).toBe('personen?blick=101');
    expect(blick()).toHaveAccessibleName('R-001 Muster, Ida');
    expect(blick()).toHaveTextContent('Kopfplatzwunde');
    expect(inBlick().getByText(/Adresse, Melder, Verlauf und Maßnahmen/)).toBeInTheDocument();
    expect(screen.getByTestId('titel')).toHaveTextContent(/^Betroffene$/);
    expect(einzelne()).toEqual([]);
  });

  it('nichts ist vorgewählt, der Fokus steht auf der Gruppe und nie auf einer Fläche', async () => {
    renderSeite();
    await openBlick(/R-002/);
    const alle = inBlick().getAllByRole('radio');
    expect(alle.map((r) => r.getAttribute('aria-label'))).toEqual([
      'SK I, akut',
      'SK II, schwer',
      'SK III, leicht',
      'SK IV, abwartend',
      'tot',
      'unverletzt',
    ]);
    for (const r of alle) expect(r).not.toBeChecked();
    expect(inBlick().getByRole('radiogroup', { name: 'Sichtung wählen' })).toHaveFocus();
    expect(sichten()).toHaveAttribute('aria-disabled', 'true');
    expect(sichten()).toHaveAccessibleDescription('Kategorie wählen');
  });

  it('„Akte öffnen“ sagt, dass es protokolliert wird, und führt zur Akte', async () => {
    renderSeite();
    await openBlick(/R-001/);
    const akte = inBlick().getByRole('button', { name: 'Akte öffnen' });
    expect(akte.closest('.ll-seitenblick-akte')).toHaveTextContent('wird protokolliert');
    await userEvent.click(akte);
    expect(ort()).toBe('personen/101');
  });

  // Nach dem Doppeltipp auf eine Zeile läge „Akte öffnen“ oder eine Fläche unter dem Finger.
  it('eben geöffnet nimmt nichts einen Druck an', async () => {
    renderSeite();
    await screen.findByRole('button', { name: /R-001/ });
    const warte = armRiegel();
    await openBlick(/R-001/);
    fireEvent.click(flaeche('SK I, akut'));
    fireEvent.click(inBlick().getByRole('button', { name: 'Akte öffnen' }));
    expect(flaeche('SK I, akut')).not.toBeChecked();
    expect(ort()).toBe('personen?blick=101');
    warte();
    fireEvent.click(flaeche('SK I, akut'));
    expect(flaeche('SK I, akut')).toBeChecked();
  });

  it('ein Link auf eine Person, die in der Liste fehlt, sagt es und lädt sie nicht', async () => {
    renderSeite('personen?blick=999');
    expect(
      await screen.findByText('Die Person aus dem Link steht nicht in der Liste.'),
    ).toBeVisible();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(einzelne()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Akte öffnen' }));
    expect(ort()).toBe('personen/999');
  });

  // Ein Link auf eben Erfasste trifft noch die Liste von vorhin.
  it('lädt die Liste gerade neu, behauptet er nicht, die Person fehle', async () => {
    renderSeite();
    await screen.findByRole('button', { name: /R-001/ });
    let frei = () => {};
    stand.listeHalt = new Promise((fertig) => (frei = fertig));
    stand.personen = [...stand.personen, person(4)];
    act(() => {
      void stand.client.invalidateQueries();
      stand.geh('/einsaetze/7/personen?blick=104');
    });
    await waitFor(() => expect(blick()).toHaveAccessibleName('Person'));
    expect(screen.queryByText(/aus dem Link/)).toBeNull();
    act(() => frei());
    await waitFor(() => expect(blick()).toHaveAccessibleName(/^R-004/));
  });

  it('ein Link ohne Nummer bietet keine Akte an, der Hinweis lässt sich schließen', async () => {
    renderSeite('personen?blick=abc');
    await screen.findByText('Die Person aus dem Link steht nicht in der Liste.');
    expect(screen.queryByRole('button', { name: 'Akte öffnen' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Hinweis schließen' }));
    expect(ort()).toBe('personen');
  });

  it('öffnet auch, wen die Liste mit ihrem Filter nicht zeigt', async () => {
    renderSeite('personen?sichtung=sk1&blick=102');
    await waitFor(() => expect(blick()).toHaveAccessibleName('R-002 Beispiel'));
  });
});

describe('Wechsel der Person im selben Platz', () => {
  it('Wahl, Häkchen und Grund gehen nicht mit, der Text bleibt an seiner Person', async () => {
    stand.ablehnung.sichte = [422, 'Nein'];
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.type(inBlick().getByRole('textbox', { name: /Kurzbegründung/ }), 'Atemnot');
    await waehle('SK I, akut');
    await userEvent.click(sichten());
    await inBlick().findByRole('alert');

    await openBlick(/R-002/);
    expect(blick()).toHaveAccessibleName('R-002 Beispiel');
    for (const r of inBlick().getAllByRole('radio')) expect(r).not.toBeChecked();
    expect(inBlick().getByRole('textbox', { name: /Kurzbegründung/ })).toHaveValue('');
    expect(inBlick().queryByRole('alert')).toBeNull();
    expect(document.getElementById('person-101')).toHaveTextContent('Begründung angefangen');
    expect(document.getElementById('person-102')).not.toHaveTextContent('angefangen');

    await openBlick(/R-001/);
    expect(inBlick().getByRole('textbox', { name: /Kurzbegründung/ })).toHaveValue('Atemnot');
    for (const r of inBlick().getAllByRole('radio')) expect(r).not.toBeChecked();
  });

  it('die Antwort auf R-001 ändert nichts an der Wahl bei R-002', async () => {
    let frei = () => {};
    stand.halt = new Promise((fertig) => (frei = fertig));
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    await userEvent.click(sichten());
    await openBlick(/R-002/);
    await userEvent.type(inBlick().getByRole('textbox', { name: /Kurzbegründung/ }), 'zweite');
    await waehle('tot');
    act(() => frei());
    await quittung('R-001 auf SK I gesichtet');
    expect(blick()).toHaveAccessibleName('R-002 Beispiel');
    expect(flaeche('tot')).toBeChecked();
    expect(inBlick().getByRole('textbox', { name: /Kurzbegründung/ })).toHaveValue('zweite');
  });

  it('Filter, Suche und Gliederung lassen die Wahl stehen', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    await userEvent.type(screen.getByRole('textbox', { name: /Suche/ }), 'Beispiel');
    await userEvent.click(screen.getByRole('button', { name: 'SK III leicht 1' }));
    await waitFor(() => expect(gruppen()).toEqual(['SK III, leicht 1: person-102']));
    expect(flaeche('SK I, akut')).toBeChecked();
    expect(sichten()).toHaveAccessibleName('R-001 auf SK I sichten');
  });

  // Nach dem Sichten steht die Person in einer anderen Gruppe, und eine andere rückt nach.
  it('direkt nach dem Sichten öffnet ein Tipp auf die Liste niemanden', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    armRiegel();
    fireEvent.click(sichten());
    await quittung('R-001 auf SK I gesichtet');
    fireEvent.click(document.getElementById('person-103')!);
    expect(ort()).toBe('personen?blick=101');
  });
});

describe('Tasten', () => {
  const press = (taste: string) => userEvent.keyboard(taste);

  it.each([
    ['1', 'SK I, akut'],
    ['4', 'SK IV, abwartend'],
    ['t', 'tot'],
    ['U', 'unverletzt'],
  ])('%s wählt %s und führt zur Taste, sendet aber nichts', async (kuerzel, name) => {
    renderSeite();
    await openBlick(/R-001/);
    await press(kuerzel);
    expect(flaeche(name)).toBeChecked();
    expect(sichten()).toHaveFocus();
    expect(stand.schritte).toEqual([]);
  });

  it('in einem Feld und ohne Seitenblick wählen sie nichts', async () => {
    renderSeite();
    await screen.findByRole('button', { name: /R-001/ });
    await press('1');
    expect(ort()).toBe('personen');
    await openBlick(/R-001/);
    await userEvent.type(inBlick().getByRole('textbox', { name: /Kurzbegründung/ }), '1tu');
    for (const r of inBlick().getAllByRole('radio')) expect(r).not.toBeChecked();
    expect(inBlick().getByRole('textbox', { name: /Kurzbegründung/ })).toHaveValue('1tu');
  });

  it('Pfeile blättern in der Folge am Schirm und laden niemanden', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await press('{ArrowDown}');
    await waitFor(() => expect(ort()).toBe('personen?blick=103'));
    await press('{ArrowDown}');
    await waitFor(() => expect(ort()).toBe('personen?blick=102'));
    await press('{ArrowDown}');
    expect(ort()).toBe('personen?blick=102');
    await press('{ArrowUp}');
    await waitFor(() => expect(ort()).toBe('personen?blick=103'));
    expect(einzelne()).toEqual([]);
  });

  it('auf einer Fläche bewegen Pfeile nur den Fokus', async () => {
    renderSeite();
    await openBlick(/R-001/);
    act(() => flaeche('SK I, akut').focus());
    await press('{ArrowRight}');
    expect(flaeche('SK II, schwer')).toHaveFocus();
    expect(flaeche('SK II, schwer')).not.toBeChecked();
    expect(ort()).toBe('personen?blick=101');
  });

  it('die Eingabetaste öffnet die Akte, auf einer Taste drückt sie diese', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await press('1{Enter}');
    await quittung('R-001 auf SK I gesichtet');
    expect(ort()).toBe('personen?blick=101');
    await openBlick(/R-002/);
    await press('{Enter}');
    expect(ort()).toBe('personen/102');
  });
});
