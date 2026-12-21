import { http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Link, Route, Routes, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import { meHandler, server } from '../../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline, sortTarget } from '../../test/utils';
import type { QueryClient } from '@tanstack/react-query';
import { setzeViewportBreite } from '../../test/viewport';
import { einsatzKeys } from '../../api/queryKeys';
import PersonenAnsicht from './PersonenAnsicht';
import { listenGedaechtnisBinden } from '../../components/listenGedaechtnis';
import type { EinsatzAnzeige } from '../../api/types';
import { adminFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { oeffne, optionenVon, waehle } from '../../test/auswahlListe';
import { kopfFilterWaehlen } from '../../test/kopfFilter';
import { rechteFuer } from '../../test/rechte';

const admin = adminFixture();

function einsatz(overrides: Partial<EinsatzAnzeige> = {}) {
  return einsatzFixture({ id: 7, ...overrides });
}

// Struktur-Listen für die Auflösung einheit_id/fahrzeug_id → Klartext-Label.
const einheiten = [
  {
    id: 3,
    name: 'Zugtrupp',
    abschnitt_id: null,
    ueber_einheit_id: null,
    typ_label: null,
    fuehrer_name: null,
    fuehrer_id: null as number | null,
    soll: null,
  },
];
const fahrzeuge = [
  {
    id: 8,
    funkrufname: 'Florian 1',
    kennzeichen: 'FW-1234',
    fahrzeugtyp: 'ELW',
    einheit_id: 3,
    status_kategorie: null,
    status_label: null,
  },
];

const disponiert = [
  {
    id: 10,
    einsatz_id: 7,
    personal_id: 5,
    ist_adhoc: false,
    name: 'Thomas Müller',
    funktion: 'Sanitäter, Gruppenführer',
    traegerorganisation: 'DRK',
    staerke_position: 'fuehrer',
    status_id: 2,
    status_label: 'alarmiert',
    status_kategorie: 'gebunden',
    status_farbe: null,
    bemerkung: null,
    disponiert_at: '2026-05-26 09:10:00',
    disponiert_von: 1,
    einheit_id: 3,
    fahrzeug_id: 8,
  },
];

function render(
  einsatzObj: ReturnType<typeof einsatz>,
  personalDaten: unknown[] = disponiert,
  entlasseneDaten: unknown[] = [],
  einheitenDaten: unknown[] = einheiten,
  route = '/einsaetze/7/kraefteuebersicht?ansicht=personen',
  client?: QueryClient,
  daneben?: ReactNode,
) {
  server.use(
    meHandler(admin),
    http.get('/api/incidents/7', () => HttpResponse.json(einsatzObj)),
    // Aktive und entlassene Kräfte teilen den Pfad (LLH-1079, `?entlassene=1`).
    http.get('/api/incidents/7/personnel', ({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.has('entlassene') ? entlasseneDaten : personalDaten,
      ),
    ),
    http.get('/api/incidents/7/units', () => HttpResponse.json(einheitenDaten)),
    http.get('/api/incidents/7/vehicles', () => HttpResponse.json(fahrzeuge)),
    http.get('/api/personnel-statuses', () =>
      HttpResponse.json([
        { id: 2, label: 'alarmiert', kategorie: 'gebunden', farbe: null, sortier: 20 },
        { id: 3, label: 'einsatzbereit', kategorie: 'verfuegbar', farbe: null, sortier: 30 },
      ]),
    ),
    http.get('/api/personnel', () => HttpResponse.json([])), // Pool (nur_im_dienst)
    http.get('/api/qualifications', () =>
      HttpResponse.json([{ id: 1, label: 'Notfallsanitäter', sortier: 30 }]),
    ),
  );
  return renderMitProviders(
    <>
      <Ortsfuehler />
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<PersonenAnsicht />} />
      </Routes>
      {daneben}
    </>,
    { route, client },
  );
}

/** Die aktuelle Adresse, wie der Router sie hält (LLH-1096). */
const ort = { aktuell: '' };
function Ortsfuehler() {
  const l = useLocation();
  ort.aktuell = `${l.pathname}${l.search}`;
  return null;
}

/**
 * Öffnet das Statusmenü einer Zeile und liefert das geöffnete Menü-Portal. antd lässt die Portale
 * geschlossener Dropdowns im Baum stehen, und ein verlassendes Portal bekommt in jsdom nie `hidden`
 * — deshalb über `pointerEvents` filtern.
 */
async function oeffneStatusmenue(zeile: HTMLElement, name: string): Promise<HTMLElement> {
  await userEvent.click(within(zeile).getByRole('button', { name: `Status von ${name} ändern` }));
  const offen = [...document.querySelectorAll<HTMLElement>('.ant-dropdown')].filter(
    (d) => !d.classList.contains('ant-dropdown-hidden') && d.style.pointerEvents !== 'none',
  );
  expect(offen).toHaveLength(1);
  const menue = offen[0].querySelector<HTMLElement>('[role="menu"]');
  if (!menue) throw new Error(`Statusmenü zu ${name} ließ sich nicht öffnen`);
  return menue;
}

/** Wartet, bis die Einheitenliste steht: erst dann gruppiert die Liste und nennt die Einheit. */
async function bereit(name = 'Thomas Müller') {
  await screen.findByRole('button', { name: `Einheit zu ${name} bearbeiten` });
}

/**
 * Wartet, bis die Liste nach Einheiten gruppiert steht. Die Einheiten kommen mit einem eigenen
 * Abruf: die Zeilen stehen womöglich schon, bevor ihre Gruppen bekannt sind.
 */
async function gruppiert(container: HTMLElement) {
  return waitFor(() => {
    const s = container.querySelector<HTMLElement>('[data-lfh="datensicht-gruppenzaehler"]');
    expect(s).toHaveTextContent('Zugtrupp');
    return within(s!);
  });
}

// Die Ansicht blendet Einheit, Abschnitt, Position, Ruhe, Träger und Bemerkung vorab aus
// (LLH-2543). Die Tests der Zeilenbedienung stammen aus der Seite Personal und brauchen deren
// Spaltenwahl (Träger, Ruhe und Bemerkung aus): eine gemerkte Wahl stellt sie her. Wer die
// Voreinstellung der Ansicht prüft, räumt den Eintrag.
beforeEach(() => {
  localStorage.setItem(
    'lfh:spalten:kraefte-personen',
    JSON.stringify({ aus: ['traeger', 'ruhe', 'bemerkung'], an: [] }),
  );
});

describe('PersonenAnsicht', () => {
  it('bedient Status und Einteilung über benannte Auslöser, kein Auswahlfeld ruht in der Zeile', async () => {
    /**
     * Einheit, Fahrzeug und Position sind Inline-Angaben (LLH-1060 D4): erst der Auslöser öffnet
     * ein Auswahlfeld. Ein ruhendes `Select` schriebe beim Wählen sofort.
     */
    const { container } = render(einsatz());
    await bereit();
    const zeile = container.querySelector('[data-row-key="10"]') as HTMLElement;

    expect(within(zeile).queryAllByRole('combobox')).toHaveLength(0);
    for (const name of [
      'Status von Thomas Müller ändern',
      'Einheit zu Thomas Müller bearbeiten',
      'Fahrzeug zu Thomas Müller bearbeiten',
      'Position zu Thomas Müller bearbeiten',
    ]) {
      expect(within(zeile).getByRole('button', { name })).toBeInTheDocument();
    }
  });

  /**
   * Wechselt der Einheitsführer in der Zeile die Einheit, leert der Server die Führung still
   * (LLH-1060 D3, Prüfliste #9): die Marke steht deshalb schon vor dem Wechsel am Wert.
   */
  it('nennt am Einheitswert den Einheitsführer, nur bei ihm', async () => {
    const zweite = {
      ...disponiert[0],
      id: 11,
      personal_id: 6,
      name: 'Anna Berg',
      staerke_position: 'mannschaft',
    };
    const { container } = render(
      einsatz(),
      [disponiert[0], zweite],
      [],
      [{ ...einheiten[0], fuehrer_id: 10 }],
    );
    await bereit();
    await bereit('Anna Berg');
    const fuehrer = container.querySelector('[data-row-key="10"]') as HTMLElement;
    const andere = container.querySelector('[data-row-key="11"]') as HTMLElement;
    // Name und Marke stehen im Link auf die Einheit (LLH-2275), der Stift daneben.
    within(fuehrer).getByRole('button', { name: 'Einheit zu Thomas Müller bearbeiten' });
    expect(within(fuehrer).getByRole('link', { name: /Einheitsführer/ })).toBeInTheDocument();
    expect(within(andere).queryByText('Einheitsführer')).toBeNull();
  });

  /**
   * Der Weg zum Meldebild von der Pflegefläche. Geprüft wird das `href`: ein Inline-Pfad neben dem
   * Builder wäre sonst nicht zu unterscheiden.
   */
  it('am Handschirm steht „Ad-hoc-Person“ hinter „Weitere“ (LLH-1786)', async () => {
    setzeViewportBreite(390);
    render(einsatz());
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    const kopf = await waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]');
      expect(k).not.toBeNull();
      return k!;
    });
    await within(kopf).findByRole('button', { name: 'Personal disponieren' });
    expect(within(kopf).queryByRole('button', { name: 'Ad-hoc-Person' })).toBeNull();
    await userEvent.click(
      within(kopf).getByRole('button', { name: 'Weitere Aktionen zu den Personen' }),
    );
    expect(await screen.findByRole('menuitem', { name: 'Ad-hoc-Person' })).toBeInTheDocument();
  });

  it('trägt Stärke und Meldebild-Link im Seitenkopf, keine Stärkezeile über der Tabelle', async () => {
    const { container } = render(einsatz());
    const link = await screen.findByRole('link', { name: 'Kräfte' });
    expect(link).toHaveAttribute('href', '/einsaetze/7/kraefteuebersicht');
    // LLH-1786: die Stärke ist Meta des Kopfs (Change `z137bgm5-seitenkopf-einzeilig` D2).
    expect(link.closest('[data-lfh="seitenkopf"]')).not.toBeNull();
    expect(container.querySelector('[data-lfh="verdichtungszeile"]')).toBeNull();
  });

  it('zeigt disponiertes Personal mit Funktion und Position', async () => {
    // Die Funktion steht erst ab `xl` (LFH-975).
    setzeViewportBreite(1440);
    render(einsatz());
    expect(await screen.findByText('Thomas Müller')).toBeInTheDocument();
    expect(screen.getByText('Sanitäter, Gruppenführer')).toBeInTheDocument();
  });

  // LLH-1067: die Einsatzfunktion steht vor der Qualifikation, beide sichtbar in der Zelle.
  it('zeigt Einsatzfunktion und Qualifikation und sucht in beiden', async () => {
    setzeViewportBreite(1600);
    render(einsatz(), [
      { ...disponiert[0], einsatzfunktion: 'Sprechfunker' },
      {
        ...disponiert[0],
        id: 11,
        personal_id: 6,
        name: 'Anna Berg',
        funktion: 'Notfallsanitäter',
        einheit_id: null,
        fahrzeug_id: null,
      },
    ]);
    const knopf = await screen.findByRole('button', {
      name: 'Funktion zu Thomas Müller bearbeiten',
    });
    expect(knopf).toHaveAccessibleDescription('Sprechfunker');
    expect(screen.getByText('Sanitäter, Gruppenführer')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Funktion zu Anna Berg eintragen' })).toBeVisible();

    const suche = screen.getByRole('searchbox', { name: 'Suche in Personen im Einsatz' });
    fireEvent.change(suche, { target: { value: 'sprechfunk' } });
    await waitFor(() => expect(screen.queryByText('Anna Berg')).toBeNull());
    expect(screen.getByText('Thomas Müller')).toBeInTheDocument();
    fireEvent.change(suche, { target: { value: 'notfallsan' } });
    await waitFor(() => expect(screen.queryByText('Thomas Müller')).toBeNull());
    expect(screen.getByText('Anna Berg')).toBeInTheDocument();
  });

  it('setzt die Einsatzfunktion inline und schlägt Vorgaben und Qualifikationen vor', async () => {
    setzeViewportBreite(1600);
    let patchBody: unknown = 'NICHT_AUFGERUFEN';
    server.use(
      http.patch('/api/incidents/7/personnel/10', async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...disponiert[0], einsatzfunktion: 'Notfallsanitäter' });
      }),
    );
    render(einsatz());
    // Nach dem Speichern liefert die Liste den neuen Stand.
    server.use(
      http.get('/api/incidents/7/personnel', ({ request }) =>
        HttpResponse.json(
          new URL(request.url).searchParams.has('entlassene')
            ? []
            : [
                {
                  ...disponiert[0],
                  einsatzfunktion: patchBody === 'NICHT_AUFGERUFEN' ? null : 'Notfallsanitäter',
                },
              ],
        ),
      ),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Funktion zu Thomas Müller eintragen' }),
    );
    const feld = screen.getByRole('combobox', { name: 'Funktion zu Thomas Müller' });
    await userEvent.type(feld, 'notf');
    await userEvent.click(
      await screen.findByText(
        (_, el) =>
          el?.className === 'ant-select-item-option-content' &&
          el?.textContent === 'Notfallsanitäter',
      ),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Funktion zu Thomas Müller speichern' }),
    );
    await waitFor(() =>
      expect(patchBody).toEqual({
        einsatzfunktion: 'Notfallsanitäter',
        erwartet: { einsatzfunktion: null },
      }),
    );
    expect(
      await screen.findByRole('button', { name: 'Funktion zu Thomas Müller bearbeiten' }),
    ).toHaveAccessibleDescription('Notfallsanitäter');
  });

  it('setzt den Status zeilengenau optimistisch und rollt eine Serverablehnung zurück', async () => {
    let freigeben: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      freigeben = resolve;
    });
    server.use(
      http.patch('/api/incidents/7/personnel/10', async () => {
        await gate;
        return HttpResponse.json({ error: 'Status abgelehnt' }, { status: 409 });
      }),
    );
    const zweitePerson = { ...disponiert[0], id: 11, personal_id: 6, name: 'Erika Muster' };
    const { container, client } = render(einsatz(), [disponiert[0], zweitePerson]);
    await bereit();
    const zeile = container.querySelector('[data-row-key="10"]') as HTMLElement;

    // Der Auslöser ist über seinen Namen eindeutig, auch neben den Auslösern der Einteilung.
    const menue = await oeffneStatusmenue(zeile, 'Thomas Müller');
    await userEvent.click(within(menue).getByRole('menuitem', { name: /einsatzbereit/ }));

    await waitFor(() => {
      expect(client.getQueryData<typeof disponiert>(einsatzKeys.personal(7))?.[0].status_id).toBe(
        3,
      );
    });
    // Der neue Wert steht vor der Server-Antwort in der Ansicht, nicht bloß im Cache.
    expect(zeile.textContent).toContain('einsatzbereit');
    expect(within(zeile).getByRole('button', { name: /Status von Thomas Müller/ })).toBeDisabled();
    expect(
      within(container.querySelector('[data-row-key="11"]') as HTMLElement).getByRole('button', {
        name: /Status von Erika Muster/,
      }),
    ).toBeDisabled();

    let refetchFreigeben: (() => void) | undefined;
    const refetchGate = new Promise<void>((resolve) => {
      refetchFreigeben = resolve;
    });
    server.use(
      http.get('/api/incidents/7/personnel', async () => {
        await refetchGate;
        return HttpResponse.json([{ ...disponiert[0], name: 'Extern geändert' }, zweitePerson]);
      }),
    );
    act(() => {
      client.setQueryData<typeof disponiert>(einsatzKeys.personal(7), (aktuell) =>
        aktuell?.map((eintrag) =>
          eintrag.id === 10 ? { ...eintrag, name: 'Extern geändert' } : eintrag,
        ),
      );
    });

    await act(async () => {
      freigeben?.();
    });
    await waitFor(() => {
      const stand = client.getQueryData<typeof disponiert>(einsatzKeys.personal(7));
      expect(stand?.find((eintrag) => eintrag.id === 10)?.status_id).toBe(2);
      expect(stand?.find((eintrag) => eintrag.id === 10)?.name).toBe('Extern geändert');
    });
    await act(async () => {
      refetchFreigeben?.();
    });
  });

  it('hebt per ?personal=<id> die Zeile hervor (LFH-25 Inspector-Deeplink)', async () => {
    server.use(
      meHandler(admin),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz())),
      http.get('/api/incidents/7/personnel', () => HttpResponse.json(disponiert)),
      http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten)),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json(fahrzeuge)),
      http.get('/api/personnel-statuses', () =>
        HttpResponse.json([
          { id: 2, label: 'alarmiert', kategorie: 'gebunden', farbe: null, sortier: 20 },
        ]),
      ),
      http.get('/api/personnel', () => HttpResponse.json([])),
    );
    const { container } = renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<PersonenAnsicht />} />
      </Routes>,
      { route: '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=10' },
    );
    await screen.findByText('Thomas Müller');
    await waitFor(() =>
      expect(container.querySelector('[data-row-key="10"]')).toHaveClass('zeile-hervorgehoben'),
    );
  });

  // Spec `seiten-zustaende`, „Deeplink auf ein Objekt, das es nicht gibt“ (LLH-1827).
  it('?personal=<id> einer Kraft, die nicht in der Liste steht, zeigt den Hinweis', async () => {
    server.use(
      meHandler(admin),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz())),
      http.get('/api/incidents/7/personnel', () => HttpResponse.json(disponiert)),
      http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten)),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json(fahrzeuge)),
      http.get('/api/personnel-statuses', () => HttpResponse.json([])),
      http.get('/api/personnel', () => HttpResponse.json([])),
    );
    const { container } = renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<PersonenAnsicht />} />
      </Routes>,
      { route: '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=99999' },
    );
    expect(await screen.findByText('Einsatzkraft #99999 gibt es nicht (mehr)')).toBeInTheDocument();
    expect(container.querySelector('.zeile-hervorgehoben')).toBeNull();
  });

  // Review a12ms7g9 (F5): ein alter Stand im Cache kennt eine eben disponierte Kraft nicht.
  it('?personal=<id> mit altem Stand im Cache: kein Hinweis, die Zeile der frischen Antwort ist hervorgehoben', async () => {
    const client = neuerQueryClient();
    client.setQueryData(einsatzKeys.personal(7), [], { updatedAt: 0 });
    // Die Entlassenen frisch im Cache: sonst wartete der Sprung schon auf sie.
    client.setQueryDefaults(einsatzKeys.personalEntlassene(7), { staleTime: Infinity });
    client.setQueryData(einsatzKeys.personalEntlassene(7), []);
    const { container } = render(
      einsatz(),
      disponiert,
      [],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=10',
      client,
    );
    await screen.findByText('Thomas Müller');
    await waitFor(() =>
      expect(container.querySelector('[data-row-key="10"]')).toHaveClass('zeile-hervorgehoben'),
    );
    expect(screen.queryByText(/gibt es nicht \(mehr\)/)).toBeNull();
  });

  // Review a12ms7g9 (F6): die Brotkrume „Personal“ der Ansicht einer entlassenen Kraft führt auf
  // `?personal=<id>`; die Kraft steht im Block „Entlassen“ derselben Seite.
  it('?personal=<id> einer entlassenen Kraft zeigt keinen Hinweis und räumt den Parameter', async () => {
    const entlassen = {
      ...disponiert[0],
      id: 11,
      name: 'Erika Entlassen',
      beendet_at: '2026-05-26 12:00:00',
    };
    render(
      einsatz(),
      disponiert,
      [entlassen],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=11',
    );
    expect(await screen.findByText('Entlassen (1)')).toBeInTheDocument();
    await waitFor(() =>
      expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen'),
    );
    expect(screen.queryByText(/gibt es nicht \(mehr\)/)).toBeNull();
  });

  // LLH-2502: ein gemerkter Filter, der das Ziel ausschließt („verfügbar“, Thomas Müller ist gebunden).
  it('ein Sprung von außen gewinnt gegen den gemerkten Filter, der Filter bleibt gemerkt (LLH-2502)', async () => {
    // Gebunden wie nach dem Anmelden: ein Stand ohne Besitzer ginge bei der Bindung (LLH-1428).
    listenGedaechtnisBinden(admin.id);
    sessionStorage.setItem('lfh:liste:kraefte-personen:7', 'f.status=verfuegbar');
    const { container } = render(
      einsatz(),
      disponiert,
      [],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=10',
    );
    await waitFor(() =>
      expect(container.querySelector('[data-row-key="10"]')).toHaveClass('zeile-hervorgehoben'),
    );
    await waitFor(() =>
      expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen'),
    );
    expect(sessionStorage.getItem('lfh:liste:kraefte-personen:7')).toBe('f.status=verfuegbar');
  });

  it('verbirgt der Filter der offenen Liste die Kraft, nennt ein Hinweis sie und setzt den Filter zurück (LLH-2502)', async () => {
    const { container } = render(
      einsatz(),
      disponiert,
      [],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&f.status=verfuegbar',
      undefined,
      <Link to="/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=10">Sprung</Link>,
    );
    await screen.findByText(/Filter zurücksetzen/);
    expect(container.querySelector('[data-row-key="10"]')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Sprung' }));
    const hinweis = await screen.findByText('Thomas Müller ist vom Filter verborgen');
    expect(hinweis.closest('[role="status"]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Thomas Müller zeigen' }));
    await waitFor(() =>
      expect(container.querySelector('[data-row-key="10"]')).toHaveClass('zeile-hervorgehoben'),
    );
    expect(screen.queryByText('Thomas Müller ist vom Filter verborgen')).toBeNull();
  });

  it('?personal=<id> bei gescheiterter Liste der Entlassenen bleibt still statt eines Hinweises', async () => {
    render(
      einsatz(),
      disponiert,
      [],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=11',
    );
    server.use(
      http.get('/api/incidents/7/personnel', ({ request }) =>
        new URL(request.url).searchParams.has('entlassene')
          ? HttpResponse.json({ error: 'kaputt' }, { status: 500 })
          : HttpResponse.json(disponiert),
      ),
    );
    await screen.findByText('Thomas Müller');
    await waitFor(() =>
      expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen'),
    );
    expect(screen.queryByText(/gibt es nicht \(mehr\)/)).toBeNull();
  });

  it('auch im KARTENZWEIG trägt der Deeplink seine Hervorhebung — und springt zum Ziel', async () => {
    /**
     * Unter `md` rendert `Datensicht` Karten, ohne das `data-row-key` der Tabelle: Hervorhebung und
     * Sprung müssen an der Karte hängen.
     *
     * Die CSS-Regel selbst kann hier nicht fallen (`css: false`, jsdom rechnet kein Layout).
     * Geprüft wird: die Klasse sitzt auf der Karte, und der Sprung findet sein Ziel.
     */
    setzeViewportBreite(390);
    const gerufen: Element[] = [];
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      gerufen.push(this);
    };

    try {
      server.use(
        meHandler(admin),
        http.get('/api/incidents/7', () => HttpResponse.json(einsatz())),
        http.get('/api/incidents/7/personnel', () => HttpResponse.json(disponiert)),
        http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten)),
        http.get('/api/incidents/7/vehicles', () => HttpResponse.json(fahrzeuge)),
        http.get('/api/personnel-statuses', () =>
          HttpResponse.json([
            { id: 2, label: 'alarmiert', kategorie: 'gebunden', farbe: null, sortier: 20 },
          ]),
        ),
        http.get('/api/personnel', () => HttpResponse.json([])),
      );
      const { container } = renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/kraefteuebersicht" element={<PersonenAnsicht />} />
        </Routes>,
        { route: '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=10' },
      );
      await screen.findByText('Thomas Müller');
      expect(
        container.querySelector('.ant-table'),
        'Gegenprobe: hier steht keine Tabelle',
      ).toBeNull();
      await waitFor(() =>
        expect(
          container.querySelector('[data-lfh="datensicht-karte"].zeile-hervorgehoben'),
        ).not.toBeNull(),
      );
      await waitFor(() => expect(gerufen.length).toBeGreaterThanOrEqual(1));
      expect(gerufen[gerufen.length - 1].getAttribute('data-lfh')).toBe('datensicht-karte');
    } finally {
      Element.prototype.scrollIntoView = vorher;
    }
  });

  it('Leitung im aktiven Einsatz: Disponieren im Kopf, keine Lösch- und Zeitachsenbedienung in der Zeile', async () => {
    // Spec `personal-ansicht`, „Liste ohne Zeilenaktion“: Entlassen und Stornieren stehen nur in
    // der Personenansicht, ebenso die Zeitachse.
    const { container } = render(einsatz());
    await bereit();
    expect(screen.getByRole('button', { name: 'Personal disponieren' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ad-hoc-Person' })).toBeInTheDocument();
    const zeile = container.querySelector('[data-row-key="10"]') as HTMLElement;
    for (const wort of [/entlassen/i, /stornieren/i, /entfernen/i, /zeitachse/i, /weitere/i]) {
      expect(within(zeile).queryByRole('button', { name: wort })).toBeNull();
    }
    expect(screen.queryByRole('columnheader', { name: 'Aktionen' })).toBeNull();
    expect(zeile.querySelector('.ant-table-row-expand-icon, [aria-expanded]')).toBeNull();
  });

  it('der Name führt in die Personenansicht', async () => {
    render(einsatz());
    await bereit();
    expect(screen.getByRole('link', { name: 'Thomas Müller' })).toHaveAttribute(
      'href',
      '/einsaetze/7/personal/10',
    );
  });

  /** Spec „Block Entlassen“: eingeklappt unter der Liste, mit „Erneut disponieren“. */
  it('zeigt Entlassene eingeklappt unter der Liste, verlinkt sie und disponiert sie erneut', async () => {
    let reaktiviert: number | null = null;
    server.use(
      http.post('/api/incidents/7/personnel/:ep/reactivate', ({ params }) => {
        reaktiviert = Number(params.ep);
        return HttpResponse.json(disponiert[0]);
      }),
    );
    const entlassen = (id: number, name: string) => ({
      ...disponiert[0],
      id,
      name,
      einheit_id: null,
      fahrzeug_id: null,
      beendet_at: '2026-05-26 12:00:00',
      beendet_als: 'entlassen',
    });
    render(einsatz(), disponiert, [entlassen(20, 'Anna Alt'), entlassen(21, 'Bert Alt')]);
    const kopf = await screen.findByRole('button', { name: /Entlassen \(2\)/ });
    expect(kopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Anna Alt')).toBeNull();
    // Die aktive Liste zählt nur ihre eigene Kraft.
    const kopfzeile = document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(within(kopfzeile).getByText('1 Kräfte')).toBeInTheDocument();
    await userEvent.click(kopf);
    // Der Name führt in die Ansicht der entlassenen Person (D8): dort steht ihr Nachweis.
    expect(await screen.findByRole('link', { name: 'Anna Alt' })).toHaveAttribute(
      'href',
      '/einsaetze/7/personal/20',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Erneut disponieren: Anna Alt' }));
    await waitFor(() => expect(reaktiviert).toBe(20));
  });

  /**
   * LLH-2325: Solange die Frist läuft und ich selbst entlassen habe, steht an der Zeile
   * „Rückgängig“ statt „Erneut disponieren“, der Block klappt dafür auf; was die Rücknahme
   * ausgelassen hat, steht über der Seite.
   */
  it('bietet „Rückgängig“ an der eigenen Zeile im Block, solange die Frist läuft (LLH-2325)', async () => {
    let body: string | null = null;
    server.use(
      http.post('/api/incidents/7/personnel/20/stand-down/undo', async ({ request }) => {
        body = await request.text();
        return HttpResponse.json({
          personal: { ...disponiert[0], id: 20, name: 'Anna Alt' },
          ausgelassen: [{ bezeichnung: 'Führung von «Zug 1»', grund: 'inzwischen anders besetzt' }],
        });
      }),
    );
    const bis = new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
    render(einsatz(), disponiert, [
      {
        ...disponiert[0],
        id: 20,
        name: 'Anna Alt',
        einheit_id: null,
        fahrzeug_id: null,
        beendet_at: '2026-05-26 12:00:00',
        beendet_als: 'entlassen',
        beendet_von: admin.id,
        ruecknahme_bis: bis,
      },
    ]);
    const kopf = await screen.findByRole('button', { name: /Entlassen \(1\)/ });
    await waitFor(() => expect(kopf).toHaveAttribute('aria-expanded', 'true'));
    expect(screen.queryByRole('button', { name: 'Erneut disponieren: Anna Alt' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Rückgängig: Anna Alt' }));
    await waitFor(() => expect(body).toBe(''));
    expect(
      await screen.findByText(
        'Anna Alt zurück, ohne: Führung von «Zug 1» (inzwischen anders besetzt)',
      ),
    ).toBeVisible();
  });

  // LLH-1675: Am Spiegel fehlten die Knöpfe ohne Grund auf der Seite.
  it('am Spiegel nennt die Seite die führende Instanz', async () => {
    const { container } = render(
      einsatz({
        spiegel: {
          gegenstelle: 'ELW 1',
          beendet: false,
          antraege_ausstehend: 0,
          antraege_abgelehnt: 0,
          bruchstelle: 0,
        },
      }),
    );
    await waitFor(() =>
      expect(container.querySelector('[data-row-key="10"]')).toHaveTextContent('Zugtrupp'),
    );
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')?.textContent).toBe(
      'Nur Ansicht Spiegel von ELW 1',
    );
    expect(screen.queryByRole('button', { name: 'Personal disponieren' })).not.toBeInTheDocument();
  });

  it('Beobachter / abgeschlossen: reine Ansicht, Einteilung als Text', async () => {
    const { container } = render(
      einsatz({
        status: 'abgeschlossen',
        abgeschlossen_at: '2026-05-26 12:00:00',
        meine_rolle: 'beobachter',
        meine_rechte: rechteFuer('beobachter'),
      }),
    );
    const zeile = await waitFor(() => {
      const z = container.querySelector<HTMLElement>('[data-row-key="10"]');
      expect(z).toHaveTextContent('Zugtrupp');
      return z!;
    });
    expect(screen.queryByRole('button', { name: 'Ad-hoc-Person' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Personal disponieren' })).not.toBeInTheDocument();
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')?.textContent).toBe(
      'Nur Ansicht Einsatz abgeschlossen',
    );
    expect(zelleNachKopf(container, zeile, 'Einheit')).toHaveTextContent('Zugtrupp');
    expect(zelleNachKopf(container, zeile, 'Fahrzeug')).toHaveTextContent('Florian 1');
    expect(zelleNachKopf(container, zeile, 'Position')).toHaveTextContent('F');
    // Kein Auslöser der Einteilung; der Name bleibt der einzige Link.
    expect(within(zeile).queryByRole('button', { name: /bearbeiten|eintragen/ })).toBeNull();
  });

  it('Position als Kürzel; leeren sendet nach „Speichern“ explizit null', async () => {
    // Clear muss explizit null senden (nicht absent), sonst verschluckt JSON.stringify das Feld
    // und das Backend behält den Altwert.
    let patchBody: unknown = 'NICHT_AUFGERUFEN';
    server.use(
      http.patch('/api/incidents/7/personnel/10', async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...disponiert[0], staerke_position: null });
      }),
    );
    const { container } = render(einsatz(), [
      disponiert[0],
      {
        ...disponiert[0],
        id: 11,
        personal_id: 6,
        name: 'Uwe Unter',
        staerke_position: 'unterfuehrer',
      },
    ]);
    await bereit();
    const uwe = container.querySelector('[data-row-key="11"]') as HTMLElement;
    expect(zelleNachKopf(container, uwe, 'Position')).toHaveTextContent(/^UF$/);

    await userEvent.click(
      screen.getByRole('button', { name: 'Position zu Thomas Müller bearbeiten' }),
    );
    const feld = screen
      .getByRole('combobox', { name: 'Position zu Thomas Müller' })
      .closest('.ant-select')!;
    await userEvent.click(feld.querySelector<HTMLElement>('.ant-select-clear')!);
    // Wählen allein schreibt nicht (D4).
    expect(patchBody).toBe('NICHT_AUFGERUFEN');
    await userEvent.click(
      screen.getByRole('button', { name: 'Position zu Thomas Müller speichern' }),
    );
    await waitFor(() =>
      expect(patchBody).toEqual({
        staerke_position: null,
        erwartet: { staerke_position: 'fuehrer' },
      }),
    );
  });

  it('Position mit überholtem Stand: Rückfrage nennt die aktuelle Position, „Meine Änderung übernehmen“ ohne Altwert (LLH-1945)', async () => {
    const koerper: Record<string, unknown>[] = [];
    let stand = { ...disponiert[0] };
    server.use(
      http.patch('/api/incidents/7/personnel/10', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        koerper.push(body);
        const erwartet = body.erwartet as { staerke_position?: string | null } | undefined;
        if (erwartet && erwartet.staerke_position !== stand.staerke_position) {
          return HttpResponse.json({ error: 'veraltet', grund: 'veraltet' }, { status: 409 });
        }
        stand = { ...stand, staerke_position: body.staerke_position as string };
        return HttpResponse.json(stand);
      }),
    );
    render(einsatz(), [stand]);
    await bereit();
    await userEvent.click(
      screen.getByRole('button', { name: 'Position zu Thomas Müller bearbeiten' }),
    );
    // Ein anderer Arbeitsplatz stellt inzwischen auf Unterführer.
    stand = { ...stand, staerke_position: 'unterfuehrer' };
    server.use(http.get('/api/incidents/7/personnel', () => HttpResponse.json([stand])));
    await waehle('Position zu Thomas Müller', 'Mannschaft');
    await userEvent.click(
      screen.getByRole('button', { name: 'Position zu Thomas Müller speichern' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Zwischenzeitlich geändert');
    expect(dialog).toHaveTextContent('Position inzwischen: „Unterführer“');
    expect(koerper[0]).toEqual({
      staerke_position: 'mannschaft',
      erwartet: { staerke_position: 'fuehrer' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(koerper).toHaveLength(2));
    expect(koerper[1]).toEqual({ staerke_position: 'mannschaft' });
  });

  // ── Einteilung in der Zeile (D3–D5) ──

  it('ordnet eine Person in der Zeile einer Einheit zu: PUT erst nach „Speichern“', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.put('/api/incidents/7/units/:eid/personnel/:ep', ({ params }) => {
        aufrufe.push(`PUT ${params.eid}/${params.ep}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const ohne = { ...disponiert[0], id: 12, personal_id: 6, name: 'Zora Zebra', einheit_id: null };
    render(einsatz(), [disponiert[0], ohne]);
    await bereit();
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Zora Zebra eintragen' }));
    await waehle('Einheit zu Zora Zebra', 'Zugtrupp');
    expect(aufrufe).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Zora Zebra speichern' }));
    await waitFor(() => expect(aufrufe).toEqual(['PUT 3/12']));
  });

  it('Escape verwirft eine gewählte Einheit ohne Schreiben', async () => {
    let gesendet = 0;
    server.use(
      http.put('/api/incidents/7/units/:eid/personnel/:ep', () => {
        gesendet += 1;
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('/api/incidents/7/units/:eid/personnel/:ep', () => {
        gesendet += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const ohne = { ...disponiert[0], id: 12, personal_id: 6, name: 'Zora Zebra', einheit_id: null };
    render(einsatz(), [disponiert[0], ohne]);
    await bereit();
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Zora Zebra eintragen' }));
    await waehle('Einheit zu Zora Zebra', 'Zugtrupp');
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: 'Einheit zu Zora Zebra' })).toBeNull(),
    );
    expect(gesendet).toBe(0);
  });

  it('die Fahrzeugauswahl stellt die Fahrzeuge der eigenen Einheit voran', async () => {
    render(einsatz(), [{ ...disponiert[0], fahrzeug_id: null }]);
    // Nach `render`: dessen Grundhandler gingen sonst vor.
    server.use(
      http.get('/api/incidents/7/vehicles', () =>
        HttpResponse.json([
          { ...fahrzeuge[0], id: 9, funkrufname: 'Akkon 2', einheit_id: null },
          ...fahrzeuge,
        ]),
      ),
    );
    await bereit();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Fahrzeug zu Thomas Müller eintragen' }),
    );
    await oeffne('Fahrzeug zu Thomas Müller');
    expect(optionenVon('Fahrzeug zu Thomas Müller')).toEqual(['Florian 1 (ELW)', 'Akkon 2 (ELW)']);
  });

  it('ein Fahrzeug einer anderen Einheit trägt die Marke „andere Einheit“', async () => {
    const { container } = render(einsatz(), [{ ...disponiert[0], einheit_id: null }]);
    await screen.findByRole('button', { name: 'Fahrzeug zu Thomas Müller bearbeiten' });
    const zeile = container.querySelector('[data-row-key="10"]') as HTMLElement;
    await waitFor(() =>
      expect(zelleNachKopf(container, zeile, 'Fahrzeug')).toHaveTextContent('andere Einheit'),
    );
  });

  it('ohne Freigabe des Moduls Fahrzeuge: keine Spalte „Fahrzeug“, kein „—“ an ihrer Stelle', async () => {
    // Den Abruf selbst prüft die Personenansicht: die Verdichtungszeile über der Liste liest die
    // Fahrzeuge für ihre eigenen Zahlen (Bestand, LFH-973).
    server.use(
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(freigabenFixture({ fahrzeuge: { zugriff: false } })),
      ),
    );
    const { container } = render(einsatz());
    await bereit();
    expect(screen.queryByRole('columnheader', { name: 'Fahrzeug' })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Einheit' })).toBeInTheDocument();
    const zeile = container.querySelector('[data-row-key="10"]') as HTMLElement;
    // Jede Zelle hat ihren Kopf; keine behauptet ein leeres Fahrzeug.
    expect(zeile.querySelectorAll('td')).toHaveLength(
      container.querySelectorAll('th.ant-table-cell').length,
    );
    expect(zeile).not.toHaveTextContent('Florian 1');
    expect(within(zeile).queryByRole('button', { name: /Fahrzeug zu/ })).toBeNull();
  });

  it('ohne Freigabe des Moduls Einheiten: keine Spalte „Einheit“ und keine Gruppen', async () => {
    server.use(
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(freigabenFixture({ einheiten: { zugriff: false } })),
      ),
    );
    const { container } = render(einsatz());
    await screen.findByRole('button', { name: 'Fahrzeug zu Thomas Müller bearbeiten' });
    expect(screen.queryByRole('columnheader', { name: 'Einheit' })).toBeNull();
    expect(container.querySelector('[data-lfh="datensicht-gruppenzaehler"]')).toBeNull();
  });

  // ── Datensicht ──

  const epGebunden = disponiert[0];
  const epOhne = {
    ...disponiert[0],
    id: 12,
    personal_id: 6,
    name: 'Zora Zebra',
    staerke_position: 'mannschaft',
    status_label: 'einsatzbereit',
    status_kategorie: 'verfuegbar',
    einheit_id: null,
    fahrzeug_id: null,
  };
  const zeilenFolge = (container: HTMLElement) =>
    [...container.querySelectorAll('tr.ant-table-row')].map((r) => r.getAttribute('data-row-key'));

  /** Blendet eine voreingestellt verborgene Spalte über den Spaltenschalter ein. */
  async function blendeEin(spalte: string) {
    await userEvent.click(screen.getByRole('button', { name: /^Spalten/ }));
    await userEvent.click(await screen.findByRole('checkbox', { name: spalte }));
  }

  it('eingeschaltete Bemerkungsspalte trägt bei leerem Wert einen benannten Auslöser', async () => {
    /**
     * Leeres Bemerkungsfeld an der Personalseite. Zwei Hälften: die Spalte ist per Voreinstellung
     * abgewählt, also gibt es vorher keinen Auslöser — eine reine „ist da"-Prüfung bestünde auch
     * bei einem Platzhalter irgendwo sonst.
     */
    setzeViewportBreite(1600);
    const { container } = render(einsatz());
    await bereit();
    expect(
      screen.queryByRole('button', { name: 'Bemerkung zu Thomas Müller hinzufügen' }),
    ).toBeNull();

    await blendeEin('Bemerkung');

    const zeile = container.querySelector('[data-row-key="10"]') as HTMLElement;
    expect(
      within(zeile).getByRole('button', { name: 'Bemerkung zu Thomas Müller hinzufügen' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Spalten · 2 ausgeblendet/ })).toBeInTheDocument();
  });

  it('Bemerkung mit überholtem Stand: Rückfrage statt Fehler, „Verwerfen“ schreibt nichts (LLH-1945)', async () => {
    setzeViewportBreite(1600);
    const koerper: Record<string, unknown>[] = [];
    let stand = { ...disponiert[0], bemerkung: 'Tor 3' };
    server.use(
      http.patch('/api/incidents/7/personnel/10', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        koerper.push(body);
        return HttpResponse.json({ error: 'veraltet', grund: 'veraltet' }, { status: 409 });
      }),
    );
    const { container } = render(einsatz(), [stand]);
    await bereit();
    await blendeEin('Bemerkung');
    await userEvent.click(
      screen.getByRole('button', { name: 'Bemerkung zu Thomas Müller bearbeiten' }),
    );
    stand = { ...stand, bemerkung: 'Tor 5' };
    server.use(http.get('/api/incidents/7/personnel', () => HttpResponse.json([stand])));
    const feld = screen.getByRole('textbox');
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Halle 2');
    fireEvent.blur(feld);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Bemerkung inzwischen: „Tor 5“');
    expect(koerper).toEqual([{ bemerkung: 'Halle 2', erwartet: { bemerkung: 'Tor 3' } }]);
    // Kein Grund an der Zeile, solange die Rückfrage klärt.
    const zeile = container.querySelector('[data-row-key="10"]') as HTMLElement;
    expect(within(zeile).queryByRole('alert')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() => expect(within(zeile).getByText('Tor 5')).toBeInTheDocument());
    expect(koerper).toHaveLength(1);
    expect(within(zeile).queryByRole('alert')).toBeNull();
  });

  it('der Spaltenschalter meldet die vorab ausgeblendeten Spalten als TEXT (LLH-2543)', async () => {
    /**
     * Kein Zähl-Abzeichen: ein antd-`Badge` mit `count` und ohne `color` rendert auf
     * `token.colorError` — Rot für einen Spaltenzähler bricht „Rot bedient nichts". Der Zähler
     * steht im zugänglichen Namen des Knopfes.
     */
    localStorage.removeItem('lfh:spalten:kraefte-personen');
    setzeViewportBreite(1600);
    render(einsatz());
    await screen.findByRole('link', { name: 'Thomas Müller' });
    // Ohne eigene Wahl steht kein Zähler im Namen (LLH-1790); nach einer Wahl zählt er alle
    // verborgenen Spalten.
    expect(screen.getByRole('button', { name: /^Spalten —/ })).toBeInTheDocument();
    for (const kopf of ['Einheit', 'Abschnitt', 'Position', 'Träger', 'Ruhe', 'Bemerkung']) {
      expect(screen.queryByRole('columnheader', { name: kopf })).toBeNull();
    }
    await blendeEin('Ruhe');
    expect(screen.getByRole('button', { name: /Spalten · 5 ausgeblendet/ })).toBeInTheDocument();
  });

  it.each([
    [1024, [], ['Qualifikation', 'Einsatzfunktion']],
    [1366, ['Qualifikation'], ['Einsatzfunktion']],
    [1440, ['Qualifikation'], ['Einsatzfunktion']],
    [1600, ['Qualifikation', 'Einsatzfunktion'], []],
  ])(
    'bei %i px stehen die Spalten des Bilds ohne Schalter, was weicht, steht im Schalter (LLH-2543)',
    async (breite, dazu, weicht) => {
      localStorage.removeItem('lfh:spalten:kraefte-personen');
      setzeViewportBreite(breite);
      render(einsatz());
      await screen.findByRole('link', { name: 'Thomas Müller' });
      for (const kopf of [...dazu, 'Fahrzeug', 'Status', 'Im Einsatz']) {
        // Am Anfang: Köpfe mit Filter tragen dahinter den Filterauslöser (LLH-1086).
        expect(
          screen.getByRole('columnheader', { name: new RegExp(`^${kopf}`) }),
        ).toBeInTheDocument();
      }
      // Einsatzfunktion und Qualifikation weichen schmaleren Schirmen (Platz für eingeblendete
      // Einheit und Position, e2e/gate1-ueberlauf.spec.ts).
      for (const kopf of weicht) {
        expect(screen.queryByRole('columnheader', { name: new RegExp(`^${kopf}`) })).toBeNull();
      }
    },
  );

  it('gruppiert nach Einheit: „nicht eingeteilt“ zuerst, mit Zähler im Etikett', async () => {
    const { container } = render(einsatz(), [epGebunden, epOhne]);
    await bereit();
    // Im Streifen gesucht: die Verdichtungszeile darüber schreibt Statuswörter (LFH-973).
    const streifen = await gruppiert(container);
    expect(streifen.getByText('1 nicht eingeteilt')).toBeInTheDocument();
    expect(streifen.getByText('1 Zugtrupp')).toBeInTheDocument();
    // „nicht eingeteilt“ (Zora) vor „Zugtrupp“ (Thomas) — weder Server- noch Namensordnung.
    expect(zeilenFolge(container)).toEqual(['12', '10']);
  });

  it('benennt eine Untereinheit mit ihrem Pfad und stellt sie nach ihre Obereinheit', async () => {
    const { container } = render(einsatz(), [
      { ...epGebunden, id: 10, einheit_id: 4, fahrzeug_id: null },
      { ...epOhne, id: 12, einheit_id: 5 },
    ]);
    server.use(
      http.get('/api/incidents/7/units', () =>
        HttpResponse.json([
          { ...einheiten[0], id: 4, name: 'Staffel A', ueber_einheit_id: 5 },
          { ...einheiten[0], id: 5, name: 'Zug 1' },
        ]),
      ),
    );
    const streifen = await waitFor(() => {
      const s = container.querySelector<HTMLElement>('[data-lfh="datensicht-gruppenzaehler"]');
      expect(s).toHaveTextContent('1 Zug 1 › Staffel A');
      return within(s!);
    });
    expect(streifen.getByText('1 Zug 1')).toBeInTheDocument();
    expect(zeilenFolge(container)).toEqual(['12', '10']);
  });

  it('der Status bleibt Filter der Statusspalte', async () => {
    render(einsatz(), [epGebunden, epOhne]);
    await bereit();
    // Der Filter steht im Spaltenkopf der `Datensicht` (LLH-1086), mit Zähler je Wert.
    await kopfFilterWaehlen('Status', [/^verfügbar \(\d+\)$/]);
    await waitFor(() => expect(screen.queryByText('Thomas Müller')).toBeNull());
    expect(screen.getByText('Zora Zebra')).toBeInTheDocument();
  });

  it('ein Einheitswechsel unter dem Cursor verschiebt die Zeile NICHT (Kriterium 12)', async () => {
    /**
     * Die Zeile wandert erst, wenn Fokus und Zeiger die Sicht verlassen haben (Spec
     * `personal-ansicht`, „Einheitswechsel unter dem Zeiger“). Fokus auf dem Auslöser der
     * Einheitsangabe, wie nach dem Speichern.
     */
    const { container, client } = render(einsatz(), [epGebunden, epOhne]);
    await bereit();
    await gruppiert(container);
    const vorher = zeilenFolge(container);
    expect(vorher).toEqual(['12', '10']);

    act(() => screen.getByRole('button', { name: 'Einheit zu Zora Zebra eintragen' }).focus());
    const sicht = screen.getByRole('region', { name: 'Personen im Einsatz' });
    expect(sicht.contains(document.activeElement)).toBe(true);

    act(() => {
      client.setQueryData(einsatzKeys.personal(7), [epGebunden, { ...epOhne, einheit_id: 3 }]);
    });

    await waitFor(() =>
      expect(
        within(
          container.querySelector<HTMLElement>('[data-lfh="datensicht-gruppenzaehler"]')!,
        ).getByText('2 Zugtrupp'),
      ).toBeInTheDocument(),
    );
    expect(zeilenFolge(container)).toEqual(vorher);
  });

  it('Gegenprobe: OHNE Fokus in der Sicht ordnet sich die Liste sofort neu', async () => {
    const { container, client } = render(einsatz(), [epGebunden, epOhne]);
    await bereit();
    await gruppiert(container);
    expect(zeilenFolge(container)).toEqual(['12', '10']);

    act(() => {
      client.setQueryData(einsatzKeys.personal(7), [epGebunden, { ...epOhne, einheit_id: 3 }]);
    });

    // Beide in „Zugtrupp“, dort nach Namen: Thomas vor Zora.
    await waitFor(() => expect(zeilenFolge(container)).toEqual(['10', '12']));
  });

  describe('unter md', () => {
    it('steht keine Tabelle, sondern Karten mit Einteilung und ohne Zeilenaktion', async () => {
      setzeViewportBreite(390);
      const { container } = render(einsatz());
      await bereit();
      expect(container.querySelector('.ant-table')).toBeNull();
      expect(container.querySelectorAll('[data-lfh="datensicht-karte"]')).toHaveLength(1);
      // Der Statusslot trägt ein Etikett mit Text, nicht das Auswahlfeld der Spalte — ein Select
      // mit Mindestbreite drückte eine 390-px-Karte breit.
      const karte = container.querySelector('[data-lfh="datensicht-karte"]') as HTMLElement;
      expect(within(karte).getByText('alarmiert')).toBeInTheDocument();
      expect(karte.querySelector('.ant-select')).toBeNull();
      // Dieselben Angaben wie in der Zeile (`sekundaer`), der Name führt in die Ansicht.
      for (const name of [
        'Einheit zu Thomas Müller bearbeiten',
        'Fahrzeug zu Thomas Müller bearbeiten',
        'Position zu Thomas Müller bearbeiten',
      ]) {
        expect(within(karte).getByRole('button', { name })).toBeInTheDocument();
      }
      expect(within(karte).getByRole('link', { name: 'Thomas Müller' })).toHaveAttribute(
        'href',
        '/einsaetze/7/personal/10',
      );
      expect(
        within(karte).queryByRole('button', { name: /entlassen|Weitere Aktionen/ }),
      ).toBeNull();
    });
  });

  it('Gegenprobe: ab md steht die Tabelle', async () => {
    const { container } = render(einsatz());
    await bereit();
    expect(container.querySelector('.ant-table')).not.toBeNull();
    expect(container.querySelector('[data-lfh="datensicht-karte"]')).toBeNull();
  });
});

/**
 * Die Zelle einer Zeile über den Spaltenkopf, nicht über einen Positionsindex: eine neue oder
 * ausgeblendete Spalte verschöbe jeden Index lautlos.
 */
function zelleNachKopf(container: HTMLElement, zeile: HTMLElement, kopf: string): HTMLElement {
  const koepfe = [...container.querySelectorAll('th.ant-table-cell')].map((th) => th.textContent);
  const index = koepfe.indexOf(kopf);
  expect(
    index,
    `Spaltenkopf „${kopf}" nicht gefunden (gefunden: ${koepfe.join(', ')})`,
  ).toBeGreaterThanOrEqual(0);
  const zellen = zeile.querySelectorAll('td');
  expect(zellen.length, 'Zeile hat weniger Zellen als Spaltenköpfe').toBeGreaterThan(index);
  return zellen[index] as HTMLElement;
}

/**
 * Datenzustände der Personalseite. Drei Quellen fallen unabhängig aus: die **Dispositionsliste**
 * (tauscht die Datensicht gegen die Fehlermeldung), der **Statuskatalog** (Banner über der Tabelle)
 * und der **Stamm-Pool** (Ausfall im Auswahlfeld statt „Keine freien Personen").
 *
 * Je Zusicherung „X nicht im DOM" steht die Partnerzusicherung „X ist im DOM" mit gleichem Literal;
 * je Fall scheitert genau eine Query, damit „Erneut abrufen" eindeutig bleibt.
 */
describe('PersonenAnsicht · Datenzustände', () => {
  const gruenerBoden = () => [
    meHandler(admin),
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz())),
    http.get('/api/incidents/7/personnel', () => HttpResponse.json([])),
    http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten)),
    http.get('/api/incidents/7/vehicles', () => HttpResponse.json(fahrzeuge)),
    http.get('/api/personnel-statuses', () =>
      HttpResponse.json([
        { id: 2, label: 'alarmiert', kategorie: 'gebunden', farbe: null, sortier: 20 },
      ]),
    ),
    http.get('/api/personnel', () => HttpResponse.json([])),
  ];

  function zeige(...abweichungen: ReturnType<typeof http.get>[]) {
    // Abweichung vorn: `server.use` reiht in Übergabereihenfolge ein, der erste Treffer gewinnt.
    server.use(...abweichungen, ...gruenerBoden());
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<PersonenAnsicht />} />
      </Routes>,
      { route: '/einsaetze/7/kraefteuebersicht?ansicht=personen' },
    );
  }

  it('gescheiterte Dispositionsliste: Fehler statt Leertext', async () => {
    zeige(http.get('/api/incidents/7/personnel', () => new HttpResponse(null, { status: 500 })));
    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch kein Personal im Einsatz')).not.toBeInTheDocument();
  });

  it('leere Dispositionsliste: Startfläche und KEIN Fehler', async () => {
    zeige();
    expect(await screen.findByText('Noch kein Personal im Einsatz')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });

  /**
   * Veralteter Stand = `isError` mit Zeilen im Zwischenspeicher — nicht `isFetching`, nicht
   * `isStale`. Der Ablauf ist der echte: erst ein geglückter Abruf, dann eine gescheiterte
   * Aktualisierung; die Zeilen müssen stehen bleiben.
   *
   * Assertiert wird der Banner-Text, nicht der Knopf „Erneut abrufen": den tragen
   * `SeitenStandVeraltet`, `SeitenFehler` und das Statuskatalog-Banner.
   */
  it('meldet den veralteten Stand, wenn die Aktualisierung mit Zeilen im Cache scheitert', async () => {
    const { client } = zeige(
      http.get('/api/incidents/7/personnel', () => HttpResponse.json(disponiert)),
    );
    await screen.findByText('Thomas Müller');

    server.use(
      http.get('/api/incidents/7/personnel', () => new HttpResponse(null, { status: 500 })),
    );
    await client.refetchQueries({ queryKey: einsatzKeys.personal(7) });

    expect(await screen.findByText(/Aktualisierung fehlgeschlagen/)).toBeInTheDocument();
    // Die Zeile aus dem Zwischenspeicher bleibt stehen — der Fehler verdrängt sie nicht.
    expect(screen.getByText('Thomas Müller')).toBeInTheDocument();
    expect(
      screen.queryByText('Disponiertes Personal konnte nicht geladen werden'),
    ).not.toBeInTheDocument();
  });

  it('gescheiterter Statuskatalog: Banner über der Tabelle', async () => {
    zeige(http.get('/api/personnel-statuses', () => new HttpResponse(null, { status: 500 })));
    expect(
      await screen.findByText(
        'Statuskatalog konnte nicht geladen werden — Statuswechsel derzeit nicht möglich',
      ),
    ).toBeInTheDocument();
  });

  it('Partnerhälfte: mit Statuskatalog steht kein Banner', async () => {
    zeige();
    await screen.findByText('Noch kein Personal im Einsatz');
    expect(
      screen.queryByText(
        'Statuskatalog konnte nicht geladen werden — Statuswechsel derzeit nicht möglich',
      ),
    ).not.toBeInTheDocument();
  });

  it('gescheiterter Stamm-Pool: das Auswahlfeld nennt den Ausfall statt „Keine freien Personen"', async () => {
    zeige(http.get('/api/personnel', () => new HttpResponse(null, { status: 500 })));
    await screen.findByText('Noch kein Personal im Einsatz');
    await oeffnePersonalAuswahl();
    expect(
      await screen.findByText('Personalliste konnte nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Keine freien Personen')).not.toBeInTheDocument();
  });

  it('Partnerhälfte: leerer Stamm-Pool behält „Keine freien Personen"', async () => {
    zeige();
    await screen.findByText('Noch kein Personal im Einsatz');
    await oeffnePersonalAuswahl();
    expect(await screen.findByText('Keine freien Personen')).toBeInTheDocument();
    expect(screen.queryByText('Personalliste konnte nicht geladen werden')).not.toBeInTheDocument();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Kaltstart ohne Netz: Ladefehler mit erneutem Abruf statt Leertext', async () => {
      setzeOnline(false);
      server.use(...gruenerBoden());
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, die Disposition nicht.
      const client = neuerQueryClient();
      client.setQueryData(einsatzKeys.einsatz(7), einsatz());
      client.setQueryData(einsatzKeys.modulFreigaben(7), freigabenFixture());
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/kraefteuebersicht" element={<PersonenAnsicht />} />
        </Routes>,
        { route: '/einsaetze/7/kraefteuebersicht?ansicht=personen', client },
      );
      expect(
        await screen.findByText('Disponiertes Personal konnte nicht geladen werden'),
      ).toBeInTheDocument();
      expect(screen.queryByText('Noch kein Personal im Einsatz')).toBeNull();
    });
  });
});

/**
 * Ad-hoc-Disposition als Schnellerfassung. An der Bereitstellung wird eine Helferkette am Stück
 * aufgenommen — der Fall für den Serienmodus. Geprüft wird, was an dieser Maske verdrahtet ist:
 * Fokus, Enter, Serie, Wertübernahme. Die Hülle prüft `components/Erfassung.test.tsx`.
 */
describe('PersonenAnsicht — Ad-hoc-Schnellerfassung', () => {
  /**
   * Immer im Dialog greifen: die Tabelle dahinter trägt eine sortierbare Spalte „Name" mit
   * `aria-label`, ein `getByLabelText('Name')` auf `screen` fände zwei Knoten.
   */
  const imDialog = () => within(screen.getByRole('dialog'));

  /** Öffnet den Ad-hoc-Dialog und sammelt die abgesetzten POST-Bodies. */
  async function oeffneAdhoc() {
    const gesendet: unknown[] = [];
    render(einsatz());
    server.use(
      http.post('/api/incidents/7/personnel', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json({ ...disponiert[0], id: 99 });
      }),
    );
    await screen.findByText('Thomas Müller');
    await userEvent.click(screen.getByRole('button', { name: 'Ad-hoc-Person' }));
    await screen.findByRole('dialog');
    return gesendet;
  }

  it('öffnet mit Fokus im Namensfeld', async () => {
    await oeffneAdhoc();
    await waitFor(() => expect(document.activeElement).toBe(imDialog().getByLabelText('Name')));
  });

  it('Enter im Namensfeld disponiert und schliesst den Dialog', async () => {
    const gesendet = await oeffneAdhoc();
    await userEvent.type(imDialog().getByLabelText('Name'), 'Dr. Schmidt{Enter}');

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ adhoc: { name: 'Dr. Schmidt' } });
    /**
     * `queryByRole('dialog')).toBeNull()` wäre nie grün: jsdom feuert kein
     * `transitionend`/`animationend`, und antds Modal räumt seinen Knoten erst am Ende der
     * Zoom-Bewegung ab. Beobachtbar ist der Verlassen-Zustand — er belegt, dass `onFertig`
     * geschlossen hat. (Der Serienlauf tut das nicht, siehe Gegenprobe darunter.)
     */
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveClass('ant-zoom-leave'));
  });

  it('„Speichern und nächste" hält den Dialog offen, zählt mit und behält die Wiederholfelder', async () => {
    /**
     * Trägerorganisation und Stärke-Position gehören zur Kette, nicht zur Person — sie überleben
     * das Speichern, der Name nicht. Mit dem zurückkehrenden Fokus ist der zweite Datensatz reine
     * Namenseingabe.
     */
    const gesendet = await oeffneAdhoc();
    const nutzer = userEvent.setup();

    // Der Schalter steht per Vorgabe aus — ohne ihn gäbe es keine Übernahme.
    await nutzer.click(imDialog().getByRole('checkbox', { name: 'Werte behalten' }));
    await nutzer.type(imDialog().getByLabelText('Name'), 'Dr. Schmidt');
    await nutzer.type(imDialog().getByLabelText('Trägerorganisation'), 'KV Musterstadt');
    // Die zweite Übernahme läuft über `components/Select`, nicht über ein `<input>` — dass
    // `setFieldsValue` dort greift, ist der Prüfpunkt. Der Dialog trägt genau eine Combobox
    // (Stärke-Position).
    await nutzer.click(imDialog().getByRole('combobox'));
    // Klickbar ist `.ant-select-item-option-content`; der `role="option"`-Knoten ist nur das
    // a11y-Spiegelelement und reagiert nicht auf Klicks.
    await nutzer.click(
      await screen.findByText(
        (_, el) =>
          typeof el?.className === 'string' &&
          el.className.includes('ant-select-item-option-content') &&
          el.textContent === 'Führer',
      ),
    );
    await nutzer.click(imDialog().getByRole('button', { name: 'Speichern und nächste' }));

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      adhoc: {
        name: 'Dr. Schmidt',
        traegerorganisation: 'KV Musterstadt',
        staerke_position: 'fuehrer',
      },
    });

    // Offen geblieben, mit Zähler.
    expect(await imDialog().findByText('Erfasst: 1')).toBeInTheDocument();
    // Übernahme greift, der Name ist frei, der Fokus steht wieder im ersten Feld.
    await waitFor(() =>
      expect(imDialog().getByLabelText('Trägerorganisation')).toHaveValue('KV Musterstadt'),
    );
    expect(imDialog().getByLabelText('Name')).toHaveValue('');
    await waitFor(() => expect(document.activeElement).toBe(imDialog().getByLabelText('Name')));

    // Der zweite Datensatz ist reine Namenseingabe — Enter genügt. Der abgesetzte Rumpf ist der
    // stärkere Beleg: beide Wiederholfelder sind dabei, obwohl dazwischen zurückgesetzt wurde.
    await nutzer.type(imDialog().getByLabelText('Name'), 'Frau Meier{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(2));
    expect(gesendet[1]).toMatchObject({
      adhoc: {
        name: 'Frau Meier',
        traegerorganisation: 'KV Musterstadt',
        staerke_position: 'fuehrer',
      },
    });
  });

  it('ein abgelehntes Speichern lässt den Wortlaut stehen', async () => {
    // Ohne `mutateAsync` leerte die Hülle die Felder, obwohl nichts ankam.
    render(einsatz());
    server.use(
      http.post('/api/incidents/7/personnel', () =>
        HttpResponse.json({ error: 'Name bereits disponiert' }, { status: 409 }),
      ),
    );
    await screen.findByText('Thomas Müller');
    await userEvent.click(screen.getByRole('button', { name: 'Ad-hoc-Person' }));
    await screen.findByRole('dialog');
    await userEvent.type(imDialog().getByLabelText('Name'), 'Dr. Schmidt{Enter}');

    await screen.findByText('Name bereits disponiert');
    // Gegenprobe zum Test oben: kein Verlassen-Zustand — der Dialog steht.
    expect(screen.getByRole('dialog')).not.toHaveClass('ant-zoom-leave');
    expect(imDialog().getByLabelText('Name')).toHaveValue('Dr. Schmidt');
  });
});

/** Öffnet den Disponier-Dialog über den Kopfknopf und darin die Personenauswahl. */
async function oeffnePersonalAuswahl() {
  await userEvent.click(screen.getByRole('button', { name: 'Personal disponieren' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('combobox', { name: 'Personen' }));
}

describe('PersonenAnsicht — Kräfte-Zeitachse (LFH-552)', () => {
  const zelleDerSpalte = (titel: string) => {
    const kopf = [...document.querySelectorAll('th')].map((t) => t.textContent);
    const i = kopf.indexOf(titel);
    expect(i).toBeGreaterThan(-1);
    const zeile = document.querySelector('[data-row-key="10"]') as HTMLElement;
    return zeile.querySelectorAll('td')[i] as HTMLElement;
  };
  /** „Ruhe“ steht seit LLH-1060 im Spaltenschalter (D7). */
  async function zeigeRuhe() {
    await userEvent.click(screen.getByRole('button', { name: /^Spalten/ }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Ruhe' }));
  }

  it('ohne Ereignisse: „—" in Einsatzdauer und Ruhe, nie eine Zahl', async () => {
    setzeViewportBreite(1440);
    render(einsatz());
    await screen.findByText('Thomas Müller');
    await zeigeRuhe();
    await waitFor(() => expect(zelleDerSpalte('Im Einsatz')).toHaveTextContent('—'));
    expect(zelleDerSpalte('Ruhe')).toHaveTextContent('—');
    expect(zelleDerSpalte('Im Einsatz').textContent).not.toMatch(/\d/);
  });

  it('laufende Periode: Einsatzdauer steht, Ruhe fehlt', async () => {
    setzeViewportBreite(1440);
    const beginn = new Date(Date.now() - (2 * 60 + 5) * 60_000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
    server.use(
      http.get('/api/incidents/7/personnel/timeline', () =>
        HttpResponse.json([
          { personal_id: 10, perioden: [{ beginn_at: beginn, anker: 'alarmierung' }] },
        ]),
      ),
    );
    render(einsatz());
    await screen.findByText('Thomas Müller');
    await zeigeRuhe();
    await waitFor(() => expect(zelleDerSpalte('Im Einsatz')).toHaveTextContent('2 h 05 min'));
    expect(zelleDerSpalte('Ruhe')).toHaveTextContent('—');
    // Unter den Grenzwerten keine Einstufung (LLH-730).
    expect(zelleDerSpalte('Im Einsatz').querySelector('[data-lfh="dauer-einstufung"]')).toBeNull();
  });

  // Spec `kraefte-zeitachse`, „Einstufung gegen die Grenzwerte des Einsatzes“ (LLH-730).
  // Zeitpunkte VOR `render()` rechnen, nie im Handler: Die Uhr der Seite (`useUhr`) liest die Zeit
  // beim Einhängen. Käme `vor(60)` erst mit der Anfrage, läge es unter Last mehr als eine Sekunde
  // hinter der Uhr, und aus „1 h“ würden „59 min“ (LLH-1643).
  const vor = (minuten: number) =>
    new Date(Date.now() - minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

  it('„Ruhe zu kurz": Wiedereinsatz nach 2 h Ruhe, die Einsatzdauer trägt das Wort', async () => {
    setzeViewportBreite(1440);
    const perioden = [
      {
        beginn_at: vor(9 * 60),
        anker: 'alarmierung',
        ende_at: vor(3 * 60),
        ende_art: 'entlassung',
      },
      { beginn_at: vor(60), anker: 'alarmierung' },
    ];
    server.use(
      http.get('/api/incidents/7/personnel/timeline', () =>
        HttpResponse.json([{ personal_id: 10, perioden }]),
      ),
    );
    render(einsatz());
    await screen.findByText('Thomas Müller');
    await zeigeRuhe();
    await waitFor(() => expect(zelleDerSpalte('Im Einsatz')).toHaveTextContent('1 h Ruhe zu kurz'));
    expect(zelleDerSpalte('Im Einsatz').querySelector('[title]')?.getAttribute('title')).toMatch(
      /^Ruhe davor 2 h, Mindestruhe 8 h · Im Dienst seit /,
    );
    // „Ruhe“ bleibt neutral: ohne Wort.
    expect(zelleDerSpalte('Ruhe').querySelector('[data-lfh="dauer-einstufung"]')).toBeNull();
  });

  it('nach dem Ende einer langen Periode: keine Einstufung, Ruhe neutral', async () => {
    setzeViewportBreite(1440);
    const perioden = [
      {
        beginn_at: vor(14 * 60),
        anker: 'alarmierung',
        ende_at: vor(60),
        ende_art: 'entlassung',
      },
    ];
    server.use(
      http.get('/api/incidents/7/personnel/timeline', () =>
        HttpResponse.json([{ personal_id: 10, perioden }]),
      ),
    );
    render(einsatz());
    await screen.findByText('Thomas Müller');
    await zeigeRuhe();
    await waitFor(() => expect(zelleDerSpalte('Ruhe')).toHaveTextContent('1 h'));
    expect(zelleDerSpalte('Im Einsatz')).toHaveTextContent('—');
    expect(document.querySelector('[data-lfh="dauer-einstufung"]')).toBeNull();
  });
});

/**
 * LFH-733 (Spec `demo-daten`): Demo-Personal bleibt in der Pool-Auswahl, steht aber gesammelt in
 * der Gruppe „Demo-Daten“ hinter allen echten Personen; disponiertes Demo-Personal trägt die
 * Marke „Demo“ in der Tabelle.
 */
describe('PersonenAnsicht · Demo-Marke', () => {
  const stamm = (id: number, name: string, personalnummer: string, ist_demo: boolean) => ({
    id,
    benutzer_id: null,
    name,
    personalnummer,
    traegerorganisation: null,
    telefon: null,
    staerke_position: null,
    bemerkung: null,
    dienststatus: 'in_dienst',
    angelegt_at: '2026-05-26 09:00:00',
    qualifikationen: [],
    ist_demo,
  });

  // Eigener Handler-Satz statt `render()`: dessen Pool-Handler stünde vor jedem vorher
  // registrierten (`server.use` reiht vorn ein).
  function zeige(eps: unknown[], pool: ReturnType<typeof stamm>[]) {
    server.use(
      meHandler(admin),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz())),
      http.get('/api/incidents/7/personnel', () => HttpResponse.json(eps)),
      http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten)),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json(fahrzeuge)),
      http.get('/api/personnel-statuses', () =>
        HttpResponse.json([
          { id: 2, label: 'alarmiert', kategorie: 'gebunden', farbe: null, sortier: 20 },
        ]),
      ),
      http.get('/api/personnel', () => HttpResponse.json(pool)),
    );
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<PersonenAnsicht />} />
      </Routes>,
      { route: '/einsaetze/7/kraefteuebersicht?ansicht=personen' },
    );
  }

  it('Auswahl: echte Personen vorn, die Gruppe „Demo-Daten“ dahinter, Demo wählbar', async () => {
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/7/personnel/bulk', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json([{ ...disponiert[0], id: 30, personal_id: 2, ist_demo: true }], {
          status: 201,
        });
      }),
    );
    zeige([], [stamm(2, 'Dora Demo', 'DEMO-P-001', true), stamm(1, 'Erna Echt', 'P-1', false)]);
    await screen.findByText('Noch kein Personal im Einsatz');
    await oeffnePersonalAuswahl();
    await screen.findByText('Erna Echt (P-1)');
    const eintraege = [
      ...document.querySelectorAll<HTMLElement>('.ant-select-dropdown .ant-select-item'),
    ].map((e) => e.textContent);
    expect(eintraege).toEqual(['Erna Echt (P-1)', 'Demo-Daten', 'Dora Demo (DEMO-P-001)Demo']);

    await userEvent.click(screen.getByText('Dora Demo (DEMO-P-001)'));
    // Die Auswahl allein disponiert nicht (LFH-983), erst der Knopf im Dialog.
    expect(gesendet).toEqual([]);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Disponieren' }),
    );
    await waitFor(() =>
      expect(gesendet).toEqual([{ personal_ids: [2], einheit_id: null, fahrzeug_id: null }]),
    );
  });

  it('Tabelle: nur die Demo-Disposition trägt „Demo“', async () => {
    zeige(
      [
        { ...disponiert[0], id: 10, personal_id: 1, name: 'Erna Echt', ist_demo: false },
        { ...disponiert[0], id: 11, personal_id: 2, name: 'Dora Demo', ist_demo: true },
      ],
      [],
    );
    const demoZeile = (await screen.findByText('Dora Demo')).closest('tr')!;
    const echteZeile = screen.getByText('Erna Echt').closest('tr')!;
    expect(within(demoZeile).getByText('Demo')).toBeInTheDocument();
    expect(within(echteZeile).queryByText('Demo')).not.toBeInTheDocument();
  });
});

/** LFH-983: Der Kopf öffnet nur; disponiert wird im Dialog mit Absende-Knopf im Formular. */
describe('PersonenAnsicht · Disponieren im Dialog (LFH-983)', () => {
  it('der Kopf trägt Knöpfe, kein Auswahlfeld; der Dialog sendet erst über den Knopf', async () => {
    const { container } = render(einsatz());
    await screen.findByText('Thomas Müller');
    const kopf = container.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf).queryByRole('combobox')).toBeNull();
    expect(
      within(kopf)
        .getAllByRole('button')
        .map((b) => b.textContent),
      // Der Druck der Liste (LLH-2543) mit dem Pfeil seiner Abwandlungen.
    ).toEqual(['Personal disponieren', 'Ad-hoc-Person', 'Drucken / als PDF', '']);

    await userEvent.click(within(kopf).getByRole('button', { name: 'Personal disponieren' }));
    const dialog = await screen.findByRole('dialog');
    const knopf = within(dialog).getByRole('button', { name: 'Disponieren' });
    expect(knopf.closest('form')).not.toBeNull();
    expect(dialog.querySelector('.ant-modal-footer')).toBeNull();
    await userEvent.click(knopf);
    expect(await within(dialog).findByText('Person fehlt')).toBeInTheDocument();
  });
});

/**
 * Sortieren und Filtern im Spaltenkopf (LLH-1096, Rollout des Musters aus LLH-1086): Status,
 * Abschnitt, Träger und Position filtern, jede vergleichbare Spalte sortiert, der Stand steht in der
 * Adresse.
 */
describe('PersonenAnsicht · Sortieren und Filtern (LLH-1096)', () => {
  const einheitenMitAbschnitt = [
    { ...einheiten[0], abschnitt_id: 20, abschnitt_name: 'EA Süd' },
    { ...einheiten[0], id: 4, name: 'Staffel', abschnitt_id: 10, abschnitt_name: 'EA Nord' },
  ];
  const zweite = {
    ...disponiert[0],
    id: 11,
    personal_id: 6,
    name: 'Anna Berg',
    traegerorganisation: 'ASB',
    staerke_position: 'mannschaft',
    einheit_id: 4,
    fahrzeug_id: null,
  };
  const folge = () =>
    [...document.querySelectorAll('tbody tr[data-row-key]')].map((z) =>
      z.getAttribute('data-row-key'),
    );

  it('Sortieren und Filtern ändern die Menge und die Adresse', async () => {
    setzeViewportBreite(1600);
    render(einsatz(), [disponiert[0], zweite], [], einheitenMitAbschnitt);
    await bereit('Anna Berg');

    await kopfFilterWaehlen('Abschnitt', ['EA Nord (1)']);
    await waitFor(() => expect(folge()).toEqual(['11']));
    await waitFor(() =>
      expect(ort.aktuell).toBe(
        '/einsaetze/7/kraefteuebersicht?ansicht=personen&f.abschnitt=EA%2520Nord',
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() => expect(folge()).toHaveLength(2));
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Position/ })));
    await waitFor(() =>
      expect(ort.aktuell).toBe(
        '/einsaetze/7/kraefteuebersicht?ansicht=personen&sort=position%3Aauf',
      ),
    );
  });

  it('eine Adresse mit Filter zeigt dieselbe Liste', async () => {
    setzeViewportBreite(1600);
    render(
      einsatz(),
      [disponiert[0], zweite],
      [],
      einheitenMitAbschnitt,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&f.position=mannschaft',
    );
    await screen.findByText('Anna Berg');
    expect(screen.queryByText('Thomas Müller')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Filter Position: Mannschaft entfernen' }),
    ).toBeInTheDocument();
  });
});

/**
 * Die Ansicht „Personen“ der Kräfte (LLH-2543, Entwurf LLH-2294): Spalten wie im Bild, Gruppieren
 * nach Einheit · Abschnitt · keine in der Adresse, die Ansichtswahl führt zur Tafel, ohne Freigabe
 * Personal steht die Sperre mit Grund.
 */
describe('PersonenAnsicht · Ansicht der Kräfte (LLH-2543)', () => {
  const einheitenMitAbschnitt = [
    { ...einheiten[0], abschnitt_id: 20, abschnitt_name: 'EA Süd' },
    { ...einheiten[0], id: 4, name: 'Staffel', abschnitt_id: 10, abschnitt_name: 'EA Nord' },
  ];
  const zweite = {
    ...disponiert[0],
    id: 11,
    personal_id: 6,
    name: 'Anna Berg',
    funktion: 'Notfallsanitäter',
    staerke_position: 'mannschaft',
    einheit_id: 4,
    fahrzeug_id: null,
  };

  it('zeigt vorab Name, Qualifikation, Einsatzfunktion, Fahrzeug, Status und Im Einsatz', async () => {
    localStorage.removeItem('lfh:spalten:kraefte-personen');
    setzeViewportBreite(1600);
    render(einsatz());
    await screen.findByRole('link', { name: 'Thomas Müller' });
    const koepfe = [...document.querySelectorAll('thead th')]
      .map((t) => t.getAttribute('aria-label') ?? t.textContent?.trim())
      .filter(Boolean);
    for (const kopf of ['Name', 'Qualifikation', 'Einsatzfunktion', 'Fahrzeug', 'Status']) {
      expect(koepfe).toContain(kopf);
    }
    expect(koepfe.some((k) => k?.startsWith('Im Einsatz'))).toBe(true);
    // Einheit und Position sind einblendbar, nicht weg: die Gruppen tragen die Einheit.
    for (const kopf of ['Einheit', 'Position', 'Abschnitt', 'Träger', 'Ruhe', 'Bemerkung']) {
      expect(koepfe).not.toContain(kopf);
    }
    expect(screen.getByRole('button', { name: /^Spalten —/ })).toBeInTheDocument();
  });

  it('gruppiert nach Abschnitt und schreibt die Wahl in die Adresse', async () => {
    setzeViewportBreite(1600);
    const { container } = render(einsatz(), [disponiert[0], zweite], [], einheitenMitAbschnitt);
    await bereit('Anna Berg');
    await gruppiert(container);
    await waehle('Gruppieren', 'Abschnitt');
    await waitFor(() => expect(ort.aktuell).toContain('gruppe=abschnitt'));
    const streifen = await waitFor(() => {
      const s = container.querySelector<HTMLElement>('[data-lfh="datensicht-gruppenzaehler"]');
      expect(s).toHaveTextContent('EA Nord');
      return s!;
    });
    expect(streifen).toHaveTextContent('EA Süd');
    expect(streifen).not.toHaveTextContent('Zugtrupp');
  });

  it('„keine“ zeigt die Liste ohne Gruppen', async () => {
    const { container } = render(
      einsatz(),
      [disponiert[0], zweite],
      [],
      einheitenMitAbschnitt,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&gruppe=keine',
    );
    await bereit('Anna Berg');
    expect(container.querySelector('[data-lfh="datensicht-gruppenzaehler"]')).toBeNull();
  });

  it('die Ansichtswahl führt zur Tafel und zum Verlauf', async () => {
    render(einsatz());
    await bereit();
    const wahl = screen.getByRole('radiogroup', { name: 'Ansicht' });
    expect(within(wahl).getByRole('radio', { name: 'Personen' })).toBeChecked();
    await userEvent.click(within(wahl).getByRole('radio', { name: 'Verlauf' }));
    await waitFor(() => expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=verlauf'));
  });

  it('ohne Freigabe Personal steht die Sperre mit Grund, die Liste wird nicht abgefragt', async () => {
    let abgefragt = false;
    const merke = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname === '/api/incidents/7/personnel') abgefragt = true;
    };
    server.events.on('request:start', merke);
    server.use(
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(freigabenFixture({ personal: { zugriff: false } })),
      ),
    );
    render(einsatz());
    expect(await screen.findByText('Modul Personal gesperrt')).toBeInTheDocument();
    server.events.removeListener('request:start', merke);
    expect(screen.getByRole('radiogroup', { name: 'Ansicht' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Personal disponieren' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(abgefragt).toBe(false);
  });
});

describe('PersonenAnsicht — Fragezeile (LLH-2547)', () => {
  /** Ohne Einheit und einsatzbereit: frei. Thomas Müller steht gebunden in der Einheit. */
  const ohneEinheit = {
    ...disponiert[0],
    id: 11,
    personal_id: 6,
    name: 'Erika Muster',
    einheit_id: null,
    fahrzeug_id: null,
    status_id: 3,
    status_label: 'einsatzbereit',
    status_kategorie: 'verfuegbar',
  };
  const zeilen = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('tbody tr[data-row-key]')].map((z) =>
      z.getAttribute('data-row-key'),
    );
  const frei = () => screen.getByRole('button', { name: /Wer ist frei/ });

  it('steht über der Liste mit denselben Fragen wie die Tafel', async () => {
    render(einsatz(), [disponiert[0], ohneEinheit]);
    await bereit();
    const zeile = screen.getByRole('group', { name: 'Fragen zur Lage der Kräfte' });
    expect(
      within(zeile)
        .getAllByRole('button')
        .map((k) => k.getAttribute('data-frage')),
    ).toEqual(['da', 'frei', 'rueckmeldung', 'abloesung', 'ausfall', 'erwartet']);
  });

  it('eine gewählte Frage filtert die Liste, steht in der Adresse und im Filterhinweis', async () => {
    const { container } = render(einsatz(), [disponiert[0], ohneEinheit]);
    await bereit();
    await waitFor(() => expect(frei()).toBeEnabled());
    await userEvent.click(frei());
    await waitFor(() => expect(zeilen(container)).toEqual(['11']));
    expect(frei()).toHaveAttribute('aria-pressed', 'true');
    expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen&frage=frei');
    const band = container.querySelector('[data-lfh="filterhinweis"]');
    expect(band).toHaveTextContent('1 von 2 Kräften');
    expect(band).toHaveTextContent('Wer ist frei');
    // Dieselbe Frage noch einmal hebt auf.
    await userEvent.click(frei());
    await waitFor(() => expect(zeilen(container).sort()).toEqual(['10', '11']));
    expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen');
  });

  it('?frage= filtert schon beim Aufbau; „Filter zurücksetzen“ räumt die Frage', async () => {
    const { container } = render(
      einsatz(),
      [disponiert[0], ohneEinheit],
      [],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&frage=frei',
    );
    await waitFor(() => expect(zeilen(container)).toEqual(['11']));
    const band = container.querySelector('[data-lfh="filterhinweis"]') as HTMLElement;
    await userEvent.click(within(band).getByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() => expect(zeilen(container).sort()).toEqual(['10', '11']));
    expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen');
  });

  it('die Frage bleibt beim Wechsel zur Tafel und zum Verlauf stehen', async () => {
    render(
      einsatz(),
      [disponiert[0], ohneEinheit],
      [],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&frage=frei',
    );
    await screen.findByText('Erika Muster');
    const wahl = screen.getByRole('radiogroup', { name: 'Ansicht' });
    await userEvent.click(within(wahl).getByRole('radio', { name: 'Tafel' }));
    await waitFor(() => expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?frage=frei'));
  });

  it('Verlauf behält die Frage ebenfalls', async () => {
    render(
      einsatz(),
      [disponiert[0], ohneEinheit],
      [],
      einheiten,
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&frage=frei',
    );
    await screen.findByText('Erika Muster');
    const wahl = screen.getByRole('radiogroup', { name: 'Ansicht' });
    await userEvent.click(within(wahl).getByRole('radio', { name: 'Verlauf' }));
    await waitFor(() =>
      expect(ort.aktuell).toBe('/einsaetze/7/kraefteuebersicht?ansicht=verlauf&frage=frei'),
    );
  });
});

/**
 * Startfläche der leeren Liste (LLH-2640, Variante A): Personal aus dem Stamm, Einheit aus einer
 * Vorlage mit Personal, ad hoc; darunter, was erwartet wird.
 */
describe('PersonenAnsicht · Startfläche der leeren Liste (LLH-2640)', () => {
  const stammKraft = (id: number) => ({
    id,
    name: `Kraft ${id}`,
    personalnummer: `P-${id}`,
    funktion: null,
    traegerorganisation: null,
    qualifikationen: [],
    dienststatus: 'in_dienst',
    ist_demo: false,
  });
  const vorlage = (id: number, personal: unknown[]) => ({
    id,
    name: `Vorlage ${id}`,
    material: [],
    fahrzeuge: [],
    personal,
    aktiv: true,
    ist_demo: false,
    sortier: id,
    typ_id: 1,
    typ_label: 'Gruppe',
    soll_eigen: false,
    quali_soll_eigen: false,
  });
  const erwarteteNf = (id: number, status: string) => ({
    id,
    einsatz_id: 7,
    art: 'Helfende',
    anzahl: 6,
    status,
    einheit_ids: [],
    material_ids: [],
    zusage_rufnamen: [],
    eintreffen_erwartet_at: null,
    ziel_br_id: null,
    ziel_abschnitt_id: null,
    ziel_text: null,
  });

  function zeige(
    einsatzObj = einsatz(),
    { personal = [] as unknown[], nachforderungen = [] as unknown[] } = {},
  ) {
    render(einsatzObj, personal, [{ ...disponiert[0], id: 11, personal_id: 3 }]);
    server.use(
      // Drei im Dienst, eine davon schon entlassen: zwei stehen zur Wahl.
      http.get('/api/personnel', () =>
        HttpResponse.json([stammKraft(1), stammKraft(2), stammKraft(3)]),
      ),
      http.get('/api/unit-templates', () =>
        HttpResponse.json([vorlage(1, [{ personal_id: 1 }]), vorlage(2, [])]),
      ),
      http.get('/api/incidents/7/resource-requests', () => HttpResponse.json(nachforderungen)),
    );
  }

  it('zeigt die Wege mit Zahlen statt Suche und Spaltenköpfen', async () => {
    zeige();
    expect(
      await screen.findByRole('heading', { name: 'Noch kein Personal im Einsatz' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Aus dem Stamm disponieren 2 Kräfte verfügbar' }),
    ).toBeEnabled();
    expect(
      await screen.findByRole('button', {
        name: 'Einheit aus Vorlage bilden 1 Vorlage mit Personal',
      }),
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Ad-hoc erfassen' })).toBeEnabled();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('columnheader')).toBeNull();
  });

  it('„Aus dem Stamm disponieren“ öffnet „Personal disponieren“', async () => {
    zeige();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aus dem Stamm disponieren 2 Kräfte verfügbar' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Personal disponieren' })).toBeInTheDocument();
  });

  it('„Ad-hoc erfassen“ öffnet „Ad-hoc-Person disponieren“', async () => {
    zeige();
    await userEvent.click(await screen.findByRole('button', { name: 'Ad-hoc erfassen' }));
    expect(
      await screen.findByRole('dialog', { name: 'Ad-hoc-Person disponieren' }),
    ).toBeInTheDocument();
  });

  it('„Einheit aus Vorlage bilden“ öffnet „Einheit bilden“', async () => {
    zeige();
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Einheit aus Vorlage bilden 1 Vorlage mit Personal',
      }),
    );
    expect(await screen.findByRole('dialog', { name: 'Einheit bilden' })).toBeInTheDocument();
  });

  it('erwartete Nachforderungen stehen im Band', async () => {
    zeige(einsatz(), {
      nachforderungen: [erwarteteNf(4, 'zugesagt'), erwarteteNf(5, 'angefordert')],
    });
    const band = await waitFor(() => {
      const b = document.querySelector<HTMLElement>('[data-lfh="seiten-anfang-unterwegs"]');
      expect(b).not.toBeNull();
      return b as HTMLElement;
    });
    expect(band).toHaveTextContent('1 Nachforderung erwartet');
    expect(within(band).getByRole('button', { name: 'Eintreffen buchen' })).toBeEnabled();
  });

  it('ohne Schreibrecht stehen alle Kacheln gesperrt, der Grund einmal darunter', async () => {
    zeige(einsatz({ status: 'abgeschlossen' }));
    const stamm = await screen.findByRole('button', { name: /Aus dem Stamm disponieren/ });
    expect(stamm).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Ad-hoc erfassen' })).toBeDisabled();
    expect(document.getElementById(stamm.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit Personal keine Startfläche', async () => {
    zeige(einsatz(), { personal: disponiert });
    expect(await screen.findByText('Thomas Müller')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Noch kein Personal im Einsatz' })).toBeNull();
  });
});
