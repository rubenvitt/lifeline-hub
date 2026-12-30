import { delay, http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Fragment } from 'react';
import { HandyRahmen } from '../test/HandyRahmen';
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router';
import { meHandler, server } from '../test/server';
import { setzeViewportBreite } from '../test/viewport';
import { neuerQueryClient, renderMitProviders, setzeOnline, sortTarget } from '../test/utils';
import { erfassungsSitzungBinden } from '../components/erfassungsSitzung';
import { NetzFehler } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import { onlineManager } from '@tanstack/react-query';
import TierePage from './TierePage';
import type { Tier } from '../api/types';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import * as dateiSpeichern from '../components/dateiSpeichern';
import { kopfFilterWaehlen } from '../test/kopfFilter';
import { AdresseSteht } from '../test/adresseSteht';
import { bestaetigeVerwerfen, findeDialogOhneRueckfrage } from '../test/verwerfen';
import { rechteFuer } from '../test/rechte';

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

// Normaler Benutzer (kein System-Admin): geprüft wird die Einsatz-Rolle; dass die Systemrolle
// fürs Schreiben nicht zählt, deckt schreibrecht.test.ts ab.
const nutzer = benutzerFixture();
const einsatzAktiv = einsatzFixture();
const einsatzBeobachter = einsatzFixture({
  meine_rolle: 'beobachter',
  meine_rechte: rechteFuer('beobachter'),
});

const tierBasis: Tier = {
  id: 10,
  einsatz_id: 1,
  registrier_nr: 1,
  status: 'aktiv',
  spezies: 'hund',
  rasse_beschreibung: 'Schäferhund',
  rufname: 'Rex',
  geschlecht: 'maennlich',
  alter_geschaetzt: 3,
  farbe_beschreibung: null,
  kennzeichnung: null,
  groesse_gewicht: null,
  halter_person_id: null,
  halter_kontakt: null,
  antreff_ort: 'Weide',
  notiz: null,
  abschluss_grund: null,
  abschluss_ziel: null,
  erfasst_at: '2026-05-29 09:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-05-29 09:00:00',
  geaendert_von: 1,
  storniert_at: null,
  halter_registrier_nr: null,
  halter_storniert_at: null,
};
const tierVermisst: Tier = {
  ...tierBasis,
  id: 11,
  registrier_nr: 2,
  status: 'vermisst',
  spezies: 'katze',
  rufname: 'Mimi',
};

/**
 * Zeilenfolge der T-Nummern in Dokumentordnung. Die Folge ist die belastbare Behauptung — ein
 * Zeitstring hinge an der Zeitzone des Testrechners (kein `EinsatzAnzeigeProvider`).
 */
function regFolge(): string[] {
  return screen.getAllByText(/^T-\d{3}$/).map((e) => e.textContent ?? '');
}

/**
 * Wartet, bis der Erfassungsdialog aus dem Baum ist — samt dem Anstoß, den die Schließbewegung in
 * jsdom braucht.
 *
 * antds Modal geht beim Schließen in `ant-zoom-leave` und bleibt dort stehen: jsdom meldet kein
 * Animationsende, und `destroyOnHidden` greift erst nach der Bewegung.
 *
 * `fireEvent.animationEnd(...)` reicht nicht: rc-motion hört auf den Namen, den es aus den
 * Stil-Eigenschaften ableitet (`getVendorPrefixedEventName`), und jsdoms `CSSStyleDeclaration`
 * kennt `WebkitAnimation`, nicht `animation` — hier heißt das Ereignis „webkitAnimationEnd". Beide
 * Namen zu schicken hält den Helfer über einen jsdom-Wechsel heil.
 */
/** Wählt im Erfassungsdialog eine Spezies; eine Vorgabe gibt es nicht (LLH-1765). */
async function waehleSpezies(dialog: HTMLElement, wort: string) {
  await userEvent.click(within(dialog).getByRole('combobox', { name: 'Spezies' }));
  const option = (await screen.findAllByText(wort)).find((el) =>
    el.closest('.ant-select-item-option'),
  );
  expect(option).toBeTruthy();
  await userEvent.click(option!);
}

async function warteBisDialogWeg(timeout?: number) {
  await waitFor(
    () => {
      const modal = document.querySelector<HTMLElement>('.ant-modal');
      if (modal) {
        fireEvent.animationEnd(modal);
        modal.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }));
      }
      // Am Feld gemessen, nicht an der Dialogrolle: `destroyOnHidden` ist die Zusicherung, dass ein
      // geschlossener Dialog keine Felder stehen lässt.
      expect(
        screen.queryByRole('textbox', { name: 'Rufname', hidden: true }),
      ).not.toBeInTheDocument();
    },
    timeout != null ? { timeout } : undefined,
  );
}

/** Macht den Query-String sichtbar — der Beleg, dass `?neu=1` verbraucht wurde. */
function SuchAnzeige() {
  return <span data-testid="suche">{useLocation().search}</span>;
}

function render(
  einsatzObj: typeof einsatzAktiv,
  tiere: Tier[],
  route = '/einsaetze/1/tiere',
  isHandyRahmen = false,
) {
  const Rahmen = isHandyRahmen ? HandyRahmen : Fragment;
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzObj)),
    http.get('/api/incidents/1/animals', () => HttpResponse.json(tiere)),
  );
  return renderMitProviders(
    <Rahmen>
      <Routes>
        <Route path="/einsaetze/:id/tiere" element={<TierePage />} />
        <Route path="/einsaetze/:id/tiere/druck" element={<div>DRUCK-SEITE</div>} />
        <Route path="/einsaetze/:id/tiere/:tierId" element={<div>DETAIL-SEITE</div>} />
        <Route path="/einsaetze/:id/personen" element={<div>Personen-Modul</div>} />
      </Routes>
      <SuchAnzeige />
    </Rahmen>,
    { route },
  );
}

function EinsatzWechsel() {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/einsaetze/2/tiere')}>Zu Einsatz B</button>;
}

describe('TierePage', () => {
  it('zeigt aktive Tiere mit T-Nummer und Status', async () => {
    render(einsatzAktiv, [tierBasis, tierVermisst]);
    expect(await screen.findByText('T-001')).toBeInTheDocument();
    expect(screen.getByText('Rex')).toBeInTheDocument();
    // vermisste Katze ist in der Default-Sicht „Aktiv" nicht sichtbar:
    expect(screen.queryByText('T-002')).not.toBeInTheDocument();
  });

  it('zeigt den Verbleib abgeschlossener Tiere ohne Klick in der Liste (LLH-1092)', async () => {
    render(einsatzAktiv, [
      {
        ...tierBasis,
        status: 'abgeschlossen',
        abschluss_grund: 'uebergabe_tierarzt',
        abschluss_ziel: 'Dr. Müller',
      },
    ]);
    await userEvent.click(await screen.findByRole('radio', { name: 'Abgeschlossen' }));
    expect(await screen.findByRole('columnheader', { name: 'Verbleib' })).toBeInTheDocument();
    expect(screen.getByText('an Tierarzt übergeben: Dr. Müller')).toBeInTheDocument();
  });

  it('filtert per Tab auf Vermisst', async () => {
    render(einsatzAktiv, [tierBasis, tierVermisst]);
    await screen.findByText('T-001');
    await userEvent.click(screen.getByRole('radio', { name: 'Vermisst' }));
    expect(await screen.findByText('T-002')).toBeInTheDocument();
    expect(screen.getByText('Mimi')).toBeInTheDocument();
  });

  it('nimmt den Suchbegriff nicht in den nächsten Reiter mit', async () => {
    /**
     * Vier Reiter auf einer `Datensicht` — bei konstantem `key` reichte React dieselbe Instanz
     * weiter, und `suchbegriff` lebt in der Sicht: der Begriff aus „Vermisst" filterte die Menge
     * von „Alle".
     *
     * Drei Schritte: Schritt 1 zeigt, dass der Begriff wirkt (sonst bliebe „das Feld ist leer" auch
     * ohne filternde Suche grün); Schritt 3 prüft die fremde Menge.
     *
     * Die Fixturen liegen quer: `suchText` greift auf Reg.-Nr., Rufname, Rasse und Halter zu. Träfe
     * der Begriff die Zielzeile über eines dieser Felder, stünde sie da, weil sie passt, nicht weil
     * das Feld geleert wurde. „Mimi" trifft genau eine Zeile, und alle tragen eine eigene Rasse.
     */
    const mimi: Tier = {
      ...tierBasis,
      id: 70,
      registrier_nr: 4,
      status: 'vermisst',
      spezies: 'katze',
      rufname: 'Mimi',
      rasse_beschreibung: 'Perser',
    };
    const bello: Tier = {
      ...tierBasis,
      id: 71,
      registrier_nr: 5,
      status: 'vermisst',
      rufname: 'Bello',
      rasse_beschreibung: 'Dackel',
    };
    const rex: Tier = {
      ...tierBasis,
      id: 72,
      registrier_nr: 6,
      status: 'aktiv',
      rufname: 'Rex',
      rasse_beschreibung: 'Schäferhund',
    };
    render(einsatzAktiv, [mimi, bello, rex]);
    await userEvent.click(await screen.findByRole('radio', { name: 'Vermisst' }));
    expect(await screen.findByText('Bello')).toBeInTheDocument();

    // 1. Die Suche wirkt überhaupt: die nicht passende Zeile fällt heraus.
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Suche in Tiere im Einsatz' }),
      'Mimi',
    );
    await waitFor(() => expect(screen.queryByText('Bello')).not.toBeInTheDocument());
    expect(screen.getByText('Mimi')).toBeInTheDocument();

    // 2. + 3. Reiterwechsel: die fremde Zeile steht ungefiltert da, das Feld ist leer.
    await userEvent.click(screen.getByRole('radio', { name: 'Alle' }));
    expect(await screen.findByText('Rex')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Suche in Tiere im Einsatz' })).toHaveValue('');
  });

  it('filtert nach Spezies im Spaltenkopf (LLH-1096)', async () => {
    render(einsatzAktiv, [
      tierBasis,
      { ...tierBasis, id: 12, registrier_nr: 3, spezies: 'katze', rufname: 'Felix' },
    ]);
    await screen.findByText('Rex');
    // Kein Auswahlfeld neben den Reitern mehr: die Spezies sitzt im Kopf der Spalte.
    expect(screen.queryByRole('combobox', { name: 'Spezies' })).toBeNull();
    await kopfFilterWaehlen('Spezies', ['Katze (1)']);
    expect(await screen.findByText('Felix')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Rex')).not.toBeInTheDocument());
  });

  it('am Handy steht die Spezies als Auswahlfeld über der Liste, der Status nicht (LLH-1096)', async () => {
    setzeViewportBreite(390);
    render(einsatzAktiv, [tierBasis]);
    await screen.findByText('Rex');
    expect(screen.getByRole('combobox', { name: 'Spezies' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull();
  });

  /**
   * Der Kopf kommt aus `EinsatzSeite`, wie in `PersonenPage.test.tsx`. Die zweite Zeile ist die
   * tragende: „level 1 da" allein wäre auch mit Handbau daneben grün.
   */
  it('trägt den gemeinsamen Modulkopf statt einer handgebauten Titelzeile', async () => {
    render(einsatzAktiv, []);
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { level: 1, name: /Tiere/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Einsätze' })).toBeInTheDocument();
  });

  it('Einsatzleitung sieht Anlege-Buttons', async () => {
    render(einsatzAktiv, []);
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    await screen.findByRole('heading', { name: /Tiere/ });
    expect(screen.getByRole('button', { name: 'Tier erfassen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vermisst melden' })).toBeInTheDocument();
  });

  /**
   * CSV-Export (LFH-728). Der Endpunkt verlangt nur Lesezugriff auf das Modul — dasselbe Recht
   * wie die Liste. Der Knopf steht deshalb auch für Beobachter und im abgeschlossenen Einsatz.
   */
  describe('CSV-Export', () => {
    afterEach(() => {
      onlineManager.setOnline(true);
      vi.restoreAllMocks();
    });

    it('lädt den Export und speichert ihn unter einem Dateinamen mit Einsatz', async () => {
      const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
      server.use(
        http.get(
          '/api/incidents/1/animals/export',
          () => new HttpResponse('registrier_nr;status\nT-001;"aktiv"\n'),
        ),
      );
      render(einsatzAktiv, [tierBasis]);
      await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }));

      await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
      const [datei, name] = speichern.mock.calls[0];
      expect(await (datei as Blob).text()).toContain('T-001');
      expect(name).toMatch(/^tiere-einsatz-1-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/);
    });

    it('steht auch für Beobachter im Kopf', async () => {
      render(einsatzBeobachter, [tierBasis]);
      await screen.findByText('T-001');
      const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(kopf).not.toBeNull();
      expect(within(kopf!).getByRole('button', { name: 'CSV exportieren' })).toBeInTheDocument();
    });

    it('zeigt einen Fehler an der Seite, nicht im Toast, und speichert nichts', async () => {
      const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
      server.use(
        http.get('/api/incidents/1/animals/export', () =>
          HttpResponse.json({ error: 'Kein Zugriff auf das Modul Tiere' }, { status: 403 }),
        ),
      );
      render(einsatzAktiv, [tierBasis]);
      await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }));

      const meldung = await screen.findByText('Kein Zugriff auf das Modul Tiere');
      expect(meldung.closest('.ant-message')).toBeNull();
      expect(meldung.closest('.ant-alert')).not.toBeNull();
      expect(screen.getByText('Export fehlgeschlagen')).toBeInTheDocument();
      expect(speichern).not.toHaveBeenCalled();
    });

    it('räumt den Fehler beim nächsten Versuch', async () => {
      vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
      let anfragen = 0;
      server.use(
        http.get('/api/incidents/1/animals/export', () => {
          anfragen += 1;
          return anfragen === 1
            ? HttpResponse.json({ error: 'Serverfehler beim Export' }, { status: 500 })
            : new HttpResponse('registrier_nr\n');
        }),
      );
      render(einsatzAktiv, [tierBasis]);
      const knopf = await screen.findByRole('button', { name: 'CSV exportieren' });
      await userEvent.click(knopf);
      await screen.findByText('Serverfehler beim Export');

      await userEvent.click(knopf);
      await waitFor(() =>
        expect(screen.queryByText('Serverfehler beim Export')).not.toBeInTheDocument(),
      );
    });

    it('scheitert ohne Netz sofort an der Seite, statt still zu pausieren', async () => {
      const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
      server.use(http.get('/api/incidents/1/animals/export', () => HttpResponse.error()));
      render(einsatzAktiv, [tierBasis]);
      const knopf = await screen.findByRole('button', { name: 'CSV exportieren' });
      onlineManager.setOnline(false);
      await userEvent.click(knopf);

      expect(await screen.findByText(new NetzFehler().message)).toBeInTheDocument();
      expect(knopf).not.toHaveClass('ant-btn-loading');
      // Kein Nachlauf, wenn das Netz zurückkommt.
      onlineManager.setOnline(true);
      await act(async () => {});
      expect(speichern).not.toHaveBeenCalled();
    });

    it('zeigt einen laufenden Export aus Einsatz A nicht als Ladezustand in B', async () => {
      server.use(
        http.get('/api/incidents/1/animals/export', () => new Promise<Response>(() => {})),
        http.get('/api/incidents/2', () => HttpResponse.json({ ...einsatzAktiv, id: 2 })),
        http.get('/api/incidents/2/animals', () => HttpResponse.json([])),
        meHandler(nutzer),
        http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
        http.get('/api/incidents/1/animals', () => HttpResponse.json([tierBasis])),
      );
      renderMitProviders(
        <>
          <Routes>
            <Route path="/einsaetze/:id/tiere" element={<TierePage />} />
          </Routes>
          <EinsatzWechsel />
        </>,
        { route: '/einsaetze/1/tiere' },
      );
      await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /CSV exportieren/ })).toHaveClass(
          'ant-btn-loading',
        ),
      );

      await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
      await screen.findByText('Noch kein Tier erfasst');
      expect(screen.getByRole('button', { name: /CSV exportieren/ })).not.toHaveClass(
        'ant-btn-loading',
      );
    });

    it('zeigt den Fehler aus Einsatz A nicht über der Liste von Einsatz B', async () => {
      server.use(
        http.get('/api/incidents/1/animals/export', () =>
          HttpResponse.json({ error: 'Export A gescheitert' }, { status: 500 }),
        ),
        http.get('/api/incidents/2', () => HttpResponse.json({ ...einsatzAktiv, id: 2 })),
        http.get('/api/incidents/2/animals', () => HttpResponse.json([])),
      );
      server.use(
        meHandler(nutzer),
        http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
        http.get('/api/incidents/1/animals', () => HttpResponse.json([tierBasis])),
      );
      renderMitProviders(
        <>
          <Routes>
            <Route path="/einsaetze/:id/tiere" element={<TierePage />} />
          </Routes>
          <EinsatzWechsel />
        </>,
        { route: '/einsaetze/1/tiere' },
      );
      await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }));
      await screen.findByText('Export A gescheitert');

      await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
      await screen.findByText('Noch kein Tier erfasst');
      expect(screen.queryByText('Export A gescheitert')).not.toBeInTheDocument();
    });
  });

  // LLH-1675: Am Spiegel fehlten die Knöpfe ohne Grund auf der Seite.
  it('am Spiegel nennt die Seite die führende Instanz', async () => {
    render(
      einsatzFixture({
        spiegel: {
          gegenstelle: 'ELW 1',
          beendet: false,
          antraege_ausstehend: 0,
          antraege_abgelehnt: 0,
          bruchstelle: 0,
        },
      }),
      [tierBasis],
    );
    await screen.findByText('T-001');
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')?.textContent).toBe(
      'Nur Ansicht Spiegel von ELW 1',
    );
    expect(screen.queryByRole('button', { name: 'Tier erfassen' })).not.toBeInTheDocument();
  });

  it('Beobachter sieht keine Schreibaktionen', async () => {
    render(einsatzBeobachter, [tierBasis]);
    await screen.findByText('T-001');
    expect(screen.queryByRole('button', { name: 'Tier erfassen' })).not.toBeInTheDocument();
  });

  /**
   * Schnellaktion der Sprungpalette (LFH-506). Als Paar: ohne den Parameter bleibt die Maske zu —
   * sonst belegte die Positivaussage auch eine Seite, die die Maske immer öffnet.
   */
  it('?neu=1 öffnet „Tier erfassen" und räumt den Parameter', async () => {
    render(einsatzAktiv, [], '/einsaetze/1/tiere?neu=1');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Tier erfassen')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
  });

  it('ohne ?neu=1 bleibt die Erfassung zu', async () => {
    render(einsatzAktiv, [tierBasis]);
    await screen.findByText('T-001');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(document.querySelector('.ant-modal')).toBeNull();
  });

  it('?neu=1 öffnet die Erfassung NICHT für Beobachter', async () => {
    render(einsatzBeobachter, [tierBasis], '/einsaetze/1/tiere?neu=1');
    // Synchronisationspunkt ist das Räumen des Parameters — erst danach hat der Effekt entschieden.
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(document.querySelector('.ant-modal')).toBeNull();
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1558): Bis der Router die Räumung committet, steht `?neu=1` noch
   * in der Adresse der Seite (`AdresseSteht`). Kommt das Schreibrecht nach dem Schließen neu an
   * (Einsatz lädt neu), öffnet die Erfassung nicht noch einmal. Die Positivhälfte (Kopfknopf wieder
   * da) steht vor der Negativaussage.
   */
  it('ein hängender Router-Commit öffnet die geschlossene Erfassung nach neuem Recht nicht wieder (LLH-1558)', async () => {
    let einsatz = einsatzAktiv;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
    );
    const { client } = renderMitProviders(
      <AdresseSteht>
        <Routes>
          <Route path="/einsaetze/:id/tiere" element={<TierePage />} />
        </Routes>
      </AdresseSteht>,
      { route: '/einsaetze/1/tiere?neu=1' },
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await warteBisDialogWeg();

    einsatz = einsatzBeobachter;
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Tier erfassen' })).not.toBeInTheDocument(),
    );
    einsatz = einsatzAktiv;
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    expect(await screen.findByRole('button', { name: 'Tier erfassen' })).toBeInTheDocument();
    expect(document.querySelector('.ant-modal')).toBeNull();
  });

  it('ein neuer Link ?neu=1 öffnet die Erfassung wieder (LLH-1558)', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/tiere" element={<TierePage />} />
        </Routes>
        <SuchAnzeige />
        <Link to="/einsaetze/1/tiere?neu=1">neuer-link</Link>
      </>,
      { route: '/einsaetze/1/tiere?neu=1' },
    );
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await warteBisDialogWeg();

    await userEvent.click(screen.getByRole('link', { name: 'neuer-link' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
  });

  it('„Tier erfassen" schickt status=aktiv + spezies', async () => {
    let body: { spezies?: string; status?: string } = {};
    server.use(
      http.post('/api/incidents/1/animals', async ({ request }) => {
        body = (await request.json()) as { spezies?: string; status?: string };
        return HttpResponse.json({ ...tierBasis, id: 99 }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    const dialog = await screen.findByRole('dialog');
    await waehleSpezies(dialog, 'Katze');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body.status).toBe('aktiv'));
    expect(body.spezies).toBe('katze');
  });

  /**
   * LLH-1765: ein leerer Klick legte einen Hund an (Vorgabe „Hund“). Die Spezies hat keine Vorgabe
   * mehr; ohne Wahl hält die Pflichtregel an, und kein Datensatz entsteht.
   */
  it('ohne gewählte Spezies entsteht kein Tier — keine Vorgabe „Hund“ (LLH-1765)', async () => {
    let posts = 0;
    server.use(
      http.post('/api/incidents/1/animals', () => {
        posts += 1;
        return HttpResponse.json({ ...tierBasis, id: 99 }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByTitle('Hund')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    expect(await within(dialog).findByText('Spezies fehlt')).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('Vermisst-Meldung schickt status=vermisst', async () => {
    let body: { status?: string } = {};
    server.use(
      http.post('/api/incidents/1/animals', async ({ request }) => {
        body = (await request.json()) as { status?: string };
        return HttpResponse.json({ ...tierBasis, id: 99, status: 'vermisst' }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Vermisst melden' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Katze');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body.status).toBe('vermisst'));
  });

  it('wechselt nach dem Erfassen in die Antwort-Sicht und hebt das neue Tier hervor', async () => {
    const neu = {
      ...tierBasis,
      id: 99,
      registrier_nr: 9,
      status: 'vermisst' as const,
      rufname: 'Fundtier Neu',
    };
    server.use(
      http.post('/api/incidents/1/animals', () => HttpResponse.json(neu, { status: 201 })),
    );
    const { container, client } = render(einsatzAktiv, []);
    await waitFor(() => expect(client.getQueryState(einsatzKeys.tiere(1))?.status).toBe('success'));
    let veralteteRefetches = 0;
    // Replikations-/Refetch-Lücke: direkt nach dem POST kennt der GET das neue Tier noch nicht. Die
    // Antwortzeile muss trotzdem stehen bleiben.
    server.use(
      http.get('/api/incidents/1/animals', () => {
        veralteteRefetches += 1;
        return HttpResponse.json([]);
      }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Vermisst melden' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(await screen.findByText('T-009')).toBeInTheDocument();
    await waitFor(() => expect(veralteteRefetches).toBeGreaterThan(0));
    expect(screen.getByText('T-009')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Vermisst' })).toHaveAttribute('aria-checked', 'true');
    expect(container.querySelector('[data-row-key="99"]')).toHaveClass('zeile-hervorgehoben');
  });

  it('rendert eine verspätete Antwort aus Einsatz A weder als Overlay noch als Highlight in B', async () => {
    const tierA: Tier = {
      ...tierBasis,
      id: 99,
      registrier_nr: 9,
      status: 'vermisst',
      rufname: 'Tier A',
    };
    const tierB: Tier = {
      ...tierBasis,
      id: 99,
      einsatz_id: 2,
      registrier_nr: 20,
      status: 'aktiv',
      rufname: 'Tier B',
    };
    let postGestartet!: () => void;
    let antwortFreigeben!: () => void;
    const postStart = new Promise<void>((resolve) => {
      postGestartet = resolve;
    });
    const antwortGate = new Promise<void>((resolve) => {
      antwortFreigeben = resolve;
    });
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:einsatzId', ({ params }) => {
        const id = Number(params.einsatzId);
        return HttpResponse.json({ ...einsatzAktiv, id, bezeichnung: `Einsatz ${id}` });
      }),
      http.get('/api/incidents/:einsatzId/animals', ({ params }) =>
        HttpResponse.json(params.einsatzId === '2' ? [tierB] : []),
      ),
      http.post('/api/incidents/1/animals', async () => {
        postGestartet();
        await antwortGate;
        return HttpResponse.json(tierA, { status: 201 });
      }),
    );
    const { container } = renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/tiere"
          element={
            <>
              <EinsatzWechsel />
              <TierePage />
            </>
          }
        />
      </Routes>,
      { route: '/einsaetze/1/tiere' },
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Vermisst melden' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await postStart;
    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    expect(await screen.findByText('Tier B')).toBeInTheDocument();

    await act(async () => {
      antwortFreigeben();
    });
    await waitFor(() => expect(screen.queryByText('Tier A')).not.toBeInTheDocument());
    expect(screen.getByText('Tier B')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Offen' })).toHaveAttribute('aria-checked', 'true');
    expect(container.querySelector('[data-row-key="99"]')).not.toHaveClass('zeile-hervorgehoben');
  });

  /**
   * Tier-Erfassung auf der Erfassungshülle. Geprüft wird die Verdrahtung dieser Seite: das erste
   * Feld bekommt den Fokus, Enter schickt den Wortlaut mit dem aus dem Modus abgeleiteten Status,
   * und der Serienlauf nimmt die zwei Übernahmefelder mit. Die Hülle prüft
   * `components/Erfassung.test.tsx`.
   */
  it('setzt den Fokus beim Öffnen ins erste Feld der Maske', async () => {
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    const dialog = await screen.findByRole('dialog');
    // Im Dialog gesucht: die Seite kann weitere Comboboxen tragen (Sortieren im Kartenzweig).
    await waitFor(() => expect(within(dialog).getByRole('combobox')).toHaveFocus());
  });

  it('Enter im Rufnamen sendet ab — mit dem Status aus dem Modus', async () => {
    let body: { rufname?: string | null; status?: string } = {};
    server.use(
      http.post('/api/incidents/1/animals', async ({ request }) => {
        body = (await request.json()) as { rufname?: string | null; status?: string };
        return HttpResponse.json({ ...tierBasis, id: 99, status: 'vermisst' }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Vermisst melden' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await screen.findByRole('dialog');

    // Kein Klick auf „Erfassen": nur die Enter-Taste im Feld belegt, dass der Absende-Knopf im
    // Formular liegt.
    await userEvent.type(screen.getByRole('textbox', { name: 'Rufname' }), 'Mimi{Enter}');

    await waitFor(() => expect(body.rufname).toBe('Mimi'));
    // Die Ableitung aus dem Modus bleibt.
    expect(body.status).toBe('vermisst');
    // Einzel-Erfassen schließt — über `onFertig`.
    await warteBisDialogWeg();
  });

  it('„Speichern und nächste" hält den Dialog offen und nimmt Spezies und Fundort mit', async () => {
    type Wortlaut = {
      spezies?: string;
      status?: string;
      antreff_ort?: string | null;
      rufname?: string | null;
    };
    const wortlaute: Wortlaut[] = [];
    server.use(
      http.post('/api/incidents/1/animals', async ({ request }) => {
        wortlaute.push((await request.json()) as Wortlaut);
        return HttpResponse.json({ ...tierBasis, id: 99 }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    const dialog = await screen.findByRole('dialog');

    // Der Schalter steht per Vorgabe aus — ohne ihn gäbe es keine Übernahme.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Werte behalten' }));
    // Ohne Vorgabe (LLH-1765) stünde die Spezies nach dem Zurücksetzen leer; nur die Übernahme
    // hält sie.
    await waehleSpezies(dialog, 'Katze');
    await userEvent.type(screen.getByLabelText('Fundort'), 'Sammelstelle Nord');
    await userEvent.type(screen.getByRole('textbox', { name: 'Rufname' }), 'Rex');

    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(wortlaute).toHaveLength(1));
    await waitFor(() =>
      expect(sessionStorage.getItem('lfh:erfassung:1:tier:antreff_ort')).toBe('Sammelstelle Nord'),
    );

    /**
     * Der Dialog bleibt stehen — und die Gegenprobe steckt im Anstoß. `getByRole('dialog')` allein
     * unterschiede die Fälle nicht: ein sich schließender antd-Dialog steht in jsdom genauso im
     * Baum, weil die Schließbewegung ohne Anstoß nie endet. Auch der Zähler trennt nicht: die Hülle
     * zählt hoch, bevor sie sich für einen Weg entscheidet.
     *
     * Derselbe Helfer, der den Einzel-Weg beim Verschwinden beobachtet, läuft hier in seine
     * Wartezeit — die Bewegung, die er beenden könnte, gibt es nicht.
     */
    await expect(warteBisDialogWeg(400)).rejects.toThrow();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Rufname' })).toBeInTheDocument();
    expect(await screen.findByText('Erfasst: 1')).toBeInTheDocument();
    // Einzelfeld geleert, Wiederholfelder stehen.
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Rufname' })).toHaveValue(''));
    expect(screen.getByLabelText('Fundort')).toHaveValue('Sammelstelle Nord');

    // Zweiter Satz: die Übernahme steht auch im Wortlaut, nicht bloß im Feld.
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(wortlaute).toHaveLength(2));
    expect(wortlaute[1].spezies).toBe('katze');
    expect(wortlaute[1].antreff_ort).toBe('Sammelstelle Nord');
    expect(wortlaute[1].status).toBe('aktiv');
    // Das Einzelfeld ist nicht mitgewandert — sonst stünde der vorige Satz zweimal in der Liste.
    expect(wortlaute[1].rufname ?? '').toBe('');
  });

  it('Fundort als Ortsfeld: eine getippte Koordinate geht als Paar mit und wird gemerkt (LLH-1114)', async () => {
    const rumpfe: Record<string, unknown>[] = [];
    server.use(
      http.get('/api/incidents/1/place-preview', () =>
        HttpResponse.json({ peilung: null, ortsname: null }),
      ),
      http.post('/api/incidents/1/animals', async ({ request }) => {
        rumpfe.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ ...tierBasis, id: 99 }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await userEvent.type(screen.getByRole('textbox', { name: 'Fundort' }), '51.50000, 8.25000');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(rumpfe).toHaveLength(1));
    expect(rumpfe[0]).toMatchObject({
      antreff_ort: '51.50000, 8.25000',
      antreff_lat: 51.5,
      antreff_lon: 8.25,
    });
    await waitFor(() =>
      expect(sessionStorage.getItem('lfh:erfassung:1:tier:antreff_koordinate')).toBe('51.5,8.25'),
    );
  });

  it('merkt einen erfolgreichen Fundort für das Wiederöffnen dieser Tiermaske', async () => {
    let versuche = 0;
    server.use(
      http.post('/api/incidents/1/animals', () => {
        versuche += 1;
        return HttpResponse.json({ ...tierBasis, id: 99 }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await userEvent.type(screen.getByLabelText('Fundort'), 'Tier-Sammelstelle');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(versuche).toBe(1));
    await warteBisDialogWeg();

    await userEvent.click(screen.getByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await waitFor(() => expect(screen.getByLabelText('Fundort')).toHaveValue('Tier-Sammelstelle'));
    expect(screen.getByRole('checkbox', { name: 'Werte behalten' })).not.toBeChecked();
  });

  it('speichert den Fundort bei einem fehlgeschlagenen Tier nicht', async () => {
    let versuche = 0;
    server.use(
      http.post('/api/incidents/1/animals', () => {
        versuche += 1;
        return HttpResponse.json({ error: 'Tier abgelehnt' }, { status: 500 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await userEvent.type(screen.getByLabelText('Fundort'), 'Fehlerort Tier');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(versuche).toBe(1));
    expect(screen.getByLabelText('Fundort')).toHaveValue('Fehlerort Tier');
    expect(sessionStorage.getItem('lfh:erfassung:1:tier:antreff_ort')).toBeNull();
  });

  /**
   * Der Dialog wartet auf die Antwort (LFH-1077, design.md D3): solange erfasst wird, sind Kreuz
   * und Abbrechen gesperrt, sonst hätte eine Ablehnung keinen Ort mehr. Erst der Erfolg schließt
   * und merkt den Fundort.
   */
  it('sperrt das Schließen, solange erfasst wird; erst der Erfolg schließt und merkt den Ort', async () => {
    let postGestartet!: () => void;
    let antwortFreigeben!: () => void;
    const postStart = new Promise<void>((resolve) => {
      postGestartet = resolve;
    });
    const antwortGate = new Promise<void>((resolve) => {
      antwortFreigeben = resolve;
    });
    server.use(
      http.post('/api/incidents/1/animals', async () => {
        postGestartet();
        await antwortGate;
        return HttpResponse.json(
          { ...tierBasis, id: 99, registrier_nr: 99, rufname: 'Warte-Tier' },
          { status: 201 },
        );
      }),
    );
    render(einsatzAktiv, []);

    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await userEvent.type(screen.getByLabelText('Fundort'), 'Wartort Tier');
    await userEvent.type(screen.getByRole('textbox', { name: 'Rufname' }), 'Warte-Tier');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await postStart;
    expect(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    expect(sessionStorage.getItem('lfh:erfassung:1:tier:antreff_ort')).toBeNull();

    await act(async () => {
      antwortFreigeben();
    });
    await warteBisDialogWeg();
    await waitFor(() =>
      expect(sessionStorage.getItem('lfh:erfassung:1:tier:antreff_ort')).toBe('Wartort Tier'),
    );
  });

  it('liest nur den Tierwert des aktuellen Einsatzes und füllt ihn nach Serien-Reset nicht erneut ein', async () => {
    // Gemerkt vom angemeldeten Benutzer: ungebundene Werte verwirft die Anmeldung (LFH-785).
    erfassungsSitzungBinden(nutzer.id);
    sessionStorage.setItem('lfh:erfassung:2:tier:antreff_ort', 'Falscher Einsatz');
    sessionStorage.setItem('lfh:erfassung:1:person:antreff_ort', 'Falsche Maske');
    sessionStorage.setItem('lfh:erfassung:1:tier:antreff_ort', 'Tierlager Nord');
    let versuche = 0;
    server.use(
      http.post('/api/incidents/1/animals', () => {
        versuche += 1;
        return HttpResponse.json({ ...tierBasis, id: 99 }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');

    await waitFor(() => expect(screen.getByLabelText('Fundort')).toHaveValue('Tierlager Nord'));
    expect(screen.getByRole('checkbox', { name: 'Werte behalten' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(versuche).toBe(1));
    expect(screen.getByLabelText('Fundort')).toHaveValue('');
  });

  it('setzt beim Einsatzwechsel alle Tierwerte zurück und lädt nur den B-Sitzungsort', async () => {
    // Gemerkt vom angemeldeten Benutzer: ungebundene Werte verwirft die Anmeldung (LFH-785).
    erfassungsSitzungBinden(nutzer.id);
    sessionStorage.setItem('lfh:erfassung:1:tier:antreff_ort', 'Tierlager A');
    sessionStorage.setItem('lfh:erfassung:2:tier:antreff_ort', 'Tierlager B');
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:einsatzId', ({ params }) => {
        const id = Number(params.einsatzId);
        return HttpResponse.json({ ...einsatzAktiv, id, bezeichnung: `Einsatz ${id}` });
      }),
      http.get('/api/incidents/:einsatzId/animals', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/tiere"
          element={
            <>
              <EinsatzWechsel />
              <TierePage />
            </>
          }
        />
      </Routes>,
      { route: '/einsaetze/1/tiere' },
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    await waitFor(() => expect(screen.getByLabelText('Fundort')).toHaveValue('Tierlager A'));
    const dialogA = screen.getByRole('dialog');
    await userEvent.click(within(dialogA).getByRole('combobox'));
    const katze = (await screen.findAllByText('Katze')).find((el) =>
      el.closest('.ant-select-item-option'),
    );
    expect(katze).toBeTruthy();
    await userEvent.click(katze!);
    await userEvent.type(within(dialogA).getByLabelText('Rufname'), 'Nur Einsatz A');
    await userEvent.type(within(dialogA).getByLabelText('Notiz'), 'Alte Notiz');
    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    await warteBisDialogWeg();
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');

    const dialogB = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(dialogB).getByLabelText('Fundort')).toHaveValue('Tierlager B'),
    );
    expect(within(dialogB).getByTitle('Hund')).toBeInTheDocument();
    expect(within(dialogB).getByLabelText('Rufname')).toHaveValue('');
    expect(within(dialogB).getByLabelText('Notiz')).toHaveValue('');
  });

  it('navigiert beim Klick auf eine Zeile zur Detail-Vollseite', async () => {
    render(einsatzAktiv, [tierBasis]);
    await userEvent.click((await screen.findAllByText('Rex'))[0]);
    // Zeilen-Klick navigiert auf /tiere/:tierId.
    expect(await screen.findByText('DETAIL-SEITE')).toBeInTheDocument();
  });

  it('rendert genau einen Datensatz-Link pro Tierzeile', async () => {
    render(einsatzAktiv, [tierBasis, { ...tierBasis, id: 12, registrier_nr: 3, rufname: 'Bello' }]);

    const links = await screen.findAllByRole('link', { name: /^T-00[13]$/ });
    expect(links).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'T-001' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'T-003' })).toHaveLength(1);
  });

  it('sortiert die Liste selbst, statt die Lieferreihenfolge zu übernehmen', async () => {
    // Aufsteigend geliefert, obwohl das Backend `ORDER BY t.registrier_nr DESC` fährt: nur so
    // beweist die absteigende Folge, dass die Umkehrung im Client passiert.
    const drei = [
      tierBasis,
      { ...tierBasis, id: 21, registrier_nr: 2, rufname: 'Bello' },
      { ...tierBasis, id: 22, registrier_nr: 3, rufname: 'Cleo' },
    ];
    render(einsatzAktiv, drei);
    await waitFor(() => expect(regFolge()).toHaveLength(3));
    expect(regFolge()).toEqual(['T-003', 'T-002', 'T-001']);
  });

  it('zeigt „seit" aus dem Erfassungszeitpunkt und sortiert danach', async () => {
    /**
     * Für Tiere gibt es keine Dringlichkeitssortierung: `TierAnzeige` trägt weder
     * Sichtungskategorie noch -zeitpunkt. „seit" kommt aus `erfasst_at`; `geaendert_at` liefe bei
     * jeder Notiz weiter.
     *
     * Der Klick auf den Spaltenkopf ist die tragende Hälfte: eine Prüfung, die nur Kopf und
     * Zellmuster sieht, bliebe grün, wenn der `sortWert` fehlte oder der Kopf umbenannt würde.
     *
     * Die Zeitstempel liegen absichtlich quer zur Registriernummer (sonst wäre Zeit- von
     * Nummernsortierung nicht zu unterscheiden) und sind verschieden (die Bestandsfixtures teilen
     * `erfasst_at`).
     */
    const drei = [
      { ...tierBasis, id: 30, registrier_nr: 1, rufname: 'Alt', erfasst_at: '2026-05-29 07:00:00' },
      { ...tierBasis, id: 31, registrier_nr: 2, rufname: 'Neu', erfasst_at: '2026-05-29 12:00:00' },
      {
        ...tierBasis,
        id: 32,
        registrier_nr: 3,
        rufname: 'Mitte',
        erfasst_at: '2026-05-29 09:00:00',
      },
    ];
    render(einsatzAktiv, drei);
    await waitFor(() => expect(regFolge()).toHaveLength(3));
    // Muster statt Fixwert: ohne `EinsatzAnzeigeProvider` rendert die Zeit in der Zeitzone des
    // Testrechners.
    const dtg = screen
      .getAllByText(/^\d{6}(jan|feb|mrz|apr|mai|jun|jul|aug|sep|okt|nov|dez)26$/)
      .map((e) => e.textContent);
    expect(dtg).toHaveLength(3);
    // Drei verschiedene Werte: die Fixtures teilen `geaendert_at`, ein `render` auf dem falschen
    // Feld bliebe sonst grün.
    expect(new Set(dtg).size).toBe(3);
    // Vorgabe ist die Nummer, absteigend …
    expect(regFolge()).toEqual(['T-003', 'T-002', 'T-001']);
    // … und ein Klick auf den seit-Kopf ordnet nach Zeit, ältestes zuerst.
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: 'seit' })));
    expect(regFolge()).toEqual(['T-001', 'T-003', 'T-002']);
  });

  it('trägt „seit" auch in den Kartenzweig bei 390 px', async () => {
    /**
     * Unter `md` rendert `Datensicht` den Kartenzweig, und die Zeit kommt dort aus dem
     * `sekundaer`-Tupel — ein fehlender Slot wäre in jeder Tabellenprüfung unsichtbar.
     *
     * Die Breite vor dem Rendern setzen: antds Beobachter ruft seinen Zuhörer beim Abonnieren
     * synchron auf.
     */
    setzeViewportBreite(390);
    const schmal = render(einsatzAktiv, [tierBasis]);
    await screen.findByRole('region', { name: 'Tiere im Einsatz' });
    // Genau ein Zweig im Baum — sonst wäre die Aussage, welcher gilt, wertlos.
    expect(schmal.container.querySelector('.ant-table')).toBeNull();
    // Etikett und Wert: das Etikett ist der zweite Kanal der Karte.
    expect(screen.getByText('seit')).toBeInTheDocument();
    expect(
      screen.getByText(/^\d{6}(jan|feb|mrz|apr|mai|jun|jul|aug|sep|okt|nov|dez)26$/),
    ).toBeInTheDocument();
    // Das Tastaturziel der Zeile ist der Titel-Link, nicht die Kartenfläche.
    expect(screen.getByRole('link', { name: 'T-001' })).toHaveAttribute(
      'href',
      '/einsaetze/1/tiere/10',
    );
  });

  it('zeigt die Halter-R-Nr und „storniert" aus den Join-Feldern', async () => {
    const mitHalter: Tier = {
      ...tierBasis,
      halter_person_id: 5,
      halter_registrier_nr: 7,
      halter_storniert_at: '2026-05-29 11:00:00',
    };
    render(einsatzAktiv, [mitHalter]);
    expect(await screen.findByText(/Halter \(storniert\): R-007/)).toBeInTheDocument();
  });

  /**
   * Partnerpaar: die negative Hälfte allein wäre auch grün, wenn der Leertext bloß umformuliert
   * wäre; erst der Fall darunter mit gleichem Literal macht daraus eine Aussage über die
   * Zustandsweiche.
   */
  it('zeigt bei gescheitertem Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/animals', () => new HttpResponse(null, { status: 500 })),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/tiere" element={<TierePage />} />
      </Routes>,
      { route: '/einsaetze/1/tiere' },
    );

    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.getByText('Tiere konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Keine Tiere in dieser Sicht')).not.toBeInTheDocument();
    expect(screen.queryByText('Noch kein Tier erfasst')).not.toBeInTheDocument();
  });

  it('zeigt bei leerer Menge die Startfläche und KEINEN Fehler', async () => {
    render(einsatzAktiv, []);

    expect(await screen.findByText('Noch kein Tier erfasst')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Kaltstart ohne Netz: Ladefehler statt „Keine Tiere in dieser Sicht“', async () => {
      setzeOnline(false);
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, die Tiere nicht.
      const client = neuerQueryClient();
      client.setQueryData(einsatzKeys.einsatz(1), einsatzAktiv);
      server.use(meHandler(nutzer));
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/tiere" element={<TierePage />} />
        </Routes>,
        { route: '/einsaetze/1/tiere', client },
      );

      expect(await screen.findByText('Tiere konnten nicht geladen werden')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText('Keine Tiere in dieser Sicht')).toBeNull();
    });
  });

  /**
   * Vorgehaltene leere Liste, dann bricht die Verbindung (LLH-2674): Der letzte Stand ist „keine“,
   * also bleibt die Startfläche stehen, mit Stand, „offline“ und dem Hinweis auf den alten Stand.
   * Vorher meldete die Seite „Tiere konnten nicht geladen werden“.
   */
  it('zeigt eine vorgehaltene leere Liste nach einem Verbindungsfehler als „keine“ mit Stand (LLH-2674)', async () => {
    const { client } = render(einsatzAktiv, []);
    await screen.findByText('Noch kein Tier erfasst');

    // Ohne Netz scheitert jeder Abruf; eine einzige Antwort höbe „offline“ wieder auf.
    server.use(http.all('/api/*', () => HttpResponse.error()));
    await client.refetchQueries({ queryKey: einsatzKeys.tiere(1) });

    // Der Hinweis wird beim Erscheinen einmal neu eingehängt: den stehenden prüfen, nicht den ersten.
    await waitFor(() =>
      expect(screen.getByText(/Aktualisierung fehlgeschlagen/)).toBeInTheDocument(),
    );
    expect(screen.getByText('Noch kein Tier erfasst')).toBeInTheDocument();
    expect(screen.getByText(/^Stand \d{4}.*· offline$/)).toBeInTheDocument();
    expect(screen.queryByText('Tiere konnten nicht geladen werden')).not.toBeInTheDocument();
  });

  /**
   * Veralteter Stand = `isError` mit Zeilen im Zwischenspeicher — nicht `isFetching`, nicht
   * `isStale`. Der Ablauf ist der echte: geglückter Abruf, dann gescheiterte Aktualisierung; ein
   * vorbefüllter Cache ließe offen, ob TanStack nach einem Hintergrund-Fehlschlag auf `error`
   * stellt.
   */
  it('meldet den veralteten Stand, wenn die Aktualisierung mit Zeilen im Cache scheitert', async () => {
    const { client } = render(einsatzAktiv, [tierBasis]);
    await screen.findByText('T-001');

    server.use(http.get('/api/incidents/1/animals', () => new HttpResponse(null, { status: 500 })));
    await client.refetchQueries({ queryKey: einsatzKeys.tiere(1) });

    expect(await screen.findByText(/Aktualisierung fehlgeschlagen/)).toBeInTheDocument();
    // Die Zeilen aus dem Zwischenspeicher bleiben stehen — der Fehler verdrängt sie nicht.
    expect(screen.getByText('T-001')).toBeInTheDocument();
    expect(screen.queryByText('Tiere konnten nicht geladen werden')).not.toBeInTheDocument();
  });
});

/**
 * Feldbudget der Tiere-Erfassung (LFH-963, design.md D7; `frontend/AGENTS.md`, Feldbudget): in
 * beiden Modi GENAU drei sichtbare Felder (Spezies, Rufname, Fundort) — eine Obergrenze deckte
 * eine Zählung, die ein Feld verliert. Der Rest liegt mit `forceRender` eingeklappt IM Baum, die
 * Gegenprobe „Aufklappen → Zahl steigt" belegt, dass die Zählung Verstecktes nicht mitnimmt.
 */
describe('TierePage — Feldbudget der Erfassung (LFH-963)', () => {
  function sichtbareFelder(dialog: HTMLElement): number {
    const rollen = ['textbox', 'spinbutton', 'combobox', 'checkbox', 'radio', 'switch'] as const;
    const felder = new Set<Element>();
    for (const rolle of rollen) {
      for (const el of within(dialog).queryAllByRole(rolle)) {
        const item = el.closest('.ant-form-item');
        if (item) felder.add(item);
      }
    }
    return felder.size;
  }

  async function oeffne(knopf: 'Tier erfassen' | 'Vermisst melden'): Promise<HTMLElement> {
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: knopf }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(knopf)).toBeInTheDocument();
    return dialog;
  }

  it.each(['Tier erfassen', 'Vermisst melden'] as const)(
    '„%s" zeigt Spezies, Rufname und Fundort — sonst nichts',
    async (knopf) => {
      const dialog = await oeffne(knopf);
      expect(sichtbareFelder(dialog)).toBe(3);
      // Außerhalb des Collapse, das Pflichtfeld zuerst. Gemessen am Ort, nicht an `toBeVisible`:
      // der Dialog steht in jsdom in seiner Einblendbewegung (Deckkraft 0).
      const spezies = within(dialog).getByRole('combobox', { name: 'Spezies' });
      for (const feld of [
        spezies,
        within(dialog).getByLabelText('Rufname'),
        within(dialog).getByLabelText('Fundort'),
      ]) {
        expect(feld.closest('.ant-collapse')).toBeNull();
      }
      // Im Baum (forceRender), aber nicht sichtbar.
      expect(within(dialog).getByLabelText('Rasse / Beschreibung')).not.toBeVisible();
      expect(within(dialog).getByLabelText('Notiz')).not.toBeVisible();
    },
  );

  it('„Vermisst melden" legt Farbe, Kennzeichnung und Halter-Kontakt unter „Weitere Angaben"', async () => {
    const dialog = await oeffne('Vermisst melden');
    for (const name of ['Farbe / Erscheinung', 'Kennzeichnung', 'Halter-Kontakt']) {
      expect(within(dialog).getByLabelText(name)).not.toBeVisible();
    }
  });

  it.each([
    ['Tier erfassen', 2],
    ['Vermisst melden', 5],
  ] as const)('Aufklappen in „%s" macht %i Felder mehr sichtbar', async (knopf, mehr) => {
    const dialog = await oeffne(knopf);
    const vorher = sichtbareFelder(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    await waitFor(() => expect(sichtbareFelder(dialog)).toBe(vorher + mehr));
  });

  it('nimmt eingeklappte Angaben mit ins Anlegen', async () => {
    let body: { rasse_beschreibung?: string | null } = {};
    server.use(
      http.post('/api/incidents/1/animals', async ({ request }) => {
        body = (await request.json()) as { rasse_beschreibung?: string | null };
        return HttpResponse.json({ ...tierBasis, id: 99 }, { status: 201 });
      }),
    );
    const dialog = await oeffne('Tier erfassen');
    await waehleSpezies(dialog, 'Hund');
    await userEvent.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    await userEvent.type(within(dialog).getByLabelText('Rasse / Beschreibung'), 'Haflinger');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body.rasse_beschreibung).toBe('Haflinger'));
  });
});

/** Einstieg in den Druck (LFH-727, design.md D7): sekundär im Kopf, mit der aktiven Sicht. */
describe('TierePage — Einstieg in den Druck (LFH-727)', () => {
  async function druckLink(): Promise<HTMLElement> {
    const kopf = await waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(k).not.toBeNull();
      return k!;
    });
    return within(kopf).findByRole('link', { name: 'Druckansicht' });
  }

  it('nimmt die Vorgabe-Sicht „aktiv“ ausdrücklich mit', async () => {
    render(einsatzAktiv, [tierBasis, tierVermisst]);
    await screen.findByText('T-001');
    const link = await druckLink();
    expect(link).toHaveAttribute('href', '/einsaetze/1/tiere/druck?sicht=aktiv');
    expect(link).not.toHaveClass('ant-btn-primary');
  });

  it('nimmt Sicht und Spezies (aus dem Kopffilter) nach einem Wechsel mit', async () => {
    render(einsatzAktiv, [tierBasis, tierVermisst]);
    await screen.findByText('T-001');
    await userEvent.click(screen.getByRole('radio', { name: 'Vermisst' }));
    await kopfFilterWaehlen('Spezies', [/^Katze/]);
    await waitFor(async () =>
      expect(await druckLink()).toHaveAttribute(
        'href',
        '/einsaetze/1/tiere/druck?sicht=vermisst&spezies=katze',
      ),
    );
  });

  it('steht auch für Beobachter ohne Schreibrecht da', async () => {
    render(einsatzBeobachter, [tierBasis]);
    await screen.findByText('T-001');
    expect(await druckLink()).toBeInTheDocument();
  });
  /**
   * Handschirm (LFH-963, Entscheidung 8): Erfassung und „Vermisst melden" bleiben sichtbar, Drucken
   * und CSV stehen nur im Menü „Weitere". Die Gegenprobe ab `md` sind die Tests oben (Link im Kopf).
   */
  it('bündelt Drucken und CSV unter 768 px hinter „Weitere"', async () => {
    setzeViewportBreite(390);
    render(einsatzAktiv, [tierBasis]);
    await screen.findByRole('link', { name: 'T-001' });
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf).getByRole('button', { name: 'Tier erfassen' })).toHaveClass(
      'ant-btn-primary',
    );
    expect(within(kopf).getByRole('button', { name: 'Vermisst melden' })).toBeInTheDocument();
    expect(within(kopf).queryByText('Druckansicht')).not.toBeInTheDocument();
    expect(within(kopf).queryByText('CSV exportieren')).not.toBeInTheDocument();
    await userEvent.click(
      within(kopf).getByRole('button', { name: 'Weitere Aktionen zu den Tieren' }),
    );
    const menue = await waitFor(() => {
      const m = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      );
      expect(m).not.toBeNull();
      return m!;
    });
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Druckansicht' }));
    expect(await screen.findByText('DRUCK-SEITE')).toBeInTheDocument();
  });
});

/**
 * Der Grund einer Ablehnung steht im Erfassungsdialog, kein Toast (LFH-1077,
 * `frontend/AGENTS.md`, „Rückwege und Fehler“).
 */
describe('TierePage — Ablehnung im Dialog (LFH-1077)', () => {
  const ablehnen = () => HttpResponse.json({ error: 'Einsatz ist abgeschlossen' }, { status: 409 });

  async function erfasse(rufname: string) {
    await userEvent.click(await screen.findByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Rufname'), rufname);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    return dialog;
  }

  it('nennt den Grund im Dialog, behält den Wortlaut und zeigt keinen Toast', async () => {
    server.use(http.post('/api/incidents/1/animals', ablehnen));
    render(einsatzAktiv, []);
    const dialog = await erfasse('Rex');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Einsatz ist abgeschlossen');
    expect(within(dialog).getByLabelText('Rufname')).toHaveValue('Rex');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('das nächste Absenden räumt den Grund; solange es läuft, ist Abbrechen gesperrt', async () => {
    let erster = true;
    server.use(
      http.post('/api/incidents/1/animals', async () => {
        if (erster) {
          erster = false;
          return ablehnen();
        }
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    render(einsatzAktiv, []);
    const dialog = await erfasse('Rex');
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull());
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  });

  it('zeigt nach Abbrechen und erneutem Öffnen keinen alten Grund', async () => {
    server.use(http.post('/api/incidents/1/animals', ablehnen));
    render(einsatzAktiv, []);
    const dialog = await erfasse('Rex');
    await within(dialog).findByRole('alert');

    // Kein Warten auf das Verschwinden: rc-dialog friert einen schließenden Dialog ein.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();
    await userEvent.click(screen.getByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await findeDialogOhneRueckfrage(), 'Hund');
    const wieder = await findeDialogOhneRueckfrage();
    await waitFor(() => expect(within(wieder).queryByRole('alert')).toBeNull());
  });

  /**
   * Das Anlegen in Einsatz A gehört nicht in den Dialog von B: weder sperrt es dort das
   * Abbrechen, noch steht seine späte Ablehnung darin.
   */
  it('ein laufendes Anlegen aus Einsatz A sperrt in B nichts und meldet dort nichts', async () => {
    let postGestartet!: () => void;
    let antwortFreigeben!: () => void;
    const postStart = new Promise<void>((r) => (postGestartet = r));
    const antwortGate = new Promise<void>((r) => (antwortFreigeben = r));
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:einsatzId', ({ params }) => {
        const id = Number(params.einsatzId);
        return HttpResponse.json({ ...einsatzAktiv, id, bezeichnung: `Einsatz ${id}` });
      }),
      http.get('/api/incidents/:einsatzId/animals', () => HttpResponse.json([])),
      http.post('/api/incidents/1/animals', async () => {
        postGestartet();
        await antwortGate;
        return ablehnen();
      }),
    );
    const { client } = renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/tiere"
          element={
            <>
              <EinsatzWechsel />
              <TierePage />
            </>
          }
        />
      </Routes>,
      { route: '/einsaetze/1/tiere' },
    );
    await erfasse('Rex');
    await postStart;
    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    await screen.findByText('Einsatz 2');

    await userEvent.click(screen.getByRole('button', { name: 'Tier erfassen' }));
    await waehleSpezies(await screen.findByRole('dialog'), 'Hund');
    const dialogB = await screen.findByRole('dialog');
    expect(within(dialogB).getByRole('button', { name: 'Abbrechen' })).toBeEnabled();

    await act(async () => antwortFreigeben());
    // Die Ablehnung aus A ist durch: erst jetzt ist „kein Grund in B“ eine Aussage.
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(within(dialogB).queryByRole('alert')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });
});

/**
 * Sortieren und Filtern im Spaltenkopf (LLH-1096, Rollout des Musters aus LLH-1086): Status und
 * Spezies filtern, jede vergleichbare Spalte sortiert, der Stand steht in der Adresse.
 */
describe('TierePage · Sortieren und Filtern (LLH-1096)', () => {
  const felix: Tier = {
    ...tierBasis,
    id: 12,
    registrier_nr: 3,
    spezies: 'katze',
    rufname: 'Felix',
  };
  const folge = () =>
    [...document.querySelectorAll('tbody tr[data-row-key]')].map((z) =>
      z.getAttribute('data-row-key'),
    );
  const adresse = () => screen.getByTestId('suche').textContent;

  it('Sortieren und Filtern ändern die Menge und die Adresse', async () => {
    setzeViewportBreite(1366);
    render(einsatzAktiv, [tierBasis, felix]);
    await screen.findByText('Felix');

    await kopfFilterWaehlen('Spezies', ['Katze (1)']);
    await waitFor(() => expect(folge()).toEqual(['12']));
    await waitFor(() => expect(adresse()).toBe('?f.spezies=katze'));

    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() => expect(folge()).toHaveLength(2));
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Rufname/ })));
    await waitFor(() => expect(folge()).toEqual(['12', String(tierBasis.id)]));
    await waitFor(() => expect(adresse()).toBe('?sort=rufname%3Aauf'));
  });

  it('eine Adresse mit Filter zeigt dieselbe Liste', async () => {
    setzeViewportBreite(1366);
    render(einsatzAktiv, [tierBasis, felix], '/einsaetze/1/tiere?f.spezies=hund');
    expect(await screen.findByText('Rex')).toBeInTheDocument();
    expect(screen.queryByText('Felix')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Filter Spezies: Hund entfernen' }),
    ).toBeInTheDocument();
  });

  it('der Status filtert im Kopf über die Reiter hinweg', async () => {
    setzeViewportBreite(1366);
    render(einsatzAktiv, [tierBasis, tierVermisst], '/einsaetze/1/tiere?f.status=vermisst');
    await userEvent.click(await screen.findByRole('radio', { name: 'Alle' }));
    expect(await screen.findByText('T-002')).toBeInTheDocument();
    expect(screen.queryByText('T-001')).toBeNull();
  });
});

/** LLH-1826: der Reiter steht in der Adresse und überlebt Weg und Zurück. */
describe('TierePage — Reiter in der Adresse (LLH-1826)', () => {
  it('die Wahl „Vermisst“ steht in der Adresse, die Vorgabe nicht', async () => {
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('radio', { name: 'Vermisst' }));
    await waitFor(() => expect(screen.getByTestId('suche').textContent).toBe('?sicht=vermisst'));
    await userEvent.click(screen.getByRole('radio', { name: 'Offen' }));
    await waitFor(() => expect(screen.getByTestId('suche').textContent).toBe(''));
  });

  it('?sicht=alle zeigt den Reiter „Alle“', async () => {
    render(einsatzAktiv, [], '/einsaetze/1/tiere?sicht=alle');
    expect(await screen.findByRole('radio', { name: 'Alle' })).toBeChecked();
  });
});

/**
 * Startfläche der leeren Gesamtmenge (LLH-2640, Variante A): die zwei Wege des Kopfes; ein leerer
 * Reiter neben vollen bleibt beim Leertext der Sicht.
 */
describe('TierePage · Startfläche der leeren Liste (LLH-2640)', () => {
  it('zeigt die Wege statt Suche, Spaltenköpfen und „0 Tiere“', async () => {
    render(einsatzAktiv, []);
    expect(
      await screen.findByRole('heading', { name: 'Noch kein Tier erfasst' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aufgefundenes Tier erfassen' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Vermisstes Tier melden' })).toBeEnabled();
    expect(screen.queryByRole('columnheader')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText('0 Tiere', { ignore: '[data-lfh="meta-platzhalter"]' })).toBeNull();
  });

  it('„Aufgefundenes Tier erfassen“ öffnet „Tier erfassen“', async () => {
    render(einsatzAktiv, []);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aufgefundenes Tier erfassen' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Tier erfassen' })).toBeInTheDocument();
  });

  it('„Vermisstes Tier melden“ öffnet „Vermisst melden“', async () => {
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Vermisstes Tier melden' }));
    expect(await screen.findByRole('dialog', { name: 'Vermisst melden' })).toBeInTheDocument();
  });

  it('ohne Schreibrecht stehen die Wege gesperrt, der Grund einmal darunter', async () => {
    render({ ...einsatzAktiv, status: 'abgeschlossen' }, []);
    const erfassen = await screen.findByRole('button', { name: 'Aufgefundenes Tier erfassen' });
    expect(erfassen).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Vermisstes Tier melden' })).toBeDisabled();
    expect(document.getElementById(erfassen.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit Tieren keine Startfläche, auch nicht im leeren Reiter', async () => {
    render(einsatzAktiv, [tierBasis]);
    await screen.findAllByText('Rex');
    expect(screen.queryByRole('heading', { name: 'Noch kein Tier erfasst' })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Vermisst' }));
    expect(await screen.findByText('Keine Tiere in dieser Sicht')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Noch kein Tier erfasst' })).toBeNull();
  });
});

describe('TierePage am Handy im neuen Rahmen', () => {
  const FILTER = /^Filter( \(\d+\))?$/;
  const filter = () => screen.getByRole('button', { name: FILTER });
  const status = () => screen.queryByRole('radiogroup', { name: 'Tiere nach Status filtern' });
  beforeEach(() => setzeViewportBreite(390));

  it('stellt den Status hinter die Taste „Filter“ der Liste, die Suche bleibt', async () => {
    render(einsatzAktiv, [tierBasis, tierVermisst], undefined, true);
    expect(await screen.findByText('T-001')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Filter/ })).toHaveLength(1);
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(status()).toBeNull();
    // Die Vorgabe verbirgt das vermisste Tier: Das steht da, zählt aber nicht und lässt sich nicht aufheben.
    const gesetzt = screen.getByRole('group', { name: 'Gesetzte Filter' });
    expect(gesetzt).toHaveTextContent(/^Status: Offen \(1 von 2\)$/);
    expect(within(gesetzt).queryByRole('button')).toBeNull();
    expect(filter()).toHaveAccessibleName('Filter');
  });

  it('nennt die Vorgabe auch über der leeren Liste, und nicht, wenn sie nichts verbirgt', async () => {
    const { unmount } = render(einsatzAktiv, [tierVermisst], undefined, true);
    expect(await screen.findByText('Status: Offen (0 von 1)')).toBeInTheDocument();
    unmount();
    render(einsatzAktiv, [tierBasis], undefined, true);
    expect(await screen.findByText('T-001')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull();
  });

  it('bleibt beim Wechsel offen, behält den Fokus und nennt den Status als Text', async () => {
    render(einsatzAktiv, [tierBasis, tierVermisst], undefined, true);
    await screen.findByText('T-001');
    await userEvent.click(filter());
    await userEvent.click(screen.getByRole('radio', { name: 'Vermisst' }));
    expect(await screen.findByText('Status: Vermisst')).toBeInTheDocument();
    expect(filter()).toHaveAttribute('aria-expanded', 'true');
    expect(filter()).toHaveAccessibleName('Filter (1)');
    expect(screen.getByRole('radio', { name: 'Vermisst' })).toHaveFocus();
    // „Alle“ verbirgt nichts: Text ja, Zahl nein.
    await userEvent.click(screen.getByRole('radio', { name: 'Alle' }));
    expect(await screen.findByText('Status: Alle')).toBeInTheDocument();
    expect(filter()).toHaveAccessibleName('Filter');
    await userEvent.click(screen.getByRole('button', { name: 'Status: Alle aufheben' }));
    expect(screen.queryByText('Status: Alle')).toBeNull();
    expect(filter()).toHaveFocus();
    expect(screen.getByRole('radio', { name: 'Offen' })).toBeChecked();
  });

  it('hebt mit „Alle aufheben“ Status, Spaltenfilter und Suche in einem Zug auf', async () => {
    render(
      einsatzAktiv,
      [tierBasis, tierVermisst],
      '/einsaetze/1/tiere?sicht=vermisst&q=T-0&f.spezies=katze',
      true,
    );
    const gesetzt = await screen.findByRole('group', { name: 'Gesetzte Filter' });
    expect(filter()).toHaveAccessibleName('Filter (2)');
    await userEvent.click(within(gesetzt).getByRole('button', { name: 'Alle aufheben' }));
    await waitFor(() =>
      expect(screen.getByRole('group', { name: 'Gesetzte Filter' })).toHaveTextContent(
        /^Status: Offen \(1 von 2\)$/,
      ),
    );
    expect(filter()).toHaveAccessibleName('Filter');
    expect(filter()).toHaveFocus();
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });
});
