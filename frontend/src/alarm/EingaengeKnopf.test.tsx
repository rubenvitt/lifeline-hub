import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../api/queryKeys';
import type { BenachrichtigungAnzeige, BenachrichtigungEreignis } from '../api/types';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { useAuth } from '../auth/AuthContext';
import { BENACHRICHTIGUNG_WINDOW_EVENT } from '../live/benachrichtigungListener';
import { LIVE_SAMMELFENSTER_MS } from '../live/liveInvalidierung';
import {
  queueLeerenFuerTests,
  schreibaktionEinreihen,
  schreibaktionenLaden,
} from '../offline/queue';
import { useOfflineSync } from '../offline/useOfflineSync';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../test/utils';
import { setzeViewportBreite, VIEWPORT_STANDARD } from '../test/viewport';
import { zoneSetzen } from './alarmZoneSpeicher';
import EingaengeKnopf from './EingaengeKnopf';
import { EINGAENGE_OEFFNEN_EVENT, eingaengeZahlText } from './eingaenge';
import { istStumm, setzeStumm, vergesseStummStand } from './eingaengeStumm';
import { pushMerker } from './webPush';

/**
 * Knopf „Eingänge“ mit Verlauf (LLH-1143, design.md D6): Zahl der ungelesenen Eingänge, Gruppen
 * „Neu“ und „Früher“, Sprung zum Objekt, „Alle gelesen“, Abgleich bei jedem Ereignis.
 */

function eintrag(id: number, teil: Partial<BenachrichtigungAnzeige> = {}): BenachrichtigungAnzeige {
  return {
    id,
    einsatz_id: 1,
    art: 'auftrag_erteilt',
    stufe: 'hinweis',
    bezug_typ: 'auftrag',
    bezug_id: id,
    erstellt_at: '2026-10-22 12:05:00',
    titel: 'Neuer Auftrag',
    detail: `Auftrag #${id}`,
    pfad: `/einsaetze/1/auftraege?auftrag=${id}`,
    ...teil,
  };
}

/** Der Server mit diesem Verlauf; Abrufe, Quittungen und „gelesen“ zählen mit. */
function serverMit(verlauf: { eintraege: BenachrichtigungAnzeige[]; ungelesen: number }) {
  const zaehler = { abrufe: 0, quittiert: [] as number[], gelesen: [] as number[] };
  server.use(
    http.get('/api/incidents/:id/notifications', () => {
      zaehler.abrufe++;
      return HttpResponse.json(verlauf);
    }),
    http.post('/api/notifications/:id/acknowledge', ({ params }) => {
      zaehler.quittiert.push(Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/incidents/:id/notifications/read', async ({ request }) => {
      zaehler.gelesen.push(((await request.json()) as { bis_id: number }).bis_id);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return zaehler;
}

function Ort() {
  const l = useLocation();
  return <output data-testid="route">{`${l.pathname}${l.search}`}</output>;
}

const BENUTZER = 31;

/** Der globale Abgleich der Offline-Queue, wie ihn der Rahmen der App für die Person hält. */
function Abgleich() {
  const { benutzer } = useAuth();
  useOfflineSync(benutzer?.id);
  return benutzer ? <output data-testid="angemeldet" /> : null;
}

function rendern(client = neuerQueryClient()) {
  return renderMitProviders(
    <Routes>
      <Route
        path="*"
        element={
          <>
            <EingaengeKnopf einsatzId={1} />
            <Ort />
            <Abgleich />
          </>
        }
      />
    </Routes>,
    { route: '/einsaetze/1/lagekarte', client },
  );
}

beforeEach(async () => {
  setzeViewportBreite(1366);
  setzeStumm('meldung', false);
  setzeStumm('gefahr', false);
  server.use(
    meHandler(benutzerFixture({ id: BENUTZER })),
    // Der Block „Erinnerungen“ (LLH-2312) liest Einsatz, offene Erinnerungen und, solange die
    // Fläche steht, die offenen Bezüge; ohne Antwort hielte die App sich für offline.
    http.get('/api/incidents/:id', () => HttpResponse.json(einsatzFixture({ id: 1 }))),
    http.get('/api/incidents/:id/reminders', () => HttpResponse.json([])),
    http.get('/api/incidents/:id/reports', () => HttpResponse.json([])),
    http.get('/api/incidents/:id/tasks', () => HttpResponse.json([])),
  );
  await queueLeerenFuerTests();
});
afterEach(() => {
  setzeViewportBreite(VIEWPORT_STANDARD);
  setzeOnline(true);
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
  localStorage.removeItem(pushMerker(BENUTZER));
});

/** Ein Browser mit erlaubtem Push und einem Abo zum Schlüssel des Servers (`webPush.test.ts`). */
function browserMitPush() {
  const abo = {
    endpoint: 'https://fcm.googleapis.com/geraet',
    options: { applicationServerKey: new Uint8Array([4, 1, 2, 3, 4]).buffer },
    toJSON: () => ({ keys: { p256dh: 'P256', auth: 'AUTH' } }),
    unsubscribe: async () => true,
  };
  const registration = { pushManager: { getSubscription: async () => abo } };
  vi.stubGlobal('Notification', { permission: 'granted' });
  vi.stubGlobal('PushManager', function PushManager() {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(registration), controller: {} },
  });
  const anmeldungen: unknown[] = [];
  server.use(
    http.get('/api/web-push', () =>
      HttpResponse.json({ schluessel: 'BAECAwQ', angemeldet: true, inhalt: false, stumm: [] }),
    ),
    http.put('/api/web-push/subscription', async ({ request }) => {
      anmeldungen.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return anmeldungen;
}

describe('Knopf „Eingänge“ (LLH-1143)', () => {
  it('nennt die Zahl der ungelesenen Eingänge sichtbar und im Namen', async () => {
    serverMit({ eintraege: [eintrag(2), eintrag(1)], ungelesen: 2 });
    rendern();
    const knopf = await screen.findByRole('button', { name: 'Eingänge, 2 ungelesen' });
    expect(knopf).toHaveTextContent('2');
  });

  it('ohne Ungelesene: „keine ungelesen“, keine Zahl', async () => {
    serverMit({ eintraege: [], ungelesen: 0 });
    rendern();
    const knopf = await screen.findByRole('button', { name: 'Eingänge, keine ungelesen' });
    expect(knopf).not.toHaveTextContent(/\d/);
  });

  it('kürzt große Zahlen auf „99+“', () => {
    expect(eingaengeZahlText(0)).toBe('');
    expect(eingaengeZahlText(7)).toBe('7');
    expect(eingaengeZahlText(99)).toBe('99');
    expect(eingaengeZahlText(120)).toBe('99+');
  });

  it('Paneel: Gruppen „Neu“ und „Früher“, Stilles und Gelesenes unter „Früher“', async () => {
    serverMit({
      eintraege: [
        eintrag(3, { titel: 'Neue Gefahr', art: 'gefahr', detail: undefined }),
        eintrag(2, { stufe: 'still', titel: 'Neuer Lagebericht', quittiert_at: 'x' }),
        eintrag(1, { quittiert_at: '2026-10-22 12:06:00' }),
      ],
      ungelesen: 1,
    });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' }));
    const paneel = await screen.findByRole('region', { name: 'Eingänge' });
    const neu = within(paneel).getByRole('list', { name: 'Neu' });
    const frueher = within(paneel).getByRole('list', { name: 'Früher' });
    expect(within(neu).getAllByRole('listitem')).toHaveLength(1);
    expect(within(neu).getByText('Neue Gefahr')).toBeInTheDocument();
    expect(within(frueher).getAllByRole('listitem')).toHaveLength(2);
    expect(within(frueher).getByText('Neuer Lagebericht')).toBeInTheDocument();
    // Taktische Zeit (heute „1405“, sonst mit Tag).
    expect(
      within(neu).getByText(zeitKurz('2026-10-22 12:05:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
  });

  it('ein gescheiterter Inhaltsabruf wird beim nächsten Öffnen wiederholt', async () => {
    serverMit({
      eintraege: [
        eintrag(9, {
          art: 'sofortmeldung_eskaliert',
          stufe: 'alarm',
          bezug_typ: 'meldung',
          bezug_id: 78,
          titel: 'Bestätigung ausstehend',
          detail: 'Meldung #78',
        }),
      ],
      ungelesen: 0,
    });
    let erreichbar = false;
    server.use(
      http.get('/api/incidents/:id/reports/:mid', ({ params }) =>
        erreichbar
          ? HttpResponse.json({ id: Number(params.mid), absender: 'RTW 3', inhalt: 'Lage stabil' })
          : HttpResponse.json({ error: 'weg' }, { status: 503 }),
      ),
    );
    rendern();
    const knopf = await screen.findByRole('button', { name: /^Eingänge/ });
    await userEvent.click(knopf);
    const neu = () =>
      within(screen.getByRole('region', { name: 'Eingänge' })).getByRole('list', { name: 'Neu' });
    await waitFor(() => expect(within(neu()).getByText(/Meldung #78/)).toBeInTheDocument());
    await userEvent.click(knopf);
    erreichbar = true;
    await userEvent.click(knopf);
    expect(
      await within(neu()).findByText('Alarm: Bestätigung ausstehend · RTW 3'),
    ).toBeInTheDocument();
  });

  it('Neu: eine Meldung nennt Absender und Wortlaut, eine Erinnerung ihren Titel (LLH-1737)', async () => {
    serverMit({
      eintraege: [
        eintrag(8, {
          art: 'sofortmeldung_eskaliert',
          stufe: 'alarm',
          bezug_typ: 'meldung',
          bezug_id: 77,
          titel: 'Bestätigung ausstehend',
          detail: 'Meldung #77',
        }),
        eintrag(7, {
          art: 'erinnerung_faellig',
          bezug_typ: 'erinnerung',
          bezug_id: 5,
          titel: 'Erinnerung fällig',
          detail: undefined,
        }),
      ],
      ungelesen: 1,
    });
    server.use(
      http.get('/api/incidents/:id/reports/:mid', ({ params }) =>
        HttpResponse.json({
          id: Number(params.mid),
          absender: 'RTW 2',
          inhalt: 'Patient ansprechbar, Transport ins Klinikum',
        }),
      ),
      http.get('/api/incidents/:id/reminders', () =>
        HttpResponse.json([{ id: 5, einsatz_id: 1, titel: 'Pegel prüfen' }]),
      ),
    );
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: /^Eingänge, 1 ungelesen/ }));
    const neu = within(await screen.findByRole('region', { name: 'Eingänge' })).getByRole('list', {
      name: 'Neu',
    });
    expect(
      await within(neu).findByText('Alarm: Bestätigung ausstehend · RTW 2'),
    ).toBeInTheDocument();
    expect(
      within(neu).getByText(/Patient ansprechbar, Transport ins Klinikum/),
    ).toBeInTheDocument();
    expect(await within(neu).findByText('Erinnerung fällig: Pegel prüfen')).toBeInTheDocument();
  });

  it('Neu: Nachforderung und Gefahr nennen ihren Gegenstand (LLH-1909)', async () => {
    serverMit({
      eintraege: [
        eintrag(9, {
          art: 'nachforderung_status',
          bezug_typ: 'nachforderung_zugesagt',
          bezug_id: 3,
          titel: 'Nachforderung zugesagt',
          detail: '2× an Leitstelle',
        }),
        eintrag(10, {
          art: 'gefahr',
          bezug_typ: 'gefahrengebiet',
          bezug_id: 9,
          titel: 'Neue Gefahr',
          detail: undefined,
        }),
      ],
      ungelesen: 2,
    });
    server.use(
      http.get('/api/incidents/:id/resource-requests', () =>
        HttpResponse.json([{ id: 3, anzahl: 2, art: 'RTW', bezeichnung: 'Transport aus der UHS' }]),
      ),
      http.get('/api/incidents/:id/zones', () =>
        HttpResponse.json([{ id: 2, gefahrengebiet_id: 9, label: 'Gasaustritt Halle 3' }]),
      ),
    );
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: /^Eingänge, 2 ungelesen/ }));
    const neu = within(await screen.findByRole('region', { name: 'Eingänge' })).getByRole('list', {
      name: 'Neu',
    });
    expect(
      await within(neu).findByText('Nachforderung zugesagt: RTW — Transport aus der UHS'),
    ).toBeInTheDocument();
    expect(within(neu).getByText('2× an Leitstelle')).toBeInTheDocument();
    expect(await within(neu).findByText('Neue Gefahr: Gasaustritt Halle 3')).toBeInTheDocument();
  });

  it('ein Eintrag springt zum Objekt und quittiert ihn', async () => {
    const zaehler = serverMit({ eintraege: [eintrag(5)], ungelesen: 1 });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' }));
    const paneel = await screen.findByRole('region', { name: 'Eingänge' });
    await userEvent.click(within(paneel).getByRole('link', { name: /Neuer Auftrag/ }));
    expect(screen.getByTestId('route')).toHaveTextContent('/einsaetze/1/auftraege?auftrag=5');
    await waitFor(() => expect(zaehler.quittiert).toEqual([5]));
  });

  it('„Benachrichtigungen einstellen“ führt auf die Einstellungen und schließt (LLH-1642)', async () => {
    serverMit({ eintraege: [eintrag(5)], ungelesen: 1 });
    rendern();
    const knopf = await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' });
    await userEvent.click(knopf);
    const paneel = await screen.findByRole('region', { name: 'Eingänge' });
    await userEvent.click(
      within(paneel).getByRole('link', { name: /Benachrichtigungen einstellen/ }),
    );
    expect(screen.getByTestId('route')).toHaveTextContent(/^\/benachrichtigungen$/);
    await waitFor(() => expect(knopf).toHaveAttribute('aria-expanded', 'false'));
  });

  it('„Alle gelesen“ schickt die jüngste Kennung; ohne Ungelesene gesperrt', async () => {
    const zaehler = serverMit({ eintraege: [eintrag(9), eintrag(4)], ungelesen: 2 });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 2 ungelesen' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Alle gelesen' }));
    await waitFor(() => expect(zaehler.gelesen).toEqual([9]));
  });

  it('„Alle gelesen“ quittiert „Aufgenommen in …“ vorher einzeln, sonst stünde es in anderen Fenstern weiter (LLH-2706)', async () => {
    // Der Server meldet „Alle gelesen“ mit einem Ereignis nur für den jüngsten Eingang (id 9). Die
    // Alarmzone eines anderen Fensters, etwa der Einsatzliste, nimmt den Hinweis der Organisation
    // nur einzeln weg; nach „Alle gelesen“ meldete der Server ihn nicht mehr.
    const aufnahme = eintrag(3, {
      art: 'einsatz_aufnahme',
      bezug_typ: 'einsatz',
      bezug_id: 1,
      titel: 'Aufgenommen in Starkregen Nord 12',
      pfad: '/einsaetze/1',
    });
    serverMit({ eintraege: [eintrag(9), aufnahme], ungelesen: 2 });
    const anfragen: string[] = [];
    server.use(
      http.post('/api/notifications/:id/acknowledge', ({ params }) => {
        anfragen.push(`einzeln ${String(params.id)}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/incidents/:id/notifications/read', async ({ request }) => {
        anfragen.push(`alle ${((await request.json()) as { bis_id: number }).bis_id}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 2 ungelesen' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Alle gelesen' }));
    await waitFor(() => expect(anfragen).toEqual(['einzeln 3', 'alle 9']));
  });

  it('Scheitert die Einzelquittung, bleibt „Alle gelesen“ aus und lässt sich wiederholen (LLH-2706)', async () => {
    const aufnahme = eintrag(3, { art: 'einsatz_aufnahme', bezug_typ: 'einsatz', bezug_id: 1 });
    const zaehler = serverMit({ eintraege: [eintrag(9), aufnahme], ungelesen: 2 });
    server.use(
      http.post('/api/notifications/:id/acknowledge', () =>
        HttpResponse.json({ fehler: 'verboten' }, { status: 403 }),
      ),
    );
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 2 ungelesen' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Alle gelesen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nicht gespeichert');
    expect(zaehler.gelesen).toEqual([]);
    // Das Ladezeichen verabschiedet sich mit einer Bewegung und heißt so lange noch „loading“.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Alle gelesen$/ })).toBeEnabled(),
    );
  });

  it('Kennt der Server den Hinweis nicht mehr (404), geht „Alle gelesen“ trotzdem (LLH-2706)', async () => {
    const aufnahme = eintrag(3, { art: 'einsatz_aufnahme', bezug_typ: 'einsatz', bezug_id: 1 });
    const zaehler = serverMit({ eintraege: [eintrag(9), aufnahme], ungelesen: 2 });
    server.use(
      http.post('/api/notifications/:id/acknowledge', () =>
        HttpResponse.json({ fehler: 'unbekannt' }, { status: 404 }),
      ),
    );
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 2 ungelesen' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Alle gelesen' }));
    await waitFor(() => expect(zaehler.gelesen).toEqual([9]));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('„Alle gelesen“ ist gesperrt, wenn nichts ungelesen ist', async () => {
    serverMit({ eintraege: [eintrag(9, { quittiert_at: 'x' })], ungelesen: 0 });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, keine ungelesen' }));
    expect(await screen.findByRole('button', { name: 'Alle gelesen' })).toBeDisabled();
  });

  it('gleicht bei einem Ereignis dieses Einsatzes ab, bei einem fremden nicht', async () => {
    const zaehler = serverMit({ eintraege: [], ungelesen: 0 });
    const client = neuerQueryClient();
    const key = einsatzKeys.benachrichtigungVerlauf(1);
    rendern(client);
    // Die Zahl „keine“ steht schon, solange der erste Abruf läuft; unter Last kam er sonst erst
    // nach `vorher` beim Server an und zählte wie ein Abgleich. Gewartet wird, bis er fertig ist.
    await waitFor(() =>
      expect(client.getQueryState(key)).toMatchObject({ status: 'success', fetchStatus: 'idle' }),
    );
    expect(zaehler.abrufe).toBe(1);
    const vorher = { abrufe: zaehler.abrufe, stand: client.getQueryState(key)!.dataUpdateCount };
    const senden = (einsatz_id: number) =>
      act(() => {
        const detail: BenachrichtigungEreignis = {
          einsatz_id,
          benachrichtigung_id: 77,
          art: 'gefahr',
          stufe: 'hinweis',
          bezug_typ: 'gefahrengebiet',
          bezug_id: 1,
          quittiert: false,
        };
        window.dispatchEvent(new CustomEvent(BENACHRICHTIGUNG_WINDOW_EVENT, { detail }));
      });
    senden(2);
    // Ein Abgleich liefe im Takt des Sammelfensters, dessen Zeitgeber vor dem Warten steht und
    // deshalb auch unter Last zuerst feuert. Er markiert den Verlauf sofort als veraltet und ruft
    // ab; das ist am Zustand der Abfrage sichtbar, bevor der Abruf beim Server ankommt.
    await new Promise((r) => setTimeout(r, LIVE_SAMMELFENSTER_MS + 100));
    expect(client.getQueryState(key)).toMatchObject({
      fetchStatus: 'idle',
      isInvalidated: false,
      dataUpdateCount: vorher.stand,
    });
    expect(zaehler.abrufe).toBe(vorher.abrufe);
    senden(1);
    await waitFor(() => expect(zaehler.abrufe).toBe(vorher.abrufe + 1), { timeout: 5000 });
  });

  it('„Stumm“ klappt die Schalter dieses Geräts auf: nur Eingänge, kein Alarm (LLH-1421)', async () => {
    serverMit({ eintraege: [eintrag(1)], ungelesen: 1 });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' }));
    const paneel = await screen.findByRole('region', { name: 'Eingänge' });
    const knopf = within(paneel).getByRole('button', { name: 'Stumm' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(knopf);
    const liste = within(paneel).getByRole('region', { name: 'Stumm auf diesem Gerät' });
    expect(within(liste).queryByRole('switch', { name: /Sofortmeldung/ })).toBeNull();
    expect(within(liste).queryByRole('switch', { name: /Neuer Einsatz/ })).toBeNull();
    expect(within(liste).queryByRole('switch', { name: /Unwetter/ })).toBeNull();

    const meldung = within(liste).getByRole('switch', {
      name: 'Stumm: Neue Meldung und Lagemeldung',
    });
    expect(meldung).not.toBeChecked();
    await userEvent.click(meldung);
    expect(meldung).toBeChecked();
    expect(istStumm('meldung')).toBe(true);
    // Der Stand liegt im Gerät und überlebt ein Neuladen.
    vergesseStummStand();
    expect(istStumm('meldung')).toBe(true);
    // Der Kopf nennt, wie viele Arten stumm sind; die Zahl der Eingänge bleibt.
    expect(within(paneel).getByRole('button', { name: 'Stumm · 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Eingänge, 1 ungelesen' })).toBeInTheDocument();
  });

  it('mit Push auf diesem Gerät erfährt der Server die stumme Art (LLH-1482)', async () => {
    serverMit({ eintraege: [eintrag(1)], ungelesen: 1 });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' }));
    const paneel = await screen.findByRole('region', { name: 'Eingänge' });
    await userEvent.click(within(paneel).getByRole('button', { name: 'Stumm' }));
    const anmeldungen = browserMitPush();
    localStorage.setItem(pushMerker(BENUTZER), '1');
    await userEvent.click(
      within(paneel).getByRole('switch', { name: 'Stumm: Neue Meldung und Lagemeldung' }),
    );
    await waitFor(() =>
      expect(anmeldungen).toEqual([expect.objectContaining({ stumm: ['meldung'] })]),
    );
  });

  it('öffnet sich auf Bitte des Eingangsbands', async () => {
    serverMit({ eintraege: [eintrag(1)], ungelesen: 1 });
    rendern();
    await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' });
    act(() => {
      window.dispatchEvent(new CustomEvent(EINGAENGE_OEFFNEN_EVENT, { detail: { einsatzId: 1 } }));
    });
    expect(await screen.findByRole('region', { name: 'Eingänge' })).toBeInTheDocument();
  });

  it('bündelt der Kopf (Handschirm): kein eigener Knopf, der Verlauf als Blatt von unten', async () => {
    setzeViewportBreite(390);
    const zaehler = serverMit({ eintraege: [eintrag(1)], ungelesen: 1 });
    rendern();
    await waitFor(() => expect(zaehler.abrufe).toBeGreaterThan(0));
    // Zahl und Eintrag trägt die gebündelte Alarmzentrale (`AlarmZentrale.test.tsx`).
    expect(screen.queryByRole('button', { name: /^Eingänge, / })).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent(EINGAENGE_OEFFNEN_EVENT, { detail: { einsatzId: 1 } }));
    });
    const blatt = await screen.findByRole('dialog');
    expect(within(blatt).getByRole('region', { name: 'Eingänge' })).toBeInTheDocument();
    // Auch im Blatt der zweite Weg zu den Benachrichtigungen (LLH-1642).
    await userEvent.click(
      within(blatt).getByRole('link', { name: /Benachrichtigungen einstellen/ }),
    );
    expect(screen.getByTestId('route')).toHaveTextContent(/^\/benachrichtigungen$/);
  });

  it('ein Hinweis der Organisation steht im Blatt als „Hinweis“, nicht als Alarm', async () => {
    setzeViewportBreite(390);
    serverMit({ eintraege: [], ungelesen: 0 });
    act(() =>
      zoneSetzen(Symbol('test'), [
        {
          schluessel: 'b-4',
          stufe: 'hinweis' as const,
          titel: 'Neuer Einsatz',
          name: 'Neuer Einsatz',
          pfad: '/einsaetze/1/auftraege',
          einsatzId: 7,
          nummer: { laden: 0, nr: 0 },
          seit: '2026-10-21 12:05:00',
          oeffnen: vi.fn(),
          gelesen: vi.fn(),
          ausblenden: vi.fn(),
        },
      ]),
    );
    rendern();
    act(() => {
      window.dispatchEvent(new CustomEvent(EINGAENGE_OEFFNEN_EVENT, { detail: { einsatzId: 1 } }));
    });
    const blatt = await screen.findByRole('dialog', { name: 'Alarme und Eingänge' });
    const region = within(blatt).getByRole('region', { name: 'Alarme' });
    expect(within(region).getByRole('heading', { name: 'Hinweis' })).toBeInTheDocument();
  });

  it('das Blatt nennt oben die Alarme mit „Öffnen“, „Gelesen“ und ✕ (LLH-1738)', async () => {
    setzeViewportBreite(390);
    serverMit({ eintraege: [eintrag(1)], ungelesen: 1 });
    const alarm = {
      schluessel: 'b-9',
      stufe: 'alarm' as const,
      titel: 'Auftrag überfällig',
      beschreibung: 'Auftrag #12 an S2',
      name: 'Auftrag überfällig',
      pfad: '/einsaetze/1/auftraege',
      einsatzId: 7,
      nummer: { laden: 0, nr: 0 },
      seit: '2026-10-21 12:05:00',
      oeffnen: vi.fn(),
      gelesen: vi.fn(),
      ausblenden: vi.fn(),
    };
    act(() => zoneSetzen(Symbol('test'), [alarm]));
    rendern();
    act(() => {
      window.dispatchEvent(new CustomEvent(EINGAENGE_OEFFNEN_EVENT, { detail: { einsatzId: 1 } }));
    });
    const blatt = await screen.findByRole('dialog', { name: 'Alarme und Eingänge' });
    const alarme = within(blatt).getByRole('region', { name: 'Alarme' });
    expect(within(alarme).getByRole('heading', { name: 'Alarm' })).toBeInTheDocument();
    expect(within(alarme).getByText('Auftrag überfällig')).toBeInTheDocument();
    expect(within(alarme).getByText('Auftrag #12 an S2')).toBeInTheDocument();
    await userEvent.click(within(alarme).getByRole('button', { name: 'Gelesen' }));
    expect(alarm.gelesen).toHaveBeenCalledOnce();
    await userEvent.click(
      within(alarme).getByRole('button', { name: 'Ausblenden, ohne zu quittieren' }),
    );
    expect(alarm.ausblenden).toHaveBeenCalledOnce();
    await userEvent.click(within(alarme).getByRole('button', { name: 'Öffnen' }));
    expect(alarm.oeffnen).toHaveBeenCalledOnce();
    // Die Eingänge stehen darunter wie bisher.
    expect(within(blatt).getByRole('region', { name: 'Eingänge' })).toBeInTheDocument();
  });
});

/**
 * Ohne Netz (LLH-1422, Spec `benachrichtigungen`, „Verlauf ohne Netz“): der Verlauf bleibt aus dem
 * Speicher lesbar, der Stand trägt „offline“; „Alle gelesen“ wird vorgemerkt, die Zahl fällt
 * sofort, gesendet wird nach der Rückkehr. Geladen wird online, dann fällt das Netz weg.
 */
describe('Eingänge ohne Netz (LLH-1422)', () => {
  async function oeffnenOhneNetz(name: string) {
    await screen.findByTestId('angemeldet');
    await userEvent.click(await screen.findByRole('button', { name }));
    const paneel = await screen.findByRole('region', { name: 'Eingänge' });
    setzeOnline(false);
    return paneel;
  }

  it('der Verlauf bleibt lesbar, der Stand trägt „offline“', async () => {
    serverMit({ eintraege: [eintrag(9), eintrag(4, { quittiert_at: 'x' })], ungelesen: 1 });
    rendern();
    const paneel = await oeffnenOhneNetz('Eingänge, 1 ungelesen');
    expect(await within(paneel).findByText(/^Stand \d{4} · offline$/)).toBeInTheDocument();
    expect(within(paneel).getByRole('list', { name: 'Neu' })).toHaveTextContent('Auftrag #9');
    expect(within(paneel).getByRole('list', { name: 'Früher' })).toHaveTextContent('Auftrag #4');
  });

  it('mit Netz steht kein Stand im Paneel', async () => {
    serverMit({ eintraege: [eintrag(9)], ungelesen: 1 });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' }));
    const paneel = await screen.findByRole('region', { name: 'Eingänge' });
    expect(within(paneel).queryByText(/^Stand /)).toBeNull();
  });

  it('„Alle gelesen“: vorgemerkt, Zahl sofort weg, nach der Rückkehr genau einmal gesendet', async () => {
    const zaehler = serverMit({
      eintraege: [eintrag(9), eintrag(5, { stufe: 'alarm' }), eintrag(4)],
      ungelesen: 2,
    });
    rendern();
    const paneel = await oeffnenOhneNetz('Eingänge, 2 ungelesen');
    await userEvent.click(within(paneel).getByRole('button', { name: 'Alle gelesen' }));

    expect(await within(paneel).findByText('Offline vorgemerkt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Eingänge, keine ungelesen' })).toBeInTheDocument();
    // Der Alarm bleibt unter „Neu“, wie online.
    const neu = within(paneel).getByRole('list', { name: 'Neu' });
    expect(within(neu).getAllByRole('listitem')).toHaveLength(1);
    // Das Ladezeichen klingt in jsdom nicht aus, es bleibt im Namen.
    expect(within(paneel).getByRole('button', { name: /Alle gelesen$/ })).toBeDisabled();
    expect(zaehler.gelesen).toEqual([]);
    expect((await schreibaktionenLaden(BENUTZER, 1)).map((z) => z.aktion)).toEqual([
      { art: 'eingaenge_gelesen', daten: { bis_id: 9 } },
    ]);

    setzeOnline(true);
    await waitFor(() => expect(zaehler.gelesen).toEqual([9]));
    await waitFor(() => expect(within(paneel).queryByText('Offline vorgemerkt')).toBeNull());
    expect(await schreibaktionenLaden(BENUTZER, 1)).toEqual([]);
  });

  it('ein Eintrag ohne Netz: Zahl fällt sofort, nach der Rückkehr genau einmal quittiert (LLH-1477)', async () => {
    const zaehler = serverMit({ eintraege: [eintrag(9), eintrag(4)], ungelesen: 2 });
    rendern();
    const paneel = await oeffnenOhneNetz('Eingänge, 2 ungelesen');
    await userEvent.click(within(paneel).getByRole('link', { name: /Auftrag #9/ }));

    expect(screen.getByTestId('route')).toHaveTextContent('/einsaetze/1/auftraege?auftrag=9');
    expect(
      await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' }),
    ).toBeInTheDocument();
    expect(zaehler.quittiert).toEqual([]);
    expect((await schreibaktionenLaden(BENUTZER, 1)).map((z) => z.aktion)).toEqual([
      { art: 'benachrichtigung_quittiert', daten: { benachrichtigung_id: 9 } },
    ]);

    setzeOnline(true);
    await waitFor(() => expect(zaehler.quittiert).toEqual([9]));
    await waitFor(async () => expect(await schreibaktionenLaden(BENUTZER, 1)).toEqual([]));
  });

  it('ein Abruf vor dem Senden zeigt den vorgemerkten Eintrag weiter als gelesen (LLH-1477)', async () => {
    await schreibaktionEinreihen(BENUTZER, 1, {
      art: 'benachrichtigung_quittiert',
      daten: { benachrichtigung_id: 9 },
    });
    serverMit({ eintraege: [eintrag(10), eintrag(9), eintrag(4)], ungelesen: 3 });
    server.use(http.post('/api/notifications/:id/acknowledge', () => HttpResponse.error()));
    rendern();
    await screen.findByTestId('angemeldet');
    // Ein Ereignis ruft den Verlauf ab, wie die Rückkehr des Netzes vor dem Abgleich.
    act(() => {
      const detail: BenachrichtigungEreignis = {
        einsatz_id: 1,
        benachrichtigung_id: 10,
        art: 'auftrag_erteilt',
        stufe: 'hinweis',
        bezug_typ: 'auftrag',
        bezug_id: 10,
        quittiert: false,
      };
      window.dispatchEvent(new CustomEvent(BENACHRICHTIGUNG_WINDOW_EVENT, { detail }));
    });
    // 9 ist vorgemerkt gelesen, 10 und 4 bleiben offen.
    expect(
      await screen.findByRole('button', { name: 'Eingänge, 2 ungelesen' }),
    ).toBeInTheDocument();
  });

  it('ein Abruf vor dem Senden zeigt das Vorgemerkte weiter als gelesen', async () => {
    // Die Rückkehr des Netzes ruft den Verlauf ab, bevor der Abgleich gesendet hat: die Zahl
    // springt nicht zurück. Das Senden scheitert hier an der Leitung, die Zeile bleibt stehen.
    await schreibaktionEinreihen(BENUTZER, 1, {
      art: 'eingaenge_gelesen',
      daten: { bis_id: 9 },
    });
    serverMit({ eintraege: [eintrag(10), eintrag(9), eintrag(4)], ungelesen: 3 });
    server.use(http.post('/api/incidents/:id/notifications/read', () => HttpResponse.error()));
    rendern();
    await screen.findByTestId('angemeldet');
    act(() => {
      const detail: BenachrichtigungEreignis = {
        einsatz_id: 1,
        benachrichtigung_id: 10,
        art: 'auftrag_erteilt',
        stufe: 'hinweis',
        bezug_typ: 'auftrag',
        bezug_id: 10,
        quittiert: false,
      };
      window.dispatchEvent(new CustomEvent(BENACHRICHTIGUNG_WINDOW_EVENT, { detail }));
    });
    // Nur der jüngere Eingang ist ungelesen; 9 und 4 sind vorgemerkt gelesen.
    expect(
      await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' }),
    ).toBeInTheDocument();
  });
});
