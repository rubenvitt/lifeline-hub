import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Route, Routes } from 'react-router';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { renderMitProviders } from '../test/utils';
import EinsatzEinstellungenPage from './EinsatzEinstellungenPage';
import EinsatzAllgemein from './einstellungen/EinsatzAllgemein';

/**
 * Layout-Tests der Sektions-Zerlegung. Die fachlichen Tests liegen in den vier Sektionsdateien
 * (`einstellungen/EinsatzAllgemein.test.tsx`, `…Verhalten…`, `…Aufbewahrung…`, `…Module…`); hier
 * bleibt, was das Layout zusichert: Tab-Band, Sektionswechsel, eingefrorener Einsatz.
 */

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ benutzer: { id: 1, system_rolle: 'admin' } }),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));

vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(),
  ladeEinstellungen: vi.fn(),
  speichereEinstellungen: vi.fn(),
}));

import { ladeEinsatz, ladeEinstellungen } from '../api/einsaetze';
import { rechteFuer } from '../test/rechte';

const EINSTELLUNGEN = {
  einsatz_id: 1,
  standard_modul: null,
  basemap_modus: null,
  karten_zoom_start: null,
  fachebenen_sichtbar: null,
  zeitzone: null,
  zeitdarstellung: null,
  einheiten: null,
  koordinatenformat: null,
  etb_nummer_praefix: null,
  etb_nummer_start: null,
  meldung_nummer_praefix: null,
  meldung_nummer_start: null,
  auftrag_nummer_praefix: null,
  auftrag_nummer_start: null,
  meldung_bestaetigung_frist_min: null,
  auftrag_quittierung_frist_min: null,
  auto_etb_eintraege: null,
  etb_nummer_eingefroren: false,
  meldung_nummer_eingefroren: false,
  auftrag_nummer_eingefroren: false,
  retention_dauer_tage: null,
  org_defaults: { org_id: 1 },
  geaendert_at: null,
  geaendert_von: null,
};

/** Rendert das Layout unter einer Sektionsroute; das Kind ist eine Attrappe für den Outlet. */
function rendern(route = '/einsaetze/1/einstellungen/allgemein', isNeuerRahmen = false) {
  const routen = (
    <Routes>
      <Route path="/einsaetze/:id/einstellungen" element={<EinsatzEinstellungenPage />}>
        <Route path="allgemein" element={<div>Sektionsinhalt Allgemein</div>} />
        <Route path="verhalten" element={<div>Sektionsinhalt Verhalten</div>} />
        <Route path="aufbewahrung" element={<div>Sektionsinhalt Aufbewahrung</div>} />
        <Route path="module" element={<div>Sektionsinhalt Module</div>} />
        <Route path="pegel" element={<div>Sektionsinhalt Pegel</div>} />
        <Route path="anzeige" element={<div>Sektionsinhalt Umstände</div>} />
      </Route>
    </Routes>
  );
  return renderMitProviders(
    isNeuerRahmen ? (
      <NeuerRahmenContext value={{ gerippe: () => null, handy: null }}>{routen}</NeuerRahmenContext>
    ) : (
      routen
    ),
    { route },
  );
}

describe('EinsatzEinstellungenPage (Sektions-Layout)', () => {
  beforeEach(() => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as never);
    vi.mocked(ladeEinstellungen).mockResolvedValue(EINSTELLUNGEN as never);
  });

  it('zeigt die fünf Sektionen als Reiter und den Inhalt der aktiven', async () => {
    rendern();

    expect(await screen.findByRole('tab', { name: 'Allgemein' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Verhalten & Automatik' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Aufbewahrung' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Module' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Pegel' })).toBeInTheDocument();
    expect(screen.getByText('Sektionsinhalt Allgemein')).toBeInTheDocument();
  });

  it('markiert die Sektion aus der URL, nicht einen eigenen Nav-Zustand', async () => {
    // Der aktive Reiter folgt dem Pfad — sonst zeigte ein Deeplink auf „Module" das Band mit
    // „Allgemein" markiert.
    rendern('/einsaetze/1/einstellungen/aufbewahrung');

    expect(
      await screen.findByRole('tab', { name: 'Aufbewahrung', selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sektionsinhalt Aufbewahrung')).toBeInTheDocument();
  });

  it('navigiert beim Reiterklick auf die Sektions-Route', async () => {
    rendern();

    fireEvent.click(await screen.findByRole('tab', { name: 'Module' }));

    await waitFor(() => expect(screen.getByText('Sektionsinhalt Module')).toBeInTheDocument());
  });

  it('zeigt „Nur Ansicht · Einsatz abgeschlossen“, wenn der Einsatz abgeschlossen ist', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'abgeschlossen',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as never);

    const { container } = rendern();

    await screen.findByText('Sektionsinhalt Allgemein');
    const hinweis = container.querySelector('[data-lfh="rechte-hinweis"]');
    expect(hinweis?.textContent).toBe('Nur Ansicht Einsatz abgeschlossen');
  });

  it('nennt in der Aufbewahrung keine „Nur Ansicht“ — die Frist bleibt dort änderbar', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'abgeschlossen',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as never);

    const { container } = rendern('/einsaetze/1/einstellungen/aufbewahrung');

    await screen.findByText('Sektionsinhalt Aufbewahrung');
    expect(container.querySelector('[data-lfh="rechte-hinweis"]')).toBeNull();
    expect(container.querySelector('[data-lfh="seiten-beschreibung"]')).toBeNull();
  });

  it('führt „Umstände“ als letzten Reiter, „Allgemein“ bleibt der erste (LLH-1730)', async () => {
    rendern();

    const reiter = await screen.findAllByRole('tab');
    expect(reiter[0]).toHaveAccessibleName('Allgemein');
    expect(reiter[reiter.length - 1]).toHaveAccessibleName('Umstände');
  });

  it('im neuen Rahmen ohne Reiter „Umstände“, seine Adresse führt auf „Allgemein“ (LLH-2688)', async () => {
    rendern('/einsaetze/1/einstellungen/anzeige', true);

    await screen.findByText('Sektionsinhalt Allgemein');
    expect(screen.queryByText('Sektionsinhalt Umstände')).toBeNull();
    const reiter = screen.getAllByRole('tab');
    expect(reiter.map((r) => r.textContent)).not.toContain('Umstände');
    expect(reiter[reiter.length - 1]).toHaveAccessibleName('Speicher');
  });

  it('nennt im Reiter „Umstände“ keine „Nur Ansicht“ — die Wahl gilt dem Gerät (LLH-1730)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'abgeschlossen',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as never);

    const { container } = rendern('/einsaetze/1/einstellungen/anzeige');

    await screen.findByText('Sektionsinhalt Umstände');
    expect(container.querySelector('[data-lfh="rechte-hinweis"]')).toBeNull();
  });

  it('laesst beim laufenden Einsatz keinen leeren Hinweis-Abstand unter dem Kopf', async () => {
    // Ein gesetzter `hinweis` reserviert in `EinsatzSeite` seinen Abstand auch ohne Inhalt.
    const { container } = rendern();

    await screen.findByText('Sektionsinhalt Allgemein');
    expect(container.querySelector('[data-lfh="seiten-beschreibung"]')).toBeNull();
  });

  it('laesst den Kopf-Aktionen-Slot leer — der Speichern-Knopf liegt im Formular', async () => {
    // Die Speichern-Leiste steht sticky im `<form>` (nur so sendet Enter ab), nicht im Kopf-Slot.
    // Geprüft wird die Marke, die `EinsatzSeite` für diesen Zuschnitt setzt.
    const { container } = rendern();

    await screen.findByRole('tab', { name: 'Allgemein' });
    expect(container.querySelector('[data-lfh="seitenkopf-aktionen"]')).toBeNull();
  });

  /**
   * Die Reiter sind eigene Routen: ein Wechsel baut die Sektion ab. Mit offener Änderung hält der
   * Verlassen-Schutz den Wechsel an (LFH-979, Spec `formularseiten`) — geprüft mit der ECHTEN
   * Sektion „Allgemein“, die Nachbarn bleiben Attrappen.
   */
  it('fragt beim Reiterwechsel mit ungespeicherter Änderung nach; „Bleiben" erhält sie', async () => {
    const nutzer = userEvent.setup();
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einstellungen" element={<EinsatzEinstellungenPage />}>
          <Route path="allgemein" element={<EinsatzAllgemein />} />
          <Route path="verhalten" element={<div>Sektionsinhalt Verhalten</div>} />
        </Route>
      </Routes>,
      { route: '/einsaetze/1/einstellungen/allgemein', datenRouter: true },
    );

    await nutzer.click(await screen.findByLabelText('Zeitdarstellung'));
    await nutzer.click(await screen.findByTitle('Datum und Uhrzeit (10.10.26 14:30)'));
    await nutzer.click(screen.getByRole('tab', { name: 'Verhalten & Automatik' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ungespeicherte Änderungen' });
    await nutzer.click(within(dialog).getByRole('button', { name: 'Bleiben' }));
    expect(screen.queryByText('Sektionsinhalt Verhalten')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Allgemein', selected: true })).toBeInTheDocument();
    // Der gewählte Wert steht weiter im Feld (nicht nur als Option in der Auswahlliste).
    expect(
      screen
        .getAllByTitle('Datum und Uhrzeit (10.10.26 14:30)')
        .some((el) => el.closest('.ant-select-dropdown') == null),
    ).toBe(true);

    await nutzer.click(screen.getByRole('tab', { name: 'Verhalten & Automatik' }));
    const zweiter = await screen.findByRole('dialog', { name: 'Ungespeicherte Änderungen' });
    await nutzer.click(within(zweiter).getByRole('button', { name: 'Verwerfen' }));
    expect(await screen.findByText('Sektionsinhalt Verhalten')).toBeInTheDocument();
  });
});
