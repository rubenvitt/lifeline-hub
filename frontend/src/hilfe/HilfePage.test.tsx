import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { meHandler, server } from '../test/server';
import { benutzerFixture } from '../test/fixtures';
import { merkeRouten } from '../rueckmeldung/adresse';
import { merkeGeraet } from '../geraet/geraetMarke';
import { merkeLetztenOrt } from '../einsatz/letzterOrt';
import { waehle } from '../test/auswahlListe';
import { renderMitProviders } from '../test/utils';
import HilfePage from './HilfePage';
import { KAPITEL, kapitelDerGruppe } from './kapitel';

/**
 * Hilfe (LFH-1096, Spec `anwenderdoku`): ohne Anmeldung lesbar, Mappe je Gruppe, einzelnes
 * Kapitel, Rückweg nach Sitzung, Druck ohne Organisation.
 */

function Ort() {
  const ort = useLocation();
  return <output data-testid="ort">{ort.pathname + ort.search}</output>;
}

function zeige(route: string) {
  return renderMitProviders(
    <>
      <Routes>
        <Route path="/hilfe" element={<HilfePage />} />
        <Route path="/hilfe/:kapitel" element={<HilfePage />} />
        <Route path="*" element={null} />
      </Routes>
      <Ort />
    </>,
    { route },
  );
}

const inhalt = () => document.querySelector<HTMLElement>('[data-lfh="druckwurzel"]')!;
const titel = () =>
  within(inhalt())
    .queryAllByRole('heading', { level: 2 })
    .map((h) => h.textContent);

let drucke: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  drucke = vi.spyOn(window, 'print').mockImplementation(() => {});
});
afterEach(() => drucke.mockRestore());

describe('HilfePage', () => {
  it('zeigt ohne Kapitel alle Kapitel der Gruppe „Alle“ in ihrer Reihenfolge', async () => {
    zeige('/hilfe');
    await waitFor(() => expect(titel()).toEqual(kapitelDerGruppe('alle').map((k) => k.titel)));
    expect(screen.getByRole('button', { name: 'Zur Anmeldung' })).toBeInTheDocument();
  });

  it('zeigt mit Kapitel nur dieses', async () => {
    const k = KAPITEL[KAPITEL.length - 1];
    zeige(`/hilfe/${k.slug}`);
    await waitFor(() => expect(titel()).toEqual([k.titel]));
  });

  it('filtert nach der Gruppe aus der Adresse', async () => {
    zeige('/hilfe?gruppe=administration');
    await waitFor(() =>
      expect(titel()).toEqual(kapitelDerGruppe('administration').map((k) => k.titel)),
    );
    const navi = screen.getByRole('navigation', { name: 'Kapitel' });
    for (const k of KAPITEL.filter((k) => !k.gruppen.includes('administration'))) {
      expect(within(navi).queryByText(k.titel)).toBeNull();
    }
  });

  it('wechselt über die Kapitelliste und behält die Gruppe', async () => {
    const k = kapitelDerGruppe('administration')[0];
    zeige('/hilfe?gruppe=administration');
    await userEvent.click(
      within(screen.getByRole('navigation', { name: 'Kapitel' })).getByText(k.titel),
    );
    expect(screen.getByTestId('ort')).toHaveTextContent(`/hilfe/${k.slug}?gruppe=administration`);
  });

  it('folgt einem Kapitel-Link im Text in der Seite und behält die Gruppe', async () => {
    zeige('/hilfe/geraet-verloren?gruppe=administration');
    const link = await within(inhalt()).findByRole('link', { name: 'Arbeiten ohne Netz' });
    expect(link).toHaveAttribute('href', '/hilfe/ohne-netz?gruppe=administration');
    await userEvent.click(link);
    expect(screen.getByTestId('ort')).toHaveTextContent('/hilfe/ohne-netz?gruppe=administration');
  });

  it('zeigt die Bilder eines Kapitels aus dem Bundle, verzögert geladen (LFH-1128)', async () => {
    const k = KAPITEL.find((k) => /!\[[^\]]+\]\(\.\.\/bilder\//.test(k.text));
    expect(k, 'kein Kapitel mit Bild (Muster „Anmelden und Abmelden“)').toBeDefined();
    const verweise = [...k!.text.matchAll(/!\[([^\]]+)\]\(([^)]+)\)/g)];
    zeige(`/hilfe/${k!.slug}`);
    const bilder = await within(inhalt()).findAllByRole('img');
    expect(bilder.map((b) => b.getAttribute('alt'))).toEqual(verweise.map((v) => v[1]));
    for (const b of bilder) {
      expect(b.getAttribute('src'), 'gebaute Adresse statt des Pfads aus dem Kapitel').not.toMatch(
        /^\.\.\/bilder\//,
      );
      expect(b).toHaveAttribute('loading', 'lazy');
      expect(b).toHaveClass('hilfe-bild');
    }
  });

  it('nennt ein unbekanntes Kapitel und führt zurück zur Mappe', async () => {
    zeige('/hilfe/gibt-es-nicht');
    expect(await screen.findByText('Kapitel nicht gefunden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Drucken/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Alle Kapitel' }));
    expect(screen.getByTestId('ort')).toHaveTextContent(/^\/hilfe$/);
  });

  it('druckt ohne Anmeldung, ohne die Organisation zu laden', async () => {
    let abgefragt = false;
    server.use(
      http.get('/api/organization', () => {
        abgefragt = true;
        return HttpResponse.json({}, { status: 401 });
      }),
    );
    zeige('/hilfe');
    await userEvent.click(await screen.findByRole('button', { name: /Drucken/ }));
    await waitFor(() => expect(drucke).toHaveBeenCalledTimes(1));
    expect(abgefragt).toBe(false);
  });

  /** Angemeldete Person (id 1) und ihre Einsatzliste. */
  function angemeldet(einsaetze: unknown[] = []) {
    server.use(
      http.get('/api/auth/me', () =>
        HttpResponse.json({
          id: 1,
          benutzername: 'admin',
          anzeigename: 'Admin',
          system_rolle: 'admin',
          org_rolle: 'keine',
          org_id: 1,
        }),
      ),
      http.get('/api/incidents', () => HttpResponse.json(einsaetze)),
    );
  }
  const aktiv = { id: 5, bezeichnung: 'Starkregen Nord', status: 'aktiv' };

  describe('Rückweg angemeldeter Personen (LLH-1731)', () => {
    beforeEach(() => localStorage.clear());

    it('ohne gemerkten Einsatz „Zu den Einsätzen“ zur Einsatzliste', async () => {
      angemeldet([aktiv]);
      zeige('/hilfe');
      await userEvent.click(await screen.findByRole('button', { name: 'Zu den Einsätzen' }));
      expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze');
      expect(screen.queryByRole('button', { name: 'Zur App' })).toBeNull();
    });

    it('bei abgeschlossenem Einsatz „Zu den Einsätzen“', async () => {
      merkeLetztenOrt(1, { einsatzId: 5, pfad: '/einsaetze/5/etb' });
      angemeldet([{ ...aktiv, status: 'abgeschlossen' }]);
      zeige('/hilfe');
      expect(await screen.findByRole('button', { name: 'Zu den Einsätzen' })).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('button', { name: /^Zurück zu/ })).toBeNull();
    });

    it('„Zurück zu <Einsatz>“ an die gemerkte Stelle, auch nach einem Kapitelwechsel', async () => {
      merkeLetztenOrt(1, { einsatzId: 5, pfad: '/einsaetze/5/etb' });
      angemeldet([aktiv]);
      zeige('/hilfe');
      await screen.findByRole('button', { name: 'Zurück zu Starkregen Nord' });
      const navi = screen.getByRole('navigation', { name: 'Kapitel' });
      await userEvent.click(within(navi).getByRole('link', { name: KAPITEL[1].titel }));
      await waitFor(() =>
        expect(screen.getByTestId('ort')).toHaveTextContent(`/hilfe/${KAPITEL[1].slug}`),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Zurück zu Starkregen Nord' }));
      expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/5/etb');
    });

    // Review B5 (Entscheidung 15.11.2026): der Rückweg ist je Besuch der Hilfe fest. Arbeitet die
    // Person im ersten Tab weiter, ändert ein Kapitelwechsel in der Hilfe ihn nicht.
    it('bleibt je Besuch fest, auch wenn ein anderer Tab inzwischen einen Ort merkt', async () => {
      merkeLetztenOrt(1, { einsatzId: 5, pfad: '/einsaetze/5/etb' });
      angemeldet([aktiv, { id: 6, bezeichnung: 'Sturm Süd', status: 'aktiv' }]);
      zeige('/hilfe');
      await screen.findByRole('button', { name: 'Zurück zu Starkregen Nord' });
      // Der erste Tab wechselt in einen anderen Einsatz.
      merkeLetztenOrt(1, { einsatzId: 6, pfad: '/einsaetze/6/lagekarte' });
      const navi = screen.getByRole('navigation', { name: 'Kapitel' });
      await userEvent.click(within(navi).getByRole('link', { name: KAPITEL[1].titel }));
      await waitFor(() =>
        expect(screen.getByTestId('ort')).toHaveTextContent(`/hilfe/${KAPITEL[1].slug}`),
      );
      await userEvent.click(within(navi).getByRole('link', { name: KAPITEL[2].titel }));
      await waitFor(() =>
        expect(screen.getByTestId('ort')).toHaveTextContent(`/hilfe/${KAPITEL[2].slug}`),
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('button', { name: 'Zurück zu Sturm Süd' })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Zurück zu Starkregen Nord' }));
      expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/5/etb');
    });
  });
});

/**
 * Rückmeldung und Lizenzen (LLH-1642, Spec `benutzermenue`): seit dem Entschlacken des
 * Benutzermenüs stehen beide in der Übersicht der Hilfe. Seit LLH-2285 per E-Mail statt über das
 * GitHub-Formular: Link „E-Mail schreiben“, Adresse und Angaben zum Kopieren. Die Angaben nennen
 * den Bereich, aus dem die Hilfe geöffnet wurde (Router-State `von`), nur als Routenmuster.
 */
describe('HilfePage — Rückmeldung und Lizenzen (LLH-1642, LLH-2285)', () => {
  beforeEach(() => {
    merkeRouten([{ path: '/einsatz/:id/etb' }, { path: '/hilfe' }, { path: '/hilfe/:kapitel' }]);
  });
  afterEach(() => {
    merkeRouten([]);
    merkeGeraet(false);
  });

  function geraeteSitzung() {
    server.use(
      meHandler({
        ...benutzerFixture({ anzeigename: 'Betreuungsstelle Halle · Tablet 1' }),
        geraet: {
          kopplung_id: 4,
          einsatz_id: 7,
          ansicht: 'betreuungsstelle',
          uhs_id: null,
          stelle_id: 2,
          stelle: 'Halle',
          bezeichnung: 'Tablet 1',
          laeuft_ab_at: '2026-10-08 12:00:00',
        },
      }),
    );
  }

  const abschnitt = () => screen.findByRole('region', { name: 'Rückmeldung und Lizenzen' });

  async function mailLink(): Promise<string> {
    const link = await within(await abschnitt()).findByRole('link', { name: 'E-Mail schreiben' });
    return link.getAttribute('href') ?? '';
  }

  /** Der Text der vorbefüllten E-Mail. */
  async function mailText(): Promise<string> {
    return new URLSearchParams((await mailLink()).split('?')[1]).get('body') ?? '';
  }

  async function bereich(): Promise<string | undefined> {
    return /^Bereich der App: (.*)$/m.exec(await mailText())?.[1];
  }

  it('die Übersicht trägt „E-Mail schreiben“, die Adresse und „Lizenzen“', async () => {
    zeige('/hilfe');
    const region = await abschnitt();
    // Erst nach dem Laden der Sitzung: bis dahin ist offen, ob das ein gekoppeltes Gerät ist.
    expect(await mailLink()).toMatch(/^mailto:rueckmeldung@lifeline-hub\.de\?/);
    expect(within(region).getByText('rueckmeldung@lifeline-hub.de')).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: /Lizenzen/ })).toHaveAttribute(
      'href',
      '/lizenzen/HEIC-DECODER.txt',
    );
    expect(within(region).getByText(`Version ${__APP_VERSION__}`)).toBeInTheDocument();
    // Nicht im Druck: der Abschnitt liegt außerhalb der Druckwurzel.
    expect(inhalt().contains(region)).toBe(false);
  });

  it('die Angaben stehen auch ohne Mailprogramm lesbar im Abschnitt', async () => {
    zeige('/hilfe');
    const region = await abschnitt();
    await mailLink();
    expect(within(region).getByText(/Version: /)).toHaveTextContent(`Version: ${__APP_VERSION__}`);
    expect(within(region).getByText(/Bereich der App: \/hilfe/)).toBeInTheDocument();
  });

  it('mit Kapitel in der Adresse fehlt der Abschnitt', async () => {
    const k = KAPITEL[0]!;
    zeige(`/hilfe/${k.slug}`);
    await waitFor(() => expect(titel()).toEqual([k.titel]));
    expect(screen.queryByRole('region', { name: 'Rückmeldung und Lizenzen' })).toBeNull();
  });

  it('die E-Mail trägt den Bereich, aus dem die Hilfe geöffnet wurde, ohne Kennung', async () => {
    renderMitProviders(
      <Routes>
        <Route
          path="/start"
          element={<Navigate to="/hilfe" state={{ von: '/einsatz/42/etb' }} />}
        />
        <Route path="/hilfe" element={<HilfePage />} />
      </Routes>,
      { route: '/start' },
    );
    expect(await bereich()).toBe('/einsatz/:id/etb');
    expect(await mailText()).toContain(`Version: ${__APP_VERSION__}`);
    // Die Kennung fehlt im Pfad; die Version (etwa alpha.242) darf „42“ tragen.
    expect(await mailLink()).not.toContain(encodeURIComponent('/einsatz/42'));
  });

  it('die Herkunft bleibt über einen Wechsel der Lesergruppe erhalten', async () => {
    renderMitProviders(
      <Routes>
        <Route
          path="/start"
          element={<Navigate to="/hilfe" state={{ von: '/einsatz/42/etb' }} />}
        />
        <Route path="/hilfe" element={<HilfePage />} />
      </Routes>,
      { route: '/start' },
    );
    await abschnitt();
    await waehle('Lesergruppe', 'Administration');
    await waitFor(() =>
      expect(titel()).toEqual(kapitelDerGruppe('administration').map((k) => k.titel)),
    );
    expect(await bereich()).toBe('/einsatz/:id/etb');
  });

  // LLH-1731 D5: im neuen Tab reist die Herkunft als `von` in der Adresse.
  it('übernimmt `von` aus der Adresse, entfernt ihn und behält die Gruppe', async () => {
    zeige(`/hilfe?gruppe=administration&von=${encodeURIComponent('/einsatz/42/etb')}`);
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/hilfe\?gruppe=administration$/),
    );
    await waehle('Lesergruppe', 'Alle');
    await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/hilfe$/));
    expect(await bereich()).toBe('/einsatz/:id/etb');
    // Die Kennung fehlt im Pfad; die Version (etwa alpha.242) darf „42“ tragen.
    expect(await mailLink()).not.toContain(encodeURIComponent('/einsatz/42'));
  });

  it('verwirft einen `von`, der keine Adresse der App ist', async () => {
    zeige(`/hilfe?von=${encodeURIComponent('//fremd.example/einsatz/42/etb')}`);
    await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/hilfe$/));
    expect(await bereich()).toBe('/hilfe');
  });

  it('nach einer widerrufenen Kopplung (Browser lief als Gerät) steht der Rückmeldeweg', async () => {
    merkeGeraet(true);
    let beantwortet = false;
    server.use(
      http.get('/api/auth/me', () => {
        beantwortet = true;
        return HttpResponse.json({ error: 'abgemeldet' }, { status: 401 });
      }),
    );
    zeige('/hilfe');
    await waitFor(() => expect(beantwortet).toBe(true));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Zur Anmeldung' })).toBeInTheDocument(),
    );
    expect(await mailLink()).toMatch(/^mailto:rueckmeldung@lifeline-hub\.de\?/);
  });

  // LLH-1825: wer ein Kürzel nicht versteht, findet das Glossar über das Kürzel selbst.
  for (const wort of ['F/UF/M', 'SK', 'Glossar', 'EA 1']) {
    it(`die Suche nach „${wort}“ findet „Zeiten und Kürzel“`, async () => {
      zeige('/hilfe');
      // Der Begriff kommt in einem Zug wie beim Einfügen, nicht Zeichen für Zeichen: jeder
      // Zwischenstand („E“ passt auf fast jedes Kapitel) startete die Mappe mit bis zu 1 MB
      // Markdown im Hintergrund neu (LLH-2087), und vier Durchläufe rissen in der CI die 10 s.
      // Geprüft wird die Suche, nicht das Tippen.
      const feld = screen.getByRole('searchbox', { name: 'Kapitel durchsuchen' });
      await userEvent.click(feld);
      await userEvent.paste(wort);
      expect(
        (await screen.findAllByRole('link', { name: 'Zeiten und Kürzel' })).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByText('Kein Kapitel passt zur Suche.')).toBeNull();
    });
  }

  it('ohne Suchtreffer bleiben „E-Mail schreiben“ und „Lizenzen“ erreichbar', async () => {
    zeige('/hilfe');
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Kapitel durchsuchen' }),
      'xyzkeinkapitelpasst',
    );
    // Vorbedingung: die Suche hat wirklich keinen Treffer.
    expect(await screen.findByText('Kein Kapitel passt zur Suche.')).toBeInTheDocument();
    expect(await mailLink()).toMatch(/^mailto:/);
    expect(within(await abschnitt()).getByRole('link', { name: /Lizenzen/ })).toBeInTheDocument();
  });

  it('ohne Herkunft trägt die E-Mail das Muster der Hilfe', async () => {
    zeige('/hilfe');
    expect(await bereich()).toBe('/hilfe');
  });

  it('in der Sitzung eines gekoppelten Geräts steht der Rückmeldeweg mit dem Gerät als Oberfläche', async () => {
    geraeteSitzung();
    zeige('/hilfe');
    // Positive Gegenprobe: die Sitzung ist geladen, der Rückweg führt zum Gerät.
    expect(await screen.findByRole('button', { name: 'Zum Gerät' })).toBeInTheDocument();
    expect(await mailText()).toContain('Oberfläche: Gekoppeltes Gerät · Browser');
    expect(within(await abschnitt()).getByRole('link', { name: /Lizenzen/ })).toBeInTheDocument();
  });
});
