import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../test/server';
import { neuerQueryClient, renderMitProviders, sortTarget } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import BenutzerPage from './BenutzerPage';
import { globalKeys } from '../api/queryKeys';
import { ANZEIGENAME_MAX } from '../api/eingabegrenzen';
import { adminFixture } from '../test/fixtures';
import { listeVon, oeffne, waehle as waehleOption } from '../test/auswahlListe';
import { warteAufMenueFokus } from '../test/menue';
import { eintraegeVon, oeffneKontextmenue, trennerVon } from '../test/kontextmenue';
import {
  EIGENES_KONTO,
  EIGENES_PASSWORT,
  LETZTER_ADMIN,
  SSO_KONTO,
} from '../stammdaten/rechteText';

const benutzer = adminFixture;

/**
 * Das OFFENE Menü, sonst `null`. antd lässt geschlossene Portale im Baum stehen, und jsdom kennt
 * kein `transitionend`: ein schließendes Menü bleibt in `ant-slide-up-leave` stehen, ohne je
 * `ant-dropdown-hidden` zu werden.
 */
const menueOffen = () =>
  document.querySelector<HTMLElement>(
    '.ant-dropdown:not(.ant-dropdown-hidden):not(.ant-slide-up-leave) [role="menu"]',
  );

function offenesMenue(): Promise<HTMLElement> {
  return waitFor(() => {
    const m = menueOffen();
    if (!m) throw new Error('kein offenes Menü');
    return m;
  });
}

/**
 * Der Auslöser des Aktionsmenüs einer Zeile, auf jeder Breite (LFH-1122). Die Fixtures tragen den
 * Anzeigenamen klein als Benutzernamen („Eva“, `eva`).
 */
const ausloeser = (anzeigename: string) =>
  screen.findByRole('button', {
    name: `Aktionen zu Benutzer ${anzeigename} (@${anzeigename.toLowerCase()})`,
  });

/**
 * Öffnet das Aktionsmenü der Zeile `anzeigename` und liefert es, erst wenn ein Menü den Fokus hat:
 * `Dropdown autoFocus` zieht ihn drei Frames nach dem Öffnen ins Menü und bricht das beim
 * Schließen nicht ab (LLH-1390, `test/menue.ts`). Ein früherer Klick ließe ihn dem Dialog danach
 * wieder wegnehmen.
 */
async function oeffneMenue(anzeigename: string): Promise<HTMLElement> {
  await userEvent.click(await ausloeser(anzeigename));
  const menue = await offenesMenue();
  await warteAufMenueFokus();
  return menue;
}

/** Wählt im Aktionsmenü der Zeile `anzeigename` den Eintrag `eintrag` (siehe `oeffneMenue`). */
async function waehle(anzeigename: string, eintrag: string) {
  const menue = await oeffneMenue(anzeigename);
  await userEvent.click(within(menue).getByRole('menuitem', { name: eintrag }));
}

describe('BenutzerPage', () => {
  it('listet Benutzer', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([benutzer()])),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    // Benutzername-Zelle (@admin) ist eindeutig — der Name „Admin" kollidiert sonst mit dem Rollen-Tag.
    expect(await screen.findByText('@admin')).toBeInTheDocument();
    // Kein Zweck-Absatz unter dem Titel (LFH-1078).
    expect(screen.queryByText(/Benutzerkonten verwalten/)).toBeNull();
  });

  it('markiert Übungskonten aus dem Demo-Import (LLH-2316)', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({
            id: 9,
            anzeigename: 'Übung Führung (Starkregen)',
            benutzername: 'uebung-fuehrung-starkregen-1',
            system_rolle: 'keiner',
            ist_demo: true,
          }),
        ]),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    const zeile = (await screen.findByText('@uebung-fuehrung-starkregen-1')).closest('tr');
    expect(zeile).not.toBeNull();
    expect(within(zeile as HTMLElement).getByText('Demo')).toHaveAttribute(
      'title',
      'Übungskonto aus dem Demo-Import',
    );
    const adminZeile = screen.getByText('@admin').closest('tr') as HTMLElement;
    expect(within(adminZeile).queryByText('Demo')).toBeNull();
  });

  it('legt einen neuen Benutzer an', async () => {
    let angelegt = false;
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json(
          angelegt
            ? [
                benutzer(),
                benutzer({
                  id: 2,
                  anzeigename: 'Eva',
                  benutzername: 'eva',
                  system_rolle: 'keiner',
                }),
              ]
            : [benutzer()],
        ),
      ),
      http.post('/api/users', () => {
        angelegt = true;
        return HttpResponse.json(benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva' }), {
          status: 201,
        });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    await userEvent.type(screen.getByLabelText('Anzeigename'), 'Eva');
    await userEvent.type(screen.getByLabelText('Benutzername'), 'eva');
    await userEvent.type(screen.getByLabelText('Passwort'), 'geheim123');
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(screen.getByText('Eva')).toBeInTheDocument());
  });

  it('bearbeitet den Anzeigenamen eines Benutzers', async () => {
    let patchBody: Record<string, unknown> | null = null;
    let bearbeitet = false;
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({
            id: 2,
            anzeigename: bearbeitet ? 'Eva Neu' : 'Eva',
            benutzername: 'eva',
            system_rolle: 'keiner',
          }),
        ]),
      ),
      http.patch('/api/users/2', async ({ request }) => {
        patchBody = (await request.json()) as Record<string, unknown>;
        bearbeitet = true;
        return HttpResponse.json(
          benutzer({ id: 2, anzeigename: 'Eva Neu', benutzername: 'eva', system_rolle: 'keiner' }),
        );
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    await waehle('Eva', 'Bearbeiten');

    const input = await screen.findByLabelText('Anzeigename');
    await userEvent.clear(input);
    await userEvent.type(input, 'Eva Neu');
    expect(input).toHaveValue('Eva Neu');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({ anzeigename: 'Eva Neu' });
    await waitFor(() => expect(screen.getByText('Eva Neu')).toBeInTheDocument());
  });

  it('Grenze: ein Anzeigename über 200 Zeichen nennt die Überlänge, kürzt nicht und legt nichts an', async () => {
    let gesendet = false;
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([benutzer()])),
      http.post('/api/users', () => {
        gesendet = true;
        return HttpResponse.json(benutzer({ id: 2 }), { status: 201 });
      }),
    );
    const nutzer = userEvent.setup();
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    await nutzer.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    const zuLang = 'x'.repeat(ANZEIGENAME_MAX + 1);
    const name = screen.getByLabelText('Anzeigename');
    await nutzer.click(name);
    await nutzer.paste(zuLang);
    await nutzer.type(screen.getByLabelText('Benutzername'), 'eva');
    await nutzer.type(screen.getByLabelText('Passwort'), 'geheim123');
    await nutzer.click(screen.getByRole('button', { name: 'Anlegen' }));

    expect(
      await screen.findByText('Anzeigename darf höchstens 200 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(screen.getByText('201 / 200 · zu lang')).toBeInTheDocument();
    expect(name).toHaveValue(zuLang);
    expect(gesendet).toBe(false);
  });

  it('Grenze: ein Bestandsname über 200 Zeichen bleibt beim Bearbeiten stehen und sperrt das Speichern', async () => {
    let gesendet = false;
    const zuLang = 'Eva' + 'x'.repeat(ANZEIGENAME_MAX);
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({ id: 2, anzeigename: zuLang, benutzername: 'eva', system_rolle: 'keiner' }),
        ]),
      ),
      http.patch('/api/users/2', () => {
        gesendet = true;
        return HttpResponse.json(benutzer({ id: 2 }));
      }),
    );
    const nutzer = userEvent.setup();
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    await nutzer.click(
      await screen.findByRole('button', { name: `Aktionen zu Benutzer ${zuLang} (@eva)` }),
    );
    const menue = await offenesMenue();
    await warteAufMenueFokus();
    await nutzer.click(within(menue).getByRole('menuitem', { name: 'Bearbeiten' }));

    const name = await screen.findByLabelText('Anzeigename');
    expect(name).toHaveValue(zuLang);
    expect(screen.getByText('203 / 200 · zu lang')).toBeInTheDocument();
    await nutzer.click(screen.getByRole('button', { name: 'Speichern' }));

    expect(
      await screen.findByText('Anzeigename darf höchstens 200 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(name).toHaveValue(zuLang);
    expect(gesendet).toBe(false);
  });

  it('reaktiviert einen deaktivierten Benutzer', async () => {
    let patchBody: Record<string, unknown> | null = null;
    let reaktiviert = false;
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({
            id: 2,
            anzeigename: 'Eva',
            benutzername: 'eva',
            system_rolle: 'keiner',
            aktiv: reaktiviert,
          }),
        ]),
      ),
      http.patch('/api/users/2', async ({ request }) => {
        patchBody = (await request.json()) as Record<string, unknown>;
        reaktiviert = true;
        return HttpResponse.json(
          benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
        );
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    // Deaktivierter Nutzer zeigt kein „Deaktivieren", aber „Reaktivieren".
    await waehle('Eva', 'Reaktivieren');

    await waitFor(() => expect(patchBody).toEqual({ aktiv: true }));
    // Nach dem Refetch rendert die Tabelle neu — Zeile frisch holen statt stale Referenz.
    await waitFor(() => {
      const zeile = screen.getByText('Eva').closest('tr') as HTMLElement;
      expect(within(zeile).queryByText('deaktiviert')).not.toBeInTheDocument();
    });
  });

  it('bietet bei einem inaktiven SSO-Konto „Freischalten“ statt „Reaktivieren“', async () => {
    // Neue SSO-Konten warten auf Freischaltung (LLH-2177); ein lokales Konto heißt weiter
    // „Reaktivieren“.
    let patchBody: Record<string, unknown> | null = null;
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({
            id: 2,
            anzeigename: 'Eva',
            benutzername: 'eva',
            system_rolle: 'keiner',
            aktiv: false,
            passwort_gesetzt: false,
          }),
          benutzer({
            id: 3,
            anzeigename: 'Max',
            benutzername: 'max',
            system_rolle: 'keiner',
            aktiv: false,
          }),
        ]),
      ),
      http.patch('/api/users/2', async ({ request }) => {
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
        );
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    const maxMenue = await oeffneMenue('Max');
    expect(within(maxMenue).getByRole('menuitem', { name: 'Reaktivieren' })).toBeInTheDocument();
    expect(within(maxMenue).queryByRole('menuitem', { name: 'Freischalten' })).toBeNull();
    await userEvent.keyboard('{Escape}');

    await waehle('Eva', 'Freischalten');
    await waitFor(() => expect(patchBody).toEqual({ aktiv: true }));
  });

  it('sperrt beim Reaktivieren nur die geklickte Zeile, nicht alle', async () => {
    const patchIds: number[] = [];
    // Default-No-op: der Executor läuft synchron und ersetzt ihn sofort durch den echten Resolver.
    let freigeben: () => void = () => {};
    const blockiert = new Promise<void>((res) => {
      freigeben = () => res();
    });
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({
            id: 2,
            anzeigename: 'Eva',
            benutzername: 'eva',
            system_rolle: 'keiner',
            aktiv: false,
          }),
          benutzer({
            id: 3,
            anzeigename: 'Max',
            benutzername: 'max',
            system_rolle: 'keiner',
            aktiv: false,
          }),
        ]),
      ),
      http.patch('/api/users/:id', async ({ params }) => {
        patchIds.push(Number(params.id));
        await blockiert; // erste Anfrage bewusst in-flight halten
        return HttpResponse.json(benutzer({ id: Number(params.id), aktiv: true }));
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    await waehle('Eva', 'Reaktivieren');
    // Trotz laufender erster Reaktivierung muss die zweite Zeile bedienbar bleiben.
    await waehle('Max', 'Reaktivieren');

    await waitFor(() => expect(patchIds).toEqual([2, 3]));
    freigeben();
  });

  /**
   * „Deaktivieren" zeigt eine zeilenweise Ladeanzeige: ohne Rückmeldung lädt eine unumkehrbar
   * wirkende Aktion zum zweiten Klick ein. Die zweite Zeile ist die schärfere Hälfte — ein
   * ungescoptes `loading={deaktivieren.isPending}` erfüllte die erste ebenfalls.
   */
  it('zeigt den Ladezustand beim Deaktivieren NUR an der geklickten Zeile', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
          benutzer({ id: 3, anzeigename: 'Max', benutzername: 'max', system_rolle: 'keiner' }),
        ]),
      ),
      http.post('/api/users/:id/deactivate', () => new Promise(() => {})),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    // Ohne Rückfrage (LFH-966): Deaktivieren ist über „Reaktivieren" umkehrbar (LFH-363).
    await waehle('Eva', 'Deaktivieren');

    await waitFor(async () => expect(await ausloeser('Eva')).toHaveClass('ant-btn-loading'));
    expect(await ausloeser('Max')).not.toHaveClass('ant-btn-loading');
  });

  // Geprüft wird, was Suche, Sortierung und Statusfilter mit den Zeilen tun. Die stehende Kopfzeile
  // schiebt eine verborgene Messzeile als erste Körperzeile ein, deshalb `tr.ant-table-row`.
  it('sucht, sortiert und filtert die Benutzerliste', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({
            id: 2,
            anzeigename: 'Eva',
            benutzername: 'eva',
            system_rolle: 'keiner',
            aktiv: false,
          }),
        ]),
      ),
    );
    const { container } = renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    await screen.findByText('@eva');
    const namen = () =>
      Array.from(container.querySelectorAll('tr.ant-table-row td:first-child')).map(
        (z) => z.textContent,
      );
    expect(namen()).toEqual(['Admin', 'Eva']);

    // Gesucht wird der Rohwert: „eva", nicht das gerenderte „@eva".
    const feld = screen.getByPlaceholderText('Name oder Benutzername');
    await userEvent.type(feld, 'eva');
    await waitFor(() => expect(namen()).toEqual(['Eva']));
    await userEvent.clear(feld);
    await waitFor(() => expect(namen()).toHaveLength(2));

    // Zweimal klicken: aufsteigend ist hier die Serverreihenfolge, erst absteigend beweist das
    // Sortieren.
    const kopf = sortTarget(screen.getByRole('columnheader', { name: /Name/ }));
    await userEvent.click(kopf);
    await userEvent.click(kopf);
    await waitFor(() => expect(namen()).toEqual(['Eva', 'Admin']));

    // Der Filterkorb hängt in einem Portal an `document.body`, nicht im Container.
    const status = screen.getByRole('columnheader', { name: /Status/ });
    await userEvent.click(status.querySelector('.ant-table-filter-trigger') as HTMLElement);
    const korb = document.querySelector('.ant-table-filter-dropdown') as HTMLElement;
    await userEvent.click(within(korb).getByText(/^deaktiviert \(\d+\)$/));
    // `test/utils.tsx` montiert `ConfigProvider` ohne Locale — die Schaltfläche heißt „OK".
    await userEvent.click(within(korb).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(namen()).toEqual(['Eva']));
  });

  /**
   * Partnerpaar: die negative Hälfte allein belegte nichts (ein geänderter Leertext machte sie
   * trivial grün). Erst die positive Hälfte mit gleichem Literal macht sie zu einer Aussage über
   * die Zustandsweiche.
   */
  it('zeigt bei gescheitertem Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => new HttpResponse(null, { status: 500 })),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Benutzer')).not.toBeInTheDocument();
  });

  it('zeigt bei leerem Katalog den Leertext und KEINEN Fehler', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    expect(await screen.findByText('Noch keine Benutzer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });

  /**
   * Die fixierte Namensspalte ist gedeckelt (LFH-819). Ohne Zahlbreite wuchs sie mit dem längsten
   * Anzeigenamen, und auf 390 px lag „Bearbeiten" beim Tabben vollständig unter ihr (WCAG 2.4.11,
   * Nachweis im Browser: `e2e/fokus-verdeckung.spec.ts`). Hier steht die Verdrahtung: genau eine
   * Fließspalte, alle übrigen mit Zahl (Regel „Fließende Spalte", LFH-523), also eine Tabellenbreite
   * als Zahl statt `max-content`, und der lange Name bricht in seiner Zelle um.
   */
  it('deckelt die fixierte Namensspalte, ein langer Name bricht um', async () => {
    const warnung = vi.spyOn(console, 'warn');
    const langerName = 'Maximiliane Kirchgassner-Wohlfahrt';
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([benutzer({ id: 2, anzeigename: langerName, benutzername: 'mkw' })]),
      ),
    );
    const { container } = renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    const name = await screen.findByText(langerName);

    const koerper = container.querySelector<HTMLTableElement>('.ant-table-body table')!;
    // Σ der Zahlbreiten + Mindestmaß der Fließspalte, als Literal (zurückgerechnet prüfte die Zahl
    // die Rechnung gegen sich selbst). 656 statt 644: die Spalte „Aktionen“ wächst auf die
    // Mindestbreite ihres Kopfs (LLH-1788, Kopfschrift 10 px, LLH-1954); ohne Leinwand schätzt
    // jsdom die Schrift großzügig.
    expect(koerper.style.width).toBe('656px');
    expect(koerper.style.tableLayout).toBe('auto');
    // Spalte 0 trägt ihre Zahl; unter `auto` ist sie Vorzugsbreite, der Umbruch hält sie dort.
    expect(koerper.querySelector('col')).toHaveStyle({ width: '136px' });
    expect(name.closest('td')).toHaveClass('ant-table-cell-fix');
    expect(name).toHaveStyle({ overflowWrap: 'anywhere' });
    // Ein Opt-in, das nicht trägt, meldet sich in DEV — hier darf es das nicht.
    expect(warnung).not.toHaveBeenCalledWith(expect.stringContaining('[KatalogTabelle]'));
    warnung.mockRestore();
  });

  it('zeigt die Anmeldungen einer Person im Dialog und beendet alle (LFH-1092)', async () => {
    let beendet = false;
    const eva = benutzer({
      id: 2,
      anzeigename: 'Eva',
      benutzername: 'eva',
      system_rolle: 'keiner',
    });
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([benutzer(), eva])),
      http.get('/api/users/2/sessions', () =>
        HttpResponse.json(
          beendet
            ? []
            : [
                {
                  kennung: 'a'.repeat(32),
                  angemeldet_at: '2026-10-09 08:00:00',
                  zuletzt_gesehen_at: '2026-10-09 08:00:00',
                  geraet: 'Safari · iPadOS',
                  aktuell: false,
                },
                {
                  kennung: 'b'.repeat(32),
                  angemeldet_at: '2026-10-09 08:00:00',
                  zuletzt_gesehen_at: '2026-10-09 08:00:00',
                  geraet: 'Firefox · Windows',
                  aktuell: false,
                },
              ],
        ),
      ),
      http.post('/api/users/2/sessions/end', () => {
        beendet = true;
        return HttpResponse.json({ beendet: 2 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    await waehle('Eva', 'Anmeldungen');
    const dialog = await screen.findByRole('dialog', { name: 'Anmeldungen · Eva' });
    expect(await within(dialog).findByText('Safari · iPadOS')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Alle beenden' }));
    expect(await within(dialog).findByText('Keine Anmeldungen')).toBeInTheDocument();
    expect(beendet).toBe(true);
  });

  it('zeigt die Passkey-Anzahl und verwaltet die Passkeys einer Person im Dialog (LLH-2174)', async () => {
    let passkeys = [
      { id: 7, label: 'Büro-Laptop', created_at: '2026-10-09 08:00:00', last_used_at: null },
      { id: 8, label: 'Handy', created_at: '2026-10-10 08:00:00', last_used_at: null },
    ];
    const abfragen: string[] = [];
    const eva = benutzer({
      id: 2,
      anzeigename: 'Eva',
      benutzername: 'eva',
      system_rolle: 'keiner',
    });
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([benutzer(), { ...eva, passkey_anzahl: passkeys.length }]),
      ),
      http.get('/api/users/2/passkeys', () => HttpResponse.json(passkeys)),
      http.delete('/api/users/2/passkeys/:id', ({ request, params }) => {
        abfragen.push(`${params.id}?${new URL(request.url).searchParams}`);
        passkeys = passkeys.filter((p) => String(p.id) !== params.id);
        return HttpResponse.json({ passkeys_removed: 1, sessions_ended: 2 });
      }),
      http.delete('/api/users/2/passkeys', ({ request }) => {
        abfragen.push(`alle?${new URL(request.url).searchParams}`);
        passkeys = [];
        return HttpResponse.json({ passkeys_removed: 1, sessions_ended: 0 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    expect(await screen.findByText('2 Passkeys')).toBeInTheDocument();
    // Das eigene Konto hat keinen Passkey: keine Anzahl, kein Menüeintrag.
    expect(screen.getAllByText(/Passkeys?$/)).toHaveLength(1);
    await waehle('Eva', 'Passkeys …');
    const dialog = await screen.findByRole('dialog', { name: 'Passkeys · Eva' });
    expect(await within(dialog).findByText('Büro-Laptop')).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Passkey Büro-Laptop entfernen' }),
    );
    const frage = await screen.findByRole('dialog', { name: 'Passkey „Büro-Laptop“ entfernen?' });
    // Beim Admin enden ALLE Anmeldungen der Person, nicht nur „andere“.
    expect(
      within(frage).getByRole('checkbox', { name: 'Auch alle Anmeldungen dieses Kontos beenden' }),
    ).toBeChecked();
    await userEvent.click(within(frage).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => expect(abfragen).toEqual(['7?end_sessions=true']));
    expect(
      await screen.findByText('1 Passkey entfernt · 2 Anmeldungen beendet'),
    ).toBeInTheDocument();
    // Die Liste und die Anzahl in der Zeile ziehen nach.
    await waitFor(() => expect(within(dialog).queryByText('Büro-Laptop')).toBeNull());
    expect(await screen.findByText('1 Passkey')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Alle entfernen' })).toBeNull();
  });

  it('entfernt alle Passkeys einer Person auf einmal (LLH-2174)', async () => {
    let passkeys = [
      { id: 7, label: 'A', created_at: '2026-10-09 08:00:00', last_used_at: null },
      { id: 8, label: 'B', created_at: '2026-10-10 08:00:00', last_used_at: null },
    ];
    let query = '';
    const eva = benutzer({
      id: 2,
      anzeigename: 'Eva',
      benutzername: 'eva',
      system_rolle: 'keiner',
    });
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([benutzer(), { ...eva, passkey_anzahl: passkeys.length }]),
      ),
      http.get('/api/users/2/passkeys', () => HttpResponse.json(passkeys)),
      http.delete('/api/users/2/passkeys', ({ request }) => {
        query = new URL(request.url).search;
        passkeys = [];
        return HttpResponse.json({ passkeys_removed: 2, sessions_ended: 1 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    await waehle('Eva', 'Passkeys …');
    const dialog = await screen.findByRole('dialog', { name: 'Passkeys · Eva' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Alle entfernen' }));
    const frage = await screen.findByRole('dialog', { name: 'Alle Passkeys entfernen?' });
    await userEvent.click(within(frage).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => expect(query).toBe('?end_sessions=true'));
    expect(await within(dialog).findByText('Noch kein Passkey angelegt')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/^\d Passkeys?$/)).toBeNull());
  });

  it('bietet „Passkeys …“ auf der eigenen Zeile nicht an: die eigenen verwaltet das Profil (LLH-2174)', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer({ passkey_anzahl: 2 }),
          benutzer({
            id: 2,
            anzeigename: 'Eva',
            benutzername: 'eva',
            system_rolle: 'keiner',
            passkey_anzahl: 1,
          }),
        ]),
      ),
    );
    renderMitProviders(<BenutzerPage />);
    await screen.findByText('@eva');
    // Die Anzahl steht auch auf der eigenen Zeile, der Eintrag nicht.
    expect(screen.getByText('2 Passkeys')).toBeInTheDocument();
    const eigenes = await oeffneMenue('Admin');
    expect(within(eigenes).queryByRole('menuitem', { name: 'Passkeys …' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    const fremdes = await oeffneMenue('Eva');
    expect(within(fremdes).getByRole('menuitem', { name: 'Passkeys …' })).toBeInTheDocument();
  });

  it('bietet „Passkeys …“ nur bei vorhandenen Passkeys an (LLH-2174)', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
        ]),
      ),
    );
    renderMitProviders(<BenutzerPage />);
    await screen.findByText('@eva');
    const menue = await oeffneMenue('Eva');
    expect(within(menue).queryByRole('menuitem', { name: 'Passkeys …' })).toBeNull();
    expect(screen.queryByText(/Passkeys?$/)).toBeNull();
  });

  it('leitet Nicht-Admins weg von der Benutzerverwaltung', async () => {
    server.use(
      meHandler(benutzer({ system_rolle: 'keiner' })),
      http.get('/api/users', () =>
        HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 }),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    expect(await screen.findByText('Einsatz-Liste')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Benutzer anlegen' })).not.toBeInTheDocument();
  });

  /**
   * Zwei Benutzer, damit „Bearbeiten"-Zeilen unterscheidbar sind; die Prüfungen brauchen Anlegen-
   * und Bearbeiten-Dialog.
   */
  function renderMitZwei() {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
          benutzer({ id: 3, anzeigename: 'Ben', benutzername: 'ben', system_rolle: 'keiner' }),
        ]),
      ),
    );
    return renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
  }

  /**
   * Die Zusicherung von `ErfassungsModal` für beide Dialoge: Enter kommt aus der nativen
   * Formularübermittlung und greift nur, wenn der Knopf im `<form>` liegt. Per Tastendruck nicht
   * belegbar — beide Masken tragen `Select`, das bei Enter `preventDefault()` ruft. Beide Hälften
   * sind die Aussage: keine antd-Fußzeile und der Knopf hat ein `form` als Vorfahr.
   */
  it('beide Dialoge tragen keine antd-Fusszeile — der Absende-Knopf liegt im Formular', async () => {
    renderMitZwei();
    await userEvent.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    await screen.findByRole('dialog');
    const anlegen = screen.getByRole('dialog', { name: 'Neuen Benutzer anlegen' });
    expect(anlegen.querySelector('.ant-modal-footer')).toBeNull();
    expect(within(anlegen).getByRole('button', { name: 'Anlegen' }).closest('form')).not.toBeNull();
    await userEvent.click(within(anlegen).getByRole('button', { name: 'Abbrechen' }));

    await waehle('Eva', 'Bearbeiten');
    const bearbeiten = screen.getByRole('dialog', { name: 'Benutzer bearbeiten' });
    expect(bearbeiten.querySelector('.ant-modal-footer')).toBeNull();
    expect(
      within(bearbeiten).getByRole('button', { name: 'Speichern' }).closest('form'),
    ).not.toBeNull();
  });

  /**
   * Den Fokus setzt die Hülle, kein handgesetztes `autoFocus`.
   *
   * Bewusst zwei Tests: beide Masken haben ein Feld `anzeigename`, antds `Form.Item` leitet daraus
   * die DOM-`id` ab. In jsdom räumt `destroyOnHidden` den geschlossenen Dialog nicht ab (die
   * Schließanimation läuft nie zu Ende), und `getByLabelText` löste über `for` auf die Eingabe des
   * falschen Dialogs auf.
   */
  it('setzt im Anlegen-Dialog den Fokus ins erste Feld', async () => {
    renderMitZwei();
    await userEvent.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    const anlegen = await screen.findByRole('dialog');
    await waitFor(() => expect(within(anlegen).getByLabelText('Anzeigename')).toHaveFocus());
  });

  it('setzt im Bearbeiten-Dialog den Fokus ins erste Feld', async () => {
    renderMitZwei();
    await waehle('Eva', 'Bearbeiten');
    const bearbeiten = await screen.findByRole('dialog');
    await waitFor(() => expect(within(bearbeiten).getByLabelText('Anzeigename')).toHaveFocus());
  });

  /**
   * Die Hülle setzt auf allen vier Auswegen zurück, die Vorbelegung läuft über einen Effekt. Hier
   * fiele auf, wenn die Vorbelegung fehlte: der zweite Benutzer trüge Namen und Rollen des ersten.
   *
   * Bewusst mit Wertunterschied in allen drei Feldern — sonst blieben die Rollen-Selects ungeprüft.
   */
  it('zeigt beim Wechsel von Benutzer A zu Benutzer B wirklich B', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer({
            id: 2,
            anzeigename: 'Eva',
            benutzername: 'eva',
            system_rolle: 'admin',
            org_rolle: 'fuehrungskraft',
          }),
          benutzer({
            id: 3,
            anzeigename: 'Ben',
            benutzername: 'ben',
            system_rolle: 'keiner',
            org_rolle: 'keine',
          }),
        ]),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    await waehle('Eva', 'Bearbeiten');
    await screen.findByRole('dialog');
    const ersterDialog = screen.getByRole('dialog', { name: 'Benutzer bearbeiten' });
    expect(within(ersterDialog).getByLabelText('Anzeigename')).toHaveValue('Eva');
    // Der gewählte Wert eines antd-`Select` steht im sichtbaren Auswahl-Element, nicht
    // im `<input>` — der zugängliche Name der Combobox ist die Feldbeschriftung.
    expect(within(ersterDialog).getByText('System-Admin')).toBeInTheDocument();
    expect(within(ersterDialog).getByText('Führungskraft der Organisation')).toBeInTheDocument();
    await userEvent.click(within(ersterDialog).getByRole('button', { name: 'Abbrechen' }));

    await waehle('Ben', 'Bearbeiten');
    const zweiterDialog = screen.getByRole('dialog', { name: 'Benutzer bearbeiten' });
    await waitFor(() =>
      expect(within(zweiterDialog).getByLabelText('Anzeigename')).toHaveValue('Ben'),
    );
    // Beide Rollenfelder heißen ohne Rolle „Keine“ (LLH-1818).
    expect(within(zweiterDialog).getAllByText('Keine')).toHaveLength(2);
    expect(within(zweiterDialog).queryByText('System-Admin')).toBeNull();
    expect(within(zweiterDialog).queryByText(/Führungskraft/)).toBeNull();
  });

  /**
   * `onErfassen` bekommt `mutateAsync`, nicht `mutate` — sonst löste die Hülle den Erfolgszweig
   * aus, während der Server ablehnt. Geprüft wird das Ergebnis.
   */
  it('lässt nach einer Ablehnung den Anlegen-Dialog samt Wortlaut stehen', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([benutzer()])),
      http.post('/api/users', () =>
        HttpResponse.json({ error: 'Benutzername bereits vergeben' }, { status: 422 }),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
        <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    await userEvent.type(screen.getByLabelText('Anzeigename'), 'Eva');
    await userEvent.type(screen.getByLabelText('Benutzername'), 'admin');
    await userEvent.type(screen.getByLabelText('Passwort'), 'geheim123');
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));

    const dialog = screen.getByRole('dialog', { name: 'Neuen Benutzer anlegen' });
    // Der Grund steht IM Dialog (LFH-966), nicht im Toast.
    expect(await within(dialog).findByText('Benutzername bereits vergeben')).toBeInTheDocument();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    expect(within(dialog).getByLabelText('Anzeigename')).toHaveValue('Eva');
    expect(within(dialog).getByLabelText('Benutzername')).toHaveValue('admin');
  });

  /**
   * Die tragende Prüfung des Collapse-Umbaus: ohne `forceRender` sind die beiden Rollen-Selects
   * nicht montiert, und `onFinish` liefert nur montierte Felder. `system_rolle` und `org_rolle`
   * sind im DTO optional — sie fielen lautlos aus dem Rumpf, und der Server setzte seine Vorgabe
   * statt der zugesagten.
   */
  it('schickt die Rollen-Vorgaben mit, auch wenn niemand aufklappt', async () => {
    let rumpf: Record<string, unknown> | null = null;
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([benutzer()])),
      http.post('/api/users', async ({ request }) => {
        rumpf = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(benutzer({ id: 2 }), { status: 201 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    await userEvent.type(screen.getByLabelText('Anzeigename'), 'Eva');
    await userEvent.type(screen.getByLabelText('Benutzername'), 'eva');
    await userEvent.type(screen.getByLabelText('Passwort'), 'geheim123');
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));

    await waitFor(() => expect(rumpf).not.toBeNull());
    expect(rumpf).toEqual({
      anzeigename: 'Eva',
      benutzername: 'eva',
      passwort: 'geheim123',
      system_rolle: 'keiner',
      org_rolle: 'keine',
    });
  });

  /**
   * Gegenprobe: eine aufgeklappt gewählte Rolle schlägt die Vorgabe — belegt, dass der Speicher
   * gelesen wird, in dem auch die Wahl landet.
   */
  it('eine aufgeklappt gewählte Rolle kommt gewählt an', async () => {
    let rumpf: Record<string, unknown> | null = null;
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([benutzer()])),
      http.post('/api/users', async ({ request }) => {
        rumpf = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(benutzer({ id: 2 }), { status: 201 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    await userEvent.type(screen.getByLabelText('Anzeigename'), 'Eva');
    await userEvent.type(screen.getByLabelText('Benutzername'), 'eva');
    await userEvent.type(screen.getByLabelText('Passwort'), 'geheim123');
    const dialog = screen.getByRole('dialog', { name: 'Neuen Benutzer anlegen' });
    await userEvent.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    expect(within(dialog).getByLabelText('Rolle in der Verwaltung')).toBeInTheDocument();
    await oeffne('Rolle in der Organisation');
    // Aufgeklappt steht unter dem Namen, was die Rolle darf (LLH-1818).
    expect(listeVon('Rolle in der Organisation')).toHaveTextContent(
      'legt Einsätze an, liest jeden Einsatz der Organisation',
    );
    await waehleOption('Rolle in der Organisation', 'Führungskraft der Organisation');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));

    await waitFor(() => expect(rumpf).not.toBeNull());
    expect(rumpf).toMatchObject({ system_rolle: 'keiner', org_rolle: 'fuehrungskraft' });
  });

  /**
   * Das Feldbudget des Anlegen-Dialogs: drei sichtbare Felder statt fünf.
   *
   * Gezählt werden `.ant-form-item`-Knoten, nicht `role="textbox"` (die Rollen sind `Select`). Die
   * zweite Hälfte ist Pflicht: „höchstens drei" erfüllte auch ein Dialog ohne Felder.
   */
  it('der Anlegen-Dialog zeigt drei Felder und deckt zwei beim Aufklappen auf', async () => {
    renderMitZwei();
    await userEvent.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    await screen.findByRole('dialog');
    const dialog = screen.getByRole('dialog', { name: 'Neuen Benutzer anlegen' });

    expect(dialog.querySelectorAll('.ant-form-item')).toHaveLength(3);

    await userEvent.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    await waitFor(() => expect(dialog.querySelectorAll('.ant-form-item')).toHaveLength(5));
  });

  describe('LFH-966: Fehler an Seite und Dialog, Sperren mit Grund', () => {
    const seite = () =>
      renderMitProviders(
        <Routes>
          <Route path="/admin/benutzer" element={<BenutzerPage />} />
          <Route path="/einsaetze" element={<div>Einsatz-Liste</div>} />
        </Routes>,
        { route: '/admin/benutzer' },
      );
    const keinToast = () =>
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    it('Deaktivieren wirkt ohne Rückfrage', async () => {
      let deaktiviert: string | null = null;
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
          ]),
        ),
        http.post('/api/users/:id/deactivate', ({ params }) => {
          deaktiviert = String(params.id);
          return HttpResponse.json(benutzer({ id: 2, aktiv: false }));
        }),
      );
      seite();
      await waehle('Eva', 'Deaktivieren');
      await waitFor(() => expect(deaktiviert).toBe('2'));
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('Deaktivieren des letzten Schlüsselhalters fragt nach und nennt die Kopplungen (LLH-1605)', async () => {
      let deaktiviert: string | null = null;
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva' }),
          ]),
        ),
        http.get('/api/admin/instance/last-keys', () =>
          HttpResponse.json([{ benutzer_id: 2, kopplungen: ['ELW 1 DRK Nord'] }]),
        ),
        http.post('/api/users/:id/deactivate', ({ params }) => {
          deaktiviert = String(params.id);
          return HttpResponse.json(benutzer({ id: 2, aktiv: false }));
        }),
      );
      seite();
      await waehle('Eva', 'Deaktivieren');
      const dialog = await screen.findByRole('dialog', { name: 'Eva deaktivieren?' });
      expect(within(dialog).getByText(/ELW 1 DRK Nord/)).toBeInTheDocument();
      expect(deaktiviert).toBeNull();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Deaktivieren' }));
      await waitFor(() => expect(deaktiviert).toBe('2'));
    });

    it('eine abgelehnte Rückfrage räumt ihren Fehler beim Abbrechen (LLH-1605)', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva' }),
          ]),
        ),
        http.get('/api/admin/instance/last-keys', () =>
          HttpResponse.json([{ benutzer_id: 2, kopplungen: ['ELW 1 DRK Nord'] }]),
        ),
        http.post('/api/users/:id/deactivate', () =>
          HttpResponse.json({ error: 'Abgelehnt aus Gründen' }, { status: 409 }),
        ),
      );
      seite();
      await waehle('Eva', 'Deaktivieren');
      const dialog = await screen.findByRole('dialog', { name: 'Eva deaktivieren?' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Deaktivieren' }));
      expect(await within(dialog).findByText('Nicht deaktiviert')).toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Eva deaktivieren?' })).toBeNull(),
      );
      // Über der Tabelle steht kein Fehler mehr. Der schließende Dialog selbst bleibt in jsdom
      // stehen (kein `transitionend`), darum zählt nur, was außerhalb von ihm steht.
      const aufDerSeite = () =>
        screen.queryAllByText('Nicht deaktiviert').filter((e) => !e.closest('.ant-modal-wrap'));
      await waitFor(() => expect(aufDerSeite()).toEqual([]));
    });

    it('ohne Antwort zum letzten Schlüssel fragt Deaktivieren eines Admins allgemein nach (LLH-1605)', async () => {
      let deaktiviert: string | null = null;
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva' }),
          ]),
        ),
        http.get('/api/admin/instance/last-keys', () =>
          HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
        ),
        http.post('/api/users/:id/deactivate', ({ params }) => {
          deaktiviert = String(params.id);
          return HttpResponse.json(benutzer({ id: 2, aktiv: false }));
        }),
      );
      seite();
      await waehle('Eva', 'Deaktivieren');
      const dialog = await screen.findByRole('dialog', { name: 'Eva deaktivieren?' });
      expect(within(dialog).getByText(/ließ sich nicht prüfen/)).toBeInTheDocument();
      expect(deaktiviert).toBeNull();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Deaktivieren' }));
      await waitFor(() => expect(deaktiviert).toBe('2'));
    });

    it('veraltete Antwort zum letzten Schlüssel gilt nicht: nach gescheitertem Neuabruf fragt Deaktivieren nach (LLH-1605)', async () => {
      let deaktiviert: string | null = null;
      let kaputt = false;
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva' }),
          ]),
        ),
        http.get('/api/admin/instance/last-keys', () =>
          kaputt ? HttpResponse.json({ error: 'kaputt' }, { status: 500 }) : HttpResponse.json([]),
        ),
        http.post('/api/users/:id/deactivate', ({ params }) => {
          deaktiviert = String(params.id);
          return HttpResponse.json(benutzer({ id: 2, aktiv: false }));
        }),
      );
      const client = neuerQueryClient();
      renderMitProviders(
        <Routes>
          <Route path="/admin/benutzer" element={<BenutzerPage />} />
        </Routes>,
        { route: '/admin/benutzer', client },
      );
      const key = globalKeys.instanzkopplungLetzteSchluessel();
      await waitFor(() => expect(client.getQueryState(key)?.status).toBe('success'));
      // Etwa nach einer neuen Kopplung: der Stand ist überholt, der Neuabruf scheitert.
      kaputt = true;
      await client.invalidateQueries({ queryKey: key });
      await waitFor(() => expect(client.getQueryState(key)?.status).toBe('error'));
      await waehle('Eva', 'Deaktivieren');
      const dialog = await screen.findByRole('dialog', { name: 'Eva deaktivieren?' });
      expect(within(dialog).getByText(/ließ sich nicht prüfen/)).toBeInTheDocument();
      expect(deaktiviert).toBeNull();
    });

    it('Herabstufen des letzten Schlüsselhalters warnt im Dialog (LLH-1605)', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva' }),
          ]),
        ),
        http.get('/api/admin/instance/last-keys', () =>
          HttpResponse.json([{ benutzer_id: 2, kopplungen: ['ELW 1 DRK Nord'] }]),
        ),
      );
      seite();
      await waehle('Eva', 'Bearbeiten');
      const dialog = await screen.findByRole('dialog', { name: 'Benutzer bearbeiten' });
      expect(within(dialog).queryByText(/neu aufgebaut werden/)).toBeNull();
      await waehleOption('Rolle in der Verwaltung', 'Keine');
      expect(await within(dialog).findByText(/neu aufgebaut werden/)).toBeInTheDocument();
    });

    it('sperrt Deaktivieren am letzten aktiven Admin und nennt den Grund', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            // Ein deaktivierter Admin zählt nicht: der angemeldete bleibt der letzte AKTIVE.
            benutzer({ id: 3, anzeigename: 'Alt', benutzername: 'alt', aktiv: false }),
          ]),
        ),
      );
      seite();
      // Der Grund steht im Eintrag selbst: im Menü gibt es keine Zeile darunter.
      const eintrag = within(await oeffneMenue('Admin')).getByRole('menuitem', {
        name: `Deaktivieren gesperrt: ${LETZTER_ADMIN}`,
      });
      expect(eintrag).toHaveAttribute('aria-disabled', 'true');
    });

    it('sperrt Deaktivieren am eigenen Konto, nicht am zweiten Admin', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 4, anzeigename: 'Zweit', benutzername: 'zweit' }),
          ]),
        ),
      );
      seite();
      expect(
        within(await oeffneMenue('Admin')).getByRole('menuitem', {
          name: `Deaktivieren gesperrt: ${EIGENES_KONTO}`,
        }),
      ).toHaveAttribute('aria-disabled', 'true');
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(menueOffen()).toBeNull());
      const menue = await oeffneMenue('Zweit');
      expect(within(menue).getByRole('menuitem', { name: 'Deaktivieren' })).not.toHaveAttribute(
        'aria-disabled',
        'true',
      );
      expect(within(menue).queryByText(/gesperrt/)).toBeNull();
    });

    it('unter md: der Menüeintrag ist gesperrt und nennt den Grund', async () => {
      setzeViewportBreite(390);
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer()])),
      );
      seite();
      const eintrag = within(await oeffneMenue('Admin')).getByRole('menuitem', {
        name: `Deaktivieren gesperrt: ${LETZTER_ADMIN}`,
      });
      expect(eintrag).toHaveAttribute('aria-disabled', 'true');
    });

    it('ein abgelehntes Deaktivieren steht an der Seite, bis zum nächsten Absenden', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
            benutzer({ id: 3, anzeigename: 'Max', benutzername: 'max', system_rolle: 'keiner' }),
          ]),
        ),
        http.post('/api/users/2/deactivate', () =>
          HttpResponse.json(
            { error: 'Gerätekonten werden unter Geräte verwaltet' },
            { status: 409 },
          ),
        ),
        http.post('/api/users/3/deactivate', () => new Promise(() => {})),
      );
      seite();
      await waehle('Eva', 'Deaktivieren');
      const hinweis = await screen.findByText('Gerätekonten werden unter Geräte verwaltet');
      expect(hinweis.closest('[role="alert"]')).not.toBeNull();
      keinToast();
      await waehle('Max', 'Deaktivieren');
      await waitFor(() =>
        expect(screen.queryByText('Gerätekonten werden unter Geräte verwaltet')).toBeNull(),
      );
    });

    it('ein abgelehntes Reaktivieren steht an der Seite, ohne Toast', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', aktiv: false }),
          ]),
        ),
        http.patch('/api/users/2', () =>
          HttpResponse.json({ error: 'Reaktivieren abgelehnt' }, { status: 409 }),
        ),
      );
      seite();
      await waehle('Eva', 'Reaktivieren');
      const hinweis = await screen.findByText('Reaktivieren abgelehnt');
      expect(hinweis.closest('[role="dialog"]')).toBeNull();
      expect(screen.getByText('Nicht reaktiviert')).toBeInTheDocument();
      keinToast();
    });

    it('ein abgelehntes Freischalten heißt „Nicht freigeschaltet“ (LLH-2237)', async () => {
      // Ein SSO-Konto ohne lokales Passwort wird freigeschaltet, nicht reaktiviert (LLH-2177);
      // der Titel nennt, was angeklickt wurde.
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({
              id: 2,
              anzeigename: 'Eva',
              benutzername: 'eva',
              aktiv: false,
              passwort_gesetzt: false,
            }),
          ]),
        ),
        http.patch('/api/users/2', () =>
          HttpResponse.json({ error: 'Freischalten abgelehnt' }, { status: 409 }),
        ),
      );
      seite();
      await waehle('Eva', 'Freischalten');
      await screen.findByText('Freischalten abgelehnt');
      expect(screen.getByText('Nicht freigeschaltet')).toBeInTheDocument();
      expect(screen.queryByText('Nicht reaktiviert')).toBeNull();
    });

    it('eine abgelehnte Herabstufung steht im Bearbeiten-Dialog; Abbrechen räumt sie', async () => {
      const grund = 'Der letzte aktive Admin kann nicht deaktiviert oder herabgestuft werden';
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer()])),
        http.patch('/api/users/1', () => HttpResponse.json({ error: grund }, { status: 409 })),
      );
      seite();
      await waehle('Admin', 'Bearbeiten');
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
      const dialog = screen.getByRole('dialog', { name: 'Benutzer bearbeiten' });
      expect(await within(dialog).findByText(grund)).toBeInTheDocument();
      keinToast();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waehle('Admin', 'Bearbeiten');
      await waitFor(() =>
        expect(
          within(screen.getByRole('dialog', { name: 'Benutzer bearbeiten' })).getByLabelText(
            'Anzeigename',
          ),
        ).toHaveValue('Admin'),
      );
      expect(screen.queryByText(grund)).toBeNull();
    });
  });

  // LLH-2198: Das Konto ist die letzte aktive Einsatzverwaltung laufender Einsätze.
  describe('LLH-2198: Rückfrage bei der letzten Einsatzleitung', () => {
    const seite = () =>
      renderMitProviders(
        <Routes>
          <Route path="/admin/benutzer" element={<BenutzerPage />} />
        </Routes>,
        { route: '/admin/benutzer' },
      );
    function letzteLeitungServer(gesendet: unknown[]) {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
          ]),
        ),
        http.post('/api/users/:id/deactivate', async ({ request }) => {
          const text = await request.text();
          const body: unknown = text ? JSON.parse(text) : null;
          gesendet.push(body);
          if ((body as { confirmed?: boolean } | null)?.confirmed === true) {
            return HttpResponse.json(benutzer({ id: 2, aktiv: false }));
          }
          return HttpResponse.json(
            {
              error: 'Das Konto ist die letzte aktive Einsatzverwaltung laufender Einsätze',
              grund: 'letzte_einsatzleitung',
              incidents: [{ id: 5, name: 'Hochwasser Weser' }],
            },
            { status: 409 },
          );
        }),
      );
    }

    it('nennt die Einsätze und deaktiviert erst mit Bestätigung', async () => {
      const gesendet: unknown[] = [];
      letzteLeitungServer(gesendet);
      seite();
      await waehle('Eva', 'Deaktivieren');
      const dialog = await screen.findByRole('dialog', {
        name: 'Eva ist die letzte Person mit „Zugriff verwalten“',
      });
      expect(within(dialog).getByText(/Hochwasser Weser/)).toBeInTheDocument();
      // Kein zweiter Hinweis über der Tabelle: die Rückfrage ist der Ort.
      expect(screen.queryByText('Nicht deaktiviert')).toBeNull();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Trotzdem deaktivieren' }));
      await waitFor(() => expect(gesendet).toEqual([null, { confirmed: true }]));
    });

    it('Abbrechen deaktiviert nicht', async () => {
      const gesendet: unknown[] = [];
      letzteLeitungServer(gesendet);
      seite();
      await waehle('Eva', 'Deaktivieren');
      const dialog = await screen.findByRole('dialog', {
        name: 'Eva ist die letzte Person mit „Zugriff verwalten“',
      });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', {
            name: 'Eva ist die letzte Person mit „Zugriff verwalten“',
          }),
        ).toBeNull(),
      );
      expect(gesendet).toEqual([null]);
    });
  });

  describe('LFH-1122: zweiten Faktor zurücksetzen', () => {
    const seite = () =>
      renderMitProviders(
        <Routes>
          <Route path="/admin/benutzer" element={<BenutzerPage />} />
        </Routes>,
        { route: '/admin/benutzer' },
      );
    const RUECKFRAGE = 'Zweiten Faktor von Eva zurücksetzen?';
    const EINTRAG = 'Zweiten Faktor zurücksetzen …';
    const eva = (totp: boolean) =>
      benutzer({
        id: 2,
        anzeigename: 'Eva',
        benutzername: 'eva',
        system_rolle: 'keiner',
        totp_aktiviert: totp,
      });

    it('bietet die Aktion nur bei aktivem zweiten Faktor an, rot hinter dem Trenner', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer(),
            eva(true),
            benutzer({ id: 3, anzeigename: 'Max', benutzername: 'max', system_rolle: 'keiner' }),
          ]),
        ),
      );
      seite();
      const menue = await oeffneMenue('Eva');
      const eintrag = within(menue).getByRole('menuitem', { name: EINTRAG });
      expect(eintrag).toHaveClass('ant-dropdown-menu-item-danger');
      // Unumkehrbar: hinter dem Trenner, nach den umkehrbaren Einträgen.
      const reihe = [...menue.querySelectorAll('li')].map((li) =>
        li.getAttribute('role') === 'separator' ? '—' : li.textContent?.trim(),
      );
      expect(reihe).toEqual(['Bearbeiten', 'Anmeldungen', '—', EINTRAG, 'Deaktivieren']);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(menueOffen()).toBeNull());

      expect(
        within(await oeffneMenue('Max')).queryByRole('menuitem', { name: EINTRAG }),
      ).toBeNull();
    });

    it('fragt zurück; erst die Bestätigung setzt zurück, Abbrechen sendet nichts', async () => {
      const gesendet: string[] = [];
      let zurueckgesetzt = false;
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva(!zurueckgesetzt)])),
        http.post('/api/users/:id/totp/reset', ({ params }) => {
          gesendet.push(String(params.id));
          zurueckgesetzt = true;
          return HttpResponse.json(eva(false));
        }),
      );
      seite();
      await waehle('Eva', EINTRAG);
      const dialog = await screen.findByRole('dialog', { name: RUECKFRAGE });
      // Die Folgen stehen in der Rückfrage: alle Anmeldungen enden. Der Satz zum eigenen Gerät
      // gilt nur beim eigenen Konto.
      expect(within(dialog).getByText(/Alle Anmeldungen von Eva enden/)).toBeInTheDocument();
      expect(within(dialog).queryByText(/auch die Anmeldung an diesem Gerät/)).toBeNull();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      expect(gesendet).toEqual([]);

      await waehle('Eva', EINTRAG);
      const zweiter = await screen.findByRole('dialog', { name: RUECKFRAGE });
      // Der Knopf nennt die Handlung, nicht „OK".
      await userEvent.click(
        within(zweiter).getByRole('button', { name: 'Zweiten Faktor zurücksetzen' }),
      );
      await waitFor(() => expect(gesendet).toEqual(['2']));
      expect(await screen.findByText('Zweiter Faktor von Eva zurückgesetzt')).toBeInTheDocument();
      // Nach dem Neuladen hat Eva keinen zweiten Faktor mehr: die Aktion fällt weg.
      await waitFor(async () => {
        expect(
          within(await oeffneMenue('Eva')).queryByRole('menuitem', { name: EINTRAG }),
        ).toBeNull();
      });
    });

    // Escape belegt `e2e/zweitfaktor-zuruecksetzen.spec.ts`: in jsdom bleibt das ausblendende Menü
    // oben auf antds Escape-Stapel, der Dialog bekäme die Taste nie.
    it('solange gesendet wird, lassen Abbrechen, Kreuz und Maske die Rückfrage offen', async () => {
      // Auch gesperrte Knöpfe anklicken: der Klick darf nichts bewirken, nicht nur nicht ankommen.
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      let lehneAb: () => void = () => {};
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva(true)])),
        http.post(
          '/api/users/2/totp/reset',
          () =>
            new Promise((fertig) => {
              lehneAb = () =>
                fertig(HttpResponse.json({ error: 'Benutzer nicht gefunden' }, { status: 404 }));
            }),
        ),
      );
      seite();
      await waehle('Eva', EINTRAG);
      const dialog = await screen.findByRole('dialog', { name: RUECKFRAGE });
      await user.click(within(dialog).getByRole('button', { name: 'Zweiten Faktor zurücksetzen' }));
      const abbrechen = within(dialog).getByRole('button', { name: 'Abbrechen' });
      await waitFor(() => expect(abbrechen).toBeDisabled());

      await user.click(abbrechen);
      await user.click(within(dialog).getByRole('button', { name: /Close|Schlie(ss|ß)en/i }));
      await user.click(document.querySelector<HTMLElement>('.ant-modal-wrap')!);
      // Geschlossen fiele der Titel auf den Ersatz ohne Namen zurück (der Zustand ist leer).
      expect(screen.getByRole('dialog', { name: RUECKFRAGE })).toBe(dialog);

      lehneAb();
      // Die Ablehnung kommt im noch offenen Dialog an, nicht unsichtbar (LFH-1077).
      expect(await within(dialog).findByText('Nicht zurückgesetzt')).toBeInTheDocument();
      expect(abbrechen).toBeEnabled();
    });

    it('eine Ablehnung steht im Dialog, der Dialog bleibt offen', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva(true)])),
        http.post('/api/users/2/totp/reset', () =>
          HttpResponse.json({ error: 'Benutzer nicht gefunden' }, { status: 404 }),
        ),
      );
      seite();
      await waehle('Eva', EINTRAG);
      const dialog = await screen.findByRole('dialog', { name: RUECKFRAGE });
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Zweiten Faktor zurücksetzen' }),
      );
      expect(await within(dialog).findByText('Nicht zurückgesetzt')).toBeInTheDocument();
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('nennt beim eigenen Konto, dass auch diese Anmeldung endet', async () => {
      server.use(
        meHandler(benutzer({ totp_aktiviert: true })),
        http.get('/api/users', () =>
          HttpResponse.json([
            benutzer({ totp_aktiviert: true }),
            benutzer({ id: 4, anzeigename: 'Zweit', benutzername: 'zweit' }),
          ]),
        ),
      );
      seite();
      await waehle('Admin', EINTRAG);
      const dialog = await screen.findByRole('dialog', {
        name: 'Zweiten Faktor von Admin zurücksetzen?',
      });
      expect(within(dialog).getByText(/auch die Anmeldung an diesem Gerät/)).toBeInTheDocument();
    });
  });

  /** LFH-1121: Passwort vergessen — die Administration vergibt ein Einmalpasswort. */
  describe('Einmalpasswort vergeben (LFH-1121)', () => {
    const seite = () =>
      renderMitProviders(
        <Routes>
          <Route path="/admin/benutzer" element={<BenutzerPage />} />
        </Routes>,
        { route: '/admin/benutzer' },
      );
    const eva = (abweichend: Record<string, unknown> = {}) =>
      benutzer({
        id: 2,
        anzeigename: 'Eva',
        benutzername: 'eva',
        system_rolle: 'keiner',
        ...abweichend,
      });
    async function bearbeitenVon(anzeigename: string) {
      await waehle(anzeigename, 'Bearbeiten');
      return screen.getByRole('dialog', { name: 'Benutzer bearbeiten' });
    }

    it('fragt nach, vergibt und zeigt das Passwort einmal', async () => {
      const vergeben: string[] = [];
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva()])),
        http.post('/api/users/:id/one-time-password', ({ params }) => {
          vergeben.push(String(params.id));
          return HttpResponse.json({ einmalpasswort: 'kx7m-p4qr-9tzw' });
        }),
      );
      seite();
      const dialog = await bearbeitenVon('Eva');
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Einmalpasswort vergeben' }),
      );
      expect(vergeben).toEqual([]);
      expect(
        await screen.findByText(
          'Das bisherige Passwort gilt nicht mehr, und alle Anmeldungen von Eva enden.',
        ),
      ).toBeInTheDocument();
      const bestaetigen = document.querySelector(
        '.ant-popconfirm .ant-btn-dangerous',
      ) as HTMLElement;
      expect(bestaetigen).toHaveTextContent('Einmalpasswort vergeben');
      await userEvent.click(bestaetigen);

      expect(await within(dialog).findByText('kx7m-p4qr-9tzw')).toBeInTheDocument();
      expect(vergeben).toEqual(['2']);
    });

    it('legt das Passwort in keinen Query-Cache', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva()])),
        http.post('/api/users/:id/one-time-password', () =>
          HttpResponse.json({ einmalpasswort: 'kx7m-p4qr-9tzw' }),
        ),
      );
      const client = neuerQueryClient();
      renderMitProviders(
        <Routes>
          <Route path="/admin/benutzer" element={<BenutzerPage />} />
        </Routes>,
        { route: '/admin/benutzer', client },
      );
      const dialog = await bearbeitenVon('Eva');
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Einmalpasswort vergeben' }),
      );
      await userEvent.click(
        document.querySelector('.ant-popconfirm .ant-btn-dangerous') as HTMLElement,
      );
      await within(dialog).findByText('kx7m-p4qr-9tzw');
      const cache = JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      );
      expect(cache).toContain('@eva'.slice(1));
      expect(cache).not.toContain('kx7m-p4qr-9tzw');
    });

    it('lässt den Dialog nicht schließen, solange das Passwort vergeben wird', async () => {
      let antworten: (() => void) | null = null;
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva()])),
        http.post(
          '/api/users/:id/one-time-password',
          () =>
            new Promise<Response>((fertig) => {
              antworten = () => fertig(HttpResponse.json({ einmalpasswort: 'kx7m-p4qr-9tzw' }));
            }),
        ),
      );
      seite();
      const dialog = await bearbeitenVon('Eva');
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Einmalpasswort vergeben' }),
      );
      await userEvent.click(
        document.querySelector('.ant-popconfirm .ant-btn-dangerous') as HTMLElement,
      );
      await waitFor(() => expect(antworten).not.toBeNull());
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();

      antworten!();
      expect(await within(dialog).findByText('kx7m-p4qr-9tzw')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeEnabled();
    });

    it('sperrt das eigene Konto und nennt den Grund', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva()])),
      );
      seite();
      const dialog = await bearbeitenVon('Admin');
      expect(
        within(dialog).getByRole('button', { name: 'Einmalpasswort vergeben' }),
      ).toBeDisabled();
      expect(within(dialog).getByText(EIGENES_PASSWORT)).toBeInTheDocument();
    });

    it('sperrt ein SSO-Konto und nennt den Grund', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () =>
          HttpResponse.json([benutzer(), eva({ passwort_gesetzt: false })]),
        ),
      );
      seite();
      const dialog = await bearbeitenVon('Eva');
      expect(
        within(dialog).getByRole('button', { name: 'Einmalpasswort vergeben' }),
      ).toBeDisabled();
      expect(within(dialog).getByText(SSO_KONTO)).toBeInTheDocument();
    });

    it('zeigt eine Ablehnung des Servers im Dialog', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva()])),
        http.post('/api/users/:id/one-time-password', () =>
          HttpResponse.json(
            { error: 'Dieses Konto meldet sich über SSO an und hat kein Passwort.' },
            { status: 422 },
          ),
        ),
      );
      seite();
      const dialog = await bearbeitenVon('Eva');
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Einmalpasswort vergeben' }),
      );
      await userEvent.click(
        document.querySelector('.ant-popconfirm .ant-btn-dangerous') as HTMLElement,
      );
      expect(
        await within(dialog).findByText(
          'Dieses Konto meldet sich über SSO an und hat kein Passwort.',
        ),
      ).toBeInTheDocument();
      expect(within(dialog).getByText('Kein Einmalpasswort vergeben')).toBeInTheDocument();
    });
  });
});

describe('BenutzerPage und Stammdaten-Verteilung (LLH-1493)', () => {
  it('Konto vom Hub: Deaktivieren gesperrt mit Grund; Admin ohne Passkey bekommt den Hinweis', async () => {
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({ id: 7, anzeigename: 'Max', benutzername: 'max' }),
        ]),
      ),
      http.get('/api/instance/master-data/origin', () =>
        HttpResponse.json({
          quelle: 'Hub DRK Landesverband',
          vom_hub: { konto: ['7'] },
          admins_ohne_passkey: [benutzer().id],
        }),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    expect(await screen.findByText('@max')).toBeInTheDocument();
    expect(
      await screen.findByText('Für die Anmeldung am ELW zuerst einen Passkey einrichten'),
    ).toBeInTheDocument();
    const menue = await oeffneMenue('Max');
    expect(
      within(menue).getByRole('menuitem', { name: 'Deaktivieren gesperrt: Wird am Hub gepflegt' }),
    ).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');
    // Bearbeiten: „Speichern“ gesperrt (ein PATCH bekäme nur 409), das Einmalpasswort bleibt.
    await waehle('Max', 'Bearbeiten');
    const bearbeiten = await screen.findByRole('dialog', { name: 'Benutzer bearbeiten' });
    expect(within(bearbeiten).getByRole('button', { name: 'Speichern' })).toBeDisabled();
    expect(within(bearbeiten).getByRole('button', { name: /Einmalpasswort/ })).toBeEnabled();
  });

  it('Konto vom Hub, inaktiv: Reaktivieren gesperrt mit Grund, kein „Freischalten“ (LLH-2237)', async () => {
    // Aktivität führt der Hub (LLH-1493); auch ein Hub-Konto ohne lokales Passwort wird hier nicht
    // freigeschaltet (LLH-2177).
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () =>
        HttpResponse.json([
          benutzer(),
          benutzer({
            id: 7,
            anzeigename: 'Max',
            benutzername: 'max',
            aktiv: false,
            passwort_gesetzt: false,
          }),
        ]),
      ),
      http.get('/api/instance/master-data/origin', () =>
        HttpResponse.json({
          quelle: 'Hub DRK Landesverband',
          vom_hub: { konto: ['7'] },
          admins_ohne_passkey: [],
        }),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );
    expect(await screen.findByText('@max')).toBeInTheDocument();
    const menue = await oeffneMenue('Max');
    await waitFor(() =>
      expect(
        within(menue).getByRole('menuitem', {
          name: 'Reaktivieren gesperrt: Wird am Hub gepflegt',
        }),
      ).toHaveAttribute('aria-disabled', 'true'),
    );
    expect(within(menue).queryByRole('menuitem', { name: 'Freischalten' })).toBeNull();
    expect(within(menue).queryByRole('menuitem', { name: 'Reaktivieren' })).toBeNull();
  });

  describe('Kontextmenü (LLH-1599)', () => {
    it('Rechtsklick auf eine Zeile zeigt die Einträge des ⋮; die Wahl wirkt wie dort', async () => {
      const eva = benutzer({
        id: 2,
        anzeigename: 'Eva',
        benutzername: 'eva',
        system_rolle: 'keiner',
        totp_aktiviert: true,
      });
      let deaktiviert = false;
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer(), eva])),
        http.post('/api/users/2/deactivate', () => {
          deaktiviert = true;
          return HttpResponse.json({ ...eva, aktiv: false });
        }),
      );
      renderMitProviders(<BenutzerPage />);
      const zeile = (await screen.findByText('@eva')).closest('tr')!;
      const menue = await oeffneKontextmenue(within(zeile).getByText('@eva'));
      expect(menue).toHaveAttribute('aria-label', 'Aktionen zu Benutzer Eva (@eva)');
      expect(eintraegeVon(menue)).toEqual([
        'Bearbeiten',
        'Anmeldungen',
        'rot:Zweiten Faktor zurücksetzen …',
        'rot:Deaktivieren',
      ]);
      expect(trennerVon(menue)).toBe(1);
      await userEvent.click(within(menue).getByRole('menuitem', { name: 'Deaktivieren' }));
      await waitFor(() => expect(deaktiviert).toBe(true));
    });

    it('eigenes Konto: „Deaktivieren“ steht gesperrt mit Grund, wie im ⋮', async () => {
      server.use(
        meHandler(benutzer()),
        http.get('/api/users', () => HttpResponse.json([benutzer()])),
      );
      renderMitProviders(<BenutzerPage />);
      const zeile = (await screen.findByText('@admin')).closest('tr')!;
      const kontext = eintraegeVon(await oeffneKontextmenue(within(zeile).getByText('@admin')));
      expect(kontext[kontext.length - 1]).toMatch(/^Deaktivieren gesperrt: .* \(gesperrt\)$/);
    });
  });
});

describe('Schalter „Neue Oberfläche in Übungen“', () => {
  const NAME = 'Neue Oberfläche in Übungen';

  /** Server mit „Eva“ (Id 2); hält jeden PATCH-Rumpf fest und führt den Schalter nach. */
  function evaServer(gesendet: unknown[], antwort?: () => HttpResponse<Record<string, unknown>>) {
    let an = false;
    const eva = () =>
      benutzer({
        id: 2,
        anzeigename: 'Eva',
        benutzername: 'eva',
        system_rolle: 'keiner',
        neue_oberflaeche: an,
      });
    server.use(
      meHandler(benutzer()),
      http.get('/api/users', () => HttpResponse.json([benutzer(), eva()])),
      http.patch('/api/users/2', async ({ request }) => {
        const rumpf = (await request.json()) as { neue_oberflaeche?: boolean };
        gesendet.push(rumpf);
        if (antwort) return antwort();
        an = rumpf.neue_oberflaeche ?? an;
        return HttpResponse.json(eva());
      }),
    );
  }

  const seite = () =>
    renderMitProviders(
      <Routes>
        <Route path="/admin/benutzer" element={<BenutzerPage />} />
      </Routes>,
      { route: '/admin/benutzer' },
    );

  async function oeffneDialog(anzeigename = 'Eva') {
    await waehle(anzeigename, 'Bearbeiten');
    return screen.findByRole('dialog', { name: 'Benutzer bearbeiten' });
  }

  it('schreibt genau dieses Feld, sofort und ohne „Speichern“', async () => {
    const gesendet: unknown[] = [];
    evaServer(gesendet);
    seite();
    const dialog = await oeffneDialog();
    const schalter = within(dialog).getByRole('switch', { name: NAME });
    expect(schalter).not.toBeChecked();
    expect(
      within(dialog).getByText(
        'Neuer Rahmen in Übungen, echte Einsätze bleiben beim alten. Wird sofort gespeichert und gilt, sobald die Person die Seite neu lädt.',
      ),
    ).toBeInTheDocument();

    await userEvent.click(schalter);
    await waitFor(() => expect(schalter).toBeChecked());
    await userEvent.click(schalter);
    await waitFor(() => expect(schalter).not.toBeChecked());

    expect(gesendet).toEqual([{ neue_oberflaeche: true }, { neue_oberflaeche: false }]);
    expect(dialog).toBeInTheDocument();
  });

  it('eine Ablehnung steht im Dialog, der Schalter bleibt aus', async () => {
    evaServer([], () => HttpResponse.json({ error: 'Gerade nicht möglich' }, { status: 409 }));
    seite();
    const dialog = await oeffneDialog();
    const schalter = within(dialog).getByRole('switch', { name: NAME });
    await userEvent.click(schalter);
    expect(await within(dialog).findByText('Gerade nicht möglich')).toBeInTheDocument();
    expect(schalter).not.toBeChecked();
  });

  it('ist gesperrt, solange „Speichern“ läuft: der Dialog schlösse sonst über eine Ablehnung', async () => {
    let speichernAntwortet!: () => void;
    const offen = new Promise<void>((resolve) => (speichernAntwortet = resolve));
    evaServer([]);
    server.use(
      http.patch('/api/users/2', async () => {
        await offen;
        return HttpResponse.json(
          benutzer({ id: 2, anzeigename: 'Eva', benutzername: 'eva', system_rolle: 'keiner' }),
        );
      }),
    );
    seite();
    const dialog = await oeffneDialog();
    const schalter = within(dialog).getByRole('switch', { name: NAME });
    expect(schalter).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(schalter).toBeDisabled());
    speichernAntwortet();
    // Den Test nicht mit offenem PATCH verlassen; jsdom beendet die Schließanimation nie.
    await waitFor(() => expect(dialog).toHaveClass('ant-zoom-leave'));
  });

  it('sperrt „Speichern“, solange er selbst schreibt: der Dialog schlösse sonst über seine Ablehnung', async () => {
    const gesendet: unknown[] = [];
    let schalterAntwortet!: () => void;
    const offen = new Promise<void>((resolve) => (schalterAntwortet = resolve));
    evaServer(gesendet);
    server.use(
      http.patch('/api/users/2', async ({ request }) => {
        gesendet.push(await request.json());
        await offen;
        return HttpResponse.json({ error: 'Gerade nicht möglich' }, { status: 409 });
      }),
    );
    seite();
    const dialog = await oeffneDialog();
    const speichern = within(dialog).getByRole('button', { name: 'Speichern' });
    expect(speichern).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('switch', { name: NAME }));
    await waitFor(() => expect(speichern).toBeDisabled());
    // Die Eingabetaste im Feld ist derselbe Weg.
    await userEvent.type(within(dialog).getByLabelText('Anzeigename'), '{Enter}');
    schalterAntwortet();
    expect(await within(dialog).findByText('Gerade nicht möglich')).toBeInTheDocument();
    expect(speichern).toBeEnabled();
    expect(gesendet).toEqual([{ neue_oberflaeche: true }]);
  });

  it('„Speichern“ ist auch gesperrt, solange ein Einmalpasswort vergeben wird', async () => {
    const gesendet: unknown[] = [];
    let vergabeAntwortet!: () => void;
    const offen = new Promise<void>((resolve) => (vergabeAntwortet = resolve));
    evaServer(gesendet);
    server.use(
      http.post('/api/users/2/one-time-password', async () => {
        await offen;
        return HttpResponse.json({ einmalpasswort: 'kx7m-p4qr-9tzw' });
      }),
    );
    seite();
    const dialog = await oeffneDialog();
    const speichern = within(dialog).getByRole('button', { name: 'Speichern' });
    expect(speichern).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Einmalpasswort vergeben' }));
    await screen.findByText(
      'Das bisherige Passwort gilt nicht mehr, und alle Anmeldungen von Eva enden.',
    );
    await userEvent.click(
      document.querySelector('.ant-popconfirm .ant-btn-dangerous') as HTMLElement,
    );
    await waitFor(() => expect(speichern).toBeDisabled());
    // Die Eingabetaste im Feld ist derselbe Weg.
    await userEvent.type(within(dialog).getByLabelText('Anzeigename'), '{Enter}');
    vergabeAntwortet();
    // Schlösse der Dialog vorher, ginge das schon gesetzte Passwort verloren.
    expect(await within(dialog).findByText('kx7m-p4qr-9tzw')).toBeInTheDocument();
    expect(speichern).toBeEnabled();
    expect(gesendet).toEqual([]);
  });

  it('bleibt beim Konto vom Hub bedienbar: der Wert gehört dieser Instanz', async () => {
    const gesendet: unknown[] = [];
    evaServer(gesendet);
    server.use(
      http.get('/api/instance/master-data/origin', () =>
        HttpResponse.json({
          quelle: 'Hub DRK Landesverband',
          vom_hub: { konto: ['2'] },
          admins_ohne_passkey: [],
        }),
      ),
    );
    seite();
    const dialog = await oeffneDialog();
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Speichern' })).toBeDisabled(),
    );
    expect(
      within(dialog).getByText(
        'Name und Rollen: Wird am Hub gepflegt. Hier gehen ein Einmalpasswort für die Anmeldung und die neue Oberfläche in Übungen.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('switch', { name: NAME }));
    await waitFor(() => expect(gesendet).toEqual([{ neue_oberflaeche: true }]));
  });
});
