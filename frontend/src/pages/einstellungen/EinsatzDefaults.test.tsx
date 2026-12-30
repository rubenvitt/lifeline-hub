import { QueryClient } from '@tanstack/react-query';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import { ApiError } from '../../api/client';
import EinsatzDefaults from './EinsatzDefaults';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));
vi.mock('../../api/orgEinstellungen', () => ({
  ladeOrgEinstellungen: vi.fn(),
  speichereOrgEinstellungen: vi.fn(),
  ladeOrgModulEinstellungen: vi.fn(),
  setzeOrgModulEinstellung: vi.fn(),
}));

import { useAuth } from '../../auth/AuthContext';
import {
  ladeOrgEinstellungen,
  speichereOrgEinstellungen,
  ladeOrgModulEinstellungen,
  setzeOrgModulEinstellung,
} from '../../api/orgEinstellungen';
import { adminFixture, authWertFixture, benutzerFixture } from '../../test/fixtures';

const VOLL = {
  org_id: 1,
  zeitzone: 'Europe/Berlin',
  zeitdarstellung: 'datum_uhrzeit',
  einheiten: 'imperial',
  koordinatenformat: 'mgrs',
  pzc_liste: 'by-2023-12',
  retention_dauer_tage: 90,
  skelett_dauer_tage: null as number | null,
  nachbereitung_tage: 30 as number | null,
  etb_nummer_praefix: 'EB-',
  meldung_nummer_praefix: 'M-',
  auftrag_nummer_praefix: 'A-',
  einsatz_nummer_praefix: 'WF-',
  meldung_bestaetigung_frist_min: 30,
  auftrag_quittierung_frist_min: 45,
  rueckmeldung_frist_min: 25,
  br_wartezeit_schwelle_min: 90,
  auto_etb_eintraege: 0,
  geocoder_url: 'https://geo.example',
  aufbewahrung_kategorien: [],
  ortung_im_einsatz: false,
  ortung_personen: false,
  ortung_bestaetigt_at: null as string | null,
  vorsichtung_verfahren: 'prior-2018' as string | null,
  trainingsmodus: true,
  geaendert_at: null,
  geaendert_von: null,
};

/**
 * „Speichern“ ist ohne Änderung gesperrt (LLH-1829): eine kleine Änderung am ETB-Präfix, die die
 * Aussage des jeweiligen Tests nicht berührt.
 */
async function aenderePraefixEtb() {
  fireEvent.change(await screen.findByLabelText(/^Präfix ETB/), { target: { value: 'EB2-' } });
}

function alsAdmin() {
  vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
}

describe('EinsatzDefaults', () => {
  beforeEach(() => {
    alsAdmin();
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(speichereOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({} as never);
    vi.mocked(setzeOrgModulEinstellung).mockResolvedValue(undefined as never);
  });

  it('sendet beim Speichern den VOLLEN Payload — Anzeige-Felder bleiben erhalten (Vollersatz)', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    await aenderePraefixEtb();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith({
        // Anzeige-Spalten NICHT genullt (aus geladenen Daten gemerged):
        zeitzone: 'Europe/Berlin',
        zeitdarstellung: 'datum_uhrzeit',
        einheiten: 'imperial',
        koordinatenformat: 'mgrs',
        // Fehlte die PZC-Liste im Merge, leerte dieses Speichern sie (LLH-2549).
        pzc_liste: 'by-2023-12',
        retention_dauer_tage: 90,
        skelett_dauer_tage: null,
        nachbereitung_tage: 30,
        etb_nummer_praefix: 'EB2-',
        meldung_nummer_praefix: 'M-',
        auftrag_nummer_praefix: 'A-',
        einsatz_nummer_praefix: 'WF-',
        meldung_bestaetigung_frist_min: 30,
        auftrag_quittierung_frist_min: 45,
        rueckmeldung_frist_min: 25,
        br_wartezeit_schwelle_min: 90,
        auto_etb_eintraege: false,
        aufbewahrung_kategorien: [],
        ortung_im_einsatz: false,
        ortung_personen: false,
        // Die Vorgabe der Vorsichtung geht mit (LLH-2449), sonst leerte der Vollersatz sie.
        vorsichtung_verfahren: 'prior-2018',
        trainingsmodus: true,
      }),
    );
  });

  it('LLH-1494: leere Nachbereitung geht als null hinaus', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    const feld = await screen.findByLabelText('Nachbereitung (Tage ab Abschluss)');
    expect(feld).toHaveValue('30');
    await userEvent.clear(feld);
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({ nachbereitung_tage: null }),
      ),
    );
  });

  // ---------- LFH-749: Dauer und Rechtsgrundlage je Datenkategorie ----------

  it('Spec „Vorschlag wird nicht eingesetzt“: Dauerfelder leer, je Kategorie Vorschlag mit Quelle', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    for (const name of ['Behandlung', 'Personenauskunft', 'Anhänge']) {
      const feld = await screen.findByLabelText(`Dauer ${name} (Tage)`);
      expect(feld).toHaveValue('');
    }
    expect(screen.getByText(/Vorschlag: 0 Tage — § 46 Abs\. 5 BHKG NRW/)).toBeInTheDocument();
    expect(screen.getByText(/Vorschlag: 3650 Tage — § 630f Abs\. 3 BGB/)).toBeInTheDocument();
    expect(screen.getByText(/Vorschlag: 30 Tage — § 32b Abs\. 3 NKatSG/)).toBeInTheDocument();
  });

  it('Spec „kurze Beschreibung der erfassten Daten“: sichtbar am Feld, nicht im Tooltip', async () => {
    const { container } = renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    const feld = await screen.findByLabelText('Dauer Personenauskunft (Tage)');
    const zeile = feld.closest('.ant-form-item');
    expect(zeile?.textContent).toContain('Umfasst: Herkunftsadresse und Melderkontakt');
    expect(zeile?.querySelector('.ant-form-item-tooltip')).toBeNull();
    // Der Personenstamm folgt den Zwecken der Person (Datenschutz-Zeile am Paneel).
    expect(container.querySelector('[data-lfh="personenstamm"]')?.textContent).toMatch(
      /bis alle Zwecke der Person abgelaufen sind/,
    );
  });

  it('Spec „Dauer länger als Einsatz-Dauer“: Hinweis, dass die Einsatz-Frist zuerst greift', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    const feld = await screen.findByLabelText('Dauer Behandlung (Tage)');
    expect(screen.queryByText(/greift die Einsatz-Frist zuerst/)).not.toBeInTheDocument();
    await userEvent.type(feld, '3650');
    expect(await screen.findByText(/greift die Einsatz-Frist zuerst/)).toBeInTheDocument();
  });

  it('verlangt bei gesetzter Dauer eine Rechtsgrundlage und speichert nichts ohne sie', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    await userEvent.type(await screen.findByLabelText('Dauer Anhänge (Tage)'), '30');
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Rechtsgrundlage fehlt')).toBeInTheDocument();
    expect(speichereOrgEinstellungen).not.toHaveBeenCalled();
  });

  it('schickt Dauer und Rechtsgrundlage je Kategorie mit; leere Kategorien fehlen in der Liste', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    await userEvent.type(await screen.findByLabelText('Dauer Personenauskunft (Tage)'), '0');
    await userEvent.type(
      screen.getByLabelText(/^Rechtsgrundlage Personenauskunft/),
      ' § 46 Abs. 5 BHKG NRW ',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(speichereOrgEinstellungen).toHaveBeenCalled());
    expect(vi.mocked(speichereOrgEinstellungen).mock.calls[0][0].aufbewahrung_kategorien).toEqual([
      { kategorie: 'personenauskunft', dauer_tage: 0, rechtsgrundlage: '§ 46 Abs. 5 BHKG NRW' },
    ]);
  });

  it('belegt die Felder aus den gespeicherten Vorgaben vor', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({
      ...VOLL,
      aufbewahrung_kategorien: [
        { kategorie: 'anhaenge', dauer_tage: 30, rechtsgrundlage: '§ 32b Abs. 3 NKatSG' },
      ],
    } as never);
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    expect(await screen.findByLabelText('Dauer Anhänge (Tage)')).toHaveValue('30');
    expect(screen.getByLabelText('Rechtsgrundlage Anhänge')).toHaveValue('§ 32b Abs. 3 NKatSG');
  });

  describe('Skelett-Frist (LFH-750)', () => {
    const FELD = 'Skelett endgültig löschen nach (Tage ab Abschluss)';

    it('fragt beim erstmaligen Setzen zurück und sendet erst nach der Bestätigung', async () => {
      renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
      await userEvent.type(await screen.findByLabelText(FELD), '3650');
      fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

      const dialog = await screen.findByRole('dialog', { name: 'Skelett-Frist bestätigen?' });
      // Genau EIN Satz zur Folge (LFH-1078): alt → neu, und was unwiderruflich geschieht.
      expect(dialog).toHaveTextContent('unbegrenzt → 3650 Tage ab Abschluss');
      expect(dialog).toHaveTextContent('unwiderruflich');
      expect(dialog).not.toHaveTextContent('Purge');
      expect(speichereOrgEinstellungen).not.toHaveBeenCalled();
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Skelette löschen lassen' }),
      );

      await waitFor(() =>
        expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
          expect.objectContaining({ skelett_dauer_tage: 3650, skelett_dauer_bestaetigt: true }),
        ),
      );
    });

    it('Abbrechen sendet nichts', async () => {
      renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
      await userEvent.type(await screen.findByLabelText(FELD), '3650');
      fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Skelett-Frist bestätigen?');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));

      // antd räumt den Knoten erst am Ende der Zoom-Animation ab, jsdom feuert kein
      // `transitionend` — daher `ant-zoom-leave` (wie `aufbewahrung/FristPaneel.test.tsx`).
      await waitFor(() => expect(dialog).toHaveClass('ant-zoom-leave'));
      expect(speichereOrgEinstellungen).not.toHaveBeenCalled();
    });

    it('Verlängern geht ohne Rückfrage und ohne Bestätigung hinaus', async () => {
      vi.mocked(ladeOrgEinstellungen).mockResolvedValue({
        ...VOLL,
        skelett_dauer_tage: 3650,
      } as never);
      renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
      const feld = await screen.findByLabelText(FELD);
      expect(feld).toHaveValue('3650');
      await userEvent.clear(feld);
      await userEvent.type(feld, '4000');
      fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

      await waitFor(() =>
        expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
          expect.objectContaining({ skelett_dauer_tage: 4000 }),
        ),
      );
      expect(vi.mocked(speichereOrgEinstellungen).mock.calls[0][0]).not.toHaveProperty(
        'skelett_dauer_bestaetigt',
      );
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('invalidiert nach dem Speichern die Rückmeldungen aller Einsätze, sonst nichts (LFH-610)', async () => {
    // `new QueryClient()` statt `neuerQueryClient()`: dessen gcTime 0 räumte die unbeobachteten
    // Einträge beim ersten await weg.
    const client = new QueryClient();
    // Literale Keys, nicht die Factory — sonst prüfte der Test die Factory gegen sich selbst.
    client.setQueryData(['einsatz-meldungen', 7, 'rueckmeldungen'], { frist_min: 60 });
    client.setQueryData(['einsatz-meldungen', 8, 'rueckmeldungen'], { frist_min: 60 });
    client.setQueryData(['einsatz-meldungen', 7, 'intern'], []);
    renderMitProviders(<EinsatzDefaults />, { client, datenRouter: true });

    await aenderePraefixEtb();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(client.getQueryState(['einsatz-meldungen', 7, 'rueckmeldungen'])?.isInvalidated).toBe(
        true,
      ),
    );
    expect(client.getQueryState(['einsatz-meldungen', 8, 'rueckmeldungen'])?.isInvalidated).toBe(
      true,
    );
    expect(client.getQueryState(['einsatz-meldungen', 7, 'intern'])?.isInvalidated).toBe(false);
  });

  it('geleertes Präfix-Feld geht als null raus (nicht "") — trim/leer→null-Semantik', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    const etb = await screen.findByLabelText('Präfix ETB');
    await userEvent.clear(etb);
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({ etb_nummer_praefix: null }),
      ),
    );
  });

  it('LFH-617: das Einsatznummer-Präfix ist editierbar und geht in den PUT', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    const feld = await screen.findByLabelText('Präfix Einsatznummer');
    expect(feld).toHaveValue('WF-');
    expect(feld).toHaveAttribute('placeholder', 'E- (Vorgabe)');
    await userEvent.clear(feld);
    await userEvent.type(feld, 'OV-');
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({ einsatz_nummer_praefix: 'OV-' }),
      ),
    );
  });

  // LFH-1078: eine Zeile Vorschau statt des Satzes „Steht vor Jahr und laufender Nummer … Gilt nur
  // für neu angelegte Einsätze“. „Neue Einsätze“ trägt die Folge: bestehende Nummern bleiben.
  it('zeigt die erste Nummer neuer Einsätze live aus dem Präfix, leer mit der Vorgabe E-', async () => {
    const jahr = new Date().getFullYear();
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    const feld = await screen.findByLabelText('Präfix Einsatznummer');
    expect(screen.getByText(`Neue Einsätze: WF-${jahr}-…`)).toBeInTheDocument();
    await userEvent.clear(feld);
    expect(await screen.findByText(`Neue Einsätze: E-${jahr}-…`)).toBeInTheDocument();
    await userEvent.type(feld, ' OV- ');
    expect(await screen.findByText(`Neue Einsätze: OV-${jahr}-…`)).toBeInTheDocument();
  });

  it('erklärt Felder und Paneele nicht in Sätzen (LFH-1078)', async () => {
    const { container } = renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    await screen.findByLabelText('Präfix Einsatznummer');
    expect(container.textContent).not.toMatch(
      /Leer =|reine Anzeige|sofort gespeichert|Karenz|Jede Dauer|Einstellungen im Einsatz gehen/,
    );
    // Die leeren Felder nennen den Wert, der dann gilt.
    expect(screen.getAllByPlaceholderText('Einsatz-Frist (Vorgabe)')).toHaveLength(3);
    expect(screen.getByPlaceholderText('unbegrenzt (Vorgabe)')).toBeInTheDocument();
  });

  it('invalidiert nach einem Modul-Rollen-Default die Modulfreigaben ALLER Einsätze (LFH-669)', async () => {
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({} as never);
    const client = new QueryClient();
    // Literale Keys, nicht die Factory.
    client.setQueryData(['einsatz-modul-freigaben', 7], {});
    client.setQueryData(['einsatz-modul-freigaben', 8], {});
    client.setQueryData(['einsatz-modul-overrides', 7], {});
    renderMitProviders(<EinsatzDefaults />, { client, datenRouter: true });

    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Benötigte Rolle: ETB' }));
    fireEvent.click(await screen.findByText('System-Admin'));

    await waitFor(() =>
      expect(client.getQueryState(['einsatz-modul-freigaben', 7])?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(['einsatz-modul-freigaben', 8])?.isInvalidated).toBe(true);
    // Die Overrides des Einsatzes ändert eine Org-Vorgabe nicht.
    expect(client.getQueryState(['einsatz-modul-overrides', 7])?.isInvalidated).toBe(false);
  });

  it('invalidiert nach einer Modul-Vorgabe die Vorgaben am Einsatz ALLER Einsätze (LLH-1183)', async () => {
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({} as never);
    const client = new QueryClient();
    // Literale Keys, nicht die Factory.
    client.setQueryData(['einsatz-modul-vorgaben', 7], {});
    client.setQueryData(['einsatz-modul-vorgaben', 8], {});
    renderMitProviders(<EinsatzDefaults />, { client, datenRouter: true });

    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Benötigte Rolle: ETB' }));
    fireEvent.click(await screen.findByText('System-Admin'));

    await waitFor(() =>
      expect(client.getQueryState(['einsatz-modul-vorgaben', 7])?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(['einsatz-modul-vorgaben', 8])?.isInvalidated).toBe(true);
  });

  it('speichert Modul-Rollen-Default sofort per PUT', async () => {
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({
      etb: { benoetigte_rolle: 'fuehrungskraft', sichtbar: true },
    } as never);

    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    const etbSelect = await screen.findByRole('combobox', { name: 'Benötigte Rolle: ETB' });
    fireEvent.mouseDown(etbSelect);
    fireEvent.click(await screen.findByText('System-Admin'));

    await waitFor(() =>
      expect(setzeOrgModulEinstellung).toHaveBeenCalledWith('etb', {
        benoetigte_rolle: 'admin',
        sichtbar: true,
      }),
    );
  });

  it('setzt die Org-Vorgabe „Führung im Einsatz“ als einsatzfuehrung (LFH-1150)', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Benötigte Rolle: ETB' }));
    // Dieselben vier Stufen wie im Einsatz, in derselben Reihenfolge (`ROLLEN_OPTIONEN`).
    await screen.findByText('Führung im Einsatz');
    const optionen = [...document.querySelectorAll('.ant-select-item-option')];
    expect(optionen.map((o) => o.getAttribute('title'))).toEqual([
      'Frei (alle)',
      'Führung im Einsatz',
      'Führungskraft der Organisation',
      'System-Admin',
    ]);
    // Unter jedem Namen steht, wer das Modul öffnet (LLH-1818).
    expect(optionen[1]).toHaveTextContent(
      'alle mit „Zur Führung gehören“, Führungskraft der Organisation, System-Admin',
    );
    fireEvent.click(await screen.findByText('Führung im Einsatz'));

    await waitFor(() =>
      expect(setzeOrgModulEinstellung).toHaveBeenCalledWith('etb', {
        benoetigte_rolle: 'einsatzfuehrung',
        sichtbar: true,
      }),
    );
  });

  it('stapelt die Quittung beim Serienschalten nicht (LFH-478)', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    for (const [i, modul] of ['ETB', 'Chat'].entries()) {
      fireEvent.mouseDown(
        await screen.findByRole('combobox', { name: `Benötigte Rolle: ${modul}` }),
      );
      const optionen = await screen.findAllByText('System-Admin');
      fireEvent.click(optionen[optionen.length - 1]);
      await waitFor(() => expect(setzeOrgModulEinstellung).toHaveBeenCalledTimes(i + 1));
    }

    await waitFor(() => expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(1));
  });

  it('nennt voreingestellte Werte „Vorgabe“ — Titel, Fristen, Rollenspalte, Quittung (LFH-944)', async () => {
    const { container } = renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    expect(await screen.findByRole('heading', { name: 'Einsatz-Vorgaben' })).toBeInTheDocument();
    expect(screen.getByText('Module für alle Einsätze')).toBeInTheDocument();
    expect(screen.getByText('Benötigte Rolle (Vorgabe)')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Vorgabe-Bestätigungsfrist Meldungen (Minuten)'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Vorgabe-Quittierfrist Aufträge (Minuten)')).toBeInTheDocument();
    // Leere Meldungsfrist heißt 5 Minuten (System), leere Auftragsfrist heißt keine Frist.
    expect(screen.getByPlaceholderText('5 (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByLabelText('Vorgabe-Quittierfrist Aufträge (Minuten)')).toHaveAttribute(
      'placeholder',
      'keine Frist (Vorgabe)',
    );
    expect(screen.getByLabelText('Aufbewahrungs-Dauer (Tage)')).toHaveAttribute(
      'placeholder',
      'keine Frist (Vorgabe)',
    );
    expect(screen.getByPlaceholderText('60 (Vorgabe)')).toBeInTheDocument();
    // Was leer gilt, sagt der Platzhalter; kein Satz erklärt das Feld (LFH-1078).
    expect(container.textContent).not.toMatch(/Leer = Vorgabe/);
    const platzhalter = [...container.querySelectorAll('[placeholder]')].map((e) =>
      e.getAttribute('placeholder'),
    );
    expect([container.textContent, ...platzhalter].join(' ')).not.toMatch(/Default|Fallback/);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Benötigte Rolle: ETB' }));
    const optionen = await screen.findAllByText('System-Admin');
    fireEvent.click(optionen[optionen.length - 1]);
    expect(await screen.findByText('Modul-Vorgabe gespeichert')).toBeInTheDocument();
  });

  // ── Sichtbarkeits-Vorgabe (LLH-1179) ──

  it('nennt das Paneel „Module für alle Einsätze“ und sagt, dass es auf laufende Einsätze wirkt', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    const paneel = await screen.findByRole('region', { name: 'Module für alle Einsätze' });
    expect(
      within(paneel).getByText(
        'Wirkt auf alle Einsätze ohne eigene Einstellung, auch auf laufende.',
      ),
    ).toBeInTheDocument();
    expect(within(paneel).getByText('Sichtbar')).toBeInTheDocument();
    expect(screen.queryByText('Rollen-Vorgabe je Modul')).not.toBeInTheDocument();
  });

  it('blendet ein Modul für alle Einsätze aus und schickt die Rolle aus dem Bestand mit', async () => {
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({
      lagebesprechung: { benoetigte_rolle: 'fuehrungskraft', sichtbar: true },
    } as never);
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    const schalter = await screen.findByRole('switch', { name: 'Sichtbar: Lagebesprechung' });
    expect(schalter).toBeChecked();
    fireEvent.click(schalter);

    await waitFor(() =>
      expect(setzeOrgModulEinstellung).toHaveBeenCalledWith('lagebesprechung', {
        benoetigte_rolle: 'fuehrungskraft',
        sichtbar: false,
      }),
    );
    expect(await screen.findByText('Modul-Vorgabe gespeichert')).toBeInTheDocument();
  });

  it('zeigt eine Ausblendung der Organisation und schickt sie beim Rollenwechsel mit', async () => {
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({
      lagebesprechung: { benoetigte_rolle: null, sichtbar: false },
    } as never);
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    expect(
      await screen.findByRole('switch', { name: 'Sichtbar: Lagebesprechung' }),
    ).not.toBeChecked();
    // Ohne Vorgabe ist ein Modul sichtbar.
    expect(screen.getByRole('switch', { name: 'Sichtbar: ETB' })).toBeChecked();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Benötigte Rolle: Lagebesprechung' }));
    const optionen = await screen.findAllByText('System-Admin');
    fireEvent.click(optionen[optionen.length - 1]);

    await waitFor(() =>
      expect(setzeOrgModulEinstellung).toHaveBeenCalledWith('lagebesprechung', {
        benoetigte_rolle: 'admin',
        sichtbar: false,
      }),
    );
  });

  it('sperrt den Sichtbar-Schalter für Führungskräfte und für nicht ausblendbare Module', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    expect(await screen.findByRole('switch', { name: 'Sichtbar: Einsatzdaten' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Sichtbar: Lagebesprechung' })).not.toBeDisabled();
  });

  it('hält die Zeile gesperrt, bis der neue Bestand geladen ist — sonst hebt der nächste Klick die Ausblendung auf', async () => {
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValueOnce({
      lagebesprechung: { benoetigte_rolle: null, sichtbar: true },
    } as never);
    let neuLaden!: (v: unknown) => void;
    vi.mocked(ladeOrgModulEinstellungen).mockReturnValueOnce(
      new Promise((r) => (neuLaden = r)) as never,
    );
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    fireEvent.click(await screen.findByRole('switch', { name: 'Sichtbar: Lagebesprechung' }));
    await waitFor(() => expect(setzeOrgModulEinstellung).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ladeOrgModulEinstellungen).toHaveBeenCalledTimes(2));
    // Der PUT ist durch, der Bestand noch nicht: die Rollenauswahl bleibt gesperrt.
    expect(
      screen.getByRole('combobox', { name: 'Benötigte Rolle: Lagebesprechung' }),
    ).toBeDisabled();

    neuLaden({ lagebesprechung: { benoetigte_rolle: null, sichtbar: false } });
    await waitFor(() =>
      expect(
        screen.getByRole('combobox', { name: 'Benötigte Rolle: Lagebesprechung' }),
      ).not.toBeDisabled(),
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Benötigte Rolle: Lagebesprechung' }));
    const optionen = await screen.findAllByText('System-Admin');
    fireEvent.click(optionen[optionen.length - 1]);
    await waitFor(() =>
      expect(setzeOrgModulEinstellung).toHaveBeenLastCalledWith('lagebesprechung', {
        benoetigte_rolle: 'admin',
        sichtbar: false,
      }),
    );
  });

  it('lässt die Modulliste ohne geladenen Bestand nicht bedienen', async () => {
    vi.mocked(ladeOrgModulEinstellungen).mockRejectedValue(new ApiError(500, 'kaputt'));
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    // Ein Klick schickte sonst einen erfundenen Bestand (sichtbar, frei) als Vollersatz.
    expect(await screen.findByRole('switch', { name: 'Sichtbar: Lagebesprechung' })).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'Benötigte Rolle: Lagebesprechung' }),
    ).toBeDisabled();
  });

  it('deaktiviert nicht-ausblendbare Modul-Selects auch als Admin', async () => {
    // 'einsatzdaten' und 'einsatz-einstellungen' sind NICHT_AUSBLENDBAR — ihr Rollen-Select bleibt
    // gesperrt; ein ausblendbares Modul (ETB) ist editierbar.
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    expect(
      await screen.findByRole('combobox', { name: 'Benötigte Rolle: Einsatzdaten' }),
    ).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Benötigte Rolle: Einstellungen' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Benötigte Rolle: ETB' })).not.toBeDisabled();
  });

  // Der Knopf steht gesperrt da, mit Grund daneben — ein fehlender Knopf ist von „diese Seite kann
  // das nicht" nicht zu unterscheiden.
  it('ist read-only für Nicht-Admins (fuehrungskraft): Speichern-Button gesperrt, Felder disabled', async () => {
    vi.mocked(useAuth).mockReturnValue(
      authWertFixture(benutzerFixture({ id: 2, org_rolle: 'fuehrungskraft', anzeigename: 'FK' })),
    );

    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    await screen.findByText('Aufbewahrung');
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    expect(screen.getByLabelText('Aufbewahrungs-Dauer (Tage)')).toBeDisabled();
    // Die gesperrte Modulzeile nennt ihren Grund selbst, nicht nur der Seitenkopf.
    const zeile = screen
      .getByRole('combobox', { name: 'Benötigte Rolle: ETB' })
      .closest('[data-modul-zeile]') as HTMLElement;
    expect(within(zeile).getByText('nur System-Admin')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Sichtbar: ETB' })).toBeDisabled();
  });
});

/**
 * Persistenter Speicherfehler und erklärte Berechtigung.
 *
 * Warum hier kein Fake-Timer-Vorlauf steht: „nach Vorlauf der Toast-Dauer noch im DOM" ist in
 * dieser Umgebung nicht prüfbar. Nach dem Klick aktivierte Fake-Timer erreichen antds laufenden
 * Message-Timer nicht; mit `shouldAdvanceTime` ab dem Rendern bleibt der Toast beim Vorlauf
 * trotzdem stehen — ein zurückgedrehtes `message.error` bliebe grün. Die Zusicherung tragen deshalb
 * zwei andere Aussagen: die Meldung steht außerhalb von antds Message-Container, und sie
 * verschwindet erst beim nächsten Absenden.
 */
describe('EinsatzDefaults · Speicherfehler und Berechtigung (LFH-345)', () => {
  beforeEach(() => {
    alsAdmin();
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({} as never);
    vi.mocked(setzeOrgModulEinstellung).mockResolvedValue(undefined as never);
  });

  it('meldet den Fehler an der Seite, NICHT als Toast', async () => {
    vi.mocked(speichereOrgEinstellungen).mockRejectedValue(new ApiError(422, 'Startwert zu groß'));
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    await aenderePraefixEtb();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));
    const treffer = await screen.findByText('Startwert zu groß');
    expect(treffer.closest('.ant-message')).toBeNull();
  });

  // Ein Alert, der nie geht, ist so falsch wie einer, der zu früh geht.
  it('raeumt den Fehler beim naechsten Absenden weg', async () => {
    vi.mocked(speichereOrgEinstellungen)
      .mockRejectedValueOnce(new ApiError(422, 'Startwert zu groß'))
      .mockResolvedValue({ ...VOLL } as never);
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    await aenderePraefixEtb();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));
    await screen.findByText('Startwert zu groß');

    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByText('Startwert zu groß')).not.toBeInTheDocument());
  });

  it('erklaert der Fuehrungskraft den Grund UND laesst den Knopf stehen', async () => {
    vi.mocked(speichereOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(useAuth).mockReturnValue(
      authWertFixture(benutzerFixture({ id: 2, org_rolle: 'fuehrungskraft', anzeigename: 'FK' })),
    );

    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    // „Nur Ansicht · Grund“ statt eines Satzes (LFH-1078).
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="rechte-hinweis"]')?.textContent).toBe(
        'Nur Ansicht nur System-Admin',
      ),
    );
    expect(screen.getByText('Nur Ansicht')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  });

  /**
   * Zwei Vorgänge, zwei Orte: der Seitenkopf trägt den Formular-Fehler, die Liste ihren eigenen.
   * Mit `??` verkettet beschriebe der Kopftext sonst einen anderen Vorgang als die rot markierte
   * Zeile.
   */
  it('haelt Formular- und Modulfehler auseinander', async () => {
    vi.mocked(speichereOrgEinstellungen).mockRejectedValue(new ApiError(422, 'Startwert zu groß'));
    vi.mocked(setzeOrgModulEinstellung).mockRejectedValue(new ApiError(409, 'Modul gesperrt'));
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    await aenderePraefixEtb();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));
    await screen.findByText('Startwert zu groß');

    const etb = screen.getByRole('combobox', { name: 'Benötigte Rolle: ETB' });
    fireEvent.mouseDown(etb);
    fireEvent.click(await screen.findByText('System-Admin'));

    // Beide stehen, nebeneinander.
    expect(await screen.findByText('Modul gesperrt')).toBeInTheDocument();
    expect(screen.getByText('Startwert zu groß')).toBeInTheDocument();
  });

  it('schweigt ueber Berechtigungen, wenn welche da sind', async () => {
    vi.mocked(speichereOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    await screen.findByText('Aufbewahrung');
    expect(screen.queryByText('Nur Ansicht')).not.toBeInTheDocument();
  });
});

/**
 * Speicherleiste im Fuß und Verlassen-Guard: der Knopf liegt im `<form>` (im Kopf-Slot könnte er
 * nichts übermitteln), und eine ausgefüllte, ungespeicherte Seite warnt beim Verlassen.
 */
describe('EinsatzDefaults · Speicherleiste und Verlassen-Guard (LFH-346)', () => {
  beforeEach(() => {
    alsAdmin();
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(speichereOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(ladeOrgModulEinstellungen).mockResolvedValue({} as never);
    vi.mocked(setzeOrgModulEinstellung).mockResolvedValue(undefined as never);
  });

  it('traegt den Speichern-Knopf IM Formular, nicht im Kopf-Slot', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    const knopf = await screen.findByRole('button', { name: 'Speichern' });
    // Nur im `<form>` sendet Enter. Geprüft wird die Struktur — ein Tastendruck ist bei
    // `Select`/`InputNumber` kein belastbarer Beleg.
    expect(knopf.closest('form')).not.toBeNull();
    expect(knopf).toHaveAttribute('type', 'submit');
  });

  /**
   * Geprüft wird das Verhalten, kein `addEventListener`-Spy — der hinge an fremdem Code im Baum.
   */
  function beforeUnloadGefeuert(): boolean {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  }

  it('warnt beim Verlassen nur mit ungespeicherter Fassung', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    const feld = await screen.findByLabelText('Präfix ETB');

    // Gegenaussage zuerst: ohne offene Fassung schweigt der Guard.
    expect(beforeUnloadGefeuert()).toBe(false);

    fireEvent.change(feld, { target: { value: 'EB2-' } });
    await waitFor(() => expect(beforeUnloadGefeuert()).toBe(true));
  });

  /**
   * Unterscheidet den eigenen `useState` von `form.isFieldsTouched()`: antd setzt sein Flag beim
   * Speichern nicht zurück, die Seite warnte sonst weiter vor einer Fassung, die es nicht mehr
   * gibt.
   */
  it('schweigt wieder, sobald gespeichert ist', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    const feld = await screen.findByLabelText('Präfix ETB');

    fireEvent.change(feld, { target: { value: 'EB2-' } });
    await waitFor(() => expect(beforeUnloadGefeuert()).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(speichereOrgEinstellungen).toHaveBeenCalled());
    await waitFor(() => expect(beforeUnloadGefeuert()).toBe(false));
  });

  it('gruppiert die Modul-Rollen-Defaults und filtert sie (M48, Durchgriff der Liste)', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });

    // Über Rollen abgefragt: „Einstellungen" ist zugleich Kategorie- und Modul-Label.
    expect(await screen.findByRole('heading', { name: 'Kommunikation' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Modul filtern'), { target: { value: 'chat' } });

    expect(screen.getByRole('combobox', { name: 'Benötigte Rolle: Chat' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Benötigte Rolle: ETB' })).toBeNull();
  });

  // ---------- Helfer-App: Ortung im Einsatz (Spec 2026-11-24-vakwvkpg) ----------

  // Wortlaut bewusst als Literal, nicht aus `ORTUNG_EINWILLIGUNG`: der Test hält den Text fest.
  const EINWILLIGUNG =
    'Ich bestätige, dass für diese Organisation eine Einwilligung der Helfenden bzw. eine Betriebsvereinbarung vorliegt.';

  it('Ortung im Einsatz: erst „Bestätigen“ im Dialog setzt den Schalter, dann ist „Auch Personen orten“ frei', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    expect(await screen.findByRole('heading', { name: 'Ortung' })).toBeInTheDocument();
    const ortung = screen.getByRole('switch', { name: 'Ortung im Einsatz' });
    const personen = screen.getByRole('switch', { name: 'Auch Personen orten' });
    expect(ortung).not.toBeChecked();
    expect(personen).toBeDisabled();

    // Abbrechen lässt den Schalter aus.
    fireEvent.click(ortung);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(EINWILLIGUNG)).toBeInTheDocument();
    // Die DSFA-Vorlage liegt im Repository; der Dialog nennt ihren Pfad.
    expect(within(dialog).getByText('docs/datenschutz/dsfa-vorlage-ortung.md')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(ortung).not.toBeChecked();
    expect(personen).toBeDisabled();

    fireEvent.click(ortung);
    fireEvent.click(await screen.findByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(ortung).toBeChecked());
    expect(personen).not.toBeDisabled();
    fireEvent.click(personen);
    await waitFor(() => expect(personen).toBeChecked());

    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({ ortung_im_einsatz: true, ortung_personen: true }),
      ),
    );
  });

  it('Ortung im Einsatz: Ausschalten fragt nicht und nimmt „Auch Personen orten“ mit', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({
      ...VOLL,
      ortung_im_einsatz: true,
      ortung_personen: true,
      ortung_bestaetigt_at: '2026-11-24 08:00:00',
    } as never);
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    const ortung = await screen.findByRole('switch', { name: 'Ortung im Einsatz' });
    const personen = screen.getByRole('switch', { name: 'Auch Personen orten' });
    expect(ortung).toBeChecked();
    expect(personen).toBeChecked();

    fireEvent.click(ortung);
    await waitFor(() => expect(ortung).not.toBeChecked());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(personen).not.toBeChecked();
    expect(personen).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({ ortung_im_einsatz: false, ortung_personen: false }),
      ),
    );
  });

  it('LLH-2715: Trainingsmodus ausschalten geht mit dem Speichern hinaus', async () => {
    renderMitProviders(<EinsatzDefaults />, { datenRouter: true });
    const schalter = await screen.findByRole('switch', { name: 'Trainingsmodus' });
    expect(schalter).toBeChecked();
    fireEvent.click(schalter);
    await waitFor(() => expect(schalter).not.toBeChecked());
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({ trainingsmodus: false }),
      ),
    );
  });
});
