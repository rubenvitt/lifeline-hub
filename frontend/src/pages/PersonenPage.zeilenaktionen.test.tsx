import { http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import { meHandler, server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { eintraegeVon, oeffneKontextmenue } from '../test/kontextmenue';
import type { EinsatzAnzeige, Person } from '../api/types';
import PersonenPage from './PersonenPage';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../offline/queue';
import { offlineQuittungsKanalZuruecksetzenFuerTests } from '../offline/ereignisse';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import { setzeViewportBreite } from '../test/viewport';
import { lagekartePfad } from '../routing/deeplinks';
import { einsatzKeys } from '../api/queryKeys';
import { FakeEventSource } from '../test/eventSource';
import { beendeHuelle, type IosNachricht, starteIosHuelle } from '../test/huelle';
import { waehleMenueEintrag, warteAufMenueFokus } from '../test/menue';
import { rechteFuer } from '../test/rechte';

/**
 * Zeilenaktionen der Betroffenenliste (LLH-1130, Spec `betroffene-lagedaten`, „Sichtung und
 * Verbleib aus der Betroffenenliste“; Change `n08alz2v-betroffenenliste-zeilenaktionen`): die
 * Sichtungszelle als Auslöser, „Verbleib erfassen“ in der Lücke, das Zeilenmenü, die Schleuse und
 * die Lesefassung ohne Schreibrecht.
 */

class StummerKanal {
  postMessage() {}
  addEventListener() {}
  removeEventListener() {}
  close() {}
}

beforeEach(async () => {
  offlineQuittungsKanalZuruecksetzenFuerTests();
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('BroadcastChannel', StummerKanal);
  setzeOnline(true);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  server.use(
    http.get('/api/incidents/:einsatzId/uhs', () => HttpResponse.json([])),
    http.get('/api/incidents/:einsatzId/persons/hospitals', () => HttpResponse.json([])),
    http.get('/api/incidents/:einsatzId/persons/transport-means', () =>
      HttpResponse.json({ im_einsatz: [], bisher: [], stamm: [] }),
    ),
  );
  await queueLeerenFuerTests();
});
afterEach(() => {
  offlineQuittungsKanalZuruecksetzenFuerTests();
  vi.unstubAllGlobals();
});

const r007: Person = {
  id: 70,
  einsatz_id: 1,
  registrier_nr: 7,
  status: 'betroffen',
  name: 'Mustermann',
  vorname: 'Max',
  geschlecht: 'maennlich',
  geburtsdatum: null,
  alter_geschaetzt: 40,
  herkunft_adresse: null,
  antreff_ort: 'Brücke',
  melder_kontakt: null,
  notiz: null,
  erfasst_at: '2026-05-27 09:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-05-27 09:00:00',
  geaendert_von: 1,
  storniert_at: null,
  versorgung: 'offen',
  aktuelle_sichtung: 'sk2',
  aktuelle_sichtung_at: '2026-05-27 09:10:00',
};

const abgelehnt = (text: string, status = 422) => HttpResponse.json({ error: text }, { status });
const sichtungAntwort = (kategorie: string) => ({
  id: 1,
  person_id: 70,
  kategorie,
  notiz: null,
  erfasst_at: '2026-05-27 10:00:00',
  erfasst_von: 1,
});

/** Zeigt den Pfad, damit ein Sprung auf die Detailseite sichtbar wird. */
function Ort() {
  const ort = useLocation();
  return <div data-testid="ort">{ort.pathname + ort.search}</div>;
}

function render(
  personen: () => Person[],
  einsatz: Partial<EinsatzAnzeige> = {},
  route = '/einsaetze/1/personen',
) {
  server.use(
    meHandler(benutzerFixture()),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzFixture(einsatz))),
    http.get('/api/incidents/1/persons', () => HttpResponse.json(personen())),
  );
  return renderMitProviders(
    <>
      <Ort />
      <Routes>
        <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
        <Route path="/einsaetze/:id/personen/:personId" element={<div>Detailseite</div>} />
        <Route path="/einsaetze/:id/lagekarte" element={<div>Lagekarte</div>} />
        <Route path="/einsaetze/:id/unfallhilfsstellen/liste" element={<div>UHS-Liste</div>} />
      </Routes>
    </>,
    { route },
  );
}

const zeile = (nr: string) => screen.getByText(nr).closest('tr') as HTMLElement;

describe('Sichtung aus der Zeile (LLH-1130, 2.1)', () => {
  it('Nachsichtung: Zelle, Fläche, „Übernehmen“ — drei Tipps, keine Detailseite', async () => {
    const gesendet: unknown[] = [];
    let stand: Person[] = [r007];
    server.use(
      http.post('/api/incidents/1/persons/70/triage', async ({ request }) => {
        gesendet.push(await request.json());
        stand = [{ ...r007, aktuelle_sichtung: 'sk1' }];
        return HttpResponse.json(sichtungAntwort('sk1'), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => stand);

    // Tipp 1: die Sichtungszelle; ihr Name nennt die Kennung.
    await user.click(await screen.findByRole('button', { name: /^Sichtung R-007 ändern/ }));
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-007' });
    // Tipp 2: die Fläche.
    await user.click(within(flaeche).getByRole('radio', { name: /^SK I,/ }));
    // Tipp 3: „Übernehmen“.
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));

    await waitFor(() =>
      expect(gesendet).toEqual([{ kategorie: 'sk1', notiz: null, client_id: expect.any(String) }]),
    );
    expect(
      await screen.findByRole('button', { name: 'Sichtung R-007 ändern, aktuell SK I' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Detailseite')).toBeNull();
    expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/1/personen');
  });

  it('eine abgelehnte Nachsichtung steht an ihrer Zeile', async () => {
    server.use(
      http.post('/api/incidents/1/persons/70/triage', () => abgelehnt('Person ist storniert')),
    );
    const user = userEvent.setup();
    render(() => [r007]);

    await user.click(await screen.findByRole('button', { name: /^Sichtung R-007 ändern/ }));
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-007' });
    await user.click(within(flaeche).getByRole('radio', { name: /^SK III,/ }));
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));

    expect(await within(zeile('R-007')).findByText('Person ist storniert')).toHaveAttribute(
      'data-fehler',
    );
    // Kein Toast: der Grund steht nur an der Zeile.
    expect(document.querySelector('.ant-message')).toBeNull();
  });

  it('ohne gewählte Fläche schickt „Übernehmen“ nichts', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/persons/70/triage', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(sichtungAntwort('sk1'), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => [r007]);

    await user.click(await screen.findByRole('button', { name: /^Sichtung R-007 ändern/ }));
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-007' });
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));
    expect(await within(flaeche).findByText('Sichtungskategorie fehlt')).toBeInTheDocument();
    await act(async () => {});
    expect(gesendet).toEqual([]);
  });

  it('eine vermisste Person hat keinen Sichtungsauslöser', async () => {
    render(() => [{ ...r007, status: 'vermisst', aktuelle_sichtung: null }]);
    await screen.findByText('R-007');
    expect(screen.queryByRole('button', { name: /Sichtung R-007/ })).toBeNull();
  });
});

/**
 * Haptik der iOS-Hülle (Change t39ltxxi, Spec `huellen-vertrag`, „Erfassungen geben haptische
 * Rückmeldung“): die Zeile meldet erst mit der Antwort, und das Popover schließt trotzdem sofort.
 */
describe('Sichtung aus der Zeile — Haptik in der Hülle', () => {
  afterEach(beendeHuelle);

  function mitIosHuelle() {
    const nachrichten: IosNachricht[] = [];
    starteIosHuelle({ bruecke: { postMessage: (n) => nachrichten.push(n) } });
    return () => nachrichten.filter((n) => n.cmd === 'haptics').map((n) => n.kind);
  }

  async function sichteSk1(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: /^Sichtung R-007 ändern/ }));
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-007' });
    await user.click(within(flaeche).getByRole('radio', { name: /^SK I,/ }));
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));
  }

  it('meldet `success` erst mit der Annahme, genau einmal; das Popover ist schon zu', async () => {
    const haptik = mitIosHuelle();
    let freigeben: () => void = () => {};
    const antwort = new Promise<void>((r) => (freigeben = r));
    let stand: Person[] = [r007];
    server.use(
      http.post('/api/incidents/1/persons/70/triage', async () => {
        await antwort;
        stand = [{ ...r007, aktuelle_sichtung: 'sk1' }];
        return HttpResponse.json(sichtungAntwort('sk1'), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => stand);

    await sichteSk1(user);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Sichtung R-007' })).toBeNull(),
    );
    expect(haptik()).toEqual([]);

    await act(async () => freigeben());
    expect(
      await screen.findByRole('button', { name: 'Sichtung R-007 ändern, aktuell SK I' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(haptik()).toEqual(['success']));
  });

  it('meldet ohne Netz `tap`, nicht `success`: die Sichtung ist nur vorgemerkt', async () => {
    const haptik = mitIosHuelle();
    const user = userEvent.setup();
    render(() => [r007]);

    await user.click(await screen.findByRole('button', { name: /^Sichtung R-007 ändern/ }));
    setzeOnline(false);
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-007' });
    await user.click(within(flaeche).getByRole('radio', { name: /^SK I,/ }));
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));

    expect(await within(zeile('R-007')).findByText('Offline vorgemerkt')).toBeInTheDocument();
    await waitFor(() => expect(haptik()).toEqual(['tap']));
  });

  it('meldet `error` bei Ablehnung; der Grund steht weiter an der Zeile, kein Toast', async () => {
    const haptik = mitIosHuelle();
    server.use(
      http.post('/api/incidents/1/persons/70/triage', () => abgelehnt('Person ist storniert')),
    );
    const user = userEvent.setup();
    render(() => [r007]);

    await sichteSk1(user);
    expect(await within(zeile('R-007')).findByText('Person ist storniert')).toHaveAttribute(
      'data-fehler',
    );
    await waitFor(() => expect(haptik()).toEqual(['error']));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Sichtung R-007' })).toBeNull(),
    );
    expect(document.querySelector('.ant-message')).toBeNull();
  });
});

type Nutzer = ReturnType<typeof userEvent.setup>;

/** Verbleib im Dialog „Verbleib erfassen“: Transport ins genannte Ziel. */
async function erfasseTransport(user: Nutzer, ziel: string) {
  const dialog = await screen.findByRole('dialog', { name: 'Verbleib erfassen' });
  await user.click(within(dialog).getByRole('combobox', { name: 'Art' }));
  await user.click(await screen.findByTitle('Transport'));
  await user.type(within(dialog).getByRole('combobox', { name: /Rettungsmittel/ }), 'RTW 3/83-2');
  await user.type(within(dialog).getByLabelText('Ziel'), ziel);
  await user.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
}

const verbleibAntwort = {
  id: 1,
  einsatz_id: 1,
  person_id: 70,
  art: 'transport',
  ziel: 'KH Mitte',
  zeitpunkt_at: '2026-05-27 10:00:00',
  erfasst_von: 1,
};

describe('Verbleib aus der Zeile (LLH-1130, 2.2)', () => {
  const r008: Person = { ...r007, id: 80, registrier_nr: 8, name: 'Zweite' };
  const mitVerbleib = (p: Person): Person => ({
    ...p,
    aktuelle_verbleib_art: 'transport',
    aktueller_verbleib: 'KH Mitte',
  });

  it('die leere Verbleib-Zelle bietet „Verbleib erfassen“; danach trägt die Zeile den Verbleib', async () => {
    const gesendet: unknown[] = [];
    let stand: Person[] = [r007];
    server.use(
      http.post('/api/incidents/1/persons/70/whereabouts', async ({ request }) => {
        gesendet.push(await request.json());
        stand = [mitVerbleib(r007)];
        return HttpResponse.json(verbleibAntwort, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => stand);

    await user.click(await screen.findByRole('button', { name: 'Verbleib erfassen für R-007' }));
    await erfasseTransport(user, 'KH Mitte');

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ art: 'transport', ziel: 'KH Mitte' });
    expect(await within(zeile('R-007')).findByText('KH Mitte')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verbleib erfassen für R-007' })).toBeNull();
    expect(screen.queryByText('Detailseite')).toBeNull();
  });

  it('„Nur Lücken zeigen“: die Lücke schließt in der Zelle, die Zeile bleibt, die Zahl sinkt', async () => {
    let stand: Person[] = [r007, r008];
    server.use(
      http.post('/api/incidents/1/persons/70/whereabouts', () => {
        stand = [mitVerbleib(r007), r008];
        return HttpResponse.json(verbleibAntwort, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => stand);

    await user.click(await screen.findByRole('button', { name: 'Nur Lücken zeigen' }));
    const offen = () => document.querySelector('[data-lfh="offene-felder"]')?.textContent;
    expect(offen()).toBe('2 ohne Verbleib, 0 ohne Fundort — 2 Datensätze');

    await user.click(screen.getByRole('button', { name: 'Verbleib erfassen für R-007' }));
    await erfasseTransport(user, 'KH Mitte');

    await waitFor(() => expect(offen()).toBe('1 ohne Verbleib, 0 ohne Fundort — 1 Datensatz'));
    expect(within(zeile('R-007')).getByText('KH Mitte')).toBeInTheDocument();
    expect(
      within(zeile('R-008')).getByRole('button', { name: 'Verbleib erfassen für R-008' }),
    ).toBeInTheDocument();
  });

  it('eine vermisste Person bekommt keinen Verbleib-Knopf', async () => {
    render(() => [{ ...r007, status: 'vermisst', aktuelle_sichtung: null }]);
    await screen.findByText('R-007');
    expect(screen.queryByRole('button', { name: /Verbleib erfassen/ })).toBeNull();
  });
});

/**
 * Das offene Zeilenmenü (Muster aus `frontend/AGENTS.md`, „Datensatz-Aktionen“), erst wenn es den
 * Fokus hat (LLH-1390, `test/menue.ts`).
 */
async function offenesMenue() {
  await waitFor(() =>
    expect(
      document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]'),
    ).not.toBeNull(),
  );
  const menue = document.querySelector(
    '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
  ) as HTMLElement;
  await warteAufMenueFokus();
  return menue;
}

describe('Ohne Netz aus der Zeile (LLH-1138, design.md D8)', () => {
  const benutzerId = benutzerFixture().id;

  it('Nachsichtung: die Zeile zeigt „Offline vorgemerkt“, gesendet wird nichts', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/persons/70/triage', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(sichtungAntwort('sk1'), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => [r007]);

    await user.click(await screen.findByRole('button', { name: /^Sichtung R-007 ändern/ }));
    setzeOnline(false);
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-007' });
    await user.click(within(flaeche).getByRole('radio', { name: /^SK I,/ }));
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));

    expect(await within(zeile('R-007')).findByText('Offline vorgemerkt')).toBeInTheDocument();
    // Die Zelle zeigt weiter den Serverstand.
    expect(
      within(zeile('R-007')).getByRole('button', { name: 'Sichtung R-007 ändern, aktuell SK II' }),
    ).toBeInTheDocument();
    expect(gesendet).toEqual([]);
    expect((await schreibaktionenLaden(benutzerId, 1)).map((z) => z.aktion)).toEqual([
      expect.objectContaining({
        art: 'sichtung',
        person_id: 70,
        bezeichnung: 'R-007',
        daten: expect.objectContaining({ kategorie: 'sk1', zeitpunkt_at: expect.any(String) }),
      }),
    ]);
  });

  it('Verbleib aus der Lücke: der Dialog schließt, die Zeile zeigt „Offline vorgemerkt“', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/persons/70/whereabouts', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(verbleibAntwort, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => [r007]);

    await user.click(await screen.findByRole('button', { name: 'Verbleib erfassen für R-007' }));
    setzeOnline(false);
    await erfasseTransport(user, 'KH Mitte');

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Verbleib erfassen' })).toBeNull(),
    );
    expect(await within(zeile('R-007')).findByText('Offline vorgemerkt')).toBeInTheDocument();
    expect(gesendet).toEqual([]);
    expect((await schreibaktionenLaden(benutzerId, 1)).map((z) => z.aktion.art)).toEqual([
      'verbleib',
    ]);
  });
});

describe('Zeilenmenü (LLH-1130, 2.3)', () => {
  const eintraege = (menue: HTMLElement) =>
    within(menue)
      .getAllByRole('menuitem')
      .map((e) => e.textContent);

  it('trägt Sichten, Verbleib erfassen und Auf Lagekarte verorten; Verorten mit Rückweg', async () => {
    const user = userEvent.setup();
    render(() => [r007]);

    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    // Gegenprobe zu „Ohne Schreibrecht“: mit Schreibrecht steht die Spalte.
    expect(screen.getByRole('columnheader', { name: 'Aktionen' })).toBeInTheDocument();
    const menue = await offenesMenue();
    expect(eintraege(menue)).toEqual([
      'Sichten',
      'Verbleib erfassen',
      'In UHS aufnehmen',
      'Auf Lagekarte verorten',
    ]);
    // Das Öffnen des Menüs ist kein Zeilenklick.
    expect(screen.queryByText('Detailseite')).toBeNull();

    await user.click(within(menue).getByRole('menuitem', { name: 'Auf Lagekarte verorten' }));
    expect(await screen.findByText('Lagekarte')).toBeInTheDocument();
    expect(screen.getByTestId('ort')).toHaveTextContent(
      lagekartePfad(1, { platzieren: { typ: 'person', id: 70, zurueck: true } }),
    );
  });

  it('im Eigentransport: „Übergabe quittieren“ im Menü, quittiert mit Fahrzeug (LLH-1332)', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/persons/70/whereabouts', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(verbleibAntwort, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => [
      {
        ...r007,
        versorgung: 'unterwegs',
        aktuelle_verbleib_art: 'transport',
        aktueller_verbleib: 'Eigentransport 1/83-1 → KH Mitte',
        aktuelles_verbleib_ziel: 'KH Mitte',
        aktuelles_einsatz_fahrzeug_id: 9,
      },
    ]);
    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    const menue = await offenesMenue();
    expect(eintraege(menue)).toEqual([
      'Sichten',
      'Übergabe quittieren',
      'Verbleib erfassen',
      'Auf Lagekarte verorten',
    ]);
    await user.click(within(menue).getByRole('menuitem', { name: 'Übergabe quittieren' }));
    const dialog = await screen.findByRole('dialog', { name: /Übergabe — R-007/ });
    await user.click(within(dialog).getByRole('button', { name: 'Übergabe quittieren' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      art: 'transport',
      transport_durch: 'eigen',
      einsatz_fahrzeug_id: 9,
      status: 'uebergeben',
      ziel: 'KH Mitte',
    });
  });

  it('„Sichten“ öffnet die Nachsichtung, „Verbleib erfassen“ den Verbleib-Dialog', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/persons/70/triage', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(sichtungAntwort('sk3'), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render(() => [r007]);

    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu R-007' }),
      'Sichten',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Sichtung erfassen' });
    await user.click(within(dialog).getByRole('radio', { name: /^SK III,/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() =>
      expect(gesendet).toEqual([{ kategorie: 'sk3', notiz: null, client_id: expect.any(String) }]),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Sichtung erfassen' })).toBeNull(),
    );

    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu R-007' }),
      'Verbleib erfassen',
    );
    expect(await screen.findByRole('dialog', { name: 'Verbleib erfassen' })).toBeInTheDocument();
    expect(screen.queryByText('Detailseite')).toBeNull();
  });

  it('gesperrte Lagekarte: Verorten steht gesperrt mit Grund', async () => {
    server.use(
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ lagekarte: { zugriff: false } })),
      ),
    );
    const user = userEvent.setup();
    render(() => [r007]);

    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    const menue = await offenesMenue();
    await waitFor(() =>
      expect(
        within(menue).getByRole('menuitem', {
          name: 'Auf Lagekarte verorten (Keine Berechtigung)',
        }),
      ).toHaveAttribute('aria-disabled', 'true'),
    );
  });

  it('eine vermisste Person hat kein Zeilenmenü', async () => {
    render(() => [r007, { ...r007, id: 71, registrier_nr: 9, status: 'vermisst' }]);
    expect(await screen.findByRole('button', { name: 'Aktionen zu R-007' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aktionen zu R-009' })).toBeNull();
  });

  it('unter md steht das Menü in der Karte', async () => {
    setzeViewportBreite(390);
    const user = userEvent.setup();
    render(() => [r007]);

    const ausloeser = await screen.findByRole('button', { name: 'Aktionen zu R-007' });
    expect(ausloeser.closest('[data-lfh="datensicht-karte"]')).not.toBeNull();
    await user.click(ausloeser);
    expect(eintraege(await offenesMenue())).toEqual([
      'Sichten',
      'Verbleib erfassen',
      'In UHS aufnehmen',
      'Auf Lagekarte verorten',
    ]);
  });
});

describe('Schleuse: Popover und Menü halten die Liste (LLH-1130, 2.4)', () => {
  const neu: Person = { ...r007, id: 72, registrier_nr: 2, name: 'Neuzugang' };
  /**
   * Wie am Touch-Gerät: weder Fokus noch Mauszeiger in der Liste, nur das Offene hält. Reacts
   * `onPointerLeave` hört auf `pointerout` mit einem Ziel außerhalb.
   */
  const fokusWeg = () => {
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    fireEvent.pointerOut(screen.getByRole('region', { name: 'Personen' }), {
      pointerType: 'mouse',
      relatedTarget: document.body,
    });
  };

  it('Popover offen, live kommt eine Person hinzu: Menge und Folge bleiben, bis es zu ist', async () => {
    const user = userEvent.setup();
    let stand: Person[] = [r007];
    const { client } = render(() => stand);

    await user.click(await screen.findByRole('button', { name: /^Sichtung R-007 ändern/ }));
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-007' });
    fokusWeg();
    stand = [r007, neu];
    act(() => client.setQueryData(einsatzKeys.personen(1), stand));

    expect(await screen.findByText('1 neuer Eintrag — anzeigen')).toBeInTheDocument();
    expect(screen.queryByText('R-002')).toBeNull();

    await user.click(within(flaeche).getByRole('button', { name: 'Abbrechen' }));
    fokusWeg();
    expect(await screen.findByText('R-002')).toBeInTheDocument();
  });

  it('Zeilenmenü offen: die Liste hält, bis es zu ist', async () => {
    const user = userEvent.setup();
    let stand: Person[] = [r007];
    const { client } = render(() => stand);

    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    await offenesMenue();
    fokusWeg();
    stand = [r007, neu];
    act(() => client.setQueryData(einsatzKeys.personen(1), stand));

    expect(await screen.findByText('1 neuer Eintrag — anzeigen')).toBeInTheDocument();
    expect(screen.queryByText('R-002')).toBeNull();

    await user.keyboard('{Escape}');
    fokusWeg();
    expect(await screen.findByText('R-002')).toBeInTheDocument();
  });

  it('Menü in der Karte (unter md) hält ebenso', async () => {
    setzeViewportBreite(390);
    const user = userEvent.setup();
    let stand: Person[] = [r007];
    const { client } = render(() => stand);

    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    await offenesMenue();
    fokusWeg();
    stand = [r007, neu];
    act(() => client.setQueryData(einsatzKeys.personen(1), stand));

    expect(await screen.findByText('1 neuer Eintrag — anzeigen')).toBeInTheDocument();
    expect(screen.queryByText('R-002')).toBeNull();

    await user.keyboard('{Escape}');
    fokusWeg();
    expect(await screen.findByText('R-002')).toBeInTheDocument();
  });

  it('Verbleib-Dialog offen: die Liste hält, bis er zu ist', async () => {
    const user = userEvent.setup();
    let stand: Person[] = [r007];
    const { client } = render(() => stand);

    await user.click(await screen.findByRole('button', { name: 'Verbleib erfassen für R-007' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verbleib erfassen' });
    fokusWeg();
    stand = [r007, neu];
    act(() => client.setQueryData(einsatzKeys.personen(1), stand));

    expect(await screen.findByText('1 neuer Eintrag — anzeigen')).toBeInTheDocument();
    expect(screen.queryByText('R-002')).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    fokusWeg();
    expect(await screen.findByText('R-002')).toBeInTheDocument();
  });
});

describe('Ohne Schreibrecht (LLH-1130, 2.5)', () => {
  const ohneBedienung = () => {
    expect(screen.queryByRole('button', { name: /Sichtung R-007/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /R-007 sichten/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Verbleib erfassen/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aktionen zu R-007' })).toBeNull();
    // Die Zeilenaktionsspalte entfällt ganz (M45), keine leere Spalte „Aktionen“.
    expect(screen.queryByRole('columnheader', { name: 'Aktionen' })).toBeNull();
  };

  it('Beobachter: „Nur Ansicht“ mit Grund über der Liste, keine Bedienelemente in den Zeilen', async () => {
    render(() => [r007, { ...r007, id: 71, registrier_nr: 9, aktuelle_sichtung: null }], {
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    await screen.findByText('R-007');
    const hinweis = await screen.findByRole('status');
    expect(hinweis).toHaveTextContent('Nur Ansicht');
    expect(hinweis).toHaveTextContent('ohne Schreibrecht in Betroffene');
    // Der Hinweis steht über der Liste.
    const liste = screen.getByRole('region', { name: 'Personen' });
    expect(hinweis.compareDocumentPosition(liste) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    ohneBedienung();
    expect(screen.queryByRole('button', { name: /R-009 sichten/ })).toBeNull();
    // Die Sichtung bleibt als Anzeige stehen.
    expect(within(zeile('R-007')).getByText('SK II')).toBeInTheDocument();
  });

  it('abgeschlossener Einsatz: „Einsatz abgeschlossen“, keine Bedienelemente', async () => {
    render(() => [r007], { status: 'abgeschlossen' });
    await screen.findByText('R-007');
    expect(await screen.findByText('Einsatz abgeschlossen')).toBeInTheDocument();
    ohneBedienung();
  });

  it('unter md: keine Bedienelemente in der Karte', async () => {
    setzeViewportBreite(390);
    render(() => [r007], { meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') });
    await screen.findByText('R-007');
    expect(await screen.findByText('ohne Schreibrecht in Betroffene')).toBeInTheDocument();
    ohneBedienung();
  });
});

/**
 * Kontextmenü (LLH-1599, design.md Kontext): Personen speisen `karte.weitere` der `Datensicht` aus
 * dem Zeilenmenü und haben das Kontextmenü seit LLH-1596. Hier nur der Nachweis.
 */
describe('Kontextmenü der Personenzeile (LLH-1599)', () => {
  it('Rechtsklick zeigt die Einträge des Zeilenmenüs; die Wahl öffnet nicht die Detailseite', async () => {
    const user = userEvent.setup();
    render(() => [r007]);
    await screen.findByRole('button', { name: 'Aktionen zu R-007' });
    const zellen = within(zeile('R-007')).getAllByRole('cell');
    const menue = await oeffneKontextmenue(zellen[zellen.length - 2]);
    expect(eintraegeVon(menue).slice(-4)).toEqual([
      'Sichten',
      'Verbleib erfassen',
      'In UHS aufnehmen',
      'Auf Lagekarte verorten',
    ]);
    await user.click(within(menue).getByRole('menuitem', { name: 'Verbleib erfassen' }));
    expect(screen.queryByText('Detailseite')).toBeNull();
  });
});

/**
 * Der Aufenthalt in einer UHS aus der Liste (LLH-2414, Paket G aus LLH-2275; Entscheidung
 * 05.12.2026): Stift neben dem UHS-Link öffnet „Verlegen“, das Zeilenmenü trägt „In UHS aufnehmen“
 * bzw. „Verlegen“ und „Austragen“; „UHS anlegen“ springt in die Erfassung und kommt zurück.
 */
describe('UHS aus der Zeile (LLH-2414)', () => {
  const bhp50 = {
    id: 5,
    einsatz_id: 1,
    bezeichnung: 'BHP 50',
    typ: 'behandlungsplatz',
    status: 'aktiv',
    abschnitt_id: null,
    standort: null,
    notiz: null,
    storniert_at: null,
  };
  const inUhs: Person = { ...r007, aktuelle_uhs_id: 5, aktueller_platz_id: null };
  const belegungAntwort = (art: string) =>
    HttpResponse.json(
      {
        id: 33,
        einsatz_id: 1,
        person_id: 70,
        uhs_id: 5,
        platz_id: null,
        art,
        notiz: null,
        zeitpunkt_at: '2026-12-05 10:00:00',
        erfasst_von: 1,
      },
      { status: 201 },
    );
  function mitUhs(gesendet: unknown[] = [], antwort?: () => Response) {
    server.use(
      http.get('/api/incidents/:einsatzId/uhs', () => HttpResponse.json([bhp50])),
      http.get('/api/incidents/1/uhs/5', () =>
        HttpResponse.json({
          ...bhp50,
          plaetze: [
            {
              id: 20,
              uhs_id: 5,
              bezeichnung: 'Bett 1',
              typ: 'bett',
              verfuegbarkeit: 'frei',
              reserviert_fuer_person_id: null,
              storniert_at: null,
            },
          ],
          belegungen: [],
          kraefte: [],
          material: [],
          plan: null,
        }),
      ),
      http.post('/api/incidents/1/persons/70/uhs-occupancy', async ({ request }) => {
        const body = (await request.json()) as { art: string };
        gesendet.push(body);
        return antwort ? antwort() : belegungAntwort(body.art);
      }),
    );
  }

  it('nimmt aus dem Zeilenmenü in eine UHS auf, mit Platz', async () => {
    const gesendet: unknown[] = [];
    mitUhs(gesendet);
    const user = userEvent.setup();
    render(() => [r007]);
    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    const menue = await offenesMenue();
    await user.click(within(menue).getByRole('menuitem', { name: 'In UHS aufnehmen' }));
    const dialog = await screen.findByRole('dialog', { name: 'In UHS aufnehmen' });
    await user.click(within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ }));
    await user.click(await screen.findByTitle('BHP 50'));
    await user.click(await within(dialog).findByRole('combobox', { name: /Platz/ }));
    await user.click(await screen.findByTitle('Bett 1'));
    await user.click(within(dialog).getByRole('button', { name: 'Aufnehmen' }));
    await waitFor(() =>
      expect(gesendet).toEqual([
        expect.objectContaining({ art: 'eintritt', uhs_id: 5, platz_id: 20 }),
      ]),
    );
  });

  // Eine eigene Rolle ohne Schreibrecht in Unfallhilfsstellen (LLH-2525): Aufnehmen, Verlegen
  // und Austragen belegen die UHS, der Server lehnte mit 403 ab. Die Wege fehlen; der Rest des
  // Menüs und der Verweis auf die UHS bleiben.
  it('eigene Rolle ohne Schreibrecht in der UHS: keine UHS-Wege in Menü und Zelle', async () => {
    mitUhs();
    const user = userEvent.setup();
    render(() => [inUhs], { meine_rechte: ['module:personen:write'] });
    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    const menue = await offenesMenue();
    const namen = within(menue)
      .getAllByRole('menuitem')
      .map((e) => e.textContent);
    expect(namen).toContain('Auf Lagekarte verorten');
    expect(namen).not.toContain('Verlegen');
    expect(namen).not.toContain('Austragen');
    expect(screen.queryByRole('button', { name: 'UHS zu R-007 bearbeiten' })).toBeNull();
  });

  it('der Stift neben der UHS öffnet „Verlegen“ mit der UHS vorgewählt', async () => {
    mitUhs();
    const user = userEvent.setup();
    render(() => [inUhs]);
    await user.click(await screen.findByRole('button', { name: 'UHS zu R-007 bearbeiten' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verlegen' });
    await waitFor(() =>
      expect(
        within(dialog)
          .getByRole('combobox', { name: /Unfallhilfsstelle/ })
          .closest('.ant-select'),
      ).toHaveTextContent('BHP 50'),
    );
    // Der Stift ist kein Zeilenklick.
    expect(screen.queryByText('Detailseite')).toBeNull();
  });

  it('der Dialog schließt auch, wenn die Person dieselbe Kennung wie der Einsatz trägt', async () => {
    // Regression: der Dialog trug `key={person.id}` neben Geschwistern mit `key={einsatzId}`;
    // Person 1 in Einsatz 1 ergab doppelte Schlüssel, „Abbrechen“ schloss ihn nicht mehr.
    mitUhs();
    const user = userEvent.setup();
    render(() => [{ ...inUhs, id: 1 }]);
    await user.click(await screen.findByRole('button', { name: 'UHS zu R-007 bearbeiten' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verlegen' });
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Verlegen' })).toBeNull());
  });

  it('gesperrtes Modul Unfallhilfsstellen: Einträge gesperrt mit Grund, kein Stift', async () => {
    mitUhs();
    server.use(
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ unfallhilfsstellen: { zugriff: false } })),
      ),
    );
    const user = userEvent.setup();
    render(() => [inUhs]);
    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    const menue = await offenesMenue();
    await waitFor(() =>
      expect(
        within(menue).getByRole('menuitem', { name: 'Austragen (Keine Berechtigung)' }),
      ).toHaveAttribute('aria-disabled', 'true'),
    );
    expect(
      within(menue).getByRole('menuitem', { name: 'Verlegen (Keine Berechtigung)' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('button', { name: 'UHS zu R-007 bearbeiten' })).toBeNull();
  });

  it('„Austragen“ aus dem Zeilenmenü; eine Ablehnung steht an der Zeile', async () => {
    const gesendet: unknown[] = [];
    mitUhs(gesendet, () => abgelehnt('Bereits entlassen', 409));
    const user = userEvent.setup();
    render(() => [inUhs]);
    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    const menue = await offenesMenue();
    expect(eintraegeMenue(menue)).toEqual([
      'Sichten',
      'Verbleib erfassen',
      'Verlegen',
      'Austragen',
      'Auf Lagekarte verorten',
    ]);
    await user.click(within(menue).getByRole('menuitem', { name: 'Austragen' }));
    await waitFor(() => expect(gesendet).toEqual([{ art: 'austritt' }]));
    expect(await within(zeile('R-007')).findByText(/Bereits entlassen/)).toBeInTheDocument();
  });

  it('„UHS anlegen“ springt mit Namen und Rückweg in die Erfassung', async () => {
    mitUhs();
    const user = userEvent.setup();
    render(() => [r007]);
    await user.click(await screen.findByRole('button', { name: 'Aktionen zu R-007' }));
    const menue = await offenesMenue();
    await user.click(within(menue).getByRole('menuitem', { name: 'In UHS aufnehmen' }));
    const dialog = await screen.findByRole('dialog', { name: 'In UHS aufnehmen' });
    const feld = within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ });
    await user.click(feld);
    await user.type(feld, 'BHP 2');
    await user.click(await screen.findByTitle('„BHP 2“ als UHS anlegen'));
    expect(await screen.findByText('UHS-Liste')).toBeInTheDocument();
    expect(screen.getByTestId('ort')).toHaveTextContent(
      '/einsaetze/1/unfallhilfsstellen/liste?neu=1&bezeichnung=BHP%202&aufnahme=70&aufnahme_von=liste',
    );
  });

  it('der Rückweg öffnet den Dialog der Person mit der neuen UHS', async () => {
    mitUhs();
    render(() => [r007], {}, '/einsaetze/1/personen?aufnahme_uhs=5&aufnahme_person=70');
    const dialog = await screen.findByRole('dialog', { name: 'In UHS aufnehmen' });
    await waitFor(() =>
      expect(
        within(dialog)
          .getByRole('combobox', { name: /Unfallhilfsstelle/ })
          .closest('.ant-select'),
      ).toHaveTextContent('BHP 50'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/personen$/),
    );
  });

  // LLH-2506: der Rückweg-Dialog wartet auf die Freigabe des Moduls, statt „unbekannt“ als offen zu
  // lesen; kommt sie gesperrt, verfällt der Auftrag, ohne dass der Dialog je aufging.
  it('der Rückweg wartet auf die Freigabe und öffnet bei gesperrtem Modul nichts', async () => {
    mitUhs();
    let freigeben!: () => void;
    const freigabe = new Promise<void>((r) => {
      freigeben = r;
    });
    server.use(
      http.get('/api/incidents/1/module-access', async () => {
        await freigabe;
        return HttpResponse.json(freigabenFixture({ unfallhilfsstellen: { zugriff: false } }));
      }),
    );
    render(() => [r007], {}, '/einsaetze/1/personen?aufnahme_uhs=5&aufnahme_person=70');
    try {
      await screen.findByText('R-007');
      await new Promise((r) => setTimeout(r, 100));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByTestId('ort')).toHaveTextContent('aufnahme_uhs=5');
    } finally {
      freigeben();
    }
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/personen$/),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

const eintraegeMenue = (menue: HTMLElement) =>
  within(menue)
    .getAllByRole('menuitem')
    .map((e) => e.textContent);
