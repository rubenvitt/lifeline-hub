import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { waehleMenueEintrag } from '../../test/menue';
import GefahrenPage, { gebietszeileStil } from './GefahrenPage';

/**
 * Hält `useSearchParams` auf einem festen Stand, solange gesetzt: so steht die Seite in dem
 * Fenster, in dem der Data Router das Räumen der Adresse noch nicht übernommen hat (LFH-1153).
 */
const adresse = vi.hoisted(() => ({
  fest: null as URLSearchParams | null,
  // Stabil wie der echte Setter: der ändert sich nur mit der Adresse.
  setzen: () => {},
}));
vi.mock('react-router', async (original) => {
  const echt = await original<typeof import('react-router')>();
  return {
    ...echt,
    useSearchParams: (...args: Parameters<typeof echt.useSearchParams>) => {
      const ergebnis = echt.useSearchParams(...args);
      return adresse.fest
        ? ([adresse.fest, adresse.setzen] as unknown as typeof ergebnis)
        : ergebnis;
    },
  };
});
afterEach(() => {
  adresse.fest = null;
});
import { dichten } from '../../theme/tokens';
import { einsatzKeys } from '../../api/queryKeys';
import { formatiereDatenstand } from '../../components/Datenstand';
import { einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { GEFAHR_GEBIET_LABEL_MAX } from '../../api/eingabegrenzen';
import { rechteFuer } from '../../test/rechte';

const einsatz = einsatzFixture({ bezeichnung: 'Lage' });
const gebiet = { id: 7, einsatz_id: 1, label: 'Nord', zonen_ids: [9], hoechste_warnstufe: 'hoch' };

function handlers(gebiete: unknown[] = [gebiet], matrix: unknown[] = [], e = einsatz) {
  return [
    http.get('/api/incidents/1', () => HttpResponse.json(e)),
    http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json(gebiete)),
    http.get('/api/incidents/1/hazard-areas/7/matrix', () => HttpResponse.json(matrix)),
  ];
}
function renderPage() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
    </Routes>,
    { route: '/einsaetze/1/gefahren' },
  );
}

describe('GefahrenPage', () => {
  it('listet Gefahrengebiete und zeigt die Matrix des gewählten', async () => {
    server.use(...handlers());
    renderPage();
    // „Nord" erscheint in der Liste UND als Titel → mehrere Treffer.
    expect((await screen.findAllByText('Nord'))[0]).toBeInTheDocument();
    // Erstes Gebiet automatisch gewählt → Matrix sichtbar.
    expect(screen.getAllByText('Brand')[0]).toBeInTheDocument();
    expect(screen.getByLabelText(/^Datenstand \d{4}$/)).toBeInTheDocument();
  });

  /**
   * LLH-1102: die Zeile sagt, was im Gebiet los ist („1 Zone“ sagte im Einsatz nichts). Gezählt
   * werden Gefahren über „keine“, nicht Zellen; ein unbestätigtes Gebiet heißt so (LLH-1090).
   */
  it('nennt in der Liste Gefahren und höchste Stufe statt der Zonenzahl (LLH-1102)', async () => {
    const nord = { ...gebiet, beurteilt_at: '2026-10-20 13:15:00', beurteilt_von: 2 };
    const sued = {
      id: 8,
      einsatz_id: 1,
      label: 'Süd',
      zonen_ids: [11, 12],
      hoechste_warnstufe: 'mittel',
    };
    const nordMatrix = [
      { gefahrentyp: 'brand', schutzobjekt: 'menschen', warnstufe: 'hoch' },
      { gefahrentyp: 'brand', schutzobjekt: 'tiere', warnstufe: 'mittel' },
      { gefahrentyp: 'ertrinken', schutzobjekt: 'menschen', warnstufe: 'niedrig' },
    ];
    server.use(...handlers([nord, sued], nordMatrix));
    renderPage();
    const liste = await screen.findByRole('region', { name: 'Gefahrengebiete' });
    expect(await within(liste).findByText('2 Gefahren · hoch')).toBeInTheDocument();
    // LLH-1745: Stufe und Vorläufigkeit in einem Etikett, kein zweiter Zusatz.
    expect(within(liste).getByText('mittel · unbestätigt')).toBeInTheDocument();
    expect(within(liste).queryByText('unbestätigt')).toBeNull();
    expect(within(liste).queryByText(/nicht beurteilt/)).toBeNull();
    expect(within(liste).queryByText(/Zonen?$/)).toBeNull();
  });

  it('nennt die Zonenzahl am Sprung zur Karte, Zahl vor Wort (LFH-971)', async () => {
    server.use(...handlers([{ ...gebiet, zonen_ids: [9, 10] }]));
    renderPage();
    const link = await screen.findByRole('link', { name: 'Auf Karte zeigen' });
    const zusatz = screen.getByText('· 2 Zonen');
    expect(zusatz.closest('[data-lfh="karte-zonen"]')).toContainElement(link);
    expect(link).not.toContainElement(zusatz);
    expect(screen.queryByText('(1)')).not.toBeInTheDocument();
  });

  // LLH-2306: die Zeile zeigt das Zeichen der führenden Gefahr, ohne Gefahr keins.
  it('zeigt in der Gebietszeile das Zeichen der führenden Gefahr', async () => {
    const sued = { ...gebiet, id: 8, label: 'Süd', gefahrentypen: [] };
    server.use(...handlers([{ ...gebiet, gefahrentypen: ['explosion', 'brand'] }, sued]));
    renderPage();
    const liste = await screen.findByRole('region', { name: 'Gefahrengebiete' });
    await within(liste).findByText('Süd');
    const zeichen = liste.querySelectorAll('[data-lfh="gebiet-gefahrzeichen"]');
    expect(zeichen).toHaveLength(1);
    expect(zeichen[0].querySelector('svg')).not.toBeNull();
  });

  it('wählt ein Gefahrengebiet mit Enter über die Auswahlzeile', async () => {
    const sued = {
      id: 8,
      einsatz_id: 1,
      label: 'Süd',
      zonen_ids: [11],
      hoechste_warnstufe: 'mittel',
    };
    server.use(
      ...handlers([gebiet, sued]),
      http.get('/api/incidents/1/hazard-areas/8/matrix', () => HttpResponse.json([])),
    );
    const user = userEvent.setup();
    renderPage();

    const zeile = await screen.findByRole('button', { name: /Süd/ });
    zeile.focus();
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('heading', { level: 3 })).toHaveTextContent('Süd');
  });

  it('weist Gebietsliste und Matrix mit dem älteren erfolgreichen Stand aus', async () => {
    server.use(...handlers());
    const client = neuerQueryClient();
    const gebieteStand = new Date('2026-01-01T10:12:00Z').getTime();
    const matrixStand = new Date('2026-01-01T09:05:00Z').getTime();
    for (const key of [einsatzKeys.gefahrengebiete(1), einsatzKeys.gefahrenmatrix(1, 7)])
      client.setQueryDefaults(key, { staleTime: Infinity });
    client.setQueryData(einsatzKeys.gefahrengebiete(1), [gebiet], { updatedAt: gebieteStand });
    client.setQueryData(einsatzKeys.gefahrenmatrix(1, 7), [], { updatedAt: matrixStand });

    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
      </Routes>,
      { route: '/einsaetze/1/gefahren', client },
    );

    await screen.findByRole('region', { name: 'Gefahrengebiete' });
    expect(
      await screen.findByLabelText(`Datenstand ${formatiereDatenstand(matrixStand)}`),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText(`Datenstand ${formatiereDatenstand(gebieteStand)}`),
    ).not.toBeInTheDocument();
  });

  function Kartenflaeche() {
    const { search } = useLocation();
    return (
      <div>
        Kartenfläche<span data-testid="suche">{search}</span>
      </div>
    );
  }

  /**
   * Leerzustand: ein Gefahrengebiet entsteht durch Zeichnen auf der Lagekarte, deshalb trägt er
   * eine Primäraktion dorthin (Ziel aus `lagekartePfad`).
   */
  it('zeigt Leerzustand ohne Gefahrengebiete — mit dem Zeichen-Auftrag an die Lagekarte', async () => {
    server.use(...handlers([]));
    const { container } = renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
        {/* Zielsonde: der Knopf landet wirklich auf der Lagekarten-Route. */}
        <Route path="/einsaetze/:id/lagekarte" element={<Kartenflaeche />} />
      </Routes>,
      { route: '/einsaetze/1/gefahren' },
    );
    expect(await screen.findByText(/keine Gefahrengebiete/i)).toBeInTheDocument();
    expect(container.querySelector('.ant-empty')).toBeNull();
    // Höchstens EINE Primäraktion (AK3) — und sie führt aus dem Leerzustand heraus.
    const knoepfe = screen.getAllByRole('button');
    expect(knoepfe).toHaveLength(1);
    expect(knoepfe[0]).toHaveTextContent('Erstes Gefahrengebiet zeichnen');
    // Startfläche ohne Nullzähler im Kopf (LLH-2640).
    expect(screen.queryByText('0 Gefahrengebiete')).toBeNull();
    // Kein Satz, der den Weg erklärt (LFH-1078): der Knopf zeigt ihn.
    expect(screen.queryByText(/Auf der Lagekarte/)).toBeNull();
    await userEvent.click(knoepfe[0]);
    expect(await screen.findByText('Kartenfläche')).toBeInTheDocument();
    // Der Auftrag reist mit: ohne ihn öffnete die Karte nur, statt zu zeichnen.
    expect(screen.getByTestId('suche')).toHaveTextContent('?zeichnen=gefahrengebiet');
  });

  it('mit Gefahrengebieten keine Startfläche (LLH-2640)', async () => {
    server.use(...handlers());
    renderPage();
    expect(await screen.findByText('1 Gefahrengebiete')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erstes Gefahrengebiet zeichnen' })).toBeNull();
  });

  it('zeigt die höchste Warnstufe als Etikett, nicht als Flächenfarbe (LFH-368)', async () => {
    server.use(...handlers());
    renderPage();
    // In der Gebietsliste: „hoch“ steht auch im Druckkopf (nur auf Papier, LLH-1364). Das Gebiet
    // der Vorgabe ist unbestätigt, sein Etikett heißt deshalb „hoch · unbestätigt“ (LLH-1745).
    const liste = await screen.findByRole('region', { name: 'Gefahrengebiete' });
    const tag = await within(liste).findByText('hoch · unbestätigt');
    // Signatur des Fehlgriffs: `warnstufeFarbe('hoch')` = '#ffa39e' als `color=` am `<Tag>`. antd
    // rechnet den Hex-Wert in `rgb(...)` um und trägt ihn als Textfarbe — geprüft wird deshalb die
    // Abwesenheit des umgerechneten Werts. Den neuen Wert positiv zu pinnen prüfte nur antds
    // Vorgaben (nacktes `ConfigProvider` in `test/utils.tsx`).
    expect(
      tag.closest('[data-lfh="status"], [data-marke]')!.getAttribute('style') ?? '',
    ).not.toContain('rgb(255, 163, 158)');
  });

  it('bietet „Auf Karte zeigen" mit Reverse-Deeplink auf die Lagekarte (LFH-155)', async () => {
    server.use(...handlers());
    renderPage();
    const link = await screen.findByRole('link', { name: /Auf Karte zeigen/i });
    expect(link).toHaveAttribute('href', '/einsaetze/1/lagekarte?gefahrengebiet=7');
  });

  /**
   * LFH-969: der Sprung ist EIN Link, kein Knopf darin (`a > button` hielt die Tabulatorkette
   * zweimal an derselben Handlung an).
   */
  it('„Auf Karte zeigen" ist ein einzelner Sprung, kein Knopf im Link', async () => {
    server.use(...handlers());
    const { container } = renderPage();
    const link = await screen.findByRole('link', { name: 'Auf Karte zeigen' });
    expect(link).toHaveTextContent('Auf Karte zeigen ›');
    expect(link.querySelector('button')).toBeNull();
    expect(container.querySelectorAll('a button')).toHaveLength(0);
  });

  it('benennt das Gebiet über den Knopf „Umbenennen" um (PATCH mit dem neuen Namen)', async () => {
    let patch: unknown = null;
    server.use(
      ...handlers(),
      http.patch('/api/incidents/1/hazard-areas/7', async ({ request }) => {
        patch = await request.json();
        return HttpResponse.json({ ...gebiet, label: 'Nord-Ost' });
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Umbenennen' }));
    const feld = screen.getByRole('textbox', { name: 'Bezeichnung' });
    expect(feld).toHaveValue('Nord');
    await user.clear(feld);
    await user.type(feld, '  Nord-Ost {Enter}');
    await waitFor(() => expect(patch).toEqual({ label: 'Nord-Ost', erwartet: { label: 'Nord' } }));
  });

  // Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
  // Änderung“): hat ein anderer die Bezeichnung inzwischen geändert, fragt die Seite; „Meine
  // Änderung übernehmen“ schreibt ohne Altwert.
  it('Umbenennen mit veralteter Bezeichnung fragt „Zwischenzeitlich geändert“', async () => {
    const anfragen: Record<string, unknown>[] = [];
    let stand = { ...gebiet };
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json([stand])),
      http.get('/api/incidents/1/hazard-areas/7/matrix', () => HttpResponse.json([])),
      http.patch('/api/incidents/1/hazard-areas/7', async ({ request }) => {
        const body = (await request.json()) as { label: string; erwartet?: { label: string } };
        anfragen.push(body);
        if (body.erwartet && body.erwartet.label !== stand.label) {
          return HttpResponse.json(
            { error: 'zwischenzeitlich geändert', grund: 'veraltet' },
            { status: 409 },
          );
        }
        stand = { ...stand, label: body.label };
        return HttpResponse.json(stand);
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Umbenennen' }));
    stand = { ...stand, label: 'Nord-West' };
    const feld = screen.getByRole('textbox', { name: 'Bezeichnung' });
    await user.clear(feld);
    await user.type(feld, 'Nord-Ost{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Zwischenzeitlich geändert');
    expect(dialog).toHaveTextContent(/Bezeichnung inzwischen: „Nord-West“/);
    expect(anfragen[0]).toEqual({ label: 'Nord-Ost', erwartet: { label: 'Nord' } });
    await user.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(anfragen).toHaveLength(2));
    expect(anfragen[1]).toEqual({ label: 'Nord-Ost' });
  });

  // Die Bezeichnung steht wörtlich im ETB der Beurteilung; der Server begrenzt sie (LLH-1531),
  // das Feld ebenso. Mutationsprobe: ohne `maxLength` am Feld fällt die Prüfung.
  it('begrenzt die Bezeichnung beim Umbenennen wie der Server', async () => {
    server.use(...handlers());
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Umbenennen' }));
    expect(screen.getByRole('textbox', { name: 'Bezeichnung' })).toHaveAttribute(
      'maxlength',
      String(GEFAHR_GEBIET_LABEL_MAX),
    );
  });

  it('sendet beim Umbenennen mit leerer Eingabe nichts — die Bezeichnung ist Pflicht', async () => {
    let patches = 0;
    server.use(
      ...handlers(),
      http.patch('/api/incidents/1/hazard-areas/7', () => {
        patches += 1;
        return HttpResponse.json(gebiet);
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Umbenennen' }));
    await user.clear(screen.getByRole('textbox', { name: 'Bezeichnung' }));
    await user.type(screen.getByRole('textbox', { name: 'Bezeichnung' }), '   {Enter}');
    expect(await screen.findByText(/Bezeichnung ist eine Pflichtangabe/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Nord');
    expect(patches).toBe(0);
  });

  it('abgelehntes Umbenennen: Entwurf bleibt offen, Fehler an der Zeile, kein zweiter Toast', async () => {
    server.use(
      ...handlers(),
      http.patch('/api/incidents/1/hazard-areas/7', () =>
        HttpResponse.json({ error: 'Konflikt' }, { status: 409 }),
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Umbenennen' }));
    const feld = screen.getByRole('textbox', { name: 'Bezeichnung' });
    await user.clear(feld);
    await user.type(feld, 'Nord-Ost{Enter}');
    // Die Ablehnung als Meldung (`SpeicherFehler`); daneben steht der Hinweis am offenen Feld
    // (LLH-1829) mit demselben Wort.
    expect(
      await screen.findByText(/Nicht gespeichert/, { selector: '.ant-alert-title' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Nord-Ost');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('„Umbenennen" nennt das Gebiet als Beschreibung', async () => {
    server.use(...handlers());
    renderPage();
    expect(await screen.findByRole('button', { name: 'Umbenennen' })).toHaveAccessibleDescription(
      'Nord',
    );
  });

  it('ohne Schreibrecht: „Nur Ansicht · Grund“, kein „Umbenennen", der Sprung bleibt', async () => {
    server.use(
      ...handlers(
        [gebiet],
        [],
        einsatzFixture({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
      ),
    );
    renderPage();
    expect(await screen.findByText('Nur Ansicht')).toBeInTheDocument();
    expect(screen.getByText('ohne Schreibrecht in Gefahren')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Nord');
    expect(screen.queryByRole('button', { name: 'Umbenennen' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Auf Karte zeigen' })).toBeInTheDocument();
  });

  describe('Beurteilung (LLH-1090)', () => {
    it('nennt ein nie bestätigtes Gebiet „unbestätigt“ — am Kopf und in der Liste', async () => {
      server.use(...handlers());
      renderPage();
      await screen.findByRole('button', { name: 'Beurteilung bestätigen' });
      const kopf = document.querySelector<HTMLElement>('[data-lfh="gefahrengebiet-beurteilung"]');
      expect(kopf).not.toBeNull();
      expect(within(kopf!).getByText('unbestätigt')).toBeInTheDocument();
      const liste = screen.getByRole('region', { name: 'Gefahrengebiete' });
      expect(within(liste).getByText(/^\S+ · unbestätigt$/)).toBeInTheDocument();
    });

    it('nennt Zeit und Person einer Bestätigung, ohne Listenzusatz', async () => {
      const beurteilt = {
        ...gebiet,
        beurteilt_at: '2026-10-20 13:15:00',
        beurteilt_von: 2,
        beurteilt_von_name: 'Einsatzleitung',
      };
      server.use(...handlers([beurteilt]));
      renderPage();
      const stand = await screen.findByText(/^bestätigt /, {
        selector: '[data-lfh="beurteilung-stand"]',
      });
      expect(stand).toHaveTextContent(/^bestätigt \d{6}[a-z]{3}\d{2} · Einsatzleitung$/);
      expect(screen.queryByText('unbestätigt')).toBeNull();
    });

    it('bestätigt die Beurteilung (POST auf das gewählte Gebiet) und lädt die Liste nach', async () => {
      let posts = 0;
      let gebiete = 0;
      // Vor `handlers()`: der erste passende Handler antwortet.
      server.use(
        http.get('/api/incidents/1/hazard-areas', () => {
          gebiete += 1;
          return HttpResponse.json([gebiet]);
        }),
        ...handlers(),
        http.post('/api/incidents/1/hazard-areas/7/assessment', () => {
          posts += 1;
          return HttpResponse.json({ ...gebiet, beurteilt_at: '2026-10-20 13:15:00' });
        }),
      );
      const user = userEvent.setup();
      renderPage();
      const knopf = await screen.findByRole('button', { name: 'Beurteilung bestätigen' });
      await waitFor(() => expect(knopf).toBeEnabled());
      const vorher = gebiete;
      await user.click(knopf);
      await waitFor(() => expect(posts).toBe(1));
      await waitFor(() => expect(gebiete).toBeGreaterThan(vorher));
    });

    it('zeigt ein abgelehntes Bestätigen an der Stelle', async () => {
      server.use(
        ...handlers(),
        http.post('/api/incidents/1/hazard-areas/7/assessment', () =>
          HttpResponse.json({ error: 'Einsatz abgeschlossen' }, { status: 409 }),
        ),
      );
      const user = userEvent.setup();
      renderPage();
      const knopf = await screen.findByRole('button', { name: 'Beurteilung bestätigen' });
      await waitFor(() => expect(knopf).toBeEnabled());
      await user.click(knopf);
      expect(await screen.findByText('Beurteilung nicht bestätigt')).toBeInTheDocument();
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('ohne Schreibrecht kein Knopf, die Aussage bleibt', async () => {
      server.use(
        ...handlers(
          [gebiet],
          [],
          einsatzFixture({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
        ),
      );
      renderPage();
      expect(await screen.findByText('Nur Ansicht')).toBeInTheDocument();
      expect(screen.getAllByText('unbestätigt').length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: 'Beurteilung bestätigen' })).toBeNull();
    });
  });

  it('korrigiert die Auswahl, wenn das gewählte Gebiet aus der Liste verschwindet', async () => {
    const nord = {
      id: 7,
      einsatz_id: 1,
      label: 'Nord',
      zonen_ids: [9],
      hoechste_warnstufe: 'hoch',
    };
    const sued = {
      id: 8,
      einsatz_id: 1,
      label: 'Süd',
      zonen_ids: [11],
      hoechste_warnstufe: 'mittel',
    };
    let aktuelle: unknown[] = [nord];
    let matrix8Angefragt = false;
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json(aktuelle)),
      http.get('/api/incidents/1/hazard-areas/7/matrix', () => HttpResponse.json([])),
      http.get('/api/incidents/1/hazard-areas/8/matrix', () => {
        matrix8Angefragt = true;
        return HttpResponse.json([]);
      }),
    );
    const client = neuerQueryClient();
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
      </Routes>,
      { route: '/einsaetze/1/gefahren', client },
    );
    // Gebiet 7 (Nord) ist gewählt, seine Matrix gerendert.
    expect((await screen.findAllByText('Nord'))[0]).toBeInTheDocument();
    expect(screen.getAllByText('Brand')[0]).toBeInTheDocument();
    // Refetch liefert nur noch Gebiet 8 (Süd) → Auswahl fällt auf das erste zurück.
    aktuelle = [sued];
    client.invalidateQueries({ queryKey: ['gefahrengebiete', 1] });
    expect((await screen.findAllByText('Süd'))[0]).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Nord')).not.toBeInTheDocument());
    // Matrix des neu gewählten Gebiets (8) wurde geladen.
    await waitFor(() => expect(matrix8Angefragt).toBe(true));
  });

  it('?gefahrengebiet= wählt das Zielgebiet statt des ersten — auch unter StrictMode (LFH-150)', async () => {
    const nord = {
      id: 7,
      einsatz_id: 1,
      label: 'Nord',
      zonen_ids: [9],
      hoechste_warnstufe: 'hoch',
    };
    const sued = {
      id: 8,
      einsatz_id: 1,
      label: 'Süd',
      zonen_ids: [11],
      hoechste_warnstufe: 'mittel',
    };
    const client = neuerQueryClient();
    // Wie nach Navigation von der Lagekarte: einsatz + gefahrengebiete sind bereits im Cache.
    client.setQueryData(['einsatz', 1], einsatz);
    client.setQueryData(['gefahrengebiete', 1], [nord, sued]);
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json([nord, sued])),
      http.get('/api/incidents/1/hazard-areas/7/matrix', () => HttpResponse.json([])),
      http.get('/api/incidents/1/hazard-areas/8/matrix', () => HttpResponse.json([])),
    );
    // StrictMode wie in `main.tsx`: Effekte laufen doppelt — deckt das Race zwischen Default aufs
    // erste Gebiet und Deeplink-Selektion auf.
    renderMitProviders(
      <StrictMode>
        <Routes>
          <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
        </Routes>
      </StrictMode>,
      { route: '/einsaetze/1/gefahren?gefahrengebiet=8', client },
    );
    // Finale Auswahl: der Titel zeigt nur das gewählte Gebiet.
    const titel = await screen.findByRole('heading', { level: 3 });
    expect(titel).toHaveTextContent('Süd'); // NICHT 'Nord' (= Default aufs erste Gebiet)
  });

  // Review a12ms7g9 (F5): ein alter Stand im Cache (Lagebild) kennt ein eben angelegtes Gebiet
  // nicht; gewählt wird gegen die frische Antwort.
  it('?gefahrengebiet= mit altem Stand im Cache: kein Hinweis, das Gebiet der frischen Antwort ist gewählt', async () => {
    const sued = { ...gebiet, id: 8, label: 'Süd', zonen_ids: [11] };
    const client = neuerQueryClient();
    client.setQueryData(einsatzKeys.gefahrengebiete(1), [gebiet], { updatedAt: 0 });
    server.use(
      ...handlers([gebiet, sued]),
      http.get('/api/incidents/1/hazard-areas/8/matrix', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
      </Routes>,
      { route: '/einsaetze/1/gefahren?gefahrengebiet=8', client },
    );
    await waitFor(() => expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Süd'));
    expect(screen.queryByText(/gibt es nicht \(mehr\)/)).toBeNull();
  });

  it('?gefahrengebiet= mit unbekannter Kennung zeigt den Hinweis, die Wahl eines Gebiets schließt ihn (LLH-1827)', async () => {
    server.use(...handlers());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
      </Routes>,
      { route: '/einsaetze/1/gefahren?gefahrengebiet=99' },
    );
    expect(await screen.findByText('Gefahrengebiet #99 gibt es nicht (mehr)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Nord/ }));
    expect(screen.queryByText('Gefahrengebiet #99 gibt es nicht (mehr)')).not.toBeInTheDocument();
  });

  it('ein Klick bleibt stehen, solange die Adresse ?gefahrengebiet= noch trägt (LFH-1153)', async () => {
    const sued = {
      id: 8,
      einsatz_id: 1,
      label: 'Süd',
      zonen_ids: [11],
      hoechste_warnstufe: 'mittel',
    };
    server.use(
      ...handlers([gebiet, sued]),
      http.get('/api/incidents/1/hazard-areas/8/matrix', () => HttpResponse.json([])),
    );
    // Der Data Router übernimmt das Räumen verzögert; ein Klick in diesem Fenster sprang zurück
    // auf das Ziel aus der Adresse.
    adresse.fest = new URLSearchParams('gefahrengebiet=8');
    renderMitProviders(
      <StrictMode>
        <Routes>
          <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
        </Routes>
      </StrictMode>,
      { route: '/einsaetze/1/gefahren?gefahrengebiet=8' },
    );
    expect(await screen.findByRole('heading', { level: 3 })).toHaveTextContent('Süd');

    await userEvent.click(screen.getByRole('button', { name: /Nord/ }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Nord'),
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Nord');
  });

  it('setzt eine Warnstufe (PUT auf das gewählte Gebiet)', async () => {
    let put: Record<string, unknown> | null = null;
    server.use(
      ...handlers(),
      http.put('/api/incidents/1/hazard-areas/7/matrix/rating', async ({ request }) => {
        put = (await request.json()) as typeof put;
        return HttpResponse.json({
          id: 1,
          gefahrengebiet_id: 7,
          ...put,
          beschreibung: null,
          gemeldet_von: null,
          aktualisiert_von: 1,
          erstellt_at: '',
          geaendert_at: '',
        });
      }),
    );
    renderPage();
    // Die Zelle trägt einen Auslöser; sein Name nennt Zeile, Spalte und aktuelle Stufe.
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Bewertung Brand × Menschen: keine' }),
      /hoch/i,
    );
    // Auf den PUT selbst warten, es gibt keine Neuzeichnung, auf die ein Textsucher warten könnte.
    await waitFor(() =>
      expect(put).toMatchObject({
        gefahrentyp: 'brand',
        schutzobjekt: 'menschen',
        warnstufe: 'hoch',
      }),
    );
  });

  // Unter `lg` stapeln Gebietsliste und Matrix. Geprüft wird die Flex-Richtung (jsdom rechnet kein
  // Layout), und zwar beide Fälle — „column bei 800" allein wäre auch bei fester Richtung erfüllt.
  it('stapelt Gebietsliste und Matrix unter lg, statt sie nebeneinander zu quetschen', async () => {
    server.use(...handlers());
    setzeViewportBreite(800); // < lg (992)
    renderPage();
    const rahmen = (await screen.findByRole('region', { name: 'Gefahrengebiete' })).closest(
      '[data-gefahren-rahmen]',
    )!;
    expect(rahmen).toHaveStyle({ flexDirection: 'column' });
  });

  it('stellt sie ab lg nebeneinander', async () => {
    server.use(...handlers());
    setzeViewportBreite(1280);
    renderPage();
    const rahmen = (await screen.findByRole('region', { name: 'Gefahrengebiete' })).closest(
      '[data-gefahren-rahmen]',
    )!;
    expect(rahmen).toHaveStyle({ flexDirection: 'row' });
  });

  /**
   * Die Gebietszeile ist ein handgebautes Bedienziel. Die reine Funktion prüft die Werte, dieser
   * Fall, dass sie am `<div onClick>` ankommen. Geprüft werden Anwesenheit und Reihenfolge der
   * Angaben, kein Wert: das nackte `ConfigProvider` liefert nur antd-Vorgaben.
   */
  it('legt den Trefflächenboden wirklich auf die klickbare Gebietszeile', async () => {
    server.use(...handlers());
    renderPage();
    await screen.findAllByText('Nord');
    const zeile = document.querySelector<HTMLElement>('.listen-eintrag');
    if (!zeile) throw new Error('keine Listenzeile im Baum');
    const stil = zeile.getAttribute('style') ?? '';
    expect(stil).toContain('min-height');
    // Die Kurzform `padding` muss nach `padding-block`/`padding-inline` der Liste stehen, sonst
    // gewinnen deren kleinere Werte (Spread in `Liste.tsx`).
    expect(stil.indexOf('padding:')).toBeGreaterThan(stil.indexOf('padding-block'));
  });
});

/**
 * Trefflächenboden der Gebietszeile — die reine Funktion gegen die Dichtestufen. Die Böden stehen
 * als Literale da; aus dem Token zurückgelesen prüften sie den Token gegen sich selbst.
 */
/**
 * Druck der Gefahrenseite (LLH-1364, Spec `gefahrenmatrix`, „Die Gefahrenseite druckt das gewählte
 * Gebiet“): die Seite druckt sich selbst. Was auf Papier wegfällt, entscheidet `gefahrenPrint.css`
 * (Form in `gefahrenPrint.test.ts`); hier steht, was in der Wurzel steht und was die Klassen trägt.
 * Die Wirkung unter Druckmedium misst `e2e/gefahren-druck.spec.ts`.
 */
describe('GefahrenPage · Druck (LLH-1364)', () => {
  const beurteilt = {
    ...gebiet,
    beurteilt_at: '2026-10-20 13:15:00',
    beurteilt_von: 2,
    beurteilt_von_name: 'Einsatzleitung',
  };
  const mitErlaeuterung = {
    id: 1,
    gefahrengebiet_id: 7,
    gefahrentyp: 'elektrizitaet',
    schutzobjekt: 'menschen',
    warnstufe: 'hoch',
    beschreibung: 'Kellerverteilung unter Wasser',
    gemeldet_von: 'Rettungsstaffel',
    aktualisiert_von: 2,
    aktualisiert_von_name: 'Einsatzleitung',
    erstellt_at: '2026-10-20 13:00:00',
    geaendert_at: '2026-10-20 13:10:00',
  };
  let drucke: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    drucke = vi.spyOn(window, 'print').mockImplementation(() => {});
    setzeViewportBreite(1280);
  });
  afterEach(() => drucke.mockRestore());

  const wurzel = () => document.querySelector<HTMLElement>('[data-lfh="druckwurzel"]');

  it('trägt Druckkopf, Matrix und Erläuterungen des gewählten Gebiets in der Druckwurzel', async () => {
    server.use(...handlers([beurteilt], [mitErlaeuterung]));
    renderPage();
    await screen.findByRole('button', { name: 'Drucken / als PDF' });
    const w = wurzel();
    expect(w).not.toBeNull();
    expect(w).toHaveClass('gefahren-print-root');
    const kopf = w!.querySelector<HTMLElement>('[data-lfh="druckkopf"]');
    expect(kopf).not.toBeNull();
    expect(kopf).toHaveTextContent('Gefahrenbewertung – Nord');
    expect(kopf).toHaveTextContent(/Warnstufe\s*hoch/);
    expect(kopf).toHaveTextContent(/Beurteilung\s*bestätigt \d{6}[a-z]{3}\d{2} · Einsatzleitung/);
    const liste = w!.querySelector<HTMLElement>('[data-lfh="gefahren-erlaeuterungen"]');
    expect(liste).not.toBeNull();
    expect(liste).toHaveTextContent('Elektrizität × Menschen');
    expect(liste).toHaveTextContent('Kellerverteilung unter Wasser');
    expect(liste).toHaveTextContent('gemeldet von Rettungsstaffel');
    expect(w!.querySelector('[data-lfh="erlaeuterung-marke"]')).not.toBeNull();
  });

  it('nennt ein nie bestätigtes Gebiet im Druckkopf „unbestätigt“', async () => {
    server.use(...handlers([gebiet], []));
    renderPage();
    await screen.findByRole('button', { name: 'Drucken / als PDF' });
    expect(wurzel()!.querySelector('[data-lfh="druckkopf"]')).toHaveTextContent(
      /Beurteilung\s*unbestätigt/,
    );
  });

  it('ohne Erläuterung steht der Teil auch im Druck nicht', async () => {
    const ohne = { ...mitErlaeuterung, beschreibung: '  ', gemeldet_von: null };
    server.use(...handlers([beurteilt], [ohne]));
    renderPage();
    await screen.findByRole('button', { name: 'Drucken / als PDF' });
    expect(wurzel()!.querySelector('[data-lfh="gefahren-erlaeuterungen"]')).toBeNull();
    expect(wurzel()).not.toHaveTextContent('Erläuterungen');
  });

  it('markiert Gebietsliste, Gebietskopf, Beurteilungszeile und Hinweise als Bildschirmteil', async () => {
    server.use(
      ...handlers(
        [gebiet],
        [],
        einsatzFixture({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
      ),
    );
    renderPage();
    await screen.findByRole('button', { name: 'Drucken / als PDF' });
    const keinDruck = (el: Element | null) =>
      expect(el?.closest('.gefahren-no-print')).toBeTruthy();
    keinDruck(screen.getByRole('region', { name: 'Gefahrengebiete' }));
    keinDruck(document.querySelector('[data-lfh="gefahrengebiet-kopf"]'));
    keinDruck(document.querySelector('[data-lfh="gefahrengebiet-beurteilung"]'));
    keinDruck(screen.getByText('Nur Ansicht'));
    // Die Matrix bleibt auf Papier.
    expect(document.querySelector('.gefahren-matrix')?.closest('.gefahren-no-print')).toBeNull();
  });

  it('druckt auch ohne Schreibrecht, über den Nebenweg im Seitenkopf', async () => {
    server.use(
      ...handlers(
        [gebiet],
        [],
        einsatzFixture({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Drucken / als PDF' }));
    await waitFor(() => expect(drucke).toHaveBeenCalledTimes(1));
  });

  it('bietet keinen Druck an, solange die Matrix lädt', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json([gebiet])),
      http.get('/api/incidents/1/hazard-areas/7/matrix', () => new Promise<never>(() => {})),
    );
    renderPage();
    expect(await screen.findByText('Bewertungen laden …')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Drucken / als PDF' })).toBeNull();
  });
});

describe('GefahrenPage: Bedienziel-Boden der Gebietsliste', () => {
  const tokenFuer = (stufe: keyof typeof dichten) => ({
    controlHeight: dichten[stufe].zeilenhoehe,
    paddingSM: dichten[stufe].abstand.sm,
    padding: dichten[stufe].abstand.md,
  });

  it('trägt den Boden aus controlHeight — 30 / 48 / 72 px', () => {
    expect(gebietszeileStil(tokenFuer('kompakt')).minHeight).toBe(30);
    expect(gebietszeileStil(tokenFuer('komfortabel')).minHeight).toBe(48);
    expect(gebietszeileStil(tokenFuer('handschuh')).minHeight).toBe(72);
  });

  /**
   * Der Wert zieht mit: ein dichteblindes `minHeight: 72` bestünde die drei Böden oben und fällt
   * nur hier.
   */
  it('wächst über die Dichtestufen, statt auf einer Stufe zu kleben', () => {
    const hoehen = (['kompakt', 'komfortabel', 'handschuh'] as const).map(
      (s) => gebietszeileStil(tokenFuer(s)).minHeight,
    );
    expect(hoehen[0]).toBeLessThan(hoehen[1]);
    expect(hoehen[1]).toBeLessThan(hoehen[2]);
  });

  /**
   * Zwei Angaben: die Polsterung allein trüge den Boden nicht, muss aber mitziehen, sonst klebt der
   * Text an der Kante.
   */
  it('trägt neben der Höhe eine mitziehende Polsterung', () => {
    expect(gebietszeileStil(tokenFuer('kompakt')).padding).toBe('8px 12px');
    expect(gebietszeileStil(tokenFuer('handschuh')).padding).toBe('16px 24px');
  });
});

/** Sprünge auf die Lagekarte bei gesperrter Lagekarte (LFH-888, design.md D4). */
describe('GefahrenPage · Lagekarte gesperrt (LFH-888)', () => {
  const gesperrt = http.get('/api/incidents/1/module-access', () =>
    HttpResponse.json(freigabenFixture({ lagekarte: { zugriff: false } })),
  );

  it('„Auf Karte zeigen" steht gesperrt mit Grund, ohne Link', async () => {
    server.use(...handlers(), gesperrt);
    renderPage();
    const knopf = await screen.findByRole('button', { name: /Auf Karte zeigen/i });
    await waitFor(() => expect(knopf).toBeDisabled());
    expect(knopf).toHaveAttribute('title', 'Keine Berechtigung');
    expect(screen.queryByRole('link', { name: /Auf Karte zeigen/i })).toBeNull();
  });

  it('Leerzustand ohne Weg „Erstes Gefahrengebiet zeichnen“, wenn die Lagekarte gesperrt ist', async () => {
    server.use(...handlers([]), gesperrt);
    renderPage();
    expect(await screen.findByText(/keine Gefahrengebiete/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Erstes Gefahrengebiet zeichnen' })).toBeNull(),
    );
  });

  it('ohne Schreibrecht ist „Erstes Gefahrengebiet zeichnen“ gesperrt und nennt den Grund (LLH-2640)', async () => {
    server.use(...handlers([], [], einsatzFixture({ status: 'abgeschlossen' })));
    renderPage();
    const kachel = await screen.findByRole('button', { name: 'Erstes Gefahrengebiet zeichnen' });
    expect(kachel).toBeDisabled();
    const grund = document.getElementById(kachel.getAttribute('aria-describedby')!);
    expect(grund).toHaveTextContent('Einsatz abgeschlossen');
  });

  describe('LFH-966: abgelehnte Bewertung ohne Toast', () => {
    const keinToast = () =>
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    it('ein abgelehnter Stufenwechsel steht über der Matrix, bis zum nächsten Absenden', async () => {
      let versuch = 0;
      server.use(
        ...handlers(),
        http.put('/api/incidents/1/hazard-areas/7/matrix/rating', () => {
          versuch += 1;
          return versuch === 1
            ? HttpResponse.json({ error: 'Bewertung abgelehnt' }, { status: 409 })
            : new Promise<never>(() => {});
        }),
      );
      renderPage();
      const zelle = await screen.findByRole('button', {
        name: 'Bewertung Brand × Menschen: keine',
      });
      await waehleMenueEintrag(zelle, /hoch/i);
      const hinweis = await screen.findByText('Bewertung abgelehnt');
      expect(hinweis.closest('[data-fehler]')).not.toBeNull();
      keinToast();
      await waehleMenueEintrag(zelle, /mittel/i);
      await waitFor(() => expect(screen.queryByText('Bewertung abgelehnt')).toBeNull());
    });

    it('ein abgelehntes Detail-Speichern steht im Dialog, nicht über der Matrix', async () => {
      const bewertung = {
        id: 1,
        gefahrengebiet_id: 7,
        gefahrentyp: 'brand',
        schutzobjekt: 'menschen',
        warnstufe: 'hoch',
        beschreibung: null,
        gemeldet_von: null,
        aktualisiert_von: 1,
        erstellt_at: '',
        geaendert_at: '',
      };
      server.use(
        ...handlers([gebiet], [bewertung]),
        http.put('/api/incidents/1/hazard-areas/7/matrix/rating', () =>
          HttpResponse.json({ error: 'Details abgelehnt' }, { status: 422 }),
        ),
      );
      renderPage();
      await waehleMenueEintrag(
        await screen.findByRole('button', { name: /^Bewertung Brand × Menschen: hoch/ }),
        'Erläuterung …',
      );
      const dialog = await screen.findByRole('dialog');
      const erlaeuterung = within(dialog).getByLabelText('Erläuterung');
      await userEvent.type(erlaeuterung, 'Rauch');
      expect(erlaeuterung).toHaveValue('Rauch');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
      expect(await within(dialog).findByText('Details abgelehnt')).toBeInTheDocument();
      expect(document.querySelector('[data-fehler]')).toBeNull();
      keinToast();
    });
  });
});

describe('GefahrenPage · ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  function renderMitCache(belegen: (client: ReturnType<typeof neuerQueryClient>) => void) {
    const client = neuerQueryClient();
    // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild.
    client.setQueryData(einsatzKeys.einsatz(1), einsatz);
    belegen(client);
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/gefahren" element={<GefahrenPage />} />
      </Routes>,
      { route: '/einsaetze/1/gefahren', client },
    );
  }

  it('Kaltstart ohne Netz: Ladefehler statt „Noch keine Gefahrengebiete“', async () => {
    setzeOnline(false);
    renderMitCache(() => {});
    expect(
      await screen.findByText('Gefahrengebiete konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Gefahrengebiete')).toBeNull();
    expect(screen.queryByText(/^0 Gefahrengebiete$/)).toBeNull();
  });

  it('Gebiete im Cache, Matrix nicht: Ladefehler statt endlosem Laden der Matrix', async () => {
    setzeOnline(false);
    renderMitCache((client) => client.setQueryData(einsatzKeys.gefahrengebiete(1), [gebiet]));
    expect(await screen.findByText('Matrix konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Gefahrengebiete konnten nicht geladen werden')).toBeNull();
  });
});
