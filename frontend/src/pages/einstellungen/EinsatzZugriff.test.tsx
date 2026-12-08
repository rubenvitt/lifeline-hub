import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import { meHandler, server } from '../../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../../test/utils';
import { einsatzKeys } from '../../api/queryKeys';
import { benutzerFixture } from '../../test/fixtures';
import { waehle as waehleOption } from '../../test/auswahlListe';
import userEvent from '@testing-library/user-event';
import EinsatzEinstellungenPage from '../EinsatzEinstellungenPage';
import EinsatzZugriff from './EinsatzZugriff';
import { rechteFuer } from '../../test/rechte';

/** Sektion „Zugriff“ (LFH-1170, Spec `einsatz-zugriff`): das Paneel der Einsatzdaten, umgezogen. */

const einsatz = (meine_rolle: string | null, status = 'aktiv', spiegel: unknown = null) => ({
  id: 1,
  org_id: 1,
  bezeichnung: 'Hochwasser Weser',
  status,
  meine_rolle,
  meine_rechte: rechteFuer(meine_rolle),
  spiegel,
});

function setupServer(rolle: string | null, status = 'aktiv', spiegel: unknown = null) {
  server.use(
    http.get('/api/incidents/1', () => HttpResponse.json(einsatz(rolle, status, spiegel))),
    http.get('/api/incidents/1/settings', () =>
      HttpResponse.json({ einsatz_id: 1, org_defaults: { org_id: 1 } }),
    ),
    http.get('/api/incidents/1/members', () =>
      HttpResponse.json([
        {
          benutzer_id: 2,
          anzeigename: 'Eva Einsatz',
          benutzername: 'eva',
          einsatz_rolle: 'fuehrungspersonal',
          rechte: rechteFuer('fuehrungspersonal'),
          zugewiesen_at: '2026-05-23 10:00:00',
          aktiv: true,
        },
      ]),
    ),
    http.get('/api/incidents/1/members/selection', () =>
      HttpResponse.json([{ benutzer_id: 9, anzeigename: 'Paul Probe' }]),
    ),
  );
}

/** Zeigt die Adresse, damit der Test sieht, ob der Auftrag geräumt ist. */
function Adresse() {
  const { pathname, search } = useLocation();
  return <output data-testid="adresse">{pathname + search}</output>;
}

/** Layout samt Sektion: den Auftrag `neu` liest das Layout (LFH-1170, D7). */
function renderMitLayout(route: string) {
  return renderMitProviders(
    <>
      <Routes>
        <Route path="/einsaetze/:id/einstellungen" element={<EinsatzEinstellungenPage />}>
          <Route path="zugriff" element={<EinsatzZugriff />} />
        </Route>
      </Routes>
      <Adresse />
    </>,
    { route },
  );
}

function renderZugriff() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einstellungen/zugriff" element={<EinsatzZugriff />} />
    </Routes>,
    { route: '/einsaetze/1/einstellungen/zugriff' },
  );
}

describe('EinsatzZugriff', () => {
  it('Einsatzleitung: Mitglieder und die Zeile zum Aufnehmen, kein Rechtehinweis', async () => {
    setupServer('einsatzleitung');
    renderZugriff();
    const zugriff = await screen.findByRole('region', { name: 'Zugriff' });
    expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
    expect(zugriff).toContainElement(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(screen.queryByText('ohne Recht „Zugriff verwalten“')).toBeNull();
  });

  it('Führungspersonal: Liste ohne Bedienziele, der Grund steht dabei', async () => {
    setupServer('fuehrungspersonal');
    renderZugriff();
    expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
    expect(screen.getByText('ohne Recht „Zugriff verwalten“')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Entfernen' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Rolle von Eva Einsatz' })).toBeDisabled();
  });

  // LLH-1675: Am Spiegel sperrt die führende Instanz, nicht die Rolle; auch die Einsatzleitung.
  it('am Spiegel nennt der Grund die führende Instanz statt der Rolle', async () => {
    setupServer('einsatzleitung', 'aktiv', {
      gegenstelle: 'ELW 1',
      beendet: false,
      antraege_ausstehend: 0,
      antraege_abgelehnt: 0,
      bruchstelle: 0,
    });
    renderZugriff();
    expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
    expect(screen.getByText('Spiegel von ELW 1')).toBeInTheDocument();
    expect(screen.queryByText('ohne Recht „Zugriff verwalten“')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).toBeNull();
  });

  // LFH-461, umgezogen von den Einsatzdaten: `mitglied_setzen` fordert die Einsatzrolle, ohne
  // Ausnahme für System-Admins.
  it.each([null, 'beobachter', 'fuehrungspersonal'] as const)(
    'Rolle %s: keine Führungsstelle je Person bearbeitbar',
    async (rolle) => {
      setupServer(rolle);
      renderZugriff();
      expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
      expect(screen.queryAllByRole('button', { name: /Führungsstelle für/ })).toHaveLength(0);
    },
  );

  it('aktive Einsatzleitung bearbeitet die Führungsstelle je Person', async () => {
    setupServer('einsatzleitung');
    renderZugriff();
    expect(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    ).toBeInTheDocument();
  });

  it('abgeschlossener Einsatz: kein zweiter Hinweis, den Grund trägt die Einstellungsseite', async () => {
    setupServer('einsatzleitung', 'abgeschlossen');
    renderZugriff();
    expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
    expect(screen.queryByText('ohne Recht „Zugriff verwalten“')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).toBeNull();
  });

  // LLH-2198/LLH-2283: der Notweg zur Einsatzleitung, mit und ohne aktive Einsatzleitung.
  describe('Einsatzverwaltung bestimmen (LLH-2198, LLH-2283)', () => {
    const leitung = (aktiv: boolean) => ({
      benutzer_id: 2,
      anzeigename: 'Eva Einsatz',
      benutzername: 'eva',
      einsatz_rolle: 'einsatzleitung',
      rechte: rechteFuer('einsatzleitung'),
      zugewiesen_at: '2026-05-23 10:00:00',
      aktiv,
    });

    function notweg(
      ich: ReturnType<typeof benutzerFixture>,
      leitungAktiv: boolean,
      gesendet: { id: string; body: unknown }[],
    ) {
      server.use(
        meHandler(ich),
        http.get('/api/incidents/1/members', () => HttpResponse.json([leitung(leitungAktiv)])),
        http.get('/api/incidents/1/members/lead-candidates', () =>
          HttpResponse.json([
            { benutzer_id: ich.id, anzeigename: ich.anzeigename },
            { benutzer_id: 4, anzeigename: 'Paul Probe' },
          ]),
        ),
        http.post('/api/incidents/1/members/:bid/appoint-lead', async ({ params, request }) => {
          gesendet.push({ id: String(params.bid), body: await request.json() });
          return HttpResponse.json([leitung(leitungAktiv)]);
        }),
      );
    }

    const admin = benutzerFixture({ id: 9, anzeigename: 'Ada Admin', system_rolle: 'admin' });
    const fuehrungskraft = benutzerFixture({
      id: 7,
      anzeigename: 'Frida Führung',
      org_rolle: 'fuehrungskraft',
    });

    it('ohne aktive Einsatzverwaltung: Hinweis mit Person und Pflicht-Grund', async () => {
      const gesendet: { id: string; body: unknown }[] = [];
      setupServer(null);
      notweg(admin, false, gesendet);
      renderZugriff();
      expect(
        await screen.findByText('Dieser Einsatz hat keine aktive Einsatzverwaltung'),
      ).toBeInTheDocument();
      // Nur, was den Kasten auslöst (LLH-2282): Geräte und Abschluss kann eine eigene Rolle tragen.
      const banner = screen.getByRole('alert');
      expect(banner).toHaveTextContent('Niemand Aktives darf mehr „Zugriff verwalten“');
      expect(banner).not.toHaveTextContent(/Geräte|abschließen/);
      expect(screen.getByText(/Ein Admin oder eine Führungskraft der Organisation/)).toBeVisible();
      await waehleOption('Neue Einsatzverwaltung', 'Paul Probe');
      const knopf = screen.getByRole('button', { name: 'Einsatzverwaltung bestimmen' });
      expect(knopf).toBeDisabled();
      await userEvent.type(screen.getByRole('textbox', { name: 'Grund' }), '   ');
      expect(knopf).toBeDisabled();
      await userEvent.type(screen.getByRole('textbox', { name: 'Grund' }), 'Konto deaktiviert');
      await userEvent.click(knopf);
      await waitFor(() =>
        expect(gesendet).toEqual([{ id: '4', body: { reason: 'Konto deaktiviert' } }]),
      );
    });

    it('Führungskraft bei aktiver Leitung: Knopf öffnet den Notweg-Dialog', async () => {
      const gesendet: { id: string; body: unknown }[] = [];
      setupServer(null);
      notweg(fuehrungskraft, true, gesendet);
      renderZugriff();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Weitere Einsatzverwaltung bestimmen …' }),
      );
      const dialog = await screen.findByRole('dialog', {
        name: 'Weitere Einsatzverwaltung bestimmen',
      });
      expect(
        within(dialog).getByText(
          'Nur für den Notfall, wenn die Einsatzverwaltung nicht erreichbar ist.',
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'Bisherige Einsatzverwaltung: Eva Einsatz (bleibt Einsatzverwaltung und wird benachrichtigt)',
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'Einsatztagebuch und Zugangsprotokoll halten Person und Grund fest.',
        ),
      ).toBeInTheDocument();
      await waehleOption('Neue Einsatzverwaltung', 'Frida Führung');
      await userEvent.type(
        within(dialog).getByRole('textbox', { name: 'Grund' }),
        'nicht erreichbar',
      );
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Einsatzverwaltung bestimmen' }),
      );
      await waitFor(() =>
        expect(gesendet).toEqual([{ id: '7', body: { reason: 'nicht erreichbar' } }]),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: 'Weitere Einsatzverwaltung bestimmen' }),
        ).toBeNull(),
      );
    });

    it('der Dialog sendet nichts ohne Grund', async () => {
      const gesendet: { id: string; body: unknown }[] = [];
      setupServer(null);
      notweg(admin, true, gesendet);
      renderZugriff();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Weitere Einsatzverwaltung bestimmen …' }),
      );
      const dialog = await screen.findByRole('dialog', {
        name: 'Weitere Einsatzverwaltung bestimmen',
      });
      await waehleOption('Neue Einsatzverwaltung', 'Paul Probe');
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Einsatzverwaltung bestimmen' }),
      );
      expect(
        await within(dialog).findByText(/Grund/, { selector: '.ant-form-item-explain-error' }),
      ).toBeInTheDocument();
      expect(gesendet).toEqual([]);
    });

    it('die Einsatzverwaltung selbst sieht keinen Notweg', async () => {
      setupServer('einsatzleitung');
      notweg(fuehrungskraft, true, []);
      renderZugriff();
      expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Weitere Einsatzverwaltung bestimmen …' }),
      ).toBeNull();
    });

    it('ohne Org-Rolle und Adminrolle weder Hinweis noch Knopf', async () => {
      setupServer('fuehrungspersonal');
      notweg(benutzerFixture({ id: 5, org_rolle: 'keine' }), false, []);
      renderZugriff();
      expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
      expect(screen.queryByText('Dieser Einsatz hat keine aktive Einsatzverwaltung')).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Weitere Einsatzverwaltung bestimmen …' }),
      ).toBeNull();
    });

    it('am Spiegel weder Hinweis noch Knopf', async () => {
      setupServer(null, 'aktiv', {
        gegenstelle: 'ELW 1',
        beendet: false,
        antraege_ausstehend: 0,
        antraege_abgelehnt: 0,
        bruchstelle: 0,
      });
      notweg(admin, true, []);
      renderZugriff();
      expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Weitere Einsatzverwaltung bestimmen …' }),
      ).toBeNull();
      expect(screen.queryByText('Dieser Einsatz hat keine aktive Einsatzverwaltung')).toBeNull();
    });
  });

  describe('Schnellaktion „Mitglied aufnehmen“ (LFH-1170)', () => {
    it('öffnet mit `?neu=1` die Personenauswahl mit Fokus und räumt den Auftrag', async () => {
      setupServer('einsatzleitung');
      renderMitLayout('/einsaetze/1/einstellungen/zugriff?neu=1');
      const auswahl = await screen.findByRole('combobox', { name: 'Person zum Aufnehmen' });
      await waitFor(() => expect(auswahl).toHaveFocus());
      expect(auswahl).toHaveAttribute('aria-expanded', 'true');
      expect(await screen.findByRole('option', { name: 'Paul Probe' })).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByTestId('adresse')).toHaveTextContent(
          /^\/einsaetze\/1\/einstellungen\/zugriff$/,
        ),
      );
    });

    it('ohne Auftrag bleibt die Auswahl zu und ohne Fokus', async () => {
      setupServer('einsatzleitung');
      renderMitLayout('/einsaetze/1/einstellungen/zugriff');
      const auswahl = await screen.findByRole('combobox', { name: 'Person zum Aufnehmen' });
      expect(auswahl).not.toHaveFocus();
      expect(auswahl).toHaveAttribute('aria-expanded', 'false');
    });

    it('ohne Leitungsrecht bleibt der Auftrag folgenlos', async () => {
      setupServer('fuehrungspersonal');
      renderMitLayout('/einsaetze/1/einstellungen/zugriff?neu=1');
      expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
      expect(screen.queryByRole('combobox', { name: 'Person zum Aufnehmen' })).toBeNull();
    });
  });
});

describe('EinsatzZugriff · ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('zeigt die Mitglieder als nicht geladen, nicht als „Keine Daten“', async () => {
    setupServer('einsatzleitung');
    // Kaltstart ohne Netz: der Einsatz kommt aus dem vorgehaltenen Lagebild, die Mitglieder nicht.
    const client = neuerQueryClient();
    client.setQueryDefaults(einsatzKeys.einsatz(1), { staleTime: Infinity });
    client.setQueryData(einsatzKeys.einsatz(1), einsatz('einsatzleitung'));
    setzeOnline(false);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einstellungen/zugriff" element={<EinsatzZugriff />} />
      </Routes>,
      { route: '/einsaetze/1/einstellungen/zugriff', client },
    );
    const zugriff = await screen.findByRole('region', { name: 'Zugriff' });
    expect(
      await within(zugriff).findByText('Mitglieder konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(within(zugriff).queryByText('Keine Daten')).toBeNull();
  });
});
