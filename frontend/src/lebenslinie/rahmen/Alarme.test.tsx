import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BenachrichtigungAnzeige,
  EinsatzAnzeige,
  OpenAlarm,
  UebernahmeAnzeige,
} from '../../api/types';
import { einsatzKeys } from '../../api/queryKeys';
import { istStumm, setzeStumm } from '../../alarm/eingaengeStumm';
import { oeffneEingaenge } from '../../alarm/eingaenge';
import { INHALT_FRIST_MS } from '../../alarm/meldungInhalt';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { setzeLiveStatusFuerTest } from '../../live/liveStatusStore';
import { queueLeerenFuerTests } from '../../offline/queue';
import { serverJetzt } from '../../offline/serveruhr';
import { setzeUngewoehnlichSperre } from '../../components/ungewoehnlichRiegel';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import { FakeEventSource } from '../../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { meHandler, server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { usePlatzAdresse } from '../../routing/platzAdresse';
import { Akte, Seite, Taste, useAkteEntwurf } from '../bausteine';
import { speichereGedaechtnis } from '../../wetter/unwetterGedaechtnis';
import Rahmen from './Rahmen';

vi.mock('../../einsatz/useModulZaehler', async (original) => ({
  ...(await original<typeof import('../../einsatz/useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
vi.mock('../../hilfe/HilfeSeitenleisteProvider', () => ({
  useHilfeSeitenleiste: () => ({ oeffneHilfe: vi.fn(), offen: false }),
}));
vi.mock('../schrift', () => ({ loadLebenslinieSchrift: () => Promise.resolve() }));
const spieleAlarmTon = vi.hoisted(() => vi.fn());
vi.mock('../../alarm/alarmTon', async (original) => ({
  ...(await original<typeof import('../../alarm/alarmTon')>()),
  alarmTonStatus: () => 'bereit',
  pruefeAlarmTonBereitschaft: async () => 'bereit',
  entsperreAlarmTon: async () => 'bereit',
  spieleAlarmTon,
}));

const am29um = (stunde: number, minute: number) => new Date(2026, 4, 29, stunde, minute);
const zeit = (minuten: number) => alsBackendZeit(serverJetzt().add(minuten, 'minute'));
/** Wie die Oberfläche es zeigt: `1902`. */
const gezeigt = (minuten: number) => serverJetzt().add(minuten, 'minute').local().format('HHmm');

function benachrichtigung(rest: Partial<BenachrichtigungAnzeige>): BenachrichtigungAnzeige {
  return {
    id: 1,
    einsatz_id: 7,
    art: 'auftrag_ueberfaellig',
    stufe: 'alarm',
    bezug_typ: 'auftrag',
    bezug_id: 10,
    erstellt_at: zeit(-5),
    titel: 'Auftrag überfällig',
    detail: 'Auftrag #10',
    pfad: '/einsaetze/7/auftraege/10',
    ...rest,
  };
}
const alarm = (id: number, rest: Partial<BenachrichtigungAnzeige> = {}): OpenAlarm => ({
  notification: benachrichtigung({
    id,
    bezug_id: id * 10,
    detail: `Auftrag #${id * 10}`,
    pfad: `/einsaetze/7/auftraege/${id * 10}`,
    erstellt_at: zeit(-10 + id),
    ...rest,
  }),
  older_unseen_ids: [],
  takeover_references: [{ reference_type: 'auftrag', reference_id: id * 10 }],
  ends_when_seen: false,
});
const uebernahme = (rest: Partial<UebernahmeAnzeige> = {}): UebernahmeAnzeige => ({
  id: 5,
  reference_type: 'auftrag',
  reference_id: 10,
  role: 'S3',
  user_name: 'Kim',
  since: zeit(-2),
  until: zeit(13),
  mine: false,
  ...rest,
});

let einsatz: EinsatzAnzeige;
let alarme: OpenAlarm[];
let uebernahmen: UebernahmeAnzeige[];
let verlauf: BenachrichtigungAnzeige[];
let quittiert: number[];

beforeEach(async () => {
  // Ein fester Nachmittag: Um Mitternacht stünde vor jeder Uhrzeit von gestern oder morgen der Tag.
  vi.useFakeTimers({ toFake: ['Date'], now: am29um(14, 0), shouldAdvanceTime: true });
  await queueLeerenFuerTests();
  localStorage.clear();
  sessionStorage.clear();
  spieleAlarmTon.mockClear();
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  einsatz = einsatzFixture({ id: 7, bezeichnung: 'Starkregen Nord 12', einsatzart: 'uebung' });
  alarme = [];
  uebernahmen = [];
  verlauf = [];
  quittiert = [];
  const quittiere = (ids: number[]) => {
    quittiert.push(...ids);
    alarme = alarme.map((a) =>
      ids.includes(a.notification.id)
        ? { ...a, notification: { ...a.notification, quittiert_at: zeit(0) } }
        : a,
    );
    verlauf = verlauf.map((n) => (ids.includes(n.id) ? { ...n, quittiert_at: zeit(0) } : n));
  };
  server.use(
    meHandler(benutzerFixture({ id: 31 })),
    http.get('/api/incidents', () => HttpResponse.json([einsatz])),
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/7/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
    http.get('/api/incidents/7/tasks/:id', () => new HttpResponse(null, { status: 404 })),
    http.get('/api/incidents/7/alarms', () =>
      HttpResponse.json({
        entries: alarme,
        total: alarme.length,
        unseen: alarme.filter((a) => !a.notification.quittiert_at).length,
      }),
    ),
    http.get('/api/incidents/7/takeovers', () => HttpResponse.json(uebernahmen)),
    http.get('/api/incidents/7/notifications', () =>
      HttpResponse.json({
        eintraege: verlauf,
        ungelesen: verlauf.filter((n) => n.stufe === 'hinweis' && !n.quittiert_at).length,
      }),
    ),
    http.post('/api/incidents/7/notifications/read', () => {
      quittiere(verlauf.filter((n) => n.stufe === 'hinweis').map((n) => n.id));
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/notifications/:id/acknowledge', ({ params }) => {
      quittiere([Number(params.id)]);
      return new HttpResponse(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  setzeOnline(true);
  act(() => setzeLiveStatusFuerTest('idle'));
});

function Ort() {
  const { pathname } = useLocation();
  return <div data-testid="ort">{pathname}</div>;
}
async function renderRahmen(breite = 1440, seite = <Ort />) {
  setzeViewportBreite(breite);
  const ergebnis = renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route path="/einsaetze/:id" element={<Rahmen einsatzId={7} />}>
            <Route path="*" element={seite} />
          </Route>
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route: '/einsaetze/7/etb' },
  );
  await screen.findByTestId('ort');
  // Der Live-Strom steht; ohne ihn gälte jeder Stand als alt.
  act(() => FakeEventSource.instanzen.forEach((q) => q.onopen?.()));
  return ergebnis;
}

const zeichen = () => screen.getByRole('button', { name: /^Alarme/ });
const blatt = () => screen.queryByRole('complementary', { name: 'Alarme und Eingänge' });
async function openBlatt() {
  await userEvent.click(zeichen());
  return within(blatt()!);
}
/** Der Eintrag eines Alarms im Blatt. */
const eintrag = async (text: string | RegExp) =>
  within((await within(blatt()!).findByText(text)).closest('li')!);

describe('Zeichen im Kopf', () => {
  it('zählt alle offenen und bleibt gefüllt, auch wenn alle gesehen sind', async () => {
    alarme = [alarm(1), alarm(2, { quittiert_at: zeit(-1) })];
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, 2 offen'));
    expect(zeichen()).toHaveTextContent('2');
    expect(zeichen()).toHaveAttribute('data-stand', 'offen');
  });

  it('ist umrandet, wenn jeder Alarm jemanden hat', async () => {
    alarme = [alarm(1)];
    uebernahmen = [uebernahme()];
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAttribute('data-stand', 'uebernommen'));
    expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen, übernommen');
  });

  it('ohne Alarm steht nur das Zeichen', async () => {
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, keiner offen'));
    expect(zeichen().textContent).not.toMatch(/\d|—|\?/);
  });

  it('nicht abrufbar und ohne Netz sagt es nie „keiner“', async () => {
    server.use(
      http.get('/api/incidents/7/alarms', () => HttpResponse.json({ error: 'x' }, { status: 500 })),
    );
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, nicht abrufbar'));
    expect(zeichen()).toHaveTextContent('?');
  });

  it('ohne Netz ist auch ein leerer Stand keine Ruhe', async () => {
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, keiner offen'));
    act(() => setzeOnline(false));
    expect(zeichen()).toHaveAccessibleName('Alarme, Stand nicht aktuell');
    expect(zeichen()).toHaveTextContent('?');
  });

  it('nennt einen stummen Ton und die Eingänge mit ihrer Zahl', async () => {
    localStorage.setItem('lfh:alarm:mute', '1');
    verlauf = [
      benachrichtigung({ id: 3, stufe: 'hinweis', art: 'meldung', titel: 'Neue Meldung' }),
    ];
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, keiner offen, Ton stumm'));
    const eingaenge = await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' });
    await userEvent.click(eingaenge);
    expect(blatt()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(eingaenge).toHaveFocus();
  });
});

describe('Blatt „Alarme und Eingänge“', () => {
  it('stellt voran, was niemand hat, mit der einen gefüllten Taste', async () => {
    alarme = [alarm(1), alarm(2)];
    uebernahmen = [uebernahme()];
    await renderRahmen();
    const b = await openBlatt();
    const [erster, zweiter] = await b.findAllByRole('listitem');
    await waitFor(() => expect(erster).toHaveTextContent('#20'));
    expect(within(erster).getByRole('button', { name: 'Öffnen' })).toHaveClass('ll-taste-haupt');
    expect(zweiter).toHaveTextContent(`S3 übernommen ${gezeigt(-2)}`);
    expect(within(zweiter).queryByRole('button', { name: 'Ich übernehme das' })).toBeNull();
    expect(blatt()!.querySelectorAll('.ll-taste-haupt')).toHaveLength(1);
  });

  it('„Öffnen“ gilt als gesehen, führt zur Sache und schließt das Blatt', async () => {
    alarme = [alarm(1)];
    await renderRahmen();
    await openBlatt();
    await userEvent.click((await eintrag(/#10/)).getByRole('button', { name: 'Öffnen' }));
    expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/7/auftraege/10');
    expect(blatt()).toBeNull();
    await waitFor(() => expect(quittiert).toEqual([1]));
  });

  it('„Gesehen“ lässt den Alarm stehen und sagt, wann es war', async () => {
    alarme = [alarm(1)];
    await renderRahmen();
    await openBlatt();
    await userEvent.click((await eintrag(/#10/)).getByRole('button', { name: 'Gesehen' }));
    const e = await eintrag(/#10/);
    await waitFor(() => expect(e.getByText(/von mir gesehen \d{4}/)).toBeInTheDocument());
    expect(zeichen()).toHaveAttribute('data-stand', 'offen');
  });

  it('verliert „Übernehmen“ gegen einen anderen, stehen dessen Stelle und Zeit da', async () => {
    alarme = [alarm(1)];
    server.use(
      http.post('/api/incidents/7/takeovers', () => {
        uebernahmen = [uebernahme()];
        return HttpResponse.json(
          { error: `S3 hat das schon übernommen, seit ${gezeigt(-2)}` },
          { status: 409 },
        );
      }),
    );
    await renderRahmen();
    await openBlatt();
    const e = await eintrag(/#10/);
    await userEvent.click(e.getByRole('button', { name: 'Ich übernehme das' }));
    expect(await e.findByRole('alert')).toHaveTextContent('S3 hat das schon übernommen, seit');
    expect(await e.findByText(`S3 übernommen ${gezeigt(-2)}`)).toBeInTheDocument();
    expect(e.queryByRole('button', { name: 'Ich übernehme das' })).toBeNull();
  });

  it.each([
    ['am Nachmittag', 14, 0, 'übernommen bis 1430'],
    ['über Mitternacht mit dem Tag', 23, 45, 'übernommen bis 300015'],
  ])('eine eigene Übernahme bietet „Noch dran“ 15, 30, 60 und „Abgeben“, %s', async (...fall) => {
    const [, stunde, minute, bis] = fall;
    vi.useFakeTimers({ toFake: ['Date'], now: am29um(stunde, minute) });
    const verlaengert: number[] = [];
    alarme = [alarm(1)];
    uebernahmen = [uebernahme({ mine: true, role: 'S1' })];
    server.use(
      http.post('/api/incidents/7/takeovers/5/extend', async ({ request }) => {
        verlaengert.push(((await request.json()) as { minutes: number }).minutes);
        uebernahmen = [uebernahme({ mine: true, role: 'S1', until: zeit(30) })];
        return HttpResponse.json(uebernahmen[0]);
      }),
      http.post('/api/incidents/7/takeovers/5/return', () => {
        uebernahmen = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await renderRahmen();
    await openBlatt();
    const e = await eintrag(/#10/);
    const dran = await e.findByRole('group', { name: 'Noch dran' });
    expect(
      within(dran)
        .getAllByRole('button')
        .map((k) => k.textContent),
    ).toEqual(['15 min', '30 min', '60 min']);
    await userEvent.click(within(dran).getByRole('button', { name: '30 min' }));
    await waitFor(() => expect(verlaengert).toEqual([30]));
    expect(await e.findByText(bis)).toBeInTheDocument();
    await userEvent.click(e.getByRole('button', { name: 'Abgeben' }));
    expect(await e.findByRole('button', { name: 'Ich übernehme das' })).toBeInTheDocument();
    expect(zeichen()).toHaveAttribute('data-stand', 'offen');
  });

  it('ohne Netz ist „Übernehmen“ gesperrt und nennt den Grund, „Gesehen“ geht', async () => {
    alarme = [alarm(1)];
    await renderRahmen();
    await openBlatt();
    const e = await eintrag(/#10/);
    act(() => setzeOnline(false));
    expect(e.getByRole('button', { name: 'Ich übernehme das' })).toHaveAccessibleDescription(
      'geht nur mit Netz',
    );
    expect(within(blatt()!).getByText('Neue Alarme kommen erst mit Netz.')).toBeInTheDocument();
    await userEvent.click(e.getByRole('button', { name: 'Gesehen' }));
    expect(await e.findByText(/von mir gesehen/)).toBeInTheDocument();
    expect(quittiert).toEqual([]);
  });

  it('am Spiegel nennt „Übernehmen“ die führende Stelle, ohne Schreibrecht fehlt es', async () => {
    alarme = [alarm(1)];
    einsatz = {
      ...einsatz,
      spiegel: {
        gegenstelle: 'ELW 1 Musterstadt',
        letzter_abgleich_at: zeit(0),
        beendet: false,
        antraege_ausstehend: 0,
        antraege_abgelehnt: 0,
        bruchstelle: 0,
      },
    };
    server.use(http.get('/api/incidents/7/requests', () => HttpResponse.json([])));
    const { unmount } = await renderRahmen();
    await openBlatt();
    expect(
      (await eintrag(/#10/)).getByRole('button', { name: 'Ich übernehme das' }),
    ).toHaveAccessibleDescription('Spiegel von ELW 1 Musterstadt');
    unmount();
    einsatz = { ...einsatz, spiegel: null, meine_rechte: rechteFuer('beobachter') };
    await renderRahmen();
    await openBlatt();
    const e = await eintrag(/#10/);
    expect(e.queryByRole('button', { name: 'Ich übernehme das' })).toBeNull();
    expect(e.getByRole('button', { name: 'Gesehen' })).toBeInTheDocument();
  });

  it('ein Unwetter lässt sich nicht übernehmen und bleibt nach „Gesehen“, bis die Warnung endet', async () => {
    const um = (ms: number) => new Date(Date.now() + ms).toISOString();
    let daten = [
      {
        stufe: 'extrem',
        ereignis: 'ORKANBÖEN',
        ueberschrift: 'Amtliche UNWETTERWARNUNG',
        beginn: um(-60_000),
        ende: um(3_600_000),
      },
    ];
    server.use(
      http.get('/api/incidents/7/weather', () =>
        HttpResponse.json({
          ort: { name: 'Hann. Münden' },
          warnungen: { zustand: 'ok', abgerufen_at: um(-60_000), daten },
          vorhersage: { zustand: 'ausfall' },
        }),
      ),
    );
    const { client } = await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen'));
    await openBlatt();
    const e = await eintrag(/Orkanböen/);
    expect(e.queryByRole('button', { name: 'Ich übernehme das' })).toBeNull();
    expect(e.getByText('endet mit der Warnung')).toBeInTheDocument();
    await userEvent.click(e.getByRole('button', { name: 'Gesehen' }));
    await waitFor(() => expect(document.querySelector('.ll-alarmzeile')).toBeNull());
    expect(await e.findByText(/von mir gesehen/)).toBeInTheDocument();
    expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen');
    expect(zeichen()).toHaveAttribute('data-stand', 'offen');
    daten = [];
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.wetter(7) }));
    await waitFor(() => expect(within(blatt()!).getByText('Kein Alarm.')).toBeInTheDocument());
  });

  it('wer nicht übernehmen kann, liest, wodurch der Alarm endet', async () => {
    alarme = [alarm(1), { ...alarm(2), takeover_references: [], ends_when_seen: true }];
    einsatz = { ...einsatz, meine_rechte: rechteFuer('beobachter') };
    await renderRahmen();
    await openBlatt();
    expect(
      (await eintrag(/#10/)).getByText('endet, sobald der Auftrag nicht mehr überfällig ist'),
    ).toBeInTheDocument();
    expect((await eintrag(/#20/)).getByText('endet mit „Gesehen“')).toBeInTheDocument();
  });

  it('wer es hat, ist nicht abrufbar: gefüllt, und es steht da; der letzte Stand heißt „zuletzt“', async () => {
    alarme = [alarm(1)];
    uebernahmen = [uebernahme()];
    let isKaputt = true;
    server.use(
      http.get('/api/incidents/7/takeovers', () =>
        isKaputt
          ? HttpResponse.json({ error: 'x' }, { status: 500 })
          : HttpResponse.json(uebernahmen),
      ),
    );
    const { client } = await renderRahmen();
    await waitFor(() =>
      expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen, nicht abrufbar, wer es hat'),
    );
    expect(zeichen()).toHaveAttribute('data-stand', 'offen');
    const zeile = document.querySelector('.ll-alarmzeile')!;
    expect(zeile).toHaveAttribute('data-stand', 'offen');
    expect(zeile).toHaveTextContent('nicht abrufbar, wer es hat');
    await openBlatt();
    const e = await eintrag(/#10/);
    expect(e.getByText('nicht abrufbar, wer es hat')).toBeInTheDocument();
    const laden = () => act(() => client.refetchQueries({ queryKey: einsatzKeys.uebernahmen(7) }));
    isKaputt = false;
    await laden();
    expect(await e.findByText(`S3 übernommen ${gezeigt(-2)}`)).toBeInTheDocument();
    isKaputt = true;
    await laden();
    expect(
      await e.findByText(`nicht abrufbar, wer es hat, zuletzt S3 übernommen ${gezeigt(-2)}`),
    ).toBeInTheDocument();
    expect(zeichen()).toHaveAttribute('data-stand', 'offen');
  });

  it('ist nicht bekannt, ob ein Unwetter gilt, steht nirgends Ruhe, und es heißt so', async () => {
    let isBekannt = false;
    const um = (ms: number) => new Date(Date.now() + ms).toISOString();
    server.use(
      http.get('/api/incidents/7/weather', () =>
        HttpResponse.json({
          ort: { name: 'Hann. Münden' },
          warnungen: isBekannt
            ? { zustand: 'ok', abgerufen_at: um(-60_000), daten: [] }
            : { zustand: 'ausfall' },
          vorhersage: { zustand: 'ausfall' },
        }),
      ),
    );
    const { client } = await renderRahmen();
    await waitFor(() =>
      expect(zeichen()).toHaveAccessibleName('Alarme, Unwetterwarnungen nicht abrufbar'),
    );
    expect(zeichen()).toHaveTextContent('?');
    expect(zeichen()).toHaveAttribute('data-stand', 'unbekannt');
    const b = await openBlatt();
    expect(b.queryByText('Kein Alarm.')).toBeNull();
    expect(b.getByText('Unwetterwarnungen nicht abrufbar')).toBeInTheDocument();
    // Die Zahl der anderen steht da, aber ohne Gewähr.
    alarme = [alarm(1)];
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.alarme(7) }));
    await waitFor(() =>
      expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen, Unwetterwarnungen nicht abrufbar'),
    );
    expect(zeichen()).toHaveTextContent(/1\s?\?$/);
    expect(document.querySelector('.ll-alarmzeile')).not.toHaveTextContent('nicht aktuell');
    alarme = [];
    isBekannt = true;
    await userEvent.click(b.getByRole('button', { name: 'Erneut abrufen' }));
    expect(await b.findByText('Kein Alarm.')).toBeInTheDocument();
    expect(zeichen()).toHaveAccessibleName('Alarme, keiner offen');
  });

  it('ohne Internet steht kein „?“ an der Zahl, aber das Blatt sagt es (LLH-2680)', async () => {
    const um = (ms: number) => new Date(Date.now() + ms).toISOString();
    // Auch eine gemerkte Warnung zählt dann nicht: Ihr Ende käme nie an.
    speichereGedaechtnis(31, 7, {
      'extrem|ORKANBÖEN': {
        stufe: 'extrem',
        gesehenAt: Date.now(),
        gerufenUm: Date.now() - 60_000,
        warnungen: [{ ereignis: 'ORKANBÖEN', beginn: um(-60_000), ende: um(3_600_000) }],
      },
    });
    server.use(
      http.get('/api/incidents/7/weather', () =>
        HttpResponse.json({
          warnungen: { zustand: 'abgeschaltet' },
          vorhersage: { zustand: 'abgeschaltet' },
          aktuell: { zustand: 'abgeschaltet' },
        }),
      ),
    );
    const { client } = await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, keiner offen'));
    expect(zeichen()).not.toHaveTextContent('?');
    const b = await openBlatt();
    expect(b.getByText('Kein Alarm.')).toBeInTheDocument();
    expect(b.getByText('Unwetterwarnungen: hier nicht verfügbar.')).toBeInTheDocument();
    expect(b.queryByRole('button', { name: 'Erneut abrufen' })).toBeNull();
    // Mit anderen Alarmen steht ihre Zahl ohne Fragezeichen.
    alarme = [alarm(1)];
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.alarme(7) }));
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen'));
    expect(zeichen()).not.toHaveTextContent('?');
  });

  it('ein gemerktes Unwetter bleibt nach dem Neuladen offen, wenn die Quelle ausfällt', async () => {
    const um = (ms: number) => new Date(Date.now() + ms).toISOString();
    speichereGedaechtnis(31, 7, {
      'extrem|ORKANBÖEN': {
        stufe: 'extrem',
        gesehenAt: Date.now(),
        gerufenUm: Date.now() - 60_000,
        warnungen: [
          {
            ereignis: 'ORKANBÖEN',
            beginn: um(-60_000),
            ende: um(3_600_000),
          },
        ],
      },
    });
    server.use(
      http.get('/api/incidents/7/weather', () =>
        HttpResponse.json({
          ort: { name: 'Hann. Münden' },
          warnungen: { zustand: 'ausfall' },
          vorhersage: { zustand: 'ausfall' },
        }),
      ),
    );
    await renderRahmen();
    await waitFor(() =>
      expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen, Unwetterwarnungen nicht abrufbar'),
    );
    expect(document.querySelector('.ll-alarmzeile')).toHaveTextContent(/Orkanböen.*nicht aktuell/);
    await openBlatt();
    expect(await eintrag(/Orkanböen.*nicht aktuell/)).toBeTruthy();
  });

  it('solange der Warnstand lädt, sagen es Name und Blatt, ein „?“ steht noch nicht da', async () => {
    alarme = [alarm(1)];
    uebernahmen = [uebernahme()];
    server.use(http.get('/api/incidents/7/weather', () => new Promise<never>(() => {})));
    await renderRahmen();
    await waitFor(() =>
      expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen, übernommen, lädt noch'),
    );
    expect(zeichen()).toHaveTextContent(/1$/);
    const b = await openBlatt();
    expect(b.getByText(/^Weitere Alarme:/)).toHaveTextContent('Weitere Alarme: lädt');
  });

  it('eine alte Liste mit Alarmen sagt auch sichtbar „nicht aktuell“, im Kopf und in der Zeile', async () => {
    alarme = [alarm(1)];
    verlauf = [benachrichtigung({ id: 3, stufe: 'hinweis', bezug_id: 30, titel: 'Neuer Auftrag' })];
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveTextContent(/1$/));
    const eingaenge = await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' });
    act(() => setzeLiveStatusFuerTest('lost'));
    expect(zeichen()).toHaveTextContent(/1\s?\?$/);
    expect(document.querySelector('.ll-alarmzeile')).toHaveTextContent('nicht aktuell');
    expect(eingaenge).toHaveTextContent(/1\s?\?$/);
    expect(eingaenge).toHaveAccessibleName('Eingänge, 1 ungelesen, Stand nicht aktuell');
  });

  it.each([
    ['ohne Netz', () => setzeOnline(false), () => setzeOnline(true)],
    [
      'bei unterbrochenem Live-Strom',
      () => setzeLiveStatusFuerTest('lost'),
      () => setzeLiveStatusFuerTest('open'),
    ],
  ])('%s heißt es nie „Keine neuen Eingänge.“', async (_, trenne, verbinde) => {
    await renderRahmen();
    const b = await openBlatt();
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
    act(trenne);
    expect(b.queryByText('Keine neuen Eingänge.')).toBeNull();
    expect(b.queryByText('Kein Alarm.')).toBeNull();
    const eingaenge = screen.getByRole('button', { name: /^Eingänge/ });
    expect(eingaenge).toHaveAccessibleName('Eingänge, Stand nicht aktuell');
    expect(eingaenge).toHaveTextContent('?');
    act(verbinde);
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
  });

  it('„Noch dran“ und „Abgeben“ sind am Spiegel gesperrt und fehlen ohne Schreibrecht', async () => {
    alarme = [alarm(1)];
    uebernahmen = [uebernahme({ mine: true, role: 'S1' })];
    einsatz = {
      ...einsatz,
      spiegel: {
        gegenstelle: 'ELW 1 Musterstadt',
        letzter_abgleich_at: zeit(0),
        beendet: false,
        antraege_ausstehend: 0,
        antraege_abgelehnt: 0,
        bruchstelle: 0,
      },
    };
    server.use(http.get('/api/incidents/7/requests', () => HttpResponse.json([])));
    const { unmount } = await renderRahmen();
    await openBlatt();
    let e = await eintrag(/#10/);
    expect(await e.findByText(/Noch dran, Abgeben: Spiegel von ELW 1/)).toBeInTheDocument();
    expect(e.queryByRole('button', { name: 'Abgeben' })).toBeNull();
    unmount();
    einsatz = { ...einsatz, spiegel: null, meine_rechte: rechteFuer('beobachter') };
    await renderRahmen();
    await openBlatt();
    e = await eintrag(/#10/);
    expect(await e.findByText(/S1 übernommen/)).toBeInTheDocument();
    expect(e.queryByText(/Noch dran/)).toBeNull();
    expect(e.queryByRole('button', { name: 'Abgeben' })).toBeNull();
  });

  it('rückt etwas nach, nimmt das Blatt 400 ms nichts an', async () => {
    alarme = [alarm(1), alarm(2)];
    await renderRahmen();
    await openBlatt();
    const erster = await eintrag(/#10/);
    const zweiter = await eintrag(/#20/);
    const uhr = vi.spyOn(performance, 'now');
    const start = performance.now() + 10_000;
    uhr.mockReturnValue(start);
    setzeUngewoehnlichSperre(400);
    try {
      await userEvent.click(erster.getByRole('button', { name: 'Gesehen' }));
      await waitFor(() => expect(erster.queryByRole('button', { name: 'Gesehen' })).toBeNull());
      uhr.mockReturnValue(start + 399);
      await userEvent.click(zweiter.getByRole('button', { name: 'Gesehen' }));
      expect(zweiter.getByRole('button', { name: 'Gesehen' })).toBeInTheDocument();
      uhr.mockReturnValue(start + 401);
      await userEvent.click(zweiter.getByRole('button', { name: 'Gesehen' }));
      await waitFor(() => expect(quittiert).toEqual([1, 2]));
    } finally {
      uhr.mockRestore();
    }
  });

  it.each([
    ['„nicht aktuell“ kommt dazu', () => setzeLiveStatusFuerTest('lost'), 'nicht aktuell'],
    [
      '„nicht abrufbar, wer es hat“ kommt dazu',
      () => {
        server.use(
          http.get('/api/incidents/7/takeovers', () =>
            HttpResponse.json({ error: 'x' }, { status: 500 }),
          ),
        );
        window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen'));
      },
      'nicht abrufbar, wer es hat',
    ],
  ])('%s und rückt die Tasten: 400 ms nimmt das Blatt nichts an', async (_, stoere, text) => {
    alarme = [alarm(1)];
    await renderRahmen();
    const b = await openBlatt();
    const erster = await eintrag(/#10/);
    const uhr = vi.spyOn(performance, 'now');
    const start = performance.now() + 10_000;
    uhr.mockReturnValue(start);
    setzeUngewoehnlichSperre(400);
    try {
      act(stoere);
      await b.findAllByText(new RegExp(text));
      uhr.mockReturnValue(start + 399);
      await userEvent.click(erster.getByRole('button', { name: 'Gesehen' }));
      expect(erster.getByRole('button', { name: 'Gesehen' })).toBeInTheDocument();
      uhr.mockReturnValue(start + 401);
      await userEvent.click(erster.getByRole('button', { name: 'Gesehen' }));
      await waitFor(() => expect(quittiert).toEqual([1]));
    } finally {
      uhr.mockRestore();
    }
  });

  it('ein eben geöffnetes Blatt nimmt den ersten Druck an', async () => {
    alarme = [alarm(1)];
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen'));
    const uhr = vi.spyOn(performance, 'now');
    uhr.mockReturnValue(performance.now() + 10_000);
    setzeUngewoehnlichSperre(400);
    try {
      await openBlatt();
      await userEvent.click((await eintrag(/#10/)).getByRole('button', { name: 'Gesehen' }));
      await waitFor(() => expect(quittiert).toEqual([1]));
    } finally {
      uhr.mockRestore();
    }
  });

  it('sechs gleiche Alarme stehen in einer Zeile mit Zahl, gesehen wird einzeln', async () => {
    alarme = [
      ...[1, 2, 3, 4, 5, 6].map((id) => alarm(id)),
      alarm(9, { titel: 'Sofortmeldung', bezug_typ: 'meldung', detail: 'Meldung #90' }),
    ];
    await renderRahmen();
    const b = await openBlatt();
    const klappe = (await b.findByText('Auftrag überfällig')).closest('details')!;
    expect(klappe.querySelector('summary')).toHaveTextContent('Auftrag überfällig 6');
    expect(klappe).not.toHaveAttribute('open');
    expect(within(klappe).getAllByRole('button', { name: 'Gesehen', hidden: true })).toHaveLength(
      6,
    );
    // Die gefüllte Taste ist sichtbar, nicht zugeklappt.
    expect(blatt()!.querySelector('.ll-taste-haupt')!.closest('details')).toBeNull();
  });

  it('die Gruppe sagt, wie viele jemand hat, und bleibt offen, auch wenn sie kleiner wird', async () => {
    const nachreichen = () =>
      act(() => void window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen')));
    alarme = [1, 2, 3, 4, 5, 6].map((id) => alarm(id));
    uebernahmen = [uebernahme(), uebernahme({ id: 6, reference_id: 20 })];
    await renderRahmen();
    const b = await openBlatt();
    const klappe = (await b.findByText('Auftrag überfällig')).closest('details')!;
    await waitFor(() =>
      expect(klappe.querySelector('summary')).toHaveTextContent(
        'Auftrag überfällig 6, 2 übernommen',
      ),
    );
    await userEvent.click(klappe.querySelector('summary')!);
    expect(klappe).toHaveAttribute('open');
    const taste = (await eintrag(/#30/)).getByRole('button', { name: 'Gesehen' });
    alarme = alarme.slice(1);
    nachreichen();
    await waitFor(() => expect(within(klappe).queryByText(/#10/)).toBeNull());
    expect(taste).toBeInTheDocument();
    expect(klappe).toBeInTheDocument();
    expect(klappe).toHaveAttribute('open');
  });

  it('fünf einzelne klappen nicht zu, wenn ein sechster dazukommt', async () => {
    alarme = [1, 2, 3, 4, 5].map((id) => alarm(id));
    await renderRahmen();
    await openBlatt();
    const taste = (await eintrag(/#30/)).getByRole('button', { name: 'Gesehen' });
    alarme = [...alarme, alarm(6)];
    act(() => void window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen')));
    await eintrag(/#60/);
    expect(taste).toBeInTheDocument();
    expect(taste.closest('details')).toBeNull();
  });

  it('kommt ein Alarm dazu, bleiben die Tasten am Ort', async () => {
    alarme = [alarm(2)];
    await renderRahmen();
    const b = await openBlatt();
    await eintrag(/#20/);
    alarme = [alarm(1), alarm(2)];
    act(() => void window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen')));
    await waitFor(() => expect(b.getAllByRole('listitem')).toHaveLength(2));
    expect(b.getAllByRole('listitem')[0]).toHaveTextContent('#20');
  });

  it('nicht abrufbar heißt es so, mit „Erneut abrufen“, nie „Kein Alarm“', async () => {
    let status = 500;
    server.use(
      http.get('/api/incidents/7/alarms', () =>
        status === 500
          ? HttpResponse.json({ error: 'x' }, { status })
          : HttpResponse.json({ entries: [], total: 0, unseen: 0 }),
      ),
    );
    await renderRahmen();
    const b = await openBlatt();
    expect(await b.findByText('Alarme nicht abrufbar')).toBeInTheDocument();
    expect(b.queryByText(/Kein Alarm/)).toBeNull();
    status = 200;
    await userEvent.click(b.getByRole('button', { name: 'Erneut abrufen' }));
    expect(await b.findByText('Kein Alarm.')).toBeInTheDocument();
    expect(b.getByText('Keine neuen Eingänge.')).toBeInTheDocument();
  });

  it('Neu und Früher: ein offener Alarm steht nicht doppelt, „Eingänge gelesen“ lässt ihn stehen', async () => {
    alarme = [alarm(1)];
    verlauf = [
      alarme[0].notification,
      benachrichtigung({ id: 3, stufe: 'hinweis', bezug_id: 30, titel: 'Neuer Auftrag' }),
      benachrichtigung({
        id: 2,
        stufe: 'hinweis',
        bezug_id: 40,
        titel: 'Neuer Befehl',
        quittiert_at: zeit(-3),
      }),
    ];
    await renderRahmen();
    const b = await openBlatt();
    const neu = await b.findByRole('list', { name: 'Neu' });
    expect(within(neu).getAllByRole('listitem')).toHaveLength(1);
    expect(b.getByText('Früher').closest('details')).toHaveTextContent('Neuer Befehl');
    expect(b.getByText('offene Alarme bleiben')).toBeInTheDocument();
    await userEvent.click(b.getByRole('button', { name: 'Eingänge gelesen' }));
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
    expect(b.queryByRole('button', { name: 'Eingänge gelesen' })).toBeNull();
    expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen');
  });

  it('ein ungelesener Hinweis bleibt unter „Neu“, auch wenn dieselbe Sache als Alarm offen ist', async () => {
    alarme = [alarm(1)];
    verlauf = [
      alarme[0].notification,
      benachrichtigung({ id: 3, stufe: 'hinweis', bezug_id: 10, titel: 'Neuer Auftrag' }),
    ];
    await renderRahmen();
    await screen.findByRole('button', { name: 'Eingänge, 1 ungelesen' });
    const b = await openBlatt();
    const neu = await b.findByRole('list', { name: 'Neu' });
    expect(within(neu).getAllByRole('listitem')).toHaveLength(1);
    expect(neu).toHaveTextContent('Neuer Auftrag');
    await userEvent.click(b.getByRole('button', { name: 'Eingänge gelesen' }));
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Eingänge, keine ungelesen' })).toBeInTheDocument();
    expect(zeichen()).toHaveAccessibleName('Alarme, 1 offen');
  });

  it('ein nie gesehener Alarm, der vorbei ist, sagt es und geht mit „Eingänge gelesen“', async () => {
    verlauf = [
      benachrichtigung({ id: 4, bezug_typ: 'person', bezug_id: 9, titel: 'Vermisstenmeldung' }),
    ];
    verlauf[0].erledigt_at = zeit(-1);
    await renderRahmen();
    const b = await openBlatt();
    const neu = await b.findByRole('list', { name: 'Neu' });
    expect(neu).toHaveTextContent('Alarm vorbei: Vermisstenmeldung');
    await userEvent.click(b.getByRole('button', { name: 'Eingänge gelesen' }));
    await waitFor(() => expect(quittiert).toEqual([4]));
    // Wie das Quittier-Ereignis des Servers.
    act(() => void window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen')));
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
    expect(b.getByText('Früher').closest('details')).toHaveTextContent('Vermisstenmeldung');
  });

  it('ein Eingang aus einem anderen Einsatz zeigt, wann er kam, nicht wann die Seite lud', async () => {
    server.use(
      http.get('/api/notifications', () =>
        HttpResponse.json([
          benachrichtigung({
            id: 9,
            einsatz_id: 8,
            art: 'einsatz_neu',
            stufe: 'hinweis',
            bezug_typ: 'einsatz',
            bezug_id: 8,
            titel: 'Neuer Einsatz',
            detail: 'Übung Süd',
            erstellt_at: zeit(-6),
          }),
        ]),
      ),
    );
    await renderRahmen();
    const b = await openBlatt();
    const link = await b.findByRole('link', { name: /Neuer Einsatz/ });
    expect(link.querySelector('.ll-punkt-zahl')).toHaveTextContent(gezeigt(-6));
  });

  it('„Aufgenommen in …“ kommt mit dem Verlauf und als Hinweis der Organisation: ein Eingang, nicht zwei', async () => {
    const aufnahme = benachrichtigung({
      id: 3,
      art: 'einsatz_aufnahme',
      stufe: 'hinweis',
      bezug_typ: 'einsatz',
      bezug_id: 7,
      titel: 'Aufgenommen in Starkregen Nord 12',
    });
    verlauf = [aufnahme];
    // Den anderen Einsatz führt nur die Organisation; er steht zuletzt an und zeigt, dass beide da sind.
    const anderer = benachrichtigung({
      id: 9,
      einsatz_id: 8,
      art: 'einsatz_neu',
      stufe: 'hinweis',
      bezug_typ: 'einsatz',
      bezug_id: 8,
      titel: 'Neuer Einsatz',
    });
    server.use(http.get('/api/notifications', () => HttpResponse.json([aufnahme, anderer])));
    await renderRahmen();
    const b = await openBlatt();
    await b.findByRole('link', { name: /Neuer Einsatz/ });
    await b.findByRole('link', { name: /Aufgenommen in Starkregen Nord 12/ });
    expect(within(b.getByRole('list', { name: 'Neu' })).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Eingänge, 2 ungelesen' })).toBeInTheDocument();
    await userEvent.click(b.getByRole('button', { name: 'Eingänge gelesen' }));
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
  });

  it('„Eingänge gelesen“ quittiert „Aufgenommen in …“ einzeln, sonst steht es in anderen Fenstern weiter', async () => {
    // „Alle gelesen“ meldet der Server mit einem Ereignis nur für den jüngsten Eingang (id 5). Die
    // Alarmzone eines anderen Fensters nimmt einen Hinweis der Organisation nur einzeln weg.
    const aufnahme = benachrichtigung({
      id: 3,
      art: 'einsatz_aufnahme',
      stufe: 'hinweis',
      bezug_typ: 'einsatz',
      bezug_id: 7,
      titel: 'Aufgenommen in Starkregen Nord 12',
    });
    verlauf = [
      aufnahme,
      benachrichtigung({ id: 5, stufe: 'hinweis', bezug_id: 10, titel: 'Neuer Auftrag' }),
    ];
    const anfragen: string[] = [];
    server.use(
      http.get('/api/notifications', () => HttpResponse.json([aufnahme])),
      http.post('/api/notifications/:id/acknowledge', ({ params }) => {
        anfragen.push(`einzeln ${params.id}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/incidents/7/notifications/read', () => {
        anfragen.push('alle');
        verlauf = verlauf.map((n) => ({ ...n, quittiert_at: zeit(0) }));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await renderRahmen();
    const b = await openBlatt();
    await b.findByRole('link', { name: /Aufgenommen in Starkregen Nord 12/ });
    await userEvent.click(b.getByRole('button', { name: 'Eingänge gelesen' }));
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
    await waitFor(() => expect(anfragen).toEqual(['einzeln 3', 'alle']));
  });

  it('„Eingänge gelesen“ sagt es, wenn „Aufgenommen in …“ nicht angenommen wird, und geht noch einmal', async () => {
    const aufnahme = benachrichtigung({
      id: 3,
      art: 'einsatz_aufnahme',
      stufe: 'hinweis',
      bezug_typ: 'einsatz',
      bezug_id: 7,
      titel: 'Aufgenommen in Starkregen Nord 12',
    });
    verlauf = [aufnahme];
    let isAbgelehnt = true;
    server.use(
      http.get('/api/notifications', () => HttpResponse.json([aufnahme])),
      http.post('/api/notifications/:id/acknowledge', () =>
        isAbgelehnt
          ? HttpResponse.json({ error: 'Nicht erlaubt' }, { status: 403 })
          : new HttpResponse(null, { status: 204 }),
      ),
      http.post('/api/incidents/7/notifications/read', () => {
        verlauf = verlauf.map((n) => ({ ...n, quittiert_at: zeit(0) }));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await renderRahmen();
    const b = await openBlatt();
    await b.findByRole('link', { name: /Aufgenommen in Starkregen Nord 12/ });
    await userEvent.click(b.getByRole('button', { name: 'Eingänge gelesen' }));
    expect(await b.findByRole('alert')).toHaveTextContent('Nicht gespeichert, bitte noch einmal.');
    isAbgelehnt = false;
    await userEvent.click(b.getByRole('button', { name: 'Eingänge gelesen' }));
    expect(await b.findByText('Keine neuen Eingänge.')).toBeInTheDocument();
    expect(b.queryByRole('alert')).toBeNull();
  });

  it('ein Eingang führt zu seiner Sache und ist gelesen', async () => {
    verlauf = [
      benachrichtigung({
        id: 3,
        stufe: 'hinweis',
        art: 'lagebericht',
        titel: 'Neuer Lagebericht',
        pfad: '/einsaetze/7/lageberichte/4',
      }),
    ];
    await renderRahmen();
    const b = await openBlatt();
    await userEvent.click(await b.findByRole('link', { name: /Neuer Lagebericht/ }));
    expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/7/lageberichte/4');
    expect(blatt()).toBeNull();
    await waitFor(() => expect(quittiert).toEqual([3]));
  });

  it('Ton: prüfen, stumm, wieder an; Browserhinweise, Stumm je Art und Einstellungen', async () => {
    await renderRahmen();
    const b = await openBlatt();
    expect(await b.findByText('Ton an')).toBeInTheDocument();
    await userEvent.click(b.getByRole('button', { name: 'Ton prüfen' }));
    await waitFor(() => expect(spieleAlarmTon).toHaveBeenCalledWith('alarm'));
    await userEvent.click(b.getByRole('button', { name: 'Stumm schalten' }));
    // Oben und bei der Taste.
    expect(await b.findAllByText('Ton stumm')).toHaveLength(2);
    expect(b.queryByRole('button', { name: 'Ton prüfen' })).toBeNull();
    await userEvent.click(b.getByRole('button', { name: 'Ton einschalten' }));
    expect(await b.findByText('Ton an')).toBeInTheDocument();
    expect(b.getByText('Browserhinweise nicht verfügbar')).toBeInTheDocument();
    expect(b.getByRole('link', { name: 'Einstellen, was sich meldet' })).toHaveAttribute(
      'href',
      '/benachrichtigungen',
    );
    setzeStumm('meldung', false);
    fireEvent.click(b.getByText('Stumm auf diesem Gerät'));
    const schalter = b.getByRole('switch', { name: /^Neue Meldung/ });
    expect(schalter).not.toBeChecked();
    await userEvent.click(schalter);
    expect(schalter).toBeChecked();
    expect(istStumm('meldung')).toBe(true);
  });

  it('die Meldung des Betriebssystems für mehrere Eingänge öffnet das Blatt', async () => {
    await renderRahmen();
    act(() => oeffneEingaenge(7));
    expect(blatt()).toBeInTheDocument();
    // Ein zweites Mal klappt es nicht zu.
    act(() => oeffneEingaenge(7));
    expect(blatt()).toBeInTheDocument();
  });
});

describe('Alarmzeile unter dem Kopf', () => {
  const zeile = () => document.querySelector<HTMLElement>('.ll-alarmzeile');
  const taste = (name: string) => within(zeile()!).getByRole('button', { name });
  const nachreichen = () =>
    act(() => void window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen')));

  it('zeigt den ältesten ungesehenen, im Kopf bleiben beide gezählt', async () => {
    alarme = [alarm(1, { quittiert_at: zeit(-1) }), alarm(2), alarm(3)];
    await renderRahmen();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `Auftrag überfällig: Auftrag #20, seit ${gezeigt(-8)}`,
    );
    expect(zeile()).toHaveTextContent('und 1 weiterer');
    expect(zeichen()).toHaveAccessibleName('Alarme, 3 offen');
    // Rot bedient nie, und keine Taste ist hier die eine gefüllte.
    expect(zeile()!.querySelector('.ll-taste-haupt')).toBeNull();
  });

  it('„Gesehen“ holt den nächsten; danach ist die Zeile weg, der Alarm bleibt gefüllt', async () => {
    alarme = [alarm(1), alarm(2)];
    await renderRahmen();
    await waitFor(() => expect(zeile()).toHaveTextContent('#10'));
    await userEvent.click(taste('Gesehen'));
    await waitFor(() => expect(zeile()).toHaveTextContent('#20'));
    expect(zeile()).not.toHaveTextContent('weiterer');
    await userEvent.click(taste('Gesehen'));
    await waitFor(() => expect(zeile()).toBeNull());
    expect(zeichen()).toHaveFocus();
    expect(zeichen()).toHaveAccessibleName('Alarme, 2 offen');
    expect(zeichen()).toHaveAttribute('data-stand', 'offen');
    expect(quittiert).toEqual([1, 2]);
  });

  it('nach „Gesehen“ nimmt die nachgerückte Taste 400 ms nichts an', async () => {
    alarme = [alarm(1), alarm(2)];
    await renderRahmen();
    await waitFor(() => expect(zeile()).toHaveTextContent('#10'));
    const uhr = vi.spyOn(performance, 'now');
    const start = performance.now() + 10_000;
    uhr.mockReturnValue(start);
    setzeUngewoehnlichSperre(400);
    try {
      await userEvent.click(taste('Gesehen'));
      await waitFor(() => expect(zeile()).toHaveTextContent('#20'));
      uhr.mockReturnValue(start + 399);
      await userEvent.click(taste('Gesehen'));
      await userEvent.click(taste('Öffnen'));
      expect(zeile()).toHaveTextContent('#20');
      expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/7/etb');
      uhr.mockReturnValue(start + 401);
      await userEvent.click(taste('Gesehen'));
      await waitFor(() => expect(zeile()).toBeNull());
    } finally {
      uhr.mockRestore();
    }
  });

  it('kommt ein älterer dazu, bleibt der gezeigte stehen', async () => {
    alarme = [alarm(2)];
    await renderRahmen();
    await waitFor(() => expect(zeile()).toHaveTextContent('#20'));
    const gesehen = taste('Gesehen');
    alarme = [alarm(1), alarm(2)];
    nachreichen();
    await waitFor(() => expect(zeile()).toHaveTextContent('und 1 weiterer'));
    expect(zeile()).toHaveTextContent('#20');
    expect(taste('Gesehen')).toBe(gesehen);
  });

  it('hat ihn jemand übernommen, stehen Stelle und Zeit da; einer ohne Bearbeiter geht vor', async () => {
    alarme = [alarm(1)];
    uebernahmen = [uebernahme()];
    await renderRahmen();
    await waitFor(() => expect(zeile()).toHaveTextContent(`S3 übernommen ${gezeigt(-2)}`));
    expect(zeile()).toHaveAttribute('data-stand', 'uebernommen');
    alarme = [alarm(1), alarm(2)];
    nachreichen();
    await waitFor(() => expect(zeile()).toHaveTextContent('#20'));
    expect(zeile()).toHaveAttribute('data-stand', 'offen');
  });

  it('„Öffnen“ führt zur Sache und gilt als gesehen', async () => {
    alarme = [alarm(1)];
    await renderRahmen();
    await waitFor(() => expect(zeile()).toHaveTextContent('#10'));
    await userEvent.click(taste('Öffnen'));
    expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/7/auftraege/10');
    await waitFor(() => expect(zeile()).toBeNull());
    expect(quittiert).toEqual([1]);
  });

  it.each(['komfortabel', 'handschuh'])(
    'am Handy (%s) ist sie ein Druck, er zeigt die Alarme im Platz mit „Öffnen“ und „Gesehen“',
    async (dichte) => {
      localStorage.setItem('lifeline-hub.dichte', dichte);
      alarme = [alarm(1)];
      await renderRahmen(390);
      await waitFor(() => expect(zeile()).toHaveTextContent('#10'));
      expect(within(zeile()!).getAllByRole('button')).toHaveLength(1);
      expect(within(zeile()!).queryByRole('button', { name: 'Gesehen' })).toBeNull();
      await userEvent.click(within(zeile()!).getByRole('button'));
      await waitFor(() => expect(blatt()).toBeInTheDocument());
      expect(screen.getByTestId('ort')).not.toHaveTextContent('/auftraege/10');
      expect(quittiert).toEqual([]);
      expect(within(blatt()!).getByRole('button', { name: 'Gesehen' })).toBeInTheDocument();
    },
  );

  it('nicht abrufbar steht hier, nie Ruhe', async () => {
    let isKaputt = true;
    server.use(
      http.get('/api/incidents/7/alarms', () =>
        isKaputt
          ? HttpResponse.json({ error: 'x' }, { status: 500 })
          : HttpResponse.json({ entries: [], total: 0, unseen: 0 }),
      ),
    );
    await renderRahmen();
    await waitFor(() => expect(zeile()).toHaveTextContent('Alarme nicht abrufbar'));
    isKaputt = false;
    await userEvent.click(taste('Erneut abrufen'));
    await waitFor(() => expect(zeile()).toBeNull());
    expect(zeichen()).toHaveAccessibleName('Alarme, keiner offen');
  });

  it('ohne Alarm ist sie nicht da', async () => {
    await renderRahmen();
    await waitFor(() => expect(zeichen()).toHaveAccessibleName('Alarme, keiner offen'));
    expect(zeile()).toBeNull();
  });
});

/**
 * Der Inhalt einer Meldung bei schlechtem Netz (LLH-2686): Was nach der Frist kommt, steht ohne
 * Neuladen in Zeile und Blatt; was einmal kam, steht auch ohne Netz bereit. Je Benachrichtigung
 * ein Abruf, auch wenn Zeile, Blatt und Zentrale ihn alle zeigen.
 */
describe('Inhalt einer Meldung bei schlechtem Netz (LLH-2686)', () => {
  const sofort = (id: number, meldung: number) =>
    alarm(id, {
      art: 'sofortmeldung',
      titel: 'Sofortmeldung eingegangen',
      bezug_typ: 'meldung',
      bezug_id: meldung,
      detail: `Meldung #${meldung}`,
      pfad: `/einsaetze/7/meldungen?meldung=${meldung}`,
    });

  function meldungen(text: Record<number, string>, opts: { verzoegerung?: number } = {}) {
    const abrufe: number[] = [];
    let ohneNetz = false;
    server.use(
      http.get('/api/incidents/7/reports/:id', async ({ params }) => {
        const id = Number(params.id);
        if (ohneNetz) return HttpResponse.error();
        abrufe.push(id);
        if (opts.verzoegerung) await delay(opts.verzoegerung);
        return HttpResponse.json({ id, absender: 'RTW 2', inhalt: text[id] });
      }),
      // Die offene Liste, aus der die Zentrale beim Laden nachreicht.
      http.get('/api/notifications', () => HttpResponse.json(alarme.map((a) => a.notification))),
    );
    return { abrufe, netzWeg: () => (ohneNetz = true) };
  }

  it('kommt der Text nach der Frist, ersetzt er die Nummer in Zeile und Blatt, ohne zweiten Abruf', async () => {
    alarme = [sofort(1, 22)];
    const { abrufe } = meldungen(
      { 22: 'Patient übergeben' },
      { verzoegerung: INHALT_FRIST_MS + 500 },
    );
    await renderRahmen();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sofortmeldung eingegangen: Meldung #22',
    );
    await waitFor(
      () =>
        expect(screen.getByRole('alert')).toHaveTextContent(
          'Sofortmeldung · RTW 2: Patient übergeben',
        ),
      { timeout: INHALT_FRIST_MS + 2000 },
    );
    await openBlatt();
    const e = await eintrag(/Patient übergeben/);
    expect(e.getByText(/Sofortmeldung · RTW 2/)).toBeInTheDocument();
    expect(abrufe).toEqual([22]);
  });

  it('ohne Netz nennt das Blatt den Inhalt, den das Laden geholt hat, auch wenn es nie offen war', async () => {
    alarme = [sofort(1, 20), sofort(2, 21)];
    const netz = meldungen({ 20: 'Wasser im Keller', 21: 'Zufahrt gesperrt' });
    await renderRahmen();
    await waitFor(() => expect([...netz.abrufe].sort()).toEqual([20, 21]));
    netz.netzWeg();
    act(() => setzeOnline(false));
    await openBlatt();
    expect(await eintrag(/Wasser im Keller/)).toBeTruthy();
    expect(await eintrag(/Zufahrt gesperrt/)).toBeTruthy();
    expect(within(blatt()!).queryByText(/Meldung #2[01]/)).toBeNull();
    expect([...netz.abrufe].sort()).toEqual([20, 21]);
  });
});

describe('Antwort auf ein Speichern hinter dem Blatt', () => {
  const GRUND = '/einsaetze/7/etb';
  let fertig: () => void;

  function Neu({ weiter }: { weiter?: () => void }) {
    const { verwerfen } = useAkteEntwurf();
    const save = () => void new Promise<void>((r) => (fertig = r)).then(() => verwerfen(weiter));
    return (
      <Akte titel="Einheit bilden" kopf={null} fuss={<Taste onClick={save}>Speichern</Taste>}>
        Angaben
      </Akte>
    );
  }
  /** Eine neue Seite, deren Akten an eigenen Adressen stehen. */
  function Kraefte({ weiter }: { weiter?: string }) {
    const { pathname } = useLocation();
    const platz = usePlatzAdresse(GRUND);
    const open = weiter ? () => platz.open(weiter) : undefined;
    return (
      <>
        <Ort />
        <Seite
          titel="Kräfte"
          form="tafel"
          inhalt={<Taste onClick={() => platz.open(`${GRUND}/1`)}>Neu</Taste>}
          platz={
            pathname === `${GRUND}/1` ? (
              <Neu key="neu" weiter={open} />
            ) : (
              pathname === `${GRUND}/2` && (
                <Akte key="2" titel="San-Zug 2" kopf={null} fuss={null} children={null} />
              )
            )
          }
          adresse={platz}
        />
      </>
    );
  }

  it.each([
    ['schließt', undefined, GRUND],
    ['öffnet die nächste', `${GRUND}/2`, `${GRUND}/2`],
  ])('%s die Akte, die Alarme bleiben, bis jemand drückt', async (_, weiter, ziel) => {
    alarme = [alarm(1)];
    await renderRahmen(1440, <Kraefte weiter={weiter} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Neu' }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await openBlatt();
    const gesehen = await within(blatt()!).findByRole('button', { name: 'Gesehen' });
    act(() => gesehen.focus());
    await act(async () => fertig());
    await waitFor(() => expect(screen.getByTestId('ort').textContent).toBe(ziel));
    expect(screen.queryByText('Angaben')).toBeNull();
    expect(blatt()).toBeInTheDocument();
    expect(gesehen).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(blatt()).toBeNull();
    expect(zeichen()).toHaveFocus();
  });
});
