import { screen, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderMitProviders } from '../test/utils';
import {
  EinsatzAnzeigeProvider,
  OrgAnzeigeProvider,
  useAnzeigeKonventionen,
} from './AnzeigeKonventionenContext';
import { setzeOverride } from './koordinatenSystemStore';
import { setzeZeitdarstellung, zeitdarstellungVergessenFuerTests } from './zeitDarstellungStore';
import type { EinsatzEinstellungen, OrgEinstellungen } from '../api/types';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';

vi.mock('../api/einsaetze', () => ({ ladeEinstellungen: vi.fn() }));
vi.mock('../api/orgEinstellungen', () => ({ ladeOrgEinstellungen: vi.fn() }));
import { ladeEinstellungen } from '../api/einsaetze';
import { ladeOrgEinstellungen } from '../api/orgEinstellungen';

/** Zeigt die effektive Zeitzone des Kontexts. */
function ZonenSonde() {
  const { konventionen } = useAnzeigeKonventionen();
  return <span data-testid="zone">{konventionen.zeitzone ?? 'browser'}</span>;
}

/** Zeigt, ob die Konventionen feststehen (LLH-2766). */
function BereitSonde() {
  return <span data-testid="bereit">{useAnzeigeKonventionen().isBereit ? 'ja' : 'nein'}</span>;
}

/** Testkomponente, die den Hook ausliest und Formatter-Ergebnisse rendert. */
function Sonde() {
  const k = useAnzeigeKonventionen();
  return (
    <div>
      <span data-testid="zeit">{k.zeitpunkt('2026-06-11 09:00:00')}</span>
      <span data-testid="koord">{k.formatKoordinate(51.1, 4.1)}</span>
      <span data-testid="format">{k.konventionen.koordinatenformat ?? 'null'}</span>
      <span data-testid="distanz">{k.formatDistanz(5000)}</span>
    </div>
  );
}

/** Darstellung mit und ohne Gerätewahl (LLH-1437). */
function DarstellungsSonde() {
  const { konventionen, konventionenOhneGeraet } = useAnzeigeKonventionen();
  return (
    <div>
      <span data-testid="mit">{konventionen.zeitdarstellung ?? 'null'}</span>
      <span data-testid="ohne">{konventionenOhneGeraet.zeitdarstellung ?? 'null'}</span>
      <span data-testid="ohne-zone">{konventionenOhneGeraet.zeitzone ?? 'browser'}</span>
    </div>
  );
}

/** Vollständiges EinsatzEinstellungen-Mock; `partial` überschreibt gezielt einzelne Felder. */
function einstellungenMock(partial: Partial<EinsatzEinstellungen> = {}): EinsatzEinstellungen {
  return {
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
    retention_dauer_tage: null,
    etb_nummer_eingefroren: false,
    meldung_nummer_eingefroren: false,
    auftrag_nummer_eingefroren: false,
    geaendert_at: null,
    geaendert_von: null,
    org_defaults: orgDefaultsMock(),
    ...partial,
  };
}

/** Vollständiges OrgEinstellungen-Mock für das eingebettete `org_defaults`-Feld. */
function orgDefaultsMock(partial: Partial<OrgEinstellungen> = {}): OrgEinstellungen {
  return {
    org_id: 1,
    aufbewahrung_kategorien: [],
    ortung_im_einsatz: false,
    ortung_personen: false,
    trainingsmodus: true,
    zeitzone: null,
    zeitdarstellung: null,
    einheiten: null,
    koordinatenformat: null,
    retention_dauer_tage: null,
    etb_nummer_praefix: null,
    meldung_nummer_praefix: null,
    auftrag_nummer_praefix: null,
    meldung_bestaetigung_frist_min: null,
    auftrag_quittierung_frist_min: null,
    auto_etb_eintraege: null,
    geocoder_url: null,
    fremdebenen_lan_erlaubt: false,
    geaendert_at: null,
    geaendert_von: null,
    ...partial,
  };
}

describe('useAnzeigeKonventionen', () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => localStorage.clear());

  it('liefert ohne Provider die Defaults (kein Throw)', () => {
    renderMitProviders(<Sonde />);
    expect(screen.getByTestId('koord').textContent).toBe('51.10000, 4.10000');
    expect(screen.getByTestId('format').textContent).toBe('null');
  });

  it('bindet die geladenen Einstellungen an die Formatter', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      einsatz_id: 1,
      standard_modul: null,
      basemap_modus: null,
      karten_zoom_start: null,
      fachebenen_sichtbar: null,
      zeitzone: 'Europe/Berlin',
      zeitdarstellung: 'datum_uhrzeit',
      einheiten: 'metrisch',
      koordinatenformat: 'mgrs',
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
      geaendert_at: null,
      geaendert_von: null,
      org_defaults: { org_id: 1, trainingsmodus: true },
    });

    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('koord').textContent).toBe('31U ES 77019 61520'));
    // 09:00 UTC → Berlin 11:00, Darstellung „Datum und Uhrzeit“ des Einsatzes.
    expect(screen.getByTestId('zeit').textContent).toBe('11.06.26 11:00');
    expect(screen.getByTestId('format').textContent).toBe('mgrs');
  });

  it('ist erst bereit, wenn die Einstellungen da sind (LLH-2766)', async () => {
    let liefere: (wert: EinsatzEinstellungen) => void = () => {};
    vi.mocked(ladeEinstellungen).mockReturnValue(new Promise((r) => (liefere = r)));
    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <BereitSonde />
      </EinsatzAnzeigeProvider>,
    );
    expect(screen.getByTestId('bereit').textContent).toBe('nein');
    await act(async () => liefere(einstellungenMock()));
    await waitFor(() => expect(screen.getByTestId('bereit').textContent).toBe('ja'));
  });

  it('ist ohne Einsatz-Provider sofort bereit', () => {
    renderMitProviders(<BereitSonde />);
    expect(screen.getByTestId('bereit').textContent).toBe('ja');
  });

  it('fällt bei fehlenden Werten auf Defaults zurück (Alt-Verhalten)', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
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
      geaendert_at: null,
      geaendert_von: null,
      org_defaults: { org_id: 1, trainingsmodus: true },
    });

    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );

    // Default-Koordinate bleibt dezimal.
    await waitFor(() => expect(ladeEinstellungen).toHaveBeenCalledWith(1));
    expect(screen.getByTestId('koord').textContent).toBe('51.10000, 4.10000');
  });

  it('Override übersteuert das geladene Koordinatenformat in formatKoordinate', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      einsatz_id: 1,
      standard_modul: null,
      basemap_modus: null,
      karten_zoom_start: null,
      fachebenen_sichtbar: null,
      zeitzone: null,
      zeitdarstellung: null,
      einheiten: null,
      koordinatenformat: 'wgs84',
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
      geaendert_at: null,
      geaendert_von: null,
      org_defaults: { org_id: 1, trainingsmodus: true },
    });

    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );

    // Warte bis wgs84 geladen ist.
    await waitFor(() => expect(screen.getByTestId('koord').textContent).toBe('51.10000, 4.10000'));

    // Override auf DMS setzen — Anzeige muss reaktiv wechseln.
    act(() => setzeOverride('dms'));

    await waitFor(() =>
      expect(screen.getByTestId('koord').textContent).toBe('51°06\'00"N 004°06\'00"E'),
    );
  });

  it('fällt auf den Org-Default zurück, wenn der Einsatz keinen eigenen Wert hat', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({
        koordinatenformat: null,
        org_defaults: orgDefaultsMock({ koordinatenformat: 'mgrs' }),
      }),
    );

    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );

    // Kein Einsatz-Override → der globale Org-Default (mgrs) greift in der Anzeige.
    await waitFor(() => expect(screen.getByTestId('koord').textContent).toBe('31U ES 77019 61520'));
    expect(screen.getByTestId('format').textContent).toBe('mgrs');
  });

  it('Einsatz-Wert sticht den Org-Default', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({
        koordinatenformat: 'wgs84',
        org_defaults: orgDefaultsMock({ koordinatenformat: 'mgrs' }),
      }),
    );

    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );

    // Einsatz-wgs84 schlägt den Org-Default mgrs → Dezimalanzeige (warte auf den
    // geladenen Zustand: format wechselt von 'null' auf 'wgs84').
    await waitFor(() => expect(screen.getByTestId('format').textContent).toBe('wgs84'));
    expect(screen.getByTestId('koord').textContent).toBe('51.10000, 4.10000');
  });

  it('zieht auch andere Konventionen (Zeitzone/Zeitdarstellung/Einheiten) aus dem Org-Default', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({
        zeitzone: null,
        zeitdarstellung: null,
        einheiten: null,
        org_defaults: orgDefaultsMock({
          zeitzone: 'Europe/Berlin',
          zeitdarstellung: 'datum_uhrzeit',
          einheiten: 'imperial',
        }),
      }),
    );

    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );

    // 09:00 UTC → Berlin 11:00 als „Datum und Uhrzeit“; 5000 m → imperial; alles aus dem
    // Org-Default.
    await waitFor(() => expect(screen.getByTestId('distanz').textContent).toBe('3,11 mi'));
    expect(screen.getByTestId('zeit').textContent).toBe('11.06.26 11:00');
  });
});

describe('OrgAnzeigeProvider — Zone außerhalb eines Einsatzes (LFH-692)', () => {
  beforeEach(() => vi.resetAllMocks());

  it('liefert die Zeitzone der Organisation', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue(
      orgDefaultsMock({ zeitzone: 'Europe/Berlin' }),
    );
    renderMitProviders(
      <OrgAnzeigeProvider>
        <ZonenSonde />
      </OrgAnzeigeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('zone').textContent).toBe('Europe/Berlin'));
  });

  it('ohne Leserecht (403) bleibt die Browserzone, ohne Wiederholung', async () => {
    vi.mocked(ladeOrgEinstellungen).mockRejectedValue(new ApiError(403, 'verboten'));
    renderMitProviders(
      <OrgAnzeigeProvider>
        <ZonenSonde />
      </OrgAnzeigeProvider>,
    );
    await waitFor(() => expect(ladeOrgEinstellungen).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('zone').textContent).toBe('browser');
  });

  it('Einsatz-Provider darin: nicht lesbare Einsatz-Einstellungen fallen auf die Org-Zone', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue(
      orgDefaultsMock({ zeitzone: 'Europe/Berlin' }),
    );
    vi.mocked(ladeEinstellungen).mockRejectedValue(new ApiError(403, 'verboten'));
    renderMitProviders(
      <OrgAnzeigeProvider>
        <EinsatzAnzeigeProvider einsatzId={7}>
          <ZonenSonde />
        </EinsatzAnzeigeProvider>
      </OrgAnzeigeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('zone').textContent).toBe('Europe/Berlin'));
  });

  it('Einsatz-Provider darin: ohne Einsatz-Einstellungen wartet er auf die der Organisation', async () => {
    let liefere: (wert: OrgEinstellungen) => void = () => {};
    vi.mocked(ladeOrgEinstellungen).mockReturnValue(new Promise((r) => (liefere = r)));
    vi.mocked(ladeEinstellungen).mockRejectedValue(new ApiError(403, 'verboten'));
    const { client } = renderMitProviders(
      <OrgAnzeigeProvider>
        <EinsatzAnzeigeProvider einsatzId={7}>
          <BereitSonde />
        </EinsatzAnzeigeProvider>
      </OrgAnzeigeProvider>,
    );
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.einstellungen(7))?.status).toBe('error'),
    );
    expect(screen.getByTestId('bereit').textContent).toBe('nein');

    await act(async () => liefere(orgDefaultsMock({ zeitzone: 'Europe/Berlin' })));
    await waitFor(() => expect(screen.getByTestId('bereit').textContent).toBe('ja'));
  });

  it('Einsatz-Provider darin: die Zone des Einsatzes sticht die der Organisation', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue(
      orgDefaultsMock({ zeitzone: 'Europe/Berlin' }),
    );
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({ zeitzone: 'Europe/Vienna' }),
    );
    renderMitProviders(
      <OrgAnzeigeProvider>
        <EinsatzAnzeigeProvider einsatzId={7}>
          <ZonenSonde />
        </EinsatzAnzeigeProvider>
      </OrgAnzeigeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('zone').textContent).toBe('Europe/Vienna'));
  });
});

describe('Zeitdarstellung: Gerät vor Einsatz vor Organisation, Druck ohne Gerät (LLH-1053)', () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    act(() => setzeZeitdarstellung(null));
    localStorage.clear();
    zeitdarstellungVergessenFuerTests();
  });

  it('die Gerätewahl wirkt sofort in einer offenen Ansicht', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({ zeitzone: 'Europe/Berlin' }),
    );
    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('zeit').textContent).toBe('111100jun26'));

    act(() => setzeZeitdarstellung('datum_uhrzeit'));
    expect(screen.getByTestId('zeit').textContent).toBe('11.06.26 11:00');

    act(() => setzeZeitdarstellung(null));
    expect(screen.getByTestId('zeit').textContent).toBe('111100jun26');
  });

  it('wirkt auch ohne Browserspeicher bis zum Neuladen', async () => {
    vi.stubGlobal('localStorage', null);
    try {
      vi.mocked(ladeEinstellungen).mockResolvedValue(
        einstellungenMock({ zeitzone: 'Europe/Berlin' }),
      );
      renderMitProviders(
        <EinsatzAnzeigeProvider einsatzId={1}>
          <Sonde />
        </EinsatzAnzeigeProvider>,
      );
      await waitFor(() => expect(screen.getByTestId('zeit').textContent).toBe('111100jun26'));
      act(() => setzeZeitdarstellung('datum_uhrzeit'));
      expect(screen.getByTestId('zeit').textContent).toBe('11.06.26 11:00');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('der Druck zeigt die Darstellung des Einsatzes, auch wenn das Gerät anders gewählt hat', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({ zeitzone: 'Europe/Berlin', zeitdarstellung: 'taktisch' }),
    );
    act(() => setzeZeitdarstellung('datum_uhrzeit'));
    renderMitProviders(
      <EinsatzAnzeigeProvider einsatzId={1}>
        <Sonde />
      </EinsatzAnzeigeProvider>,
    );
    await waitFor(() => expect(ladeEinstellungen).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.getByTestId('zeit').textContent).toBe('11.06.26 11:00'));

    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(screen.getByTestId('zeit').textContent).toBe('111100jun26');

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(screen.getByTestId('zeit').textContent).toBe('11.06.26 11:00');
  });

  it('der Druck folgt der Organisation, wenn der Einsatz nichts vorgibt', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue(
      orgDefaultsMock({ zeitzone: 'Europe/Berlin', zeitdarstellung: 'datum_uhrzeit' }),
    );
    act(() => setzeZeitdarstellung('taktisch'));
    renderMitProviders(
      <OrgAnzeigeProvider>
        <Sonde />
      </OrgAnzeigeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('zeit').textContent).toBe('111100jun26'));
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(screen.getByTestId('zeit').textContent).toBe('11.06.26 11:00');
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
  });
});

describe('Konventionen ohne Gerätewahl für gespeicherte Vorschläge (LLH-1437)', () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    act(() => setzeZeitdarstellung(null));
    localStorage.clear();
    zeitdarstellungVergessenFuerTests();
  });

  it('im Einsatz: Einsatz vor Organisation, die Gerätewahl zählt nicht', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue(
      orgDefaultsMock({ zeitzone: 'Europe/Berlin', zeitdarstellung: 'datum_uhrzeit' }),
    );
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({ zeitzone: 'Europe/Vienna', zeitdarstellung: 'taktisch' }),
    );
    act(() => setzeZeitdarstellung('datum_uhrzeit'));
    renderMitProviders(
      <OrgAnzeigeProvider>
        <EinsatzAnzeigeProvider einsatzId={1}>
          <DarstellungsSonde />
        </EinsatzAnzeigeProvider>
      </OrgAnzeigeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('ohne-zone').textContent).toBe('Europe/Vienna'));
    expect(screen.getByTestId('mit').textContent).toBe('datum_uhrzeit');
    expect(screen.getByTestId('ohne').textContent).toBe('taktisch');
  });

  it('gibt der Einsatz nichts vor, gilt die Organisation, nicht das Gerät', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue(
      orgDefaultsMock({ zeitzone: 'Europe/Berlin', zeitdarstellung: 'datum_uhrzeit' }),
    );
    vi.mocked(ladeEinstellungen).mockResolvedValue(
      einstellungenMock({ zeitzone: 'Europe/Berlin' }),
    );
    act(() => setzeZeitdarstellung('taktisch'));
    renderMitProviders(
      <OrgAnzeigeProvider>
        <EinsatzAnzeigeProvider einsatzId={1}>
          <DarstellungsSonde />
        </EinsatzAnzeigeProvider>
      </OrgAnzeigeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('ohne').textContent).toBe('datum_uhrzeit'));
    expect(screen.getByTestId('mit').textContent).toBe('taktisch');
  });
});
