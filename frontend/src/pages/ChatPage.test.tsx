import { afterEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { Link, Route, Routes } from 'react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { meHandler, server } from '../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../test/utils';
import { einsatzKeys } from '../api/queryKeys';
import { PANEEL_FEHLER_TITEL } from '../components/instrument/PaneelZustand';
import ChatPage from './ChatPage';
import type { ChatKanal, ChatNachricht } from '../api/types';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import { setzeViewportBreite } from '../test/viewport';
import { installiereXhrAttrappe } from '../test/xhrAttrappe';
import { waehleMenueEintrag } from '../test/menue';
import { bestaetigeVerwerfen } from '../test/verwerfen';
import { rechteFuer } from '../test/rechte';

afterEach(() => vi.restoreAllMocks());

// Normaler Benutzer (kein System-Admin): die Rollen-Tests prüfen die Einsatz-Rolle; dass die
// Systemrolle fürs Schreiben nicht zählt, deckt schreibrecht.test.ts ab.
const nutzer = benutzerFixture({ anzeigename: 'A' });

const einsatz = einsatzFixture({ id: 7, bezeichnung: 'Hochwasser Nord' });

const kanal: ChatKanal = {
  id: 1,
  einsatz_id: 7,
  name: 'Allgemein',
  beschreibung: null,
  erstellt_von_id: 1,
  erstellt_at: '2026-06-10 09:00:00',
  archiviert_at: null,
  letzte_nachricht_at: '2026-06-10 10:00:00',
  ungelesen_anzahl: 0,
};

const nachricht: ChatNachricht = {
  id: 5,
  einsatz_id: 7,
  kanal_id: 1,
  autor_id: 1,
  autor_name: 'A',
  inhalt: 'Erste Lage',
  erstellt_at: '2026-06-10 10:00:00',
  bearbeitet_at: null,
  geloescht_at: null,
  etb_eintrag_id: null,
  auftrag_id: null,
  bezug_typ: null,
  bezug_id: null,
  anhaenge: [],
};

function setup(ungelesen = 0, onGelesen?: () => void, mitglieder: unknown[] = []) {
  const nachrichten: ChatNachricht[] = [nachricht];
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/7/chat/channels', () =>
      HttpResponse.json([
        {
          ...kanal,
          ungelesen_anzahl: ungelesen,
        },
      ]),
    ),
    http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json(nachrichten)),
    http.get('/api/incidents/7/members', () => HttpResponse.json(mitglieder)),
    http.post('/api/incidents/7/chat/channels/1/read', () => {
      onGelesen?.();
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/incidents/7/chat/channels/1/messages', async ({ request }) => {
      const body = (await request.json()) as { inhalt: string };
      const neu: ChatNachricht = { ...nachricht, id: 6, inhalt: body.inhalt };
      nachrichten.push(neu);
      return HttpResponse.json(neu, { status: 201 });
    }),
  );
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
    </Routes>,
    { route: '/einsaetze/7/chat' },
  );
}

describe('ChatPage', () => {
  it('zählt einen einzelnen Kanal im Kopf in der Einzahl', async () => {
    setup();
    expect(await screen.findByText('1 Kanal')).toBeInTheDocument();
  });

  it('zeigt Kanal und Nachrichten und erlaubt das Senden', async () => {
    setup();
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(screen.getByText('Allgemein')).toBeInTheDocument();

    await userEvent.type(screen.getByPlaceholderText('Nachricht…'), 'Neue Meldung');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Neue Meldung')).toBeInTheDocument();
  });

  it('schickt die Erwähnten eines Mitglieds mit (LLH-1220)', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    let body: unknown;
    setup(0, undefined, [
      {
        benutzer_id: 12,
        anzeigename: 'Bert Brandt',
        benutzername: 'bert',
        einsatz_rolle: 'fuehrungspersonal',
        rechte: rechteFuer('fuehrungspersonal'),
        zugewiesen_at: '2026-10-15 08:00:00',
      },
    ]);
    server.use(
      http.post('/api/incidents/7/chat/channels/1/messages', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          { ...nachricht, id: 6, inhalt: '@Bert Brandt hallo' },
          {
            status: 201,
          },
        );
      }),
    );
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, '@Ber');
    await userEvent.click(await screen.findByText('Bert Brandt'));
    await userEvent.type(feld, 'hallo');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() =>
      expect(body).toEqual({
        inhalt: '@Bert Brandt hallo',
        anhang_ids: [],
        erwaehnungen: [{ benutzer_id: 12 }],
      }),
    );
  });

  it('öffnet mit ?kanal= den Kanal einer Erwähnung (LLH-1220)', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/members', () => HttpResponse.json([])),
      http.get('/api/incidents/7/chat/channels', () =>
        HttpResponse.json([kanal, { ...kanal, id: 2, name: 'Versorgung' }]),
      ),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json([nachricht])),
      http.get('/api/incidents/7/chat/channels/2/messages', () =>
        HttpResponse.json([{ ...nachricht, id: 9, kanal_id: 2, inhalt: '@S4 bitte klären' }]),
      ),
      http.post(
        '/api/incidents/7/chat/channels/:kid/read',
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat?kanal=2' },
    );
    expect(await screen.findByText('@S4 bitte klären')).toBeInTheDocument();
    expect(screen.queryByText('Erste Lage')).not.toBeInTheDocument();
  });

  // LLH-2433 („Ein Hinweis trägt seinen Ausweg“): der Zähler „ungelesen“ in der Navigation führt
  // auf das Ungelesene, nicht auf den ersten Kanal.
  it('öffnet ohne Kanalwahl den Kanal mit Ungelesenem und bleibt nach dem Lesen dort', async () => {
    let gelesen = false;
    let listeNachDemLesen = 0;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/members', () => HttpResponse.json([])),
      http.get('/api/incidents/7/chat/channels', () => {
        if (gelesen) listeNachDemLesen += 1;
        return HttpResponse.json([
          kanal,
          { ...kanal, id: 2, name: 'Versorgung', ungelesen_anzahl: gelesen ? 0 : 2 },
        ]);
      }),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json([nachricht])),
      http.get('/api/incidents/7/chat/channels/2/messages', () =>
        HttpResponse.json([{ ...nachricht, id: 9, kanal_id: 2, inhalt: 'Wasser fehlt' }]),
      ),
      http.get('/api/incidents/7/module-counts', () => HttpResponse.json({})),
      http.post('/api/incidents/7/chat/channels/2/read', () => {
        gelesen = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
    expect(await screen.findByText('Wasser fehlt')).toBeInTheDocument();
    expect(screen.queryByText('Erste Lage')).not.toBeInTheDocument();
    // Nach dem Lesen meldet die Kanalliste nichts Ungelesenes mehr: der Kanal bleibt gewählt.
    await waitFor(() => expect(listeNachDemLesen).toBeGreaterThan(0));
    await screen.findByText('Wasser fehlt');
    expect(screen.getByText('Wasser fehlt')).toBeInTheDocument();
    expect(screen.queryByText('Erste Lage')).not.toBeInTheDocument();
  });

  it('öffnet bei mehreren Kanälen mit Ungelesenem den obersten der Liste', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/members', () => HttpResponse.json([])),
      http.get('/api/incidents/7/chat/channels', () =>
        HttpResponse.json([
          kanal,
          {
            ...kanal,
            id: 2,
            name: 'Versorgung',
            ungelesen_anzahl: 1,
            letzte_nachricht_at: '2026-06-11 10:00:00',
          },
          {
            ...kanal,
            id: 3,
            name: 'Technik',
            ungelesen_anzahl: 1,
            letzte_nachricht_at: '2026-06-11 11:00:00',
          },
        ]),
      ),
      http.get('/api/incidents/7/chat/channels/:kanalId/messages', ({ params }) =>
        HttpResponse.json([
          {
            ...nachricht,
            id: 20 + Number(params.kanalId),
            kanal_id: Number(params.kanalId),
            inhalt: `Kanal ${String(params.kanalId)}`,
          },
        ]),
      ),
      http.get('/api/incidents/7/module-counts', () => HttpResponse.json({})),
      http.post(
        '/api/incidents/7/chat/channels/:kanalId/read',
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
    // „Technik“ steht oben: Ungelesenes zuerst, darin die jüngste Nachricht.
    expect(await screen.findByText('Kanal 3')).toBeInTheDocument();
    expect(screen.queryByText('Kanal 2')).not.toBeInTheDocument();
  });

  it('behält die Nachricht im Feld, wenn der Server das Senden ablehnt (LFH-795)', async () => {
    setup();
    server.use(
      http.post('/api/incidents/7/chat/channels/1/messages', () =>
        HttpResponse.json({ error: 'Zu groß' }, { status: 413 }),
      ),
    );
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, 'Geht verloren?');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Senden' })).not.toHaveClass('ant-btn-loading'),
    );
    expect(feld).toHaveValue('Geht verloren?');
    // Der Fehler steht an der Eingabe, nicht im Toast, und geht beim nächsten Absenden.
    const alarm = await screen.findByRole('alert');
    expect(alarm).toHaveTextContent('Nicht gesendet');
    expect(alarm).toHaveTextContent('Zu groß');
    expect(document.querySelector('.ant-message')).toBeNull();
    server.use(
      http.post('/api/incidents/7/chat/channels/1/messages', () => new Promise(() => undefined)),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('behält Name und Beschreibung, wenn der Server die Kanalanlage ablehnt (LFH-795)', async () => {
    const user = userEvent.setup();
    let versucht = 0;
    setup();
    server.use(
      http.post('/api/incidents/7/chat/channels', () => {
        versucht += 1;
        return HttpResponse.json({ error: 'Name vergeben' }, { status: 409 });
      }),
    );
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Kanal anlegen' }));
    await user.type(await screen.findByLabelText('Name'), 'Allgemein');
    await user.type(screen.getByLabelText('Beschreibung (optional)'), 'Zweiter Versuch');
    await user.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(versucht).toBe(1));
    // Die Ablehnung ist verarbeitet, sobald die Fehlermeldung steht.
    expect(await screen.findByText('Name vergeben')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).not.toHaveClass('ant-zoom-leave');
    expect(screen.getByLabelText('Name')).toHaveValue('Allgemein');
    expect(screen.getByLabelText('Beschreibung (optional)')).toHaveValue('Zweiter Versuch');
  });

  it('markiert den erfolgreich geöffneten Kanal persistent gelesen', async () => {
    let markiert = 0;
    setup(1, () => {
      markiert += 1;
    });
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await waitFor(() => expect(markiert).toBeGreaterThan(0));
  });

  // Das Lesen erzeugt kein Live-Ereignis; ohne eigene Invalidierung stünde der Chat-Zähler bis zum
  // nächsten fremden Ereignis auf dem alten Wert.
  it('zieht nach dem Lesen den Modulzähler nach', async () => {
    const { client } = setup(1);
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    await waitFor(() =>
      expect(invalidiert).toHaveBeenCalledWith({ queryKey: ['einsatz-modul-zaehler', 7] }),
    );
  });

  it('markiert neue Nachrichten im Hintergrund erst beim Zurückkehren gelesen', async () => {
    const sichtbarkeit = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    let markiert = 0;
    setup(1, () => {
      markiert += 1;
    });

    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(markiert).toBe(0);

    sichtbarkeit.mockReturnValue('visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(markiert).toBeGreaterThan(0));
  });

  it('lädt ältere Nachrichten über den "Ältere laden"-Button nach (before_id)', async () => {
    // Erste Seite: volle Seitengröße (100) → es gibt mehr → Button erscheint.
    const ersteSeite: ChatNachricht[] = Array.from({ length: 100 }, (_, i) => ({
      ...nachricht,
      id: 200 - i,
      inhalt: `Aktuell ${200 - i}`,
    }));
    let zweiteSeiteAngefragtMit: string | null = null;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', ({ request }) => {
        const beforeId = new URL(request.url).searchParams.get('before_id');
        if (beforeId) {
          zweiteSeiteAngefragtMit = beforeId;
          return HttpResponse.json([{ ...nachricht, id: 5, inhalt: 'Uralte Nachricht' }]);
        }
        return HttpResponse.json(ersteSeite);
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );

    expect(await screen.findByText('Aktuell 200')).toBeInTheDocument();
    const button = await screen.findByRole('button', { name: 'Ältere laden' });
    await userEvent.click(button);

    expect(await screen.findByText('Uralte Nachricht')).toBeInTheDocument();
    // Cursor = älteste (kleinste) id der ersten Seite = 101.
    expect(zweiteSeiteAngefragtMit).toBe('101');
  });

  /*
   * Seitenfenster in beide Richtungen (LLH-1886): 200 Nachrichten, Seiten zu 100. Das Fenster steht
   * tief (nur die Seite unter 601, vorbelegt wie nach fünfmal „Ältere laden“, deren Deckel der
   * Helfer-Test belegt). „Neuere laden“ holt die neueste Seite lückenlos über `after_id` zurück;
   * solange sie fehlt, markiert der Chat nicht als gelesen, auch nicht nach einem Live-Neuladen.
   */
  it('Seitenfenster ohne Kopf: kein Gelesen, „Neuere laden“ holt die neueste Seite', async () => {
    const alle: ChatNachricht[] = Array.from({ length: 200 }, (_, i) => ({
      ...nachricht,
      id: 700 - i,
      inhalt: `N ${700 - i}`,
    }));
    const anfragen: string[] = [];
    let markiert = 0;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/chat/channels', () =>
        HttpResponse.json([{ ...kanal, ungelesen_anzahl: 1 }]),
      ),
      http.get('/api/incidents/7/members', () => HttpResponse.json([])),
      http.post('/api/incidents/7/chat/channels/1/read', () => {
        markiert += 1;
        return new HttpResponse(null, { status: 204 });
      }),
      http.get('/api/incidents/7/chat/channels/1/messages', ({ request }) => {
        const q = new URL(request.url).searchParams;
        anfragen.push(q.toString());
        const vor = q.get('before_id');
        const nach = q.get('after_id');
        if (nach != null) {
          const ueber = alle.filter((n) => n.id > Number(nach));
          const limit = Number(q.get('limit') ?? 100);
          return HttpResponse.json(ueber.slice(Math.max(0, ueber.length - limit)));
        }
        const unter = vor == null ? alle : alle.filter((n) => n.id < Number(vor));
        return HttpResponse.json(unter.slice(0, 100));
      }),
    );
    const client = neuerQueryClient();
    // Der Test-Client räumt Unbeobachtetes sofort (`gcTime: 0`); bis die Kanalliste steht, beobachtet
    // niemand das vorbelegte Fenster.
    client.setQueryDefaults(['einsatz-chat-nachrichten', 7, 1], { gcTime: Infinity });
    client.setQueryData(['einsatz-chat-nachrichten', 7, 1], {
      pages: [alle.slice(100)],
      pageParams: [{ aelter: 601 }],
    });
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat', client },
    );

    const knopf = await screen.findByRole('button', { name: 'Neuere laden' });
    expect(screen.getByText('N 600')).toBeInTheDocument();
    expect(screen.queryByText('N 700')).not.toBeInTheDocument();
    // Ein Live-Ereignis lädt das tiefe Fenster neu: keine Markierung.
    await act(() => client.invalidateQueries({ queryKey: ['einsatz-chat-nachrichten', 7] }));
    await waitFor(() => expect(anfragen.filter((a) => a === 'before_id=601').length).toBe(2));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(markiert).toBe(0);

    await userEvent.click(knopf);
    expect(await screen.findByText('N 700')).toBeInTheDocument();
    // Eine mehr angefragt: 100 kamen, also ist das die neueste Seite — kein leerer Extraklick.
    expect(anfragen).toContain('after_id=600&limit=101');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Neuere laden' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(markiert).toBeGreaterThan(0));

    // Review: Zurück am Kopf bleibt er es auch, wenn neue Nachrichten kommen. Der Rückweg endete
    // auf `{ neuer: 600 }`; ohne Umschreiben auf den Kopf lüde ein Live-Ereignis 101 Nachrichten
    // über 600, hielte die Seite für voll, und die neuesten fehlten.
    alle.unshift(
      { ...nachricht, id: 702, inhalt: 'N 702' },
      { ...nachricht, id: 701, inhalt: 'N 701' },
    );
    await act(() => client.invalidateQueries({ queryKey: ['einsatz-chat-nachrichten', 7] }));
    expect(await screen.findByText('N 702')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Neuere laden' })).not.toBeInTheDocument();
  }, 30_000);

  it('zeigt keinen „Ältere laden"-Button bei einer kurzen Seite', async () => {
    setup();
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ältere laden' })).not.toBeInTheDocument();
  });

  it('lädt die Bezug-Listen nicht eager, wenn keine Nachricht einen Bezug trägt', async () => {
    const listenAufgerufen: string[] = [];
    const spy = (pfad: string) =>
      http.get(`/api/incidents/7/${pfad}`, () => {
        listenAufgerufen.push(pfad);
        return HttpResponse.json([]);
      });
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json([nachricht])),
      spy('schaeden/auswahl'),
      spy('uhs'),
      spy('personen/auswahl'),
      spy('lageberichte'),
      spy('meldungen'),
      spy('auftraege'),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(listenAufgerufen).toEqual([]);
  });

  it('setzt einen Sachbezug end-to-end über den Dialog (LFH-103)', async () => {
    let gesetzt: { typ: string; ziel_id: number } | null = null;
    const nachrichten: ChatNachricht[] = [nachricht];
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json(nachrichten)),
      http.get('/api/incidents/7/damages/selection', () =>
        HttpResponse.json([{ id: 3, registrier_nr: 3, typ: 'sachschaden', ort: 'B5 km12' }]),
      ),
      http.get('/api/incidents/7/uhs', () => HttpResponse.json([])),
      http.get('/api/incidents/7/persons/selection', () => HttpResponse.json([])),
      http.get('/api/incidents/7/situation-reports', () => HttpResponse.json([])),
      http.get('/api/incidents/7/reports', () => HttpResponse.json([])),
      http.get('/api/incidents/7/tasks', () => HttpResponse.json([])),
      http.put('/api/incidents/7/chat/messages/5/reference', async ({ request }) => {
        gesetzt = (await request.json()) as { typ: string; ziel_id: number };
        nachrichten[0] = { ...nachricht, bezug_typ: 'schaden', bezug_id: gesetzt.ziel_id };
        return HttpResponse.json(nachrichten[0]);
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );

    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await waehleMenueEintrag(
      screen.getByRole('button', { name: /^Aktionen zu Nachricht von / }),
      'Bezug',
    );
    const comboboxen = screen.getAllByRole('combobox');
    await userEvent.click(comboboxen[0]);
    await userEvent.click(await screen.findByText('Schaden'));
    await userEvent.click(comboboxen[1]);
    await userEvent.click(await screen.findByText('S-003 · sachschaden · B5 km12'));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(gesetzt).not.toBeNull());
    expect(gesetzt).toEqual({ typ: 'schaden', ziel_id: 3 });
  });

  it('bearbeitet eine eigene Nachricht über das Modal statt window.prompt', async () => {
    let bearbeitet: { inhalt: string } | null = null;
    const nachrichten: ChatNachricht[] = [nachricht];
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json(nachrichten)),
      http.patch('/api/incidents/7/chat/messages/5', async ({ request }) => {
        bearbeitet = (await request.json()) as { inhalt: string };
        nachrichten[0] = {
          ...nachricht,
          inhalt: bearbeitet.inhalt,
          bearbeitet_at: '2026-06-10 11:00:00',
        };
        return HttpResponse.json(nachrichten[0]);
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );

    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await waehleMenueEintrag(
      screen.getByRole('button', { name: /^Aktionen zu Nachricht von / }),
      'Bearbeiten',
    );
    const feld = await screen.findByDisplayValue('Erste Lage');
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Lage korrigiert');
    expect(feld).toHaveValue('Lage korrigiert');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(bearbeitet).not.toBeNull());
    expect(bearbeitet!.inhalt).toBe('Lage korrigiert');
    // jsdom spiegelt den getippten Textarea-Wert in den textContent; die noch montierte
    // Edit-Textarea würde sonst mitmatchen. Geprüft wird der gerenderte Nachrichtentext.
    expect(
      await screen.findByText('Lage korrigiert', { ignore: 'script, style, textarea' }),
    ).toBeInTheDocument();
  });

  // LFH-700: Die im Dialog gewählten Anhänge gehen als `anhang_ids` an den Server.
  it('stuft eine Nachricht samt gewähltem Anhang ins ETB herauf', async () => {
    let gesendet: unknown = null;
    const mitFoto: ChatNachricht = {
      ...nachricht,
      anhaenge: [
        {
          id: 31,
          einsatz_id: 7,
          dateiname: 'deich.jpg',
          mime: 'image/jpeg',
          groesse: 2048,
          hochgeladen_von: 1,
          erstellt_at: '2026-06-10 10:00:00',
        },
      ],
    };
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json([mitFoto])),
      http.post('/api/incidents/7/chat/messages/5/promote-to-etb', async ({ request }) => {
        gesendet = await request.json();
        return HttpResponse.json({ ...mitFoto, etb_eintrag_id: 40 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );

    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await waehleMenueEintrag(
      screen.getByRole('button', { name: /^Aktionen zu Nachricht von / }),
      'Zu ETB',
    );
    expect(await screen.findByRole('checkbox', { name: /deich\.jpg/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Heraufstufen' }));

    await waitFor(() =>
      expect(gesendet).toEqual({
        typ: 'meldung',
        inhalt: 'Erste Lage',
        anhang_ids: [31],
        // „Auch in den Meldungseingang“ ist vorgewählt: die Meldung entsteht mit (y3zh5ymv D8).
        in_meldungseingang: true,
      }),
    );
  });

  it('sperrt „Zu ETB" nach den Freigaben des Servers (LFH-904)', async () => {
    server.use(
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(freigabenFixture({ etb: { zugriff: false } })),
      ),
    );
    setup();
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Aktionen zu Nachricht von / }));
    expect(
      await screen.findByRole('menuitem', { name: 'Zu ETB (Keine Berechtigung)' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Zu Auftrag' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('sperrt „Zu Auftrag" nach den Freigaben des Servers (LFH-904)', async () => {
    server.use(
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(freigabenFixture({ auftraege: { zugriff: false } })),
      ),
    );
    setup();
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Aktionen zu Nachricht von / }));
    expect(
      await screen.findByRole('menuitem', { name: 'Zu Auftrag (Keine Berechtigung)' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Zu ETB' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('eigene Rolle, die nur den Chat schreibt: „Zu ETB“ und „Zu Auftrag“ stehen gesperrt (LLH-2282)', async () => {
    setup();
    server.use(
      http.get('/api/incidents/7', () =>
        HttpResponse.json({
          ...einsatz,
          meine_rolle: 'beobachter',
          meine_rechte: ['module:chat:record', 'module:chat:write'],
        }),
      ),
    );
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Aktionen zu Nachricht von / }));
    expect(
      await screen.findByRole('menuitem', { name: 'Zu ETB (Keine Berechtigung)' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(
      screen.getByRole('menuitem', { name: 'Zu Auftrag (Keine Berechtigung)' }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('zeigt bei abgeschlossenem Einsatz „Nur Ansicht · Einsatz abgeschlossen“ statt der Eingabe', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () =>
        HttpResponse.json({ ...einsatz, status: 'abgeschlossen' }),
      ),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json([nachricht])),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')).toHaveTextContent(
      'Nur Ansicht Einsatz abgeschlossen',
    );
    expect(screen.queryByText(/nur bei aktivem Einsatz/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Nachricht…')).not.toBeInTheDocument();
  });

  it('zeigt ohne Führungsrolle „Nur Ansicht · Grund“ (Einsatz aktiv)', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () =>
        HttpResponse.json({
          ...einsatz,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json([nachricht])),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')).toHaveTextContent(
      'Nur Ansicht ohne Erfassungsrecht in Chat',
    );
    expect(screen.queryByText(/vorbehalten/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Nachricht…')).not.toBeInTheDocument();
  });

  /** Chat mit einem Kanal, Senden ins Leere protokolliert; der Anhang geht über die XHR-Attrappe. */
  function anhangSetup() {
    const anfragen = installiereXhrAttrappe();
    let gesendet: { inhalt: string; anhang_ids: number[] } | null = null;
    const nachrichten: ChatNachricht[] = [nachricht];
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json(nachrichten)),
      http.post('/api/incidents/7/chat/channels/1/messages', async ({ request }) => {
        gesendet = (await request.json()) as { inhalt: string; anhang_ids: number[] };
        const neu: ChatNachricht = { ...nachricht, id: 6, inhalt: gesendet.inhalt };
        nachrichten.push(neu);
        return HttpResponse.json(neu, { status: 201 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
    return { anfragen, gesendet: () => gesendet };
  }

  async function sendeMitAnhang(text = 'Foto vom Dach') {
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText('Nachricht…'), text);
    const datei = new File(['PDF'], 'lage.pdf', { type: 'application/pdf' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, datei);
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
  }

  describe('Anhänge (LFH-1021)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('lädt einen Anhang hoch und sendet die Nachricht mit anhang_ids', async () => {
      const { anfragen, gesendet } = anhangSetup();
      await sendeMitAnhang();
      await waitFor(() => expect(anfragen).toHaveLength(1));
      expect(anfragen[0].url).toBe('/api/incidents/7/attachments');
      act(() =>
        anfragen[0].antworten(201, [
          {
            id: 99,
            einsatz_id: 7,
            dateiname: 'lage.pdf',
            mime: 'application/pdf',
            groesse: 3,
            hochgeladen_von: 1,
            erstellt_at: '2026-06-10 10:00:00',
          },
        ]),
      );

      await waitFor(() => expect(gesendet()).not.toBeNull());
      expect(gesendet()!.anhang_ids).toEqual([99]);
      await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
    });

    it('zeigt Prozent während der Übertragung, danach „Datei wird geprüft“', async () => {
      const { anfragen } = anhangSetup();
      await sendeMitAnhang();
      await waitFor(() => expect(anfragen).toHaveLength(1));
      act(() => anfragen[0].fortschritt(1, 4));
      expect(
        await screen.findByRole('progressbar', { name: 'Wird hochgeladen · 25 %' }),
      ).toBeInTheDocument();
      act(() => anfragen[0].uebertragen());
      expect(
        await screen.findByRole('progressbar', { name: 'Datei wird geprüft' }),
      ).toBeInTheDocument();
    });

    it('Zeitlimit nach dem letzten Byte: „unklar“, nicht „nicht abgeschickt“; Text bleibt', async () => {
      const { anfragen, gesendet } = anhangSetup();
      await sendeMitAnhang('Foto vom Dach');
      await waitFor(() => expect(anfragen).toHaveLength(1));
      act(() => {
        anfragen[0].uebertragen();
        anfragen[0].zeitlimit();
      });

      const alarm = await screen.findByRole('alert');
      expect(alarm).toHaveTextContent('Senden unklar');
      expect(alarm).toHaveTextContent(/unklar/);
      expect(alarm).not.toHaveTextContent(/NICHT abgeschickt/);
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText('Nachricht…')).toHaveValue('Foto vom Dach');
      expect(gesendet()).toBeNull();
    });

    it('Abbruch vor dem letzten Byte: „Nicht gesendet“, nicht abgeschickt', async () => {
      const { anfragen } = anhangSetup();
      await sendeMitAnhang();
      await waitFor(() => expect(anfragen).toHaveLength(1));
      act(() => {
        anfragen[0].fortschritt(1, 2);
        anfragen[0].netzfehler();
      });
      const alarm = await screen.findByRole('alert');
      expect(alarm).toHaveTextContent('Nicht gesendet');
      expect(alarm).toHaveTextContent('NICHT abgeschickt');
    });
  });

  it('verwendet nach einem Einsatzwechsel ausschließlich einen Kanal des neuen Einsatzes', async () => {
    const nachrichtenRequests: string[] = [];
    const gesendetAn: string[] = [];
    const kanaeleA: ChatKanal[] = [kanal, { ...kanal, id: 2, name: 'A Spezial' }];
    const kanalB: ChatKanal = {
      ...kanal,
      id: 9,
      einsatz_id: 8,
      name: 'B Allgemein',
    };
    const nachrichtenNachKanal = new Map<string, ChatNachricht[]>([
      ['7/1', [{ ...nachricht, inhalt: 'A Allgemein Lage' }]],
      ['7/2', [{ ...nachricht, id: 6, kanal_id: 2, inhalt: 'A Spezial Lage' }]],
      ['8/9', [{ ...nachricht, id: 7, einsatz_id: 8, kanal_id: 9, inhalt: 'B Lage' }]],
    ]);

    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:einsatzId', ({ params }) => {
        const zielId = Number(params.einsatzId);
        return HttpResponse.json({ ...einsatz, id: zielId, bezeichnung: `Einsatz ${zielId}` });
      }),
      http.get('/api/incidents/:einsatzId/chat/channels', ({ params }) =>
        HttpResponse.json(params.einsatzId === '8' ? [kanalB] : kanaeleA),
      ),
      http.get('/api/incidents/:einsatzId/chat/channels/:kanalId/messages', ({ params }) => {
        const ziel = `${params.einsatzId}/${params.kanalId}`;
        nachrichtenRequests.push(ziel);
        return HttpResponse.json(nachrichtenNachKanal.get(ziel) ?? []);
      }),
      http.post(
        '/api/incidents/:einsatzId/chat/channels/:kanalId/messages',
        async ({ params, request }) => {
          const ziel = `${params.einsatzId}/${params.kanalId}`;
          gesendetAn.push(ziel);
          const body = (await request.json()) as { inhalt: string };
          const neu: ChatNachricht = {
            ...nachricht,
            id: 8,
            einsatz_id: Number(params.einsatzId),
            kanal_id: Number(params.kanalId),
            inhalt: body.inhalt,
          };
          nachrichtenNachKanal.set(ziel, [...(nachrichtenNachKanal.get(ziel) ?? []), neu]);
          return HttpResponse.json(neu, { status: 201 });
        },
      ),
    );

    renderMitProviders(
      <>
        <Link to="/einsaetze/8/chat">Zu Einsatz B</Link>
        <Routes>
          <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
        </Routes>
      </>,
      { route: '/einsaetze/7/chat' },
    );

    expect(await screen.findByText('A Allgemein Lage')).toBeInTheDocument();
    await userEvent.click(screen.getByText('A Spezial'));
    expect(await screen.findByText('A Spezial Lage')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Zu Einsatz B' }));
    expect(await screen.findByText('B Lage')).toBeInTheDocument();
    expect(nachrichtenRequests).not.toContain('8/2');

    await userEvent.type(screen.getByPlaceholderText('Nachricht…'), 'Nach B');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() => expect(gesendetAn).toEqual(['8/9']));
    expect(await screen.findByText('Nach B')).toBeInTheDocument();
  });
});

/**
 * LFH-976: Unter `md` ersetzt die Kanal-Leiste die `KanalListe` — und damit deren Kopfaktion.
 * Der Knopf daneben öffnet denselben Dialog; ohne Schreibrecht fehlt er wie ab `md`.
 */
describe('ChatPage — Mitarbeit (LLH-1817)', () => {
  function setupMitarbeit(nachrichten: ChatNachricht[]) {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () =>
        HttpResponse.json({
          ...einsatz,
          meine_rolle: 'mitarbeit',
          meine_rechte: rechteFuer('mitarbeit'),
        }),
      ),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json([kanal])),
      http.get('/api/incidents/7/chat/channels/1/messages', () => HttpResponse.json(nachrichten)),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
  }

  it('zeigt die Eingabe, aber keinen „Kanal anlegen“', async () => {
    setupMitarbeit([nachricht]);
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Nachricht…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kanal anlegen' })).not.toBeInTheDocument();
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')).toBeNull();
  });

  it('bietet an der eigenen Nachricht nur Bearbeiten und Löschen, nicht Heraufstufen und Bezug', async () => {
    setupMitarbeit([nachricht]);
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Aktionen zu Nachricht von / }));
    expect(await screen.findByRole('menuitem', { name: 'Bearbeiten' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Löschen' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Zu ETB/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Zu Auftrag/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Bezug/ })).not.toBeInTheDocument();
  });

  it('bietet an einer fremden Nachricht keine Aktion', async () => {
    setupMitarbeit([{ ...nachricht, autor_id: 99, autor_name: 'Fremd' }]);
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Aktionen zu Nachricht von / })).toBeNull();
  });
});

describe('ChatPage — Kanal anlegen unter md (LFH-976)', () => {
  function setupSchmal(meineRolle: 'einsatzleitung' | 'beobachter' = 'einsatzleitung') {
    const kanaele: ChatKanal[] = [kanal];
    const angelegt: { name: string; beschreibung?: string }[] = [];
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/7', () =>
        HttpResponse.json({
          ...einsatz,
          meine_rolle: meineRolle,
          meine_rechte: rechteFuer(meineRolle),
        }),
      ),
      http.get('/api/incidents/7/chat/channels', () => HttpResponse.json(kanaele)),
      http.get('/api/incidents/7/chat/channels/:kanalId/messages', ({ params }) =>
        HttpResponse.json(params.kanalId === '1' ? [nachricht] : []),
      ),
      http.post('/api/incidents/7/chat/channels', async ({ request }) => {
        const body = (await request.json()) as { name: string; beschreibung?: string };
        angelegt.push(body);
        const neu: ChatKanal = {
          ...kanal,
          id: 2,
          name: body.name,
          beschreibung: body.beschreibung ?? null,
          letzte_nachricht_at: null,
        };
        kanaele.push(neu);
        return HttpResponse.json(neu, { status: 201 });
      }),
    );
    setzeViewportBreite(390);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat' },
    );
    return { angelegt };
  }

  it('bietet neben der Kanal-Leiste „Kanal anlegen" an, außerhalb der Tabliste', async () => {
    setupSchmal();
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(screen.queryByTestId('kanal-spalte')).not.toBeInTheDocument();

    const leiste = screen.getByTestId('kanal-leiste');
    const knopf = within(leiste).getByRole('button', { name: 'Kanal anlegen' });
    // Kein Segment: die Tabliste besitzt nur die Kanäle.
    expect(knopf.closest('[role="tablist"]')).toBeNull();
    expect(within(screen.getByRole('tablist', { name: 'Kanal' })).getAllByRole('tab')).toHaveLength(
      1,
    );
    // Genau eine Anlage-Aktion auf der Seite.
    expect(screen.getAllByRole('button', { name: 'Kanal anlegen' })).toHaveLength(1);
  });

  it('legt per Enter im Namensfeld einen Kanal an, der als Segment erscheint und wählbar ist', async () => {
    const user = userEvent.setup();
    const { angelegt } = setupSchmal();
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Kanal anlegen' }));
    expect(await screen.findByRole('dialog', { name: 'Neuer Kanal' })).toBeInTheDocument();
    await user.type(await screen.findByLabelText('Name'), 'Verpflegung{Enter}');

    await waitFor(() => expect(angelegt).toEqual([{ name: 'Verpflegung' }]));
    const segment = await screen.findByRole('tab', { name: 'Verpflegung' });
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveClass('ant-zoom-leave'));

    await user.click(segment);
    await waitFor(() => expect(segment).toHaveAttribute('aria-selected', 'true'));
    expect(screen.queryByText('Erste Lage')).not.toBeInTheDocument();
  });

  it('zeigt ohne Schreibrecht keine Anlage, wie die Kanalliste ab md', async () => {
    setupSchmal('beobachter');
    expect(await screen.findByText('Erste Lage')).toBeInTheDocument();
    expect(screen.getByTestId('kanal-leiste')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kanal anlegen' })).not.toBeInTheDocument();
    // Der Grund steht am Fuß, für Leiste und Spalte gleich (M16).
    expect(screen.getByText('ohne Erfassungsrecht in Chat')).toBeInTheDocument();
  });
});

/**
 * Ablehnungen am Ort (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): jeder Dialog trägt
 * seinen Grund, die Lösch-Rückfrage wartet auf die Antwort, „Bezug entfernen“ meldet an der
 * Nachricht; kein Fehler-Toast.
 */
describe('ChatPage · Ablehnung am Ort (LFH-1077)', () => {
  const eigene2: ChatNachricht = { ...nachricht, id: 6, inhalt: 'Zweite Lage' };
  const mitBezug = (n: ChatNachricht): ChatNachricht => ({ ...n, bezug_typ: 'uhs', bezug_id: 3 });

  /** Basis wie `setup`, dazu die Bezug-Listen und gezielte Schreib-Handler je Test. */
  function setupFehler(nachrichten: ChatNachricht[] = [nachricht], client = neuerQueryClient()) {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:id', ({ params }) =>
        HttpResponse.json({ ...einsatz, id: Number(params.id) }),
      ),
      http.get('/api/incidents/:id/chat/channels', ({ params }) =>
        HttpResponse.json([{ ...kanal, einsatz_id: Number(params.id) }]),
      ),
      http.get('/api/incidents/:id/chat/channels/1/messages', ({ params }) =>
        HttpResponse.json(params.id === '7' ? nachrichten : []),
      ),
      ...[
        'uhs',
        'schaeden/auswahl',
        'personen/auswahl',
        'lageberichte',
        'meldungen',
        'auftraege',
        'abschnitte',
        'units',
      ].map((pfad) => http.get(`/api/incidents/:id/${pfad}`, () => HttpResponse.json([]))),
    );
    return renderMitProviders(
      <>
        <Link to="/einsaetze/8/chat">Zu Einsatz B</Link>
        <Routes>
          <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
        </Routes>
      </>,
      { route: '/einsaetze/7/chat', client },
    );
  }

  /** Der offene Dialog; rc-dialog lässt einen schließenden in jsdom stehen. */
  const offenerDialog = () =>
    waitFor(() => {
      const offen = screen
        .getAllByRole('dialog')
        .filter((d) => d.closest('.ant-zoom-leave') == null);
      expect(offen).toHaveLength(1);
      return offen[0];
    });
  /** Wählt erst, wenn das Menü seinen Fokus hat (`test/menue.ts`, LLH-1390). */
  async function aktion(name: string, index = 0) {
    await waehleMenueEintrag(
      screen.getAllByRole('button', { name: /^Aktionen zu Nachricht von / })[index],
      name,
    );
    return offenerDialog();
  }
  const zeile = (text: string) =>
    screen.getByText(text, { ignore: 'textarea' }).closest('li') as HTMLElement;
  const gehalten = () => new Promise<never>(() => {});

  it('Bearbeiten: der Grund steht im Dialog, der Text bleibt, kein Toast', async () => {
    setupFehler();
    server.use(
      http.patch('/api/incidents/7/chat/messages/5', () =>
        HttpResponse.json({ error: 'Zu spät zum Bearbeiten' }, { status: 409 }),
      ),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Bearbeiten');
    await userEvent.type(within(dialog).getByLabelText('Text'), ' ergänzt');
    expect(within(dialog).getByLabelText('Text')).toHaveValue('Erste Lage ergänzt');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Nachricht nicht gespeichert');
    expect(grund).toHaveTextContent('Zu spät zum Bearbeiten');
    expect(within(dialog).getByLabelText('Text')).toHaveValue('Erste Lage ergänzt');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Bearbeiten: das nächste Speichern räumt, Abbrechen bleibt bis dahin gesperrt', async () => {
    let aufrufe = 0;
    setupFehler();
    server.use(
      http.patch('/api/incidents/7/chat/messages/5', () => {
        aufrufe += 1;
        return aufrufe === 2
          ? gehalten()
          : HttpResponse.json({ error: 'Zu spät zum Bearbeiten' }, { status: 409 });
      }),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Bearbeiten');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await within(dialog).findByRole('alert');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe).toBe(2));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  });

  it('Bearbeiten: Abbrechen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    setupFehler();
    server.use(
      http.patch('/api/incidents/7/chat/messages/5', () =>
        HttpResponse.json({ error: 'Zu spät zum Bearbeiten' }, { status: 409 }),
      ),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Bearbeiten');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await within(dialog).findByRole('alert');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    const wieder = await aktion('Bearbeiten');
    expect(within(wieder).queryByRole('alert')).toBeNull();
  });

  it('Löschen: die Rückfrage wartet auf die Antwort und nennt eine Ablehnung', async () => {
    let lehneAb: () => void = () => {};
    setupFehler();
    server.use(
      http.delete(
        '/api/incidents/7/chat/messages/5',
        () =>
          new Promise<Response>((r) => {
            lehneAb = () =>
              r(HttpResponse.json({ error: 'Bereits heraufgestuft' }, { status: 409 }));
          }),
      ),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Löschen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ja, löschen' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled(),
    );
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
    await act(async () => lehneAb());

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Nicht gelöscht');
    expect(grund).toHaveTextContent('Bereits heraufgestuft');
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Löschen: Abbrechen und Öffnen zeigen nichts Altes, „Ja, löschen“ räumt', async () => {
    let aufrufe = 0;
    setupFehler();
    server.use(
      http.delete('/api/incidents/7/chat/messages/5', () => {
        aufrufe += 1;
        return aufrufe === 2
          ? gehalten()
          : HttpResponse.json({ error: 'Bereits heraufgestuft' }, { status: 409 });
      }),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Löschen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ja, löschen' }));
    await within(dialog).findByRole('alert');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));

    const wieder = await aktion('Löschen');
    expect(within(wieder).queryByRole('alert')).toBeNull();
    await userEvent.click(within(wieder).getByRole('button', { name: 'Ja, löschen' }));
    await waitFor(() => expect(aufrufe).toBe(2));
    expect(within(wieder).queryByRole('alert')).toBeNull();
  });

  it('Löschen: schließt beim Erfolg', async () => {
    const nachrichten = [nachricht];
    setupFehler(nachrichten);
    server.use(
      http.delete('/api/incidents/7/chat/messages/5', () => {
        nachrichten[0] = { ...nachricht, geloescht_at: '2026-06-10 11:00:00' };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Löschen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ja, löschen' }));
    await waitFor(() => expect(dialog.closest('.ant-zoom-leave')).not.toBeNull());
  });

  it('Kanal anlegen: der Grund steht im Dialog, kein Toast', async () => {
    setupFehler();
    server.use(
      http.post('/api/incidents/7/chat/channels', () =>
        HttpResponse.json({ error: 'Name vergeben' }, { status: 409 }),
      ),
    );
    await screen.findByText('Erste Lage');
    await userEvent.click(screen.getByRole('button', { name: 'Kanal anlegen' }));
    const dialog = await offenerDialog();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Allgemein');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Kanal nicht angelegt');
    expect(grund).toHaveTextContent('Name vergeben');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Zu ETB: der Grund steht im Dialog, kein Toast', async () => {
    setupFehler();
    server.use(
      http.post('/api/incidents/7/chat/messages/5/promote-to-etb', () =>
        HttpResponse.json({ error: 'ETB gesperrt' }, { status: 409 }),
      ),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Zu ETB');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Heraufstufen' }));

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Nicht heraufgestuft');
    expect(grund).toHaveTextContent('ETB gesperrt');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Zu Auftrag: der Grund steht im Dialog, ohne Ausweg während des Sendens', async () => {
    let aufrufe = 0;
    setupFehler();
    server.use(
      http.post('/api/incidents/7/chat/messages/5/promote-to-task', () => {
        aufrufe += 1;
        return aufrufe === 2
          ? gehalten()
          : HttpResponse.json({ error: 'Empfänger unbekannt' }, { status: 422 });
      }),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Zu Auftrag');
    await userEvent.type(within(dialog).getByLabelText('Empfänger'), 'EA Nord{Enter}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Auftrag nicht erteilt');
    expect(grund).toHaveTextContent('Empfänger unbekannt');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(aufrufe).toBe(2));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
  });

  it('Zu Auftrag: Schließen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    setupFehler();
    server.use(
      http.post('/api/incidents/7/chat/messages/5/promote-to-task', () =>
        HttpResponse.json({ error: 'Empfänger unbekannt' }, { status: 422 }),
      ),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Zu Auftrag');
    await userEvent.type(within(dialog).getByLabelText('Empfänger'), 'EA Nord{Enter}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();
    const wieder = await aktion('Zu Auftrag');
    expect(within(wieder).queryByRole('alert')).toBeNull();
  });

  it('Bezug setzen: der Grund steht im Dialog, kein Toast', async () => {
    setupFehler([mitBezug(nachricht)]);
    server.use(
      http.get('/api/incidents/:id/uhs', () =>
        HttpResponse.json([{ id: 3, bezeichnung: 'BHP 1', typ: 'behandlungsplatz' }]),
      ),
      http.put('/api/incidents/7/chat/messages/5/reference', () =>
        HttpResponse.json({ error: 'Objekt storniert' }, { status: 422 }),
      ),
    );
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Bezug ändern');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Bezug nicht gesetzt');
    expect(grund).toHaveTextContent('Objekt storniert');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  /** `useMutation` verfolgt nur den letzten Aufruf; der Grund kommt aus den Callbacks. */
  it('Bezug entfernen: zwei Nachrichten nebenläufig, der Grund steht an seiner', async () => {
    let lehneAb: () => void = () => {};
    let loesen5 = 0;
    setupFehler([mitBezug(nachricht), mitBezug(eigene2)]);
    server.use(
      http.delete('/api/incidents/7/chat/messages/5/reference', () => {
        loesen5 += 1;
        if (loesen5 > 1) return gehalten();
        return new Promise<Response>((r) => {
          lehneAb = () => r(HttpResponse.json({ error: 'Bezug gesperrt' }, { status: 409 }));
        });
      }),
      http.delete('/api/incidents/7/chat/messages/6/reference', () => HttpResponse.json(eigene2)),
    );
    await screen.findByText('Zweite Lage');
    const schliessen = (text: string) => zeile(text).querySelector('button') as HTMLElement;
    await userEvent.click(schliessen('Erste Lage'));
    await userEvent.click(schliessen('Zweite Lage'));
    await screen.findByText('Bezug entfernt');
    await act(async () => lehneAb());

    expect(await within(zeile('Erste Lage')).findByText('Bezug gesperrt')).toHaveAttribute(
      'data-fehler',
    );
    expect(zeile('Zweite Lage').querySelector('[data-fehler]')).toBeNull();
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);

    // Das nächste Lösen räumt den Grund, schon bevor seine Antwort da ist.
    await userEvent.click(schliessen('Erste Lage'));
    await waitFor(() => expect(loesen5).toBe(2));
    await waitFor(() =>
      expect(within(zeile('Erste Lage')).queryByText('Bezug gesperrt')).toBeNull(),
    );
  });

  it('meldet eine Ablehnung aus dem vorigen Einsatz nicht im neuen', async () => {
    let lehneAb: (() => void) | null = null;
    const geladen: string[] = [];
    const client = neuerQueryClient();
    setupFehler([mitBezug(nachricht)], client);
    server.use(
      http.get('/api/incidents/:id/chat/channels/1/messages', ({ params }) => {
        geladen.push(String(params.id));
        return HttpResponse.json([mitBezug(nachricht)]);
      }),
      http.delete(
        '/api/incidents/7/chat/messages/5/reference',
        () =>
          new Promise<Response>((r) => {
            lehneAb = () => r(HttpResponse.json({ error: 'Bezug gesperrt' }, { status: 409 }));
          }),
      ),
    );
    await screen.findByText('Erste Lage');
    await userEvent.click(zeile('Erste Lage').querySelector('button') as HTMLElement);
    // Erst wechseln, wenn die Anfrage des vorigen Einsatzes beim Server liegt.
    await waitFor(() => expect(lehneAb).not.toBeNull());
    await userEvent.click(screen.getByRole('link', { name: 'Zu Einsatz B' }));
    await waitFor(() => expect(geladen).toContain('8'));
    await screen.findByText('Erste Lage');
    act(() => lehneAb?.());
    // Erst prüfen, wenn die Ablehnung angekommen ist und die Beobachter sie gesehen haben.
    await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(document.querySelectorAll('[data-fehler]')).toHaveLength(0);
  });

  it('Bearbeiten: eine Antwort aus dem vorigen Einsatz sperrt und meldet den Dialog nicht', async () => {
    let lehneAb: (() => void) | null = null;
    const geladen: string[] = [];
    const client = neuerQueryClient();
    setupFehler([nachricht], client);
    server.use(
      http.get('/api/incidents/:id/chat/channels/1/messages', ({ params }) => {
        geladen.push(String(params.id));
        return HttpResponse.json([nachricht]);
      }),
      http.patch(
        '/api/incidents/7/chat/messages/5',
        () =>
          new Promise<Response>((r) => {
            lehneAb = () =>
              r(HttpResponse.json({ error: 'Zu spät zum Bearbeiten' }, { status: 409 }));
          }),
      ),
    );
    await screen.findByText('Erste Lage');
    const vorher = await aktion('Bearbeiten');
    await userEvent.click(within(vorher).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(lehneAb).not.toBeNull());

    await userEvent.click(screen.getByRole('link', { name: 'Zu Einsatz B' }));
    await waitFor(() => expect(geladen).toContain('8'));
    await screen.findByText('Erste Lage');
    const dialog = await aktion('Bearbeiten');
    // Das laufende Speichern des vorigen Einsatzes sperrt hier kein Abbrechen.
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeEnabled();
    act(() => lehneAb?.());
    await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});

describe('ChatPage · ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  function renderOhneNetz(belegen: (client: ReturnType<typeof neuerQueryClient>) => void) {
    setzeOnline(false);
    server.use(meHandler(nutzer));
    const client = neuerQueryClient();
    // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild.
    client.setQueryData(einsatzKeys.einsatz(7), einsatz);
    belegen(client);
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/chat" element={<ChatPage />} />
      </Routes>,
      { route: '/einsaetze/7/chat', client },
    );
  }

  it('Kaltstart ohne Netz: Ladefehler statt „Noch keine Kanäle“ und „Noch keine Nachrichten“', async () => {
    renderOhneNetz(() => {});
    expect(await screen.findByText('Nachrichten konnten nicht geladen werden')).toBeInTheDocument();
    const kanalSpalte = screen.getByTestId('kanal-spalte');
    expect(within(kanalSpalte).getByRole('alert')).toHaveTextContent(PANEEL_FEHLER_TITEL);
    expect(within(kanalSpalte).getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Kanäle')).toBeNull();
    expect(screen.queryByText('Noch keine Nachrichten')).toBeNull();
    expect(screen.queryByText('0 Kanäle')).toBeNull();
  });

  it('Kanäle im Cache, Nachrichten nicht: Ladefehler statt „Noch keine Nachrichten“', async () => {
    renderOhneNetz((client) => client.setQueryData(einsatzKeys.chatKanaele(7), [kanal]));
    expect(await screen.findByText('Nachrichten konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByText('Allgemein')).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Nachrichten')).toBeNull();
  });
});
