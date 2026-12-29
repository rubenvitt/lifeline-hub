import { http, HttpResponse } from 'msw';
import { ConfigProvider } from 'antd';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import {
  adapterFixture,
  adapterListeFixture,
  DIVERA_ART,
  diveraAdapterFixture,
  SMTP_ART,
  smtpAdapterFixture,
} from '../../test/adapterDaten';
import type { AdapterAnzeige, AdapterListe, VeranstaltungAnzeige } from '../../api/types';
import { globalKeys } from '../../api/queryKeys';
import AdapterAnsicht, { adapterPatch } from './AdapterAnsicht';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));

import { useAuth } from '../../auth/AuthContext';
import { adminFixture, authWertFixture, benutzerFixture } from '../../test/fixtures';

/** Ansicht eines Adapters (LLH-2018). */

const GEHEIM = 'neuer-geheimer-wert-77';

interface Aufruf {
  methode: string;
  pfad: string;
  body: unknown;
}

function stelleBereit(start: AdapterAnzeige, extra: Partial<AdapterListe> = {}) {
  const aufrufe: Aufruf[] = [];
  let stand = start;
  const liste = () => adapterListeFixture({ adapter: [stand], ...extra });
  const merke = async (methode: string, request: Request, pfad: string) => {
    const text = await request.text();
    aufrufe.push({ methode, pfad, body: text ? JSON.parse(text) : null });
  };
  server.use(
    http.get('/api/admin/adapter', () => HttpResponse.json(liste())),
    http.get('/api/admin/adapter/a1/attempts', () =>
      HttpResponse.json([
        {
          at: '2026-11-22 08:51:12',
          probe: false,
          erfolg: false,
          fehler_art: 'zeitueberschreitung',
          dauer_ms: 20000,
        },
        {
          at: '2026-11-22 08:50:02',
          probe: true,
          erfolg: true,
          dauer_ms: 412,
          anzahl: 4,
        },
      ]),
    ),
    http.patch('/api/admin/adapter/a1', async ({ request }) => {
      await merke('PATCH', request, 'a1');
      const body = aufrufe[aufrufe.length - 1].body as Record<string, unknown>;
      stand = {
        ...stand,
        ...(body.name ? { name: String(body.name) } : {}),
        ...(body.einstellungen ? { einstellungen: body.einstellungen as never } : {}),
        ...(body.lan_erlaubt !== undefined ? { lan_erlaubt: Boolean(body.lan_erlaubt) } : {}),
        ...('freigabe' in body
          ? {
              freigabe: body.freigabe
                ? {
                    ...(body.freigabe as { stelle: string; am: string }),
                    vermerkt_at: '2026-11-22 09:00:00',
                    vermerkt_von_name: 'Admin',
                  }
                : undefined,
            }
          : {}),
        geaendert_at: '2026-11-22 09:00:00',
      };
      return HttpResponse.json(stand);
    }),
    http.put('/api/admin/adapter/a1/secrets/:platz', async ({ request, params }) => {
      await merke('PUT', request, `geheimnis/${String(params.platz)}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('/api/admin/adapter/a1/secrets/:platz', async ({ request, params }) => {
      await merke('DELETE', request, `geheimnis/${String(params.platz)}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/admin/adapter/a1/check', async ({ request }) => {
      await merke('POST', request, 'pruefen');
      return HttpResponse.json({ erfolg: true, dauer_ms: 412, anzahl: 4 });
    }),
    http.post('/api/admin/adapter/a1/pause', async ({ request }) => {
      await merke('POST', request, 'anhalten');
      stand = { ...stand, zustand: 'aus', angehalten_at: '2026-11-22 09:00:00' };
      return HttpResponse.json(stand);
    }),
    http.post('/api/admin/adapter/a1/resume', async ({ request }) => {
      await merke('POST', request, 'fortsetzen');
      stand = { ...stand, zustand: 'ok', angehalten_at: undefined };
      return HttpResponse.json(stand);
    }),
    http.delete('/api/admin/adapter/a1', async ({ request }) => {
      await merke('DELETE', request, 'a1');
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return aufrufe;
}

function rendere(id = 'a1', { ohneBewegung = false } = {}) {
  const seiten = (
    <Routes>
      <Route path="/admin/einstellungen/anbindungen" element={<p>Liste der Anbindungen</p>} />
      <Route
        path="/admin/einstellungen/anbindungen/adapter/:adapterId"
        element={<AdapterAnsicht />}
      />
    </Routes>
  );
  return renderMitProviders(
    ohneBewegung ? (
      <ConfigProvider theme={{ token: { motion: false } }}>{seiten}</ConfigProvider>
    ) : (
      seiten
    ),
    { route: `/admin/einstellungen/anbindungen/adapter/${id}`, datenRouter: true },
  );
}

const paneel = (titel: string) =>
  screen.getByRole('heading', { name: titel }).closest<HTMLElement>('section')!;

describe('AdapterAnsicht', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  it('zeigt Kopf, Zustand und Verlauf eines gestörten Adapters', async () => {
    stelleBereit(
      adapterFixture('a1', {
        name: 'Alarmquelle Leitstelle',
        zustand: 'gestoert',
        fehler_seit: '2026-11-22 08:42:00',
        fehlversuche: 3,
        letzter_fehler: { at: '2026-11-22 08:51:00', art: 'zeitueberschreitung' },
      }),
    );
    rendere();
    expect(
      await screen.findByRole('heading', { name: /Alarmquelle Leitstelle/ }),
    ).toBeInTheDocument();
    const zustand = paneel('Zustand');
    expect(zustand).toHaveTextContent('gestört');
    expect(zustand).toHaveTextContent('3 Fehlversuche');
    expect(zustand).toHaveTextContent('Keine Antwort in 20 s');
    expect(zustand).toHaveTextContent('4 Einträge');
    const verlauf = paneel('Letzte Versuche');
    expect(
      await within(verlauf).findByText('erreichbar · 4 Einträge · Prüfung'),
    ).toBeInTheDocument();
    expect(within(verlauf).getByText('Keine Antwort in 20 s')).toBeInTheDocument();
  });

  it('prüft die Verbindung und zeigt das Ergebnis, ohne den Zustand zu ändern', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Verbindung prüfen' }));
    await screen.findByText(/Verbindung prüfen: erreichbar · 4 Einträge/);
    expect(document.querySelector('[data-lfh="adapter-pruefung"]')).toHaveTextContent(
      '412 ms · nichts übernommen',
    );
    expect(aufrufe.map((a) => a.pfad)).toEqual(['pruefen']);
  });

  it('threema_zeigt_guthaben', async () => {
    stelleBereit(adapterFixture('a1', { art: 'threema', letzte_anzahl: 1234 }));
    rendere();
    await screen.findByText(/1\.234 Credits/);
    expect(document.querySelector('[data-lfh="adapter-threema-guthaben"]')).toHaveTextContent(
      /1\.234 Credits/,
    );
    expect(screen.queryByText(/Kein Guthaben/)).toBeNull();
  });

  it('threema_zeigt_die_callback_url_mit_der_adapter_id', async () => {
    stelleBereit(adapterFixture('a1', { art: 'threema', letzte_anzahl: 5 }));
    rendere();
    const url = `${window.location.origin}/api/integrations/a1/threema-callback`;
    expect(await screen.findByText(url)).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="adapter-threema-callback"]')).toHaveTextContent(
      /Adminbereich von Threema/,
    );
  });

  it('threema_guthaben_null_zeigt_hinweis', async () => {
    stelleBereit(adapterFixture('a1', { art: 'threema', letzte_anzahl: 0 }));
    rendere();
    expect(
      await screen.findByText(
        'Kein Guthaben: jeder Versand scheitert, bis Credits nachgekauft sind.',
      ),
    ).toBeInTheDocument();
  });

  it('hält an und setzt fort', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Anhalten' }));
    expect(await screen.findByRole('button', { name: 'Fortsetzen' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fortsetzen' }));
    expect(await screen.findByRole('button', { name: 'Anhalten' })).toBeInTheDocument();
    expect(aufrufe.map((a) => a.pfad)).toEqual(['anhalten', 'fortsetzen']);
  });

  it('ändert Name und Einstellungen mit Basis', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Einstellungen bearbeiten' }));
    const standort = screen.getByRole('textbox', { name: 'Standort-Kennung' });
    await user.clear(standort);
    await user.type(standort, 'WA-02');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          methode: 'PATCH',
          pfad: 'a1',
          body: {
            einstellungen: { url: 'https://alarm.example/api', standort: 'WA-02' },
            basis_geaendert_at: '2026-11-21 17:04:00',
          },
        },
      ]),
    );
  });

  it('fragt vor einem neuen Ziel und sendet ohne Bestätigung nichts', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Einstellungen bearbeiten' }));
    const url = screen.getByRole('textbox', { name: 'Adresse' });
    await user.clear(url);
    await user.type(url, 'https://alarm2.example/api');
    // In jsdom endet die Ausblend-Animation des Dialogs nie: den Knopf vorher greifen
    // (`test/rueckfrage.ts`).
    const speichern = screen.getByRole('button', { name: 'Speichern' });
    await user.click(speichern);
    const frage = await screen.findByRole('dialog', {
      name: 'Neues Ziel: Geheimnisse werden entfernt',
    });
    expect(frage).toHaveTextContent('alarm.example → alarm2.example');
    expect(frage).toHaveTextContent('API-Schlüssel');
    await user.click(within(frage).getByRole('button', { name: 'Abbrechen' }));
    expect(
      await screen.findByText(/Nicht gespeichert: das neue Ziel ist nicht bestätigt/),
    ).toBeInTheDocument();
    expect(aufrufe).toEqual([]);

    await user.click(speichern);
    await user.click(within(frage).getByRole('button', { name: 'Speichern und entfernen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          methode: 'PATCH',
          pfad: 'a1',
          body: {
            einstellungen: { url: 'https://alarm2.example/api', standort: 'WA-01' },
            basis_geaendert_at: '2026-11-21 17:04:00',
          },
        },
      ]),
    );
  });

  it('fragt nach dem Stand des Servers, nicht nach einem veralteten Cache', async () => {
    const ohneGeheimnis = adapterFixture('a1', {
      geheimnisse: adapterFixture('a1').geheimnisse.map((g) => ({ ...g, is_gesetzt: false })),
    });
    const aufrufe = stelleBereit(ohneGeheimnis);
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Einstellungen bearbeiten' }));
    // Inzwischen setzt jemand ein Geheimnis; die Seite hat es noch nicht neu geladen.
    server.use(
      http.get('/api/admin/adapter', () =>
        HttpResponse.json(adapterListeFixture({ adapter: [adapterFixture('a1')] })),
      ),
    );
    const url = screen.getByRole('textbox', { name: 'Adresse' });
    await user.clear(url);
    await user.type(url, 'https://alarm2.example/api');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByRole('dialog', { name: 'Neues Ziel: Geheimnisse werden entfernt' }),
    ).toBeInTheDocument();
    expect(aufrufe).toEqual([]);
  });

  it('fragt ohne gesetztes Geheimnis nicht nach dem neuen Ziel', async () => {
    const ohneGeheimnis = adapterFixture('a1', {
      geheimnisse: adapterFixture('a1').geheimnisse.map((g) => ({ ...g, is_gesetzt: false })),
    });
    const aufrufe = stelleBereit(ohneGeheimnis);
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Einstellungen bearbeiten' }));
    const url = screen.getByRole('textbox', { name: 'Adresse' });
    await user.clear(url);
    await user.type(url, 'https://alarm2.example/api');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe.map((a) => a.methode)).toEqual(['PATCH']));
    expect(
      screen.queryByRole('dialog', { name: 'Neues Ziel: Geheimnisse werden entfernt' }),
    ).not.toBeInTheDocument();
  });

  it('nennt einen anderen Konflikt als „veraltet“ am Paneel, ohne Rückfrage', async () => {
    stelleBereit(adapterFixture('a1'));
    server.use(
      http.patch('/api/admin/adapter/a1', () =>
        HttpResponse.json({ error: 'Diese Instanz meldet sich beim Hub.' }, { status: 409 }),
      ),
    );
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Einstellungen bearbeiten' }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.type(name, ' 2');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Diese Instanz meldet sich beim Hub.')).toBeInTheDocument();
    expect(screen.queryByText('Zwischenzeitlich geändert')).not.toBeInTheDocument();
  });

  it('zeigt einen angehaltenen Adapter unbekannter Art mit „Fortsetzen“ und ohne Schreibwege', async () => {
    stelleBereit(
      adapterFixture('a1', {
        art: 'weg',
        art_bezeichnung: undefined,
        zustand: 'art_unbekannt',
        angehalten_at: '2026-11-22 08:00:00',
        geheimnisse: [],
      }),
    );
    rendere();
    expect(await screen.findByRole('button', { name: 'Fortsetzen' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Verbindung prüfen' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Ziel im lokalen Netz erlauben' })).toBeDisabled();
    expect(screen.getByText(/ihre Plätze sind unbekannt/)).toBeInTheDocument();
    expect(screen.getByText('ruft nicht ab')).toBeInTheDocument();
  });

  it('setzt ein Geheimnis, ohne den Wert irgendwo zu behalten', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    const { client } = rendere();
    const zeile = await screen.findByTestId('geheimfeld-kennwort');
    await user.click(within(zeile).getByRole('button', { name: 'Setzen' }));
    await user.type(screen.getByLabelText('Neuer Wert für Kennwort des Abrufkontos'), GEHEIM);
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        { methode: 'PUT', pfad: 'geheimnis/kennwort', body: { wert: GEHEIM } },
      ]),
    );
    expect(document.body.innerHTML).not.toContain(GEHEIM);
    const cache = JSON.stringify([
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
      client
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
    ]);
    expect(cache).not.toContain(GEHEIM);
    expect(client.getQueryData(globalKeys.adapter())).toBeDefined();
  });

  it('entfernt ein Geheimnis nach der Rückfrage', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    const zeile = await screen.findByTestId('geheimfeld-token');
    await user.click(within(zeile).getByRole('button', { name: 'Entfernen …' }));
    await user.click(await screen.findByRole('button', { name: 'Entfernen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([{ methode: 'DELETE', pfad: 'geheimnis/token', body: null }]),
    );
  });

  it('sperrt die Geheimfelder ohne Schlüssel des Geheimnisspeichers', async () => {
    stelleBereit(adapterFixture('a1'), { speicher: 'fehlt', speicher_fingerabdruck: undefined });
    rendere();
    const zeile = await screen.findByTestId('geheimfeld-token');
    expect(within(zeile).getByRole('button', { name: 'Ersetzen' })).toBeDisabled();
    expect(
      screen.getByText(/Schlüssel fehlt: Geheimnisse lassen sich nicht setzen/),
    ).toBeInTheDocument();
  });

  it('erlaubt ein Ziel im lokalen Netz erst nach Rückfrage', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('switch', { name: 'Ziel im lokalen Netz erlauben' }));
    const frage = await screen.findByRole('dialog', { name: 'Ziel im lokalen Netz erlauben?' });
    expect(aufrufe).toEqual([]);
    await user.click(within(frage).getByRole('button', { name: 'Erlauben' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          methode: 'PATCH',
          pfad: 'a1',
          body: { lan_erlaubt: true, basis_geaendert_at: '2026-11-21 17:04:00' },
        },
      ]),
    );
    expect(
      await screen.findByRole('switch', { name: 'Ziel im lokalen Netz erlauben' }),
    ).toBeChecked();
  });

  it('löscht nach der Rückfrage und kehrt zur Liste zurück', async () => {
    const aufrufe = stelleBereit(adapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    await user.click(await screen.findByRole('button', { name: 'Löschen …' }));
    const frage = await screen.findByRole('dialog', { name: 'Adapter a1 löschen?' });
    await user.click(within(frage).getByRole('button', { name: 'Löschen' }));
    expect(await screen.findByText('Liste der Anbindungen')).toBeInTheDocument();
    expect(aufrufe.map((a) => `${a.methode} ${a.pfad}`)).toEqual(['DELETE a1']);
  });

  it('meldet eine unbekannte Kennung', async () => {
    stelleBereit(adapterFixture('a1'));
    rendere('zz');
    expect(await screen.findByText('Adapter nicht gefunden')).toBeInTheDocument();
  });

  it('lässt die Führungskraft nur den Zustand lesen', async () => {
    vi.mocked(useAuth).mockReturnValue(
      authWertFixture(benutzerFixture({ org_rolle: 'fuehrungskraft' })),
    );
    stelleBereit(adapterFixture('a1', { einstellungen: undefined }));
    rendere();
    expect(await screen.findByRole('heading', { name: 'Zustand' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verbindung prüfen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ersetzen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('https://alarm.example/api')).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Ziel im lokalen Netz erlauben' })).toBeDisabled();
  });

  it('sperrt alle Schreibwege am gekoppelten ELW', async () => {
    stelleBereit(adapterFixture('a1'), { gesperrt_grund: 'Diese Instanz meldet sich beim Hub.' });
    rendere();
    expect(await screen.findByText('Diese Instanz meldet sich beim Hub.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verbindung prüfen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Anhalten' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Ersetzen' })).not.toBeInTheDocument();
  });

  /** LLH-1193: eine Art, die Alarme abruft, trägt die Freigabe des Aufgabenträgers. */
  it('vermerkt die Freigabe an einem Divera-Adapter', async () => {
    const aufrufe = stelleBereit(diveraAdapterFixture('a1'), { arten: [DIVERA_ART] });
    const user = userEvent.setup();
    rendere();
    const freigabe = await screen.findByRole('heading', { name: 'Freigabe' });
    const bereich = freigabe.closest<HTMLElement>('section')!;
    expect(within(bereich).getByText('ohne Freigabe')).toBeInTheDocument();
    await user.click(within(bereich).getByRole('button', { name: 'Freigabe vermerken …' }));
    const dialog = await screen.findByRole('dialog', { name: 'Freigabe für Adapter a1' });
    await user.type(within(dialog).getByLabelText('Stelle'), 'Leitstelle Musterkreis');
    await user.click(within(dialog).getByRole('button', { name: 'Freigabe vermerken' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          methode: 'PATCH',
          pfad: 'a1',
          body: {
            freigabe: {
              stelle: 'Leitstelle Musterkreis',
              am: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            },
          },
        },
      ]),
    );
    expect(
      await within(paneel('Freigabe')).findByText('Leitstelle Musterkreis'),
    ).toBeInTheDocument();
    expect(within(paneel('Freigabe')).getByText('Admin')).toBeInTheDocument();
    expect(
      within(paneel('Freigabe')).getByRole('button', { name: 'Freigabe ändern …' }),
    ).toBeInTheDocument();
  });

  it('entfernt die Freigabe erst nach der Rückfrage', async () => {
    const aufrufe = stelleBereit(
      diveraAdapterFixture('a1', {
        freigabe: {
          stelle: 'Leitstelle Musterkreis',
          am: '2026-11-20',
          vermerkt_at: '2026-11-21 08:00:00',
          vermerkt_von_name: 'Admin',
        },
      }),
      { arten: [DIVERA_ART] },
    );
    const user = userEvent.setup();
    rendere();
    expect(await screen.findByText('20.11.2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Freigabe entfernen …' }));
    const frage = await screen.findByRole('dialog', { name: 'Freigabe von Adapter a1 entfernen?' });
    expect(aufrufe).toEqual([]);
    await user.click(within(frage).getByRole('button', { name: 'Freigabe entfernen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([{ methode: 'PATCH', pfad: 'a1', body: { freigabe: null } }]),
    );
    expect(await within(paneel('Freigabe')).findByText('ohne Freigabe')).toBeInTheDocument();
  });

  it('zeigt die Freigabe nur bei einer Art, die Alarme abruft', async () => {
    stelleBereit(adapterFixture('a1'));
    rendere();
    expect(await screen.findByRole('heading', { name: 'Zustand' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Freigabe' })).not.toBeInTheDocument();
  });

  it('lässt die Führungskraft die Freigabe nur lesen', async () => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(benutzerFixture()));
    stelleBereit(diveraAdapterFixture('a1'), { arten: [DIVERA_ART] });
    rendere();
    expect(await screen.findByText('ohne Freigabe')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Freigabe vermerken …' })).not.toBeInTheDocument();
  });

  /** LLH-2669: Webhook-Adresse, die den Abruf anstößt. */
  describe('Webhook', () => {
    const SCHLUESSEL = `llh_ew_${'A'.repeat(43)}`;
    const MIT_WEBHOOK = {
      angelegt_at: '2026-12-29 18:00:00',
      angelegt_von_name: 'Admin',
      zuletzt_at: '2026-12-29 18:05:00',
    };

    function mitWebhookRouten(start: AdapterAnzeige) {
      const aufrufe = stelleBereit(start, { arten: [DIVERA_ART] });
      let stand = start;
      server.use(
        http.get('/api/admin/adapter', () =>
          HttpResponse.json(adapterListeFixture({ adapter: [stand], arten: [DIVERA_ART] })),
        ),
        http.post('/api/admin/adapter/a1/webhook', () => {
          aufrufe.push({ methode: 'POST', pfad: 'webhook', body: null });
          stand = { ...stand, webhook: { ...MIT_WEBHOOK, zuletzt_at: undefined } };
          return HttpResponse.json({ schluessel: SCHLUESSEL, adapter: stand }, { status: 201 });
        }),
        http.delete('/api/admin/adapter/a1/webhook', () => {
          aufrufe.push({ methode: 'DELETE', pfad: 'webhook', body: null });
          stand = { ...stand, webhook: undefined };
          return HttpResponse.json(stand);
        }),
      );
      return aufrufe;
    }

    it('erzeugt die Adresse und zeigt sie genau einmal', async () => {
      const aufrufe = mitWebhookRouten(diveraAdapterFixture('a1'));
      const user = userEvent.setup();
      rendere('a1', { ohneBewegung: true });
      await screen.findByRole('heading', { name: 'Webhook' });
      const bereich = paneel('Webhook');
      expect(within(bereich).getByText('keine Adresse · Abruf nur im Intervall')).toBeVisible();
      await user.click(within(bereich).getByRole('button', { name: 'Adresse erzeugen' }));
      const dialog = await screen.findByRole('dialog', {
        name: 'Webhook-Adresse für Adapter a1',
      });
      expect(aufrufe).toEqual([{ methode: 'POST', pfad: 'webhook', body: null }]);
      expect(
        within(dialog).getByText(`${window.location.origin}/api/v1/intake/${SCHLUESSEL}/trigger`),
      ).toBeInTheDocument();
      // Erst ganz eingeblendet: im ersten Schritt der Einblendung ist der Dialog durchsichtig.
      await waitFor(() => expect(dialog).toBeVisible());
      await user.click(within(dialog).getByRole('button', { name: 'Fertig' }));
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: 'Webhook-Adresse für Adapter a1' }),
        ).not.toBeInTheDocument(),
      );
      expect(screen.queryByText(new RegExp(SCHLUESSEL))).not.toBeInTheDocument();
      expect(within(paneel('Webhook')).getByText('noch nie')).toBeVisible();
      expect(
        within(paneel('Webhook')).getByRole('button', { name: 'Neue Adresse …' }),
      ).toBeVisible();
    });

    it('wechselt und entfernt die Adresse erst nach der Rückfrage', async () => {
      const aufrufe = mitWebhookRouten(diveraAdapterFixture('a1', { webhook: MIT_WEBHOOK }));
      const user = userEvent.setup();
      rendere('a1', { ohneBewegung: true });
      await screen.findByRole('heading', { name: 'Webhook' });
      expect(within(paneel('Webhook')).getByText('Admin')).toBeVisible();

      await user.click(within(paneel('Webhook')).getByRole('button', { name: 'Neue Adresse …' }));
      const neu = await screen.findByRole('dialog', {
        name: 'Neue Webhook-Adresse für Adapter a1?',
      });
      expect(aufrufe).toEqual([]);
      await user.click(within(neu).getByRole('button', { name: 'Neue Adresse erzeugen' }));
      const adresse = await screen.findByRole('dialog', {
        name: 'Webhook-Adresse für Adapter a1',
      });
      await user.click(within(adresse).getByRole('button', { name: 'Fertig' }));
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: 'Webhook-Adresse für Adapter a1' }),
        ).not.toBeInTheDocument(),
      );

      await user.click(
        within(paneel('Webhook')).getByRole('button', { name: 'Adresse entfernen …' }),
      );
      const weg = await screen.findByRole('dialog', {
        name: 'Webhook-Adresse von Adapter a1 entfernen?',
      });
      await user.click(within(weg).getByRole('button', { name: 'Adresse entfernen' }));
      await waitFor(() =>
        expect(aufrufe).toEqual([
          { methode: 'POST', pfad: 'webhook', body: null },
          { methode: 'DELETE', pfad: 'webhook', body: null },
        ]),
      );
      expect(
        await within(paneel('Webhook')).findByText('keine Adresse · Abruf nur im Intervall'),
      ).toBeVisible();
    });

    it('zeigt das Paneel nur bei einer Art, die einen Webhook nimmt', async () => {
      stelleBereit(adapterFixture('a1'));
      rendere();
      expect(await screen.findByRole('heading', { name: 'Zustand' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Webhook' })).not.toBeInTheDocument();
    });

    it('lässt die Führungskraft die Adresse nur sehen, nicht erzeugen', async () => {
      vi.mocked(useAuth).mockReturnValue(authWertFixture(benutzerFixture()));
      mitWebhookRouten(diveraAdapterFixture('a1', { webhook: MIT_WEBHOOK }));
      rendere();
      await screen.findByRole('heading', { name: 'Webhook' });
      expect(within(paneel('Webhook')).getByText('Zuletzt aufgerufen')).toBeVisible();
      expect(
        within(paneel('Webhook')).queryByRole('button', { name: 'Neue Adresse …' }),
      ).not.toBeInTheDocument();
    });
  });

  /** LLH-2094: das Matrix-Konto trägt den Hinweis zur Verifizierung, andere Arten nicht. */
  it('zeigt beim Matrix-Konto den Hinweis zur Verifizierung', async () => {
    stelleBereit(adapterFixture('a1', { art: 'matrix', art_bezeichnung: 'Matrix' }));
    rendere();
    expect(await screen.findByRole('heading', { name: 'Verifizierung' })).toBeInTheDocument();
    expect(screen.getByText(/nicht verifiziert/)).toBeInTheDocument();
  });

  /** LLH-1194: der Stammdaten-Abruf zeigt seinen offenen Schnappschuss und „Erneut vorlegen“. */
  it('bietet beim Stammdaten-Abruf Hinweis und „Erneut vorlegen“', async () => {
    const aufrufe = stelleBereit(
      adapterFixture('a1', { art: 'stammdaten_abruf', art_bezeichnung: 'Stammdaten-Abruf' }),
    );
    server.use(
      http.get('/api/master-data/import/snapshots', () =>
        HttpResponse.json({
          schnappschuesse: [
            {
              id: 's1',
              adapter_id: 'a1',
              adapter_name: 'Adapter a1',
              herkunft: 'Helferverwaltung',
              anzahl: { fahrzeuge: 0, personal: 3, qualifikationen: 0 },
              abgerufen_at: '2026-11-24 08:15:00',
            },
            {
              id: 's2',
              adapter_id: 'a9',
              adapter_name: 'Anderer',
              herkunft: 'Andere Quelle',
              anzahl: { fahrzeuge: 0, personal: 1, qualifikationen: 0 },
              abgerufen_at: '2026-11-24 08:15:00',
            },
          ],
        }),
      ),
      http.post('/api/admin/adapter/a1/resubmit', async ({ request }) => {
        aufrufe.push({ methode: 'POST', pfad: 'resubmit', body: (await request.text()) || null });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    rendere();
    expect(
      await screen.findByText(/^Neue Personaldaten aus Helferverwaltung vom .+ zum Prüfen$/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/aus Andere Quelle/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut vorlegen' }));
    await waitFor(() =>
      expect(aufrufe).toContainEqual({ methode: 'POST', pfad: 'resubmit', body: null }),
    );
    expect(
      await screen.findByText('Wird beim nächsten Abruf erneut zum Prüfen vorgelegt'),
    ).toBeInTheDocument();
  });

  it('zeigt „Erneut vorlegen“ nicht bei Arten ohne Schnappschuss', async () => {
    stelleBereit(adapterFixture('a1'));
    rendere();
    await screen.findByRole('button', { name: 'Verbindung prüfen' });
    expect(screen.queryByRole('button', { name: 'Erneut vorlegen' })).not.toBeInTheDocument();
  });

  /** LLH-2126: eine Versand-Anbindung spricht von Prüfung, nicht von Abruf. */
  describe('Versand-Anbindung', () => {
    const bereit = (extra: Partial<AdapterAnzeige> = {}) =>
      stelleBereit(smtpAdapterFixture('a1', extra), { arten: [SMTP_ART] });

    it('zeigt Prüfung statt Abruf und kein Intervall', async () => {
      bereit();
      rendere();
      const zustand = await waitFor(() => paneel('Zustand'));
      expect(zustand).toHaveTextContent('Zuletzt geprüft');
      expect(zustand).not.toHaveTextContent('Zuletzt erfolgreich');
      expect(zustand).not.toHaveTextContent('Einträge');
      expect(zustand).toHaveTextContent('Nächste Prüfung');
      expect(zustand).not.toHaveTextContent('Nächster Versuch');
      expect(paneel('Einstellungen')).not.toHaveTextContent('Intervall');
      const verlauf = paneel('Letzte Prüfungen');
      expect(await within(verlauf).findByText('erreichbar · Prüfung')).toBeInTheDocument();
      expect(within(verlauf).getByText('Keine Antwort in 20 s')).toBeInTheDocument();
    });

    it('nennt eine noch nie geprüfte Anbindung „noch nicht geprüft“', async () => {
      bereit({ zustand: 'wartet', letzter_erfolg_at: undefined, letzte_anzahl: undefined });
      server.use(http.get('/api/admin/adapter/a1/attempts', () => HttpResponse.json([])));
      rendere();
      const zustand = await waitFor(() => paneel('Zustand'));
      expect(zustand).toHaveTextContent('noch nicht geprüft');
      expect(zustand).not.toHaveTextContent('abgerufen');
      expect(
        await within(paneel('Letzte Prüfungen')).findByText('Noch keine Prüfung.'),
      ).toBeInTheDocument();
    });

    it('zeigt das Ergebnis von „Verbindung prüfen“ ohne „nichts übernommen“', async () => {
      bereit();
      const user = userEvent.setup();
      rendere();
      await user.click(await screen.findByRole('button', { name: 'Verbindung prüfen' }));
      await screen.findByText(/Verbindung prüfen: erreichbar/);
      const ergebnis = document.querySelector('[data-lfh="adapter-pruefung"]');
      expect(ergebnis).toHaveTextContent('412 ms');
      expect(ergebnis).not.toHaveTextContent('nichts übernommen');
      expect(ergebnis).not.toHaveTextContent('Einträge');
    });

    it('zeigt die letzte Übergabe aus dem Ausgang (LLH-2160)', async () => {
      bereit({
        letzte_uebergabe: {
          at: '2026-12-10 10:00:00',
          channel: 'email',
          state: 'fehlgeschlagen',
          error: 'abgelehnt',
        },
      });
      rendere();
      const zustand = await waitFor(() => paneel('Zustand'));
      expect(zustand).toHaveTextContent('Letzte Übergabe');
      expect(zustand).toHaveTextContent('fehlgeschlagen: Vom Mailserver abgelehnt');
    });

    it('nennt eine Anbindung ohne Versand „noch keine“', async () => {
      bereit();
      rendere();
      const zustand = await waitFor(() => paneel('Zustand'));
      expect(zustand).toHaveTextContent('Letzte Übergabe');
      expect(zustand).toHaveTextContent('noch keine');
    });

    it('lässt das Intervall aus dem Patch einer Versand-Art', () => {
      const vorher = { name: 'Ausgang', intervall_s: 3600 };
      const nachher = { name: 'Mail' } as unknown as typeof vorher;
      expect(adapterPatch(SMTP_ART, vorher, nachher)).toEqual({ name: 'Mail' });
    });
  });

  it('zeigt bei unbekannter Art weiter die Abruf-Texte', async () => {
    stelleBereit(smtpAdapterFixture('a1', { zustand: 'art_unbekannt' }), { arten: [] });
    rendere();
    const zustand = await waitFor(() => paneel('Zustand'));
    expect(zustand).toHaveTextContent('Zuletzt erfolgreich');
    expect(paneel('Letzte Versuche')).toBeInTheDocument();
    expect(zustand).not.toHaveTextContent('Letzte Übergabe');
  });
});

describe('AdapterAnsicht · abgerufene Veranstaltungen (LLH-2335)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  const VERANSTALTUNGS_ADAPTER = adapterFixture('a1', {
    art: 'veranstaltungen_abruf',
    art_bezeichnung: 'Veranstaltungen (Schnittstelle v1)',
  });

  const veranstaltung = (extra: Partial<VeranstaltungAnzeige> = {}): VeranstaltungAnzeige => ({
    id: 'v1',
    name: 'Stadtfest',
    kind: 'sanitaetsdienst',
    status: 'zugesagt',
    location: 'Marktplatz',
    organizer: 'Stadtmarketing',
    remark: 'Zwei Trupps',
    starts_at: '2026-12-12 07:00:00',
    ends_at: '2026-12-12 21:00:00',
    changed_at: '2026-12-01 08:00:00',
    ...extra,
  });

  /** Die Zeilen des Paneels, sobald sie da sind. */
  async function zeilenDerListe() {
    let zeilen: HTMLElement[] = [];
    await waitFor(() => {
      zeilen = [...document.querySelectorAll<HTMLElement>('[data-lfh="adapter-veranstaltung"]')];
      expect(zeilen.length).toBeGreaterThan(0);
    });
    return zeilen;
  }

  function liefere(liste: VeranstaltungAnzeige[]) {
    const abrufe = { anzahl: 0 };
    server.use(
      http.get('/api/admin/adapter/a1/planned-events', () => {
        abrufe.anzahl += 1;
        return HttpResponse.json(liste);
      }),
    );
    return abrufe;
  }

  it('zeigt die abgerufenen Veranstaltungen nach Beginn mit Art und Status', async () => {
    stelleBereit(VERANSTALTUNGS_ADAPTER);
    liefere([
      veranstaltung(),
      veranstaltung({ id: 'v2', name: 'Übung Wache', kind: 'uebung', status: 'angefragt' }),
    ]);
    rendere();
    const zeilen = await zeilenDerListe();
    const liste = paneel('Abgerufene Veranstaltungen');
    expect(liste).toHaveTextContent('2');
    expect(liste).toHaveTextContent(
      'Letzter Stand jeder Veranstaltung aus der liefernden Anwendung. Ein Einsatz entsteht daraus nicht.',
    );
    expect(
      zeilen.map((z) => z.querySelector('[data-lfh="veranstaltung-name"]')!.textContent),
    ).toEqual(['Stadtfest', 'Übung Wache']);
    expect(zeilen[0]).toHaveTextContent('Sanitätsdienst');
    expect(zeilen[0]).toHaveTextContent('zugesagt');
    expect(zeilen[0]).toHaveTextContent('Marktplatz · Stadtmarketing');
    expect(zeilen[0].querySelector('[data-lfh="veranstaltung-bemerkung"]')!.textContent).toBe(
      'Zwei Trupps',
    );
    expect(zeilen[1]).toHaveTextContent('Übung');
    expect(zeilen[1]).toHaveTextContent('angefragt');
    expect(within(liste).queryAllByRole('button')).toEqual([]);
  });

  it('nennt den Monat, damit gleiche Tage verschiedener Monate unterscheidbar bleiben', async () => {
    stelleBereit(VERANSTALTUNGS_ADAPTER);
    liefere([
      veranstaltung({ starts_at: '2026-12-12 07:00:00', ends_at: '2026-12-12 21:00:00' }),
      veranstaltung({
        id: 'v2',
        starts_at: '2027-01-12 07:00:00',
        ends_at: '2027-01-12 21:00:00',
      }),
    ]);
    rendere();
    const zeilen = await zeilenDerListe();
    const zeitraum = (z: HTMLElement) =>
      z.querySelector('[data-lfh="veranstaltung-zeitraum"]')!.textContent;
    expect(zeitraum(zeilen[0])).not.toBe(zeitraum(zeilen[1]));
  });

  it('setzt abgesagte und entfernte Veranstaltungen ab', async () => {
    stelleBereit(VERANSTALTUNGS_ADAPTER);
    liefere([
      veranstaltung({ status: 'abgesagt' }),
      veranstaltung({ id: 'v2', status: 'entfernt' }),
    ]);
    rendere();
    const zeilen = await zeilenDerListe();
    expect(zeilen[0]).toHaveAttribute('data-status', 'abgesagt');
    expect(zeilen[0]).toHaveTextContent('abgesagt');
    expect(zeilen[1]).toHaveAttribute('data-status', 'entfernt');
    expect(zeilen[1]).toHaveTextContent('entfernt');
  });

  it('lässt leere Felder weg', async () => {
    stelleBereit(VERANSTALTUNGS_ADAPTER);
    liefere([veranstaltung({ location: '', organizer: '', remark: '' })]);
    rendere();
    const [zeile] = await zeilenDerListe();
    expect(zeile.querySelector('[data-lfh="veranstaltung-bemerkung"]')).toBeNull();
    expect(zeile.querySelector('[data-lfh="veranstaltung-ort"]')).toBeNull();
    expect(zeile.textContent).not.toMatch(/·\s*$/);
  });

  /** LLH-1634: der HiOrg-Server legt Veranstaltungen und Personal-Schnappschüsse an. */
  it('zeigt beim HiOrg-Server die Veranstaltungen und „Erneut vorlegen“', async () => {
    stelleBereit(adapterFixture('a1', { art: 'hiorg_efs', art_bezeichnung: 'HiOrg-Server (EFS)' }));
    liefere([veranstaltung({ kind: 'sonstiges', organizer: '' })]);
    rendere();
    const [zeile] = await zeilenDerListe();
    expect(zeile.querySelector('[data-lfh="veranstaltung-name"]')!.textContent).toBe('Stadtfest');
    expect(screen.getByRole('button', { name: 'Erneut vorlegen' })).toBeInTheDocument();
  });

  it('nennt eine leere Liste', async () => {
    stelleBereit(VERANSTALTUNGS_ADAPTER);
    liefere([]);
    rendere();
    expect(await screen.findByText('Noch keine Veranstaltung abgerufen.')).toBeInTheDocument();
  });

  it('zeigt das Paneel nur bei Veranstaltungs-Adaptern', async () => {
    stelleBereit(adapterFixture('a1'));
    const abrufe = liefere([veranstaltung()]);
    rendere();
    await screen.findByRole('heading', { name: 'Letzte Versuche' });
    expect(screen.queryByText('Abgerufene Veranstaltungen')).not.toBeInTheDocument();
    expect(abrufe.anzahl).toBe(0);
  });
});
