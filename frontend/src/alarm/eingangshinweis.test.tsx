import { act, render, screen, waitFor, within } from '@testing-library/react';
import { istAusgeblendet } from './benachrichtigungGedaechtnis';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BenachrichtigungAnzeige,
  BenachrichtigungArt,
  BenachrichtigungBezugTyp,
  BenachrichtigungEreignis,
  MeldungStatus,
  ModulFreigaben,
} from '../api/types';
import AlarmZone from './AlarmZone';
import AlarmZentrale from '../einsatz/AlarmZentrale';
import { BENACHRICHTIGUNG_WINDOW_EVENT } from '../live/benachrichtigungListener';
import { server } from '../test/server';
import { setzeViewportBreite, VIEWPORT_STANDARD } from '../test/viewport';
import { spieleAlarmTon } from './alarmTon';
import { schliesseAlleDesktopAlarme } from './desktopAlarm';
import { EINGAENGE_OEFFNEN_EVENT } from './eingaenge';
import { setzeStumm, vergesseStummStand } from './eingaengeStumm';
import { EINGANG_TON_ABSTAND_MS, setzeEingangTonZurueck } from './useEingangshinweis';

/**
 * Eingangshinweis (LLH-1062, Spec `benachrichtigungen`, „Eingangshinweis“): neue Meldungen und
 * Übernahmen in die Lage gebündelt an einem eigenen Platz, Ton gedrosselt, Sichten räumt. Seit
 * LLH-1143 (design.md D7) ist der Platz das Eingangsband unten und trägt ALLE Eingänge des
 * Einsatzes; die Toasts tragen nur noch Alarme.
 */

vi.mock('./webPush', async (original) => ({
  ...(await original<typeof import('./webPush')>()),
  schliessePushMeldungen: vi.fn(async () => undefined),
}));

vi.mock('./alarmTon', async (original) => ({
  ...(await original<typeof import('./alarmTon')>()),
  spieleAlarmTon: vi.fn(),
}));

const ton = vi.mocked(spieleAlarmTon);

type MeldungDaten = { absender: string; inhalt: string; status?: MeldungStatus };

/** Eine Benachrichtigung der Art `meldung`, wie der Server sie liest. */
function eingang(
  id: number,
  meldung: number,
  bezug_typ: BenachrichtigungBezugTyp = 'meldung',
): BenachrichtigungAnzeige {
  return {
    id,
    einsatz_id: 1,
    art: 'meldung',
    stufe: 'hinweis',
    bezug_typ,
    bezug_id: meldung,
    erstellt_at: '2026-10-21 12:05:00',
    titel: bezug_typ === 'lage_uebernahme' ? 'In die Lage übernommen' : 'Neue Meldung',
    detail: `Meldung #${meldung}`,
    pfad:
      bezug_typ === 'lage_uebernahme'
        ? '/einsaetze/1/lagemeldungen'
        : `/einsaetze/1/meldungen?meldung=${meldung}`,
  };
}

function ereignis(b: BenachrichtigungAnzeige, quittiert = false): BenachrichtigungEreignis {
  return {
    einsatz_id: b.einsatz_id,
    benachrichtigung_id: b.id,
    art: b.art,
    stufe: b.stufe,
    bezug_typ: b.bezug_typ,
    bezug_id: b.bezug_id,
    quittiert,
  };
}

function live(b: BenachrichtigungAnzeige, quittiert = false) {
  act(() => {
    window.dispatchEvent(
      new CustomEvent(BENACHRICHTIGUNG_WINDOW_EVENT, { detail: ereignis(b, quittiert) }),
    );
  });
}

/** Der Server kennt diese Benachrichtigungen und Meldungen; Quittungen und Sichtungen zählen mit. */
function serverMit(liste: BenachrichtigungAnzeige[], meldungen: Record<number, MeldungDaten>) {
  const quittiert: number[] = [];
  const gesichtet: number[] = [];
  server.use(
    http.get('/api/incidents/:einsatzId/reports/:id', ({ params }) => {
      const m = meldungen[Number(params.id)];
      return m
        ? HttpResponse.json({ id: Number(params.id), status: 'neu', ...m })
        : HttpResponse.json({ error: 'nicht gefunden' }, { status: 404 });
    }),
    http.post('/api/incidents/:einsatzId/reports/:id/status', async ({ params, request }) => {
      const body = (await request.json()) as { status: string };
      expect(body.status).toBe('gesichtet');
      gesichtet.push(Number(params.id));
      return HttpResponse.json({ id: Number(params.id), status: 'gesichtet' });
    }),
    http.get('/api/notifications/:id', ({ params }) => {
      const b = liste.find((x) => x.id === Number(params.id));
      return b ? HttpResponse.json(b) : HttpResponse.json({ error: 'weg' }, { status: 404 });
    }),
    http.get('/api/notifications', () => HttpResponse.json([])),
    http.post('/api/notifications/:id/acknowledge', ({ params }) => {
      quittiert.push(Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { quittiert, gesichtet };
}

function Rahmen({
  darfSichten,
  modulFreigaben,
}: {
  darfSichten: boolean;
  modulFreigaben?: ModulFreigaben;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const einsatzId = Number(useParams().id);
  return (
    <>
      <button type="button" onClick={() => navigate('/einsaetze/1/lagekarte')}>
        Zur Karte
      </button>
      <input aria-label="Wortlaut" />
      <AlarmZone />
      <AlarmZentrale
        einsatzId={einsatzId}
        darfSichten={darfSichten}
        modulFreigaben={modulFreigaben}
      />
      <output data-testid="route">
        {location.pathname}
        {location.search}
      </output>
    </>
  );
}

function renderZentrale({
  start = '/einsaetze/1/lagekarte',
  darfSichten = true,
  modulFreigaben,
}: { start?: string; darfSichten?: boolean; modulFreigaben?: ModulFreigaben } = {}) {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={[start]}>
        <Routes>
          <Route
            path="/einsaetze/:id/*"
            element={<Rahmen darfSichten={darfSichten} modulFreigaben={modulFreigaben} />}
          />
        </Routes>
      </MemoryRouter>
    </AntApp>,
  );
}

/** Der Eingangshinweis: das eine Eingangsband mit dem Titel. */
function hinweis(titel: string | RegExp): HTMLElement {
  const el = screen.getByText(titel).closest<HTMLElement>('[data-lfh="eingangsband"]');
  if (!el) throw new Error(`kein Hinweis „${String(titel)}“`);
  return el;
}

/** Die Einträge der Alarmzone (LLH-1735), gebündelt oder nicht. */
function toasts(): { length: number } {
  const zone = document.querySelector<HTMLElement>('[data-lfh="alarmzone"]');
  return { length: Number(zone?.dataset.anzahl ?? 0) };
}

async function warteBisWeg(titel: string | RegExp) {
  await waitFor(() => expect(screen.queryByText(titel)).not.toBeInTheDocument());
}

/** Ein anderer Eingang als eine Meldung, wie der Server ihn liest. */
function auftragEingang(
  id: number,
  auftrag: number,
  erstellt_at = '2026-10-21 12:05:00',
): BenachrichtigungAnzeige {
  return {
    id,
    einsatz_id: 1,
    art: 'auftrag_erteilt',
    stufe: 'hinweis',
    bezug_typ: 'auftrag',
    bezug_id: auftrag,
    erstellt_at,
    titel: 'Neuer Auftrag',
    detail: `Auftrag #${auftrag}`,
    pfad: `/einsaetze/1/auftraege?auftrag=${auftrag}`,
  };
}

/** Ein Eingang beliebiger Art, wie der Server ihn liest; Titel und Pfad zählen hier nicht. */
function hinweisEingang(
  id: number,
  art: BenachrichtigungArt,
  bezug_typ: BenachrichtigungBezugTyp,
  bezug_id: number,
): BenachrichtigungAnzeige {
  return {
    id,
    einsatz_id: 1,
    art,
    stufe: 'hinweis',
    bezug_typ,
    bezug_id,
    erstellt_at: '2026-10-21 12:05:00',
    titel: `Eingang ${id}`,
    detail: null,
    pfad: `/einsaetze/1/einsatzdaten?eingang=${id}`,
  };
}

let jetzt = Date.UTC(2026, 9, 21, 12, 0);

beforeEach(() => {
  setzeViewportBreite(1366);
  ton.mockClear();
  setzeEingangTonZurueck();
  jetzt = Date.UTC(2026, 9, 21, 12, 0);
  vi.spyOn(Date, 'now').mockImplementation(() => jetzt);
});

afterEach(() => {
  vi.mocked(Date.now).mockRestore();
  schliesseAlleDesktopAlarme();
  setzeViewportBreite(VIEWPORT_STANDARD);
});

describe('Eingangshinweis (LLH-1062)', () => {
  it('neue Lagemeldung vom Gerät: Hinweis mit Absender und Wortlaut, dezenter Ton', async () => {
    const b = eingang(1001, 51);
    serverMit([b], { 51: { absender: 'UHS Nord', inhalt: 'Decken knapp, 20 Stück benötigt' } });
    renderZentrale();
    live(b);

    await screen.findByText('Neue Meldung · UHS Nord');
    const n = hinweis('Neue Meldung · UHS Nord');
    // Ein eigenes Band, kein Toast.
    expect(toasts()).toHaveLength(0);
    expect(within(n).getByText('Decken knapp, 20 Stück benötigt')).toBeInTheDocument();
    expect(within(n).getByRole('button', { name: 'Sichten: UHS Nord' })).toBeInTheDocument();
    expect(ton).toHaveBeenCalledExactlyOnceWith('dezent', expect.any(String));
  });

  it('10 Meldungen in einer Minute: ein Hinweis „10 neue Meldungen“, ein Ton', async () => {
    const liste = Array.from({ length: 10 }, (_, i) => eingang(1100 + i, 60 + i));
    const meldungen = Object.fromEntries(
      liste.map((b, i) => [b.bezug_id, { absender: `Florian ${i + 1}`, inhalt: `Lage ${i + 1}` }]),
    );
    serverMit(liste, meldungen);
    renderZentrale();
    for (const b of liste) {
      live(b);
      jetzt += 6_000;
    }

    expect(await screen.findByText('10 neue Meldungen')).toBeInTheDocument();
    const n = hinweis('10 neue Meldungen');
    // Die jüngsten zwei stehen mit Absender, der Rest als Zahl.
    expect(within(n).getByText('Florian 10')).toBeInTheDocument();
    expect(within(n).getByText('Florian 9')).toBeInTheDocument();
    expect(within(n).getByText('+ 8 weitere')).toBeInTheDocument();
    expect(within(n).getByRole('button', { name: 'Zu Meldungen' })).toBeInTheDocument();
    // Ein Platz, kein Sammeltoast des Budgets.
    expect(document.querySelectorAll('[data-lfh="eingangsband"]')).toHaveLength(1);
    expect(toasts()).toHaveLength(0);
    expect(ton).toHaveBeenCalledExactlyOnceWith('dezent', expect.any(String));

    // Nach zwei Minuten darf der nächste Eingang wieder tönen.
    jetzt += EINGANG_TON_ABSTAND_MS;
    const elfte = eingang(1110, 70);
    liste.push(elfte);
    meldungen[70] = { absender: 'Florian 11', inhalt: 'Lage 11' };
    live(elfte);
    expect(await screen.findByText('11 neue Meldungen')).toBeInTheDocument();
    expect(ton).toHaveBeenCalledTimes(2);
  });

  it('„Sichten“ setzt die Meldung auf Gesichtet und räumt ihren Eintrag', async () => {
    const eins = eingang(1201, 81);
    const zwei = eingang(1202, 82);
    const s = serverMit([eins, zwei], {
      81: { absender: 'EA Nord', inhalt: 'Lage ruhig' },
      82: { absender: 'EA Süd', inhalt: 'Pegel steigt' },
    });
    renderZentrale();
    live(eins);
    live(zwei);
    const n = await waitFor(() => hinweis('2 neue Meldungen'));

    await userEvent.click(within(n).getByRole('button', { name: 'Sichten: EA Süd' }));
    await waitFor(() => expect(s.gesichtet).toEqual([82]));
    expect(await screen.findByText('Neue Meldung · EA Nord')).toBeInTheDocument();
    // Das Quittier-Ereignis des Servers (gesichtet von jemand anderem) räumt den Rest.
    live(eins, true);
    await warteBisWeg('Neue Meldung · EA Nord');
    expect(s.quittiert).toEqual([]);
  });

  it('scheitert „Sichten“, steht der Grund in der Zeile, der Eintrag bleibt', async () => {
    const b = eingang(1250, 85);
    serverMit([b], { 85: { absender: 'EA West', inhalt: 'Lage ruhig' } });
    server.use(
      http.post('/api/incidents/:einsatzId/reports/:id/status', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    renderZentrale();
    live(b);
    const n = await waitFor(() => hinweis('Neue Meldung · EA West'));
    await userEvent.click(within(n).getByRole('button', { name: 'Sichten: EA West' }));
    expect(await within(hinweis('Neue Meldung · EA West')).findByRole('alert')).toHaveTextContent(
      'Sichten fehlgeschlagen',
    );
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('ohne Schreibrecht kein „Sichten“', async () => {
    const b = eingang(1301, 91);
    serverMit([b], { 91: { absender: 'EA Nord', inhalt: 'Lage ruhig' } });
    renderZentrale({ darfSichten: false });
    live(b);
    const n = await waitFor(() => hinweis('Neue Meldung · EA Nord'));
    expect(within(n).queryByRole('button', { name: /Sichten/ })).not.toBeInTheDocument();
  });

  it('eine schon gesichtete Meldung bietet kein „Sichten“ an', async () => {
    const b = eingang(1302, 92);
    serverMit([b], { 92: { absender: 'EA Süd', inhalt: 'Lage ruhig', status: 'gesichtet' } });
    renderZentrale();
    live(b);
    const n = await waitFor(() => hinweis('Neue Meldung · EA Süd'));
    expect(within(n).queryByRole('button', { name: /Sichten/ })).not.toBeInTheDocument();
  });

  it('✕ blendet die Einträge aus, ohne zu quittieren; die Zahl der Eingänge bleibt (LLH-1736)', async () => {
    const eins = eingang(1401, 101);
    const zwei = eingang(1402, 102, 'lage_uebernahme');
    const s = serverMit([eins, zwei], {
      101: { absender: 'EA Nord', inhalt: 'Lage ruhig' },
      102: { absender: 'EA Süd', inhalt: 'Deich hält' },
    });
    renderZentrale();
    live(eins);
    live(zwei);
    const n = await waitFor(() => hinweis('2 neue Meldungen'));
    expect(within(n).getByText(/in die Lage übernommen/)).toBeInTheDocument();
    await userEvent.click(
      within(n).getByRole('button', { name: 'Ausblenden, ohne zu quittieren' }),
    );
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="eingangsband"]')).not.toBeInTheDocument(),
    );
    expect(s.quittiert).toEqual([]);
    expect(istAusgeblendet(1401)).toBe(true);
    expect(istAusgeblendet(1402)).toBe(true);
  });

  it('Übernahme in die Lage allein: „Öffnen“ springt zu den Lagemeldungen und quittiert', async () => {
    const b = eingang(1501, 111, 'lage_uebernahme');
    const s = serverMit([b], { 111: { absender: 'EA Nord', inhalt: 'Deich hält' } });
    renderZentrale();
    live(b);
    const n = await waitFor(() => hinweis('In die Lage übernommen · EA Nord'));
    expect(within(n).queryByRole('button', { name: /Sichten/ })).not.toBeInTheDocument();
    await userEvent.click(within(n).getByRole('button', { name: 'Öffnen' }));
    expect(screen.getByTestId('route')).toHaveTextContent('/einsaetze/1/lagemeldungen');
    await waitFor(() => expect(s.quittiert).toEqual([1501]));
  });

  it('während einer Eingabe wartet der Hinweis, bis der Fokus das Feld verlässt', async () => {
    const b = eingang(1601, 121);
    serverMit([b], { 121: { absender: 'UHS Süd', inhalt: 'Trage fehlt' } });
    renderZentrale();
    const feld = screen.getByLabelText('Wortlaut');
    act(() => feld.focus());
    live(b);
    // Der Inhalt ist geholt (Abruf durch), der Hinweis steht trotzdem nicht.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByText('Neue Meldung · UHS Süd')).not.toBeInTheDocument();
    expect(ton).not.toHaveBeenCalled();

    act(() => feld.blur());
    expect(await screen.findByText('Neue Meldung · UHS Süd')).toBeInTheDocument();
    expect(ton).toHaveBeenCalledExactlyOnceWith('dezent', expect.any(String));
  });

  it('auf der Meldungsseite kein Hinweis; beim Verlassen steht er da, ohne Ton', async () => {
    const b = eingang(1701, 131);
    serverMit([b], { 131: { absender: 'BR Nord', inhalt: 'Zwei Fahrzeuge eingetroffen' } });
    renderZentrale({ start: '/einsaetze/1/meldungen' });
    live(b);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByText('Neue Meldung · BR Nord')).not.toBeInTheDocument();
    expect(ton).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Zur Karte' }));
    expect(await screen.findByText('Neue Meldung · BR Nord')).toBeInTheDocument();
    expect(ton).not.toHaveBeenCalled();
  });

  it('der Eingang verdrängt keinen Alarm: drei Alarme stehen, das Band daneben (D7)', async () => {
    const alarme: BenachrichtigungAnzeige[] = [1, 2, 3].map((n) => ({
      id: 1800 + n,
      einsatz_id: 1,
      art: 'auftrag_ueberfaellig',
      stufe: 'alarm',
      bezug_typ: 'auftrag',
      bezug_id: n,
      erstellt_at: '2026-10-21 12:00:00',
      titel: `Auftrag ${n} überfällig`,
      pfad: `/einsaetze/1/auftraege?auftrag=${n}`,
    }));
    const b = eingang(1810, 141);
    serverMit([...alarme, b], { 141: { absender: 'UHS Ost', inhalt: 'Ruhig' } });
    renderZentrale();
    for (const a of alarme) live(a);
    await waitFor(() => expect(toasts()).toHaveLength(3));
    live(b);
    expect(await screen.findByText('Neue Meldung · UHS Ost')).toBeInTheDocument();
    // Die Zone trägt weiter alle drei Alarme, der Eingang steht nicht darin (LLH-1735).
    expect(toasts()).toHaveLength(3);
    expect(screen.getByRole('button', { name: '+ 2 weitere' })).toBeInTheDocument();
  });

  it('ein neuer Auftrag ist ein Eingang: Band statt Toast, „Öffnen“ springt und quittiert', async () => {
    const a = auftragEingang(1901, 12);
    const s = serverMit([a], {});
    renderZentrale();
    live(a);
    const n = await waitFor(() => hinweis('Neuer Auftrag'));
    expect(within(n).getByText('Auftrag #12')).toBeInTheDocument();
    expect(toasts()).toHaveLength(0);
    expect(ton).toHaveBeenCalledExactlyOnceWith('dezent', expect.any(String));
    await userEvent.click(within(n).getByRole('button', { name: 'Öffnen' }));
    expect(screen.getByTestId('route')).toHaveTextContent('/einsaetze/1/auftraege?auftrag=12');
    await waitFor(() => expect(s.quittiert).toEqual([1901]));
  });

  it('ein neuer Auftrag nennt Nummer und Anfang seines Texts (LLH-1909)', async () => {
    const a = auftragEingang(1902, 12);
    serverMit([a], {});
    server.use(
      http.get('/api/incidents/:id/tasks/:aid', () =>
        HttpResponse.json({
          id: 12,
          lfd_nr: 4,
          auftrag_text: 'Wasserentnahme an der Mühlbachbrücke einrichten',
          empfaenger: [],
        }),
      ),
    );
    renderZentrale();
    live(a);
    const n = await waitFor(() => hinweis('Neuer Auftrag'));
    expect(
      await within(n).findByText('#4 · Wasserentnahme an der Mühlbachbrücke einrichten'),
    ).toBeInTheDocument();
    expect(within(n).queryByText('Auftrag #12')).not.toBeInTheDocument();
  });

  it('eine Erwähnung im Chat nennt Absender und Text, den Kanal aus dem Sprungpfad (LLH-1909)', async () => {
    const b: BenachrichtigungAnzeige = {
      id: 1903,
      einsatz_id: 1,
      art: 'chat_erwaehnung',
      stufe: 'hinweis',
      bezug_typ: 'chat_nachricht',
      bezug_id: 20,
      erstellt_at: '2026-10-21 12:05:00',
      titel: 'Erwähnt im Chat',
      detail: null,
      pfad: '/einsaetze/1/chat?kanal=6',
    };
    serverMit([b], {});
    server.use(
      http.get('/api/incidents/:id/chat/channels/6/messages', () =>
        HttpResponse.json([
          { id: 20, kanal_id: 6, autor_name: 'Anna Berg', inhalt: '@S4 bitte Feldbetten zählen' },
        ]),
      ),
    );
    renderZentrale();
    live(b);
    const n = await waitFor(() => hinweis('Erwähnt im Chat · Anna Berg'));
    expect(within(n).getByText('@S4 bitte Feldbetten zählen')).toBeInTheDocument();
  });

  it('nachgereicht: ein Befehl nennt seinen Titel (LLH-1909)', async () => {
    const b: BenachrichtigungAnzeige = {
      id: 1904,
      einsatz_id: 1,
      art: 'befehl',
      stufe: 'hinweis',
      bezug_typ: 'befehl',
      bezug_id: 7,
      erstellt_at: '2026-10-21 12:05:00',
      titel: 'Neuer Befehl',
      detail: 'Fassung 2',
      pfad: '/einsaetze/1/auftraege?reiter=befehle&befehl=7',
    };
    serverMit([b], {});
    server.use(
      http.get('/api/notifications', () => HttpResponse.json([b])),
      http.get('/api/incidents/:id/orders/:bid', () =>
        HttpResponse.json({ id: 7, titel: 'Räumung Nord' }),
      ),
    );
    renderZentrale();
    const n = await waitFor(() => hinweis('Neuer Befehl: Räumung Nord'));
    expect(within(n).getByText(/Fassung 2/)).toBeInTheDocument();
  });

  it('das Band ordnet wie der Server: jüngste Anlagezeit oben, die Kennung nur bei Gleichstand', async () => {
    const liste = [
      auftragEingang(2102, 21, '2026-10-21 12:01:00'),
      auftragEingang(2101, 22, '2026-10-21 12:02:00'),
    ];
    serverMit(liste, {});
    renderZentrale();
    for (const b of liste) live(b);
    const n = await waitFor(() => hinweis('2 neue Eingänge'));
    const auftraege = within(n)
      .getAllByText(/^Auftrag #\d+$/)
      .map((el) => el.textContent);
    expect(auftraege).toEqual(['Auftrag #22', 'Auftrag #21']);
  });

  it('gemischte Eingänge: „3 neue Eingänge“, „Ansehen“ öffnet den Verlauf, ohne zu quittieren', async () => {
    const liste = [eingang(2001, 151), auftragEingang(2002, 13), auftragEingang(2003, 14)];
    const s = serverMit(liste, { 151: { absender: 'EA Nord', inhalt: 'Lage ruhig' } });
    const geoeffnet: number[] = [];
    const merken = (ev: Event) =>
      geoeffnet.push((ev as CustomEvent<{ einsatzId: number }>).detail.einsatzId);
    window.addEventListener(EINGAENGE_OEFFNEN_EVENT, merken);
    try {
      renderZentrale();
      for (const b of liste) live(b);
      const n = await waitFor(() => hinweis('3 neue Eingänge'));
      // Eine Meldung nennt ihren Absender, ein anderer Eingang seinen Titel.
      expect(within(n).getAllByText('Neuer Auftrag')).toHaveLength(2);
      await userEvent.click(within(n).getByRole('button', { name: 'Ansehen' }));
      expect(geoeffnet).toEqual([1]);
      await warteBisWeg('3 neue Eingänge');
      expect(s.quittiert).toEqual([]);
    } finally {
      window.removeEventListener(EINGAENGE_OEFFNEN_EVENT, merken);
    }
  });

  it('„Alle gelesen“ auf einem anderen Gerät räumt das Band bis zur gemeldeten Kennung', async () => {
    const liste = [auftragEingang(2101, 21), auftragEingang(2102, 22), auftragEingang(2104, 24)];
    const s = serverMit(liste, {});
    renderZentrale();
    for (const b of liste) live(b);
    await waitFor(() => hinweis('3 neue Eingänge'));
    act(() => {
      const detail: BenachrichtigungEreignis = {
        ...ereignis(liste[1], true),
        gelesen_bis: 2102,
      };
      window.dispatchEvent(new CustomEvent(BENACHRICHTIGUNG_WINDOW_EVENT, { detail }));
    });
    // 2104 kam nach „Alle gelesen“ und bleibt.
    const n = await waitFor(() => hinweis('Neuer Auftrag'));
    expect(within(n).getByText('Auftrag #24')).toBeInTheDocument();
    expect(s.quittiert).toEqual([]);
  });

  it('auf schmalen Schirmen trägt die Leiste den Eingang: über die Breite, 48 px (LLH-1738)', async () => {
    const a = auftragEingang(2201, 31);
    serverMit([a], {});
    setzeViewportBreite(390);
    renderZentrale();
    live(a);
    const leiste = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-lfh="handy-leiste"]');
      if (!el) throw new Error('keine Leiste');
      return el;
    });
    expect(leiste).toHaveTextContent('1 Eingang');
    expect(leiste.style.position).toBe('fixed');
    expect(leiste.style.height).toBe('48px');
    expect(document.querySelector('[data-lfh="eingangsband"]')).toBeNull();
    // ✕ blendet den Eingang aus; die Leiste geht.
    await userEvent.click(
      within(leiste).getByRole('button', { name: 'Ausblenden, ohne zu quittieren' }),
    );
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="handy-leiste"]')).not.toBeInTheDocument(),
    );
    expect(istAusgeblendet(2201)).toBe(true);
  });
});

/**
 * Sammel-Sprung (LLH-2462): Stehen mehrere Eingänge an, führt der eine Knopf auf die Sicht, die
 * genau ihre Betroffenen zeigt — dieselben Ziele wie die Alarmzeile (`lage/alarmZiel.ts`,
 * ADR-0161). Teilen sie keine engere Sicht, bleibt es beim Modul ihres Bezugs.
 */
describe('Sammel-Sprung nach Art (LLH-2462)', () => {
  async function springe(
    liste: BenachrichtigungAnzeige[],
    knopf: string,
    opts: { modulFreigaben?: ModulFreigaben } = {},
  ) {
    const s = serverMit(liste, {});
    renderZentrale(opts);
    for (const b of liste) live(b);
    const n = await waitFor(() => hinweis(`${liste.length} neue Eingänge`));
    await userEvent.click(within(n).getByRole('button', { name: knopf }));
    // Quittiert sind alle; die Reihenfolge der Anfragen zählt nicht.
    await waitFor(() =>
      expect([...s.quittiert].sort((a, b) => a - b)).toEqual(liste.map((b) => b.id)),
    );
    return screen.getByTestId('route').textContent;
  }

  it('mehrere „Rückmeldung überfällig“: „Zum Meldebild“ in die Sicht „Aufmerksamkeit“', async () => {
    const liste = [
      hinweisEingang(2501, 'rueckmeldung_ueberfaellig', 'einheit', 7),
      hinweisEingang(2502, 'rueckmeldung_ueberfaellig', 'einheit', 8),
    ];
    expect(await springe(liste, 'Zum Meldebild')).toBe(
      '/einsaetze/1/kraefteuebersicht?sicht=aufmerksamkeit',
    );
  });

  it('„Rückmeldung überfällig“ und „Dienst zu lang“ teilen die Sicht „Aufmerksamkeit“', async () => {
    const liste = [
      hinweisEingang(2511, 'rueckmeldung_ueberfaellig', 'einheit', 7),
      hinweisEingang(2512, 'dienst_zu_lang', 'einheit', 8),
    ];
    expect(await springe(liste, 'Zum Meldebild')).toBe(
      '/einsaetze/1/kraefteuebersicht?sicht=aufmerksamkeit',
    );
  });

  it('Meldebild ausgeblendet: „Zu Einheiten“ wie bisher', async () => {
    const liste = [
      hinweisEingang(2521, 'dienst_zu_lang', 'einheit', 7),
      hinweisEingang(2522, 'dienst_zu_lang', 'einheit', 8),
    ];
    const modulFreigaben: ModulFreigaben = {
      kraefteuebersicht: { sichtbar: false, zugriff: false },
    };
    expect(await springe(liste, 'Zu Einheiten', { modulFreigaben })).toBe('/einsaetze/1/einheiten');
  });

  it('Rückmeldung und „Wieder verfügbar“ teilen keine Sicht: „Zu Einheiten“', async () => {
    const liste = [
      hinweisEingang(2531, 'rueckmeldung_ueberfaellig', 'einheit', 7),
      hinweisEingang(2532, 'wieder_verfuegbar', 'einheit', 8),
    ];
    expect(await springe(liste, 'Zu Einheiten')).toBe('/einsaetze/1/einheiten');
  });

  it('mehrere überfällige Nachforderungen: die Liste nur der überfälligen', async () => {
    const liste = [
      hinweisEingang(2541, 'nachforderung_ueberfaellig', 'nachforderung', 3),
      hinweisEingang(2542, 'nachforderung_ueberfaellig', 'nachforderung', 4),
    ];
    expect(await springe(liste, 'Zu Nachforderungen')).toBe(
      '/einsaetze/1/nachforderungen?nur=ueberfaellig',
    );
  });

  it('überfällig und ein Statuswechsel gemischt: die ganze Liste', async () => {
    const liste = [
      hinweisEingang(2551, 'nachforderung_ueberfaellig', 'nachforderung', 3),
      hinweisEingang(2552, 'nachforderung_status', 'nachforderung_zugesagt', 4),
    ];
    expect(await springe(liste, 'Zu Nachforderungen')).toBe('/einsaetze/1/nachforderungen');
  });

  it('mehrere fällige Erinnerungen: die Liste nur der fälligen', async () => {
    const liste = [
      hinweisEingang(2561, 'erinnerung_faellig', 'erinnerung', 5),
      hinweisEingang(2562, 'erinnerung_faellig', 'erinnerung', 6),
    ];
    expect(await springe(liste, 'Zu Erinnerungen')).toBe('/einsaetze/1/erinnerungen?nur=faellig');
  });

  it('mehrere Wechsel laut Schichtplan: die Ansicht „Plan“ mit ihrer Wechsel-Leiste', async () => {
    const liste = [
      hinweisEingang(2571, 'plan_wechsel_faellig', 'schichtplan_wechsel', 600),
      hinweisEingang(2572, 'plan_wechsel_faellig', 'schichtplan_wechsel', 720),
    ];
    expect(await springe(liste, 'Zu Ablösungen')).toBe('/einsaetze/1/abloesung?ansicht=plan');
  });

  it('Ablösung steht an je Schicht: die Ablösungsseite wie bisher', async () => {
    const liste = [
      hinweisEingang(2581, 'abloesung_vorwarnung', 'abloesung', 11),
      hinweisEingang(2582, 'abloesung_vorwarnung', 'abloesung', 12),
    ];
    expect(await springe(liste, 'Zu Ablösungen')).toBe('/einsaetze/1/abloesung');
  });
});

describe('Stumm auf diesem Gerät (LLH-1421)', () => {
  afterEach(() => {
    setzeStumm('auftrag_erteilt', false);
    vergesseStummStand();
  });

  it('eine stumme Art bringt kein Band und keinen Ton; eine laute Meldung danach schon', async () => {
    setzeStumm('auftrag_erteilt', true);
    const a = auftragEingang(2301, 41);
    const b = eingang(2302, 161);
    serverMit([a, b], { 161: { absender: 'EA Süd', inhalt: 'Lage ruhig' } });
    renderZentrale();
    live(a);
    live(b);

    await screen.findByText('Neue Meldung · EA Süd');
    // Nur die Meldung steht im Band; der Auftrag zählt, ist aber leise.
    expect(screen.queryByText('Neuer Auftrag')).not.toBeInTheDocument();
    expect(screen.queryByText(/neue Eingänge/)).not.toBeInTheDocument();
    expect(ton).toHaveBeenCalledExactlyOnceWith('dezent', expect.any(String));
  });

  it('nur stumme Eingänge: kein Band, kein Ton', async () => {
    setzeStumm('auftrag_erteilt', true);
    const a = auftragEingang(2401, 42);
    serverMit([a], {});
    renderZentrale();
    live(a);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(document.querySelector('[data-lfh="eingangsband"]')).toBeNull();
    expect(ton).not.toHaveBeenCalled();
  });
});
