import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { AUSGANG_UNBEKANNT_TEXT } from '../api/client';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import OfflineDownloadUrlModal from './OfflineDownloadUrlModal';
import { bestaetigeVerwerfen, findeDialogOhneRueckfrage } from '../test/verwerfen';

/** Die Offline-Download-Maske auf `ErfassungsModal`; sie kennt nur den Anlegen-Fall. */

function handler(onSend: (body: unknown) => void = () => {}, status = 200) {
  server.use(
    http.post('/api/map/offline-maps/download', async ({ request }) => {
      onSend(await request.json());
      if (status !== 200) return HttpResponse.json({ error: 'URL nicht erreichbar' }, { status });
      return HttpResponse.json({ id: 5, name: 'Deutschland', status: 'laedt' });
    }),
  );
}

function Harness({ onClose }: { onClose?: () => void }) {
  const [offen, setOffen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOffen(true)}>
        Wieder öffnen
      </button>
      <OfflineDownloadUrlModal
        offen={offen}
        onClose={() => {
          setOffen(false);
          onClose?.();
        }}
      />
    </>
  );
}

describe('OfflineDownloadUrlModal — Hülle (LFH-346/A6)', () => {
  it('trägt keine antd-Fusszeile — der Absende-Knopf liegt im Formular', async () => {
    handler();
    renderMitProviders(<Harness />);
    const knopf = await screen.findByRole('button', { name: 'Download starten' });

    expect(document.querySelector('.ant-modal-footer')).toBeNull();
    expect(knopf.closest('form')).not.toBeNull();
  });

  it('setzt den Fokus beim Öffnen ins Namensfeld', async () => {
    handler();
    renderMitProviders(<Harness />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Name')));
  });

  it('startet den Download und schliesst', async () => {
    const gesendet = vi.fn();
    const geschlossen = vi.fn();
    handler(gesendet);
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness onClose={geschlossen} />);

    await nutzer.type(await screen.findByLabelText('Name'), 'Deutschland');
    await nutzer.type(screen.getByLabelText('URL (.mbtiles)'), 'https://example.test/de.mbtiles');
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM (ODbL)');
    await nutzer.click(screen.getByRole('button', { name: 'Download starten' }));

    await waitFor(() => expect(gesendet).toHaveBeenCalledTimes(1));
    expect(gesendet.mock.calls[0][0]).toMatchObject({
      name: 'Deutschland',
      url: 'https://example.test/de.mbtiles',
      kachel_schema: 'shortbread',
    });
    await waitFor(() => expect(geschlossen).toHaveBeenCalledTimes(1));
  });

  /**
   * Enter in einem einzeiligen Feld sendet ab — die Wirkung, nicht nur die Struktur. Die
   * Attribution (Pflicht, Textarea, Enter bricht dort um) wird deshalb ZUERST getippt; abgesendet
   * wird aus der URL.
   */
  it('Enter im URL-Feld startet den Download', async () => {
    const gesendet = vi.fn();
    handler(gesendet);
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);

    const name = await screen.findByLabelText('Name');
    await waitFor(() => expect(document.activeElement).toBe(name));
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM (ODbL)');
    await nutzer.type(name, 'Deutschland');
    await nutzer.type(
      screen.getByLabelText('URL (.mbtiles)'),
      'https://example.test/de.mbtiles{Enter}',
    );

    await waitFor(() => expect(gesendet).toHaveBeenCalledTimes(1));
    expect(gesendet.mock.calls[0][0]).toMatchObject({
      name: 'Deutschland',
      url: 'https://example.test/de.mbtiles',
      lizenz: '© OSM (ODbL)',
    });
  });

  /**
   * Gegenprobe: in der Textarea bricht Enter um. Belegt über den Knopf danach — genau EIN Request
   * mit dem Umbruch; ein sofortiges „nicht aufgerufen" wäre zu früh gefragt, weil die Prüfung der
   * Hülle asynchron läuft.
   */
  it('Enter in der Attribution bricht um und sendet nicht ab', async () => {
    const gesendet = vi.fn();
    handler(gesendet);
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);

    const name = await screen.findByLabelText('Name');
    await waitFor(() => expect(document.activeElement).toBe(name));
    await nutzer.type(name, 'Deutschland');
    await nutzer.type(screen.getByLabelText('URL (.mbtiles)'), 'https://example.test/de.mbtiles');
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM{Enter}ODbL');
    expect(screen.getByLabelText('Attribution / Lizenz')).toHaveValue('© OSM\nODbL');
    await nutzer.click(screen.getByRole('button', { name: 'Download starten' }));

    await waitFor(() => expect(gesendet).toHaveBeenCalled());
    expect(gesendet).toHaveBeenCalledTimes(1);
    expect(gesendet.mock.calls[0][0]).toMatchObject({ lizenz: '© OSM\nODbL' });
  });

  it('Abbrechen leert die Felder — der zweite Aufruf startet leer', async () => {
    handler();
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);

    await nutzer.type(await screen.findByLabelText('Name'), 'Deutschland');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen(nutzer);
    await nutzer.click(screen.getByRole('button', { name: 'Wieder öffnen' }));

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue(''));
  });

  /**
   * `mutateAsync`: bei Ablehnung muss die Zusage brechen, sonst leerte die Hülle die Felder und
   * schlösse den Dialog, obwohl kein Download begonnen hat.
   */
  it('behält bei einer Ablehnung den Wortlaut und lässt den Dialog offen', async () => {
    handler(() => {}, 422);
    const geschlossen = vi.fn();
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness onClose={geschlossen} />);

    await nutzer.type(await screen.findByLabelText('Name'), 'Deutschland');
    await nutzer.type(screen.getByLabelText('URL (.mbtiles)'), 'https://example.test/de.mbtiles');
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM (ODbL)');
    await nutzer.click(screen.getByRole('button', { name: 'Download starten' }));

    // Der Grund steht im Dialog, nicht im Toast (LFH-1077, `frontend/AGENTS.md`, „Rückwege und
    // Fehler“).
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('URL nicht erreichbar');
    expect(screen.getByLabelText('Name')).toHaveValue('Deutschland');
    expect(geschlossen).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  /** Ohne Servermeldung (Leitung weg) nennt der Dialog den Netzfehler, nicht „Speichern“. Mit Netz
   *  abgebrochen ist der Ausgang unklar (LLH-2696). */
  it('nennt bei einem Netzfehler den unklaren Ausgang im Dialog', async () => {
    server.use(http.post('/api/map/offline-maps/download', () => HttpResponse.error()));
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);

    await nutzer.type(await screen.findByLabelText('Name'), 'Deutschland');
    await nutzer.type(screen.getByLabelText('URL (.mbtiles)'), 'https://example.test/de.mbtiles');
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM (ODbL)');
    await nutzer.click(screen.getByRole('button', { name: 'Download starten' }));

    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(AUSGANG_UNBEKANNT_TEXT);
    expect(within(dialog).getByRole('alert')).not.toHaveTextContent('Speichern fehlgeschlagen');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('zeigt nach Abbrechen und erneutem Öffnen keinen alten Grund', async () => {
    handler(() => {}, 422);
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);

    await nutzer.type(await screen.findByLabelText('Name'), 'Deutschland');
    await nutzer.type(screen.getByLabelText('URL (.mbtiles)'), 'https://example.test/de.mbtiles');
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM (ODbL)');
    await nutzer.click(screen.getByRole('button', { name: 'Download starten' }));
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByRole('alert');

    // Kein Warten auf das Verschwinden: rc-dialog friert den Inhalt eines schließenden Dialogs ein.
    await nutzer.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen(nutzer);
    await nutzer.click(screen.getByRole('button', { name: 'Wieder öffnen' }));
    const wieder = await findeDialogOhneRueckfrage();
    await waitFor(() => expect(within(wieder).getByLabelText('Name')).toHaveValue(''));
    expect(within(wieder).queryByRole('alert')).toBeNull();
  });
  /** LFH-1078: die Maske erklärt nichts — Format und Pflicht zeigen Feldname und Prüfung. */
  it('trägt keinen Erklärkasten und keine Technikwörter', async () => {
    handler();
    renderMitProviders(<Harness />);
    await screen.findByLabelText('URL (.mbtiles)');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Shortbread|Prep-Phase|offline ausgeliefert/),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['http://example.test/de.mbtiles', 'Nur https-Adressen'],
    ['example.test/de.mbtiles', 'Keine gültige Adresse'],
  ])('prüft die URL statt sie zu erklären: %s', async (url, meldung) => {
    const gesendet = vi.fn();
    handler(gesendet);
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);

    await nutzer.type(await screen.findByLabelText('Name'), 'Deutschland');
    await nutzer.type(screen.getByLabelText('URL (.mbtiles)'), url);
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM (ODbL)');
    await nutzer.click(screen.getByRole('button', { name: 'Download starten' }));

    expect(await screen.findByText(meldung)).toBeInTheDocument();
    expect(gesendet).not.toHaveBeenCalled();
  });

  /** Nicht strenger als der Server: keine Endungspflicht, Loopback entscheidet der Server. */
  it.each([
    'https://example.test/de.mbtiles?v=2',
    'https://example.test/s/abc/download',
    'http://maps.garage.localhost:3902/de.mbtiles',
  ])('nimmt %s an', async (url) => {
    const gesendet = vi.fn();
    handler(gesendet);
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);

    await nutzer.type(await screen.findByLabelText('Name'), 'Deutschland');
    await nutzer.type(screen.getByLabelText('URL (.mbtiles)'), url);
    await nutzer.type(screen.getByLabelText('Attribution / Lizenz'), '© OSM (ODbL)');
    await nutzer.click(screen.getByRole('button', { name: 'Download starten' }));

    await waitFor(() => expect(gesendet).toHaveBeenCalledTimes(1));
  });
});
