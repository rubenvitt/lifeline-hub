import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { ApiError } from '../api/client';
import DokumentEingangPage, { CODE_UNGUELTIG } from './DokumentEingangPage';

const sende = vi.hoisted(() => vi.fn());
vi.mock('../api/dokumentEingang', async (original) => ({
  ...(await original<typeof import('../api/dokumentEingang')>()),
  sendeAnEingang: sende,
}));

const CODE = 'llh_de_testcode';
let geprueft: (string | null)[] = [];

function rendere(status: number) {
  geprueft = [];
  window.history.replaceState(null, '', `/eingang#${CODE}`);
  server.use(
    http.get('/api/external/v1/document-inbox', ({ request }) => {
      geprueft.push(request.headers.get('authorization'));
      return new HttpResponse(null, { status });
    }),
  );
  return renderMitProviders(<DokumentEingangPage />, { route: '/eingang' });
}

function waehleDateien(...namen: string[]) {
  const eingabe = document.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
  fireEvent.change(eingabe, {
    target: { files: namen.map((n) => new File(['x'], n, { type: 'image/jpeg' })) },
  });
}

beforeEach(() => sende.mockReset());
afterEach(() => window.history.replaceState(null, '', '/'));

describe('Seite für Externe /eingang', () => {
  it('prüft den Code als Bearer und zeigt bei 401 „Dieser Code gilt nicht mehr.“', async () => {
    rendere(401);
    expect(await screen.findByText(CODE_UNGUELTIG)).toBeTruthy();
    expect(screen.getByText('Den aktuellen Code am Bildschirm zeigen lassen.')).toBeTruthy();
    expect(geprueft).toEqual([`Bearer ${CODE}`]);
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('verlangt Name und Stelle und sendet jede Datei einzeln', async () => {
    sende.mockResolvedValue(undefined);
    rendere(204);
    await userEvent.type(await screen.findByLabelText('Name'), 'Max Polizist');
    waehleDateien('IMG_1.jpg', 'IMG_2.jpg');
    expect(await screen.findByText('IMG_2.jpg')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Stelle fehlt')).toBeTruthy();
    expect(sende).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Stelle'), 'PI Musterstadt');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Danke, angekommen.')).toBeTruthy();
    expect(sende).toHaveBeenCalledTimes(2);
    expect(sende.mock.calls[0][0]).toBe(CODE);
    expect(sende.mock.calls[0][1]).toMatchObject({
      senderName: 'Max Polizist',
      senderUnit: 'PI Musterstadt',
    });
    expect(screen.getByText('2 Dateien gesendet.')).toBeTruthy();

    // „Weitere Datei senden?“ behält Name und Stelle bis zum Neuladen.
    await userEvent.click(screen.getByRole('button', { name: 'Weitere Datei senden?' }));
    expect(await screen.findByLabelText('Name')).toHaveProperty('value', 'Max Polizist');
  });

  it('ein abgelaufener Code mitten im Senden zeigt den Hinweis statt eines Fehlers', async () => {
    sende.mockRejectedValueOnce(new ApiError(401, 'Code ungültig', { ohneSitzung: true }));
    rendere(204);
    await userEvent.type(await screen.findByLabelText('Name'), 'Max Polizist');
    await userEvent.type(screen.getByLabelText('Stelle'), 'PI Musterstadt');
    waehleDateien('IMG_1.jpg');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() => expect(screen.getByText(CODE_UNGUELTIG)).toBeTruthy());
  });

  it('ein anderer Fehler bleibt an der Datei, sie lässt sich erneut senden', async () => {
    sende.mockRejectedValueOnce(new ApiError(429, 'Zu viele Uploads', { ohneSitzung: true }));
    sende.mockResolvedValueOnce(undefined);
    rendere(204);
    await userEvent.type(await screen.findByLabelText('Name'), 'Max Polizist');
    await userEvent.type(screen.getByLabelText('Stelle'), 'PI Musterstadt');
    waehleDateien('IMG_1.jpg');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Zu viele Uploads')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Danke, angekommen.')).toBeTruthy();
    expect(screen.getByText('1 Datei gesendet.')).toBeTruthy();
  });
});
