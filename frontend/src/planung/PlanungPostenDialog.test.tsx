import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanungPosten } from '../api/types';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import PlanungPostenDialog, { type PostenSpeichern } from './PlanungPostenDialog';

/**
 * Schichtlänge eines Postens der Vorplanung (LLH-2424): bis 7 Tage möglich, über 24 h
 * ungewöhnlich. Der Dialog fragt einmal nach, und nur, wenn sich der Wert ändert.
 */

const posten = (p: Partial<PlanungPosten> = {}): PlanungPosten =>
  ({
    id: 3,
    art: 'einheit',
    bezeichnung: 'Bereitschaft',
    abschnitt: null,
    schichtlaenge_minuten: 2880,
    soll_anzahl: null,
    quali_soll: null,
    ...p,
  }) as PlanungPosten;

function zeige(p: PlanungPosten | null) {
  server.use(http.get('/api/qualifications', () => HttpResponse.json([])));
  const onSpeichern = vi.fn<(s: PostenSpeichern) => Promise<unknown>>(() => Promise.resolve());
  renderMitProviders(
    <PlanungPostenDialog
      posten={p}
      laeuft={false}
      speicherung={{ error: null, isPending: false, reset: () => {} }}
      onSpeichern={onSpeichern}
      onSchliessen={() => {}}
    />,
  );
  return { onSpeichern, dialog: screen.getByRole('dialog') };
}

const hinweis = (dialog: HTMLElement) => dialog.querySelector('[data-ungewoehnlich]');

describe('PlanungPostenDialog · Schichtlänge über 24 h (LLH-2424)', () => {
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

  it('ein neuer Posten mit 48 h fragt einmal nach und wird dann angelegt', async () => {
    const { onSpeichern, dialog } = zeige(null);
    await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), 'Bereitschaft');
    const feld = within(dialog).getByLabelText('Schichtlänge');
    await userEvent.type(feld, '48 h');
    await waitFor(() => expect(hinweis(dialog)).toHaveTextContent('dauert 48 h'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    const trotzdem = await within(dialog).findByRole('button', { name: 'Trotzdem anlegen' });
    expect(onSpeichern).not.toHaveBeenCalled();
    expect(feld).toHaveFocus();
    expect(haptik).not.toHaveBeenCalled();
    await userEvent.click(trotzdem);
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toMatchObject({
      art: 'anlegen',
      body: { bezeichnung: 'Bereitschaft', schichtlaenge_minuten: 2880 },
    });
  });

  it('ein Posten, der schon 48 h trägt, fragt nicht, wenn nur die Bezeichnung sich ändert', async () => {
    const { onSpeichern, dialog } = zeige(posten());
    expect(within(dialog).getByLabelText('Schichtlänge')).toHaveValue('48 h');
    expect(hinweis(dialog)).toBeNull();
    await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), ' Süd');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toEqual({
      art: 'aendern',
      postenId: 3,
      body: { bezeichnung: 'Bereitschaft Süd' },
    });
  });

  it('eine auf über 24 h geänderte Schichtlänge fragt mit „Trotzdem speichern“', async () => {
    const { onSpeichern, dialog } = zeige(posten({ schichtlaenge_minuten: 480 }));
    const feld = within(dialog).getByLabelText('Schichtlänge');
    await userEvent.clear(feld);
    await userEvent.type(feld, '36 h');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    const trotzdem = await within(dialog).findByRole('button', { name: 'Trotzdem speichern' });
    expect(hinweis(dialog)).toHaveTextContent('dauert 36 h');
    expect(onSpeichern).not.toHaveBeenCalled();
    await userEvent.click(trotzdem);
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0][0]).toMatchObject({ body: { schichtlaenge_minuten: 2160 } });
  });

  it('über 7 Tage ist ein Feldfehler', async () => {
    const { onSpeichern, dialog } = zeige(posten({ schichtlaenge_minuten: 480 }));
    const feld = within(dialog).getByLabelText('Schichtlänge');
    await userEvent.clear(feld);
    await userEvent.type(feld, '169 h');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await within(dialog).findByText('Zwischen 10 min und 168 h')).toBeInTheDocument();
    expect(hinweis(dialog)).toBeNull();
    expect(onSpeichern).not.toHaveBeenCalled();
  });
});
