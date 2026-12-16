import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import { ApiError } from '../../api/client';
import AnzeigeEinstellungen from './AnzeigeEinstellungen';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));
vi.mock('../../api/orgEinstellungen', () => ({
  ladeOrgEinstellungen: vi.fn(),
  speichereOrgEinstellungen: vi.fn(),
  setzeFremdebenenLan: vi.fn(),
  setzeGeocoder: vi.fn(),
}));

import { useAuth } from '../../auth/AuthContext';
import {
  ladeOrgEinstellungen,
  setzeFremdebenenLan,
  setzeGeocoder,
  speichereOrgEinstellungen,
} from '../../api/orgEinstellungen';
import { server } from '../../test/server';
import { herkunftHandler } from '../../test/stammdatenHerkunft';
import { optionenVon, oeffne, waehle } from '../../test/auswahlListe';
import { adminFixture, authWertFixture, benutzerFixture } from '../../test/fixtures';

const VOLL = {
  org_id: 1,
  zeitzone: 'Europe/Berlin',
  zeitdarstellung: 'datum_uhrzeit',
  einheiten: 'imperial',
  koordinatenformat: 'mgrs',
  pzc_liste: null,
  retention_dauer_tage: 90,
  skelett_dauer_tage: 3650,
  nachbereitung_tage: 30,
  etb_nummer_praefix: 'EB-',
  meldung_nummer_praefix: 'M-',
  auftrag_nummer_praefix: 'A-',
  einsatz_nummer_praefix: 'WF-',
  meldung_bestaetigung_frist_min: 30,
  auftrag_quittierung_frist_min: 45,
  rueckmeldung_frist_min: 25,
  br_wartezeit_schwelle_min: 90,
  auto_etb_eintraege: 0,
  vorsichtung_verfahren: 'mstart-by-2025',
  geocoder_url: null,
  fremdebenen_lan_erlaubt: false,
  geaendert_at: null,
  geaendert_von: null,
};

/**
 * „Speichern“ ist ohne Änderung gesperrt (LLH-1829): eine kleine Änderung an der Geocoder-URL,
 * die die Aussage des jeweiligen Tests nicht berührt.
 */
async function aendereGeocoder() {
  fireEvent.change(await screen.findByLabelText(/Geocoder-URL/i), {
    target: { value: 'https://geo.example.org' },
  });
}

/** Der eine „Speichern“-Knopf der Seite (LFH-979, LLH-2131). */
async function knopf() {
  const form = await screen.findByRole('form', { name: 'Anzeige-Konventionen' });
  return within(form).getByRole('button', { name: 'Speichern' });
}

function alsAdmin() {
  vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
}

describe('AnzeigeEinstellungen', () => {
  beforeEach(() => {
    alsAdmin();
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(speichereOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(setzeFremdebenenLan).mockResolvedValue({
      ...VOLL,
      fremdebenen_lan_erlaubt: true,
    } as never);
    vi.mocked(setzeGeocoder).mockResolvedValue({ ...VOLL } as never);
  });

  it('sendet beim Speichern den VOLLEN Payload — Einsatz-Default-Felder bleiben erhalten (Vollersatz)', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await aendereGeocoder();
    const btn = await knopf();
    fireEvent.click(btn);

    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith({
        zeitzone: 'Europe/Berlin',
        zeitdarstellung: 'datum_uhrzeit',
        einheiten: 'imperial',
        koordinatenformat: 'mgrs',
        pzc_liste: null,
        // Einsatz-Default-Spalten NICHT genullt (aus geladenen Daten gemerged):
        retention_dauer_tage: 90,
        // LFH-750: ein Anzeige-Save darf die Skelett-Frist weder nullen noch verkürzen.
        skelett_dauer_tage: 3650,
        // LLH-1494: ebenso wenig die Nachbereitung.
        nachbereitung_tage: 30,
        etb_nummer_praefix: 'EB-',
        meldung_nummer_praefix: 'M-',
        auftrag_nummer_praefix: 'A-',
        // Ein Anzeige-Save darf das Einsatznummer-Präfix nicht nullen.
        einsatz_nummer_praefix: 'WF-',
        meldung_bestaetigung_frist_min: 30,
        auftrag_quittierung_frist_min: 45,
        rueckmeldung_frist_min: 25,
        br_wartezeit_schwelle_min: 90,
        auto_etb_eintraege: false,
        // Die Vorgabe der Vorsichtung bleibt erhalten (LLH-2449).
        vorsichtung_verfahren: 'mstart-by-2025',
        // LLH-2131, LLH-2183: LAN-Schalter und Geocoder-URL haben je einen eigenen Schreibweg.
      }),
    );
    expect(setzeGeocoder).toHaveBeenCalledWith('https://geo.example.org');
  });

  it('hat eine Speichern-Leiste für die ganze Seite (LFH-979, LLH-2131)', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await screen.findByRole('switch', { name: /Fremdebenen dürfen das eigene Netz abrufen/i });
    expect(screen.getAllByRole('form')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Speichern' })).toHaveLength(1);
  });

  it('speichert den Schalter für Fremdebenen im eigenen Netz über den eigenen Weg (LLH-2131)', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    const schalter = await screen.findByRole('switch', {
      name: /Fremdebenen dürfen das eigene Netz abrufen/i,
    });
    expect(schalter).not.toBeChecked();
    // Die Folge steht am Feld, nicht im Tooltip.
    expect(screen.getByText(/Loopback und Link-Local bleiben gesperrt/)).toBeVisible();
    expect(
      screen.getByText(/Loopback und Link-Local bleiben gesperrt.*Gilt nur für diese Instanz/),
    ).toBeVisible();

    await userEvent.click(schalter);
    fireEvent.click(await knopf());

    await waitFor(() => expect(setzeFremdebenenLan).toHaveBeenCalledWith(true));
    // Die übrigen Einstellungen gehen mit, ohne den Schalter (der hat seinen eigenen Weg).
    expect(speichereOrgEinstellungen).toHaveBeenCalledTimes(1);
    expect(vi.mocked(speichereOrgEinstellungen).mock.calls[0][0]).not.toHaveProperty(
      'fremdebenen_lan_erlaubt',
    );
  });

  it('schickt den Schalter nicht, wenn er unverändert bleibt (LLH-2131)', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await aendereGeocoder();
    fireEvent.click(await knopf());

    await waitFor(() => expect(speichereOrgEinstellungen).toHaveBeenCalledTimes(1));
    expect(setzeFremdebenenLan).not.toHaveBeenCalled();
  });

  it('lässt unter Hub-Einstellungen nur Schalter und Geocoder bedienbar und schickt nur sie (LLH-2131, LLH-2183)', async () => {
    server.use(herkunftHandler({ org_einstellungen: [''] }));
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    const schalter = await screen.findByRole('switch', {
      name: /Fremdebenen dürfen das eigene Netz abrufen/i,
    });
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: /Zeitdarstellung/i })).toBeDisabled(),
    );
    expect(schalter).toBeEnabled();
    expect(screen.getByLabelText(/Geocoder-URL/i)).toBeEnabled();
    // Marke mit Grund, kein Satz (LFH-1078): nicht die ganze Seite ist nur zu lesen.
    expect(screen.getByText('Wird am Hub gepflegt')).toBeInTheDocument();
    expect(screen.getByText('außer Geocoder und Fremdebenen')).toBeInTheDocument();
    expect(screen.queryByText('Nur Ansicht')).not.toBeInTheDocument();

    // Ohne Änderung bleibt „Speichern“ gesperrt (LLH-1829).
    expect(await knopf()).toBeDisabled();
    await userEvent.click(schalter);
    fireEvent.click(await knopf());
    await waitFor(() => expect(setzeFremdebenenLan).toHaveBeenCalledWith(true));
    expect(speichereOrgEinstellungen).not.toHaveBeenCalled();
    expect(setzeGeocoder).not.toHaveBeenCalled();
  });

  it('speichert die Geocoder-URL unter Hub-Einstellungen über den eigenen Weg (LLH-2183)', async () => {
    server.use(herkunftHandler({ org_einstellungen: [''] }));
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    const feld = await screen.findByLabelText(/Geocoder-URL/i);
    await waitFor(() => expect(feld).toBeEnabled());
    expect(
      screen.getByText(
        'Die Einsatz-Koordinate wird an diesen Dienst gesendet. Gilt nur für diese Instanz.',
      ),
    ).toBeVisible();
    fireEvent.change(feld, { target: { value: '  http://192.168.1.2:8080  ' } });
    fireEvent.click(await knopf());

    await waitFor(() => expect(setzeGeocoder).toHaveBeenCalledWith('http://192.168.1.2:8080'));
    expect(speichereOrgEinstellungen).not.toHaveBeenCalled();
    expect(setzeFremdebenenLan).not.toHaveBeenCalled();
  });

  it('prüft die Geocoder-URL vor dem Speichern und schickt dann nichts (LLH-2183)', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    fireEvent.change(await screen.findByLabelText(/Geocoder-URL/i), {
      target: { value: 'ftp://geo.example.org' },
    });
    fireEvent.click(await knopf());

    expect(await screen.findByText('Nur http:// oder https://')).toBeInTheDocument();
    expect(speichereOrgEinstellungen).not.toHaveBeenCalled();
    expect(setzeGeocoder).not.toHaveBeenCalled();
  });

  it('schickt die Geocoder-URL nicht, wenn sie unverändert bleibt (LLH-2183)', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await userEvent.click(
      await screen.findByRole('switch', { name: /Fremdebenen dürfen das eigene Netz abrufen/i }),
    );
    fireEvent.click(await knopf());

    await waitFor(() => expect(setzeFremdebenenLan).toHaveBeenCalledWith(true));
    expect(setzeGeocoder).not.toHaveBeenCalled();
  });

  it('sperrt den Schalter für eine Führungskraft (LLH-2131)', async () => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(benutzerFixture()));
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    const schalter = await screen.findByRole('switch', {
      name: /Fremdebenen dürfen das eigene Netz abrufen/i,
    });
    expect(schalter).toBeDisabled();
  });

  it('eigenes geändertes Feld fließt ein, andere Sektion bleibt', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    const feld = await screen.findByLabelText(/Geocoder-URL/i);
    await userEvent.type(feld, 'https://nominatim.example.org');
    fireEvent.click(await knopf());

    await waitFor(() =>
      expect(setzeGeocoder).toHaveBeenCalledWith('https://nominatim.example.org'),
    );
    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({
          etb_nummer_praefix: 'EB-',
        }),
      ),
    );
  });

  it('bietet die PZC-Listen mit Bereich und Fassung an und speichert die gewählte (LLH-2549)', async () => {
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    // Leer gilt die Vorgabe-Liste; der Platzhalter nennt sie.
    expect(
      await screen.findByText(
        'Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1.1 (11.11.2022), gültig ab 01.02.2024 (Vorgabe)',
      ),
    ).toBeInTheDocument();
    await oeffne('PZC-Liste');
    expect(optionenVon('PZC-Liste')).toEqual([
      'Bayern · gültig ab 06.12.2023',
      'Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1.1 (11.11.2022), gültig ab 01.02.2024',
    ]);
    await waehle('PZC-Liste', 'Bayern · gültig ab 06.12.2023');
    fireEvent.click(await knopf());

    await waitFor(() =>
      expect(speichereOrgEinstellungen).toHaveBeenCalledWith(
        expect.objectContaining({ pzc_liste: 'by-2023-12', koordinatenformat: 'mgrs' }),
      ),
    );
  });

  it('zeigt eine gespeicherte PZC-Liste und sperrt sie unter Hub-Einstellungen (LLH-2549)', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({
      ...VOLL,
      pzc_liste: 'by-2023-12',
    } as never);
    server.use(herkunftHandler({ org_einstellungen: [''] }));
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    expect(await screen.findByTitle('Bayern · gültig ab 06.12.2023')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'PZC-Liste' })).toBeDisabled());
  });

  it('nennt leere Felder „Vorgabe“ und die Gerätezeit als Wert der leeren Zeitzone (LFH-944)', async () => {
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({
      ...VOLL,
      zeitzone: null,
      zeitdarstellung: null,
      einheiten: null,
      koordinatenformat: null,
    } as never);
    const { container } = renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    // Die AutoComplete zeigt den Platzhalter als Text, nicht als Attribut.
    expect(await screen.findByText('Gerätezeit (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('Taktisch (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('Metrisch (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByText('WGS84 dezimal (Vorgabe)')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('https://nominatim.openstreetmap.org (Vorgabe)'),
    ).toBeInTheDocument();
    // Was leer gilt, sagt der Platzhalter; kein Satz erklärt das Feld (LFH-1078).
    expect(container.textContent).not.toMatch(/Leer = Vorgabe/);
    // Der Datenschutz-Hinweis steht sichtbar am Feld, nicht nur im Tooltip (Touch).
    expect(
      screen.getByText(
        'Die Einsatz-Koordinate wird an diesen Dienst gesendet. Gilt nur für diese Instanz.',
      ),
    ).toBeVisible();
    const platzhalter = [...container.querySelectorAll('[placeholder]')].map((e) =>
      e.getAttribute('placeholder'),
    );
    expect([container.textContent, ...platzhalter].join(' ')).not.toMatch(/Default|Fallback/);
  });

  // Der Knopf steht gesperrt da, mit Grund — er verschwindet nicht.
  it('ist read-only für Nicht-Admins (fuehrungskraft): Speichern-Button gesperrt, Feld disabled', async () => {
    vi.mocked(useAuth).mockReturnValue(
      authWertFixture(benutzerFixture({ id: 2, org_rolle: 'fuehrungskraft', anzeigename: 'FK' })),
    );

    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await screen.findByText('Anzeige-Konventionen');
    expect(
      within(screen.getByRole('form', { name: 'Anzeige-Konventionen' })).getByRole('button', {
        name: 'Speichern',
      }),
    ).toBeDisabled();
    expect(screen.getByLabelText(/Geocoder-URL/i)).toBeDisabled();
  });
});

/**
 * Persistenter Speicherfehler und erklärte Berechtigung. Warum hier kein Fake-Timer-Vorlauf steht,
 * steht im Kopfkommentar von `EinsatzDefaults.test.tsx`.
 */
describe('AnzeigeEinstellungen · Speicherfehler und Berechtigung (LFH-345)', () => {
  beforeEach(() => {
    alsAdmin();
    vi.mocked(ladeOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
  });

  it('meldet den Fehler an der Seite, NICHT als Toast', async () => {
    vi.mocked(speichereOrgEinstellungen).mockRejectedValue(new ApiError(422, 'Zeitzone unbekannt'));
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await aendereGeocoder();
    fireEvent.click(await knopf());
    const treffer = await screen.findByText('Zeitzone unbekannt');
    expect(treffer.closest('.ant-message')).toBeNull();
  });

  it('raeumt den Fehler beim naechsten Absenden weg', async () => {
    vi.mocked(speichereOrgEinstellungen)
      .mockRejectedValueOnce(new ApiError(422, 'Zeitzone unbekannt'))
      .mockResolvedValue({ ...VOLL } as never);
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await aendereGeocoder();
    fireEvent.click(await knopf());
    await screen.findByText('Zeitzone unbekannt');

    fireEvent.click(
      within(screen.getByRole('form', { name: 'Anzeige-Konventionen' })).getByRole('button', {
        name: 'Speichern',
      }),
    );
    await waitFor(() => expect(screen.queryByText('Zeitzone unbekannt')).not.toBeInTheDocument());
  });

  it('erklaert der Fuehrungskraft den Grund UND laesst den Knopf stehen', async () => {
    vi.mocked(speichereOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    vi.mocked(useAuth).mockReturnValue(
      authWertFixture(benutzerFixture({ id: 2, org_rolle: 'fuehrungskraft', anzeigename: 'FK' })),
    );

    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    // „Nur Ansicht · Grund“ statt eines Satzes (LFH-1078).
    expect(await screen.findByText('nur System-Admin')).toBeInTheDocument();
    expect(screen.getByText('Nur Ansicht')).toBeInTheDocument();
    expect(
      within(screen.getByRole('form', { name: 'Anzeige-Konventionen' })).getByRole('button', {
        name: 'Speichern',
      }),
    ).toBeDisabled();
  });

  it('schweigt ueber Berechtigungen, wenn welche da sind', async () => {
    vi.mocked(speichereOrgEinstellungen).mockResolvedValue({ ...VOLL } as never);
    renderMitProviders(<AnzeigeEinstellungen />, { datenRouter: true });

    await screen.findByText('Anzeige-Konventionen');
    expect(screen.queryByText('Nur Ansicht')).not.toBeInTheDocument();
  });
});
