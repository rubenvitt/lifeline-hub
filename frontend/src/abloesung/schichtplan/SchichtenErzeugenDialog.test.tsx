import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { SchichtplanErzeugenBody } from '../../api/types';
import { renderMitProviders } from '../../test/utils';
import { optionenVon, oeffne, waehle } from '../../test/auswahlListe';
import SchichtenErzeugenDialog, { konfliktZeilen } from './SchichtenErzeugenDialog';
import type { RasterZeile } from './raster';

/**
 * „Schichten erzeugen“ (LLH-1584): Posten ohne Pause, Länge leer = Schichtmodell des Einsatzes
 * (sonst Pflicht), Konflikte als Zeilen im offenen Dialog.
 */

const ZEILEN: RasterZeile[] = [
  { schluessel: 'einheit:11', titel: 'RTW 1', gruppe: 'Nord' },
  { schluessel: 'uhs:3', titel: 'UHS Markt', gruppe: null },
  { schluessel: 'pause', titel: 'Pause', gruppe: null, ueberlappungErlaubt: true },
];

const konflikt = new ApiError(
  422,
  'Erzeugte Schichten überschneiden sich mit bestehenden; nichts angelegt',
  {
    zeilen: [{ art: 'planschicht', id: 4, grund: 'überschneidet sich mit 1000–1400' }],
  },
);

function zeige(schichtmodell: string | null, fehler: unknown = null) {
  const onErzeugen = vi.fn<(b: SchichtplanErzeugenBody) => Promise<unknown>>(() =>
    Promise.resolve(),
  );
  renderMitProviders(
    <SchichtenErzeugenDialog
      zeilen={ZEILEN}
      schichtmodell={schichtmodell}
      darfSchreiben
      laeuft={false}
      speicherung={{ error: fehler, isPending: false, reset: () => {} }}
      onErzeugen={onErzeugen}
      onSchliessen={() => {}}
    />,
  );
  return { onErzeugen, dialog: screen.getByRole('dialog', { name: 'Blöcke erzeugen' }) };
}

/**
 * Die Uhr steht früh am Tag: „1000“ und „1800“ liegen dann klar voraus. Liefe die Wanduhr, zeigte
 * das Feld „Beginn“ in der Stunde nach 10:00 Uhr selbst den Achtung-Hinweis „morgen · in 23 h“
 * (LLH-2469) und die Suche nach `[data-ungewoehnlich]` fände ihn statt den der Länge.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-09-24T04:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

async function fuelleZeit(dialog: HTMLElement) {
  await userEvent.type(within(dialog).getByRole('textbox', { name: 'Beginn' }), '1000');
  await userEvent.type(within(dialog).getByRole('textbox', { name: 'Ende' }), '1800');
}

describe('SchichtenErzeugenDialog (LLH-1584)', () => {
  it('bietet jeden Posten außer der Pause an', async () => {
    zeige('4 h');
    await oeffne('Posten');
    expect(optionenVon('Posten')).toEqual(['RTW 1 · Nord', 'UHS Markt']);
  });

  it('ohne Länge gilt das Schichtmodell des Einsatzes; der Platzhalter nennt es', async () => {
    const { onErzeugen, dialog } = zeige('Wechsel 0600/1800');
    expect(within(dialog).getByRole('textbox', { name: 'Länge je Schicht' })).toHaveAttribute(
      'placeholder',
      'Wechsel 0600/1800 (Vorgabe Einsatz)',
    );
    await oeffne('Posten');
    await waehle('Posten', 'UHS Markt');
    await fuelleZeit(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    await waitFor(() => expect(onErzeugen).toHaveBeenCalledTimes(1));
    const body = onErzeugen.mock.calls[0][0];
    expect(body.posten).toEqual({ art: 'uhs', uhs_id: 3 });
    expect('laenge_minuten' in body).toBe(false);
  });

  it('ohne Schichtmodell ist die Länge Pflicht; eine Länge geht in Minuten hinaus', async () => {
    const { onErzeugen, dialog } = zeige(null);
    await oeffne('Posten');
    await waehle('Posten', 'RTW 1 · Nord');
    await fuelleZeit(dialog);
    const knopf = within(dialog).getByRole('button', { name: 'Blöcke erzeugen' });
    await userEvent.click(knopf);
    expect(await within(dialog).findByText('Länge fehlt')).toBeInTheDocument();
    expect(onErzeugen).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Länge je Schicht' }), '2:30');
    await userEvent.click(knopf);
    await waitFor(() => expect(onErzeugen).toHaveBeenCalledTimes(1));
    expect(onErzeugen.mock.calls[0][0]).toMatchObject({
      posten: { art: 'einheit', einheit_id: 11 },
      laenge_minuten: 150,
    });
  });

  it('lehnt Sekunden ab wie der Server', async () => {
    const { onErzeugen, dialog } = zeige('4 h');
    await oeffne('Posten');
    await waehle('Posten', 'UHS Markt');
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Beginn' }),
      '2099-01-01 10:00:30',
    );
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Ende' }), '2099-01-01 18:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    expect(await within(dialog).findByText('Auf volle 5 Minuten')).toBeInTheDocument();
    expect(onErzeugen).not.toHaveBeenCalled();
  });

  it('nennt jeden Konflikt als Zeile', () => {
    const { dialog } = zeige('4 h', konflikt);
    expect(within(dialog).getByText('überschneidet sich mit 1000–1400')).toBeInTheDocument();
    expect(konfliktZeilen(new Error('x'))).toEqual([]);
  });
});

describe('SchichtenErzeugenDialog · Länge über 24 h (LLH-2424)', () => {
  // Die Rückfrage ist Achtung, kein Fehler (LLH-2478): der zurückgehaltene Druck läuft nicht über
  // eine Ablehnung von `onErfassen` und löst in der Hülle keine Fehler-Haptik aus.
  const haptik = vi.fn();
  beforeEach(() => {
    window.__LIFELINE_HUELLE__ = { haptics: haptik };
  });
  afterEach(() => {
    delete window.__LIFELINE_HUELLE__;
    haptik.mockClear();
  });

  const hinweis = (dialog: HTMLElement) => dialog.querySelector('[data-ungewoehnlich]');
  const laenge = (dialog: HTMLElement) =>
    within(dialog).getByRole('textbox', { name: 'Länge je Schicht' });

  it('eine eingegebene Länge über 24 h fragt einmal nach und geht dann hinaus', async () => {
    const { onErzeugen, dialog } = zeige('4 h');
    await oeffne('Posten');
    await waehle('Posten', 'UHS Markt');
    await fuelleZeit(dialog);
    await userEvent.type(laenge(dialog), '30 h');
    await waitFor(() => expect(hinweis(dialog)).toHaveTextContent('dauert 30 h'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    const trotzdem = await within(dialog).findByRole('button', { name: 'Trotzdem erzeugen' });
    expect(onErzeugen).not.toHaveBeenCalled();
    expect(laenge(dialog)).toHaveFocus();
    expect(haptik).not.toHaveBeenCalled();
    await userEvent.click(trotzdem);
    await waitFor(() => expect(onErzeugen).toHaveBeenCalledTimes(1));
    expect(onErzeugen.mock.calls[0][0]).toMatchObject({ laenge_minuten: 1800 });
  });

  it('genau 24 h fragt nicht', async () => {
    const { onErzeugen, dialog } = zeige('4 h');
    await oeffne('Posten');
    await waehle('Posten', 'UHS Markt');
    await fuelleZeit(dialog);
    await userEvent.type(laenge(dialog), '24 h');
    expect(hinweis(dialog)).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    await waitFor(() => expect(onErzeugen).toHaveBeenCalledTimes(1));
  });

  it('über 7 Tage ist ein Feldfehler, keine Rückfrage', async () => {
    const { onErzeugen, dialog } = zeige('4 h');
    await oeffne('Posten');
    await waehle('Posten', 'UHS Markt');
    await fuelleZeit(dialog);
    await userEvent.type(laenge(dialog), '169 h');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    expect(await within(dialog).findByText('Zwischen 10 min und 168 h')).toBeInTheDocument();
    expect(hinweis(dialog)).toBeNull();
    expect(onErzeugen).not.toHaveBeenCalled();
  });

  it('ohne eingegebene Länge fragt der Dialog nicht, auch wenn die Vorgabe lang ist', async () => {
    const { onErzeugen, dialog } = zeige('48 h');
    await oeffne('Posten');
    await waehle('Posten', 'UHS Markt');
    await fuelleZeit(dialog);
    expect(hinweis(dialog)).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    await waitFor(() => expect(onErzeugen).toHaveBeenCalledTimes(1));
  });
});
