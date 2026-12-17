import { delay, http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../test/server';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import { offenesMenue, warteAufMenueFokus } from '../test/menue';
import { adminFixture } from '../test/fixtures';
import { rechteFuer } from '../test/rechte';
import { entwuerfeLeerenFuerTests } from '../etb/entwuerfe/entwurfStore';
import { queueLeerenFuerTests } from '../offline/queue';
import { SCHLUESSEL_ETB_STANDARD_RUFNAME } from '../etb/standardRufname';
import { etbOrdnungVergessenFuerTests, setzeEtbOrdnung } from '../etb/ordnungStore';
import type { EtbEintragAnzeige } from '../api/types';
import EtbPage from './EtbPage';

// Geprüft wird das Blättern, nicht der Satz: ein Klartext-Ersatz hält tausende gerenderte Zeilen
// in jsdom unter der Testzeit. Das echte `Markdown` deckt `EtbPage.test.tsx` ab.
vi.mock('../components/Markdown', () => ({
  default: ({ children }: { children: string }) => <span>{children}</span>,
}));

/**
 * Die Seite in beiden Ordnungen (LLH-2289): die Wahl aus `etb/ordnungStore.ts` bestimmt die
 * Abfrage; in der Zeit-Ordnung öffnet ein Sprung das Fenster mit `bis_eintrag` am Ziel.
 *
 * Der Server ist ein Tagebuch mit {@link GESAMT} Einträgen, dessen Ereigniszeit der Kennung folgt;
 * die Reihenfolge der Antwort ist in beiden Ordnungen absteigend.
 */
let gesamt = 300;
const GESAMT = 300;
/** Wer die Einträge schrieb: 1 ist die angemeldete Person (`adminFixture`). */
let erfasser = 1;
/**
 * Nach Ereigniszeit steht ein Eintrag mit dieser Nummer direkt unter (älter als) `nach`: ein
 * Nachtrag, der in der Zeit-Ordnung mitten in der Liste landet.
 */
let einschub: { nr: number; nach: number } | null = null;
/** Die Zählung antwortet nie (Kopfzahl lädt noch). */
let zaehlungHaengt = false;
/** Dieser Eintrag ist ein Systemeintrag: unter `ohne_system` liefert der Server ihn nicht. */
let systemNr: number | null = null;
/**
 * Läuft einmal, nachdem der Server eine Seite der Liste gelesen hat (ein Commit direkt danach);
 * die Antwort kommt dann erst nach {@link listeVerzoegerung} ms an.
 */
let nachDemLesen: (() => void) | null = null;
let listeVerzoegerung = 0;

function eintrag(n: number): EtbEintragAnzeige {
  return {
    id: n,
    lfd_nr: n,
    typ: n === systemNr ? 'system' : 'meldung',
    inhalt: `Eintrag ${n}`,
    von: 'ELW 1',
    an: 'Leitstelle',
    meldeweg: null,
    veranlassung: null,
    erfasser_id: erfasser,
    erfasser_name: 'Admin',
    ereigniszeit: '2026-05-23 10:00:00',
    received_at: '2026-05-23 10:00:01',
    erfasst_lokal_at: null,
    berichtigt_eintrag_id: null,
    lagebericht_id: null,
    auftrag_id: null,
    befehl_id: null,
    folgeauftraege: [],
    berichtigt_durch: [],
    einheiten: [],
    anhaenge: [],
  } as EtbEintragAnzeige;
}

let abrufe: string[] = [];

function tagebuch() {
  return http.get('/api/incidents/7/etb', async ({ request }) => {
    const p = new URL(request.url).searchParams;
    abrufe.push(p.toString());
    const limit = Number(p.get('limit') ?? 100);
    let alle = Array.from({ length: gesamt }, (_, i) => gesamt - i);
    const e = einschub;
    if (e != null && p.get('ordnung') === 'zeit' && alle.includes(e.nr)) {
      alle = alle.filter((n) => n !== e.nr);
      alle.splice(alle.indexOf(e.nach) + 1, 0, e.nr);
    }
    // Der Zeit-Cursor ordnet sich an der Stelle des Cursor-Eintrags in der Ordnung ein, auch wenn
    // der Filter ihn selbst nicht liefert (wie der Server: Vergleich auf dem Paar).
    const stelle = (id: string) => alle.indexOf(Number(id));
    const vorNr = p.get('before_lfd_nr');
    const vor = p.get('before_eintrag');
    const bis = p.get('bis_eintrag');
    let unter =
      bis != null
        ? alle.slice(stelle(bis))
        : vor != null
          ? alle.slice(stelle(vor) + 1)
          : vorNr != null
            ? alle.filter((n) => n < Number(vorNr))
            : alle;
    if (p.get('ohne_system') === 'true') unter = unter.filter((n) => n !== systemNr);
    const antwort = unter.slice(0, limit).map(eintrag);
    const danach = nachDemLesen;
    nachDemLesen = null;
    danach?.();
    if (listeVerzoegerung > 0) await delay(listeVerzoegerung);
    return HttpResponse.json(antwort);
  });
}

function setup(route: string) {
  server.use(
    meHandler(adminFixture()),
    http.get('/api/incidents/7', () =>
      HttpResponse.json({
        id: 7,
        bezeichnung: 'Hochwasser Nord',
        stichwort: 'THW',
        status: 'aktiv',
        begonnen_at: '2026-05-23 09:00:00',
        abgeschlossen_at: null,
        abgeschlossen_von: null,
        meine_rolle: 'einsatzleitung',
        meine_rechte: rechteFuer('einsatzleitung'),
      }),
    ),
    tagebuch(),
    http.post('/api/incidents/7/etb', () => {
      gesamt += 1;
      return HttpResponse.json(eintrag(gesamt), { status: 201 });
    }),
    http.get('/api/incidents/7/etb/counts', () =>
      zaehlungHaengt
        ? new Promise<never>(() => {})
        : HttpResponse.json({
            gesamt: GESAMT,
            je_typ: {
              meldung: GESAMT,
              anordnung: 0,
              lage: 0,
              entscheidung: 0,
              system: 0,
              berichtigung: 0,
            },
          }),
    ),
    http.get('/api/etb-snippets', () => HttpResponse.json([])),
    http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/7/units', () => HttpResponse.json([])),
    http.get('/api/incidents/7/sectors', () => HttpResponse.json([])),
    http.get('/api/user-settings', () =>
      HttpResponse.json({
        eintraege: { [SCHLUESSEL_ETB_STANDARD_RUFNAME]: '{"von":"ELW 1","an":"ELW 1"}' },
      }),
    ),
  );
  return renderMitProviders(
    <CommandPaletteProvider>
      <Routes>
        <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
      </Routes>
    </CommandPaletteProvider>,
    { route },
  );
}

function listenAbrufe(): URLSearchParams[] {
  return abrufe.filter((a) => a.includes('limit=')).map((a) => new URLSearchParams(a));
}

beforeEach(async () => {
  await entwuerfeLeerenFuerTests();
  await queueLeerenFuerTests();
  localStorage.clear();
  etbOrdnungVergessenFuerTests();
  abrufe = [];
  gesamt = GESAMT;
  erfasser = 1;
  einschub = null;
  zaehlungHaengt = false;
  systemNr = null;
  nachDemLesen = null;
  listeVerzoegerung = 0;
});

afterEach(() => {
  localStorage.clear();
  etbOrdnungVergessenFuerTests();
});

describe('EtbPage — Ordnung (LLH-2289)', () => {
  it('nach Nummer lädt die Liste ohne Ordnungsparameter', async () => {
    const { client } = setup('/einsaetze/7/etb');
    await screen.findByText('Eintrag 300');
    expect(listenAbrufe().every((p) => !p.has('ordnung'))).toBe(true);
    // Derselbe Listenschlüssel wie bisher: kein `ordnung` im Filter.
    expect(client.getQueryState(['etb', 7, { ohne_system: true }])?.status).toBe('success');
  });

  it('nach Ereigniszeit lädt die Liste mit ordnung=zeit', async () => {
    setzeEtbOrdnung('zeit');
    setup('/einsaetze/7/etb');
    await screen.findByText('Eintrag 300');
    expect(listenAbrufe().some((p) => p.get('ordnung') === 'zeit')).toBe(true);
    expect(listenAbrufe().every((p) => p.get('ordnung') === 'zeit')).toBe(true);
  });

  it('ein Sprung außerhalb des Fensters ruft den Anker mit bis_eintrag ab und hebt hervor', async () => {
    setzeEtbOrdnung('zeit');
    const { container } = setup('/einsaetze/7/etb?eintrag=50');
    await waitFor(
      () =>
        expect(container.querySelector('[data-zeile="eintrag-50"]')).toHaveClass(
          'zeile-hervorgehoben',
        ),
      { timeout: 30000 },
    );
    const anker = listenAbrufe().find((p) => p.get('bis_eintrag') === '50');
    expect(anker?.get('ordnung')).toBe('zeit');
    // Nie geblättert wie nach Nummer.
    expect(abrufe.some((a) => a.includes('before_lfd_nr='))).toBe(false);
  }, 60000);

  it('ein Sprung auf einen ausgeblendeten Systemeintrag blendet Systemeinträge ein, mit einem Anker-Abruf', async () => {
    setzeEtbOrdnung('zeit');
    // Ziel ist ein Systemeintrag, die Vorgabe blendet ihn aus (LFH-958): die Ankerseite unter
    // `ohne_system` kommt mit 200, aber ohne ihn.
    systemNr = 50;
    const { container } = setup('/einsaetze/7/etb?eintrag=50');
    await waitFor(
      () =>
        expect(container.querySelector('[data-zeile="eintrag-50"]')).toHaveClass(
          'zeile-hervorgehoben',
        ),
      { timeout: 10000 },
    );
    expect(
      await screen.findByText('Systemeinträge eingeblendet, um den Eintrag zu zeigen'),
    ).toBeInTheDocument();
    const anker = listenAbrufe().filter((p) => p.get('bis_eintrag') === '50');
    // Einer unter der Vorgabe, einer mit eingeblendeten Systemeinträgen: kein zweiter Abruf
    // derselben Ankerseite.
    expect(anker.map((p) => p.get('ohne_system'))).toEqual(['true', null]);
  }, 60000);

  it('der eigene Eintrag steht nach dem Erfassen in der Zeit-Ordnung in der Liste', async () => {
    setzeEtbOrdnung('zeit');
    const user = userEvent.setup();
    const { container } = setup('/einsaetze/7/etb');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    const von = screen.getByRole('combobox', { name: 'Von' });
    await user.clear(von);
    await user.paste('Florian 3');
    await user.keyboard('{Enter}');
    await user.type(feld, 'Pegel steigt{Enter}');
    await waitFor(
      () => expect(container.querySelector('[data-zeile="eintrag-301"]')).not.toBeNull(),
      {
        timeout: 30000,
      },
    );
    expect(listenAbrufe().every((p) => p.get('ordnung') === 'zeit')).toBe(true);
  }, 60000);

  it('der eigene Eintrag mitten in der Zeit-Ordnung wird hervorgehoben statt ans Ende gerollt', async () => {
    setzeEtbOrdnung('zeit');
    // Nr. 301 trägt eine frühe Ereigniszeit: nach Zeit steht sie unter Nr. 250, nicht unten.
    einschub = { nr: GESAMT + 1, nach: 250 };
    const user = userEvent.setup();
    const { container } = setup('/einsaetze/7/etb');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    const von = screen.getByRole('combobox', { name: 'Von' });
    await user.clear(von);
    await user.paste('Florian 3');
    await user.keyboard('{Enter}');
    await user.type(feld, 'Pegel stieg um 0930{Enter}');
    await waitFor(
      () =>
        expect(container.querySelector('[data-zeile="eintrag-301"]')).toHaveClass(
          'zeile-hervorgehoben',
        ),
      { timeout: 30000 },
    );
    // Die jüngste Zeile unten ist eine andere: der eigene Eintrag steht nicht am Ende.
    const zeilen = [...container.querySelectorAll('[data-lfh="datensicht-karte"]')];
    expect(zeilen[zeilen.length - 1]?.getAttribute('data-zeile')).toBe('eintrag-300');
  }, 60000);

  it('der eigene Eintrag außerhalb des geholten Fensters öffnet den Anker an ihm und wird hervorgehoben', async () => {
    setzeEtbOrdnung('zeit');
    // Nr. 301 steht nach Zeit unter Nr. 50: weit hinter der ersten Seite, der Kopf trägt sie nicht.
    einschub = { nr: GESAMT + 1, nach: 50 };
    const user = userEvent.setup();
    const { container } = setup('/einsaetze/7/etb');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    const von = screen.getByRole('combobox', { name: 'Von' });
    await user.clear(von);
    await user.paste('Florian 3');
    await user.keyboard('{Enter}');
    await user.type(feld, 'Pegel stieg um 0700{Enter}');
    await waitFor(
      () =>
        expect(container.querySelector('[data-zeile="eintrag-301"]')).toHaveClass(
          'zeile-hervorgehoben',
        ),
      { timeout: 30000 },
    );
    const anker = listenAbrufe().filter((p) => p.get('bis_eintrag') === '301');
    expect(anker).toHaveLength(1);
    expect(anker[0].get('ordnung')).toBe('zeit');
  }, 60000);

  it('„Zur Marke springen“ führt in der Zeit-Ordnung zur ersten ungelesenen Zeile', async () => {
    setzeEtbOrdnung('zeit');
    erfasser = 2;
    server.use(
      http.get('/api/incidents/7/etb/read-marker', () =>
        HttpResponse.json({
          neue_anzahl: 3,
          hoechste_lfd_nr: GESAMT,
          gesichtet_lfd_nr: GESAMT - 3,
          gesichtet_at: '2026-05-23 10:00:00',
        }),
      ),
    );
    const user = userEvent.setup();
    const { container } = setup('/einsaetze/7/etb');
    await screen.findByText('Eintrag 300');
    // Keine Trennlinie in der Zeit-Ordnung, dafür die Marke an jeder ungelesenen Zeile.
    expect(container.querySelector('[data-lfh="etb-lesemarke"]')).toBeNull();
    const zeile = (nr: number) => container.querySelector(`[data-zeile="eintrag-${nr}"]`)!;
    await waitFor(() => expect(within(zeile(298) as HTMLElement).getByText('Neu')).toBeVisible());
    expect(within(zeile(297) as HTMLElement).queryByText('Neu')).toBeNull();

    const vorher = abrufe.length;
    await user.click(await screen.findByRole('button', { name: 'Zur Marke springen' }));
    await waitFor(() => expect(zeile(298)).toHaveClass('zeile-hervorgehoben'));
    expect(zeile(297)).not.toHaveClass('zeile-hervorgehoben');
    // Kein Abruf der Marke: das Ziel liegt im Fenster.
    expect(abrufe.slice(vorher).some((a) => new URLSearchParams(a).get('limit') === '1')).toBe(
      false,
    );
  }, 60000);

  /*
   * LLH-2518: Liste und Lesemarke lesen nach einem Ereignis neu, ihre Ankunft ist ungeordnet. Hier
   * wird Nachtrag 302 (frühe Ereigniszeit, nach Zeit unter Nr. 250) committet, nachdem die Liste
   * gelesen ist, und die Lesemarke zählt ihn schon. Die Liste bringt dabei Nr. 301 mit (eine
   * Änderung). Mit dem nächsten Ereignis kommt Nr. 302 in der Liste an und meldet sich als
   * Nachtrag weiter oben, statt im Höchststand der Lesemarke unterzugehen.
   */
  it('meldet einen Nachtrag, der zwischen Liste und Lesemarke committet wurde', async () => {
    setzeEtbOrdnung('zeit');
    erfasser = 2;
    let lesemarkeVerzoegerung = 0;
    server.use(
      http.get('/api/incidents/7/etb/read-marker', async () => {
        if (lesemarkeVerzoegerung > 0) await delay(lesemarkeVerzoegerung);
        return HttpResponse.json({
          neue_anzahl: 0,
          hoechste_lfd_nr: gesamt,
          gesichtet_lfd_nr: GESAMT - 10,
          gesichtet_at: '2026-05-23 10:00:00',
        });
      }),
    );
    const { client, container } = setup('/einsaetze/7/etb');
    await screen.findByText('Eintrag 300');
    await waitFor(() => expect(client.isFetching()).toBe(0));

    // Ereignis zu Nr. 301; nach dem Lesen der Liste wird Nachtrag 302 committet.
    gesamt = GESAMT + 1;
    nachDemLesen = () => {
      gesamt = GESAMT + 2;
      einschub = { nr: GESAMT + 2, nach: 250 };
    };
    lesemarkeVerzoegerung = 30;
    listeVerzoegerung = 120;
    await act(() => client.invalidateQueries({ queryKey: ['etb', 7] }));
    await waitFor(() =>
      expect(container.querySelector('[data-zeile="eintrag-301"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-zeile="eintrag-302"]')).toBeNull();

    // Ereignis zu Nr. 302: jetzt steht er in der Liste, weiter oben.
    lesemarkeVerzoegerung = 0;
    listeVerzoegerung = 0;
    await act(() => client.invalidateQueries({ queryKey: ['etb', 7] }));
    await waitFor(() =>
      expect(container.querySelector('[data-zeile="eintrag-302"]')).not.toBeNull(),
    );
    expect(await screen.findByText('1 Nachtrag weiter oben')).toBeInTheDocument();
  }, 60000);

  it('der Umschalter steht ab md im Kopf der Seite und stellt die Ordnung um', async () => {
    const user = userEvent.setup();
    setup('/einsaetze/7/etb');
    await screen.findByText('Eintrag 300');
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    await user.click(within(kopf).getByRole('radio', { name: /nach Ereigniszeit/ }));
    await waitFor(() => expect(listenAbrufe().some((p) => p.get('ordnung') === 'zeit')).toBe(true));
  }, 60000);

  /*
   * I3: Umschalten lädt die Zielordnung vom Kopf, wie beim Öffnen. Ein verankertes Fenster der
   * Zielordnung (Sprung) oder eines ohne Kopf käme sonst unverändert zurück, und die Leser stünden
   * irgendwo in einer anderen Liste.
   */
  it('Umschalten auf eine Ordnung mit verankertem Fenster lädt sie vom Kopf', async () => {
    setzeEtbOrdnung('zeit');
    const user = userEvent.setup();
    const { container, client } = setup('/einsaetze/7/etb?eintrag=50');
    // Wie im Betrieb bleibt der Cache der verlassenen Ordnung liegen (die Tests räumen sofort).
    client.setQueryDefaults(['etb'], { gcTime: Infinity });
    await waitFor(
      () =>
        expect(container.querySelector('[data-zeile="eintrag-50"]')).toHaveClass(
          'zeile-hervorgehoben',
        ),
      { timeout: 30000 },
    );
    const zeitSchluessel = ['etb', 7, { ohne_system: true, ordnung: 'zeit' }];
    expect(client.getQueryData<{ pageParams: unknown[] }>(zeitSchluessel)?.pageParams[0]).toEqual({
      aelter: { id: 50, einschliessend: true },
    });
    const kopf = () => document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    await user.click(within(kopf()).getByRole('radio', { name: /nach laufender Nummer/ }));
    await waitFor(() =>
      expect(container.querySelector('[data-zeile="eintrag-300"]')).not.toBeNull(),
    );

    const vorher = abrufe.length;
    await user.click(within(kopf()).getByRole('radio', { name: /nach Ereigniszeit/ }));
    await waitFor(() =>
      expect(container.querySelector('[data-zeile="eintrag-300"]')).not.toBeNull(),
    );
    // Vom Kopf geladen: ohne Cursor, und das Fenster beginnt am Kopf.
    const danach = abrufe.slice(vorher).map((a) => new URLSearchParams(a));
    expect(danach.some((p) => p.get('ordnung') === 'zeit' && !p.has('bis_eintrag'))).toBe(true);
    expect(danach.some((p) => p.has('bis_eintrag'))).toBe(false);
    expect(client.getQueryData<{ pageParams: unknown[] }>(zeitSchluessel)?.pageParams[0]).toBe(
      undefined,
    );
    expect(container.querySelector('[data-zeile="eintrag-50"]')).toBeNull();
  }, 60000);

  describe('Kopfmerkmal „nach Zeit“', () => {
    it('steht in der Zeit-Ordnung im Kopf, auch solange die Zählung lädt', async () => {
      setzeEtbOrdnung('zeit');
      // Die Zählung kommt nie: das Merkmal hängt nicht an der Kopfzahl.
      zaehlungHaengt = true;
      setup('/einsaetze/7/etb');
      expect(await screen.findByText('nach Zeit')).toBeInTheDocument();
      // Die Kopfzahl fehlt noch: an ihrer Stelle steht nur der unsichtbare Platzhalter.
      expect(document.querySelector('[data-lfh="meta-platzhalter"]')).not.toBeNull();
    });

    it('fehlt nach Nummer', async () => {
      setup('/einsaetze/7/etb');
      await screen.findByText('Eintrag 300');
      expect(screen.queryByText('nach Zeit')).toBeNull();
    });
  });

  describe('unter md', () => {
    async function menueOeffnen() {
      await userEvent.click(
        await screen.findByRole('button', { name: 'Weitere Aktionen zum Einsatztagebuch' }),
      );
      await warteAufMenueFokus();
      return offenesMenue();
    }

    it('das Menü „Weitere“ nennt beide Ordnungen, die aktive ist markiert', async () => {
      setzeViewportBreite(390);
      setup('/einsaetze/7/etb');
      const menue = await menueOeffnen();
      expect(within(menue).getByRole('menuitem', { name: 'Nach Nr. ordnen' })).toHaveClass(
        'ant-dropdown-menu-item-selected',
      );
      expect(within(menue).getByRole('menuitem', { name: 'Nach Zeit ordnen' })).not.toHaveClass(
        'ant-dropdown-menu-item-selected',
      );
    });

    it('„Nach Zeit ordnen“ stellt die Ordnung um', async () => {
      setzeViewportBreite(390);
      setup('/einsaetze/7/etb');
      const menue = await menueOeffnen();
      await userEvent.click(within(menue).getByRole('menuitem', { name: 'Nach Zeit ordnen' }));
      await waitFor(() =>
        expect(listenAbrufe().some((p) => p.get('ordnung') === 'zeit')).toBe(true),
      );
      expect(await screen.findByText('nach Zeit')).toBeInTheDocument();
    });
  });
});
