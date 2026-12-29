import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import type { QueryClient } from '@tanstack/react-query';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { AUSGANG_UNBEKANNT_TEXT } from '../api/client';
import { erzeugeQueryClient } from '../api/queryClient';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { DemoDatenStatus, DemoLage, DemoLageStatus } from '../api/types';
import AdminLayout from './AdminLayout';
import DemoDatenPage from './DemoDatenPage';
import { adminDemoDatenPfad } from './adminNav';
import { adminFixture, benutzerFixture } from '../test/fixtures';
import type { BenutzerAnzeige } from '../api/types';

/**
 * Verwaltungssektion „Demo-Daten“.
 * Die Zeitangaben setzen `TZ=Europe/Berlin` voraus (`scripts/check-all.sh` erzwingt sie): nur
 * so trennt die Erwartung `dayjs.utc(s)` von `dayjs(s)`.
 */

const admin = adminFixture({ anzeigename: 'Chef' });

const fuehrungskraft = benutzerFixture({ id: 2, anzeigename: 'Eva', org_rolle: 'fuehrungskraft' });

type LageStand = Omit<DemoLageStatus, 'lage'>;

const NIE: LageStand = { importiert: false };

/** Der ganze Status: beide Lagen in der Reihenfolge des Servers (LLH-1576). */
function gesamt(starkregen: LageStand, stadtfest: LageStand = NIE): DemoDatenStatus {
  return {
    lagen: [
      { lage: 'starkregen', ...starkregen },
      { lage: 'stadtfest', ...stadtfest },
    ],
  };
}

function mitLage(s: DemoDatenStatus, lage: DemoLage, l: LageStand): DemoDatenStatus {
  return { lagen: s.lagen.map((x) => (x.lage === lage ? { lage, ...l } : x)) };
}

function importiert(einsatzId: number, bezeichnung: string, zeit: string): LageStand {
  return {
    importiert: true,
    import: {
      id: einsatzId,
      importiert_at: zeit,
      einsatz_id: einsatzId,
      einsatz_bezeichnung: bezeichnung,
    },
    bericht: {
      vorgang: 'importiert',
      zeitpunkt: zeit,
      je_art: [
        { art: 'fahrzeug', angelegt: 12, mitbenutzt: 1, entfernt: 0, behalten: 0 },
        { art: 'personal', angelegt: 30, mitbenutzt: 0, entfernt: 0, behalten: 0 },
        { art: 'material', angelegt: 8, mitbenutzt: 2, entfernt: 0, behalten: 0 },
        { art: 'einheit_vorlage', angelegt: 2, mitbenutzt: 0, entfernt: 0, behalten: 0 },
      ],
    },
  };
}

const REGEN = importiert(41, 'ÜBUNG – Starkregen Musterstadt', '2026-09-24 08:00:00');
const REGEN_NEU = importiert(52, 'ÜBUNG – Starkregen Musterstadt', '2026-09-24 11:15:00');
const FEST: LageStand = {
  importiert: true,
  import: {
    id: 60,
    importiert_at: '2026-09-24 12:00:00',
    einsatz_id: 60,
    einsatz_bezeichnung: 'ÜBUNG – Sanitätsdienst Stadtfest Musterstadt',
  },
  bericht: {
    vorgang: 'importiert',
    zeitpunkt: '2026-09-24 12:00:00',
    je_art: [
      { art: 'fahrzeug', angelegt: 2, mitbenutzt: 0, entfernt: 0, behalten: 0 },
      { art: 'personal', angelegt: 11, mitbenutzt: 0, entfernt: 0, behalten: 0 },
    ],
  },
};
const REGEN_ENTFERNT: LageStand = {
  importiert: false,
  bericht: {
    vorgang: 'entfernt',
    zeitpunkt: '2026-09-24 09:30:00',
    je_art: [
      { art: 'fahrzeug', angelegt: 0, mitbenutzt: 0, entfernt: 11, behalten: 1 },
      { art: 'personal', angelegt: 0, mitbenutzt: 0, entfernt: 30, behalten: 0 },
      { art: 'material', angelegt: 0, mitbenutzt: 0, entfernt: 8, behalten: 0 },
      { art: 'einheit_vorlage', angelegt: 0, mitbenutzt: 0, entfernt: 2, behalten: 0 },
    ],
  },
};
const FEST_ENTFERNT: LageStand = {
  importiert: false,
  bericht: {
    vorgang: 'entfernt',
    zeitpunkt: '2026-09-24 13:00:00',
    je_art: [{ art: 'fahrzeug', angelegt: 0, mitbenutzt: 0, entfernt: 2, behalten: 0 }],
  },
};

const NICHT_IMPORTIERT = gesamt(NIE);
const IMPORTIERT = gesamt(REGEN);
const ENTFERNT = gesamt(REGEN_ENTFERNT);

/** Was ein Vorgang je Lage aus dem Stand macht, wie im Backend. */
const NACH: Record<'post' | 'neu' | 'delete', Record<DemoLage, LageStand>> = {
  post: { starkregen: REGEN, stadtfest: FEST },
  neu: { starkregen: REGEN_NEU, stadtfest: FEST },
  delete: { starkregen: REGEN_ENTFERNT, stadtfest: FEST_ENTFERNT },
};

interface Zaehler {
  get: number;
  post: number;
  neu: number;
  delete: number;
  /** Jeder Schreibvorgang als `METHODE pfad`. */
  pfade: string[];
}

/**
 * Ein kleiner Server mit Zustand: jeder Schreibvorgang setzt den Stand seiner Lage, den das
 * nächste GET liefert, wie im Backend. `'aus'` ist der Zustand ohne `--demo-daten`: 404 auf allem.
 */
function demoServer(start: DemoDatenStatus | 'aus'): Zaehler {
  const z: Zaehler = { get: 0, post: 0, neu: 0, delete: 0, pfade: [] };
  let jetzt = start;
  const aus = () => HttpResponse.json({ error: 'Nicht gefunden' }, { status: 404 });
  const schreibe =
    (art: 'post' | 'neu' | 'delete', code = 200) =>
    ({ request, params }: { request: Request; params: Record<string, unknown> }) => {
      z[art] += 1;
      z.pfade.push(`${request.method} ${new URL(request.url).pathname}`);
      if (jetzt === 'aus') return aus();
      const lage = params.lage as DemoLage;
      jetzt = mitLage(jetzt, lage, NACH[art][lage]);
      // Import und Neu-Import tragen die Zugänge der Übungskonten mit, ohne Häkchen leer.
      const antwort = art === 'delete' ? jetzt : { ...jetzt, uebungskonten: [] };
      return HttpResponse.json(antwort, { status: code });
    };
  server.use(
    // Anmeldung mit Passwort an: das Häkchen steht da (LLH-2316).
    http.get('/api/auth/providers', () =>
      HttpResponse.json([
        { id: 'passwort', typ: 'passwort', anzeigename: 'Passwort', aktiviert: true },
      ]),
    ),
    http.get('/api/demo-data', () => {
      z.get += 1;
      return jetzt === 'aus' ? aus() : HttpResponse.json(jetzt);
    }),
    http.post('/api/demo-data/:lage', schreibe('post', 201)),
    http.post('/api/demo-data/:lage/reimport', schreibe('neu')),
    http.delete('/api/demo-data/:lage', schreibe('delete')),
  );
  return z;
}

/** Ein Knopf im Paneel einer Lage: ohne Import tragen beide Paneele „Importieren“. */
async function knopfIn(name: string | RegExp, lage = 'Starkregen') {
  return within(await screen.findByRole('region', { name: lage })).findByRole('button', { name });
}

function Pfad() {
  return <div>PFAD:{useLocation().pathname}</div>;
}

function setup(me: BenutzerAnzeige, route = adminDemoDatenPfad(), client?: QueryClient) {
  server.use(meHandler(me));
  return renderMitProviders(
    <Routes>
      <Route path="/admin" element={<AdminLayout />}>
        <Route path="demo-daten" element={<DemoDatenPage />} />
        <Route path=":gruppe/:sektion" element={<Pfad />} />
      </Route>
      <Route path="/einsaetze" element={<div>Einsatzliste</div>} />
      <Route path="/einsaetze/:id" element={<Pfad />} />
    </Routes>,
    { route, client },
  );
}

/** Gezählt wird die Message-Queue selbst. */
function toastsMit(wortlaut: string) {
  return [...document.querySelectorAll<HTMLElement>('.ant-message')].filter((n) =>
    n.textContent?.includes(wortlaut),
  );
}

async function offenerDialog(titel: string) {
  return screen.findByRole('dialog', { name: titel });
}

describe('DemoDatenPage — Menüeintrag (D13)', () => {
  it('System-Admin + 200: Eintrag „Demo-Daten“ steht im Menü und führt auf die Sektion', async () => {
    demoServer(NICHT_IMPORTIERT);
    setup(admin, '/admin/stammdaten/fahrzeuge');
    const eintrag = await screen.findByRole('menuitem', { name: 'Demo-Daten' });
    await userEvent.click(eintrag);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Demo-Daten' }),
    ).toBeInTheDocument();
    // Kein Zweck-Absatz unter dem Titel (LFH-1078).
    expect(screen.queryByText(/Übungseinsatz/)).toBeNull();
    // Die Markierung folgt der URL auch für den Sonderfall (menuKeys).
    expect(screen.getByRole('menuitem', { name: 'Demo-Daten' })).toHaveClass(
      'ant-menu-item-selected',
    );
  });

  it('System-Admin + 404: kein Eintrag, und kein Fehlerbild', async () => {
    const z = demoServer('aus');
    setup(admin, '/admin/stammdaten/fahrzeuge');
    // Die Abfrage IST gelaufen — sonst wäre die Abwesenheit auch grün, wenn der Hook nie feuert.
    await waitFor(() => expect(z.get).toBe(1));
    await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge');
    expect(screen.getByRole('menuitem', { name: 'Benutzer' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Demo-Daten' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // `retry: false`: ein 404 löst keine Wiederholungen aus.
    await new Promise((r) => setTimeout(r, 50));
    expect(z.get).toBe(1);
  });

  it('Führungskraft: kein Eintrag und keine Anfrage an /api/demo-data', async () => {
    const z = demoServer(NICHT_IMPORTIERT);
    setup(fuehrungskraft, '/admin/stammdaten/fahrzeuge');
    // Ankerpunkt: die Anmeldung ist aufgelöst, das Menü steht.
    expect(await screen.findByRole('menuitem', { name: 'Fahrzeuge' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('menuitem', { name: 'Demo-Daten' })).not.toBeInTheDocument();
    expect(z.get).toBe(0);
  });
});

describe('DemoDatenPage — Selbstschutz der Route', () => {
  it('404: die Route leitet auf /einsaetze', async () => {
    const z = demoServer('aus');
    setup(admin);
    expect(await screen.findByText('Einsatzliste')).toBeInTheDocument();
    expect(z.get).toBe(1);
  });

  it('Führungskraft: die Route leitet auf /einsaetze, ohne den Status abzufragen', async () => {
    const z = demoServer(NICHT_IMPORTIERT);
    setup(fuehrungskraft);
    expect(await screen.findByText('Einsatzliste')).toBeInTheDocument();
    expect(z.get).toBe(0);
  });
});

describe('DemoDatenPage — Status-Abfrage scheitert (Spec „Status-Abfrage scheitert“)', () => {
  it('500: Fehlerbild mit „Erneut abrufen“, keine Aktion, keine Umleitung', async () => {
    let gets = 0;
    server.use(
      http.get('/api/demo-data', () => {
        gets += 1;
        return HttpResponse.json({ error: 'Datenbank nicht erreichbar' }, { status: 500 });
      }),
    );
    setup(admin);
    expect(
      await screen.findByText('Der Stand der Demo-Daten konnte nicht geladen werden.'),
    ).toBeInTheDocument();
    const wiederholen = screen.getByRole('button', { name: 'Erneut abrufen' });
    expect(screen.queryByRole('button', { name: 'Importieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Neu importieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Entfernen' })).toBeNull();
    expect(screen.queryByText('Einsatzliste')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Demo-Daten' })).toBeInTheDocument();
    // „Erneut abrufen“ fragt wirklich neu (retry: false — ohne Klick bleibt es bei einem).
    expect(gets).toBe(1);
    await userEvent.click(wiederholen);
    await waitFor(() => expect(gets).toBe(2));
  });

  /** Ein Netzfehler kommt ohne Antwort an und darf nicht wie ein 404 aussehen und umleiten. */
  it('Netzfehler: Fehlerbild mit „Erneut abrufen“, keine Aktion, keine Umleitung, kein Menüeintrag', async () => {
    let gets = 0;
    server.use(
      http.get('/api/demo-data', () => {
        gets += 1;
        return HttpResponse.error();
      }),
    );
    setup(admin);
    expect(
      await screen.findByText('Der Stand der Demo-Daten konnte nicht geladen werden.'),
    ).toBeInTheDocument();
    const wiederholen = screen.getByRole('button', { name: 'Erneut abrufen' });
    expect(screen.queryByRole('button', { name: 'Importieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Neu importieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Entfernen' })).toBeNull();
    expect(screen.queryByText('Einsatzliste')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Demo-Daten' })).toBeInTheDocument();
    // Ankerpunkt für die Abwesenheit: das Menü steht, nur der Eintrag fehlt.
    expect(screen.getByRole('menuitem', { name: 'Benutzer' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Demo-Daten' })).toBeNull();
    expect(gets).toBe(1);
    await userEvent.click(wiederholen);
    await waitFor(() => expect(gets).toBe(2));
  });

  it('500: das Menü zeigt keinen Eintrag und kein Fehlerbild', async () => {
    // Der Eintrag hängt an Status 200. Bei 500 fehlt er wie bei 404; die Sektion bleibt per
    // Deeplink erreichbar und zeigt dort das Fehlerbild.
    let gets = 0;
    server.use(
      http.get('/api/demo-data', () => {
        gets += 1;
        return HttpResponse.json({ error: 'kaputt' }, { status: 500 });
      }),
    );
    setup(admin, '/admin/stammdaten/fahrzeuge');
    await waitFor(() => expect(gets).toBe(1));
    await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole('menuitem', { name: 'Benutzer' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Demo-Daten' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('DemoDatenPage — nicht importiert', () => {
  it('je Lage ein Paneel mit „Importieren“, kein Knopf im Kopf (LLH-1576)', async () => {
    demoServer(NICHT_IMPORTIERT);
    setup(admin);
    const regen = await screen.findByRole('region', { name: 'Starkregen' });
    const fest = screen.getByRole('region', { name: 'Stadtfest' });
    // Reihenfolge des Status: erst Starkregen, dann Stadtfest.
    expect(regen.compareDocumentPosition(fest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const paneel of [regen, fest]) {
      expect(within(paneel).getByText('Nicht importiert')).toBeInTheDocument();
      const knoepfe = within(paneel).getAllByRole('button');
      expect(knoepfe).toHaveLength(1);
      expect(knoepfe[0]).toHaveAccessibleName('Importieren');
      // Zwei gleichrangige Lagen: keine von beiden ist DIE Primäraktion.
      expect(knoepfe[0]).not.toHaveClass('ant-btn-primary');
    }
    expect(document.querySelector('[data-lfh="adminpage-aktionen"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Neu importieren' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Entfernen' })).not.toBeInTheDocument();
    // Ohne je importiert zu haben gibt es keinen Bericht.
    expect(screen.queryByRole('region', { name: /Letzter Vorgang/ })).not.toBeInTheDocument();
  });

  it('Importieren sendet POST, zeigt danach den Status und quittiert per Toast', async () => {
    const z = demoServer(NICHT_IMPORTIERT);
    setup(admin);
    await userEvent.click(await knopfIn('Importieren'));
    expect(await screen.findByText('241000sep26')).toBeInTheDocument();
    expect(z.post).toBe(1);
    expect(toastsMit('Demo-Lage Starkregen importiert')).toHaveLength(1);
    // Der Kopf-Slot ist bei aktivem Import leer.
    expect(document.querySelector('[data-lfh="adminpage-aktionen"]')).toBeNull();
  });
});

describe('DemoDatenPage — importiert', () => {
  it('Status mit Datum in Ortszeit und Einsatz als Link, Bericht je Art', async () => {
    demoServer(IMPORTIERT);
    setup(admin);
    const stand = await screen.findByRole('region', { name: 'Starkregen' });
    expect(within(stand).getByText('Importiert')).toBeInTheDocument();
    // 08:00 UTC → 10:00 in Berlin (Sommerzeit). `dayjs(s)` läse 08:00.
    expect(within(stand).getByText('241000sep26')).toBeInTheDocument();
    const link = within(stand).getByRole('link', { name: 'ÜBUNG – Starkregen Musterstadt' });
    expect(link).toHaveAttribute('href', '/einsaetze/41');

    const bericht = screen.getByRole('region', { name: 'Letzter Vorgang Starkregen' });
    expect(within(bericht).getByText('12 angelegt · 1 mitbenutzt')).toBeInTheDocument();
    expect(within(bericht).getByText('30 angelegt · 0 mitbenutzt')).toBeInTheDocument();
    expect(within(bericht).getByText('8 angelegt · 2 mitbenutzt')).toBeInTheDocument();
    expect(within(bericht).getByText('Fahrzeuge')).toBeInTheDocument();
    expect(within(bericht).getByText('Personal')).toBeInTheDocument();
    expect(within(bericht).getByText('Material')).toBeInTheDocument();
    expect(within(bericht).getByText('Einheiten-Vorlagen')).toBeInTheDocument();
    expect(within(bericht).getByText('2 angelegt · 0 mitbenutzt')).toBeInTheDocument();

    // Kein Knopf im Kopf; die beiden Vorgänge stehen beim Status und sind `danger`.
    expect(document.querySelector('[data-lfh="adminpage-aktionen"]')).toBeNull();
    expect(within(stand).getByRole('button', { name: 'Neu importieren' })).toHaveClass(
      'ant-btn-dangerous',
    );
    expect(within(stand).getByRole('button', { name: 'Entfernen' })).toHaveClass(
      'ant-btn-dangerous',
    );
  });

  it('verwaister Kopf (Einsatz fehlt): neutraler Ersatztext statt leerem Link', async () => {
    demoServer(gesamt(importiert(41, '', '2026-09-24 08:00:00')));
    setup(admin);
    const stand = await screen.findByRole('region', { name: 'Starkregen' });
    expect(within(stand).getByText('Einsatz nicht mehr vorhanden')).toBeInTheDocument();
    expect(within(stand).queryByRole('link')).not.toBeInTheDocument();
  });

  it('Entfernen: Rückfrage mit danger-Knopf, DELETE erst nach Bestätigung', async () => {
    const z = demoServer(IMPORTIERT);
    setup(admin);
    await userEvent.click(await knopfIn('Entfernen'));
    const dialog = await offenerDialog('Demo-Lage Starkregen entfernen?');
    const ok = within(dialog).getByRole('button', { name: 'Endgültig entfernen' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    // Genau EIN kurzer Satz zur Folge (LFH-1078).
    expect(
      within(dialog).getByText(
        'Der Demo-Einsatz wird samt Änderungen unwiderruflich gelöscht, ungenutzte Demo-Stammdaten ebenso.',
      ),
    ).toBeInTheDocument();
    // Die Rückfrage allein sendet nichts.
    expect(z.delete).toBe(0);
    await userEvent.click(ok);
    await waitFor(() => expect(z.delete).toBe(1));

    // Danach: nicht importiert, Bericht des Entfernens, wieder „Importieren“ im Paneel.
    const stand = await screen.findByRole('region', { name: 'Starkregen' });
    expect(await within(stand).findByText('Nicht importiert')).toBeInTheDocument();
    const bericht = screen.getByRole('region', { name: 'Letzter Vorgang Starkregen' });
    expect(within(bericht).getByText('11 entfernt · 1 behalten')).toBeInTheDocument();
    expect(within(bericht).getByText('30 entfernt · 0 behalten')).toBeInTheDocument();
    expect(await knopfIn('Importieren')).toBeInTheDocument();
    expect(toastsMit('Demo-Lage Starkregen entfernt')).toHaveLength(1);
  });

  it('Entfernen abbrechen sendet nichts', async () => {
    const z = demoServer(IMPORTIERT);
    setup(admin);
    await userEvent.click(await knopfIn('Entfernen'));
    const dialog = await offenerDialog('Demo-Lage Starkregen entfernen?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(z.delete).toBe(0);
  });

  it('Neu importieren: Rückfrage mit danger-Knopf, POST /reimport erst nach Bestätigung', async () => {
    const z = demoServer(IMPORTIERT);
    setup(admin);
    await userEvent.click(await knopfIn('Neu importieren'));
    const dialog = await offenerDialog('Demo-Lage Starkregen neu importieren?');
    const ok = within(dialog).getByRole('button', { name: 'Ersetzen' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    expect(
      within(dialog).getByText('Der Demo-Einsatz wird samt Änderungen unwiderruflich ersetzt.'),
    ).toBeInTheDocument();
    expect(z.neu).toBe(0);
    await userEvent.click(ok);
    await waitFor(() => expect(z.neu).toBe(1));
    expect(await screen.findByText('241315sep26')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ÜBUNG – Starkregen Musterstadt' })).toHaveAttribute(
      'href',
      '/einsaetze/52',
    );
    expect(toastsMit('Demo-Lage Starkregen neu importiert')).toHaveLength(1);
  });
});

describe('DemoDatenPage — Fehler stehen an der Seite (LFH-345)', () => {
  it('409 beim Import: Alert an der Seite mit Servertext, nicht in der Message-Queue', async () => {
    demoServer(NICHT_IMPORTIERT);
    server.use(
      http.post('/api/demo-data/starkregen', () =>
        HttpResponse.json({ error: 'Demo-Daten sind bereits importiert' }, { status: 409 }),
      ),
    );
    setup(admin);
    await userEvent.click(await knopfIn('Importieren'));
    const treffer = await screen.findByText('Demo-Daten sind bereits importiert');
    expect(treffer.closest('.ant-message')).toBeNull();
    expect(treffer.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByText('Import Starkregen fehlgeschlagen')).toBeInTheDocument();
    expect(toastsMit('Demo-Daten sind bereits importiert')).toHaveLength(0);
    expect(toastsMit('Demo-Lage Starkregen importiert')).toHaveLength(0);
  });

  it('422 beim Neu-Import: Alert an der Seite, der Dialog ist zu', async () => {
    demoServer(IMPORTIERT);
    server.use(
      http.post('/api/demo-data/starkregen/reimport', () =>
        HttpResponse.json(
          { error: 'Katalogeintrag fehlt: Einheitstyp „Betreuungszug“' },
          { status: 422 },
        ),
      ),
    );
    setup(admin);
    await userEvent.click(await knopfIn('Neu importieren'));
    const dialog = await offenerDialog('Demo-Lage Starkregen neu importieren?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ersetzen' }));
    const treffer = await screen.findByText('Katalogeintrag fehlt: Einheitstyp „Betreuungszug“');
    expect(treffer.closest('.ant-message')).toBeNull();
    expect(treffer.closest('.ant-modal')).toBeNull();
    expect(screen.getByText('Neu-Import Starkregen fehlgeschlagen')).toBeInTheDocument();
    expect(toastsMit('Katalogeintrag fehlt')).toHaveLength(0);
    // Der Stand ist unverändert.
    expect(screen.getByText('241000sep26')).toBeInTheDocument();
  });

  it('409: der Stand wird neu geladen, der Alert bleibt stehen', async () => {
    // Ein 409 heißt: jemand anderes hat den Stand geändert. Ohne Neuladen böte die Seite weiter
    // den gescheiterten Vorgang an.
    const z = demoServer(IMPORTIERT);
    let deletes = 0;
    server.use(
      http.get('/api/demo-data', () => {
        z.get += 1;
        // Ab dem gescheiterten DELETE liefert der Server den Stand des anderen Tabs.
        return HttpResponse.json(deletes > 0 ? ENTFERNT : IMPORTIERT);
      }),
      http.delete('/api/demo-data/starkregen', () => {
        deletes += 1;
        return HttpResponse.json({ error: 'Es sind keine Demo-Daten importiert' }, { status: 409 });
      }),
    );
    setup(admin);
    await userEvent.click(await knopfIn('Entfernen'));
    const dialog = await offenerDialog('Demo-Lage Starkregen entfernen?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Endgültig entfernen' }));
    expect(await screen.findByText('Es sind keine Demo-Daten importiert')).toBeInTheDocument();
    await waitFor(() => expect(z.get).toBe(2));
    const stand = screen.getByRole('region', { name: 'Starkregen' });
    expect(await within(stand).findByText('Nicht importiert')).toBeInTheDocument();
    expect(screen.getByText('Entfernen Starkregen fehlgeschlagen')).toBeInTheDocument();
    expect(screen.getByText('Es sind keine Demo-Daten importiert')).toBeInTheDocument();
  });

  it('der Alert geht beim nächsten Vorgang weg', async () => {
    demoServer(NICHT_IMPORTIERT);
    let erster = true;
    server.use(
      http.post('/api/demo-data/starkregen', () => {
        if (erster) {
          erster = false;
          return HttpResponse.json({ error: 'Kurz belegt' }, { status: 409 });
        }
        return undefined;
      }),
    );
    setup(admin);
    await userEvent.click(await knopfIn('Importieren'));
    expect(await screen.findByText('Kurz belegt')).toBeInTheDocument();
    await userEvent.click(await knopfIn('Importieren'));
    expect(await screen.findByText('241000sep26')).toBeInTheDocument();
    expect(screen.queryByText('Kurz belegt')).not.toBeInTheDocument();
  });
});

describe('DemoDatenPage — Netzfehler beim Vorgang', () => {
  it('nennt unter „Import …: Ausgang unklar“ den unklaren Ausgang, nicht „Speichern fehlgeschlagen“', async () => {
    demoServer(NICHT_IMPORTIERT);
    server.use(http.post('/api/demo-data/starkregen', () => HttpResponse.error()));
    setup(admin);
    await userEvent.click(await knopfIn('Importieren'));
    expect(await screen.findByText('Import Starkregen: Ausgang unklar')).toBeInTheDocument();
    // Mit Netz abgebrochen: der Server kann schon importiert haben (LLH-2696).
    const text = screen.getByText(AUSGANG_UNBEKANNT_TEXT);
    expect(text.closest('.ant-message')).toBeNull();
    expect(screen.queryByText('Speichern fehlgeschlagen')).toBeNull();
  });
});

/**
 * Nicht nur ein 409 lässt den Stand veralten: `apiSend` bricht nach 15 s ab, der Server kann
 * trotzdem committen. Nach JEDEM Fehler wird der Stand neu geladen, samt der übrigen Fächer.
 */
describe('DemoDatenPage — nach jedem Fehler wird neu geladen (D13)', () => {
  function clientMit(keys: (readonly unknown[])[]) {
    const client = erzeugeQueryClient({
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    });
    for (const k of keys) client.setQueryData(k, []);
    return client;
  }
  const invalidiert = (client: QueryClient, key: readonly unknown[]) =>
    client.getQueryState(key)?.isInvalidated;

  it('Netzfehler beim Import, der Server hat doch committet: die Seite zeigt den neuen Stand', async () => {
    const z = demoServer(NICHT_IMPORTIERT);
    let serverStand: DemoDatenStatus = NICHT_IMPORTIERT;
    server.use(
      http.get('/api/demo-data', () => {
        z.get += 1;
        return HttpResponse.json(serverStand);
      }),
      http.post('/api/demo-data/starkregen', () => {
        // Die Antwort geht verloren, die Transaktion stand schon.
        serverStand = IMPORTIERT;
        return HttpResponse.error();
      }),
    );
    const client = clientMit([globalKeys.einsaetze(), globalKeys.fahrzeugeListe('alle')]);
    setup(admin, adminDemoDatenPfad(), client);
    await userEvent.click(await knopfIn('Importieren'));
    expect(await screen.findByText('Import Starkregen: Ausgang unklar')).toBeInTheDocument();
    await waitFor(() => expect(z.get).toBe(2));
    const standPaneel = screen.getByRole('region', { name: 'Starkregen' });
    expect(await within(standPaneel).findByText('Importiert')).toBeInTheDocument();
    expect(invalidiert(client, globalKeys.einsaetze())).toBe(true);
    expect(invalidiert(client, globalKeys.fahrzeugeListe('alle'))).toBe(true);
    // Der Grund bleibt stehen: `vorgang.error` hängt nicht an der Abfrage.
    expect(screen.getByText('Import Starkregen: Ausgang unklar')).toBeInTheDocument();
  });

  it('500 beim Entfernen: Stand neu geladen, Abfragen des alten Demo-Einsatzes invalidiert', async () => {
    const z = demoServer(IMPORTIERT);
    server.use(
      http.delete('/api/demo-data/starkregen', () =>
        HttpResponse.json({ error: 'Datenbank belegt' }, { status: 500 }),
      ),
    );
    const client = clientMit([einsatzKeys.etb(41), einsatzKeys.etb(99)]);
    setup(admin, adminDemoDatenPfad(), client);
    await userEvent.click(await knopfIn('Entfernen'));
    const dialog = await offenerDialog('Demo-Lage Starkregen entfernen?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Endgültig entfernen' }));
    expect(await screen.findByText('Datenbank belegt')).toBeInTheDocument();
    await waitFor(() => expect(z.get).toBe(2));
    expect(invalidiert(client, einsatzKeys.etb(41))).toBe(true);
    expect(invalidiert(client, einsatzKeys.etb(99))).toBe(false);
  });
});

describe('DemoDatenPage — zwei Lagen nebeneinander (LLH-1576)', () => {
  it('Stadtfest importieren trifft nur die eigene Lage', async () => {
    const z = demoServer(IMPORTIERT);
    setup(admin);
    await userEvent.click(await knopfIn('Importieren', 'Stadtfest'));
    const fest = screen.getByRole('region', { name: 'Stadtfest' });
    expect(
      await within(fest).findByRole('link', {
        name: 'ÜBUNG – Sanitätsdienst Stadtfest Musterstadt',
      }),
    ).toHaveAttribute('href', '/einsaetze/60');
    expect(z.pfade).toEqual(['POST /api/demo-data/stadtfest']);
    expect(toastsMit('Demo-Lage Stadtfest importiert')).toHaveLength(1);
    // Der Starkregen steht unverändert daneben.
    const regen = screen.getByRole('region', { name: 'Starkregen' });
    expect(
      within(regen).getByRole('link', { name: 'ÜBUNG – Starkregen Musterstadt' }),
    ).toHaveAttribute('href', '/einsaetze/41');
    expect(screen.getByRole('region', { name: 'Letzter Vorgang Stadtfest' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Letzter Vorgang Starkregen' })).toBeInTheDocument();
  });

  it('Entfernen der Stadtfest-Lage nennt sie in der Rückfrage und lässt den Starkregen stehen', async () => {
    const z = demoServer(gesamt(REGEN, FEST));
    const client = erzeugeQueryClient({
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    });
    for (const k of [einsatzKeys.etb(41), einsatzKeys.etb(60)]) client.setQueryData(k, []);
    setup(admin, adminDemoDatenPfad(), client);
    await userEvent.click(await knopfIn('Entfernen', 'Stadtfest'));
    const dialog = await offenerDialog('Demo-Lage Stadtfest entfernen?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Endgültig entfernen' }));
    await waitFor(() => expect(z.pfade).toEqual(['DELETE /api/demo-data/stadtfest']));
    const fest = screen.getByRole('region', { name: 'Stadtfest' });
    expect(await within(fest).findByText('Nicht importiert')).toBeInTheDocument();
    expect(toastsMit('Demo-Lage Stadtfest entfernt')).toHaveLength(1);
    expect(
      within(screen.getByRole('region', { name: 'Starkregen' })).getByText('Importiert'),
    ).toBeInTheDocument();
    // Invalidiert wird der Einsatz der entfernten Lage, nicht der der anderen.
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.etb(60))?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(einsatzKeys.etb(41))?.isInvalidated).toBe(false);
  });

  it('ein Fehler nennt die Lage im Titel', async () => {
    demoServer(IMPORTIERT);
    server.use(
      http.post('/api/demo-data/stadtfest', () =>
        HttpResponse.json(
          { error: 'Diese Demo-Lage ist für die Organisation bereits importiert.' },
          { status: 409 },
        ),
      ),
    );
    setup(admin);
    await userEvent.click(await knopfIn('Importieren', 'Stadtfest'));
    expect(await screen.findByText('Import Stadtfest fehlgeschlagen')).toBeInTheDocument();
    expect(
      screen.getByText('Diese Demo-Lage ist für die Organisation bereits importiert.'),
    ).toBeInTheDocument();
  });

  it('ein laufender Vorgang sperrt auch die Knöpfe der anderen Lage', async () => {
    demoServer(IMPORTIERT);
    let freigeben: () => void = () => {};
    server.use(
      http.delete('/api/demo-data/starkregen', async () => {
        await new Promise<void>((r) => {
          freigeben = r;
        });
        return HttpResponse.json(ENTFERNT);
      }),
    );
    setup(admin);
    await userEvent.click(await knopfIn('Entfernen'));
    const dialog = await offenerDialog('Demo-Lage Starkregen entfernen?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Endgültig entfernen' }));
    const fest = screen.getByRole('region', { name: 'Stadtfest' });
    await waitFor(() =>
      expect(within(fest).getByRole('button', { name: 'Importieren' })).toBeDisabled(),
    );
    freigeben();
    await waitFor(() => expect(toastsMit('Demo-Lage Starkregen entfernt')).toHaveLength(1));
  });
});

describe('DemoDatenPage — Riegel gegen doppeltes Senden', () => {
  it('zwei Klicks im selben Takt senden genau einen POST', async () => {
    demoServer(NICHT_IMPORTIERT);
    let freigeben: () => void = () => {};
    let posts = 0;
    server.use(
      http.post('/api/demo-data/starkregen', async () => {
        posts += 1;
        await new Promise<void>((r) => {
          freigeben = r;
        });
        return HttpResponse.json({ ...IMPORTIERT, uebungskonten: [] }, { status: 201 });
      }),
    );
    setup(admin);
    const knopf = await knopfIn('Importieren');
    // Zwei synchrone Klicks: react-query meldet `pending` erst im nächsten Takt, antds `loading`
    // sperrt den zweiten nicht. Trägt nur der Riegel in der Absende-Funktion.
    fireEvent.click(knopf);
    fireEvent.click(knopf);
    await waitFor(() => expect(posts).toBe(1));
    // Sichtbar gesperrt, solange der Vorgang läuft (`disabled` neben dem Riegel).
    await waitFor(() => expect(knopf).toBeDisabled());
    await new Promise((r) => setTimeout(r, 50));
    expect(posts).toBe(1);
    freigeben();
    // Quittung statt Stand: dieser Handler setzt den Serverstand nicht, das Nachladen nach
    // der Invalidierung zeigt also wieder „nicht importiert“.
    await waitFor(() => expect(toastsMit('Demo-Lage Starkregen importiert')).toHaveLength(1));
    expect(posts).toBe(1);
  });
});

describe('DemoDatenPage — laufender Vorgang sperrt beide Knöpfe sichtbar', () => {
  it('während DELETE läuft, sind „Neu importieren“ und „Entfernen“ gesperrt', async () => {
    demoServer(IMPORTIERT);
    let freigeben: () => void = () => {};
    server.use(
      http.delete('/api/demo-data/starkregen', async () => {
        await new Promise<void>((r) => {
          freigeben = r;
        });
        return HttpResponse.json(ENTFERNT);
      }),
    );
    setup(admin);
    await userEvent.click(await knopfIn('Entfernen'));
    const dialog = await offenerDialog('Demo-Lage Starkregen entfernen?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Endgültig entfernen' }));
    const stand = screen.getByRole('region', { name: 'Starkregen' });
    await waitFor(() =>
      expect(within(stand).getByRole('button', { name: 'Neu importieren' })).toBeDisabled(),
    );
    expect(within(stand).getByRole('button', { name: /Entfernen/ })).toBeDisabled();
    freigeben();
    // Quittung statt Stand: dieser Handler setzt den Serverstand nicht (siehe Doppelklick-Test).
    await waitFor(() => expect(toastsMit('Demo-Lage Starkregen entfernt')).toHaveLength(1));
  });
});

describe('DemoDatenPage — Invalidierung nach dem Vorgang (D13)', () => {
  /**
   * Eigener Client mit `gcTime: Infinity`: `neuerQueryClient()` räumt unbeobachtete Einträge beim
   * ersten `await` weg, `isInvalidated` prüfte sonst einen Eintrag, den es nicht mehr gibt.
   */
  function clientMitFaechern() {
    const client = erzeugeQueryClient({
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    });
    const betroffen = [
      globalKeys.einsaetze(),
      globalKeys.fahrzeugeListe('alle'),
      globalKeys.fahrzeugVorschlaege(),
      globalKeys.personalListe('im-dienst'),
      globalKeys.personalVorschlaege(),
      globalKeys.materialListe('alle'),
      globalKeys.materialKategorien(),
      // LLH-1042: der Import legt Einheiten-Vorlagen an, das Entfernen nimmt sie.
      globalKeys.einheitVorlagenListe('alle'),
      einsatzKeys.etb(41),
      einsatzKeys.einsatz(41),
      einsatzKeys.person(41, 3),
    ];
    // Einheitstypen nutzt der Import nur mit, auch für die Vorlagen.
    const unberuehrt = [
      einsatzKeys.etb(99),
      globalKeys.benutzer(),
      globalKeys.qualifikationen(),
      globalKeys.einheitTypen(),
    ];
    for (const k of [...betroffen, ...unberuehrt, einsatzKeys.einsatz(52)]) {
      client.setQueryData(k, []);
    }
    return { client, betroffen, unberuehrt };
  }

  const invalidiert = (client: QueryClient, key: readonly unknown[]) =>
    client.getQueryState(key)?.isInvalidated;

  it('Neu importieren: Einsatzliste, Stammdaten, Status und alter wie neuer Demo-Einsatz', async () => {
    const z = demoServer(IMPORTIERT);
    const { client, betroffen, unberuehrt } = clientMitFaechern();
    setup(admin, adminDemoDatenPfad(), client);
    await userEvent.click(await knopfIn('Neu importieren'));
    const dialog = await offenerDialog('Demo-Lage Starkregen neu importieren?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ersetzen' }));
    await waitFor(() => expect(z.neu).toBe(1));
    await waitFor(() => expect(invalidiert(client, globalKeys.einsaetze())).toBe(true));
    for (const k of [...betroffen, einsatzKeys.einsatz(52)]) {
      expect(invalidiert(client, k), JSON.stringify(k)).toBe(true);
    }
    for (const k of unberuehrt) {
      expect(invalidiert(client, k), JSON.stringify(k)).toBe(false);
    }
    // Der Status ist beobachtet: er wird nicht bloß markiert, sondern neu geladen.
    await waitFor(() => expect(z.get).toBe(2));
    // Kein `removeQueries`: die Fächer stehen noch da.
    expect(client.getQueryData(einsatzKeys.etb(41))).toEqual([]);
  });

  it('Entfernen: die ID des alten Einsatzes kommt aus dem Stand VOR dem Vorgang', async () => {
    // Die DELETE-Antwort trägt kein `import` mehr — ohne den gemerkten Stand ginge die
    // Invalidierung der Einsatz-Abfragen ins Leere.
    demoServer(IMPORTIERT);
    const { client } = clientMitFaechern();
    setup(admin, adminDemoDatenPfad(), client);
    await userEvent.click(await knopfIn('Entfernen'));
    const dialog = await offenerDialog('Demo-Lage Starkregen entfernen?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Endgültig entfernen' }));
    await waitFor(() => expect(invalidiert(client, einsatzKeys.etb(41))).toBe(true));
    expect(invalidiert(client, einsatzKeys.person(41, 3))).toBe(true);
    expect(invalidiert(client, globalKeys.fahrzeugeListe('alle'))).toBe(true);
    expect(invalidiert(client, einsatzKeys.etb(99))).toBe(false);
  });
});

describe('DemoDatenPage — Übungskonten (LLH-2316)', () => {
  const PASSWORT_FUEHRUNG = 'ABCD-EFGH-JKLM';
  const PASSWORT_MITARBEIT = 'NPQR-STUV-WXYZ';

  function provider(passwort: boolean) {
    server.use(
      http.get('/api/auth/providers', () =>
        HttpResponse.json(
          passwort
            ? [{ id: 'passwort', typ: 'passwort', anzeigename: 'Passwort', aktiviert: true }]
            : [{ id: 'oidc', typ: 'oidc', anzeigename: 'Pocket ID', aktiviert: true }],
        ),
      ),
    );
  }

  const MIT_KONTEN: LageStand = {
    ...REGEN,
    bericht: {
      vorgang: 'importiert',
      zeitpunkt: '2026-09-24 08:00:00',
      je_art: [
        { art: 'fahrzeug', angelegt: 12, mitbenutzt: 1, entfernt: 0, behalten: 0 },
        { art: 'konto', angelegt: 1, mitbenutzt: 1, entfernt: 0, behalten: 0 },
      ],
    },
  };

  /** Import mit Häkchen: merkt sich den Body und antwortet mit den beiden Zugängen. */
  function importMitKonten() {
    const bodies: unknown[] = [];
    server.use(
      http.get('/api/demo-data', () => HttpResponse.json(NICHT_IMPORTIERT)),
      http.post('/api/demo-data/:lage', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(
          {
            ...gesamt(MIT_KONTEN),
            uebungskonten: [
              {
                benutzername: 'uebung-fuehrung-starkregen-1',
                anzeigename: 'Übung Führung (Starkregen)',
                rolle: 'fuehrung',
                einmalpasswort: PASSWORT_FUEHRUNG,
              },
              {
                benutzername: 'uebung-mitarbeit-starkregen-1',
                anzeigename: 'Übung Mitarbeit (Starkregen)',
                rolle: 'mitarbeit',
                einmalpasswort: PASSWORT_MITARBEIT,
              },
            ],
          },
          { status: 201 },
        );
      }),
    );
    return bodies;
  }

  it('mit Häkchen gehen die Zugänge in den Dialog, nicht in den Cache', async () => {
    provider(true);
    const bodies = importMitKonten();
    const client = erzeugeQueryClient({
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    });
    client.setQueryData(globalKeys.benutzer(), []);
    setup(admin, adminDemoDatenPfad(), client);

    const regen = await screen.findByRole('region', { name: 'Starkregen' });
    await userEvent.click(
      await within(regen).findByRole('checkbox', { name: 'Übungskonten anlegen' }),
    );
    await userEvent.click(within(regen).getByRole('button', { name: 'Importieren' }));

    const dialog = await offenerDialog('Übungskonten Starkregen');
    expect(within(dialog).getByText(PASSWORT_FUEHRUNG)).toBeInTheDocument();
    expect(within(dialog).getByText(PASSWORT_MITARBEIT)).toBeInTheDocument();
    expect(within(dialog).getByText('uebung-fuehrung-starkregen-1')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Nur jetzt sichtbar; beim ersten Anmelden wird ein neues Passwort verlangt.',
      ),
    ).toBeInTheDocument();
    expect(bodies).toEqual([{ uebungskonten: true }]);

    const imCache = JSON.stringify(client.getQueryData(globalKeys.demoDaten()));
    expect(imCache).not.toContain(PASSWORT_FUEHRUNG);
    expect(imCache).not.toContain(PASSWORT_MITARBEIT);
    // Neue Konten: die Benutzerliste ist veraltet.
    expect(client.getQueryState(globalKeys.benutzer())?.isInvalidated).toBe(true);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }));
    await waitFor(() => expect(screen.queryByText(PASSWORT_FUEHRUNG)).toBeNull());
  });

  it('ohne Häkchen geht der Import mit uebungskonten: false', async () => {
    provider(true);
    const bodies = importMitKonten();
    setup(admin);
    await userEvent.click(await knopfIn('Importieren'));
    await waitFor(() => expect(bodies).toEqual([{ uebungskonten: false }]));
  });

  it('ohne Anmeldung mit Passwort kein Häkchen, aber der Hinweis', async () => {
    demoServer(NICHT_IMPORTIERT);
    provider(false);
    setup(admin);
    const regen = await screen.findByRole('region', { name: 'Starkregen' });
    expect(
      await within(regen).findByText('Übungskonten brauchen die Anmeldung mit Passwort.'),
    ).toBeInTheDocument();
    expect(within(regen).queryByRole('checkbox')).toBeNull();
  });

  it('Berichtszeile Übungskonten: angelegt und wieder genutzt, beim Entfernen deaktiviert', async () => {
    provider(true);
    server.use(
      http.get('/api/demo-data', () =>
        HttpResponse.json(
          gesamt(MIT_KONTEN, {
            importiert: false,
            bericht: {
              vorgang: 'entfernt',
              zeitpunkt: '2026-09-24 13:00:00',
              je_art: [{ art: 'konto', angelegt: 0, mitbenutzt: 0, entfernt: 2, behalten: 0 }],
            },
          }),
        ),
      ),
    );
    setup(admin);
    const regen = await screen.findByRole('region', { name: 'Letzter Vorgang Starkregen' });
    expect(within(regen).getByText('1 angelegt · 1 wieder genutzt')).toBeInTheDocument();
    const fest = screen.getByRole('region', { name: 'Letzter Vorgang Stadtfest' });
    expect(within(fest).getByText('2 deaktiviert')).toBeInTheDocument();
  });
});
