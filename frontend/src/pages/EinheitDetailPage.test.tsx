import { ganzerText } from '../test/kuerzel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EINHEIT_NAME_MAX } from '../api/eingabegrenzen';
import { delay, http, HttpResponse, type HttpHandler } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import { erwarteNichtGefunden, MarkenRahmen } from '../test/nichtGefunden';
import { einsatzKeys } from '../api/queryKeys';
import EinheitDetailPage from './EinheitDetailPage';
import { einsatzFixture, freigabenFixture } from '../test/fixtures';
import { rechteFuer } from '../test/rechte';

/**
 * Einheit-Ansicht (LLH-1036, Spec `einheit-ansicht`) über die ganze Kette bis zur Anfrage: jede
 * Zeile schickt genau ihr Feld, Zeichen über den Lageweg, Auflösen als letztes Paneel, Fehler am
 * Ort, der Wechsel der Einheit räumt. Was eine Zeile dem Handler gibt, belegen die Tests unter
 * `pages/einheit/`.
 */

const tmoSprechgruppe = {
  id: 7,
  einsatz_id: 1,
  einsatz_lokal: false,
  bezeichnung: '412_F_DRK',
  betriebsart: 'TMO' as const,
  hinweis: null,
  aktiv: true,
  sortier: 0,
};
const dmoSprechgruppe = {
  id: 8,
  einsatz_id: 1,
  einsatz_lokal: false,
  bezeichnung: 'DMO 31',
  betriebsart: 'DMO' as const,
  hinweis: null,
  aktiv: true,
  sortier: 1,
};

const einsatz = einsatzFixture({ bezeichnung: 'Lage' });

const einheiten = [
  {
    id: 10,
    einsatz_id: 1,
    abschnitt_id: null,
    abschnitt_name: null,
    ueber_einheit_id: null,
    typ_id: 1,
    typ_label: 'Zug',
    name: '1. Zug',
    fuehrer_id: null,
    fuehrer_name: null,
    funkrufname: null,
    bemerkung: null,
    sortier: 0,
    soll: { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 },
    ist: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
    ist_kumuliert: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
    status: { quelle: 'ohne', status: null, seit: null, verteilung: [] },
    personal_mitglieder: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    sprechgruppen: [tmoSprechgruppe],
    tz_fachaufgabe: null,
    tz_organisation: null,
  },
];

function handlers(rolle = 'einsatzleitung', status = 'aktiv') {
  return [
    http.get('/api/incidents/1', () =>
      HttpResponse.json({
        ...einsatz,
        meine_rolle: rolle,
        meine_rechte: rechteFuer(rolle),
        status,
      }),
    ),
    http.get('/api/incidents/1/units', () => HttpResponse.json(einheiten)),
    http.get('/api/incidents/1/sectors', () =>
      HttpResponse.json([
        { id: 3, name: 'EA Nord' },
        { id: 4, name: 'EA Süd' },
      ]),
    ),
    http.get('/api/unit-types', () =>
      HttpResponse.json([
        { id: 1, label: 'Zug', soll: { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 }, sortier: 40 },
      ]),
    ),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
    http.get('/api/incidents/1/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/1/material', () => HttpResponse.json([])),
    // Namen der Orte im Angebot von „Material zuordnen …“ (LLH-1225 D8).
    http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
    // Stamm im Dienst (Gruppe „Aus dem Stamm“, LLH-1036 Teil II): leer.
    http.get('/api/personnel', () => HttpResponse.json([])),
    http.get('/api/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/1/talk-groups', () =>
      HttpResponse.json([tmoSprechgruppe, dmoSprechgruppe]),
    ),
    // Arbeitsplatz (LLH-2542): Kataloge der Personen rechts, Schichten für „Ablösen“, Rückmeldungen
    // der Gliederung.
    http.get('/api/personnel-statuses', () => HttpResponse.json([])),
    http.get('/api/qualifications', () => HttpResponse.json([])),
    http.get('/api/incidents/1/reliefs', () => HttpResponse.json([])),
    http.get('/api/incidents/1/reports/check-ins', () => HttpResponse.json([])),
    http.get('/api/vehicle-statuses', () =>
      HttpResponse.json([
        {
          id: 102,
          label: '2 – Frei auf Wache',
          kategorie: 'verfuegbar',
          farbe: null,
          fms_anker: 2,
          sortier: 2,
        },
      ]),
    ),
  ];
}

function rendere(route = '/einsaetze/1/einheiten/10', marke = { current: false }) {
  return renderMitProviders(
    <MarkenRahmen marke={marke}>
      <Routes>
        <Route path="/einsaetze/:id/einheiten/:einheitId" element={<EinheitDetailPage />} />
        <Route path="/einsaetze/:id/einheiten" element={<div>Gliederung</div>} />
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<div>Tafel</div>} />
      </Routes>
    </MarkenRahmen>,
    { route },
  );
}

/**
 * Wie `rendere`, aber mit Abweichungen vorn: `server.use` reiht in Übergabereihenfolge ein und der
 * erste Treffer gewinnt — andersherum schluckte der grüne Boden aus {@link handlers} jede
 * Abweichung.
 */
function zeige(...abweichungen: HttpHandler[]) {
  server.use(...abweichungen, ...handlers());
  return rendere();
}

/**
 * Zeichnet die Bodies einer Schreibroute auf und spielt den Server: `liste` liefert die Einheiten
 * erst im geladenen Stand, nach jedem Schreiben im fortgeschriebenen Serverstand — wie nach der
 * Invalidierung. `serverStand` darf vom geladenen abweichen (fremde Änderung).
 */
function zeichneAuf(
  methode: 'patch' | 'put',
  pfad: string,
  serverStand: Record<string, unknown>,
  geladenerStand: Record<string, unknown> = serverStand,
) {
  const bodies: Record<string, unknown>[] = [];
  let aktuell = { ...serverStand };
  let geladen = geladenerStand;
  const handler = http[methode](pfad, async ({ request }) => {
    // Die Tests vergleichen die Änderung; den Altwert (`erwartet`, LLH-1831) prüfen eigene Tests.
    const { erwartet: _erwartet, ...body } = (await request.json()) as Record<string, unknown>;
    void _erwartet;
    bodies.push(body);
    aktuell = { ...aktuell, ...body };
    geladen = aktuell;
    return HttpResponse.json(aktuell);
  });
  const liste = http.get('/api/incidents/1/units', () => HttpResponse.json([geladen]));
  return { bodies, handler, liste };
}

/**
 * Öffnet ein antd-`Select` über seinen Platzhalter. Nicht per `getByText(platzhalter)` + Klick: der
 * Platzhalter-Knoten trägt `pointer-events: none`, und `userEvent` verweigert dort die Interaktion.
 * Gegriffen wird die `combobox`-Rolle innerhalb des Feldes.
 */
async function oeffneAuswahl(container: HTMLElement, platzhalter: string) {
  // Die Zuordnen-Auswahl erscheint erst mit den Modulfreigaben.
  const feld = await waitFor(() => {
    const f = [...container.querySelectorAll<HTMLElement>('.ant-select')].find((s) =>
      s.textContent?.includes(platzhalter),
    );
    expect(f, `Auswahlfeld „${platzhalter}" nicht gefunden`).toBeTruthy();
    return f!;
  });
  await userEvent.click(within(feld).getByRole('combobox'));
}

async function waehleAus(container: HTMLElement, platzhalter: string, eintrag: string) {
  await oeffneAuswahl(container, platzhalter);
  await userEvent.click(
    await screen.findByText(
      (_, el) =>
        typeof el?.className === 'string' &&
        el.className.includes('ant-select-item-option-content') &&
        el.textContent === eintrag,
    ),
  );
}

const paneel = (titel: string) => screen.getByRole('region', { name: titel });
const BESATZUNG = 'Fahrzeuge und Besatzung';
/** Zeile einer Person, eines Fahrzeugs oder eines Materialpostens. */
// Der Rückgängig-Hinweis nennt den Namen auch (LLH-1722): gesucht wird nur in den Zeilen.
const zeileVon = (text: string) =>
  screen
    .getAllByText(text, { exact: false })
    .map((t) =>
      t.closest(
        '[data-lfh="einheit-person"], [data-lfh="einheit-fahrzeug"], [data-lfh="material-am-ort-zeile"]',
      ),
    )
    .find((z) => z != null) as HTMLElement;

/**
 * Mitglieder einer Einheit, wie sie das Einheit-DTO und die Einsatzlisten tragen (die Besatzung
 * rechnet aus den Listen, `mittelDerEinheit`).
 */
interface Mitglied {
  ep_id: number;
  name: string;
  staerke_position: 'fuehrer' | 'unterfuehrer' | 'mannschaft' | null;
  ist_fuehrer: boolean;
  fahrzeug_id?: number | null;
}
function mitMitgliedern(
  personen: Mitglied[],
  fahrzeuge: { ef_id: number; funkrufname: string; fahrzeugtyp: string | null }[] = [],
  material: { em_id: number; bezeichnung: string; menge: number; status: string }[] = [],
) {
  const einheit = {
    ...einheiten[0],
    fuehrer_id: personen.find((p) => p.ist_fuehrer)?.ep_id ?? null,
    personal_mitglieder: personen.map((p) => ({
      ep_id: p.ep_id,
      name: p.name,
      staerke_position: p.staerke_position,
      ist_fuehrer: p.ist_fuehrer,
    })),
    fahrzeug_mitglieder: fahrzeuge,
    material_mitglieder: material,
  };
  return {
    einheit,
    handler: [
      http.get('/api/incidents/1/units', () => HttpResponse.json([einheit])),
      http.get('/api/incidents/1/personnel', () =>
        HttpResponse.json(
          personen.map((p) => ({
            id: p.ep_id,
            name: p.name,
            einheit_id: 10,
            fahrzeug_id: p.fahrzeug_id ?? null,
            staerke_position: p.staerke_position,
          })),
        ),
      ),
      http.get('/api/incidents/1/vehicles', () =>
        HttpResponse.json(
          fahrzeuge.map((f) => ({
            id: f.ef_id,
            funkrufname: f.funkrufname,
            fahrzeugtyp: f.fahrzeugtyp,
            einheit_id: 10,
          })),
        ),
      ),
    ],
  };
}

/** Das zuletzt geöffnete Menü einer Person (jede Person hat ihr eigenes Portal). */
/** Wählt im ⋮ eines Fahrzeugs (LLH-1722). */
async function waehleImFahrzeugMenue(funkrufname: string, eintrag: string) {
  await userEvent.click(
    screen.getByRole('button', { name: `Aktionen zu Fahrzeug ${funkrufname}` }),
  );
  const menue = await waitFor(() => {
    const offen = document.querySelectorAll<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    expect(offen.length).toBeGreaterThan(0);
    return offen[offen.length - 1];
  });
  await userEvent.click(within(menue).getByText(eintrag));
}

async function waehleImMenue(name: string, eintrag: string) {
  await userEvent.click(screen.getByRole('button', { name: `Aktionen zu Person ${name}` }));
  const menue = await waitFor(() => {
    const offen = document.querySelectorAll<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    expect(offen.length).toBeGreaterThan(0);
    return offen[offen.length - 1];
  });
  await userEvent.click(within(menue).getByText(eintrag));
}

/** Paneele je Reiter des Arbeitsplatzes (LLH-2542), in ihrer Folge. */
const PANEELE_ANGABEN = [
  'Kopfdaten',
  'Aufträge',
  'Funk',
  'Telefon und weitere Verbindungen',
  'Taktisches Zeichen',
  'Einheit auflösen oder stornieren',
];

/** Wechselt im Arbeitsplatz auf einen Reiter (LLH-2542). */
async function reiter(name: 'Besatzung' | 'Angaben' | 'Material' | 'Zeitachse') {
  fireEvent.click(await screen.findByRole('tab', { name }));
  await waitFor(() =>
    expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true'),
  );
}

describe('EinheitDetailPage · die Route selbst', () => {
  it('nennt die Stärke-Position als Marke, ohne den Satz „als Führer gezählt“ (D9)', async () => {
    const { handler } = mitMitgliedern([
      { ep_id: 1, name: 'Max Mustermann', staerke_position: 'fuehrer', ist_fuehrer: false },
      { ep_id: 2, name: 'Uwe Unter', staerke_position: 'unterfuehrer', ist_fuehrer: false },
      { ep_id: 3, name: 'Nora Platzhalter', staerke_position: 'mannschaft', ist_fuehrer: false },
    ]);
    zeige(...handler);
    await reiter('Angaben');
    await screen.findByText('Max Mustermann');
    expect(zeileVon('Max Mustermann')).toHaveTextContent(/^FMax Mustermann/);
    expect(zeileVon('Uwe Unter')).toHaveTextContent(/^UFUwe Unter/);
    expect(zeileVon('Nora Platzhalter')).toHaveTextContent(/^MNora Platzhalter/);
    // Die Lücke zeigt die leere Zeile „Einheitsführer eintragen“ im Kopf, nicht ein Satz je Person.
    expect(screen.queryByText(/als Führer gezählt/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Einheitsführer eintragen' })).toBeInTheDocument();
  });

  it('zeigt die Kopfdaten der adressierten Einheit, ohne Formular und ohne Speichern-Leiste', async () => {
    server.use(...handlers());
    const { container } = rendere();
    await reiter('Angaben');
    expect(await screen.findByRole('heading', { name: '1. Zug', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Name bearbeiten' })).toHaveAccessibleDescription(
      '1. Zug',
    );
    expect(container.querySelector('form')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
  });

  it('der Name nimmt nicht mehr Zeichen an als der Server (Spec eingabegrenzen)', async () => {
    server.use(...handlers());
    rendere();
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Name bearbeiten' }));
    const feld = screen.getByRole('textbox', { name: 'Name' });
    expect(feld).toHaveValue('1. Zug');
    expect(feld).toHaveAttribute('maxLength', String(EINHEIT_NAME_MAX));
  });

  // LLH-2542: vier Reiter; Besatzung zuerst, die Angaben (Kopfdaten bis Auflösen) gesammelt.
  it('die Reiter stehen als Besatzung · Angaben · Material · Zeitachse, Besatzung zuerst', async () => {
    server.use(...handlers());
    rendere();
    const leiste = await screen.findByRole('tablist', { name: 'Bereich der Einheit' });
    expect(
      within(leiste)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['Besatzung', 'Angaben', 'Material', 'Zeitachse']);
    expect(within(leiste).getByRole('tab', { name: 'Besatzung' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('heading', { name: BESATZUNG, level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Kopfdaten' })).toBeNull();
  });

  it('der Reiter „Angaben“ trägt alle bisherigen Angaben in der Folge aus D2', async () => {
    server.use(...handlers());
    rendere();
    await reiter('Angaben');
    await screen.findByRole('region', { name: 'Einheit auflösen oder stornieren' });
    const titel = screen
      .getAllByRole('region')
      .map((r) => r.querySelector('h2')?.textContent ?? '')
      .filter((t) => PANEELE_ANGABEN.includes(t));
    expect(titel).toEqual(PANEELE_ANGABEN);
  });

  it('der Reiter steht in der Adresse, eine offene Angabe bleibt beim Wechsel eingehängt', async () => {
    server.use(...handlers());
    rendere('/einsaetze/1/einheiten/10?reiter=zeitachse');
    expect(await screen.findByRole('tab', { name: 'Zeitachse' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await reiter('Angaben');
    const kopf = await screen.findByRole('region', { name: 'Kopfdaten' });
    await reiter('Besatzung');
    // Ausgeblendet, nicht ausgehängt: der Knoten bleibt im Dokument.
    expect(kopf).toBeInTheDocument();
    expect(kopf.closest('[role="tabpanel"]')).toHaveAttribute('hidden');
  });

  it('eine unbekannte Einheiten-Kennung meldet das und führt zurück, statt einen Ausfall zu behaupten', async () => {
    // Die Liste kommt an, die Einheit ist nicht darin — ein anderer Fall als „Abruf gescheitert",
    // mit eigenem Wortlaut samt Weg zurück.
    server.use(...handlers());
    rendere('/einsaetze/1/einheiten/999');
    expect(await screen.findByText(/gibt es nicht \(mehr\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zur Tafel' })).toBeInTheDocument();
    // Titel und Rückweg genügen; keine Vermutung über die Ursache als Satz (LFH-1078).
    expect(screen.queryByText(/aufgelöst worden/)).not.toBeInTheDocument();
  });

  // Spec `seiten-zustaende`, „Ein Muster für ein Objekt, das es nicht gibt“ (LLH-1827, D4).
  it('eine unbekannte Einheit setzt die Marke: der Rahmen merkt die Adresse nicht als letzten Ort', async () => {
    const marke = { current: false };
    server.use(...handlers());
    rendere('/einsaetze/1/einheiten/999', marke);
    expect(await screen.findByText('Diese Einheit gibt es nicht (mehr)')).toBeInTheDocument();
    expect(marke.current).toBe(true);
  });

  it('eine vorhandene Einheit setzt die Marke nicht', async () => {
    const marke = { current: false };
    server.use(...handlers());
    rendere('/einsaetze/1/einheiten/10', marke);
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(marke.current).toBe(false);
  });

  it('eine ungültige Kennung zeigt das Muster, statt still zur Tafel umzuleiten', async () => {
    server.use(...handlers());
    rendere('/einsaetze/1/einheiten/abc');
    await erwarteNichtGefunden({
      titel: 'Diese Einheit gibt es nicht (mehr)',
      knopf: 'Zur Tafel',
      liste: 'Tafel',
    });
  });

  it('trägt das Stärke-Etikett in BOS-Fachsprache', async () => {
    server.use(...handlers());
    rendere();
    await reiter('Angaben');
    expect(await screen.findByText(ganzerText('Soll-Stärke (F/UF/M//Σ)'))).toBeInTheDocument();
    // Keine Eingaberegel als Satz: die Summe zeigt `StaerkeEingabe` live (LFH-1078).
    expect(screen.queryByText(/alle drei Werte/)).not.toBeInTheDocument();
  });

  it('Besatzung und Material stehen in eigenen Paneelen, ohne Erklärsatz (LFH-1078)', async () => {
    server.use(...handlers());
    rendere();
    await screen.findByRole('heading', { name: BESATZUNG, level: 2 });
    expect(screen.queryByRole('heading', { name: 'Personal', level: 2 })).toBeNull();
    await reiter('Material');
    expect(await screen.findByRole('heading', { name: 'Material', level: 2 })).toBeInTheDocument();
    expect(screen.queryByText(/wirken sofort|nichts zu speichern/)).not.toBeInTheDocument();
  });
});

/**
 * Aufgelöste Einheit (LLH-1266, Spec `einheit-ansicht`, „Aufgelöste Einheit nur lesend“): steht sie
 * nicht unter den aktiven, fragt die Seite die aufgelösten und zeigt sie lesend.
 */
describe('EinheitDetailPage · aufgelöste Einheit lesend (LLH-1266)', () => {
  const aufgeloest = {
    ...einheiten[0],
    id: 20,
    name: 'Florian 1',
    typ_label: 'Gruppe',
    sprechgruppen: [],
    soll: null,
    ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    aufgeloest_at: '2026-10-13 13:00:00',
    aufgeloest_von: 1,
    letzte_besetzung: {
      personal: [
        { ep_id: 1, name: 'Anna Beck', ist_fuehrer: true, auf_fahrzeug_id: 30 },
        { ep_id: 2, name: 'Ben Kurz', ist_fuehrer: false },
      ],
      fahrzeuge: [{ ef_id: 30, funkrufname: 'Florian 1-83-1', fahrzeugtyp: 'RTW' }],
      material: [{ em_id: 40, bezeichnung: 'Wolldecke', menge: 20 }],
    },
  };

  /** Liefert unter `?aufgeloeste=1` die aufgelösten und zählt die Abrufe. */
  function mitAufgeloesten(liste: unknown[]) {
    const abrufe = { anzahl: 0 };
    const handler = http.get('/api/incidents/1/units', ({ request }) => {
      if (new URL(request.url).searchParams.get('aufgeloeste') !== '1') return undefined;
      abrufe.anzahl += 1;
      return HttpResponse.json(liste);
    });
    return { handler, abrufe };
  }

  it('öffnet die aufgelöste Einheit lesend: Kopf „aufgelöst“, Besatzung, Material, kein Bedienelement', async () => {
    const { handler } = mitAufgeloesten([aufgeloest]);
    server.use(handler, ...handlers());
    rendere('/einsaetze/1/einheiten/20');
    expect(await screen.findByRole('heading', { name: 'Florian 1', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText(/aufgelöst/).length).toBeGreaterThan(0);
    expect(await screen.findByRole('link', { name: 'Anna Beck' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Florian 1-83-1' })).toBeInTheDocument();
    expect(screen.getByText('Wolldecke')).toBeInTheDocument();
    // Mit Schreibrecht, und doch nur Links: kein Knopf, keine Eingabe, kein Auflösen.
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="kraft-zeitachse"]')).not.toBeNull(),
    );
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Einheit auflösen oder stornieren' })).toBeNull();
  });

  it('vor dem Festhalten aufgelöst: der Satz „nicht festgehalten“ statt Besatzung und Material', async () => {
    const { handler } = mitAufgeloesten([{ ...aufgeloest, letzte_besetzung: undefined }]);
    server.use(handler, ...handlers());
    rendere('/einsaetze/1/einheiten/20');
    expect(await screen.findByText(/Letzte Besetzung nicht festgehalten/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Material' })).toBeNull();
    expect(screen.queryByText('Anna Beck')).toBeNull();
  });

  it('ohne Freigabe Personal und Fahrzeuge stehen die Namen als Text', async () => {
    const { handler } = mitAufgeloesten([aufgeloest]);
    server.use(
      handler,
      http.get('/api/incidents/:einsatzId/module-access', () =>
        HttpResponse.json(
          freigabenFixture({ personal: { zugriff: false }, fahrzeuge: { zugriff: false } }),
        ),
      ),
      ...handlers(),
    );
    rendere('/einsaetze/1/einheiten/20');
    expect(await screen.findByText('Anna Beck')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Anna Beck' })).toBeNull());
    expect(screen.queryByRole('link', { name: 'Florian 1-83-1' })).toBeNull();
    expect(screen.getByText('Florian 1-83-1')).toBeInTheDocument();
  });

  it('eine veraltete Liste der aufgelösten im Cache zeigt nie „gibt es nicht (mehr)“', async () => {
    // Die Gliederung hat die aufgelösten geladen, als die Einheit noch aktiv war (Review LLH-1266).
    const client = neuerQueryClient();
    client.setQueryDefaults(einsatzKeys.einheitenAufgeloeste(1), { gcTime: Infinity });
    client.setQueryData(einsatzKeys.einheitenAufgeloeste(1), []);
    let aktivGeladen = false;
    server.use(
      http.get('/api/incidents/1/units', async ({ request }) => {
        if (new URL(request.url).searchParams.get('aufgeloeste') !== '1') {
          aktivGeladen = true;
          return HttpResponse.json(einheiten);
        }
        await delay(200);
        return HttpResponse.json([aufgeloest]);
      }),
      ...handlers(),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten/:einheitId" element={<EinheitDetailPage />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten/20', client },
    );
    await waitFor(() => expect(aktivGeladen).toBe(true));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByText(/gibt es nicht \(mehr\)/)).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Florian 1', level: 1 })).toBeInTheDocument();
  });

  it('gescheiterter Neuabruf des Einsatzes: die aufgelöste Einheit bleibt, Hinweis zeigt den alten Stand (LLH-1975)', async () => {
    const { handler } = mitAufgeloesten([aufgeloest]);
    server.use(handler, ...handlers());
    const { client } = rendere('/einsaetze/1/einheiten/20');
    await screen.findByRole('heading', { name: 'Florian 1', level: 1 });

    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json({ error: 'kaputt' }, { status: 500 })),
    );
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.einsatz(1) }));

    expect(
      await screen.findByText('Aktualisierung fehlgeschlagen · Stand womöglich veraltet'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Florian 1', level: 1 })).toBeInTheDocument();
    expect(screen.queryByText('Einsatz nicht gefunden oder kein Zugriff')).toBeNull();
  });

  it('gescheiterte Gliederung mit altem Stand ohne die Einheit: Fehlerseite statt „gibt es nicht (mehr)“ (LLH-1975)', async () => {
    const client = neuerQueryClient();
    client.setQueryDefaults(einsatzKeys.einheiten(1), { gcTime: Infinity });
    client.setQueryData(einsatzKeys.einheiten(1), einheiten);
    server.use(
      http.get('/api/incidents/1/units', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
      ...handlers(),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten/:einheitId" element={<EinheitDetailPage />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten/20', client },
    );
    expect(await screen.findByText('Gliederung konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText(/gibt es nicht \(mehr\)/)).toBeNull();
  });

  it('eine aktive Einheit fragt die aufgelösten nicht ab', async () => {
    const { handler, abrufe } = mitAufgeloesten([aufgeloest]);
    server.use(handler, ...handlers());
    rendere('/einsaetze/1/einheiten/10');
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(abrufe.anzahl).toBe(0);
  });

  it('weder aktiv noch aufgelöst: „gibt es nicht (mehr)“ mit Weg zur Tafel', async () => {
    const { handler, abrufe } = mitAufgeloesten([aufgeloest]);
    server.use(handler, ...handlers());
    rendere('/einsaetze/1/einheiten/999');
    expect(await screen.findByText(/gibt es nicht \(mehr\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zur Tafel' })).toBeInTheDocument();
    expect(abrufe.anzahl).toBe(1);
  });
});

describe('EinheitDetailPage · eine Zeile, ein Feld (D1)', () => {
  it('Name: der PATCH trägt genau `name`, die Zeile zeigt den neuen Wert, Toast nennt die Angabe', async () => {
    const { bodies, handler, liste } = zeichneAuf(
      'patch',
      '/api/incidents/1/units/10',
      einheiten[0],
    );
    zeige(liste, handler);
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Name bearbeiten' }));
    const feld = screen.getByRole('textbox', { name: 'Name' });
    await userEvent.clear(feld);
    await userEvent.type(feld, '2. Zug{Enter}');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ name: '2. Zug' });
    expect(
      await screen.findByRole('button', { name: 'Name bearbeiten' }),
    ).toHaveAccessibleDescription('2. Zug');
    expect(await screen.findByText('Name gespeichert')).toBeInTheDocument();
  });

  it('Funkrufname geleert: der PATCH trägt genau `funkrufname: null`', async () => {
    const mitRufname = { ...einheiten[0], funkrufname: 'Heros 3/1' };
    const { bodies, handler } = zeichneAuf('patch', '/api/incidents/1/units/10', mitRufname);
    zeige(
      http.get('/api/incidents/1/units', () => HttpResponse.json([mitRufname])),
      handler,
    );
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Funkrufname bearbeiten' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Funkrufname' }));
    await userEvent.click(screen.getByRole('button', { name: 'Funkrufname speichern' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ funkrufname: null });
  });

  /**
   * Gegenprobe zum Vollersatz: ein anderer Arbeitsplatz setzt den Abschnitt, diese Seite hat noch
   * den alten Stand. Zwei Zeilen nacheinander schicken je nur ihr Feld; der fremde Abschnitt
   * bleibt am Server und steht nach der Antwort auch hier.
   */
  it('zwei Zeilen nacheinander aus altem Stand: der fremd geänderte Abschnitt bleibt', async () => {
    const { bodies, handler, liste } = zeichneAuf(
      'patch',
      '/api/incidents/1/units/10',
      { ...einheiten[0], abschnitt_id: 4, abschnitt_name: 'EA Süd' },
      einheiten[0],
    );
    zeige(liste, handler);
    await reiter('Angaben');
    expect(await screen.findByRole('button', { name: 'Abschnitt eintragen' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Name bearbeiten' }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await userEvent.clear(name);
    await userEvent.type(name, '2. Zug{Enter}');
    await waitFor(() => expect(bodies).toHaveLength(1));

    await userEvent.click(await screen.findByRole('button', { name: 'Funkrufname eintragen' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Funkrufname' }), 'Heros 3/1{Enter}');
    await waitFor(() => expect(bodies).toHaveLength(2));

    expect(bodies).toEqual([{ name: '2. Zug' }, { funkrufname: 'Heros 3/1' }]);
    expect(
      await screen.findByRole('button', { name: 'Abschnitt bearbeiten' }),
    ).toHaveAccessibleDescription('EA Süd');
  });

  it('„Als Einheitsführer“ im Menü der Person schickt genau `{ fuehrer_id }`', async () => {
    const { einheit, handler: mitglieder } = mitMitgliedern([
      { ep_id: 1, name: 'Max Mustermann', staerke_position: 'fuehrer', ist_fuehrer: false },
    ]);
    const { bodies, handler } = zeichneAuf('patch', '/api/incidents/1/units/10', einheit);
    zeige(...mitglieder, handler);
    await screen.findByText('Max Mustermann');
    await waehleImMenue('Max Mustermann', 'Als Einheitsführer');
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ fuehrer_id: 1 });
  });

  /**
   * Spielt die Einzelwege der Sprechgruppen (LLH-1265): `aufrufe` hält jede Anfrage als
   * „PUT 8“/„DELETE 7“ fest, die Liste liefert den fortgeschriebenen Stand. `ablehnen` nennt eine
   * Sprechgruppe, deren Zuordnung der Server ablehnt; ein PATCH landet in `patches`.
   */
  function sprechgruppenServer(start: number[], ablehnen?: number) {
    const katalog = [tmoSprechgruppe, dmoSprechgruppe];
    let ids = [...start];
    const aufrufe: string[] = [];
    const patches: unknown[] = [];
    const stand = () => ({
      ...einheiten[0],
      sprechgruppen: ids.map((id) => katalog.find((k) => k.id === id)),
    });
    return {
      aufrufe,
      patches,
      handler: [
        http.get('/api/incidents/1/units', () => HttpResponse.json([stand()])),
        http.put('/api/incidents/1/units/10/talk-groups/:sg', ({ params }) => {
          const sg = Number(params.sg);
          aufrufe.push(`PUT ${sg}`);
          if (sg === ablehnen) {
            return HttpResponse.json({ error: 'Sprechgruppe ist deaktiviert' }, { status: 422 });
          }
          if (!ids.includes(sg)) ids = [...ids, sg];
          return new HttpResponse(null, { status: 204 });
        }),
        http.delete('/api/incidents/1/units/10/talk-groups/:sg', ({ params }) => {
          const sg = Number(params.sg);
          aufrufe.push(`DELETE ${sg}`);
          ids = ids.filter((id) => id !== sg);
          return new HttpResponse(null, { status: 204 });
        }),
        http.patch('/api/incidents/1/units/10', async ({ request }) => {
          patches.push(await request.json());
          return HttpResponse.json(stand());
        }),
      ],
    };
  }

  it('Sprechgruppe hinzugefügt: genau eine Zuordnung über den Einzelweg, kein PATCH', async () => {
    const sg = sprechgruppenServer([7]);
    zeige(...sg.handler);
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Sprechgruppen bearbeiten' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Sprechgruppen' }));
    await userEvent.click(await screen.findByTitle('DMO 31'));
    await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppen speichern' }));
    expect(await screen.findByText('Sprechgruppen gespeichert')).toBeInTheDocument();
    expect(sg.aufrufe).toEqual(['PUT 8']);
    expect(sg.patches).toHaveLength(0);
    // Die Zeile zeigt nach dem Speichern den Serverstand mit beiden.
    await waitFor(() => expect(paneel('Funk')).toHaveTextContent('TMO 412_F_DRK · DMO 31'));
  });

  it('Sprechgruppen teilweise abgelehnt: Grund an der Zeile, gespeichert bleibt die erste Änderung', async () => {
    const sg = sprechgruppenServer([7], 8);
    zeige(...sg.handler);
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Sprechgruppen bearbeiten' }));
    const feld = screen.getByRole('combobox', { name: 'Sprechgruppen' }).closest('.ant-select')!;
    await waitFor(() =>
      expect(feld.querySelectorAll('.ant-select-selection-item')).toHaveLength(1),
    );
    await userEvent.click(feld.querySelector('.ant-select-clear')!);
    await userEvent.click(screen.getByRole('combobox', { name: 'Sprechgruppen' }));
    await userEvent.click(await screen.findByTitle('DMO 31'));
    await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppen speichern' }));

    expect(await within(paneel('Funk')).findByRole('alert')).toHaveTextContent(
      'Sprechgruppe ist deaktiviert',
    );
    // Erst gelöst, dann zugeordnet (D2); die Eingabe bleibt offen, kein Toast.
    expect(sg.aufrufe).toEqual(['DELETE 7', 'PUT 8']);
    expect(screen.getByRole('combobox', { name: 'Sprechgruppen' })).toBeInTheDocument();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    await userEvent.click(
      screen.getByRole('button', { name: 'Bearbeitung von Sprechgruppen abbrechen' }),
    );
    expect(
      await within(paneel('Funk')).findByRole('button', { name: 'Sprechgruppen eintragen' }),
    ).toBeInTheDocument();
  });

  /**
   * Nach einer Teilablehnung rückt der Vergleichsstand um das Gespeicherte vor (Review): 7 ist
   * gelöst, 8 abgelehnt; wer nun 7 wieder wählt, ordnet 7 neu zu, statt dass die Zeile ohne
   * Anfrage schließt.
   */
  it('nach Teilablehnung: erneutes Speichern schickt, was gegenüber dem Gespeicherten fehlt', async () => {
    const sg = sprechgruppenServer([7], 8);
    zeige(...sg.handler);
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Sprechgruppen bearbeiten' }));
    const feld = screen.getByRole('combobox', { name: 'Sprechgruppen' }).closest('.ant-select')!;
    await waitFor(() =>
      expect(feld.querySelectorAll('.ant-select-selection-item')).toHaveLength(1),
    );
    await userEvent.click(feld.querySelector('.ant-select-clear')!);
    await userEvent.click(screen.getByRole('combobox', { name: 'Sprechgruppen' }));
    await userEvent.click(await screen.findByTitle('DMO 31'));
    await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppen speichern' }));
    expect(await within(paneel('Funk')).findByRole('alert')).toHaveTextContent(
      'Sprechgruppe ist deaktiviert',
    );

    // 8 aufgeben, 7 zurück: genau eine Zuordnung für 7, die Zeile schließt mit 7.
    const offen = screen.getByRole('combobox', { name: 'Sprechgruppen' }).closest('.ant-select')!;
    await userEvent.click(offen.querySelector('.ant-select-clear')!);
    await userEvent.click(screen.getByRole('combobox', { name: 'Sprechgruppen' }));
    await userEvent.click(await screen.findByTitle('412_F_DRK'));
    await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppen speichern' }));
    await waitFor(() => expect(paneel('Funk')).toHaveTextContent('TMO 412_F_DRK'));
    expect(sg.aufrufe).toEqual(['DELETE 7', 'PUT 8', 'PUT 7']);
  });

  it('Zeichen: genau `tz_organisation` an den Lageweg, keine Koordinate', async () => {
    const zeichen = zeichneAuf('patch', '/api/incidents/1/units/10/position', einheiten[0]);
    const angaben = zeichneAuf('patch', '/api/incidents/1/units/10', einheiten[0]);
    zeige(zeichen.liste, zeichen.handler, angaben.handler);
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Organisation eintragen' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Organisation' }));
    await userEvent.click(await screen.findByTitle('THW'));
    await userEvent.click(screen.getByRole('button', { name: 'Organisation speichern' }));
    await waitFor(() => expect(zeichen.bodies).toHaveLength(1));
    expect(zeichen.bodies[0]).toEqual({ tz_organisation: 'thw' });
    expect(angaben.bodies).toHaveLength(0);
    // Das große Zeichen im Kopf trägt den gespeicherten Stand.
    await waitFor(() =>
      expect(
        paneel('Kopfdaten').querySelector('[data-lfh="einheit-zeichen"] svg desc'),
      ).toHaveTextContent('Organisation: Technisches Hilfswerk'),
    );
  });

  it('Handstatus „kein Status“ schickt `status_id: null`', async () => {
    const mitHand = {
      ...einheiten[0],
      status: {
        quelle: 'hand',
        status: {
          status_id: 102,
          label: '2 – Frei auf Wache',
          fms_anker: 2,
          kategorie: 'verfuegbar',
          sortier: 2,
        },
        seit: '2026-09-30T04:40:00Z',
        verteilung: [],
      },
    };
    const { bodies, handler } = zeichneAuf('put', '/api/incidents/1/units/10/status', mitHand);
    zeige(
      http.get('/api/incidents/1/units', () => HttpResponse.json([mitHand])),
      handler,
    );
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Status von 1. Zug ändern' }));
    await userEvent.click(await screen.findByText('kein Status'));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ status_id: null });
  });
});

describe('EinheitDetailPage · Datenzustände', () => {
  // LLH-1975: React Query setzt `error` auch, wenn nur ein Neuabruf scheitert und die Daten noch
  // im Zwischenspeicher liegen. Dann bleibt die Seite stehen, der Hinweis sagt es.
  it.each(['', '/units'] as const)(
    'gescheiterter Neuabruf (/api/incidents/1%s): Seite bleibt, Hinweis zeigt den alten Stand',
    async (unterpfad) => {
      const { client } = zeige();
      await screen.findByRole('heading', { name: '1. Zug', level: 1 });

      server.use(
        http.get(`/api/incidents/1${unterpfad}`, () =>
          HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
        ),
      );
      await act(() => client.refetchQueries());

      expect(
        await screen.findByText('Aktualisierung fehlgeschlagen · Stand womöglich veraltet'),
      ).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '1. Zug', level: 1 })).toBeInTheDocument();
      expect(screen.queryByText('Einsatz nicht gefunden oder kein Zugriff')).toBeNull();
      expect(screen.queryByText('Gliederung konnte nicht geladen werden')).toBeNull();
    },
  );

  it('gescheiterter Erstabruf des Einsatzes zeigt weiter die Fehlerseite', async () => {
    zeige(
      http.get('/api/incidents/1', () => HttpResponse.json({ error: 'kaputt' }, { status: 500 })),
    );
    expect(await screen.findByText('Einsatz nicht gefunden oder kein Zugriff')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
  });

  it('gescheiterter Typkatalog: das Auswahlfeld nennt den Ausfall', async () => {
    zeige(http.get('/api/unit-types', () => new HttpResponse(null, { status: 500 })));
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Typ bearbeiten' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Typ' }));
    expect(
      await screen.findByText('Einheitentypen konnten nicht geladen werden'),
    ).toBeInTheDocument();
  });

  it('Partnerhälfte: mit Typkatalog steht die Auswahl statt der Meldung', async () => {
    // Ohne die Gegenprobe belegt der Test darüber nichts — ein Feld, das immer meldet, wäre dort
    // ebenfalls grün.
    zeige();
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Typ bearbeiten' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Typ' }));
    expect((await screen.findAllByTitle('Zug')).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Einheitentypen konnten nicht geladen werden')).toBeNull();
  });

  it('gescheiterte Personalliste: der Zuordnungs-Pool nennt den Ausfall', async () => {
    /**
     * Scheitert der Abruf, filterte der Frei-Pool auf die leere Menge, und das Auswahlfeld
     * behauptete „Keine freien Personen" — eine ungeprüfte Aussage über den Bestand.
     */
    const { container } = zeige(
      http.get('/api/incidents/1/personnel', () => new HttpResponse(null, { status: 500 })),
    );
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    await oeffneAuswahl(container, 'Person zuordnen …');
    expect(await screen.findByText('Kräfte konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Keine freien Personen')).toBeNull();
  });

  it('Partnerhälfte: leere Personalliste behält „Keine freien Personen"', async () => {
    const { container } = zeige();
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    await oeffneAuswahl(container, 'Person zuordnen …');
    expect(await screen.findByText('Keine freien Personen')).toBeInTheDocument();
    expect(screen.queryByText('Kräfte konnten nicht geladen werden')).toBeNull();
  });
});

describe('EinheitDetailPage · ohne Schreibrecht nur die Ansicht (D14)', () => {
  const max = () =>
    mitMitgliedern(
      [{ ep_id: 1, name: 'Max Mustermann', staerke_position: null, ist_fuehrer: false }],
      [{ ef_id: 30, funkrufname: 'FW 1/44-1', fahrzeugtyp: 'HLF 20' }],
    ).handler;

  it('Beobachter: kein Stift, keine Aufforderung, keine Statuswahl, kein Lösen, kein Auflösen', async () => {
    server.use(...max(), ...handlers('beobachter'));
    rendere();
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(screen.queryAllByRole('button', { name: /bearbeiten$/ })).toHaveLength(0);
    expect(screen.queryByText(/eintragen$/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Status von / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aus Einheit lösen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Aktionen zu Person/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Aktionen zu Fahrzeug/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Einheit auflösen oder stornieren' })).toBeNull();
    expect(screen.queryByText('Person zuordnen …')).toBeNull();
    expect(screen.queryByText('Fahrzeug zuordnen …')).toBeNull();
    expect(screen.queryByText('Material zuordnen …')).toBeNull();
    // Die Besatzung steht trotzdem (Leser mit Freigabe), die Namen bleiben Links.
    expect(await screen.findByRole('link', { name: 'Max Mustermann' })).toBeInTheDocument();
    // Arbeitsplatz (LLH-2542): keine Knöpfe der Knopfzeile, kein „+ Einheit“.
    expect(screen.queryByRole('button', { name: 'Untereinheit bilden' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Auflösen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Einheit$/ })).toBeNull();
    await reiter('Angaben');
    await screen.findByRole('region', { name: 'Kopfdaten' });
    expect(screen.queryAllByRole('button', { name: /bearbeiten$/ })).toHaveLength(0);
    expect(screen.queryByText(/eintragen$/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Einheit auflösen oder stornieren' })).toBeNull();
  });

  it('Gegenprobe: mit Schreibrecht stehen Stift, Statuswahl, Menü, Lösen und Auflösen da', async () => {
    zeige(...max());
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(
      await screen.findByRole('button', { name: 'Status von FW 1/44-1 ändern' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aktionen zu Person Max Mustermann' })).toBeVisible();
    // „Aus Einheit lösen“ steht seit LLH-1722 im ⋮ des Fahrzeugs.
    expect(screen.getByRole('button', { name: 'Aktionen zu Fahrzeug FW 1/44-1' })).toBeVisible();
    expect(screen.getByText('Person zuordnen …')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Untereinheit bilden' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Auflösen' })).toBeInTheDocument();
    await reiter('Angaben');
    expect(await screen.findByRole('button', { name: 'Name bearbeiten' })).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Einheit auflösen oder stornieren' }),
    ).toBeInTheDocument();
  });

  it('Modul Einheiten gesperrt: auch mit Schreibrecht keine Stifte und kein Auflösen (D6)', async () => {
    zeige(
      http.get('/api/incidents/:einsatzId/module-access', () =>
        HttpResponse.json(freigabenFixture({ einheiten: { zugriff: false } })),
      ),
    );
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    await reiter('Angaben');
    await screen.findByRole('region', { name: 'Kopfdaten' });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Einheit auflösen oder stornieren' })).toBeNull(),
    );
    expect(screen.queryByRole('button', { name: 'Auflösen' })).toBeNull();
    expect(screen.queryAllByRole('button', { name: /bearbeiten$/ })).toHaveLength(0);
  });
});

describe('EinheitDetailPage · Listen nur mit Freigabe (D5)', () => {
  /** Zählt die Abrufe der drei Einsatzlisten; der Rest kommt aus `handlers`. */
  function zaehleAbrufe(gesperrt: string[]) {
    const abrufe: string[] = [];
    // Gezählt wird der Modulschlüssel, abgefragt der englische Pfad (ADR-0085).
    const segment: Record<string, string> = { personal: 'personnel', fahrzeuge: 'vehicles' };
    const liste = (pfad: string) =>
      http.get(`/api/incidents/1/${segment[pfad] ?? pfad}`, () => {
        abrufe.push(pfad);
        return HttpResponse.json([]);
      });
    zeige(
      http.get('/api/incidents/:einsatzId/module-access', () =>
        HttpResponse.json(
          freigabenFixture(Object.fromEntries(gesperrt.map((k) => [k, { zugriff: false }]))),
        ),
      ),
      liste('personal'),
      liste('fahrzeuge'),
      liste('material'),
    );
    return abrufe;
  }

  it('Personal und Material gesperrt: weder ihre Listen abgefragt noch die Besatzung gezeigt', async () => {
    const abrufe = zaehleAbrufe(['personal', 'material']);
    expect(
      await within(await screen.findByRole('region', { name: BESATZUNG })).findByRole('status'),
    ).toHaveTextContent('Ohne Besatzung Modul Personal gesperrt');
    await waitFor(() => expect(abrufe).toContain('fahrzeuge'));
    expect(abrufe).not.toContain('personal');
    expect(abrufe).not.toContain('material');
  });

  it('Fahrzeuge gesperrt: keine Fahrzeugliste abgefragt, Besatzung nicht gezeigt', async () => {
    const abrufe = zaehleAbrufe(['fahrzeuge']);
    expect(
      await within(await screen.findByRole('region', { name: BESATZUNG })).findByRole('status'),
    ).toHaveTextContent('Ohne Besatzung Modul Fahrzeuge gesperrt');
    await waitFor(() => expect(abrufe).toEqual(expect.arrayContaining(['personal', 'material'])));
    expect(abrufe).not.toContain('fahrzeuge');
  });

  it('Gegenprobe: mit allen Freigaben werden alle drei Listen abgefragt, kein Hinweis', async () => {
    const abrufe = zaehleAbrufe([]);
    await waitFor(() =>
      expect(new Set(abrufe)).toEqual(new Set(['personal', 'fahrzeuge', 'material'])),
    );
    expect(within(paneel(BESATZUNG)).queryByRole('status')).toBeNull();
  });
});

describe('EinheitDetailPage · Auflösen (D12)', () => {
  it('führt nach dem Auflösen zurück zur Tafel', async () => {
    // Die Route zeigt danach auf eine Einheit, die es nicht mehr gibt — dort zu bleiben hieße, den
    // Leerzustand als Ergebnis einer erfolgreichen Handlung zu zeigen.
    let geloest = false;
    zeige(
      http.delete('/api/incidents/1/units/10', () => {
        geloest = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await reiter('Angaben');
    const aufloesen = await screen.findByRole('region', {
      name: 'Einheit auflösen oder stornieren',
    });
    await userEvent.click(within(aufloesen).getByRole('button', { name: 'Einheit auflösen' }));
    const blase = await screen.findByRole('tooltip');
    await userEvent.click(within(blase).getByRole('button', { name: 'Einheit auflösen' }));

    await waitFor(() => expect(geloest).toBe(true));
    expect(await screen.findByText('Tafel')).toBeInTheDocument();
  });

  it('abgelehnt: der Grund steht im Paneel „Einheit auflösen oder stornieren“, kein Toast', async () => {
    zeige(
      http.delete('/api/incidents/1/units/10', () =>
        HttpResponse.json({ error: 'Einheit ist disponiert' }, { status: 409 }),
      ),
    );
    await reiter('Angaben');
    const aufloesen = await screen.findByRole('region', {
      name: 'Einheit auflösen oder stornieren',
    });
    await userEvent.click(within(aufloesen).getByRole('button', { name: 'Einheit auflösen' }));
    const blase = await screen.findByRole('tooltip');
    await userEvent.click(within(blase).getByRole('button', { name: 'Einheit auflösen' }));

    expect(await within(aufloesen).findByRole('alert')).toHaveTextContent('Einheit ist disponiert');
    expect(within(paneel('Kopfdaten')).queryByRole('alert')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });
});

describe('EinheitDetailPage · Entlassen (LLH-2541, E1)', () => {
  it('fragt mit der Folge des Servers, entlässt mit ihren Mengen und führt zurück zur Tafel', async () => {
    let body: unknown = null;
    zeige(
      http.get('/api/incidents/1/units/10/stand-down', () =>
        HttpResponse.json({
          einheiten: [{ id: 10, name: '1. Zug' }],
          personal: [5],
          fahrzeuge: [{ id: 7, funkrufname: 'FW 1/44-1' }],
          material: [],
        }),
      ),
      http.post('/api/incidents/1/units/10/stand-down', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ruecknahme_bis: '2026-12-09 10:10:00' });
      }),
    );
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    const fuss = document.querySelector<HTMLElement>('[data-lfh="einheit-fuss"]')!;
    await userEvent.click(within(fuss).getByRole('button', { name: 'Entlassen' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('1. Zug entlassen?');
    await waitFor(() =>
      expect(dialog).toHaveTextContent('1 Person und 1/44-1 verlassen den Einsatz.'),
    );
    const knopf = within(dialog).getByRole('button', { name: 'Entlassen' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() =>
      expect(body).toEqual({
        expected: { personal: [5], vehicles: [7], material: [], units: [10] },
      }),
    );
    expect(await screen.findByText('Tafel')).toBeInTheDocument();
  });
});

/** Stornieren einer Fehlanlage (LLH-1881): derselbe Ort und Rückweg wie das Auflösen. */
describe('EinheitDetailPage · Stornieren (LLH-1881)', () => {
  async function storniere() {
    await reiter('Angaben');
    const p = await screen.findByRole('region', { name: 'Einheit auflösen oder stornieren' });
    await userEvent.click(within(p).getByRole('button', { name: 'Einheit stornieren' }));
    const blase = await screen.findByRole('tooltip');
    await userEvent.click(within(blase).getByRole('button', { name: 'Einheit stornieren' }));
    return p;
  }

  it('storniert über den eigenen Weg und führt zurück zur Tafel', async () => {
    let storniert = false;
    let geloescht = false;
    zeige(
      http.post('/api/incidents/1/units/10/annul', () => {
        storniert = true;
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('/api/incidents/1/units/10', () => {
        geloescht = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await storniere();

    await waitFor(() => expect(storniert).toBe(true));
    expect(geloescht).toBe(false);
    expect(await screen.findByText('Tafel')).toBeInTheDocument();
  });

  it('abgelehnt: der Grund des Servers steht im Paneel, die Seite bleibt, kein Toast', async () => {
    const grund = 'Der Einheit gehört Personal an; die Einheit lässt sich nur auflösen';
    zeige(
      http.post('/api/incidents/1/units/10/annul', () =>
        HttpResponse.json({ error: grund }, { status: 422 }),
      ),
    );
    const p = await storniere();

    const meldung = await within(p).findByRole('alert');
    expect(meldung).toHaveTextContent('Nicht storniert');
    expect(meldung).toHaveTextContent(grund);
    expect(screen.getByRole('heading', { name: '1. Zug', level: 1 })).toBeInTheDocument();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });
});

/**
 * Fehler am Ort (LFH-1077, design.md D13): Kopfzeilen an der Zeile, Zuordnen am Paneel der
 * Zuordnung, „Aus Einheit lösen“ und „Als Einheitsführer“ an der Personzeile. Kein Fehler-Toast.
 */
describe('EinheitDetailPage · Fehler am Ort (D13)', () => {
  const mitglieder = () =>
    mitMitgliedern(
      [
        { ep_id: 1, name: 'Max Mustermann', staerke_position: null, ist_fuehrer: false },
        { ep_id: 2, name: 'Uwe Unter', staerke_position: null, ist_fuehrer: false },
      ],
      [{ ef_id: 30, funkrufname: 'FW 1/44-1', fahrzeugtyp: 'HLF 20' }],
      [{ em_id: 40, bezeichnung: 'Tragkraftspritze', menge: 1, status: 'einsatzbereit' }],
    ).handler;
  const abgelehnt =
    (text: string, status = 409) =>
    () =>
      HttpResponse.json({ error: text }, { status });

  /** Einmal ablehnen, danach ohne Antwort: geprüft wird der Zustand, solange sie aussteht. */
  function erstAblehnenDannWarten(text: string) {
    let erster = true;
    return async () => {
      if (erster) {
        erster = false;
        return HttpResponse.json({ error: text }, { status: 409 });
      }
      await delay('infinite');
      return HttpResponse.json({});
    };
  }

  it('Kopfzeile abgelehnt: der Grund steht an der Zeile, die Eingabe bleibt, kein Toast', async () => {
    zeige(http.patch('/api/incidents/1/units/10', abgelehnt('Name bereits vergeben', 422)));
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Name bearbeiten' }));
    const feld = screen.getByRole('textbox', { name: 'Name' });
    await userEvent.clear(feld);
    await userEvent.type(feld, '2. Zug{Enter}');

    expect(await within(paneel('Kopfdaten')).findByRole('alert')).toHaveTextContent(
      'Name bereits vergeben',
    );
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('2. Zug');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Zuordnen: der Grund steht am Paneel der Zuordnung, die nächste Auswahl räumt ihn', async () => {
    const { container } = zeige(
      http.get('/api/incidents/1/personnel', () =>
        HttpResponse.json([
          { id: 5, name: 'Erika Frei', einheit_id: null },
          { id: 6, name: 'Otto Frei', einheit_id: null },
        ]),
      ),
      http.put(
        '/api/incidents/1/units/10/personnel/:epId',
        erstAblehnenDannWarten('Person ist einer anderen Einheit zugeordnet'),
      ),
    );
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    await waehleAus(container, 'Person zuordnen …', 'Erika Frei');

    expect(await within(paneel(BESATZUNG)).findByRole('alert')).toHaveTextContent(
      'Person ist einer anderen Einheit zugeordnet',
    );
    // Der Grund steht nur am Paneel, nicht bei den Personen rechts (LLH-2542).
    expect(
      within(screen.getByRole('complementary', { name: 'Personen' })).queryByRole('alert'),
    ).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    await waehleAus(container, 'Person zuordnen …', 'Otto Frei');
    await waitFor(() => expect(within(paneel(BESATZUNG)).queryByRole('alert')).toBeNull());
  });

  /**
   * `personalZu.error` kennte nur die zweite, noch laufende Zuordnung; die Ablehnung der ersten
   * ginge verloren.
   */
  it('Zuordnen: zwei Zuordnungen nebenläufig, die späte Ablehnung der ersten steht am Paneel', async () => {
    let lehneAb: () => void = () => {};
    const ersteAblehnung = new Promise<void>((r) => (lehneAb = r));
    const { container } = zeige(
      http.get('/api/incidents/1/personnel', () =>
        HttpResponse.json([
          { id: 5, name: 'Erika Frei', einheit_id: null },
          { id: 6, name: 'Otto Frei', einheit_id: null },
        ]),
      ),
      http.put('/api/incidents/1/units/10/personnel/:epId', async ({ params }) => {
        if (params.epId === '5') {
          await ersteAblehnung;
          return HttpResponse.json(
            { error: 'Person ist einer anderen Einheit zugeordnet' },
            { status: 409 },
          );
        }
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    await waehleAus(container, 'Person zuordnen …', 'Erika Frei');
    await waehleAus(container, 'Person zuordnen …', 'Otto Frei');
    await act(async () => lehneAb());

    expect(await within(paneel(BESATZUNG)).findByRole('alert')).toHaveTextContent(
      'Person ist einer anderen Einheit zugeordnet',
    );
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  /**
   * Der Inhalt hängt an `key={einheitId}` (D13): der Wechsel baut ihn neu. Ohne den Schlüssel
   * stünden die offene Zeile samt Grund und der Grund am Paneel noch an der nächsten Einheit.
   */
  it('Wechsel zu einer anderen Einheit: die Gründe der vorigen bleiben nicht stehen', async () => {
    function Wechsel() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => void navigate('/einsaetze/1/einheiten/11')}>
          Zur zweiten Einheit
        </button>
      );
    }
    server.use(
      http.get('/api/incidents/1/units', () =>
        HttpResponse.json([...einheiten, { ...einheiten[0], id: 11, name: '2. Zug' }]),
      ),
      http.get('/api/incidents/1/personnel', () =>
        HttpResponse.json([{ id: 5, name: 'Erika Frei', einheit_id: null }]),
      ),
      http.patch('/api/incidents/1/units/10', abgelehnt('Rufname bereits vergeben', 422)),
      http.put('/api/incidents/1/units/10/personnel/:epId', abgelehnt('Person ist gebunden')),
      ...handlers(),
    );
    const { container } = renderMitProviders(
      <>
        <Wechsel />
        <Routes>
          <Route path="/einsaetze/:id/einheiten/:einheitId" element={<EinheitDetailPage />} />
        </Routes>
      </>,
      { route: '/einsaetze/1/einheiten/10' },
    );
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Funkrufname eintragen' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Funkrufname' }), 'Heros{Enter}');
    await within(paneel('Kopfdaten')).findByRole('alert');
    await reiter('Besatzung');
    await waehleAus(container, 'Person zuordnen …', 'Erika Frei');
    await within(paneel(BESATZUNG)).findByRole('alert');

    await userEvent.click(screen.getByRole('button', { name: 'Zur zweiten Einheit' }));
    await screen.findByRole('heading', { name: '2. Zug', level: 1 });
    expect(within(paneel(BESATZUNG)).queryByRole('alert')).toBeNull();
    await reiter('Angaben');
    expect(
      within(await screen.findByRole('region', { name: 'Kopfdaten' })).queryByRole('alert'),
    ).toBeNull();
    expect(within(paneel('Kopfdaten')).queryByRole('textbox')).toBeNull();
  });

  /**
   * `useMutation` verfolgt nur den LETZTEN Aufruf: löst man Zeile 2, bevor Zeile 1 geantwortet
   * hat, ginge die Ablehnung von Zeile 1 über `mutation.error` verloren.
   */
  it('Aus Einheit lösen: zwei Zeilen nebenläufig, die Ablehnung steht an ihrer Zeile', async () => {
    let lehneAb: () => void = () => {};
    const ersteAblehnung = new Promise<void>((r) => (lehneAb = r));
    zeige(
      ...mitglieder(),
      http.delete('/api/incidents/1/units/10/personnel/:epId', async ({ params }) => {
        if (params.epId === '1') {
          await ersteAblehnung;
          return HttpResponse.json({ error: 'Person führt die Einheit' }, { status: 409 });
        }
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await screen.findByText('Max Mustermann', { exact: false });
    await waehleImMenue('Max Mustermann', 'Aus Einheit lösen');
    await waehleImMenue('Uwe Unter', 'Aus Einheit lösen');
    lehneAb();

    expect(
      await within(zeileVon('Max Mustermann')).findByText('Person führt die Einheit'),
    ).toHaveAttribute('data-fehler');
    expect(zeileVon('Uwe Unter').querySelector('[data-fehler]')).toBeNull();
    // Kein Fehler-Toast; der gelungene Schritt bietet „Rückgängig“ (LLH-1722).
    expect(document.querySelector('.ant-message-error')).toBeNull();
    expect(screen.getByText('Uwe Unter aus Einheit gelöst')).toBeInTheDocument();
  });

  it('Als Einheitsführer: der Grund steht an der Zeile, die nächste Aktion dort räumt ihn', async () => {
    zeige(
      ...mitglieder(),
      http.patch(
        '/api/incidents/1/units/10',
        erstAblehnenDannWarten('Person ist nicht disponiert'),
      ),
    );
    await screen.findByText('Max Mustermann', { exact: false });
    await waehleImMenue('Max Mustermann', 'Als Einheitsführer');

    expect(
      await within(zeileVon('Max Mustermann')).findByText('Person ist nicht disponiert'),
    ).toHaveAttribute('data-fehler');
    expect(zeileVon('Uwe Unter').querySelector('[data-fehler]')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    await reiter('Angaben');
    expect(
      within(await screen.findByRole('region', { name: 'Kopfdaten' })).queryByRole('alert'),
    ).toBeNull();
    await reiter('Besatzung');

    await waehleImMenue('Max Mustermann', 'Als Einheitsführer');
    await waitFor(() =>
      expect(zeileVon('Max Mustermann').querySelector('[data-fehler]')).toBeNull(),
    );
  });

  it('Fahrzeug und Material aus der Einheit lösen: der Grund steht an ihrer Zeile', async () => {
    zeige(
      ...mitglieder(),
      http.delete(
        '/api/incidents/1/units/10/vehicles/30',
        abgelehnt('Fahrzeug ist im Einsatz gebunden'),
      ),
      // Material löst der eine Schreibweg des Materials (LLH-1225 D2), nicht die Einheiten-Route.
      http.patch('/api/incidents/1/material/40', abgelehnt('Material ist verliehen')),
    );
    await screen.findByText('FW 1/44-1');
    await waehleImFahrzeugMenue('FW 1/44-1', 'Aus Einheit lösen');
    expect(
      await within(zeileVon('FW 1/44-1')).findByText('Fahrzeug ist im Einsatz gebunden'),
    ).toHaveAttribute('data-fehler');

    await reiter('Material');
    await userEvent.click(
      within(await waitFor(() => zeileVon('Tragkraftspritze'))).getByRole('button', {
        name: 'Tragkraftspritze aus Einheit lösen',
      }),
    );
    expect(
      await within(zeileVon('Tragkraftspritze')).findByText('Material ist verliehen'),
    ).toHaveAttribute('data-fehler');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  /**
   * LLH-1269: entfernt ein Live-Ereignis die Zeile nach der Ablehnung, ginge der Grund mit ihr
   * verloren. Er steht dann im Seitenhinweis, mit der Kennung der Zeile, und lässt sich schließen:
   * an der Zeile räumte ihn das nächste Absenden, ohne Zeile gibt es keins.
   */
  it('Grund an einer live entfernten Zeile: steht als Seitenhinweis, schließbar', async () => {
    const { client } = zeige(
      ...mitglieder(),
      http.delete('/api/incidents/1/units/10/personnel/1', abgelehnt('Person ist schon gelöst')),
      http.delete('/api/incidents/1/units/10/vehicles/30', abgelehnt('Fahrzeug ist schon gelöst')),
    );
    await screen.findByText('FW 1/44-1');
    await waehleImFahrzeugMenue('FW 1/44-1', 'Aus Einheit lösen');
    await within(zeileVon('FW 1/44-1')).findByText('Fahrzeug ist schon gelöst');
    await waehleImMenue('Max Mustermann', 'Aus Einheit lösen');
    await within(zeileVon('Max Mustermann')).findByText('Person ist schon gelöst');
    // Gegenprobe: solange die Zeilen stehen, steht der Grund nur dort.
    expect(screen.queryByText(/nicht geändert/i)).toBeNull();

    // Das Live-Ereignis: Person und Fahrzeug sind nicht mehr in der Einheit.
    server.use(
      ...mitMitgliedern([
        { ep_id: 2, name: 'Uwe Unter', staerke_position: null, ist_fuehrer: false },
      ]).handler,
    );
    await act(() => client.invalidateQueries());
    await waitFor(() =>
      expect(within(paneel(BESATZUNG)).queryByText('Max Mustermann', { exact: false })).toBeNull(),
    );

    const hinweis = screen.getByText('Nicht geändert').closest('.ant-alert') as HTMLElement;
    expect(within(paneel(BESATZUNG)).queryByText(/schon gelöst/)).toBeNull();
    expect(hinweis).toHaveTextContent('FW 1/44-1 · Fahrzeug ist schon gelöst');
    expect(hinweis).toHaveTextContent('Max Mustermann · Person ist schon gelöst');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    await userEvent.click(within(hinweis).getByRole('button', { name: 'Hinweis schließen' }));
    await waitFor(() => expect(screen.queryByText(/schon gelöst/)).toBeNull());
  });
});

describe('EinheitDetailPage — Zeitachse (LFH-552)', () => {
  it('Schreibrolle: Paneel „Zeitachse" mit Dauer, Ereignis und offenem Nachtrag', async () => {
    zeige(
      http.get('/api/incidents/1/units/10/timeline', () =>
        HttpResponse.json({
          ereignisse: [
            {
              id: 5,
              art: 'eintreffen',
              zeitpunkt_at: '2026-09-30 04:40:00',
              quelle: 'status',
              erfasst_von: 1,
              erfasst_at: '2026-09-30 04:40:00',
            },
          ],
          perioden: [
            {
              beginn_at: '2026-09-30 04:40:00',
              anker: 'eintreffen',
              eintreffen_at: '2026-09-30 04:40:00',
            },
          ],
        }),
      ),
    );
    await reiter('Zeitachse');
    const zeitachse = await screen.findByRole('region', { name: 'Zeitachse' });
    await waitFor(() =>
      expect(zeitachse.querySelectorAll('[data-lfh="zeitachse-ereignis"]')).toHaveLength(1),
    );
    expect(zeitachse).toHaveTextContent(/seit Eintreffen/);
    expect(within(zeitachse).getByRole('button', { name: 'Nachtragen' })).toBeEnabled();
  });

  it('Leserolle: Grund genannt, Nachtragen gesperrt sichtbar', async () => {
    server.use(...handlers('beobachter'));
    rendere();
    await reiter('Zeitachse');
    const zeitachse = await screen.findByRole('region', { name: 'Zeitachse' });
    expect(within(zeitachse).getByRole('button', { name: 'Nachtragen' })).toBeDisabled();
    expect(zeitachse).toHaveTextContent(/Schreibrecht/);
  });
});

describe('EinheitDetailPage · Übernahme einer unangemeldeten Einheit (LLH-1075, D14)', () => {
  const offen = () =>
    http.get('/api/incidents/1/units', () =>
      HttpResponse.json([
        { ...einheiten[0], unangemeldet: true, nicht_uebernommen_seit: '2026-10-16T12:00:00Z' },
      ]),
    );

  it('mit Recht: Paneel „Übernahme“ mit „Übernehmen“ und „Abweisen“', async () => {
    zeige(offen());
    const paneel = await screen.findByRole('region', { name: 'Übernahme' });
    expect(within(paneel).getByRole('button', { name: 'Übernehmen' })).toBeInTheDocument();
    expect(within(paneel).getByRole('button', { name: 'Abweisen' })).toBeInTheDocument();
  });

  it('Beobachter: nur das Kennzeichen, keine Knöpfe', async () => {
    server.use(offen(), ...handlers('beobachter'));
    rendere();
    await reiter('Angaben');
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(screen.getByText('nicht übernommen')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Übernahme' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Übernehmen' })).toBeNull();
  });

  it('ohne Freigabe Fahrzeuge kein „Abweisen“', async () => {
    zeige(
      offen(),
      http.get('/api/incidents/:einsatzId/module-access', () =>
        HttpResponse.json(freigabenFixture({ fahrzeuge: { zugriff: false } })),
      ),
    );
    const paneel = await screen.findByRole('region', { name: 'Übernahme' });
    await waitFor(() =>
      expect(within(paneel).queryByRole('button', { name: 'Abweisen' })).toBeNull(),
    );
    expect(within(paneel).getByRole('button', { name: 'Übernehmen' })).toBeInTheDocument();
  });

  // Abweisen entlässt die Fahrzeuge: der Server fordert dazu das Schreibrecht Fahrzeuge
  // (LLH-2525). Eine eigene Rolle, die nur Einheiten schreibt, übernimmt, weist aber nicht ab.
  it('eigene Rolle ohne Schreibrecht in Fahrzeugen kein „Abweisen“ (LLH-2525)', async () => {
    zeige(
      offen(),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...einsatz,
          meine_rolle: null,
          meine_rechte: ['module:einheiten:write'],
          status: 'aktiv',
        }),
      ),
    );
    const paneel = await screen.findByRole('region', { name: 'Übernahme' });
    expect(within(paneel).getByRole('button', { name: 'Übernehmen' })).toBeInTheDocument();
    expect(within(paneel).queryByRole('button', { name: 'Abweisen' })).toBeNull();
  });

  it('nach dem Abweisen die Tafel', async () => {
    let abgewiesen = false;
    zeige(
      offen(),
      http.post('/api/incidents/1/units/10/reject', () => {
        abgewiesen = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const paneel = await screen.findByRole('region', { name: 'Übernahme' });
    await userEvent.click(within(paneel).getByRole('button', { name: 'Abweisen' }));
    const blase = await screen.findByRole('tooltip');
    await userEvent.click(within(blase).getByRole('button', { name: 'Abweisen' }));
    await waitFor(() => expect(abgewiesen).toBe(true));
    expect(await screen.findByText('Tafel')).toBeInTheDocument();
  });

  it('eine übernommene Einheit trägt kein Paneel', async () => {
    zeige();
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(screen.queryByRole('region', { name: 'Übernahme' })).toBeNull();
  });
});

/** Storno einer Fehlübernahme aus einer Nachforderung (LLH-1388, design.md D7). */
describe('EinheitDetailPage · Übernahme stornieren (LLH-1388)', () => {
  const aus = (nachforderungId: number | null, ausRaum = false) =>
    http.get('/api/incidents/1/units', () =>
      HttpResponse.json([
        {
          ...einheiten[0],
          nachforderung_id: nachforderungId ?? undefined,
          storno_bucht_aus_raum: ausRaum,
        },
      ]),
    );
  /** Eigene Rolle mit genau diesen Rechten (LLH-2525). */
  const mitRechten = (meine_rechte: string[]) =>
    http.get('/api/incidents/1', () =>
      HttpResponse.json({ ...einsatz, meine_rolle: 'beobachter', meine_rechte, status: 'aktiv' }),
    );

  function rendereMitBoard() {
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten/:einheitId" element={<EinheitDetailPage />} />
        <Route path="/einsaetze/:id/nachforderungen" element={<BoardMitKarte />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten/10' },
    );
  }

  it('storniert und springt ins Board mit der hervorgehobenen Karte', async () => {
    let storniert = false;
    server.use(
      aus(4),
      http.post('/api/incidents/1/units/10/annul-takeover', () => {
        storniert = true;
        return HttpResponse.json({ id: 4, einheit_ids: [] });
      }),
      ...handlers(),
    );
    rendereMitBoard();
    await reiter('Angaben');
    const paneel = await screen.findByRole('region', { name: 'Übernahme stornieren' });
    await userEvent.click(within(paneel).getByRole('button', { name: 'Übernahme stornieren' }));
    const blase = await screen.findByRole('tooltip');
    await userEvent.click(within(blase).getByRole('button', { name: 'Übernahme stornieren' }));
    await waitFor(() => expect(storniert).toBe(true));
    expect(await screen.findByText('Board, Karte 4')).toBeInTheDocument();
  });

  it('ohne Herkunft kein Paneel', async () => {
    zeige(aus(null));
    await reiter('Angaben');
    await screen.findByRole('region', { name: 'Einheit auflösen oder stornieren' });
    expect(screen.queryByRole('region', { name: 'Übernahme stornieren' })).toBeNull();
  });

  it('ohne Freigabe Nachforderungen kein Paneel', async () => {
    zeige(
      aus(4),
      http.get('/api/incidents/:einsatzId/module-access', () =>
        HttpResponse.json(freigabenFixture({ nachforderungen: { zugriff: false } })),
      ),
    );
    await reiter('Angaben');
    await screen.findByRole('region', { name: 'Einheit auflösen oder stornieren' });
    expect(screen.queryByRole('region', { name: 'Übernahme stornieren' })).toBeNull();
  });

  it('bucht der Storno aus einem Raum aus, nur mit Schreibrecht dort (LLH-2525)', async () => {
    const ohneRaum = ['module:einheiten:write', 'module:nachforderungen:write'];
    zeige(aus(4, true), mitRechten(ohneRaum));
    await reiter('Angaben');
    await screen.findByRole('region', { name: 'Einheit auflösen oder stornieren' });
    expect(screen.queryByRole('region', { name: 'Übernahme stornieren' })).toBeNull();
  });

  it('bucht der Storno nicht aus einem Raum aus, genügt Einheiten (LLH-2525)', async () => {
    zeige(aus(4, false), mitRechten(['module:einheiten:write', 'module:nachforderungen:write']));
    await reiter('Angaben');
    expect(await screen.findByRole('region', { name: 'Übernahme stornieren' })).toBeInTheDocument();
  });

  it('mit Schreibrecht im Raum steht der Storno aus dem Raum da (LLH-2525)', async () => {
    zeige(
      aus(4, true),
      mitRechten([
        'module:einheiten:write',
        'module:nachforderungen:write',
        'module:bereitstellungsraeume:write',
      ]),
    );
    await reiter('Angaben');
    expect(await screen.findByRole('region', { name: 'Übernahme stornieren' })).toBeInTheDocument();
  });

  it('Beobachter: kein Paneel', async () => {
    server.use(aus(4), ...handlers('beobachter'));
    rendere();
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(screen.queryByRole('region', { name: 'Übernahme stornieren' })).toBeNull();
  });
});

function BoardMitKarte() {
  const [params] = useSearchParams();
  const karte = params.get('nachforderung');
  return <div>Board, Karte {karte}</div>;
}

/**
 * Feld-CAS und Änderungsvermerk an der Einheit (LLH-1831/LLH-1834, Change
 * `nvhnqynd-konflikt-und-aenderungsvermerk`).
 */
describe('EinheitDetailPage · Feld-CAS und Vermerk (LLH-1831, LLH-1834)', () => {
  function casServer(geladen: Record<string, unknown>, pfad = '/api/incidents/1/units/10') {
    const anfragen: Record<string, unknown>[] = [];
    let stand = { ...geladen };
    const handler = http.patch(pfad, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      anfragen.push(body);
      const erwartet = (body.erwartet ?? {}) as Record<string, unknown>;
      if (Object.entries(erwartet).some(([k, v]) => (stand[k] ?? null) !== v)) {
        return HttpResponse.json({ error: 'zwischenzeitlich geändert' }, { status: 409 });
      }
      const { erwartet: _e, ...rest } = body;
      void _e;
      stand = { ...stand, ...rest };
      return HttpResponse.json(stand);
    });
    const liste = http.get('/api/incidents/1/units', () => HttpResponse.json([stand]));
    return {
      anfragen,
      handler,
      liste,
      fremdAendern: (teil: Record<string, unknown>) => {
        stand = { ...stand, ...teil };
      },
    };
  }

  it('Bemerkung: Altwert geht mit; veraltet fragt die Seite mit Wert und Wer', async () => {
    const cas = casServer({ ...einheiten[0], bemerkung: 'Tor 3' });
    zeige(cas.liste, cas.handler);
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Bemerkung bearbeiten' }));
    cas.fremdAendern({
      bemerkung: 'Tor 5',
      vermerke: { bemerkung: { at: '2020-01-01 13:05:00', von: 'Anna' } },
    });
    const feld = screen.getByRole('textbox', { name: 'Bemerkung' });
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Halle 2');
    await userEvent.click(screen.getByRole('button', { name: 'Bemerkung speichern' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Bemerkung inzwischen: „Tor 5“ \(Anna, /);
    expect(cas.anfragen[0]).toEqual({ bemerkung: 'Halle 2', erwartet: { bemerkung: 'Tor 3' } });
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(cas.anfragen).toHaveLength(2));
    expect(cas.anfragen[1]).toEqual({ bemerkung: 'Halle 2' });
  });

  it('Zeichen (LLH-1945): Altwert beim Öffnen geht mit; verworfen bleibt das fremde Zeichen', async () => {
    const cas = casServer(
      { ...einheiten[0], tz_organisation: null },
      '/api/incidents/1/units/10/position',
    );
    zeige(cas.liste, cas.handler);
    await reiter('Angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'Organisation eintragen' }));
    cas.fremdAendern({ tz_organisation: 'feuerwehr' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Organisation' }));
    await userEvent.click(await screen.findByTitle('THW'));
    await userEvent.click(screen.getByRole('button', { name: 'Organisation speichern' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Organisation inzwischen: „Feuerwehr“');
    expect(cas.anfragen[0]).toEqual({
      tz_organisation: 'thw',
      erwartet: { tz_organisation: null },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Organisation speichern' })).toBeNull(),
    );
    expect(cas.anfragen).toHaveLength(1);
  });

  it('Vermerk an der Zeile und der jüngste im Paneelkopf', async () => {
    const cas = casServer({
      ...einheiten[0],
      bemerkung: 'Tor 3',
      vermerke: {
        bemerkung: { at: '2020-01-01 13:05:00', von: 'Anna' },
        name: { at: '2020-01-01 09:00:00', von: 'Bert' },
      },
    });
    zeige(cas.liste, cas.handler);
    await reiter('Angaben');
    const kopf = within(await screen.findByRole('region', { name: 'Kopfdaten' }));
    expect(await kopf.findByText(/^Zuletzt geändert von Anna, /)).toBeInTheDocument();
    expect(kopf.getByText(/^Geändert von Bert, /)).toBeInTheDocument();
  });
});

describe('EinheitDetailPage · Feldmarke ?feld= (LLH-2432)', () => {
  const rollen = vi.fn();
  const urspruenglich = Element.prototype.scrollIntoView;
  afterEach(() => {
    Element.prototype.scrollIntoView = urspruenglich;
    rollen.mockReset();
  });

  function Ort() {
    return <output data-testid="ort">{useLocation().search}</output>;
  }
  function springe(feld: string, rolle = 'einsatzleitung', einheit = '10') {
    Element.prototype.scrollIntoView = rollen;
    server.use(...handlers(rolle));
    return renderMitProviders(
      <>
        <Ort />
        <Routes>
          <Route path="/einsaetze/:id/einheiten/:einheitId" element={<EinheitDetailPage />} />
        </Routes>
      </>,
      { route: `/einsaetze/1/einheiten/${einheit}?feld=${feld}` },
    );
  }
  const ziel = (feld: string) => document.querySelector<HTMLElement>(`[data-feldmarke="${feld}"]`)!;
  const geraeumt = () => waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^$/));

  it('?feld=funkrufname: Feld im Bild und hervorgehoben, Fokus auf „Funkrufname eintragen“, nichts öffnet sich', async () => {
    springe('funkrufname');
    await geraeumt();
    expect(ziel('funkrufname')).toHaveClass('feld-hervorgehoben');
    expect(ziel('funkrufname')).toHaveTextContent('Funkrufname');
    expect(rollen.mock.contexts).toContain(ziel('funkrufname'));
    expect(screen.getByRole('button', { name: /Funkrufname eintragen/ })).toHaveFocus();
    expect(screen.queryByRole('textbox', { name: 'Funkrufname' })).toBeNull();
    // Nur das angesprungene Feld trägt die Hervorhebung.
    expect(ziel('sprechgruppen')).not.toHaveClass('feld-hervorgehoben');
    expect(ziel('telefon')).not.toHaveClass('feld-hervorgehoben');
  });

  it('?feld=sprechgruppen: das Feld im Paneel „Funk“, Fokus auf seinem Auslöser', async () => {
    springe('sprechgruppen');
    await geraeumt();
    const feld = ziel('sprechgruppen');
    expect(feld).toHaveClass('feld-hervorgehoben');
    expect(screen.getByRole('region', { name: 'Funk' })).toContainElement(feld);
    expect(within(feld).getByRole('button', { name: 'Sprechgruppen bearbeiten' })).toHaveFocus();
    expect(screen.queryByRole('combobox', { name: 'Sprechgruppen' })).toBeNull();
  });

  it('?feld=telefon: die Angabe im Paneel „Telefon und weitere Verbindungen“', async () => {
    springe('telefon');
    await geraeumt();
    const feld = ziel('telefon');
    expect(feld).toHaveClass('feld-hervorgehoben');
    expect(
      screen.getByRole('region', { name: 'Telefon und weitere Verbindungen' }),
    ).toContainElement(feld);
    expect(feld).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement?.tagName).toBe('BUTTON');
  });

  it('?feld=fuehrer: das Feld „Einheitsführer“, Fokus auf „Einheitsführer eintragen“, nichts öffnet sich (LLH-2467)', async () => {
    springe('fuehrer');
    await geraeumt();
    const feld = ziel('fuehrer');
    expect(feld).toHaveClass('feld-hervorgehoben');
    expect(feld).toHaveTextContent('Einheitsführer');
    expect(rollen.mock.contexts).toContain(feld);
    expect(within(feld).getByRole('button', { name: /Einheitsführer eintragen/ })).toHaveFocus();
    expect(screen.queryByRole('combobox', { name: 'Einheitsführer' })).toBeNull();
    expect(ziel('funkrufname')).not.toHaveClass('feld-hervorgehoben');
  });

  it('ohne Schreibrecht bekommt das Feld selbst den Fokus', async () => {
    springe('funkrufname', 'beobachter');
    await geraeumt();
    expect(ziel('funkrufname')).toHaveClass('feld-hervorgehoben');
    expect(ziel('funkrufname')).toHaveFocus();
  });

  it('ein unbekanntes Feld wird still geräumt, nichts ist hervorgehoben', async () => {
    springe('leiter');
    await geraeumt();
    await screen.findByRole('heading', { name: '1. Zug', level: 1 });
    expect(document.querySelector('.feld-hervorgehoben')).toBeNull();
    expect(rollen).not.toHaveBeenCalled();
  });

  it('eine Einheit, die es nicht gibt: die Feldmarke verschwindet mit', async () => {
    springe('funkrufname', 'einsatzleitung', '999');
    expect(await screen.findByText(/gibt es nicht \(mehr\)/)).toBeInTheDocument();
    await geraeumt();
  });
});

/**
 * Was bis LLH-2559 nur der Seitenblick der Seite „Kräfte“ konnte, steht im Arbeitsplatz: Hinweise
 * mit Ausweg, Rückmeldung als Feld, Handstatus oben, ein markiertes Mittel aus `?mittel=`.
 */
describe('EinheitDetailPage · Arbeitsplatz statt Seitenblick (LLH-2559)', () => {
  const RUECKMELDUNGEN = { frist_min: 60, seit_eintreffen: [], einheiten: [], abschnitte: [] };
  const RUCKSACK = {
    id: 40,
    einsatz_id: 1,
    einheit_id: 10,
    fahrzeug_id: null,
    bezeichnung: 'Sanitätsrucksack',
    art: 'geraet',
    menge: 1,
    ausgegeben: 0,
    status: 'desinfektion_noetig',
  };
  const mitRucksack = () => {
    const einheit = {
      ...einheiten[0],
      material_mitglieder: [
        { em_id: 40, bezeichnung: 'Sanitätsrucksack', menge: 1, status: 'desinfektion_noetig' },
      ],
    };
    return [
      http.get('/api/incidents/1/units', () => HttpResponse.json([einheit])),
      http.get('/api/incidents/1/material', () => HttpResponse.json([RUCKSACK])),
      http.get('/api/incidents/1/reports/check-ins', () => HttpResponse.json(RUECKMELDUNGEN)),
    ];
  };
  const hinweise = () =>
    waitFor(() => {
      const h = document.querySelector<HTMLElement>('[data-lfh="arbeitsplatz-hinweise"]');
      expect(h, 'Hinweise fehlen').not.toBeNull();
      return h!;
    });

  it('der Hinweis trägt „Desinfektion erfassen“: ein Klick setzt den Posten einsatzbereit', async () => {
    const bodies: unknown[] = [];
    zeige(
      ...mitRucksack(),
      http.patch('/api/incidents/1/material/40', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...RUCKSACK, status: 'einsatzbereit' });
      }),
    );
    const h = await hinweise();
    expect(h).toHaveTextContent('Material: Sanitätsrucksack, Desinfektion nötig');
    await userEvent.click(
      within(h).getByRole('button', { name: 'Desinfektion erfassen für Sanitätsrucksack' }),
    );
    await waitFor(() => expect(bodies).toEqual([{ status: 'einsatzbereit' }]));
  });

  it('Beobachter: „Desinfektion erfassen“ gesperrt mit Kurzgrund', async () => {
    server.use(...mitRucksack(), ...handlers('beobachter'));
    rendere();
    const h = await hinweise();
    expect(
      within(h).getByRole('button', { name: 'Desinfektion erfassen für Sanitätsrucksack' }),
    ).toBeDisabled();
    expect(within(h).getByText('ohne Schreibrecht in Material')).toBeInTheDocument();
  });

  it('`?mittel=` wählt den Reiter, hebt die Zeile hervor und räumt den Parameter', async () => {
    server.use(...mitRucksack(), ...handlers());
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/einheiten/:einheitId" element={<EinheitDetailPage />} />
        </Routes>
        <OrtAnzeige />
      </>,
      { route: '/einsaetze/1/einheiten/10?mittel=em-40' },
    );
    const zeile = await waitFor(() => {
      const z = document.querySelector<HTMLElement>('[data-mittel="em-40"]');
      expect(z, 'Materialzeile fehlt').not.toBeNull();
      return z!;
    });
    expect(zeile).toHaveClass('zeile-hervorgehoben');
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(
        '/einsaetze/1/einheiten/10?reiter=material',
      ),
    );
  });

  it('die Rückmeldung steht als Feld, mit „Rückmeldung erfassen“', async () => {
    zeige(...mitRucksack());
    const feld = await waitFor(() => {
      const f = document.querySelector<HTMLElement>('[data-lfh="einheit-rueckmeldung"]');
      expect(f).not.toBeNull();
      return f!;
    });
    expect(feld).toHaveTextContent(/Rückmeldung/);
    await userEvent.click(screen.getByRole('button', { name: 'Rückmeldung erfassen' }));
    expect(await screen.findByRole('dialog', { name: 'Rückmeldung 1. Zug' })).toBeInTheDocument();
  });

  it('eine Einheit ohne Fahrzeug trägt den Handstatus oben, ohne Reiterwechsel', async () => {
    zeige();
    expect(
      await screen.findByRole('button', { name: 'Status von 1. Zug ändern' }),
    ).toBeInTheDocument();
  });
});

function OrtAnzeige() {
  const ort = useLocation();
  return <div data-testid="ort">{ort.pathname + ort.search}</div>;
}
