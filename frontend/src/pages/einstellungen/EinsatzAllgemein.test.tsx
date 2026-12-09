import { screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Route, Routes } from 'react-router';
import { renderMitProviders } from '../../test/utils';
import EinsatzAllgemein from './EinsatzAllgemein';
import { modulZuRoute, redirectZiel } from '../../einsatz/modulRegistry';
import { mitVorgabe } from '../../components/vorgabeText';
import { waehle } from '../../test/auswahlListe';

// Systemrolle und Org sind umschaltbar, weil `darfEinsatzVerwalten` den System-Admin der
// Einsatz-Org unabhängig von `meine_rolle` durchlässt — ein fest auf 'admin' verdrahteter Mock
// löste den Rechte-Hinweis nie aus.
const { benutzerRolle } = vi.hoisted(() => ({ benutzerRolle: { wert: 'admin', org: 1 } }));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    benutzer: { id: 1, system_rolle: benutzerRolle.wert, org_id: benutzerRolle.org },
  }),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));

vi.mock('../../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(),
  ladeEinstellungen: vi.fn(),
  speichereEinstellungen: vi.fn(),
}));

import { ladeEinsatz, ladeEinstellungen, speichereEinstellungen } from '../../api/einsaetze';
import { ApiError } from '../../api/client';
import { rechteFuer } from '../../test/rechte';

const BASIS = {
  einsatz_id: 1,
  standard_modul: null,
  basemap_modus: null,
  karten_zoom_start: null,
  fachebenen_sichtbar: null,
  zeitzone: null,
  zeitdarstellung: null,
  einheiten: null,
  koordinatenformat: null,
  pzc_liste: null,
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

/**
 * „Speichern“ ist ohne Änderung gesperrt (LLH-1829). Die Tests ändern vorher ein Feld, das ihre
 * Aussage nicht berührt: die Zeitzone oder das Einstiegsmodul.
 */
async function aendereZeitzone() {
  fireEvent.change(await screen.findByRole('combobox', { name: 'Zeitzone' }), {
    target: { value: 'Europe/Vienna' },
  });
}
async function aendereEinstiegsmodul() {
  await waehle('Einstiegsmodul', 'ETB');
}

function rendern() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einstellungen/allgemein" element={<EinsatzAllgemein />} />
    </Routes>,
    { route: '/einsaetze/1/einstellungen/allgemein', datenRouter: true },
  );
}

describe('EinsatzAllgemein', () => {
  beforeEach(() => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      org_id: 1,
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as never);
    vi.mocked(speichereEinstellungen).mockResolvedValue({} as never);
    benutzerRolle.wert = 'admin';
    benutzerRolle.org = 1;
  });

  it('zeigt die gespeicherten Werte (Default-Modul)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...BASIS,
      standard_modul: 'etb',
      basemap_modus: 'offline',
      karten_zoom_start: 12,
      fachebenen_sichtbar: { nina: true, dwd: false, pegelonline: false, kritis: false },
    } as never);

    rendern();

    expect(await screen.findByText('Einstiegsmodul')).toBeInTheDocument();
    // Karten-Defaults (Basemap/Fachebenen) stehen nicht im Formular (sie leben auf der Lagekarte).
    expect(screen.queryByText('Karten-Defaults')).not.toBeInTheDocument();
    // Gewähltes Standard-Modul: das Select-Selection-Item trägt title="ETB".
    expect(screen.getByTitle('ETB')).toBeInTheDocument();
  });

  // Leer öffnet der Einsatz das Modul aus `redirectZiel`; der Platzhalter nennt es mit dem
  // Menünamen (LFH-965), nicht fest „ETB“.
  it('nennt im leeren Einstiegsmodul das Ziel von redirectZiel als Vorgabe', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({ ...BASIS, standard_modul: null } as never);

    rendern();

    const ziel = modulZuRoute(redirectZiel())!;
    expect(ziel.key).toBe('ueberblick');
    expect(await screen.findByText(mitVorgabe(ziel.label))).toBeInTheDocument();
    expect(screen.getByText('Überblick (Vorgabe)')).toBeInTheDocument();
  });

  it('laesst die Karten-Defaults (basemap/fachebenen/zoom) als Bestandswert mitfahren (LFH-319)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...BASIS,
      standard_modul: 'etb',
      basemap_modus: 'offline',
      karten_zoom_start: 12,
      fachebenen_sichtbar: { nina: true, dwd: false, pegelonline: false, kritis: false },
    } as never);

    rendern();
    await aendereZeitzone();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          standard_modul: 'etb',
          basemap_modus: 'offline',
          karten_zoom_start: 12,
          fachebenen_sichtbar: { nina: true, dwd: false, pegelonline: false, kritis: false },
        }),
      ),
    );
  });

  it('zeigt die gespeicherten Anzeige-Konventionen vor und sendet sie im Payload (LFH-136)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...BASIS,
      zeitzone: 'Europe/Berlin',
      zeitdarstellung: 'datum_uhrzeit',
      einheiten: 'imperial',
      koordinatenformat: 'mgrs',
    } as never);

    rendern();

    expect(await screen.findByText('Anzeige-Konventionen')).toBeInTheDocument();
    expect(screen.getByTitle('Datum und Uhrzeit (10.10.26 14:30)')).toBeInTheDocument();
    expect(screen.getByTitle('Imperial (ft, mi)')).toBeInTheDocument();
    expect(screen.getByTitle('MGRS')).toBeInTheDocument();

    await aendereEinstiegsmodul();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          zeitzone: 'Europe/Berlin',
          zeitdarstellung: 'datum_uhrzeit',
          einheiten: 'imperial',
          koordinatenformat: 'mgrs',
        }),
      ),
    );
  });

  it('zeigt die Org-Vorgaben bei leeren Einsatz-Feldern und sendet trotzdem null', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...BASIS,
      org_defaults: {
        org_id: 1,
        zeitzone: 'Europe/Berlin',
        zeitdarstellung: 'datum_uhrzeit',
        einheiten: 'metrisch',
        koordinatenformat: 'wgs84',
      },
    } as never);

    rendern();

    expect(await screen.findByText('Vorgabe der Organisation: Europe/Berlin')).toBeInTheDocument();
    expect(
      screen.getByText('Vorgabe der Organisation: Datum und Uhrzeit (10.10.26 14:30)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Vorgabe der Organisation: Metrisch (m, km)')).toBeInTheDocument();
    expect(screen.getByText('Vorgabe der Organisation: WGS84 dezimal')).toBeInTheDocument();
    // Der Platzhalter nennt den Wert, der leer gilt: hier die Vorgabe der Organisation (LFH-944).
    expect(screen.getByText('Europe/Berlin (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('Datum und Uhrzeit (10.10.26 14:30) (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('Überblick (Vorgabe)')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Standard|Default|Fallback/);

    // Der Org-Default darf NICHT in den Payload fließen — leer bleibt null (das Backend löst auf).
    await aendereEinstiegsmodul();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          zeitzone: null,
          zeitdarstellung: null,
          einheiten: null,
          koordinatenformat: null,
        }),
      ),
    );
  });

  /**
   * „Enter sendet ab" ist hier nicht per Tastendruck belegbar: alle Felder sind
   * `Select`/`AutoComplete`, und rc-select ruft bei jedem Enter `preventDefault()`. Prüfbar ist die
   * Struktur — der Absende-Knopf liegt im `<form>`.
   */
  it('ohne Org-Vorgabe nennt der Platzhalter den System-Wert, die Zeitzone die Gerätezeit (LFH-944)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({ ...BASIS } as never);
    rendern();

    expect(await screen.findByText('Gerätezeit (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('Taktisch (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('Metrisch (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('WGS84 dezimal (Vorgabe)')).toBeInTheDocument();
    expect(screen.queryByText(/Vorgabe der Organisation:/)).not.toBeInTheDocument();
  });

  it('wählt die PZC-Liste des Einsatzes; leer gilt die der Organisation (LLH-2549)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      ...BASIS,
      org_defaults: { org_id: 1, pzc_liste: 'ost-1.1' },
    } as never);
    rendern();

    const ost =
      'Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1.1 (11.11.2022), gültig ab 01.02.2024';
    expect(await screen.findByText(`Vorgabe der Organisation: ${ost}`)).toBeInTheDocument();
    expect(screen.getByText(`${ost} (Vorgabe)`)).toBeInTheDocument();

    await waehle('PZC-Liste', 'Bayern · gültig ab 06.12.2023');
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ pzc_liste: 'by-2023-12', koordinatenformat: null }),
      ),
    );
  });

  it('nennt ohne Org-Wahl die Vorgabe-Liste und schickt leer null (LLH-2549)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({ ...BASIS, pzc_liste: null } as never);
    rendern();

    expect(
      await screen.findByText(
        'Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1.1 (11.11.2022), gültig ab 01.02.2024 (Vorgabe)',
      ),
    ).toBeInTheDocument();
    await aendereEinstiegsmodul();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichereEinstellungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ pzc_liste: null }),
      ),
    );
  });

  it('haelt den Speichern-Knopf IM Formular (Erfassungs-Norm B4/LFH-332)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue(BASIS as never);

    rendern();

    const knopf = await screen.findByRole('button', { name: 'Speichern' });
    expect(knopf.closest('form')).not.toBeNull();
    expect(knopf).toHaveAttribute('type', 'submit');
  });

  it('erklaert das fehlende Recht, statt nur auszugrauen (M16)', async () => {
    benutzerRolle.wert = 'benutzer';
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as never);
    vi.mocked(ladeEinstellungen).mockResolvedValue(BASIS as never);

    rendern();

    expect(await screen.findByText('ohne Recht „Kopfdaten und Einstellungen“')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  });

  it('sperrt den Admin einer fremden Org und nennt den Grund (LFH-1066)', async () => {
    benutzerRolle.org = 2;
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      org_id: 1,
      meine_rolle: null,
      meine_rechte: [],
    } as never);
    vi.mocked(ladeEinstellungen).mockResolvedValue(BASIS as never);

    rendern();

    expect(await screen.findByText('ohne Recht „Kopfdaten und Einstellungen“')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  });

  it('lässt den Admin der Einsatz-Org ohne Mitgliedschaft speichern (LFH-1066)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      org_id: 1,
      meine_rolle: null,
      meine_rechte: [],
    } as never);
    vi.mocked(ladeEinstellungen).mockResolvedValue(BASIS as never);

    rendern();

    await aendereZeitzone();
    expect(await screen.findByRole('button', { name: 'Speichern' })).toBeEnabled();
    expect(screen.queryByText('ohne Recht „Kopfdaten und Einstellungen“')).not.toBeInTheDocument();
  });

  it('nennt einen gescheiterten Speicherversuch dauerhaft auf der Seite (H14)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue(BASIS as never);
    vi.mocked(speichereEinstellungen).mockRejectedValue(new ApiError(422, 'Zeitzone unbekannt'));

    rendern();
    await aendereZeitzone();
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));

    // Der Alert hängt an `mutation.error`, nicht an einer Toast-Queue mit eigener Lebensdauer.
    expect(await screen.findByText('Zeitzone unbekannt')).toBeInTheDocument();
    expect(screen.getByText('Nicht gespeichert')).toBeInTheDocument();
  });
});
