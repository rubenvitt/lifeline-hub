import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { AnmeldeEintrag, BenutzerAnzeige, Zugangsaenderung } from '../api/types';
import { ZUGANGSPROTOKOLL_SEITE } from '../api/zugangsprotokoll';
import { meHandler, server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { adminFixture, benutzerFixture } from '../test/fixtures';
import ZugangsprotokollPage, { parseZugangsprotokollFilter } from './ZugangsprotokollPage';
import { tippeZeit, zeitFeld } from '../test/zeitEingabe';
import { mitProzessZone } from '../test/prozessZone';

/** Zugangsprotokoll der Verwaltung (LFH-1097). */

const ME_ADMIN = adminFixture();
const ME_FK = benutzerFixture({ id: 2, anzeigename: 'FK', org_rolle: 'fuehrungskraft' });

const AENDERUNGEN: Zugangsaenderung[] = [
  {
    id: 12,
    zeitpunkt: '2026-10-08 09:00:00',
    aktion: 'rolle_geaendert',
    akteur_id: 1,
    akteur_name: 'admin',
    ziel_benutzer_id: 5,
    ziel: 'marlene',
    detail: 'system_rolle: keiner → admin',
    peer_ip: '203.0.113.5',
  },
  {
    id: 11,
    zeitpunkt: '2026-10-07 09:00:00',
    aktion: 'anmeldeweg_deaktiviert',
    akteur_id: 1,
    akteur_name: 'admin',
    ziel: 'oidc',
  },
];

const ANMELDUNGEN: AnmeldeEintrag[] = [
  {
    id: 40,
    zeitpunkt: '2026-10-08 07:00:00',
    ereignis: 'login_fehlgeschlagen',
    benutzername: 'root',
    peer_ip: '198.51.100.9',
    provider: 'passwort',
  },
];

function Ort() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="Ort">{pathname + search}</output>
      {/* Wie der Menüeintrag: dieselbe Seite ohne Filter. */}
      <button type="button" onClick={() => navigate('/admin/zugangsprotokoll')}>
        Menü
      </button>
    </>
  );
}

/** Fängt die Abfragen beider Routen; liefert die gesehenen Suchparameter je Route. */
function zeige(
  me: BenutzerAnzeige = ME_ADMIN,
  route = '/admin/zugangsprotokoll',
  aenderungen: Zugangsaenderung[] = AENDERUNGEN,
) {
  const gesehen = { anmeldungen: [] as URLSearchParams[], aenderungen: [] as URLSearchParams[] };
  server.use(
    meHandler(me),
    http.get('/api/users', () => HttpResponse.json([ME_ADMIN])),
    http.get('/api/access-log/access-changes', ({ request }) => {
      const p = new URL(request.url).searchParams;
      gesehen.aenderungen.push(p);
      return HttpResponse.json(p.get('vor_id') ? [] : aenderungen);
    }),
    http.get('/api/access-log/logins', ({ request }) => {
      gesehen.anmeldungen.push(new URL(request.url).searchParams);
      return HttpResponse.json(ANMELDUNGEN);
    }),
  );
  renderMitProviders(
    <>
      <Routes>
        <Route path="/admin/zugangsprotokoll" element={<ZugangsprotokollPage />} />
        <Route path="/admin/uebersicht" element={<span>Übersicht</span>} />
      </Routes>
      <Ort />
    </>,
    { route },
  );
  return gesehen;
}

async function tabelle(): Promise<HTMLElement> {
  await screen.findAllByRole('table');
  return document.querySelector<HTMLElement>('.ant-table')!;
}

describe('ZugangsprotokollPage', () => {
  // Ohne Org-Zone gilt die Browserzone; die DTG-Erwartungen sind Berliner Zeit (LLH-1411).
  mitProzessZone('Europe/Berlin');

  it('zeigt die Admin-Spur als Vorgabe, mit Aktion als Wort und ohne DB-id', async () => {
    zeige();
    const t = await tabelle();
    expect(await within(t).findByText('Rolle geändert')).toBeInTheDocument();
    expect(within(t).getByText('marlene')).toBeInTheDocument();
    // Ein Detail von vor LFH-1152 steht unverändert.
    expect(within(t).getByText('system_rolle: keiner → admin')).toBeInTheDocument();
    // Ein Anmeldeweg als Ziel steht mit seinem Namen, nicht als id.
    expect(within(t).getByText('SSO')).toBeInTheDocument();
    expect(t).not.toHaveTextContent('anmeldeweg_deaktiviert');
    expect(screen.queryByText('Ältere laden')).not.toBeInTheDocument();
  });

  it('zeigt Angaben in Klartext: Rollen wie im Dialog, Anmeldezeit als DTG der Org (LFH-1152)', async () => {
    zeige(ME_ADMIN, '/admin/zugangsprotokoll', [
      {
        id: 22,
        zeitpunkt: '2026-10-10 12:20:00',
        aktion: 'sitzung_beendet',
        akteur_name: 'admin',
        ziel_benutzer_id: 5,
        ziel: 'marlene',
        angaben: { geraet: 'Safari · iPadOS', angemeldet_at: '2026-10-10 12:13:34' },
      },
      {
        id: 21,
        zeitpunkt: '2026-10-09 09:00:00',
        aktion: 'rolle_geaendert',
        akteur_name: 'admin',
        ziel_benutzer_id: 5,
        ziel: 'marlene',
        angaben: { org_rolle_vorher: 'keine', org_rolle: 'fuehrungskraft' },
      },
      {
        id: 20,
        zeitpunkt: '2026-10-08 09:00:00',
        aktion: 'benutzer_angelegt',
        akteur_name: 'admin',
        ziel_benutzer_id: 5,
        ziel: 'marlene',
        angaben: { system_rolle: 'keiner', org_rolle: 'keine' },
      },
    ]);
    const t = await tabelle();
    // Europe/Berlin (Prozesszone des Blocks): 12:13:34 UTC ist 14:13 Ortszeit.
    expect(
      await within(t).findByText('Safari · iPadOS, angemeldet 101413okt26'),
    ).toBeInTheDocument();
    expect(
      within(t).getByText('Rolle in der Organisation: Keine → Führungskraft der Organisation'),
    ).toBeInTheDocument();
    expect(
      within(t).getByText('Rolle in der Verwaltung: Keine, Rolle in der Organisation: Keine'),
    ).toBeInTheDocument();
    expect(t).not.toHaveTextContent('fuehrungskraft');
    expect(t).not.toHaveTextContent('2026-10-10 12:13:34');
  });

  it('wechselt über die Segmentleiste auf die Anmeldespur und schreibt sie in die URL', async () => {
    const gesehen = zeige();
    await within(await tabelle()).findByText('Rolle geändert');
    await userEvent.click(screen.getByRole('radio', { name: 'Anmeldungen' }));
    const t = await tabelle();
    expect(await within(t).findByText('Anmeldung fehlgeschlagen')).toBeInTheDocument();
    expect(within(t).getByText('root')).toBeInTheDocument();
    expect(within(t).getByText('Passwort')).toBeInTheDocument();
    expect(screen.getByLabelText('Ort')).toHaveTextContent('spur=anmeldungen');
    expect(gesehen.anmeldungen).toHaveLength(1);
  });

  it('übernimmt Filter aus der URL in die Anfrage, Unbrauchbares fällt weg', async () => {
    const gesehen = zeige(
      ME_ADMIN,
      '/admin/zugangsprotokoll?aktion=rolle_geaendert&konto=marlene&von=2026-10-01%2000:00:00&ereignis=logout',
    );
    await within(await tabelle()).findByText('Rolle geändert');
    const p = gesehen.aenderungen[0];
    expect(p.get('aktion')).toBe('rolle_geaendert');
    expect(p.get('konto')).toBe('marlene');
    expect(p.get('von')).toBe('2026-10-01 00:00:00');
    // `ereignis` gehört zur anderen Spur.
    expect(p.has('ereignis')).toBe(false);
    expect(p.get('limit')).toBe(String(ZUGANGSPROTOKOLL_SEITE));
  });

  it('LLH-1077: „von“ und „bis“ sind ein Zeitraum — „bis“ ohne Tag liegt am Tag von „von“', async () => {
    const gesehen = zeige();
    await within(await tabelle()).findByText('Rolle geändert');
    const user = userEvent.setup();
    await tippeZeit(user, zeitFeld('von'), '011200okt26');
    await tippeZeit(user, zeitFeld('bis'), '1500');
    await waitFor(() =>
      expect(gesehen.aenderungen.some((p) => p.has('von') && p.has('bis'))).toBe(true),
    );
    const p = [...gesehen.aenderungen].reverse().find((q) => q.has('von') && q.has('bis'))!;
    const von = dayjs.utc(p.get('von')!);
    const bis = dayjs.utc(p.get('bis')!);
    expect(bis.diff(von, 'minute')).toBe(180);
    expect(screen.getByLabelText('Ort')).toHaveTextContent('bis=');
  });

  it('entprellt das Kontofeld und lädt dann mit dem Konto', async () => {
    const gesehen = zeige();
    await within(await tabelle()).findByText('Rolle geändert');
    fireEvent.change(screen.getByRole('combobox', { name: 'Konto' }), {
      target: { value: 'marlene' },
    });
    await waitFor(() =>
      expect(gesehen.aenderungen.some((p) => p.get('konto') === 'marlene')).toBe(true),
    );
    expect(screen.getByLabelText('Ort')).toHaveTextContent('konto=marlene');
  });

  it('behält ein getipptes Konto über einen schnellen Spurwechsel', async () => {
    const gesehen = zeige();
    await within(await tabelle()).findByText('Rolle geändert');
    fireEvent.change(screen.getByRole('combobox', { name: 'Konto' }), {
      target: { value: 'marlene' },
    });
    await userEvent.click(screen.getByRole('radio', { name: 'Anmeldungen' }));
    await waitFor(() =>
      expect(gesehen.anmeldungen.some((p) => p.get('konto') === 'marlene')).toBe(true),
    );
    expect(screen.getByLabelText('Ort')).toHaveTextContent('spur=anmeldungen');
    expect(screen.getByRole('combobox', { name: 'Konto' })).toHaveValue('marlene');
  });

  it('leert das Kontofeld, wenn die Seite von außen ohne Filter geöffnet wird', async () => {
    zeige(ME_ADMIN, '/admin/zugangsprotokoll?konto=marlene');
    await within(await tabelle()).findByText('Rolle geändert');
    expect(screen.getByRole('combobox', { name: 'Konto' })).toHaveValue('marlene');
    await userEvent.click(screen.getByRole('button', { name: 'Menü' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Konto' })).toHaveValue(''));
  });

  it('lädt ältere Einträge über den Cursor der letzten Seite', async () => {
    const volle = Array.from({ length: ZUGANGSPROTOKOLL_SEITE }, (_, i) => ({
      ...AENDERUNGEN[1],
      id: 500 - i,
      // Konten als Ziel: ein Anmeldeweg mit unbekannter id stünde als „—“ (LFH-1152).
      ziel_benutzer_id: 1000 + i,
      ziel: `k${i}`,
    }));
    const gesehen = zeige(ME_ADMIN, '/admin/zugangsprotokoll', volle);
    await within(await tabelle()).findByText('k0');
    await userEvent.click(screen.getByRole('button', { name: 'Ältere laden' }));
    await waitFor(() =>
      expect(gesehen.aenderungen.some((p) => p.get('vor_id') === String(500 - 99))).toBe(true),
    );
  });

  /**
   * Mutationsprobe für den Stand `vorläufig` (LFH-1140): bis die Antwort auf einen Filterwechsel da
   * ist, stehen die alten Zeilen. Wäre schon das der neue Stand, fröre die Sicht unter dem Zeiger die
   * alte Folge ein, und die Antwort käme als Zufluss hinter dem Sammelbanner an.
   */
  it('zeigt die Antwort auf einen Filterwechsel sofort, auch mit dem Zeiger über der Tabelle', async () => {
    const NEU: Zugangsaenderung = { ...AENDERUNGEN[0], id: 14, ziel: 'kurt', detail: 'neu' };
    let freigeben: () => void = () => {};
    const gesehen = zeige();
    server.use(
      http.get('/api/access-log/access-changes', async ({ request }) => {
        const p = new URL(request.url).searchParams;
        gesehen.aenderungen.push(p);
        if (p.get('konto') !== 'kurt') return HttpResponse.json(AENDERUNGEN);
        await new Promise<void>((r) => (freigeben = r));
        return HttpResponse.json([NEU]);
      }),
    );
    const t = await tabelle();
    await within(t).findByText('Rolle geändert');
    // Die Maus zielt auf die Liste, getippt wird oben im Kontofeld.
    fireEvent.pointerMove(screen.getByRole('region', { name: 'Zugangsänderungen' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Konto' }), {
      target: { value: 'kurt' },
    });
    await waitFor(() =>
      expect(gesehen.aenderungen.some((p) => p.get('konto') === 'kurt')).toBe(true),
    );
    // Vorläufig: die alten Zeilen stehen noch.
    expect(within(t).getByText('marlene')).toBeInTheDocument();

    freigeben();
    expect(await within(t).findByText('kurt')).toBeInTheDocument();
    expect(within(t).queryByText('marlene')).toBeNull();
    expect(screen.queryByRole('button', { name: /neue[rn]? Eintr/ })).toBeNull();
  });

  it('leitet die Führungskraft in die Verwaltung zurück', async () => {
    zeige(ME_FK);
    expect(await screen.findByText('Übersicht')).toBeInTheDocument();
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  mitProzessZone('Europe/Berlin');
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: „nicht ladbar“ statt „Keine Zugangsänderungen“', async () => {
    setzeOnline(false);
    zeige();
    expect(await screen.findByText('Zugangsänderungen nicht ladbar')).toBeInTheDocument();
    expect(screen.queryByText('Keine Zugangsänderungen')).toBeNull();
  });
});

describe('parseZugangsprotokollFilter', () => {
  it('verwirft unbekannte Werte ganz', () => {
    const f = parseZugangsprotokollFilter(
      new URLSearchParams('spur=quatsch&von=gestern&ereignis=rolle_geaendert&konto=%20%20'),
    );
    expect(f).toEqual({
      spur: 'zugangsaenderungen',
      von: undefined,
      bis: undefined,
      konto: undefined,
      ereignis: undefined,
      aktion: undefined,
    });
  });
});
