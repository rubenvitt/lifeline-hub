import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QualiSollEintrag, SchichtplanBlock } from '../../api/types';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { oeffne, waehle } from '../../test/auswahlListe';
import { tippeZeit, zeitFeld } from '../../test/zeitEingabe';
import SchichtplanBlockDialog, { type BlockSpeichern } from './SchichtplanBlockDialog';
import type { RasterZeile } from './raster';

/**
 * Blockdialog des Schichtplans, Qualifikationssoll und Kopie (LLH-1584). Das Soll steht
 * eingeklappt, sein Wert im Kopf; beim Ändern geht nur hinaus, was sich geändert hat, beim
 * Anlegen gilt leer die Vorgabe des Postens. „Als nächsten Block kopieren“ kopiert nur den
 * gespeicherten Stand.
 */

const qualifikationen = [
  { id: 1, label: 'Sanitäter', sortier: 10 },
  { id: 2, label: 'Rettungssanitäter', sortier: 20, schliesst_ein_id: 1 },
];

const ZEILEN: RasterZeile[] = [
  { schluessel: 'einheit:11', titel: 'RTW 1', gruppe: null },
  { schluessel: 'einheit:12', titel: 'Streife 2', gruppe: null },
  { schluessel: 'pause', titel: 'Pause', gruppe: null, ueberlappungErlaubt: true },
];

const block = (b: Partial<SchichtplanBlock> = {}): SchichtplanBlock => ({
  id: 7,
  von: '2026-11-07 10:00:00',
  bis: '2026-11-07 14:00:00',
  posten: { art: 'einheit', einheit_id: 11, bezeichnung: 'RTW 1', aufgeloest: false },
  befunde: [],
  offene_anforderungen: [],
  offene_plaetze: 0,
  personen: [],
  personen_anzahl: 0,
  soll_anzahl: 2,
  quali_soll: [{ qualifikation_id: 2, anzahl: 1, label: 'Rettungssanitäter' }],
  version: 3,
  ...b,
});

const vorgabe = new Map<string, readonly QualiSollEintrag[] | null>([
  ['einheit:11', [{ qualifikation_id: 2, anzahl: 1, label: 'Rettungssanitäter' }]],
  ['einheit:12', [{ qualifikation_id: 1, anzahl: 2, label: 'Sanitäter' }]],
]);

function zeige(
  b: SchichtplanBlock | null,
  extra: Partial<Parameters<typeof SchichtplanBlockDialog>[0]> = {},
) {
  server.use(http.get('/api/qualifications', () => HttpResponse.json(qualifikationen)));
  const onSpeichern = vi.fn<(s: BlockSpeichern) => Promise<unknown>>(() => Promise.resolve());
  const onKopieren = vi.fn();
  renderMitProviders(
    <SchichtplanBlockDialog
      block={b}
      zeilen={ZEILEN}
      personen={[]}
      sollVorgabe={new Map()}
      qualiVorgabe={vorgabe}
      qualiNamen={new Map(qualifikationen.map((q) => [q.id, q.label]))}
      darfSchreiben
      laeuft={false}
      speicherung={{ error: null, isPending: false, reset: () => {} }}
      onSpeichern={onSpeichern}
      onKopieren={onKopieren}
      onSchliessen={() => {}}
      {...extra}
    />,
  );
  return { onSpeichern, onKopieren, dialog: screen.getByRole('dialog') };
}

describe('SchichtplanBlockDialog · Qualifikationssoll (LLH-1584)', () => {
  it('nennt das Soll eingeklappt im Kopf und schickt nur das geänderte Feld', async () => {
    const { onSpeichern, dialog } = zeige(block());
    const kopf = within(dialog).getByRole('button', {
      name: /Qualifikationssoll · mindestens 1 Rettungssanitäter/,
    });
    await userEvent.click(kopf);
    const anzahl = within(dialog).getByRole('spinbutton', { name: 'Anzahl 1' });
    await userEvent.clear(anzahl);
    await userEvent.type(anzahl, '2');
    expect(
      within(dialog).getByRole('button', {
        name: /Qualifikationssoll · mindestens 2 Rettungssanitäter/,
      }),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toEqual({
      art: 'aendern',
      blockId: 7,
      body: { version: 3, quali_soll: [{ qualifikation_id: 2, anzahl: 2 }] },
    });
  });

  it('ohne Änderung am Qualifikationssoll bleibt es draußen; alle Zeilen entfernt heißt keins', async () => {
    const { onSpeichern, dialog } = zeige(block());
    const soll = within(dialog).getByRole('spinbutton', { name: 'Soll' });
    await userEvent.clear(soll);
    await userEvent.type(soll, '3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toEqual({
      art: 'aendern',
      blockId: 7,
      body: { version: 3, soll_anzahl: 3 },
    });
  });

  it('entfernt jemand die letzte Zeile, geht `null` hinaus (kein Soll)', async () => {
    const { onSpeichern, dialog } = zeige(block());
    await userEvent.click(within(dialog).getByRole('button', { name: /^Qualifikationssoll/ }));
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Qualifikation 1 entfernen' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toMatchObject({
      body: { version: 3, quali_soll: null },
    });
  });

  it('beim Anlegen nennt der Kopf die Vorgabe des gewählten Postens; leer geht nichts hinaus', async () => {
    const { onSpeichern, dialog } = zeige(null, {
      vorbelegt: {
        zeile: 'einheit:12',
        von: Date.UTC(2026, 10, 7, 9),
        bis: Date.UTC(2026, 10, 7, 11),
      },
    });
    expect(
      within(dialog).getByRole('button', {
        name: /Qualifikationssoll · mindestens 2 Sanitäter \(Vorgabe\)/,
      }),
    ).toBeInTheDocument();
    await oeffne('Posten');
    await waehle('Posten', 'RTW 1');
    expect(
      within(dialog).getByRole('button', {
        name: /Qualifikationssoll · mindestens 1 Rettungssanitäter \(Vorgabe\)/,
      }),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    const s = onSpeichern.mock.calls[0][0];
    expect(s.art).toBe('anlegen');
    expect('quali_soll' in s.body).toBe(false);
  });

  it('an der Pause gibt es kein Qualifikationssoll', () => {
    const { dialog } = zeige(
      block({
        posten: { art: 'pause', aufgeloest: false },
        soll_anzahl: null,
        quali_soll: null,
      }),
    );
    expect(within(dialog).queryByRole('button', { name: /Qualifikationssoll/ })).toBeNull();
  });
});

describe('SchichtplanBlockDialog · Als nächsten Block kopieren (LLH-1584)', () => {
  it('kopiert den gespeicherten Block; mit ungespeicherter Änderung ist der Knopf gesperrt', async () => {
    const { onKopieren, dialog } = zeige(block());
    const knopf = within(dialog).getByRole('button', { name: 'Als nächsten Block kopieren' });
    expect(knopf).toBeEnabled();
    const soll = within(dialog).getByRole('spinbutton', { name: 'Soll' });
    await userEvent.clear(soll);
    await userEvent.type(soll, '4');
    await waitFor(() => expect(knopf).toBeDisabled());
    await userEvent.clear(soll);
    await userEvent.type(soll, '2');
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    expect(onKopieren).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
  });

  it('eine Qualifikationszeile ohne Qualifikation sperrt den Knopf ebenso', async () => {
    const { dialog } = zeige(block());
    const knopf = within(dialog).getByRole('button', { name: 'Als nächsten Block kopieren' });
    await userEvent.click(within(dialog).getByRole('button', { name: /^Qualifikationssoll/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Qualifikation fordern' }));
    await waitFor(() => expect(knopf).toBeDisabled());
  });

  it('während die Kopie entsteht, ruht die Eingabe', () => {
    const { dialog } = zeige(block(), { kopierenLaeuft: true });
    expect(within(dialog).getByRole('spinbutton', { name: 'Soll' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Speichern' })).toBeDisabled();
  });

  it('beim Anlegen gibt es keinen Knopf', () => {
    zeige(null);
    expect(screen.queryByRole('button', { name: 'Als nächsten Block kopieren' })).toBeNull();
  });
});

describe('SchichtplanBlockDialog · „nicht am Posten“ trägt den Ausweg (LLH-2418, A5)', () => {
  it('der Knopf „Wechsel vollziehen“ steht beim Befund, nicht unten', async () => {
    const onWechsel = vi.fn();
    const b = block({
      personen: [
        {
          personal_id: 21,
          name: 'Cora',
          befunde: [{ art: 'abweichung' }],
        } as unknown as NonNullable<SchichtplanBlock['personen']>[number],
      ],
      personen_anzahl: 1,
    });
    const { dialog } = zeige(b, { onWechsel });
    const befunde = dialog.querySelector<HTMLElement>('[data-lfh="schichtplan-block-befunde"]')!;
    expect(befunde).toHaveTextContent('Cora: nicht am Posten');
    const knoepfe = dialog.querySelectorAll('[data-lfh="schichtplan-block-wechsel"]');
    expect(knoepfe).toHaveLength(1);
    expect(befunde).toContainElement(knoepfe[0] as HTMLElement);
    await userEvent.click(within(befunde).getByRole('button', { name: 'Wechsel vollziehen' }));
    expect(onWechsel).toHaveBeenCalledWith(b);
  });

  it('an einer Einheit heißt der Ausweg „Ablösung vollziehen“', () => {
    const { dialog } = zeige(block(), { onWechsel: vi.fn(), wechselText: 'Ablösung vollziehen' });
    const knopf = dialog.querySelector<HTMLElement>('[data-lfh="schichtplan-block-wechsel"]')!;
    expect(knopf).toHaveTextContent('Ablösung vollziehen');
  });

  it('ohne Befund bleibt „Wechsel vollziehen“ bei den Knöpfen unten', () => {
    const { dialog } = zeige(block(), { onWechsel: vi.fn() });
    const knopf = dialog.querySelector<HTMLElement>('[data-lfh="schichtplan-block-wechsel"]')!;
    expect(knopf).toHaveTextContent('Wechsel vollziehen');
    expect(dialog.querySelector('[data-lfh="schichtplan-block-befunde"]')).toBeNull();
  });
});

describe('SchichtplanBlockDialog · lange Schicht (LLH-2424)', () => {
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

  const STUNDE = 3_600_000;
  const VON = Date.UTC(2026, 10, 7, 9);
  const neu = (stunden: number) =>
    zeige(null, { vorbelegt: { zeile: 'einheit:11', von: VON, bis: VON + stunden * STUNDE } });
  const hinweis = (dialog: HTMLElement) => dialog.querySelector('[data-ungewoehnlich]');

  it('über 24 h fragt der Dialog einmal nach: erst „Trotzdem anlegen“, dann senden', async () => {
    const { onSpeichern, dialog } = neu(30);
    expect(hinweis(dialog)).toHaveTextContent('dauert 30 h');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    const trotzdem = await within(dialog).findByRole('button', { name: 'Trotzdem anlegen' });
    expect(onSpeichern).not.toHaveBeenCalled();
    expect(zeitFeld('Beginn')).toHaveFocus();
    expect(haptik).not.toHaveBeenCalled();
    await userEvent.click(trotzdem);
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toMatchObject({
      art: 'anlegen',
      body: { von: '2026-11-07 09:00:00', bis: '2026-11-08 15:00:00' },
    });
  });

  it('eine geänderte Zeit fragt erneut: die Bestätigung gilt nur für den bestätigten Zeitraum', async () => {
    const user = userEvent.setup();
    const { onSpeichern, dialog } = neu(30);
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await within(dialog).findByRole('button', { name: 'Trotzdem anlegen' });
    // Enter im Zeitfeld sendet das Formular ab: mit dem neuen Ende ist das wieder der erste Druck.
    await tippeZeit(user, zeitFeld('Ende'), '2026-11-09 12:00');
    await waitFor(() => expect(hinweis(dialog)).not.toHaveTextContent('dauert 30 h'));
    expect(hinweis(dialog)).toHaveTextContent(/^dauert \d+ h$/);
    expect(onSpeichern).not.toHaveBeenCalled();
    await user.click(await within(dialog).findByRole('button', { name: 'Trotzdem anlegen' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
  });

  it('genau 24 h ist üblich: kein Hinweis, der erste Druck sendet', async () => {
    const { onSpeichern, dialog } = neu(24);
    expect(hinweis(dialog)).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
  });

  it('ein schon langer Block fragt nicht, wenn nur die Notiz sich ändert', async () => {
    const { onSpeichern, dialog } = zeige(
      block({ von: '2026-11-07 10:00:00', bis: '2026-11-08 16:00:00' }),
    );
    expect(hinweis(dialog)).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: /^Notiz/ }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Notiz' }), 'Bereitschaft');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toMatchObject({
      art: 'aendern',
      body: { version: 3, notiz: 'Bereitschaft' },
    });
  });

  it('ein kurzer Block, auf über 24 h verlängert, fragt mit „Trotzdem speichern“', async () => {
    const user = userEvent.setup();
    const { onSpeichern, dialog } = zeige(block());
    expect(within(dialog).getByRole('button', { name: 'Speichern' })).toBeInTheDocument();
    // Enter im Zeitfeld ist der erste Druck: er sendet nicht.
    await tippeZeit(user, zeitFeld('Ende'), '2026-11-08 16:00');
    await waitFor(() => expect(hinweis(dialog)).toHaveTextContent(/^dauert \d+ h$/));
    const trotzdem = await within(dialog).findByRole('button', { name: 'Trotzdem speichern' });
    expect(onSpeichern).not.toHaveBeenCalled();
    await user.click(trotzdem);
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toMatchObject({ art: 'aendern', blockId: 7 });
  });
});
