import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import {
  akte,
  API,
  clearStand,
  fahrzeug,
  knopf,
  neuLaden,
  posten,
  renderSeite,
  resetStand,
  stand,
} from './akteUmgebung';
import { person } from './kraefteFixture';

/** Alte Links in die Seite einer Einheit: Sie öffnen den Teil der Akte und springen hin. */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.fahrzeuge = [fahrzeug(5, 'Musterstadt 83-1', 1, 4), fahrzeug(6, 'Musterstadt 83-2', 1, 4)];
  stand.personal = [person(31, 1), person(32, 1)];
  stand.material = [
    posten(41, 'Trage 1', { einheit_id: 1 }),
    posten(42, 'Trage 2', { einheit_id: 1 }),
  ];
});
afterEach(clearStand);

const aendere = (teil: object) => {
  stand.einheiten = stand.einheiten.map((e) => (e.id === 1 ? { ...e, ...teil } : e));
};
const adresse = () => stand.ort();
const kopf = (a: HTMLElement, titel: string) =>
  [...a.querySelectorAll('summary')].find((s) => s.textContent!.startsWith(titel))!;
const isOffen = (a: HTMLElement, titel: string) => kopf(a, titel).closest('details')!.open;

describe('Ein alter Link in die Einheit', () => {
  it.each([
    ['material', 'Material'],
    ['zeitachse', 'Zeitachse'],
    ['angaben', 'Angaben'],
  ])('öffnet mit reiter=%s die Klappe „%s“ und stellt den Fokus darauf', async (reiter, titel) => {
    renderSeite(`?einheit=1&reiter=${reiter}`);
    const a = await akte();
    await waitFor(() => expect(kopf(a, titel)).toHaveFocus());
    expect(isOffen(a, titel)).toBe(true);
    expect(isOffen(a, 'Funk und Telefon')).toBe(false);
    // Der Sprung gilt einmal und steht danach nicht mehr in der Adresse.
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?einheit=1'));
  });

  it('führt mit reiter=besatzung zu „Fahrzeuge und Besatzung“', async () => {
    renderSeite('?einheit=1&reiter=besatzung');
    const a = await akte();
    await waitFor(() =>
      expect(within(a).getByRole('region', { name: 'Fahrzeuge und Besatzung' })).toContainElement(
        document.activeElement as HTMLElement,
      ),
    );
  });

  it.each([
    ['funkrufname', 'Funk und Telefon', /^Funkrufname/],
    ['fuehrer', 'Angaben', /^Einheitsführer/],
  ])('springt mit feld=%s zu seiner Angabe', async (feld, titel, name) => {
    renderSeite(`?einheit=1&feld=${feld}`);
    const a = await akte();
    await waitFor(async () => expect(await knopf(name, a)).toHaveFocus());
    expect(isOffen(a, titel)).toBe(true);
  });

  it('springt mit feld=sprechgruppen zu den Sprechgruppen', async () => {
    renderSeite('?einheit=1&feld=sprechgruppen');
    const a = await akte();
    await waitFor(() =>
      expect(within(a).getByRole('region', { name: 'Sprechgruppen' })).toHaveFocus(),
    );
  });

  it('springt mit feld=telefon zur Nummer, ohne Nummer zum Eintragen', async () => {
    const email = { mittel: 'email', wert: 'el@example.org', hinweis: null };
    aendere({ verbindungen: [email] });
    renderSeite('?einheit=1&feld=telefon');
    const a = await akte();
    await waitFor(async () => expect(await knopf('Verbindung eintragen', a)).toHaveFocus());
    aendere({ verbindungen: [email, { mittel: 'mobil', wert: '0151 1', hinweis: null }] });
    await neuLaden();
    stand.geh('/einsaetze/7/einheiten/1?feld=telefon');
    await waitFor(() => {
      expect(document.activeElement).toHaveTextContent('0151 1');
      expect(document.activeElement).toHaveAccessibleName('Mobil 0151 1');
    });
  });

  it.each([
    ['ep-32', '[data-person="32"]'],
    ['ef-6', '[data-fahrzeug="6"]'],
    ['em-42', '[data-posten="42"]'],
  ])('springt mit mittel=%s zu genau diesem', async (mittel, wo) => {
    renderSeite(`?einheit=1&mittel=${mittel}`);
    const a = await akte();
    await waitFor(() =>
      expect(a.querySelector(wo)).toContainElement(document.activeElement as HTMLElement),
    );
  });

  it.each([
    ['reiter=material', (a: HTMLElement) => kopf(a, 'Material')],
    [
      'mittel=em-42',
      (a: HTMLElement) => a.querySelector<HTMLElement>('[data-posten="42"] button')!,
    ],
  ])('wartet mit %s auf das Material, wenn es später kommt', async (suche, wo) => {
    let weiter = () => {};
    const warten = new Promise<void>((r) => (weiter = r));
    server.use(
      http.get(`${API}/material`, async () => {
        await warten;
        return HttpResponse.json(stand.material);
      }),
    );
    renderSeite(`?einheit=1&${suche}`);
    const a = await akte();
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?einheit=1'));
    expect(a).toHaveTextContent('Material: lädt');
    expect(a.querySelector('[data-posten]')).toBeNull();
    weiter();
    await waitFor(() => expect(wo(a)).toHaveFocus());
    expect(isOffen(a, 'Material')).toBe(true);
  });

  it('springt nicht mehr hin, wenn die Person inzwischen woanders ist', async () => {
    let weiter = () => {};
    const warten = new Promise<void>((r) => (weiter = r));
    server.use(
      http.get(`${API}/material`, async () => {
        await warten;
        return HttpResponse.json(stand.material);
      }),
    );
    renderSeite('?einheit=1&reiter=material');
    const a = await akte();
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?einheit=1'));
    await userEvent.click(kopf(a, 'Angaben'));
    weiter();
    await waitFor(() => expect(a.querySelector('[data-posten]')).not.toBeNull());
    expect(kopf(a, 'Angaben')).toHaveFocus();
  });

  it('springt an der Adresse der Einheit ebenso und lässt sie stehen', async () => {
    renderSeite('?einheit=2');
    await akte('Betreuungsgruppe');
    stand.geh('/einsaetze/7/einheiten/1?reiter=material');
    const a = await akte();
    await waitFor(() => expect(kopf(a, 'Material')).toHaveFocus());
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/einheiten/1'));
  });

  it('öffnet bei einem unbekannten Wert nur die Akte', async () => {
    renderSeite('?einheit=1&feld=farbe&reiter=__proto__&mittel=xx-1');
    const a = await akte();
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?einheit=1'));
    expect(a.querySelector('details.ll-klappe[open]')).toBeNull();
    expect(a).toHaveFocus();
  });

  it('holt den Fokus nicht zurück und klappt nicht wieder auf, was jemand schloss', async () => {
    renderSeite('?einheit=1&reiter=material');
    const a = await akte();
    await waitFor(() => expect(kopf(a, 'Material')).toHaveFocus());
    await userEvent.click(kopf(a, 'Material'));
    await userEvent.click(kopf(a, 'Angaben'));
    await neuLaden();
    expect(isOffen(a, 'Material')).toBe(false);
    expect(kopf(a, 'Angaben')).toHaveFocus();
  });

  it('nennt an einer aufgelösten Einheit nur, was es noch gibt', async () => {
    const weg = stand.einheiten.find((e) => e.id === 1)!;
    stand.einheiten = stand.einheiten.filter((e) => e !== weg);
    stand.aufgeloeste = [{ ...weg, aufgeloest_at: '2026-01-01 18:22:00' }];
    renderSeite('?einheit=1&reiter=material');
    await within(await akte()).findByText(/^Aufgelöst um/);
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?einheit=1'));
    expect(screen.queryByRole('button', { name: /Material/ })).toBeNull();
  });
});
