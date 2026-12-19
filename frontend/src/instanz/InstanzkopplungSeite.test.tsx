import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../test/utils';
import { ApiError } from '../api/client';
import InstanzkopplungSeite from './InstanzkopplungSeite';
import type { InstanzUebersicht, KontoKonfliktAnzeige } from '../api/types';

vi.mock('../auth/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));
vi.mock('../api/instanz', () => ({
  loadInstanzUebersicht: vi.fn(),
  issueKopplungscode: vi.fn(),
  redeemKopplungscode: vi.fn(),
  searchInstanzenImNetz: vi.fn(),
  widerrufeKopplung: vi.fn(),
  meldeElwVerloren: vi.fn(),
  gleicheStammdatenNeuAb: vi.fn(),
  registriereUnterschriftsschluessel: vi.fn(),
  gegenzeichne: vi.fn(),
  widerrufeUnterschriftsschluessel: vi.fn(),
  confirmUnterschriftsschluessel: vi.fn(),
  rejectUnterschriftsschluessel: vi.fn(),
  verknuepfeKonto: vi.fn(),
  benenneKontoUm: vi.fn(),
}));

import { useAuth } from '../auth/AuthContext';
import {
  benenneKontoUm,
  confirmUnterschriftsschluessel,
  gegenzeichne,
  rejectUnterschriftsschluessel,
  loadInstanzUebersicht,
  issueKopplungscode,
  meldeElwVerloren,
  searchInstanzenImNetz,
  verknuepfeKonto,
  widerrufeKopplung,
  widerrufeUnterschriftsschluessel,
} from '../api/instanz';
import { adminFixture, authWertFixture, benutzerFixture } from '../test/fixtures';

const uebersicht = (teil: Partial<InstanzUebersicht> = {}): InstanzUebersicht => ({
  name: 'ELW 1 DRK Nord',
  kennung: 'k-elw',
  fingerabdruck: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH',
  protokoll: 1,
  softwarestand: '1.0.0',
  passkeys_eingerichtet: true,
  eigener_schluessel: true,
  datentraeger_bestaetigt: true,
  fuehrung_an: true,
  tls_eigen: true,
  lan_entdeckung: true,
  kopplungen: [
    {
      id: 1,
      art: 'standard',
      gegenueber_name: 'Hub Landesverband',
      gegenueber_kennung: 'k-hub',
      gegenueber_fingerabdruck: 'ZZZZ-YYYY',
      richtung: 'meldet_sich',
      gegenueber_adresse: 'https://hub.example.org',
      zustand: 'aktiv',
      protokoll: 'update_hier',
      zuletzt_gesehen_at: '2026-11-08 12:00:00',
      gegenueber_fuehrung_an: true,
      wartende_schluessel: 0,
      ohne_gueltigen_schluessel: false,
      org: {
        id: 1,
        fremde_org_name: 'DRK LV',
        fremde_org_kennung: 'k-hub/1',
        angelegt_at: '2026-11-08 11:00:00',
        stammdaten: {
          stand: 0,
          hinweise: [],
          geheimnisse_verteilt: false,
          konten_mit_geheimnis: 0,
          konto_konflikte: [],
        },
      },
      spiegel: { einsaetze: [] },
    },
  ],
  schluessel: [
    {
      id: 7,
      benutzer_name: 'Bea Admin',
      bezeichnung: 'Stick B',
      fingerabdruck: 'SSSS-TTTT',
      zustand: 'wartet_auf_gegenzeichnung',
      herkunft: 'lokal',
      eigen: false,
      erstellt_at: '2026-11-08 10:00:00',
    },
  ],
  ...teil,
});

describe('InstanzkopplungSeite', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
    vi.mocked(loadInstanzUebersicht).mockResolvedValue(uebersicht());
  });

  it('zeigt Fingerabdruck, Kopplung mit Richtung und Hinweis, Schlüssel', async () => {
    renderMitProviders(<InstanzkopplungSeite />);
    expect(await screen.findByText('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH')).toBeInTheDocument();
    expect(
      screen.getByText('Hub Landesverband · diese Instanz meldet sich dort'),
    ).toBeInTheDocument();
    expect(screen.getByText('Update nötig: diese Instanz ist zu alt')).toBeInTheDocument();
    expect(screen.getByText('Bea Admin · Stick B')).toBeInTheDocument();
  });

  // LLH-2487: Führung je Einsatz nur an einer Seite an.
  it('nennt an der Kopplung, wenn die Führung je Einsatz beim Gegenüber aus ist', async () => {
    const u = uebersicht();
    vi.mocked(loadInstanzUebersicht).mockResolvedValue({
      ...u,
      kopplungen: [{ ...u.kopplungen[0], gegenueber_fuehrung_an: false }],
    });
    renderMitProviders(<InstanzkopplungSeite />);
    expect(
      await screen.findByText('Führung je Einsatz bei Hub Landesverband aus'),
    ).toBeInTheDocument();
  });

  it('warnt, wenn das Push-Relais den Server sperrt, und sonst nicht', async () => {
    const { unmount } = renderMitProviders(<InstanzkopplungSeite />);
    await screen.findByText('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH');
    expect(screen.queryByText(/iOS-Push/)).not.toBeInTheDocument();
    unmount();

    vi.mocked(loadInstanzUebersicht).mockResolvedValue(
      uebersicht({ ios_push_relais_gesperrt_seit: '2026-11-20 08:15:00' }),
    );
    renderMitProviders(<InstanzkopplungSeite />);
    const warnung = await screen.findByText(
      /^iOS-Push: Das Relais nimmt diesen Server nicht an \(gesperrt seit \d*09:?15\)\. Bitte den Betreiber des Relais informieren\.$/,
    );
    expect(warnung).toBeVisible();
  });

  it('zeigt je Kopplung die gespiegelten und gelieferten Einsätze samt Hinweis (LLH-1492)', async () => {
    const basis = uebersicht();
    vi.mocked(loadInstanzUebersicht).mockResolvedValue({
      ...basis,
      kopplungen: [
        {
          ...basis.kopplungen[0],
          protokoll: 'passt',
          spiegel: {
            hinweis: 'Gegenüber spiegelt noch nicht (Update nötig).',
            einsaetze: [
              {
                einsatz_id: 4,
                bezeichnung: 'Hochwasser Nord',
                gespiegelt: true,
                stand: 812,
                letzter_abgleich_at: '2026-11-10 08:00:00',
                beendet: true,
                hinweis: 'Freigabestufe unbekannt',
              },
              {
                einsatz_id: 5,
                bezeichnung: 'Stadtfest',
                gespiegelt: false,
                stand: 40,
                beendet: false,
              },
            ],
          },
        },
      ],
    });
    renderMitProviders(<InstanzkopplungSeite />);
    const abschnitt = await screen.findByRole('region', { name: 'Einsätze mit Hub Landesverband' });
    expect(abschnitt).toHaveTextContent('Hochwasser Nord');
    expect(abschnitt).toHaveTextContent(
      /hier gespiegelt · Stand 812 · letzter Abgleich .* · Abgleich beendet/,
    );
    expect(abschnitt).toHaveTextContent('Freigabestufe unbekannt');
    expect(abschnitt).toHaveTextContent('Stadtfest');
    expect(abschnitt).toHaveTextContent('von hier geliefert · Stand 40 · noch kein Abgleich');
    expect(screen.getByText('Gegenüber spiegelt noch nicht (Update nötig).')).toBeInTheDocument();
  });

  it('ohne Einsatz im Abgleich steht „keine“', async () => {
    renderMitProviders(<InstanzkopplungSeite />);
    const abschnitt = await screen.findByRole('region', { name: 'Einsätze mit Hub Landesverband' });
    expect(abschnitt).toHaveTextContent('keine');
  });

  it('Code ausstellen fragt die Adresse und zeigt den Code einmal mit der gebundenen Adresse', async () => {
    vi.mocked(issueKopplungscode).mockResolvedValue({
      code: 'ABCD-EFGH-JKMN-PQRS',
      laeuft_ab_at: '2026-11-08 12:15:00',
      fingerabdruck: 'AAAA',
      art: 'standard',
      adresse: 'https://hub.example.org',
    });
    renderMitProviders(<InstanzkopplungSeite />);
    const knopf = await screen.findByRole('button', { name: /Code ausstellen/ });
    await waitFor(() => expect(knopf).not.toBeDisabled());
    await userEvent.click(knopf);
    // LLH-2233: Vor dem Ausstellen die Adresse, vorbelegt mit der des Browsers.
    const ausstellen = await screen.findByRole('dialog', { name: 'Kopplungscode ausstellen' });
    const feld = within(ausstellen).getByLabelText('Adresse dieser Instanz');
    expect(feld).toHaveValue(window.location.origin);
    await userEvent.clear(feld);
    await userEvent.type(feld, 'https://hub.example.org');
    await userEvent.click(within(ausstellen).getByRole('button', { name: 'Ausstellen' }));
    await waitFor(() =>
      expect(issueKopplungscode).toHaveBeenCalledWith({
        art: 'standard',
        adresse: 'https://hub.example.org',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Kopplungscode' });
    expect(within(dialog).getByText('ABCD-EFGH-JKMN-PQRS')).toBeInTheDocument();
    expect(within(dialog).getByText('https://hub.example.org')).toBeInTheDocument();
  });

  it('ein gescheitertes Ausstellen zeigt den Grund nur im Dialog', async () => {
    vi.mocked(issueKopplungscode).mockRejectedValue(
      new ApiError(400, 'Adresse ist keine gültige URL.'),
    );
    renderMitProviders(<InstanzkopplungSeite />);
    const knopf = await screen.findByRole('button', { name: /Code ausstellen/ });
    await waitFor(() => expect(knopf).not.toBeDisabled());
    await userEvent.click(knopf);
    const ausstellen = await screen.findByRole('dialog', { name: 'Kopplungscode ausstellen' });
    await userEvent.click(within(ausstellen).getByRole('button', { name: 'Ausstellen' }));
    expect(
      await within(ausstellen).findByText('Adresse ist keine gültige URL.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Adresse ist keine gültige URL.')).toHaveLength(1);
  });

  it('Code ausstellen ohne Adresse schickt nichts', async () => {
    renderMitProviders(<InstanzkopplungSeite />);
    const knopf = await screen.findByRole('button', { name: /Code ausstellen/ });
    await waitFor(() => expect(knopf).not.toBeDisabled());
    await userEvent.click(knopf);
    const ausstellen = await screen.findByRole('dialog', { name: 'Kopplungscode ausstellen' });
    await userEvent.clear(within(ausstellen).getByLabelText('Adresse dieser Instanz'));
    await userEvent.click(within(ausstellen).getByRole('button', { name: 'Ausstellen' }));
    expect(
      await within(ausstellen).findByText(/Adresse/, { selector: '.ant-form-item-explain-error' }),
    ).toBeInTheDocument();
    expect(issueKopplungscode).not.toHaveBeenCalled();
  });

  it('ohne eigenen Schlüssel ist Code ausstellen gesperrt und sagt warum', async () => {
    vi.mocked(loadInstanzUebersicht).mockResolvedValue(uebersicht({ eigener_schluessel: false }));
    renderMitProviders(<InstanzkopplungSeite />);
    expect(
      await screen.findByText('Erst einen eigenen Unterschriftsschlüssel registrieren'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Code ausstellen/ })).toBeDisabled();
  });

  it('Gegenzeichnen ruft die Zeremonie für den wartenden Schlüssel', async () => {
    vi.mocked(gegenzeichne).mockResolvedValue({
      ...uebersicht().schluessel[0],
      zustand: 'gueltig',
    });
    renderMitProviders(<InstanzkopplungSeite />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aktionen zum Schlüssel Stick B von Bea Admin' }),
    );
    await userEvent.click(await screen.findByText('Gegenzeichnen'));
    await waitFor(() => expect(gegenzeichne).toHaveBeenCalledWith(7));
  });

  it.each([
    {
      was: 'Kopplung',
      menue: 'Aktionen zur Kopplung mit Hub Landesverband',
      eintrag: 'Widerrufen …',
      dialog: 'Kopplung mit Hub Landesverband widerrufen?',
      anfrage: widerrufeKopplung,
    },
    {
      was: 'Schlüssel',
      menue: 'Aktionen zum Schlüssel Stick B von Bea Admin',
      eintrag: 'Widerrufen …',
      dialog: 'Schlüssel Stick B von Bea Admin widerrufen?',
      anfrage: widerrufeUnterschriftsschluessel,
    },
  ])('Widerruf ($was): solange er läuft, führt kein Knopf aus dem Dialog', async (fall) => {
    let ablehnen: (e: Error) => void = () => {};
    vi.mocked(fall.anfrage).mockReturnValue(
      new Promise<never>((_, reject) => {
        ablehnen = reject;
      }),
    );
    renderMitProviders(<InstanzkopplungSeite />);
    await userEvent.click(await screen.findByRole('button', { name: fall.menue }));
    await userEvent.click(await screen.findByText(fall.eintrag));
    const dialog = await screen.findByRole('dialog', { name: fall.dialog });
    await userEvent.click(within(dialog).getByRole('button', { name: /Widerrufen/ }));
    await waitFor(() => expect(fall.anfrage).toHaveBeenCalled());
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /close|schließen/i })).toBeDisabled();
    ablehnen(new Error('Gegenstelle lehnt ab'));
    expect(await within(dialog).findByText('Nicht widerrufen')).toBeInTheDocument();
  });

  describe('wartender Schlüssel vom Gegenüber (LLH-1605)', () => {
    const wartend = {
      id: 9,
      benutzer_name: 'Carl Hub',
      bezeichnung: 'Stick C',
      fingerabdruck: 'ABCD-EFGH-JKMN-PQRS',
      zustand: 'wartet_auf_bestaetigung' as const,
      herkunft: 'gegenueber' as const,
      eigen: false,
      erstellt_at: '2026-11-09 08:00:00',
      fremde_org_name: 'DRK LV',
      gegengezeichnet_von: 'Anna Hub',
      unterzeichner_fingerabdruck: 'WXYZ-1234',
      erklaert_at: '2026-11-09 07:59:00',
    };
    beforeEach(() => {
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(
        uebersicht({ schluessel: [...uebersicht().schluessel, wartend] }),
      );
    });

    const oeffneBestaetigen = async () => {
      renderMitProviders(<InstanzkopplungSeite />);
      await userEvent.click(
        await screen.findByRole('button', { name: 'Aktionen zum Schlüssel Stick C von Carl Hub' }),
      );
      await userEvent.click(await screen.findByText('Bestätigen …'));
      return screen.findByRole('dialog', { name: 'Schlüssel von Carl Hub bestätigen' });
    };

    it('Bestätigen zeigt die Angaben und schickt die vier Zeichen', async () => {
      vi.mocked(confirmUnterschriftsschluessel).mockResolvedValue({
        ...wartend,
        zustand: 'gueltig',
      });
      const dialog = await oeffneBestaetigen();
      expect(within(dialog).getByText('ABCD-EFGH-JKMN-PQRS')).toBeInTheDocument();
      expect(within(dialog).getByText(/Anna Hub/)).toBeInTheDocument();
      expect(within(dialog).getByText(/WXYZ-1234/)).toBeInTheDocument();
      await userEvent.type(within(dialog).getByLabelText(/Letzte vier Zeichen/), 'pqrs');
      await userEvent.click(within(dialog).getByRole('button', { name: /Bestätigen/ }));
      await waitFor(() => expect(confirmUnterschriftsschluessel).toHaveBeenCalledWith(9, 'PQRS'));
    });

    it('falsche Zeichen: der Grund steht im Dialog', async () => {
      vi.mocked(confirmUnterschriftsschluessel).mockRejectedValue(
        new Error('Die Zeichen passen nicht zum Fingerabdruck.'),
      );
      const dialog = await oeffneBestaetigen();
      await userEvent.type(within(dialog).getByLabelText(/Letzte vier Zeichen/), 'AAAA');
      await userEvent.click(within(dialog).getByRole('button', { name: /Bestätigen/ }));
      expect(await within(dialog).findByText('Nicht bestätigt')).toBeInTheDocument();
    });

    it('Zurückweisen fragt nach und ruft die Route', async () => {
      vi.mocked(rejectUnterschriftsschluessel).mockResolvedValue({
        ...wartend,
        zustand: 'abgelehnt',
      });
      renderMitProviders(<InstanzkopplungSeite />);
      await userEvent.click(
        await screen.findByRole('button', { name: 'Aktionen zum Schlüssel Stick C von Carl Hub' }),
      );
      await userEvent.click(await screen.findByText('Zurückweisen …'));
      const dialog = await screen.findByRole('dialog', {
        name: 'Schlüssel Stick C von Carl Hub zurückweisen?',
      });
      expect(rejectUnterschriftsschluessel).not.toHaveBeenCalled();
      await userEvent.click(within(dialog).getByRole('button', { name: /Zurückweisen/ }));
      await waitFor(() => expect(rejectUnterschriftsschluessel).toHaveBeenCalledWith(9));
    });
  });

  it('ohne Admin-Rolle nur Ansicht', async () => {
    vi.mocked(useAuth).mockReturnValue(
      authWertFixture(benutzerFixture({ org_rolle: 'fuehrungskraft' })),
    );
    renderMitProviders(<InstanzkopplungSeite />);
    expect(await screen.findByText(/nur System-Admin/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Code ausstellen/ })).not.toBeInTheDocument();
  });

  it('ein späterer Fehlschlag des Abrufs blendet vorhandene Daten nicht aus', async () => {
    vi.mocked(loadInstanzUebersicht)
      .mockResolvedValueOnce(uebersicht())
      .mockRejectedValue(new Error('offline'));
    const { client } = renderMitProviders(<InstanzkopplungSeite />);
    expect(await screen.findByText('Bea Admin · Stick B')).toBeInTheDocument();
    await client.refetchQueries();
    await waitFor(() => expect(loadInstanzUebersicht).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Bea Admin · Stick B')).toBeInTheDocument();
    expect(screen.queryByText('Instanzkopplung nicht ladbar')).not.toBeInTheDocument();
  });

  it('ELW verloren: Rückfrage nennt die Konten, Bestätigen meldet (LLH-1493)', async () => {
    const elw = {
      ...uebersicht().kopplungen[0],
      id: 9,
      gegenueber_name: 'ELW 1',
      richtung: 'wird_gemeldet' as const,
      protokoll: 'passt' as const,
      org: {
        ...uebersicht().kopplungen[0].org,
        stammdaten: {
          stand: 0,
          hinweise: [],
          geheimnisse_verteilt: true,
          konten_mit_geheimnis: 3,
          konto_konflikte: [],
        },
      },
    };
    vi.mocked(loadInstanzUebersicht).mockResolvedValue(uebersicht({ kopplungen: [elw] }));
    vi.mocked(meldeElwVerloren).mockResolvedValue({ kopplung: elw, konten: 3 });
    renderMitProviders(<InstanzkopplungSeite />);
    expect(await screen.findByText('Kontogeheimnisse dort: 3 Konten')).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aktionen zur Kopplung mit ELW 1' }),
    );
    await userEvent.click(await screen.findByText('ELW verloren …'));
    const dialog = await screen.findByRole('dialog', { name: 'ELW 1 als verloren melden?' });
    expect(within(dialog).getByText(/Die 3 Konten, deren Passwort dort lag/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Als verloren melden' }));
    await waitFor(() => expect(meldeElwVerloren).toHaveBeenCalledWith(9));
  });

  it.each([
    { konten: 2, verloren: true },
    { konten: 0, verloren: false },
  ])(
    'nach dem Widerruf: „ELW verloren“ nur, solange dort Passwörter gelten ($konten Konten)',
    async ({ konten, verloren }) => {
      const elw = {
        ...uebersicht().kopplungen[0],
        id: 9,
        gegenueber_name: 'ELW 1',
        richtung: 'wird_gemeldet' as const,
        protokoll: 'passt' as const,
        org: {
          ...uebersicht().kopplungen[0].org,
          widerrufen_at: '2026-11-09 10:00:00',
          stammdaten: {
            stand: 0,
            hinweise: [],
            geheimnisse_verteilt: true,
            konten_mit_geheimnis: konten,
            konto_konflikte: [],
          },
        },
      };
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(uebersicht({ kopplungen: [elw] }));
      renderMitProviders(<InstanzkopplungSeite />);
      expect((await screen.findAllByText(/ELW 1/)).length).toBeGreaterThan(0);
      const menue = screen.queryByRole('button', { name: 'Aktionen zur Kopplung mit ELW 1' });
      if (!verloren) {
        expect(menue).not.toBeInTheDocument();
        return;
      }
      await userEvent.click(menue!);
      expect(await screen.findByText('ELW verloren …')).toBeInTheDocument();
      expect(screen.queryByText('Widerrufen …')).not.toBeInTheDocument();
    },
  );

  describe('gleichnamiges Konto am ELW (LLH-2489)', () => {
    const mitKonflikten = (konto_konflikte: KontoKonfliktAnzeige[]) => {
      const basis = uebersicht();
      const k = basis.kopplungen[0];
      return uebersicht({
        kopplungen: [
          {
            ...k,
            protokoll: 'passt',
            org: { ...k.org, stammdaten: { ...k.org.stammdaten, konto_konflikte } },
          },
        ],
      });
    };
    const anna: KontoKonfliktAnzeige = {
      schluessel: '7',
      benutzername: 'anna',
      anzeigename: 'Anna Meier',
      system_rolle: 'keiner',
      org_rolle: 'fuehrungskraft',
      lokal: {
        id: 5,
        anzeigename: 'Anna M.',
        system_rolle: 'keiner',
        org_rolle: 'keine',
        aktiv: true,
      },
    };

    it('Verknüpfen fragt mit beiden Seiten nach und schickt den Schlüssel', async () => {
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(mitKonflikten([anna]));
      vi.mocked(verknuepfeKonto).mockResolvedValue(uebersicht().kopplungen[0]);
      renderMitProviders(<InstanzkopplungSeite />);
      expect(await screen.findByText('Konto „anna“ ist hier schon vergeben.')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Verknüpfen …' }));
      const dialog = await screen.findByRole('dialog', { name: 'Konto „anna“ verknüpfen?' });
      expect(within(dialog).getByText('Anna M.')).toBeInTheDocument();
      expect(within(dialog).getByText('Anna Meier')).toBeInTheDocument();
      expect(within(dialog).getByText('Am Hub Landesverband')).toBeInTheDocument();
      expect(within(dialog).getByText(/Die Sitzungen des Kontos enden\./)).toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Verknüpfen' }));
      await waitFor(() => expect(verknuepfeKonto).toHaveBeenCalledWith(1, '7'));
    });

    it('Umbenennen schickt den neuen Namen ohne Leerzeichen', async () => {
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(mitKonflikten([anna]));
      vi.mocked(benenneKontoUm).mockResolvedValue(uebersicht().kopplungen[0]);
      renderMitProviders(<InstanzkopplungSeite />);
      await userEvent.click(await screen.findByRole('button', { name: 'Umbenennen …' }));
      const dialog = await screen.findByRole('dialog', { name: 'Konto „anna“ umbenennen' });
      await userEvent.type(within(dialog).getByLabelText('Neuer Benutzername'), '  anna.elw ');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Umbenennen' }));
      await waitFor(() => expect(benenneKontoUm).toHaveBeenCalledWith(1, '7', 'anna.elw'));
    });

    it('das eigene Konto ist nicht verknüpfbar und sagt warum', async () => {
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(
        mitKonflikten([{ ...anna, lokal: { ...anna.lokal!, id: 1 } }]),
      );
      renderMitProviders(<InstanzkopplungSeite />);
      expect(await screen.findByRole('button', { name: 'Verknüpfen …' })).toBeDisabled();
      expect(screen.getByText('Verknüpfen gesperrt: eigenes Konto')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Umbenennen …' })).toBeEnabled();
    });

    it('mit Sperre oder ohne Admin-Rolle gibt es keinen Knopf', async () => {
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(
        mitKonflikten([
          { ...anna, lokal: undefined, sperre: 'Gehört zu einer anderen Organisation' },
        ]),
      );
      const { unmount } = renderMitProviders(<InstanzkopplungSeite />);
      expect(await screen.findByText('Gehört zu einer anderen Organisation')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Verknüpfen …' })).not.toBeInTheDocument();
      unmount();

      vi.mocked(useAuth).mockReturnValue(authWertFixture(benutzerFixture()));
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(mitKonflikten([anna]));
      renderMitProviders(<InstanzkopplungSeite />);
      expect(await screen.findByText('Konto „anna“ ist hier schon vergeben.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Umbenennen …' })).not.toBeInTheDocument();
    });
  });

  describe('Direktkopplung vor Ort (LLH-1497)', () => {
    const vorOrt = {
      ...uebersicht().kopplungen[0],
      id: 4,
      art: 'vor_ort' as const,
      gegenueber_name: 'ELW 2',
      richtung: 'wird_gemeldet' as const,
      protokoll: 'passt' as const,
      zertifikat: 'gegenstelle_kennt_aelteres' as const,
    };

    it('Code vor Ort stellt einen Code der Art vor Ort aus und erklärt ihn', async () => {
      vi.mocked(issueKopplungscode).mockResolvedValue({
        code: 'ABCD-EFGH-JKMN-PQRS',
        laeuft_ab_at: '2026-11-08 12:15:00',
        fingerabdruck: 'AAAA',
        art: 'vor_ort',
      });
      renderMitProviders(<InstanzkopplungSeite />);
      const knopf = await screen.findByRole('button', { name: /Code vor Ort/ });
      await waitFor(() => expect(knopf).not.toBeDisabled());
      await userEvent.click(knopf);
      await waitFor(() => expect(issueKopplungscode).toHaveBeenCalledWith({ art: 'vor_ort' }));
      const dialog = await screen.findByRole('dialog', { name: 'Kopplungscode' });
      expect(within(dialog).getByText(/Direktkopplung vor Ort/)).toBeInTheDocument();
    });

    it('ohne eigenes TLS ist Code vor Ort gesperrt', async () => {
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(uebersicht({ tls_eigen: false }));
      renderMitProviders(<InstanzkopplungSeite />);
      const ausstellen = await screen.findByRole('button', { name: /Code ausstellen/ });
      await waitFor(() => expect(ausstellen).not.toBeDisabled());
      expect(screen.getByRole('button', { name: /Code vor Ort/ })).toBeDisabled();
    });

    it('zeigt Chip und Zertifikat und bietet weder Stammdaten noch ELW verloren an', async () => {
      vi.mocked(loadInstanzUebersicht).mockResolvedValue(uebersicht({ kopplungen: [vorOrt] }));
      renderMitProviders(<InstanzkopplungSeite />);
      expect(await screen.findByText('vor Ort')).toBeInTheDocument();
      expect(
        screen.getByText('Gegenstelle kennt ein älteres Zertifikat dieser Instanz'),
      ).toBeInTheDocument();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Aktionen zur Kopplung mit ELW 2' }),
      );
      expect(await screen.findByText('Widerrufen …')).toBeInTheDocument();
      expect(screen.queryByText('ELW verloren …')).not.toBeInTheDocument();
      expect(screen.queryByText('Stammdaten erneut abgleichen')).not.toBeInTheDocument();
    });

    const gefunden = {
      kennung: 'k-1',
      name: 'ELW 1',
      fingerabdruck: 'AB12',
      protokoll: 3,
      adressen: ['https://10.0.0.2:8443', 'https://10.0.1.2:8443'],
      gekoppelt: false,
      mehrfach: false,
    };

    async function imNetzSuchen(liste: (typeof gefunden)[], gekuerzt = false) {
      vi.mocked(searchInstanzenImNetz).mockResolvedValue({ aus: false, gefunden: liste, gekuerzt });
      renderMitProviders(<InstanzkopplungSeite />);
      await userEvent.click(await screen.findByRole('button', { name: 'Code einlösen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Code einlösen' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Im Netz suchen' }));
      expect(await within(dialog).findAllByText('AB12 · Protokoll 3')).toHaveLength(liste.length);
      return dialog;
    }

    it('Im Netz suchen listet Instanzen, jede Adresse hat ihren eigenen Knopf', async () => {
      const dialog = await imNetzSuchen([gefunden]);
      expect(within(dialog).getAllByRole('button', { name: /übernehmen$/ })).toHaveLength(2);
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'https://10.0.1.2:8443 übernehmen' }),
      );
      expect(within(dialog).getByLabelText('Adresse der anderen Instanz')).toHaveValue(
        'https://10.0.1.2:8443',
      );
      expect(within(dialog).queryByText(/Mehrfach angekündigt/)).not.toBeInTheDocument();
    });

    it('sagt unter einer gekürzten Liste, dass nicht alle gezeigt sind', async () => {
      const dialog = await imNetzSuchen([gefunden], true);
      expect(within(dialog).getByText('Nicht alle gezeigt')).toBeInTheDocument();
    });

    it('zeigt den Hinweis nicht, wenn die Liste vollständig ist', async () => {
      const dialog = await imNetzSuchen([gefunden]);
      expect(within(dialog).queryByText('Nicht alle gezeigt')).not.toBeInTheDocument();
    });

    it('warnt, wenn dieselbe Instanz mehrfach angekündigt ist', async () => {
      const dialog = await imNetzSuchen([{ ...gefunden, mehrfach: true }]);
      expect(
        within(dialog).getByText('Mehrfach angekündigt – Adresse vor dem Übernehmen prüfen.'),
      ).toBeInTheDocument();
    });

    it('zwei gleiche Ankündigungen aus verschiedenen Quellen stehen beide da', async () => {
      const fehler = vi.spyOn(console, 'error');
      const dialog = await imNetzSuchen([
        { ...gefunden, mehrfach: true },
        { ...gefunden, mehrfach: true },
      ]);
      expect(within(dialog).getAllByText(/Mehrfach angekündigt/)).toHaveLength(2);
      expect(fehler.mock.calls.flat().join(' ')).not.toMatch(/same key/);
      fehler.mockRestore();
    });

    it('ohne Adresse gibt es nichts zu übernehmen', async () => {
      vi.mocked(searchInstanzenImNetz).mockResolvedValue({
        aus: false,
        gefunden: [{ ...gefunden, adressen: [] }],
        gekuerzt: false,
      });
      renderMitProviders(<InstanzkopplungSeite />);
      await userEvent.click(await screen.findByRole('button', { name: 'Code einlösen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Code einlösen' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Im Netz suchen' }));
      expect(
        await within(dialog).findByText('AB12 · ohne Adresse · Protokoll 3'),
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByRole('button', { name: /übernehmen$/i }),
      ).not.toBeInTheDocument();
    });

    it('ohne LAN-Entdeckung sagt die Liste, dass sie aus ist', async () => {
      vi.mocked(searchInstanzenImNetz).mockResolvedValue({
        aus: true,
        gefunden: [],
        gekuerzt: false,
      });
      renderMitProviders(<InstanzkopplungSeite />);
      await userEvent.click(await screen.findByRole('button', { name: 'Code einlösen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Code einlösen' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Im Netz suchen' }));
      expect(await within(dialog).findByText(/LAN-Entdeckung ist aus/)).toBeInTheDocument();
    });
  });
});
