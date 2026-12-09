import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigProvider } from 'antd';
import { meHandler, server } from '../test/server';
import { benutzerFixture } from '../test/fixtures';
import { LETZTE_EINSATZLEITUNG_TEXT } from '../stammdaten/rechteText';
import { einsatzKeys } from '../api/queryKeys';
import { neuerQueryClient, renderMitProviders, setzeOnline, sortTarget } from '../test/utils';
import MitgliederAbschnitt from './MitgliederAbschnitt';
import { kopfFilterWaehlen, openKopfFilter } from '../test/kopfFilter';
import { ort, Ortsfuehler } from '../test/ortsfuehler';
import { setzeViewportBreite } from '../test/viewport';
import { bestaetigeVerwerfen, dialogOhneRueckfrage } from '../test/verwerfen';
import { LESEN, eigeneRolle, mitgelieferteRollen, rechteFuer } from '../test/rechte';

// Katalog und Besetzung stehen fest, statt über das Netz zu kommen (LFH-549).
vi.mock('../fuehrung/useFunktionsVorschlaege', async () => ({
  useFunktionsVorschlaege: (await import('../test/fuehrungsfunktionen')).vorschlaegeFuer,
}));

/** Das Auswahlfeld der Führungsstelle (ein Wert: Katalogwahl oder Freitext, LFH-549). */
function stellenFeld(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Führungsstelle' });
}

/** Der gewählte Wert im offenen Dialog. */
function stellenWert(): string | null | undefined {
  // Die beantwortete Rückfrage „Eingaben verwerfen?“ bleibt in jsdom im Baum (LLH-1755).
  return within(dialogOhneRueckfrage()).queryByText(
    (_, el) => el?.classList.contains('ant-select-selection-item') ?? false,
  )?.textContent;
}

function mitglied(over: Partial<Record<string, unknown>> = {}) {
  return {
    benutzer_id: 2,
    anzeigename: 'Eva Einsatz',
    benutzername: 'eva',
    einsatz_rolle: 'fuehrungspersonal',
    rechte: rechteFuer('fuehrungspersonal'),
    zugewiesen_at: '2026-05-23 10:00:00',
    aktiv: true,
    ...over,
  };
}

describe('MitgliederAbschnitt', () => {
  it('LFH-461 Review: Abbrechen verwirft Eingaben; erneut öffnen fokussiert den gespeicherten Wert', async () => {
    server.use(
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([mitglied({ fuehrungsstelle: 'Gespeicherte Stelle' })]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    const ausloeser = await screen.findByRole('button', {
      name: 'Führungsstelle für Eva Einsatz bearbeiten',
    });
    await userEvent.click(ausloeser);
    await waitFor(() => expect(stellenFeld()).toHaveFocus());
    expect(stellenWert()).toBe('Gespeicherte Stelle');
    // Eine neue Eingabe ersetzt den gespeicherten Wert (EIN Wert je Feld).
    await userEvent.type(stellenFeld(), 'Verworfene Eingabe', { skipClick: true });
    // Verlassen übernimmt den Tipptext (Tags-Modus), wie ein Klick auf „Speichern“.
    await userEvent.tab();
    expect(stellenWert()).toBe('Verworfene Eingabe');
    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();
    await userEvent.click(ausloeser);
    expect(stellenWert()).toBe('Gespeicherte Stelle');
    await waitFor(() => expect(stellenFeld()).toHaveFocus());
  });

  it('LFH-461 Review: verspäteter Speicherabschluss aktualisiert nur den ursprünglichen Einsatz', async () => {
    let freigeben!: () => void;
    const antwort = new Promise<void>((resolve) => {
      freigeben = resolve;
    });
    let angefragt!: () => void;
    const anfrage = new Promise<void>((resolve) => {
      angefragt = resolve;
    });
    server.use(
      http.get('/api/incidents/:id/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async () => {
        angefragt();
        await antwort;
        return HttpResponse.json([mitglied({ fuehrungsstelle: 'Stelle 7' })]);
      }),
    );
    const ansicht = (id: number) => (
      <MitgliederAbschnitt key={id} einsatzId={id} darfVerwalten darfFuehrungsstelleVerwalten />
    );
    const client = neuerQueryClient();
    // Der Testclient löscht inaktive Queries sonst sofort (gcTime: 0), während
    // die App ihren Cache beim Seitenwechsel behält.
    client.setQueryDefaults(einsatzKeys.mitglieder(7), { gcTime: Infinity });
    const { rerender } = renderMitProviders(ansicht(7), { client });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    await userEvent.type(stellenFeld(), 'Stelle 7{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await anfrage;
    try {
      rerender(ansicht(8));
      await userEvent.click(
        await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
      );
      await userEvent.type(stellenFeld(), 'Eingabe 8');
      await userEvent.tab();
    } finally {
      freigeben();
    }
    await waitFor(() =>
      expect(client.getQueryData(einsatzKeys.mitglieder(7))).toEqual([
        mitglied({ fuehrungsstelle: 'Stelle 7' }),
      ]),
    );
    expect(client.getQueryData(einsatzKeys.mitglieder(8))).toEqual([mitglied()]);
    expect(stellenWert()).toBe('Eingabe 8');
  });

  it('LFH-461: ein offener Dialog wird beim Einsatzwechsel geschlossen', async () => {
    server.use(
      http.get('/api/incidents/:id/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    const ansicht = (id: number) => (
      <ConfigProvider theme={{ token: { motion: false } }}>
        <MitgliederAbschnitt einsatzId={id} darfVerwalten darfFuehrungsstelleVerwalten />
      </ConfigProvider>
    );
    const { rerender } = renderMitProviders(ansicht(7));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    await userEvent.type(stellenFeld(), 'Stelle in Einsatz 7{Enter}');
    rerender(ansicht(8));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('LFH-964: der umbrechende Führungsstellen-Knopf hält die Steuerhöhe der Dichte-Staffel', async () => {
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <ConfigProvider theme={{ token: { controlHeight: 61 } }}>
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />
      </ConfigProvider>,
    );
    const knopf = await screen.findByRole('button', {
      name: 'Führungsstelle für Eva Einsatz bearbeiten',
    });
    // `height: auto` lässt den Knopf umbrechen; ohne Boden fiele er auf die Zeilenhöhe.
    expect(knopf).toHaveStyle({ height: 'auto', minHeight: '61px' });
  });

  it('LFH-461: Leitung pflegt und leert die Führungsstelle über die Mitglieder-API', async () => {
    let stelle: string | null = null;
    const gespeichert: unknown[] = [];
    server.use(
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([mitglied({ fuehrungsstelle: stelle })]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async ({ request }) => {
        const body = (await request.json()) as { fuehrungsstelle: string | null };
        gespeichert.push(body);
        stelle = body.fuehrungsstelle;
        return HttpResponse.json([mitglied({ fuehrungsstelle: stelle })]);
      }),
    );
    // jsdom liefert kein animationend für den Modal-Abbau.
    renderMitProviders(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />
      </ConfigProvider>,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    // Ohne Enter: der getippte Freitext wird beim Verlassen des Feldes übernommen, der Klick auf
    // „Speichern“ verliert ihn nicht.
    await userEvent.type(stellenFeld(), 'Florian Leitung');
    // Native Formularübermittlung statt eines Modal-Fußknopfs.
    const speichern = screen.getByRole('button', { name: 'Speichern' });
    expect(speichern.closest('form')).not.toBeNull();
    expect(speichern).toHaveAttribute('type', 'submit');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(gespeichert).toEqual([
      {
        einsatz_rolle: 'fuehrungspersonal',

        fuehrungsfunktion: null,
        fuehrungsstelle: 'Florian Leitung',
      },
    ]);
    expect(screen.getByText('Florian Leitung')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    await userEvent.type(stellenFeld(), '{Backspace}');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gespeichert).toHaveLength(2));
    expect(gespeichert[1]).toEqual({
      einsatz_rolle: 'fuehrungspersonal',

      fuehrungsfunktion: null,
      fuehrungsstelle: null,
    });
  });

  it('LFH-461: ohne Verwaltungsrecht ist die Führungsstelle nur lesbar', async () => {
    server.use(
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([mitglied({ fuehrungsstelle: 'Florian Leitung' })]),
      ),
    );
    renderMitProviders(
      <MitgliederAbschnitt
        einsatzId={7}
        darfVerwalten={false}
        darfFuehrungsstelleVerwalten={false}
      />,
    );
    expect(await screen.findByText('Florian Leitung')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Führungsstelle/ })).not.toBeInTheDocument();
  });

  it('LFH-461: fehlgeschlagenes Speichern hält Eingabe und Fehler im Dialog', async () => {
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', () =>
        HttpResponse.json({ error: 'Einsatz abgeschlossen' }, { status: 409 }),
      ),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    await userEvent.type(stellenFeld(), 'Florian Leitung{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Einsatz abgeschlossen');
    expect(stellenWert()).toBe('Florian Leitung');
  });

  it('LFH-549: setzt S2 als Katalogwert und zeigt das Label', async () => {
    let zeile = mitglied();
    const gespeichert: unknown[] = [];
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([zeile])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async ({ request }) => {
        gespeichert.push(await request.json());
        zeile = mitglied({ fuehrungsfunktion: 's2', fuehrungsstelle_anzeige: 'S2 Lage' });
        return HttpResponse.json([zeile]);
      }),
    );
    renderMitProviders(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />
      </ConfigProvider>,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    // Was die Stelle trägt, steht kurz an der Maske, ohne „Leer lassen …“ (LFH-1078): seit
    // i6k6mzed (D2) ist sie die Führungsfunktion im Einsatz. Ein neuer ETB-Eintrag wird nicht
    // vorbelegt (LFH-894): die Stelle ist nur der erste Vorschlag der Rufname-Abfrage.
    expect(
      screen.getByText('Führungsfunktion im Einsatz und erster Vorschlag für den ETB-Rufnamen'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Leer lassen|als Empfänger vorbelegt/)).not.toBeInTheDocument();
    await userEvent.click(stellenFeld());
    await userEvent.click(await screen.findByTitle('S2 – Lage (Müller)'));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(gespeichert).toEqual([
      {
        einsatz_rolle: 'fuehrungspersonal',

        fuehrungsfunktion: 's2',
        fuehrungsstelle: null,
      },
    ]);
    expect(
      screen.getByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    ).toHaveTextContent('S2 Lage');
  });

  it('zeigt vorhandene Mitglieder', async () => {
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
  });

  it('bietet die Rolle Mitarbeit mit ihrer Darf-Zeile in der Rollenwahl an (LLH-1817)', async () => {
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await screen.findByText('Eva Einsatz');
    await userEvent.click(screen.getByRole('combobox', { name: 'Rolle von Eva Einsatz' }));
    const optionen = [...document.querySelectorAll<HTMLElement>('.ant-select-item-option')].map(
      (o) => o.textContent,
    );
    expect(optionen).toEqual([
      'Einsatzverwaltungschreibt überall, verwaltet Zugriff und Geräte',
      'Führungspersonalschreibt in Modulen, Kopfdaten und Einstellungen',
      'Mitarbeiterfasst Meldungen, Chat, ETB-Einträge und Dateien im Eingang, ändert sonst nichts',
      'Beobachterliest nur',
    ]);
  });

  it('zählt im Kopf „1 Mitglied“ in der Einzahl und ab zwei in der Mehrzahl', async () => {
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    const { unmount } = renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    expect(await screen.findByText(/^1 Mitglied\s*$/)).toBeInTheDocument();
    unmount();

    server.use(
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied(),
          mitglied({ benutzer_id: 3, anzeigename: 'Udo Unter', benutzername: 'udo' }),
        ]),
      ),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    expect(await screen.findByText(/^2 Mitglieder\s*$/)).toBeInTheDocument();
  });

  it('entfernt ein Mitglied', async () => {
    let entfernt = false;
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json(entfernt ? [] : [mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.delete('/api/incidents/7/members/2', () => {
        entfernt = true;
        return HttpResponse.json([]);
      }),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Entfernen' }));
    const popup = await screen.findByRole('tooltip');
    // Der Knopf nennt die Handlung, nicht „Ja“.
    await userEvent.click(within(popup).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => expect(screen.queryByText('Eva Einsatz')).not.toBeInTheDocument());
  });

  it('beschriftet die Aktionsspalte und trägt einen echten Knopf statt eines Textlinks', async () => {
    /**
     * Die Aktionsspalte ist beschriftet (eine namenlose Spalte ist für einen Screenreader eine
     * Zelle ohne Zugehörigkeit), und der Knopf ist kein Textlink, weil er die einzige destruktive
     * Handlung der Zeile auslöst.
     */
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    // Erst auf die Datenzeile warten: die Kopfzeile steht auch ohne Mitglieder im Baum,
    // `findByRole('columnheader')` allein wäre grün, bevor es etwas zu bedienen gibt.
    await screen.findByText('Eva Einsatz');
    expect(screen.getByRole('columnheader', { name: 'Aktion' })).toBeInTheDocument();
    const knopf = screen.getByRole('button', { name: 'Entfernen' });
    expect(knopf.className).not.toMatch(/ant-btn-link\b/);
    // `danger` bleibt: Löschen ist Gefahr. Rot bedient nichts — aber es warnt.
    expect(knopf.className).toMatch(/ant-btn-color-dangerous|ant-btn-dangerous/);
  });

  it('blendet Edit-Aktionen aus, wenn nicht verwaltet werden darf', async () => {
    server.use(
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt
        einsatzId={7}
        darfVerwalten={false}
        darfFuehrungsstelleVerwalten={false}
      />,
    );
    expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Entfernen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).not.toBeInTheDocument();
  });

  describe('LFH-966: Fehler im Paneel, letzte Einsatzverwaltung, eigene Herabstufung', () => {
    const leitung = (id: number, name: string) =>
      mitglied({
        benutzer_id: id,
        anzeigename: name,
        benutzername: name.toLowerCase(),
        einsatz_rolle: 'einsatzleitung',
        rechte: rechteFuer('einsatzleitung'),
      });
    const keinToast = () =>
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    const zeile = async (name: string) =>
      (await screen.findByText(name)).closest('tr') as HTMLElement;
    /** Öffnet das Rollenfeld einer Zeile und liefert die Option `name` der offenen Liste. */
    const rueckfrage = () => screen.findByRole('dialog', { name: 'Eigene Rolle herabstufen?' });
    async function rollenOption(name: string, option: string): Promise<HTMLElement> {
      await userEvent.click(screen.getByRole('combobox', { name: `Rolle von ${name}` }));
      const treffer = await screen.findAllByTitle(option);
      const sichtbar = treffer.filter((el) => el.closest('.ant-select-item-option'));
      return sichtbar[sichtbar.length - 1].closest('.ant-select-item-option') as HTMLElement;
    }

    it('ein abgelehntes Entfernen steht im Paneel, ohne Toast', async () => {
      server.use(
        meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), mitglied()]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
        http.delete('/api/incidents/7/members/2', () =>
          HttpResponse.json({ error: 'Entfernen abgelehnt' }, { status: 409 }),
        ),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await userEvent.click(
        within(await zeile('Eva Einsatz')).getByRole('button', { name: 'Entfernen' }),
      );
      await userEvent.click(
        within(await screen.findByRole('tooltip')).getByRole('button', { name: 'Entfernen' }),
      );
      const hinweis = await screen.findByText('Entfernen abgelehnt');
      expect(hinweis.closest('[data-fehler]')).not.toBeNull();
      keinToast();
    });

    it('eine abgelehnte Rolle steht im Paneel, bis zum nächsten Absenden', async () => {
      let versuch = 0;
      server.use(
        meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), mitglied()]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
        http.put('/api/incidents/7/members/2', () => {
          versuch += 1;
          return versuch === 1
            ? HttpResponse.json({ error: 'Rolle abgelehnt' }, { status: 409 })
            : new Promise<never>(() => {});
        }),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await zeile('Eva Einsatz');
      await userEvent.click(await rollenOption('Eva Einsatz', 'Beobachter'));
      expect(await screen.findByText('Rolle abgelehnt')).toBeInTheDocument();
      keinToast();
      await userEvent.click(await rollenOption('Eva Einsatz', 'Einsatzverwaltung'));
      await waitFor(() => expect(screen.queryByText('Rolle abgelehnt')).toBeNull());
    });

    it('sperrt an der einzigen Einsatzverwaltung Entfernen und Herabstufen, mit Grund', async () => {
      server.use(
        meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), mitglied()]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      const lea = await zeile('Lea');
      const knopf = within(lea).getByRole('button', { name: 'Entfernen' });
      expect(knopf).toBeDisabled();
      // Nach dem Recht, nicht nach der Rolle (LLH-2282).
      expect(LETZTE_EINSATZLEITUNG_TEXT).toBe('Gesperrt: letzte Person mit „Zugriff verwalten“');
      const grund = within(lea).getByText(LETZTE_EINSATZLEITUNG_TEXT);
      expect(knopf).toHaveAttribute('aria-describedby', grund.id);
      const beobachter = await rollenOption('Lea', 'Beobachter');
      expect(beobachter).toHaveClass('ant-select-item-option-disabled');
      // Die Darf-Zeile steht auch an der gesperrten Option (LLH-1818).
      expect(beobachter).toHaveTextContent('liest nur');
      // Das andere Mitglied bleibt frei.
      const eva = await zeile('Eva Einsatz');
      expect(within(eva).getByRole('button', { name: 'Entfernen' })).toBeEnabled();
      expect(within(eva).queryByText(LETZTE_EINSATZLEITUNG_TEXT)).toBeNull();
    });

    // LLH-2198: eine inaktive Einsatzleitung zählt nicht, wie am Server.
    it('sperrt die letzte aktive Einsatzverwaltung, auch neben einer inaktiven', async () => {
      server.use(
        meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), { ...leitung(3, 'Leo'), aktiv: false }]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      const lea = await zeile('Lea');
      expect(within(lea).getByRole('button', { name: 'Entfernen' })).toBeDisabled();
      const leo = await zeile('Leo');
      expect(within(leo).getByText('inaktiv')).toBeInTheDocument();
      expect(within(leo).getByRole('button', { name: 'Entfernen' })).toBeEnabled();
      expect(within(lea).queryByText('inaktiv')).toBeNull();
    });

    it('mit zwei Einsatzleitungen ist keine gesperrt', async () => {
      server.use(
        meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), leitung(3, 'Leo')]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await zeile('Lea');
      for (const b of screen.getAllByRole('button', { name: 'Entfernen' })) expect(b).toBeEnabled();
      expect(screen.queryByText(LETZTE_EINSATZLEITUNG_TEXT)).toBeNull();
    });

    it('die eigene Herabstufung fragt nach; ohne Bestätigung wird nichts gespeichert', async () => {
      const gesendet: unknown[] = [];
      server.use(
        // Keine Systemrolle: ohne Leitung bliebe kein eigener Rückweg (LFH-343).
        meHandler(benutzerFixture({ id: 1, anzeigename: 'Lea' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), leitung(3, 'Leo')]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
        http.put('/api/incidents/7/members/1', async ({ request }) => {
          gesendet.push(await request.json());
          return HttpResponse.json([
            mitglied({
              benutzer_id: 1,
              anzeigename: 'Lea',
              einsatz_rolle: 'beobachter',
              rechte: rechteFuer('beobachter'),
            }),
            leitung(3, 'Leo'),
          ]);
        }),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await zeile('Lea');
      await userEvent.click(await rollenOption('Lea', 'Beobachter'));
      const frage = await rueckfrage();
      await userEvent.click(within(frage).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() => expect(screen.queryByText('Eigene Rolle herabstufen?')).toBeNull());
      expect(gesendet).toHaveLength(0);

      await userEvent.click(await rollenOption('Lea', 'Beobachter'));
      const zweite = await rueckfrage();
      await userEvent.click(within(zweite).getByRole('button', { name: 'Rolle herabstufen' }));
      await waitFor(() =>
        expect(gesendet).toEqual([expect.objectContaining({ einsatz_rolle: 'beobachter' })]),
      );
    });

    it('fragt auch den System-Admin bei der eigenen Herabstufung (LFH-1118)', async () => {
      server.use(
        // Ohne Leitung bliebe auch ihm kein Rückweg: der Server fragt allein die Einsatzrolle.
        meHandler(benutzerFixture({ id: 1, anzeigename: 'Lea', system_rolle: 'admin' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), leitung(3, 'Leo')]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await zeile('Lea');
      await userEvent.click(await rollenOption('Lea', 'Beobachter'));
      expect(await rueckfrage()).toBeInTheDocument();
    });

    it('fremde Zeilen und das Hochstufen fragen nicht nach', async () => {
      const gesendet: string[] = [];
      server.use(
        meHandler(benutzerFixture({ id: 1, anzeigename: 'Lea' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), leitung(3, 'Leo')]),
        ),
        http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
        http.put('/api/incidents/7/members/:id', ({ params }) => {
          gesendet.push(String(params.id));
          return new Promise<never>(() => {});
        }),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await zeile('Leo');
      await userEvent.click(await rollenOption('Leo', 'Beobachter'));
      await waitFor(() => expect(gesendet).toEqual(['3']));
      expect(screen.queryByText('Eigene Rolle herabstufen?')).toBeNull();
    });

    it('ohne Verwaltungsrecht: keine Sperrtexte, kein Entfernen', async () => {
      server.use(
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([leitung(1, 'Lea'), mitglied()]),
        ),
      );
      renderMitProviders(
        <MitgliederAbschnitt
          einsatzId={7}
          darfVerwalten={false}
          darfFuehrungsstelleVerwalten={false}
        />,
      );
      await zeile('Lea');
      expect(screen.queryByText(LETZTE_EINSATZLEITUNG_TEXT)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Entfernen' })).toBeNull();
    });
  });

  describe('LFH-1141: Personenauswahl ohne Systemrolle', () => {
    const auswahlFeld = () => screen.getByRole('combobox', { name: 'Person zum Aufnehmen' });
    /** Öffnet die Auswahl und liefert den Inhalt der offenen Liste. */
    async function offeneListe(): Promise<HTMLElement> {
      await userEvent.click(auswahlFeld());
      const listen = await screen.findAllByRole('listbox');
      return listen[listen.length - 1].closest('.ant-select-dropdown') as HTMLElement;
    }

    it('lädt die Auswahl am Einsatz, nicht aus der Benutzerverwaltung, und nimmt auf', async () => {
      let verwaltungGefragt = false;
      let aufgenommen = false;
      let auswahlAbrufe = 0;
      const gesendet: { id: string; body: unknown }[] = [];
      server.use(
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json(
            aufgenommen
              ? [mitglied(), mitglied({ benutzer_id: 5, anzeigename: 'Zoe Zug' })]
              : [mitglied()],
          ),
        ),
        http.get('/api/incidents/7/members/selection', () => {
          auswahlAbrufe += 1;
          return HttpResponse.json(aufgenommen ? [] : [{ benutzer_id: 5, anzeigename: 'Zoe Zug' }]);
        }),
        http.get('/api/users', () => {
          verwaltungGefragt = true;
          return HttpResponse.json([], { status: 403 });
        }),
        http.put('/api/incidents/7/members/:id', async ({ params, request }) => {
          gesendet.push({ id: String(params.id), body: await request.json() });
          aufgenommen = true;
          return HttpResponse.json([
            mitglied(),
            mitglied({ benutzer_id: 5, anzeigename: 'Zoe Zug' }),
          ]);
        }),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await screen.findByText('Eva Einsatz');
      const liste = await offeneListe();
      await userEvent.click(await within(liste).findByText('Zoe Zug'));
      await userEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
      await waitFor(() =>
        expect(gesendet).toEqual([{ id: '5', body: { einsatz_rolle: 'fuehrungspersonal' } }]),
      );
      // Wer aufgenommen ist, fällt aus der Auswahl: sie lädt nach dem Hinzufügen neu.
      const nachher = await offeneListe();
      await waitFor(() =>
        expect(
          within(nachher).getByText('Keine weitere Person der Organisation'),
        ).toBeInTheDocument(),
      );
      expect(within(nachher).queryByText('Zoe Zug')).toBeNull();
      expect(auswahlAbrufe).toBe(2);
      expect(verwaltungGefragt).toBe(false);
      expect(screen.queryByText('Benutzerliste nur für Admins')).toBeNull();
    });

    it('wer entfernt ist, steht wieder in der Auswahl', async () => {
      let entfernt = false;
      server.use(
        http.get('/api/incidents/7/members', () => HttpResponse.json(entfernt ? [] : [mitglied()])),
        http.get('/api/incidents/7/members/selection', () =>
          HttpResponse.json(entfernt ? [{ benutzer_id: 2, anzeigename: 'Eva Einsatz' }] : []),
        ),
        http.delete('/api/incidents/7/members/2', () => {
          entfernt = true;
          return HttpResponse.json([]);
        }),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await userEvent.click(await screen.findByRole('button', { name: 'Entfernen' }));
      await userEvent.click(
        within(await screen.findByRole('tooltip')).getByRole('button', { name: 'Entfernen' }),
      );
      await waitFor(() => expect(screen.queryByText('Eva Einsatz')).not.toBeInTheDocument());
      const liste = await offeneListe();
      expect(await within(liste).findByText('Eva Einsatz')).toBeInTheDocument();
    });

    it('eine Suche ohne Treffer behauptet nicht, die Organisation sei aufgenommen', async () => {
      server.use(
        http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
        http.get('/api/incidents/7/members/selection', () =>
          HttpResponse.json([{ benutzer_id: 5, anzeigename: 'Zoe Zug' }]),
        ),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await screen.findByText('Eva Einsatz');
      const liste = await offeneListe();
      await within(liste).findByText('Zoe Zug');
      await userEvent.type(auswahlFeld(), 'xyz', { skipClick: true });
      await waitFor(() => expect(within(liste).queryByText('Zoe Zug')).toBeNull());
      expect(within(liste).queryByText('Keine weitere Person der Organisation')).toBeNull();
    });

    it('die eigene Herabstufung lädt die Auswahl nicht neu (danach fehlt das Recht)', async () => {
      let auswahlAbrufe = 0;
      server.use(
        meHandler(benutzerFixture({ id: 1, anzeigename: 'Lea' })),
        http.get('/api/incidents/7/members', () =>
          HttpResponse.json([
            mitglied({
              benutzer_id: 1,
              anzeigename: 'Lea',
              einsatz_rolle: 'einsatzleitung',
              rechte: rechteFuer('einsatzleitung'),
            }),
            mitglied({
              benutzer_id: 3,
              anzeigename: 'Leo',
              einsatz_rolle: 'einsatzleitung',
              rechte: rechteFuer('einsatzleitung'),
            }),
          ]),
        ),
        http.get('/api/incidents/7/members/selection', () => {
          auswahlAbrufe += 1;
          return HttpResponse.json([]);
        }),
        http.put('/api/incidents/7/members/1', () =>
          HttpResponse.json([
            mitglied({
              benutzer_id: 1,
              anzeigename: 'Lea',
              einsatz_rolle: 'beobachter',
              rechte: rechteFuer('beobachter'),
            }),
            mitglied({
              benutzer_id: 3,
              anzeigename: 'Leo',
              einsatz_rolle: 'einsatzleitung',
              rechte: rechteFuer('einsatzleitung'),
            }),
          ]),
        ),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await screen.findByText('Leo');
      await waitFor(() => expect(auswahlAbrufe).toBe(1));
      await userEvent.click(screen.getByRole('combobox', { name: 'Rolle von Lea' }));
      const treffer = await screen.findAllByTitle('Beobachter');
      const sichtbar = treffer.filter((el) => el.closest('.ant-select-item-option'));
      const option = sichtbar[sichtbar.length - 1].closest(
        '.ant-select-item-option',
      ) as HTMLElement;
      await userEvent.click(option);
      const frage = (await screen.findByText('Eigene Rolle herabstufen?')).closest(
        '[role="dialog"]',
      ) as HTMLElement;
      await userEvent.click(within(frage).getByRole('button', { name: 'Rolle herabstufen' }));
      await waitFor(() =>
        expect(screen.getByText('Lea').closest('tr')).toHaveTextContent('Beobachter'),
      );
      expect(auswahlAbrufe).toBe(1);
    });

    it('leere Auswahl sagt, dass niemand mehr aufzunehmen ist', async () => {
      server.use(
        http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
        http.get('/api/incidents/7/members/selection', () => HttpResponse.json([])),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await screen.findByText('Eva Einsatz');
      const liste = await offeneListe();
      expect(
        await within(liste).findByText('Keine weitere Person der Organisation'),
      ).toBeInTheDocument();
    });

    it('ein Fehler der Auswahl sagt „Personenauswahl nicht verfügbar“', async () => {
      server.use(
        http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
        http.get('/api/incidents/7/members/selection', () =>
          HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
        ),
      );
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await screen.findByText('Eva Einsatz');
      const liste = await offeneListe();
      expect(await within(liste).findByText('Personenauswahl nicht verfügbar')).toBeInTheDocument();
    });

    it('ohne Verwaltungsrecht wird die Auswahl nicht abgerufen', async () => {
      let gefragt = false;
      server.use(
        http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
        http.get('/api/incidents/7/members/selection', () => {
          gefragt = true;
          return HttpResponse.json([]);
        }),
      );
      renderMitProviders(
        <MitgliederAbschnitt
          einsatzId={7}
          darfVerwalten={false}
          darfFuehrungsstelleVerwalten={false}
        />,
      );
      await screen.findByText('Eva Einsatz');
      expect(screen.queryByRole('combobox', { name: 'Person zum Aufnehmen' })).toBeNull();
      expect(gefragt).toBe(false);
    });
  });
});

/**
 * Sortieren und Filtern im Spaltenkopf (LLH-1096): Name und Führungsstelle sortieren, die Rolle
 * sortiert nach ihrem Rang und filtert nach ihren drei Werten; der Stand steht in der Adresse.
 */
describe('MitgliederAbschnitt · Sortieren und Filtern (LLH-1096)', () => {
  const folge = () =>
    [...document.querySelectorAll('tbody tr[data-row-key]')].map((z) =>
      z.getAttribute('data-row-key'),
    );
  const zwei = [
    mitglied({ benutzer_id: 2, anzeigename: 'Eva Einsatz', fuehrungsstelle: 'S2' }),
    mitglied({
      benutzer_id: 3,
      anzeigename: 'Anna Leitung',
      einsatz_rolle: 'einsatzleitung',
      rechte: rechteFuer('einsatzleitung'),
      fuehrungsstelle: 'EL',
    }),
  ];
  function zeige(route = '/einsaetze/7/einstellungen/zugriff') {
    setzeViewportBreite(1600);
    server.use(
      meHandler(benutzerFixture({ id: 9 })),
      http.get('/api/incidents/7/members', () => HttpResponse.json(zwei)),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <>
        <Ortsfuehler />
        <MitgliederAbschnitt
          einsatzId={7}
          darfVerwalten={false}
          darfFuehrungsstelleVerwalten={false}
        />
      </>,
      { route },
    );
  }

  it('Sortieren und Filtern ändern die Menge und die Adresse', async () => {
    zeige();
    await screen.findByText('Anna Leitung');
    expect(folge()).toEqual(['2', '3']);
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Name/ })));
    await waitFor(() => expect(folge()).toEqual(['3', '2']));
    await waitFor(() =>
      expect(ort.aktuell).toBe('/einsaetze/7/einstellungen/zugriff?sort=name%3Aauf'),
    );
    // Der Filter nennt nur die Namen, keine Darf-Zeile (LLH-1818).
    const menue = await openKopfFilter('Rolle im Einsatz');
    expect(menue).toHaveTextContent('Beobachter');
    expect(menue).not.toHaveTextContent('liest nur');
    await userEvent.keyboard('{Escape}');
    await kopfFilterWaehlen('Rolle im Einsatz', ['Einsatzverwaltung (1)']);
    await waitFor(() => expect(folge()).toEqual(['3']));
    await waitFor(() =>
      expect(ort.aktuell).toBe(
        '/einsaetze/7/einstellungen/zugriff?sort=name%3Aauf&f.rolle=einsatzleitung',
      ),
    );
  });

  it('die Rolle sortiert nach ihrem Rang, die Adresse trägt es zurück', async () => {
    zeige('/einsaetze/7/einstellungen/zugriff?sort=rolle%3Aauf');
    await screen.findByText('Anna Leitung');
    expect(folge()).toEqual(['3', '2']);
  });
});

describe('MitgliederAbschnitt · Funktion nur für die Führung (LLH-2064)', () => {
  const zeile = async (name: string) =>
    (await screen.findByText(name)).closest('tr') as HTMLElement;
  async function rollenOption(name: string, option: string): Promise<HTMLElement> {
    await userEvent.click(screen.getByRole('combobox', { name: `Rolle von ${name}` }));
    const treffer = await screen.findAllByTitle(option);
    const sichtbar = treffer.filter((el) => el.closest('.ant-select-item-option'));
    return sichtbar[sichtbar.length - 1].closest('.ant-select-item-option') as HTMLElement;
  }
  const S4 = { fuehrungsfunktion: 's4', fuehrungsstelle_anzeige: 'S4 Versorgung' };

  it('für Mitarbeit bietet die Führungsstelle nur Freitext', async () => {
    const gespeichert: unknown[] = [];
    server.use(
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied({ einsatz_rolle: 'mitarbeit', rechte: rechteFuer('mitarbeit') }),
        ]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async ({ request }) => {
        gespeichert.push(await request.json());
        return HttpResponse.json([
          mitglied({
            einsatz_rolle: 'mitarbeit',
            rechte: rechteFuer('mitarbeit'),
            fuehrungsstelle: 'Funk ELW 2',
          }),
        ]);
      }),
    );
    renderMitProviders(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />
      </ConfigProvider>,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    expect(
      screen.getByText(
        // Nach dem Recht, nicht nach der Rolle (LLH-2282): eine eigene Rolle kann es tragen.
        'Ohne das Recht „Zur Führung gehören“ keine Führungsfunktion. Die Angabe ist nur der erste Vorschlag für den ETB-Rufnamen.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(stellenFeld());
    expect(screen.queryByTitle('S2 – Lage (Müller)')).toBeNull();
    await userEvent.type(stellenFeld(), 'Funk ELW 2');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(gespeichert).toEqual([
      {
        einsatz_rolle: 'mitarbeit',

        fuehrungsfunktion: null,
        fuehrungsstelle: 'Funk ELW 2',
      },
    ]);
  });

  it('der Wechsel einer S4 auf Mitarbeit fragt vorher', async () => {
    const gesendet: unknown[] = [];
    server.use(
      meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied(S4)])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json([
          mitglied({
            einsatz_rolle: 'mitarbeit',
            rechte: rechteFuer('mitarbeit'),
            fuehrungsstelle: 'S4',
          }),
        ]);
      }),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Eva Einsatz');
    await userEvent.click(await rollenOption('Eva Einsatz', 'Mitarbeit'));
    const frage = await screen.findByRole('dialog', { name: 'Führungsfunktion beenden?' });
    expect(frage).toHaveTextContent(
      'Mit „Mitarbeit“ endet die Führungsfunktion „S4 Versorgung“ von Eva Einsatz. Die Angabe bleibt als Bezeichnung stehen; Hinweise an die Funktion erreichen Eva Einsatz nicht mehr.',
    );
    expect(gesendet).toHaveLength(0);
    await userEvent.click(within(frage).getByRole('button', { name: 'Rolle ändern' }));
    await waitFor(() =>
      expect(gesendet).toEqual([expect.objectContaining({ einsatz_rolle: 'mitarbeit' })]),
    );
  });

  it('ohne Funktion keine Rückfrage', async () => {
    const gesendet: unknown[] = [];
    server.use(
      meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([mitglied({ fuehrungsstelle: 'Funk ELW 2' })]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async ({ request }) => {
        gesendet.push(await request.json());
        return new Promise<never>(() => {});
      }),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Eva Einsatz');
    await userEvent.click(await rollenOption('Eva Einsatz', 'Beobachter'));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('die eigene Herabstufung mit Funktion nennt beide Folgen in einer Bestätigung', async () => {
    server.use(
      meHandler(benutzerFixture({ id: 1, anzeigename: 'Lea' })),
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied({
            benutzer_id: 1,
            anzeigename: 'Lea',
            benutzername: 'lea',
            einsatz_rolle: 'einsatzleitung',
            rechte: rechteFuer('einsatzleitung'),
            fuehrungsfunktion: 'el',
            fuehrungsstelle_anzeige: 'Einsatzleitung',
          }),
          mitglied({
            benutzer_id: 3,
            anzeigename: 'Leo',
            einsatz_rolle: 'einsatzleitung',
            rechte: rechteFuer('einsatzleitung'),
          }),
        ]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Lea');
    await userEvent.click(await rollenOption('Lea', 'Beobachter'));
    const frage = await screen.findByRole('dialog', { name: 'Eigene Rolle herabstufen?' });
    expect(frage).toHaveTextContent('endet das Recht, den Zugriff dieses Einsatzes zu verwalten');
    expect(frage).toHaveTextContent('endet die Führungsfunktion „Einsatzleitung“ von Lea');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});

describe('MitgliederAbschnitt · Ladefehler ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('zeigt ohne Netz und ohne Stand den Ladefehler statt „Keine Daten“', async () => {
    server.use(http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])));
    setzeOnline(false);
    renderMitProviders(
      <MitgliederAbschnitt
        einsatzId={7}
        darfVerwalten={false}
        darfFuehrungsstelleVerwalten={false}
      />,
    );
    expect(await screen.findByText('Mitglieder konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Keine Daten')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();

    // Mit dem Netz lädt die Liste von selbst nach.
    setzeOnline(true);
    expect(await screen.findByText('Eva Einsatz')).toBeInTheDocument();
    expect(screen.queryByText('Mitglieder konnten nicht geladen werden')).toBeNull();
  });

  it('zeigt bei 500 ohne Stand den Ladefehler statt „Keine Daten“', async () => {
    server.use(
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    renderMitProviders(
      <MitgliederAbschnitt
        einsatzId={7}
        darfVerwalten={false}
        darfFuehrungsstelleVerwalten={false}
      />,
    );
    expect(await screen.findByText('Mitglieder konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Keine Daten')).toBeNull();
  });
});

describe('MitgliederAbschnitt · eigene Einsatzrollen (LLH-2282)', () => {
  const S2 = eigeneRolle();
  async function rollenOption(name: string, option: string): Promise<HTMLElement> {
    await userEvent.click(screen.getByRole('combobox', { name: `Rolle von ${name}` }));
    const treffer = await screen.findAllByTitle(option);
    const sichtbar = treffer.filter((el) => el.closest('.ant-select-item-option'));
    return sichtbar[sichtbar.length - 1].closest('.ant-select-item-option') as HTMLElement;
  }
  const zeile = async (name: string) =>
    (await screen.findByText(name)).closest('tr') as HTMLElement;

  it('bietet eigene Rollen mit ihrer Darf-Zeile an und setzt sie per rolle_id', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.get('/api/incident-roles', () => HttpResponse.json([...mitgelieferteRollen(), S2])),
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json([
          mitglied({
            einsatz_rolle: 'beobachter',
            rolle_id: 5,
            rolle_name: 'S2 Lage',
            rechte: S2.permissions,
          }),
        ]);
      }),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Eva Einsatz');
    const option = await rollenOption('Eva Einsatz', 'S2 Lage');
    expect(option).toHaveTextContent('schreibt in 1 Modul');
    await userEvent.click(option);
    await waitFor(() => expect(gesendet).toEqual([{ rolle_id: 5 }]));
    // Geschlossen steht der Name der eigenen Rolle, nicht ihre Grundstufe.
    const eva = await zeile('Eva Einsatz');
    await waitFor(() =>
      expect(within(eva).getByRole('combobox').closest('.ant-select')).toHaveTextContent('S2 Lage'),
    );
  });

  it('nimmt eine Person gleich mit einer eigenen Rolle auf', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.get('/api/incident-roles', () => HttpResponse.json([...mitgelieferteRollen(), S2])),
      http.get('/api/incidents/7/members', () => HttpResponse.json([])),
      http.get('/api/incidents/:id/members/selection', () =>
        HttpResponse.json([{ benutzer_id: 4, anzeigename: 'Olaf Neu' }]),
      ),
      http.put('/api/incidents/7/members/4', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json([]);
      }),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await userEvent.click(await screen.findByRole('combobox', { name: 'Person zum Aufnehmen' }));
    await userEvent.click(await screen.findByTitle('Olaf Neu'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Rolle im Einsatz' }));
    const treffer = await screen.findAllByTitle('S2 Lage');
    await userEvent.click(treffer[treffer.length - 1]);
    await userEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    await waitFor(() => expect(gesendet).toEqual([{ rolle_id: 5 }]));
  });

  it('LLH-2282: die Führungsstelle eines Mitglieds über der Rechtegrenze ist gesperrt, mit Grund', async () => {
    server.use(
      http.get('/api/incident-roles', () => HttpResponse.json(mitgelieferteRollen())),
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied(),
          mitglied({
            benutzer_id: 3,
            anzeigename: 'Bert Blick',
            einsatz_rolle: 'beobachter',
            rechte: rechteFuer('beobachter'),
          }),
        ]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt
        einsatzId={7}
        darfVerwalten
        darfFuehrungsstelleVerwalten
        rechtegrenze={[...LESEN, 'incident:members']}
      />,
    );
    const ueber = await screen.findByRole('button', {
      name: 'Führungsstelle für Eva Einsatz bearbeiten',
    });
    expect(ueber).toBeDisabled();
    expect(ueber).toHaveAttribute(
      'title',
      'Die Rolle hat mehr Rechte als die eigene Rolle im Einsatz.',
    );
    expect(
      screen.getByRole('button', { name: 'Führungsstelle für Bert Blick bearbeiten' }),
    ).toBeEnabled();
  });

  describe('Vorgabe beim Hinzufügen liegt in der Rechtegrenze (LLH-2282)', () => {
    function hinzufuegenMit(rollen: unknown[], gesendet: unknown[]) {
      server.use(
        http.get('/api/incident-roles', () => HttpResponse.json(rollen)),
        http.get('/api/incidents/7/members', () => HttpResponse.json([])),
        http.get('/api/incidents/:id/members/selection', () =>
          HttpResponse.json([{ benutzer_id: 4, anzeigename: 'Olaf Neu' }]),
        ),
        http.put('/api/incidents/7/members/4', async ({ request }) => {
          gesendet.push(await request.json());
          return HttpResponse.json([]);
        }),
      );
    }

    it('wer nur den Zugriff verwaltet, nimmt vorgegeben als Beobachter auf', async () => {
      const gesendet: unknown[] = [];
      hinzufuegenMit([...mitgelieferteRollen(), S2], gesendet);
      renderMitProviders(
        <MitgliederAbschnitt
          einsatzId={7}
          darfVerwalten
          darfFuehrungsstelleVerwalten
          rechtegrenze={[...LESEN, 'incident:members']}
        />,
      );
      await userEvent.click(await screen.findByRole('combobox', { name: 'Person zum Aufnehmen' }));
      await userEvent.click(await screen.findByTitle('Olaf Neu'));
      const feld = screen
        .getByRole('combobox', { name: 'Rolle im Einsatz' })
        .closest('.ant-select');
      await waitFor(() => expect(feld).toHaveTextContent('Beobachter'));
      expect(feld).not.toHaveTextContent('fuehrungspersonal');
      await userEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
      await waitFor(() => expect(gesendet).toEqual([{ einsatz_rolle: 'beobachter' }]));
    });

    it('gibt die stärkste angebotene Rolle innerhalb der Grenze vor', async () => {
      const gesendet: unknown[] = [];
      const personal = eigeneRolle({
        id: 6,
        name: 'Personal führen',
        permissions: ['module:personal:record', 'module:personal:write'],
      });
      hinzufuegenMit([...mitgelieferteRollen(), S2, personal], gesendet);
      renderMitProviders(
        <MitgliederAbschnitt
          einsatzId={7}
          darfVerwalten
          darfFuehrungsstelleVerwalten
          rechtegrenze={['incident:members', 'module:personal:record', 'module:personal:write']}
        />,
      );
      await userEvent.click(await screen.findByRole('combobox', { name: 'Person zum Aufnehmen' }));
      await userEvent.click(await screen.findByTitle('Olaf Neu'));
      const feld = screen
        .getByRole('combobox', { name: 'Rolle im Einsatz' })
        .closest('.ant-select');
      await waitFor(() => expect(feld).toHaveTextContent('Personal führen'));
      await userEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
      await waitFor(() => expect(gesendet).toEqual([{ rolle_id: 6 }]));
    });

    it('ohne Grenze bleibt Führungspersonal die Vorgabe wie vorher', async () => {
      const gesendet: unknown[] = [];
      hinzufuegenMit([...mitgelieferteRollen(), S2], gesendet);
      renderMitProviders(
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
      );
      await userEvent.click(await screen.findByRole('combobox', { name: 'Person zum Aufnehmen' }));
      await userEvent.click(await screen.findByTitle('Olaf Neu'));
      await userEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
      await waitFor(() => expect(gesendet).toEqual([{ einsatz_rolle: 'fuehrungspersonal' }]));
    });
  });

  it('die Führungsstelle eines Mitglieds mit eigener Rolle behält die Rolle', async () => {
    const gesendet: unknown[] = [];
    const eva = mitglied({
      einsatz_rolle: 'beobachter',
      rolle_id: 5,
      rolle_name: 'S2 Lage',
      rechte: S2.permissions,
    });
    server.use(
      http.get('/api/incident-roles', () => HttpResponse.json([...mitgelieferteRollen(), S2])),
      http.get('/api/incidents/7/members', () => HttpResponse.json([eva])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
      http.put('/api/incidents/7/members/2', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json([{ ...eva, fuehrungsstelle: 'Funk ELW 2' }]);
      }),
    );
    renderMitProviders(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />
      </ConfigProvider>,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Führungsstelle für Eva Einsatz bearbeiten' }),
    );
    await userEvent.type(stellenFeld(), 'Funk ELW 2');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      rolle_id: 5,
      fuehrungsfunktion: null,
      fuehrungsstelle: 'Funk ELW 2',
    });
  });

  it('fragt nach, wenn die gewählte eigene Rolle nicht zur Führung gehört', async () => {
    server.use(
      http.get('/api/incident-roles', () => HttpResponse.json([...mitgelieferteRollen(), S2])),
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied({ fuehrungsfunktion: 's4', fuehrungsstelle_anzeige: 'S4 Versorgung' }),
        ]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Eva Einsatz');
    await userEvent.click(await rollenOption('Eva Einsatz', 'S2 Lage'));
    const dialog = await screen.findByRole('dialog', { name: 'Führungsfunktion beenden?' });
    expect(dialog).toHaveTextContent('Mit „S2 Lage“ endet die Führungsfunktion „S4 Versorgung“');
  });

  it('bietet nur Rollen an, die nicht mehr dürfen als man selbst (LLH-2282)', async () => {
    const personal = eigeneRolle({
      id: 6,
      name: 'Personal führen',
      permissions: ['module:personal:record', 'module:personal:write'],
    });
    server.use(
      http.get('/api/incident-roles', () =>
        HttpResponse.json([...mitgelieferteRollen(), S2, personal]),
      ),
      http.get('/api/incidents/7/members', () => HttpResponse.json([mitglied()])),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt
        einsatzId={7}
        darfVerwalten
        darfFuehrungsstelleVerwalten
        rechtegrenze={[
          ...LESEN,
          'incident:members',
          'module:personal:record',
          'module:personal:write',
        ]}
      />,
    );
    await zeile('Eva Einsatz');
    expect(await rollenOption('Eva Einsatz', 'Personal führen')).not.toHaveClass(
      'ant-select-item-option-disabled',
    );
    const liste = document.querySelector<HTMLElement>(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
    )!;
    expect(within(liste).queryByTitle('S2 Lage')).toBeNull();
    expect(within(liste).queryByTitle('Einsatzleitung')).toBeNull();
    expect(within(liste).getByTitle('Beobachter')).toBeInTheDocument();
    // Die bisherige Rolle bleibt sichtbar, aber gesperrt.
    expect(
      within(liste).getByTitle('Führungspersonal').closest('.ant-select-item-option'),
    ).toHaveClass('ant-select-item-option-disabled');
  });

  it('sperrt die Rollenauswahl, solange die Rollen laden: keine Frage aus falschen Rechten', async () => {
    server.use(
      http.get('/api/incident-roles', () => new Promise<never>(() => {})),
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied({ fuehrungsfunktion: 's4', fuehrungsstelle_anzeige: 'S4 Versorgung' }),
        ]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Eva Einsatz');
    expect(screen.getByRole('combobox', { name: 'Rolle von Eva Einsatz' })).toBeDisabled();
  });

  it('ohne geladene Rollen behauptet die Rückfrage nichts über die Rolle', async () => {
    server.use(
      http.get('/api/incident-roles', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied({ fuehrungsfunktion: 's4', fuehrungsstelle_anzeige: 'S4 Versorgung' }),
        ]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Eva Einsatz');
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Rolle von Eva Einsatz' })).toBeEnabled(),
    );
    await userEvent.click(await rollenOption('Eva Einsatz', 'Einsatzverwaltung'));
    const dialog = await screen.findByRole('dialog', { name: 'Rolle ändern?' });
    expect(dialog).not.toHaveTextContent('Mit „Einsatzverwaltung“ endet');
    expect(dialog).toHaveTextContent('ließ sich nicht laden');
  });

  it('sperrt an der letzten verwaltenden Person jede eigene Rolle ohne „Zugriff verwalten“', async () => {
    server.use(
      meHandler(benutzerFixture({ id: 9, system_rolle: 'admin' })),
      http.get('/api/incident-roles', () =>
        HttpResponse.json([
          ...mitgelieferteRollen(),
          S2,
          eigeneRolle({ id: 6, name: 'Verwaltung', permissions: ['incident:members'] }),
        ]),
      ),
      http.get('/api/incidents/7/members', () =>
        HttpResponse.json([
          mitglied({
            benutzer_id: 1,
            anzeigename: 'Lea',
            einsatz_rolle: 'einsatzleitung',
            rechte: rechteFuer('einsatzleitung'),
          }),
        ]),
      ),
      http.get('/api/incidents/:id/members/selection', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <MitgliederAbschnitt einsatzId={7} darfVerwalten darfFuehrungsstelleVerwalten />,
    );
    await zeile('Lea');
    expect(await rollenOption('Lea', 'S2 Lage')).toHaveClass('ant-select-item-option-disabled');
    expect(await rollenOption('Lea', 'Verwaltung')).not.toHaveClass(
      'ant-select-item-option-disabled',
    );
  });
});
