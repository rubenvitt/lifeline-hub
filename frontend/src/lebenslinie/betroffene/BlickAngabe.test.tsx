import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rechteFuer } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import { change, ort, renderSeite, stand } from './betroffeneUmgebung';
import {
  blick,
  feld,
  geladene,
  inBlick,
  openBlick,
  quittung,
  reload,
  resetBlick,
  taste,
  tippe,
} from './blickUmgebung';
import { kuerzeFuerPlatte, person } from './personFixture';

beforeEach(() => {
  localStorage.clear();
  return resetBlick();
});
afterEach(() => setzeOnline(true));

const ZUSTAND = /^Zustand/;
const openZustand = async () => {
  await openBlick(/R-001/);
  await tippe(ZUSTAND);
  return feld('Zustand');
};

describe('Zustand', () => {
  it('vier Griffe am Wort, mit dem alten Wert im Feld', async () => {
    renderSeite();
    const eingabe = await openZustand();
    expect(eingabe).toHaveValue('Kopfplatzwunde');
    expect(inBlick().getByText('Kommt nicht ins Tagebuch.')).toBeVisible();
    await userEvent.type(eingabe, ', schläfrig');
    await tippe('Übernehmen');
    await quittung('R-001: Zustand geändert');
    expect(stand.schritte).toEqual(['zustand 101 Kopfplatzwunde, schläfrig']);
    expect(taste(ZUSTAND)).toHaveTextContent('Kopfplatzwunde, schläfrig');
    expect(geladene()).toEqual([]);
  });

  it('bei einer fremden Änderung stehen beide Werte da, und niemand lädt die Person', async () => {
    renderSeite();
    const eingabe = await openZustand();
    await userEvent.type(eingabe, ', meiner');
    change(101, () => ({ zustand: 'bewusstlos' }));
    await tippe('Übernehmen');
    expect(await inBlick().findByText('Inzwischen geändert: bewusstlos')).toBeVisible();
    expect(eingabe).toHaveValue('Kopfplatzwunde, meiner');
    expect(geladene()).toEqual([]);
    await tippe('Trotzdem übernehmen');
    await quittung('R-001: Zustand geändert');
    expect(stand.personen[0].zustand).toBe('Kopfplatzwunde, meiner');
  });

  it('eine Ablehnung steht am Feld, und das Getippte bleibt', async () => {
    stand.ablehnung.zustand = [422, 'Zustand ist ungültig'];
    renderSeite();
    await userEvent.type(await openZustand(), 'x');
    await tippe('Übernehmen');
    expect(await inBlick().findByText(/Zustand ist ungültig/)).toBeVisible();
    expect(feld('Zustand')).toHaveValue('Kopfplatzwundex');
  });

  it('ohne Netz ist er gesperrt und sagt es', async () => {
    renderSeite();
    await openBlick(/R-001/);
    act(() => setzeOnline(false));
    await waitFor(() => expect(taste(ZUSTAND)).toHaveAttribute('aria-disabled', 'true'));
    expect(taste(ZUSTAND)).toHaveAccessibleDescription(/Ohne Verbindung nicht änderbar/);
  });

  it.each([
    ['geschwärzt', { zustand: '[geschwärzt]' }, 'geschwärzt'],
    ['vermisst', { status: 'vermisst' as const, zustand: 'Platzwunde' }, 'Platzwunde'],
  ])('%s ist er nur zu lesen', async (_, teil, text) => {
    stand.personen = [person(1, teil)];
    renderSeite();
    await openBlick(/R-001/);
    expect(blick()).toHaveTextContent(`Zustand${text}`);
    expect(inBlick().queryByRole('button', { name: ZUSTAND })).toBeNull();
  });

  it('was die Platte nicht trägt, ist nur zu lesen', async () => {
    stand.personen = [kuerzeFuerPlatte(stand.personen[0])];
    renderSeite();
    await openBlick(/R-001/);
    expect(blick()).toHaveTextContent('Zustandnicht geladen');
    expect(inBlick().queryByRole('button', { name: ZUSTAND })).toBeNull();
  });

  it('ohne Schreibrecht ist er nur zu lesen', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: rechteFuer('beobachter') };
    renderSeite();
    await openBlick(/R-001/);
    expect(blick()).toHaveTextContent('ZustandKopfplatzwunde');
    expect(inBlick().queryByRole('button', { name: ZUSTAND })).toBeNull();
  });

  it('ein begonnener steht nach dem Schließen wieder da, die Wahl der Sichtung nicht', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.click(inBlick().getByRole('radio', { name: 'SK I, akut' }));
    await tippe(ZUSTAND);
    await userEvent.type(feld('Zustand'), ' neu');
    await tippe('Schließen');
    await openBlick(/R-001/);
    expect(feld('Zustand')).toHaveValue('Kopfplatzwunde neu');
    expect(inBlick().getByRole('radio', { name: 'SK I, akut' })).not.toBeChecked();
  });
});

describe('Notiz', () => {
  it('drei Griffe: Zeile, Feld, Taste', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.type(feld('Notiz'), 'Angehörige verständigt');
    expect(inBlick().getByText('Kommt nicht ins Tagebuch.')).toBeVisible();
    await tippe('Notiz eintragen');
    await quittung('Notiz zu R-001 eingetragen');
    expect(stand.schritte).toEqual(['notiz 101 Angehörige verständigt']);
    expect(feld('Notiz')).toHaveValue('');
    expect(geladene()).toEqual([]);
  });

  it('bleibt an ihrer Person und steht an der Zeile', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.type(feld('Notiz'), 'nur für Ida');
    await openBlick(/R-002/);
    expect(feld('Notiz')).toHaveValue('');
    expect(screen.getByRole('button', { name: /R-001.*Notiz angefangen/ })).toBeVisible();
    await openBlick(/R-001/);
    expect(feld('Notiz')).toHaveValue('nur für Ida');
  });

  it('abgelehnt steht der Grund da und der Text auch', async () => {
    stand.ablehnung.notiz = [422, 'Notiz ist ungültig'];
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.type(feld('Notiz'), 'so nicht');
    await tippe('Notiz eintragen');
    expect(
      await inBlick().findByText('Notiz zu R-001 nicht eingetragen: Notiz ist ungültig'),
    ).toBeVisible();
    expect(feld('Notiz')).toHaveValue('so nicht');
  });

  it('ohne Netz ist sie vorgemerkt', async () => {
    renderSeite();
    await openBlick(/R-001/);
    act(() => setzeOnline(false));
    await userEvent.type(feld('Notiz'), 'später');
    await tippe('Notiz vormerken');
    await quittung('Notiz zu R-001 vorgemerkt, ohne Netz');
    expect(blick()).toHaveTextContent('Notiz vorgemerkt');
    expect(stand.schritte).toEqual([]);
  });

  it('zu lang geht nichts hinaus', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.click(feld('Notiz'));
    await userEvent.paste('x'.repeat(2001));
    await tippe('Notiz eintragen');
    expect(await inBlick().findByText(/Zu lang: höchstens 2.?000 Zeichen/)).toBeVisible();
    expect(stand.schritte).toEqual([]);
  });
});

describe('Mehr und Akte', () => {
  const punkte = async () => {
    await tippe(/^Mehr/);
    return screen.getAllByRole('menuitem').map((m) => m.textContent);
  };

  it('die Karte steht gleich da und nicht unter „Mehr“: kein Griff mehr als in der bisherigen Liste', async () => {
    renderSeite();
    await openBlick(/R-001/);
    expect(taste('Akte öffnen')).toBeVisible();
    expect(taste('Auf Lagekarte verorten')).toBeVisible();
    expect(inBlick().queryByRole('button', { name: /^Mehr/ })).toBeNull();
  });

  it.each(['Maßnahme', 'Verletzung', 'Transport'])('„%s“ führt in die Akte', async (name) => {
    renderSeite();
    await openBlick(/R-001/);
    await tippe(new RegExp(`^${name}`));
    expect(screen.getByTestId('adresse')).toHaveTextContent('/personen/101');
  });

  it('die Karte kennt den Weg zurück in den Seitenblick', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await tippe('Auf Lagekarte verorten');
    expect(ort()).toBe('lagekarte?platzieren=person:101&zurueck=blick');
  });

  const schlageVor = async () => {
    await openBlick(/R-001/);
    await punkte();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Abgleich vorschlagen' }));
    await userEvent.click(await screen.findByRole('combobox'));
    await userEvent.click(await screen.findByText(/R-002/, { selector: '.ant-select-item *' }));
    await userEvent.click(screen.getByRole('button', { name: 'Vorschlagen' }));
    await waitFor(() => expect(stand.schritte).toEqual(['abgleich 101 102']));
  };

  it('wird die Vermisste während des Vorschlags gefunden, bleibt der Grund stehen', async () => {
    stand.personen = [person(1, { status: 'vermisst' }), person(2, { name: 'Beispiel' })];
    let weiter = () => undefined as void;
    stand.halt = new Promise((los) => (weiter = los));
    stand.ablehnung.abgleich = [422, 'Person ist nicht mehr vermisst'];
    renderSeite();
    await schlageVor();
    change(101, () => ({ status: 'betroffen' }));
    await reload();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    weiter();
    expect(await inBlick().findByRole('alert')).toHaveTextContent(
      'R-001: Abgleich nicht vorgeschlagen: Person ist nicht mehr vermisst',
    );
  });

  it('zu Vermissten geht nur der Abgleich', async () => {
    stand.personen = [person(1, { status: 'vermisst' }), person(2, { name: 'Beispiel' })];
    renderSeite();
    await openBlick(/R-001/);
    for (const name of [/Verbleib/, /Hilfsstelle/, /Notiz/, /Maßnahme/])
      expect(inBlick().queryByRole('button', { name })).toBeNull();
    expect(inBlick().queryByRole('textbox')).toBeNull();
    expect(await punkte()).toEqual(['Abgleich vorschlagen']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Abgleich vorschlagen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await screen.findByRole('combobox'));
    await userEvent.click(await screen.findByText(/R-002/, { selector: '.ant-select-item *' }));
    await userEvent.click(screen.getByRole('button', { name: 'Vorschlagen' }));
    await quittung('R-001: Abgleich mit R-002 vorgeschlagen');
    expect(stand.schritte).toEqual(['abgleich 101 102']);
    await waitFor(() => expect(dialog).not.toBeVisible());
    expect(geladene()).toEqual([]);
  });
});
