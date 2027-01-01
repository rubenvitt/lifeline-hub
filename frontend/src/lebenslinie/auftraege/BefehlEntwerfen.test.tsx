import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { LESEN } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import { akte, fuss, ort, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import { befehl, ENTWURF } from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const punkt = () => screen.findByRole('button', { name: /^Befehl entwerfen/ });
const open = async (ziel?: string) => {
  renderSeite(ziel);
  await waitFor(async () => expect(await punkt()).not.toHaveAttribute('aria-disabled'));
  await userEvent.click(await punkt());
  return akte('Neuer Befehl');
};
const senden = (a: HTMLElement) =>
  userEvent.click(within(a).getByRole('button', { name: /^Entwurf anlegen/ }));

describe('Befehl entwerfen', () => {
  it('geht über „Mehr“ mit Schema und Titel auf die Vollseite des Entwurfs', async () => {
    const a = await open();
    expect(ort()).toBe('auftraege?entwerfen=1');
    // Vorgewählt ist das einfache Schema; der Einzelauftrag ist kein Schema für neue.
    const schemata = within(a).getAllByRole('radio');
    expect(schemata.map((r) => r.textContent)).toEqual([
      'Befehl LAD (vereinfacht)',
      'Befehl LADEF (erweitert, SKK)',
      'Befehl SCHNEE',
    ]);
    expect(schemata[0]).toBeChecked();
    await userEvent.click(within(a).getByRole('radio', { name: 'Befehl SCHNEE' }));
    await userEvent.type(within(a).getByRole('textbox', { name: /^Titel/ }), 'Nacht');
    await senden(a);
    await waitFor(() => expect(ort()).toBe('auftraege/befehle/1'));
    expect(stand.schritte).toEqual(['entwirf befehl_schnee Nacht']);
    // „Zurück“ führt zur Liste, nicht in ein leeres Formular.
    act(() => stand.geh(-1));
    await waitFor(() => expect(ort()).toBe('auftraege'));
  });

  it('mit der Maus steht der Fokus gleich im Titel', async () => {
    const a = await open();
    await waitFor(() => expect(within(a).getByRole('textbox', { name: /^Titel/ })).toHaveFocus());
  });

  it('ohne Titel geht nichts hinaus, und das steht am Feld', async () => {
    const a = await open();
    await senden(a);
    expect(within(a).getByRole('textbox', { name: /^Titel/ })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(fuss().join()).toContain('Entwurf anlegen');
    expect(stand.schritte).toEqual([]);
  });

  it('hält Angefangenes am Einsatz, gleich mit welcher Suche', async () => {
    const a = await open('auftraege?q=deich&frage=quittung');
    await userEvent.type(within(a).getByRole('textbox', { name: /^Titel/ }), 'Nacht');
    act(() => stand.geh('/einsaetze/7/auftraege'));
    await userEvent.click(await punkt());
    const wieder = await akte('Neuer Befehl');
    expect(within(wieder).getByRole('textbox', { name: /^Titel/ })).toHaveValue('Nacht');
  });

  it('ein Doppeldruck legt nur einen an', async () => {
    const a = await open();
    await userEvent.type(within(a).getByRole('textbox', { name: /^Titel/ }), 'Nacht');
    const taste = within(a).getByRole('button', { name: /^Entwurf anlegen/ });
    act(() => {
      taste.click();
      taste.click();
    });
    await waitFor(() => expect(ort()).toBe('auftraege/befehle/1'));
    expect(stand.schritte).toHaveLength(1);
  });

  it('ging nur die Antwort verloren, findet es den Entwurf und legt keinen zweiten an', async () => {
    // Denselben Titel trägt schon ein älterer; der ist es nicht.
    stand.befehle = [befehl(4, { ...ENTWURF, titel: 'Nacht', ersteller_id: 1 })];
    stand.antwortVerloren = 'entwirf';
    const a = await open();
    await userEvent.type(within(a).getByRole('textbox', { name: /^Titel/ }), 'Nacht');
    await senden(a);
    await waitFor(() => expect(ort()).toBe('auftraege/befehle/5'));
    expect(stand.schritte).toHaveLength(1);
  });

  it('kam er nicht an, sagt es das und hält den Titel', async () => {
    stand.ohneAntwort = 'entwirf';
    const a = await open();
    await userEvent.type(within(a).getByRole('textbox', { name: /^Titel/ }), 'Nacht');
    await senden(a);
    expect(await within(a).findByRole('alert')).toHaveTextContent('Ungewiss, ob angelegt');
    expect(within(a).getByRole('textbox', { name: /^Titel/ })).toHaveValue('Nacht');
    stand.ohneAntwort = undefined;
    await senden(a);
    await waitFor(() => expect(ort()).toBe('auftraege/befehle/1'));
    expect(stand.schritte).toHaveLength(2);
  });

  it('nennt die Ablehnung des Servers im Formular', async () => {
    stand.ablehnung = { entwirf: 'Einsatz ist beendet' };
    const a = await open();
    await userEvent.type(within(a).getByRole('textbox', { name: /^Titel/ }), 'Nacht');
    await senden(a);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Nicht angelegt: Einsatz ist beendet',
    );
  });

  it('ist ohne Recht und ohne Netz gesperrt und nennt den Grund', async () => {
    renderSeite();
    await screen.findAllByRole('button', { name: /Auftrag 1/ });
    act(() => setzeOnline(false));
    expect(await punkt()).toHaveAttribute('aria-disabled', 'true');
    expect(await punkt()).toHaveAccessibleDescription('ohne Netz');
  });

  it('öffnet sich ohne Schreibrecht auch nicht aus der Adresse', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: LESEN };
    renderSeite('auftraege?entwerfen=1');
    await waitFor(() => expect(ort()).toBe('auftraege'));
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(await punkt()).toHaveAccessibleDescription(/./);
  });
});
