import { screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Route, Routes } from 'react-router';
import { renderMitProviders } from '../../test/utils';
import EinsatzAufbewahrung from './EinsatzAufbewahrung';

/**
 * Sektion „Aufbewahrung & Archiv" — ein Feld geht hinein, siebzehn kommen aus der Merge-Basis.
 * Deshalb hier der vollständigste Payload-Test: nullte der Merge, fiele es genau hier auf.
 */

const { benutzerRolle } = vi.hoisted(() => ({ benutzerRolle: { wert: 'admin' } }));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ benutzer: { id: 1, system_rolle: benutzerRolle.wert } }),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));

vi.mock('../../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(),
  ladeEinstellungen: vi.fn(),
  speichereEinstellungen: vi.fn(),
}));

vi.mock('../../api/aufbewahrung', () => ({
  setzeAufbewahrungsfrist: vi.fn(),
  setzeNachbereitung: vi.fn(),
}));

import { ladeEinsatz, ladeEinstellungen, speichereEinstellungen } from '../../api/einsaetze';
import { setzeAufbewahrungsfrist } from '../../api/aufbewahrung';
import { rechteFuer } from '../../test/rechte';

/**
 * Durchweg nicht-null: gegen lauter null wäre der Vergleich auch grün, wenn der Merge Felder
 * verlöre.
 */
const VOLL = {
  einsatz_id: 1,
  standard_modul: 'etb',
  basemap_modus: 'offline',
  karten_zoom_start: 12,
  fachebenen_sichtbar: { nina: true, dwd: false, pegelonline: false, kritis: false },
  zeitzone: 'Europe/Berlin',
  zeitdarstellung: 'datum_uhrzeit',
  einheiten: 'imperial',
  koordinatenformat: 'mgrs',
  pzc_liste: 'by-2023-12',
  etb_nummer_praefix: 'EB-',
  etb_nummer_start: 100,
  meldung_nummer_praefix: 'M-',
  meldung_nummer_start: 200,
  auftrag_nummer_praefix: 'A-',
  auftrag_nummer_start: 300,
  meldung_bestaetigung_frist_min: 30,
  auftrag_quittierung_frist_min: 45,
  rueckmeldung_frist_min: 25,
  br_wartezeit_schwelle_min: 90,
  auto_etb_eintraege: 0,
  etb_nummer_eingefroren: false,
  meldung_nummer_eingefroren: false,
  auftrag_nummer_eingefroren: false,
  retention_dauer_tage: 365,
  org_defaults: { org_id: 1 },
  geaendert_at: null,
  geaendert_von: null,
};

/**
 * „Speichern“ ist ohne Änderung gesperrt (LLH-1829). Die Sektion hat nur ein Feld: die Tests
 * ändern die Aufbewahrungs-Dauer und erwarten für genau dieses Feld den neuen Wert.
 */
async function aendereDauer(wert = '400') {
  fireEvent.change(await screen.findByLabelText(/^Aufbewahrungs-Dauer \(Tage\)/), {
    target: { value: wert },
  });
}

function rendern() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einstellungen/aufbewahrung" element={<EinsatzAufbewahrung />} />
    </Routes>,
    { route: '/einsaetze/1/einstellungen/aufbewahrung', datenRouter: true },
  );
}

describe('EinsatzAufbewahrung', () => {
  beforeEach(() => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as never);
    vi.mocked(ladeEinstellungen).mockResolvedValue(VOLL as never);
    vi.mocked(speichereEinstellungen).mockResolvedValue({} as never);
    benutzerRolle.wert = 'admin';
  });

  it('zeigt die Aufbewahrungs-Dauer vor und sendet sie im Payload (LFH-135)', async () => {
    rendern();

    expect(await screen.findByText('Aufbewahrung & Archiv')).toBeInTheDocument();
    expect((screen.getByLabelText('Aufbewahrungs-Dauer (Tage)') as HTMLInputElement).value).toBe(
      '365',
    );
    // Die Nachbereitung beginnt erst mit dem Abschluss (LLH-1494).
    expect(screen.queryByRole('button', { name: 'Nachbereitung ändern' })).toBeNull();

    await aendereDauer();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ retention_dauer_tage: 400 }),
      ),
    );
  });

  /**
   * Der PUT ist Vollersatz: eine Sektion mit einem Feld muss siebzehn fremde Werte mitschicken.
   * Deshalb der volle Objekt-Vergleich statt `objectContaining` — nur er sieht ein fehlendes Feld.
   */
  it('schickt beim Speichern den VOLLEN Payload — alle 20 Felder (Vollersatz-PUT)', async () => {
    rendern();
    await aendereDauer();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(1, {
        standard_modul: 'etb',
        // Karten-Defaults sind in keiner Sektion sichtbar und fahren nur über die Merge-Basis mit.
        basemap_modus: 'offline',
        karten_zoom_start: 12,
        fachebenen_sichtbar: { nina: true, dwd: false, pegelonline: false, kritis: false },
        zeitzone: 'Europe/Berlin',
        zeitdarstellung: 'datum_uhrzeit',
        einheiten: 'imperial',
        koordinatenformat: 'mgrs',
        // Fehlte die PZC-Liste im Merge, leerte dieses Speichern sie (LLH-2549).
        pzc_liste: 'by-2023-12',
        etb_nummer_praefix: 'EB-',
        etb_nummer_start: 100,
        meldung_nummer_praefix: 'M-',
        meldung_nummer_start: 200,
        auftrag_nummer_praefix: 'A-',
        auftrag_nummer_start: 300,
        meldung_bestaetigung_frist_min: 30,
        auftrag_quittierung_frist_min: 45,
        rueckmeldung_frist_min: 25,
        br_wartezeit_schwelle_min: 90,
        auto_etb_eintraege: false,
        retention_dauer_tage: 400,
      }),
    );
  });

  it('haelt „erbt Org-Standard" auch beim Speichern DIESER Sektion als null fest', async () => {
    // Die Einsatz-Ebene ist dreiwertig. Mit der zweiwertigen Org-Formel machte ein Speichern hier
    // aus „erbt Org" ein explizites „An".
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...VOLL,
      auto_etb_eintraege: null,
    } as never);

    rendern();
    await aendereDauer();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ auto_etb_eintraege: null }),
      ),
    );
  });

  it('deaktiviert das Aufbewahrungs-Feld bei abgeschlossenem Einsatz (LFH-135)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'abgeschlossen',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as never);

    rendern();

    expect(await screen.findByLabelText('Aufbewahrungs-Dauer (Tage)')).toBeDisabled();
  });

  it('zeigt den Org-Standard-Hinweis und sendet trotzdem null, wenn das Feld leer ist', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...VOLL,
      retention_dauer_tage: null,
      org_defaults: { org_id: 1, retention_dauer_tage: 365 },
    } as never);

    rendern();

    expect(await screen.findByText('Vorgabe der Organisation: 365 Tage')).toBeInTheDocument();
    // Der Platzhalter nennt den Wert, der wirklich gilt (Einsatz ?? Org), nicht „keine“.
    expect(screen.getByLabelText('Aufbewahrungs-Dauer (Tage)')).toHaveAttribute(
      'placeholder',
      '365 (Vorgabe)',
    );

    // Ohne Änderung ist „Speichern“ gesperrt (LLH-1829): leer wird das Feld erst, nachdem ein
    // Wert gespeichert war. Leer geht dann null hinaus, nicht die Vorgabe der Organisation.
    await aendereDauer();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ retention_dauer_tage: 400 }),
      ),
    );
    await aendereDauer('');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({ retention_dauer_tage: null }),
      ),
    );
  });

  it('am abgeschlossenen Einsatz: Vorgabe der Organisation UND Grund der Sperre am Feld', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'abgeschlossen',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as never);
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...VOLL,
      retention_dauer_tage: null,
      org_defaults: { org_id: 1, retention_dauer_tage: 365 },
    } as never);

    rendern();

    expect(await screen.findByText('Vorgabe der Organisation: 365 Tage')).toBeInTheDocument();
    expect(screen.getByText('Einsatz abgeschlossen')).toBeInTheDocument();
  });

  it('haelt den Speichern-Knopf IM Formular (Erfassungs-Norm B4/LFH-332)', async () => {
    rendern();

    const knopf = await screen.findByRole('button', { name: 'Speichern' });
    expect(knopf.closest('form')).not.toBeNull();
    expect(knopf).toHaveAttribute('type', 'submit');
  });

  /**
   * Die Frist steht neben dem eingefrorenen Formular: am abgeschlossenen Einsatz ist die Dauer
   * gesperrt, die Frist-Aktion für die Einsatzleitung bedienbar, und ihr PUT trägt keinen
   * Einstellungs-Payload.
   */
  it('am abgeschlossenen Einsatz: Dauer gesperrt, Frist für die Einsatzleitung bedienbar', async () => {
    benutzerRolle.wert = 'keiner';
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'abgeschlossen',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
      retention_bis: '2030-01-01 00:00:00',
    } as never);
    vi.mocked(setzeAufbewahrungsfrist).mockResolvedValue({} as never);

    rendern();

    expect(await screen.findByLabelText('Aufbewahrungs-Dauer (Tage)')).toBeDisabled();
    // Der Grund steht am gesperrten Feld; „Nur Ansicht“ wäre hier falsch, die Frist bleibt offen.
    expect(screen.getByText('Einsatz abgeschlossen')).toBeInTheDocument();
    const aendern = screen.getByRole('button', { name: 'Frist ändern' });
    expect(aendern).toBeEnabled();
    // Das Paneel steht AUSSERHALB des Vollersatz-Formulars.
    expect(aendern.closest('form')).toBeNull();
    // LLH-1494: ab dem Abschluss daneben die Nachbereitung, ebenso außerhalb.
    const nachbereitung = screen.getByRole('button', { name: 'Nachbereitung ändern' });
    expect(nachbereitung).toBeEnabled();
    expect(nachbereitung.closest('form')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Frist aufheben' }));
    await waitFor(() =>
      expect(setzeAufbewahrungsfrist).toHaveBeenCalledWith(1, { retention_bis: null }),
    );
    expect(speichereEinstellungen).not.toHaveBeenCalled();
  });
});
