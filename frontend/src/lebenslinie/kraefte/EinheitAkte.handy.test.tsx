import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { setzeViewportBreite } from '../../test/viewport';
import {
  akte,
  API,
  clearStand,
  druecke,
  knopf,
  renderSeite,
  resetStand,
  stand,
} from './akteUmgebung';

/** Die Akte einer Einheit am Handy: Kopf und Fuß tragen nur, was hineinpasst. */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

/** Steht die Akte statt der Liste, liest `Seite` es am Browser ab; jsdom kennt keine Container. */
const statt = document.createElement('style');
statt.textContent = '.ll-seite[data-offen] .ll-seite-inhalt { visibility: hidden; }';

beforeEach(() => {
  localStorage.clear();
  resetStand();
  setzeViewportBreite(390);
  document.head.append(statt);
});
afterEach(async () => {
  statt.remove();
  await clearStand();
});

const fuss = async () =>
  [...(await akte()).querySelectorAll('.ll-akte-fuss button')].map((e) => e.textContent);
const kopfzeilen = async () =>
  [...(await akte()).querySelectorAll('.ll-akte-kopfzeile')].map((e) => e.textContent);
const punkt = (name: string) => screen.findByRole('menuitem', { name });
const setNichtUebernommen = () => {
  stand.einheiten = stand.einheiten.map((e) =>
    e.id === 1 ? { ...e, nicht_uebernommen_seit: '2026-01-01 14:00:00' } : e,
  );
};

describe('Die Akte einer Einheit am Handy', () => {
  it('nennt im Kopf Stärke, Stand und Abschnitt in zwei Zeilen, das Soll im Inhalt', async () => {
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1 ? { ...e, soll: { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 } } : e,
    );
    renderSeite();
    await waitFor(async () => {
      const zeilen = await kopfzeilen();
      expect(zeilen).toHaveLength(2);
      expect(zeilen[0]).toMatch(/^Stärke\u00a0\d/);
      expect(zeilen[1]).toBe('Sanitätsdienst');
    });
    expect((await akte()).querySelector('.ll-akte-inhalt')).toHaveTextContent('Soll 1/3/18//22');
  });

  it('kürzt einen langen Abschnitt nicht, er steht ganz im Inhalt', async () => {
    const lang = 'Betreuungsplatz Mehrzweckhalle Musterstadt-Nord mit Notunterkunft';
    stand.einheiten = stand.einheiten.map((e) => (e.id === 1 ? { ...e, abschnitt_name: lang } : e));
    renderSeite();
    await waitFor(async () =>
      expect((await akte()).querySelector('.ll-akte-inhalt')).toHaveTextContent(lang),
    );
    expect(await kopfzeilen()).toHaveLength(1);
  });

  it('hat unten höchstens zwei Tasten; „Verschieben“ rückt bei einer neuen Einheit unter „Mehr“', async () => {
    setNichtUebernommen();
    renderSeite();
    await knopf('Übernehmen', await akte());
    expect(await fuss()).toEqual(['Übernehmen', 'Rückmeldung eintragen']);
    await druecke('Mehr', await akte());
    (await punkt('Verschieben')).click();
    await screen.findByRole('radiogroup', { name: 'In einen Abschnitt' });
    // Der Fokus steht im heutigen Ziel; mit Esc geht es dorthin zurück, wo es begann.
    await userEvent.keyboard('{Escape}');
    await waitFor(async () =>
      expect(within(await akte()).getByRole('button', { name: 'Mehr' })).toHaveFocus(),
    );
  });

  it('„Mehr“ stellt die Frage zum Entlassen, und „Behalten“ hat den Fokus', async () => {
    server.use(
      http.get(`${API}/units/1/stand-down`, () =>
        HttpResponse.json({
          personal: [],
          fahrzeuge: [],
          material: [],
          einheiten: [],
        }),
      ),
    );
    renderSeite();
    expect(await fuss()).toEqual(['Rückmeldung eintragen', 'Verschieben']);
    await druecke('Mehr', await akte());
    (await punkt('San-Zug entlassen')).click();
    expect(await knopf('Behalten')).toHaveFocus();
  });
});

describe('Die Akte mit Handschuh am Rechner', () => {
  it('hat bei einer neuen Einheit „Verschieben“ im Inhalt statt als dritte Taste im Fuß', async () => {
    setzeViewportBreite(1280);
    statt.remove();
    localStorage.setItem('lifeline-hub.dichte', 'handschuh');
    setNichtUebernommen();
    renderSeite();
    await knopf('Übernehmen', await akte());
    expect(await fuss()).toEqual(['Übernehmen', 'Rückmeldung eintragen']);
    const verschieben = await knopf('Verschieben', await akte());
    expect(verschieben.closest('.ll-akte-inhalt')).not.toBeNull();
  });
});
