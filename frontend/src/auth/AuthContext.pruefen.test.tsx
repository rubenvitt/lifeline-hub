/**
 * LFH-387: der AuthProvider prüft seinen Benutzer gegen den Server, wenn ein anderer Tab einen
 * Wechsel meldet, eine Schreibanfrage mit 412 abgelehnt wurde oder der Tab wieder sichtbar wird.
 *
 * Bewusst mit nacktem `render` statt `renderMitProviders`: der Test-Rahmen bringt selbst einen
 * AuthProvider mit, und zwei Provider prüften hier gleichzeitig.
 */
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lagebildAnlegen, lagebildLesen } from '../offline/lagebildSpeicher';
import type { BenutzerAnzeige, MeAntwort } from '../api/types';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { ERWARTETER_BENUTZER_HEADER, apiSend, setzeErwartetenBenutzer } from '../api/client';
import { AuthProvider, useAuth } from './AuthContext';
import { aktuelleSpeicherKennung, setzeSpeicherKennung } from './identitaet';
import type { AuthWechsel } from './authKanal';
import { merkeOffeneAbmeldung, vergissOffeneAbmeldung } from './abmeldungOffen';
import { sicherLesen } from '../lib/sichererSpeicher';
import { queueEinreihen, queueLaden, queueLeerenFuerTests } from '../offline/queue';
import { entwuerfeLeerenFuerTests, entwurfSpeichern } from '../etb/entwuerfe/entwurfStore';
import { rohLesen } from '../test/rohIdb';
import {
  BENUTZER_PRUEFEN,
  SITZUNG_ABGELAUFEN,
  sitzungsMeldungZuruecksetzen,
} from './sitzungsEvent';

const anna = {
  id: 1,
  anzeigename: 'Anna Admin',
  benutzername: 'anna',
  system_rolle: 'admin',
  org_rolle: 'keine',
  aktiv: true,
  erstellt_at: '2026-05-23 10:00:00',
};
const bruno = { ...anna, id: 2, anzeigename: 'Bruno Beispiel', benutzername: 'bruno' };

/** Wem die Sitzung auf dem Server gerade gehört; `null` = keine gültige Sitzung (401),
 *  `'netz'` = Server nicht erreichbar. */
let sitzung: typeof anna | null | 'netz';
let meAufrufe: number;
let logoutAufrufe: number;

beforeEach(() => {
  sitzung = anna;
  meAufrufe = 0;
  logoutAufrufe = 0;
  server.use(
    http.get('/api/auth/me', () => {
      meAufrufe++;
      if (sitzung === 'netz') return HttpResponse.error();
      if (sitzung === null) return HttpResponse.json({ error: 'x' }, { status: 401 });
      return HttpResponse.json(sitzung);
    }),
    http.post('/api/auth/logout', ({ request }) => {
      logoutAufrufe++;
      const erwartet = request.headers.get(ERWARTETER_BENUTZER_HEADER);
      if (sitzung !== null && sitzung !== 'netz' && erwartet && Number(erwartet) !== sitzung.id) {
        return HttpResponse.json({ error: 'fremd' }, { status: 412 });
      }
      sitzung = null;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/auth/login', () => {
      sitzung = anna;
      return HttpResponse.json(anna);
    }),
  );
});

afterEach(() => {
  sitzungsMeldungZuruecksetzen();
  setzeErwartetenBenutzer(null);
  setzeSpeicherKennung(undefined);
  vi.restoreAllMocks();
});

let ergebnisLogout: boolean | undefined;

function Sonde() {
  const { benutzer, laedt, konflikt, login, logout } = useAuth();
  // Die Knöpfe stehen auch während des Erstladens: die Anmeldeseite ist dann bedienbar.
  return (
    <div>
      <span data-testid="laedt">{laedt ? 'lädt' : 'fertig'}</span>
      <span data-testid="name">{benutzer ? benutzer.anzeigename : 'anonym'}</span>
      <span data-testid="konflikt">
        {konflikt ? `${konflikt.bisher.anzeigename}→${konflikt.jetzt.anzeigename}` : '—'}
      </span>
      <button onClick={() => void login('anna', 'pw')}>login</button>
      <button onClick={() => void logout().then((ab) => (ergebnisLogout = ab))}>logout</button>
    </div>
  );
}

function rendere() {
  // Der Provider hält das Lagebild (LFH-723) am QueryClient — ohne ihn kein AuthProvider.
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Sonde />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

async function starte(erwartet = 'Anna Admin') {
  rendere();
  await waitFor(() => expect(screen.getByTestId('laedt')).toHaveTextContent('fertig'));
  expect(screen.getByTestId('name')).toHaveTextContent(erwartet);
}

/** Eine `/me`-Antwort, die erst auf Freigabe herausgeht. */
function gehaltenesMe() {
  let freigeben: () => void = () => {};
  const gesperrt = new Promise<void>((r) => (freigeben = r));
  return { gesperrt, freigeben: () => freigeben() };
}

const pruefenAnstossen = () => act(() => void window.dispatchEvent(new Event(BENUTZER_PRUEFEN)));

/** Schreibt über den echten Client und liefert den mitgeschickten erwarteten Benutzer. */
async function kopfBeimSchreiben(): Promise<string | null> {
  let kopf: string | null = null;
  server.use(
    http.post('/api/sonde', ({ request }) => {
      kopf = request.headers.get(ERWARTETER_BENUTZER_HEADER);
      return HttpResponse.json({});
    }),
  );
  await apiSend('/api/sonde', 'POST', {});
  return kopf;
}

describe('AuthProvider prüft den Benutzer (LFH-387)', () => {
  it('setzt nach dem Erstladen den erwarteten Benutzer für Schreibanfragen', async () => {
    await starte();
    expect(await kopfBeimSchreiben()).toBe('1');
  });

  it('gleicher Benutzer: keine Änderung', async () => {
    await starte();
    const vorher = meAufrufe;
    pruefenAnstossen();
    await waitFor(() => expect(meAufrufe).toBe(vorher + 1));
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
    expect(screen.getByTestId('konflikt')).toHaveTextContent('—');
  });

  it('Tab ohne Benutzer übernimmt eine Sitzung aus einem anderen Tab', async () => {
    sitzung = null;
    await starte('anonym');
    sitzung = anna;
    pruefenAnstossen();
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    expect(await kopfBeimSchreiben()).toBe('1');
  });

  it('Sitzung eines anderen Benutzers: Konflikt, der Tab bleibt beim bisherigen Benutzer', async () => {
    await starte();
    sitzung = bruno;
    pruefenAnstossen();
    await waitFor(() =>
      expect(screen.getByTestId('konflikt')).toHaveTextContent('Anna Admin→Bruno Beispiel'),
    );
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
    // Solange der Konflikt steht, schreibt der Tab weiter als Anna — der Server lehnt ab.
    expect(await kopfBeimSchreiben()).toBe('1');
  });

  it('gleiche ID an einer anderen Instanz: Konflikt wie bei einem anderen Benutzer (LLH-2205)', async () => {
    sitzung = { ...anna, speicher_kennung: 'instanz-a' } as typeof anna;
    await starte();
    sitzung = { ...anna, speicher_kennung: 'instanz-b' } as typeof anna;
    pruefenAnstossen();
    await waitFor(() =>
      expect(screen.getByTestId('konflikt')).toHaveTextContent('Anna Admin→Anna Admin'),
    );
    expect(await kopfBeimSchreiben()).toBe('1');
  });

  it('kennt der Tab die Speicherkennung nicht, lernt er sie bei der Prüfung (LLH-2205)', async () => {
    await starte();
    expect(aktuelleSpeicherKennung()).toBeUndefined();
    sitzung = { ...anna, speicher_kennung: 'instanz-a' } as typeof anna;
    pruefenAnstossen();
    await waitFor(() => expect(aktuelleSpeicherKennung()).toBe('instanz-a'));
    expect(screen.getByTestId('konflikt')).toHaveTextContent('—');
  });

  it('nach einer Anmeldung fragt der Tab die Speicherkennung bei /me nach (LLH-2205)', async () => {
    sitzung = null;
    await starte('anonym');
    server.use(
      http.post('/api/auth/login', () => {
        sitzung = { ...anna, speicher_kennung: 'instanz-a' } as typeof anna;
        return HttpResponse.json(anna);
      }),
    );
    await userEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    expect(aktuelleSpeicherKennung()).toBe('instanz-a');
  });

  it('übernimmt bei jeder Prüfung Zeilen und Entwürfe ohne Kennung, auch wenn der Tab sie kennt (LLH-2205)', async () => {
    await queueLeerenFuerTests();
    await entwuerfeLeerenFuerTests();
    sitzung = { ...anna, speicher_kennung: 'instanz-a' } as typeof anna;
    await starte();
    // Ein Tab mit altem Bundle daneben merkt ohne Kennung vor.
    await queueEinreihen(anna.id, 7, { typ: 'meldung', inhalt: 'alter Tab', client_id: 'alt-1' });
    // Wie der alte Tab: ohne Kennung gespeichert.
    setzeSpeicherKennung(undefined);
    await entwurfSpeichern({
      id: 'alt-entwurf',
      benutzer_id: anna.id,
      einsatz_id: 7,
      inhalt: 'X',
      typ: 'meldung',
      erstellt_at: '2026-06-22T10:00:00.000Z',
      geaendert_at: '2026-06-22T10:00:00.000Z',
    });
    setzeSpeicherKennung('instanz-a');
    expect(await queueLaden(anna.id, 7, 'instanz-a')).toEqual([]);

    pruefenAnstossen();

    await waitFor(async () => expect(await queueLaden(anna.id, 7, 'instanz-a')).toHaveLength(1));
    await waitFor(async () =>
      expect(
        ((await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as { instanz?: string }[]).map(
          (e) => e.instanz,
        ),
      ).toEqual(['instanz-a']),
    );
  });

  it('lernt der Tab die Kennung bei der Prüfung, bekommt auch der Lagebild-Kopf sie (LLH-2205)', async () => {
    sitzung = null;
    await starte('anonym');
    // Die Nachfrage nach der Anmeldung scheitert: Sitzung und Kopf ohne Kennung.
    server.use(
      http.post('/api/auth/login', () => {
        sitzung = 'netz';
        return HttpResponse.json(anna);
      }),
    );
    await userEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    await waitFor(async () => expect((await lagebildLesen())?.benutzer.id).toBe(anna.id));
    expect((await lagebildLesen())?.benutzer.speicher_kennung).toBeUndefined();

    sitzung = { ...anna, speicher_kennung: 'instanz-a' } as typeof anna;
    pruefenAnstossen();

    await waitFor(() => expect(aktuelleSpeicherKennung()).toBe('instanz-a'));
    await waitFor(async () =>
      expect((await lagebildLesen())?.benutzer.speicher_kennung).toBe('instanz-a'),
    );
  });

  it('Konflikt löst sich, wenn die Sitzung wieder dem bisherigen Benutzer gehört', async () => {
    await starte();
    sitzung = bruno;
    pruefenAnstossen();
    await waitFor(() => expect(screen.getByTestId('konflikt')).not.toHaveTextContent('—'));
    sitzung = anna;
    pruefenAnstossen();
    await waitFor(() => expect(screen.getByTestId('konflikt')).toHaveTextContent('—'));
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
  });

  it('keine gültige Sitzung: unterbrechen und den Ablauf melden, ohne Server-Logout (LLH-1770)', async () => {
    await starte();
    const ablauf = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, ablauf);
    try {
      sitzung = null;
      pruefenAnstossen();
      await waitFor(() => expect(ablauf).toHaveBeenCalledTimes(1));
      // Die Seite bleibt montiert: der Benutzer bleibt bis zur Anmeldung oder zur Frist.
      expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
      expect(logoutAufrufe).toBe(0);
      expect(await kopfBeimSchreiben()).toBe('1');
    } finally {
      window.removeEventListener(SITZUNG_ABGELAUFEN, ablauf);
    }
  });

  it('Server nicht erreichbar: keine Änderung (offline)', async () => {
    await starte();
    const vorher = meAufrufe;
    sitzung = 'netz';
    pruefenAnstossen();
    await waitFor(() => expect(meAufrufe).toBe(vorher + 1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
    expect(screen.getByTestId('konflikt')).toHaveTextContent('—');
  });

  it('prüft beim Wieder-Sichtbarwerden des Tabs', async () => {
    await starte();
    sitzung = bruno;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(screen.getByTestId('konflikt')).not.toHaveTextContent('—'));
  });

  it('prüft auf eine Meldung aus einem anderen Tab', async () => {
    await starte();
    sitzung = bruno;
    const andererTab = new BroadcastChannel('lfh-auth');
    try {
      andererTab.postMessage({ art: 'angemeldet' } satisfies AuthWechsel);
      await waitFor(() =>
        expect(screen.getByTestId('konflikt')).toHaveTextContent('Anna Admin→Bruno Beispiel'),
      );
    } finally {
      andererTab.close();
    }
  });

  it('prüft auf eine 412-Antwort einer Schreibanfrage', async () => {
    await starte();
    sitzung = bruno;
    server.use(http.post('/api/sonde', () => HttpResponse.json({ error: 'x' }, { status: 412 })));
    await expect(apiSend('/api/sonde', 'POST', {})).rejects.toMatchObject({ status: 412 });
    await waitFor(() => expect(screen.getByTestId('konflikt')).not.toHaveTextContent('—'));
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
  });

  it('fasst gleichzeitige Anstöße zusammen: ein Lauf plus höchstens ein Nachlauf', async () => {
    await starte();
    const vorher = meAufrufe;
    act(() => {
      for (let i = 0; i < 5; i++) window.dispatchEvent(new Event(BENUTZER_PRUEFEN));
    });
    await waitFor(() => expect(meAufrufe).toBe(vorher + 2));
    await new Promise((r) => setTimeout(r, 30));
    expect(meAufrufe).toBe(vorher + 2);
  });
});

describe('Zwei Tabs, schneller Wechsel (LFH-387)', () => {
  // „Tab 2“ ist ein eigenes Kanalobjekt plus der Sitzungswechsel auf dem Server: innerhalb
  // eines Realms teilen sich zwei AuthProvider EIN Kanalobjekt (kein Selbst-Echo, s.
  // authKanal.ts) und hörten einander deshalb nicht. Echte zwei Tabs: e2e/sitzung-mehrere-tabs.

  it('Wechsel A→B in Tab 2 ohne Abmelden: Tab 1 zeigt den Konflikt', async () => {
    await starte();
    const tab2 = new BroadcastChannel('lfh-auth');
    try {
      sitzung = bruno;
      tab2.postMessage({ art: 'angemeldet' } satisfies AuthWechsel);
      await waitFor(() =>
        expect(screen.getByTestId('konflikt')).toHaveTextContent('Anna Admin→Bruno Beispiel'),
      );
      expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
    } finally {
      tab2.close();
    }
  });

  it('ein Anstoß während einer laufenden Prüfung geht nicht verloren', async () => {
    await starte();
    // Die erste Prüfung hängt am Server, bis der zweite Anstoß da ist; sie sieht noch Anna.
    let freigeben: () => void = () => {};
    const gesperrt = new Promise<void>((r) => (freigeben = r));
    let ersteAntwort = true;
    server.use(
      http.get('/api/auth/me', async () => {
        meAufrufe++;
        if (ersteAntwort) {
          ersteAntwort = false;
          await gesperrt;
          return HttpResponse.json(anna);
        }
        return HttpResponse.json(sitzung as typeof anna);
      }),
    );
    const vorher = meAufrufe;
    pruefenAnstossen();
    await waitFor(() => expect(meAufrufe).toBe(vorher + 1));
    sitzung = bruno;
    pruefenAnstossen();
    freigeben();
    await waitFor(() =>
      expect(screen.getByTestId('konflikt')).toHaveTextContent('Anna Admin→Bruno Beispiel'),
    );
    expect(meAufrufe).toBe(vorher + 2);
  });
});

describe('Veraltete /me-Antworten überschreiben keinen neueren Wechsel (LFH-387)', () => {
  it('ein spätes 401 des Erstladens rollt einen zwischenzeitlichen Login nicht zurück', async () => {
    sitzung = null;
    const halt = gehaltenesMe();
    server.use(
      http.get('/api/auth/me', async () => {
        meAufrufe++;
        if (meAufrufe === 1) {
          await halt.gesperrt;
          return HttpResponse.json({ error: 'x' }, { status: 401 });
        }
        return HttpResponse.json(sitzung as typeof anna);
      }),
    );
    rendere();
    await waitFor(() => expect(meAufrufe).toBe(1));
    await userEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    halt.freigeben();
    await waitFor(() => expect(screen.getByTestId('laedt')).toHaveTextContent('fertig'));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
    expect(await kopfBeimSchreiben()).toBe('1');
  });

  it('eine Prüfung, die vor einem Login gestartet ist, meldet danach nicht ab', async () => {
    sitzung = null;
    await starte('anonym');
    const halt = gehaltenesMe();
    let gehalten = true;
    server.use(
      http.get('/api/auth/me', async () => {
        meAufrufe++;
        if (gehalten) {
          gehalten = false;
          await halt.gesperrt;
          return HttpResponse.json({ error: 'x' }, { status: 401 });
        }
        return HttpResponse.json(sitzung as typeof anna);
      }),
    );
    const ablauf = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, ablauf);
    try {
      const vorher = meAufrufe;
      pruefenAnstossen();
      await waitFor(() => expect(meAufrufe).toBe(vorher + 1));
      await userEvent.click(screen.getByText('login'));
      await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
      halt.freigeben();
      // Die veraltete Antwort wird verworfen und genau einmal nachgeprüft.
      await waitFor(() => expect(meAufrufe).toBe(vorher + 2));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
      expect(screen.getByTestId('konflikt')).toHaveTextContent('—');
      expect(ablauf).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(SITZUNG_ABGELAUFEN, ablauf);
    }
  });

  it('ein Anstoß während des Erstladens wird danach nachgeholt', async () => {
    const halt = gehaltenesMe();
    server.use(
      http.get('/api/auth/me', async () => {
        meAufrufe++;
        if (meAufrufe === 1) {
          await halt.gesperrt;
          return HttpResponse.json(anna);
        }
        return HttpResponse.json(sitzung as typeof anna);
      }),
    );
    rendere();
    await waitFor(() => expect(meAufrufe).toBe(1));
    // Während das Erstladen noch Anna liefert, meldet sich in einem anderen Tab Bruno an.
    sitzung = bruno;
    pruefenAnstossen();
    halt.freigeben();
    await waitFor(() =>
      expect(screen.getByTestId('konflikt')).toHaveTextContent('Anna Admin→Bruno Beispiel'),
    );
    expect(meAufrufe).toBe(2);
  });
});

describe('An- und Abmelden über mehrere Tabs (LFH-387)', () => {
  function mithoeren() {
    const gehoert: AuthWechsel[] = [];
    const kanal = new BroadcastChannel('lfh-auth');
    kanal.onmessage = (e: MessageEvent<AuthWechsel>) => gehoert.push(e.data);
    return { gehoert, schliessen: () => kanal.close() };
  }

  it('Logout aus einem veralteten Tab (412) meldet nicht ab, sondern zeigt den Konflikt', async () => {
    await starte();
    sitzung = bruno;
    ergebnisLogout = undefined;
    await userEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(ergebnisLogout).toBe(false));
    expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin');
    await waitFor(() =>
      expect(screen.getByTestId('konflikt')).toHaveTextContent('Anna Admin→Bruno Beispiel'),
    );
    expect(sitzung).toEqual(bruno);
  });

  it('Logout aus einem veralteten Tab (412) lässt das Lagebild der neuen Sitzung stehen (LFH-723)', async () => {
    // Der Datensatz gehört Bruno, der sich in einem anderen Tab angemeldet hat. Ein Abmelden,
    // das der Server ablehnt, darf ihn nicht löschen — Gegenprobe: ein gelungenes Abmelden
    // löscht ihn.
    const brunosStand = () =>
      lagebildAnlegen({
        benutzer: bruno as unknown as BenutzerAnzeige,
        bestaetigtAt: Date.now(),
        buster: __APP_VERSION__,
        client: {
          timestamp: Date.now(),
          buster: __APP_VERSION__,
          clientState: { queries: [], mutations: [] },
        },
      });
    await starte();
    // „fertig" steht schon, bevor der Start Annas Datensatz anlegt (`lagebildStarten` läuft
    // danach). Ohne dieses Warten überschrieb der Start Brunos Stand in der CI gelegentlich.
    await waitFor(async () => expect((await lagebildLesen())?.benutzer.id).toBe(anna.id));
    sitzung = bruno;
    await brunosStand();
    ergebnisLogout = undefined;
    await userEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(ergebnisLogout).toBe(false));
    expect((await lagebildLesen())?.benutzer.id).toBe(bruno.id);

    sitzung = anna;
    ergebnisLogout = undefined;
    await userEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(ergebnisLogout).toBe(true));
    await waitFor(async () => expect(await lagebildLesen()).toBeUndefined());
  });

  it('Logout meldet den anderen Tabs „abgemeldet“', async () => {
    await starte();
    const ohr = mithoeren();
    try {
      ergebnisLogout = undefined;
      await userEvent.click(screen.getByText('logout'));
      await waitFor(() => expect(ergebnisLogout).toBe(true));
      expect(screen.getByTestId('name')).toHaveTextContent('anonym');
      await waitFor(() => expect(ohr.gehoert).toEqual([{ art: 'abgemeldet', anlass: 'abmelden' }]));
      expect(await kopfBeimSchreiben()).toBeNull();
    } finally {
      ohr.schliessen();
    }
  });

  it('Login meldet den anderen Tabs „angemeldet“', async () => {
    sitzung = null;
    await starte('anonym');
    const ohr = mithoeren();
    try {
      await userEvent.click(screen.getByText('login'));
      await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
      await waitFor(() => expect(ohr.gehoert).toEqual([{ art: 'angemeldet' }]));
    } finally {
      ohr.schliessen();
    }
  });

  it('eine Unterbrechung nach einem Ablauf meldet den anderen Tabs nichts (LLH-1770)', async () => {
    await starte();
    const ohr = mithoeren();
    const ablauf = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, ablauf);
    try {
      sitzung = null;
      pruefenAnstossen();
      await waitFor(() => expect(ablauf).toHaveBeenCalledTimes(1));
      await new Promise((r) => setTimeout(r, 30));
      // Die anderen Tabs teilen das Cookie und bemerken das Ende selbst; „abgemeldet“ käme erst
      // mit dem vollen Ausgang (Frist oder „Abmelden“ im Dialog).
      expect(ohr.gehoert).toEqual([]);
      window.removeEventListener(SITZUNG_ABGELAUFEN, ablauf);
    } finally {
      ohr.schliessen();
    }
  });
});

describe('Gescheiterte Server-Abmeldung hat Bestand (LLH-1535)', () => {
  /** Kennung der Sitzung auf dem Server; eine neue Anmeldung bekommt eine neue. */
  let kennung: string;
  /** Antwort von `POST /api/auth/logout`: `null` = gelingt. */
  let logoutFehler: number | 'netz' | null;

  const merker = () => sicherLesen('lfh:abmeldung-offen');

  beforeEach(() => {
    kennung = 'k1';
    logoutFehler = 500;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    server.use(
      http.get('/api/auth/me', () => {
        meAufrufe++;
        if (sitzung === 'netz') return HttpResponse.error();
        if (sitzung === null) return HttpResponse.json({ error: 'x' }, { status: 401 });
        return HttpResponse.json({ ...sitzung, sitzung: kennung });
      }),
      http.post('/api/auth/logout', () => {
        logoutAufrufe++;
        if (logoutFehler === 'netz') return HttpResponse.error();
        if (logoutFehler !== null)
          return HttpResponse.json({ error: 'x' }, { status: logoutFehler });
        sitzung = null;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/auth/login', () => {
        sitzung = anna;
        kennung = 'k-login';
        return HttpResponse.json(anna);
      }),
    );
  });

  afterEach(() => {
    vergissOffeneAbmeldung();
  });

  async function abmeldenScheitert() {
    ergebnisLogout = undefined;
    await userEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(ergebnisLogout).toBe(true));
    expect(screen.getByTestId('name')).toHaveTextContent('anonym');
    expect(sitzung).toEqual(anna);
  }

  function andererTabMeldet(wechsel: AuthWechsel) {
    const tab = new BroadcastChannel('lfh-auth');
    tab.postMessage(wechsel);
    tab.close();
  }

  it('Sichtbarkeitswechsel übernimmt die alte Sitzung nicht und holt die Abmeldung nach', async () => {
    await starte();
    await abmeldenScheitert();
    expect(logoutAufrufe).toBe(1);
    const vorher = meAufrufe;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(meAufrufe).toBe(vorher + 1));
    await waitFor(() => expect(logoutAufrufe).toBe(2));
    expect(screen.getByTestId('name')).toHaveTextContent('anonym');
    expect(await kopfBeimSchreiben()).toBeNull();
    // Scheitert auch der zweite Versuch, bleibt der Merker für den nächsten.
    expect(merker()).not.toBeNull();

    logoutFehler = null;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(sitzung).toBeNull());
    expect(merker()).toBeNull();
    expect(screen.getByTestId('name')).toHaveTextContent('anonym');
  });

  it('eine Kanalmeldung übernimmt die alte Sitzung nicht (Netzfehler beim Abmelden)', async () => {
    logoutFehler = 'netz';
    await starte();
    await abmeldenScheitert();
    const vorher = meAufrufe;
    andererTabMeldet({ art: 'abgemeldet', anlass: 'abmelden' });
    await waitFor(() => expect(meAufrufe).toBe(vorher + 1));
    await waitFor(() => expect(logoutAufrufe).toBe(2));
    expect(screen.getByTestId('name')).toHaveTextContent('anonym');
  });

  it('eine echte Anmeldung in einem anderen Tab wird weiter übernommen', async () => {
    await starte();
    await abmeldenScheitert();
    kennung = 'k2';
    andererTabMeldet({ art: 'angemeldet' });
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    expect(merker()).toBeNull();
    expect(logoutAufrufe).toBe(1);
  });

  it('nach eigener Anmeldung (ohne Kennung im Tab) fragt der Tab die Kennung nach', async () => {
    sitzung = null;
    await starte('anonym');
    await userEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    logoutFehler = 403;
    await abmeldenScheitert();
    await waitFor(() =>
      expect(JSON.parse(merker() ?? '{}')).toMatchObject({ benutzer: 1, sitzung: 'k-login' }),
    );

    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(logoutAufrufe).toBe(2));
    expect(screen.getByTestId('name')).toHaveTextContent('anonym');

    kennung = 'k3';
    andererTabMeldet({ art: 'angemeldet' });
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
  });

  it('meldet sich während des Abmeldens jemand neu an, trifft das Scheitern die neue Sitzung nicht', async () => {
    sitzung = null;
    await starte('anonym');
    await userEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    const halt = gehaltenesMe();
    let gerufen = false;
    server.use(
      http.post(
        '/api/auth/logout',
        async () => {
          logoutAufrufe++;
          gerufen = true;
          await halt.gesperrt;
          return HttpResponse.json({ error: 'x' }, { status: 500 });
        },
        { once: true },
      ),
    );
    ergebnisLogout = undefined;
    await userEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(gerufen).toBe(true));
    // Währenddessen meldet sich dieselbe Person in einem anderen Tab neu an.
    kennung = 'k-neu';
    vergissOffeneAbmeldung();
    halt.freigeben();
    await waitFor(() => expect(ergebnisLogout).toBe(true));
    expect(merker()).toBeNull();

    andererTabMeldet({ art: 'angemeldet' });
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Anna Admin'));
    expect(logoutAufrufe).toBe(1);
  });

  it('ein Neuladen übernimmt die alte Sitzung nicht und holt die Abmeldung nach', async () => {
    await starte();
    await abmeldenScheitert();
    cleanup();
    logoutFehler = null;
    await starte('anonym');
    await waitFor(() => expect(sitzung).toBeNull());
    expect(merker()).toBeNull();
  });

  it('eine verspätete 401 beim Erstladen vergisst keinen inzwischen gesetzten Merker', async () => {
    sitzung = null;
    const halt = gehaltenesMe();
    server.use(
      http.get(
        '/api/auth/me',
        async () => {
          meAufrufe++;
          const antwort = HttpResponse.json({ error: 'x' }, { status: 401 });
          await halt.gesperrt;
          return antwort;
        },
        { once: true },
      ),
    );
    rendere();
    await waitFor(() => expect(meAufrufe).toBe(1));
    // Währenddessen in einem anderen Tab: angemeldet, Abmeldung gescheitert.
    sitzung = anna;
    merkeOffeneAbmeldung({ ...anna, sitzung: 'k1' } as MeAntwort);
    halt.freigeben();
    await waitFor(() => expect(screen.getByTestId('laedt')).toHaveTextContent('fertig'));
    expect(merker()).not.toBeNull();

    cleanup();
    await starte('anonym');
    await waitFor(() => expect(logoutAufrufe).toBe(1));
    expect(screen.getByTestId('name')).toHaveTextContent('anonym');
  });

  it('eine verspätete Antwort der Prüfung vergisst keinen inzwischen gesetzten Merker', async () => {
    await starte();
    const halt = gehaltenesMe();
    server.use(
      http.get(
        '/api/auth/me',
        async () => {
          meAufrufe++;
          // Die Sitzung, die vor der Anmeldung in einem anderen Tab galt.
          const antwort = HttpResponse.json({ ...anna, sitzung: 'k0' });
          await halt.gesperrt;
          return antwort;
        },
        { once: true },
      ),
    );
    const vorher = meAufrufe;
    pruefenAnstossen();
    await waitFor(() => expect(meAufrufe).toBe(vorher + 1));
    // Währenddessen scheitert die Abmeldung von k1 in einem anderen Tab, der das meldet.
    merkeOffeneAbmeldung({ ...anna, sitzung: 'k1' } as MeAntwort);
    andererTabMeldet({ art: 'abgemeldet', anlass: 'abmelden' });
    halt.freigeben();
    await waitFor(() => expect(logoutAufrufe).toBe(1));
    expect(screen.getByTestId('name')).toHaveTextContent('anonym');
    expect(merker()).not.toBeNull();
  });

  it('ein Tab, der die aufgegebene Sitzung noch zeigt, meldet auf die Kanalmeldung ab', async () => {
    await starte();
    // Die Abmeldung ist in einem anderen Tab gescheitert und hat den Merker gesetzt.
    merkeOffeneAbmeldung({ ...anna, sitzung: 'k1' } as MeAntwort);
    logoutFehler = null;
    andererTabMeldet({ art: 'abgemeldet', anlass: 'abmelden' });
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('anonym'));
    await waitFor(() => expect(sitzung).toBeNull());
    expect(merker()).toBeNull();
  });
});
