import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Einheit, EinsatzFahrzeug, FahrzeugStatus } from '../../api/types';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider } from '../bausteine';
import { SeiteProvider } from '../rahmen/SeiteContext';
import { abschnitt, einheit, EINSATZ, KEINE_RUECKMELDUNGEN, person } from './kraefteFixture';
import KraefteSeite from './KraefteSeite';

/**
 * Was an einer Einheit gleich von der Tafel aus geht: verschieben, den Status setzen, entlassen. Der
 * Server ist ein kleiner Stand hinter msw, damit auch zählt, was gesendet wird.
 */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const KATALOG = [
  { id: 2, label: 'Frei auf Wache', fms_anker: 2, kategorie: 'verfuegbar', sortier: 1 },
  { id: 3, label: 'Auf Anfahrt', fms_anker: 3, kategorie: 'gebunden', sortier: 2 },
  { id: 4, label: 'Am Einsatzort', fms_anker: 4, kategorie: 'gebunden', sortier: 3 },
] as FahrzeugStatus[];

const fahrzeug = (id: number, funkrufname: string, einheit_id: number, status_id: number | null) =>
  ({
    id,
    einsatz_id: 7,
    fahrzeug_id: 100 + id,
    funkrufname,
    einheit_id,
    status_id,
    status_label: KATALOG.find((s) => s.id === status_id)?.label ?? null,
    status_kategorie: KATALOG.find((s) => s.id === status_id)?.kategorie ?? null,
  }) as unknown as EinsatzFahrzeug;

/** Die Einheit mit eigenem Stand, gesetzt um 1412. */
const mitStand = (e: Einheit, status_id: number | null) => {
  const s = KATALOG.find((k) => k.id === status_id);
  return {
    ...e,
    status: s
      ? {
          kategorie: s.kategorie,
          quelle: 'hand',
          status: { ...s, status_id },
          seit: '2026-01-01 14:12:00',
          verteilung: [],
        }
      : { kategorie: 'verfuegbar', quelle: 'ohne', verteilung: [] },
  } as unknown as Einheit;
};

let einheiten: Einheit[];
let aufgeloeste: Einheit[];
let fahrzeuge: EinsatzFahrzeug[];
let einsatz: typeof EINSATZ;
/** Was geschrieben wurde: „PATCH units/1“ mit dem Body. */
let gesendet: [string, unknown][];
/** Steht das nächste Schreiben an, wartet es auf `weiter`. */
let halt: Promise<void> | null;

const API = '/api/incidents/7';
const veraltet = () => HttpResponse.json({ error: 'veraltet', grund: 'veraltet' }, { status: 409 });
const note = async (request: Request) => {
  const text = await request.text();
  gesendet.push([
    `${request.method} ${new URL(request.url).pathname.slice(API.length + 1)}`,
    text ? JSON.parse(text) : null,
  ]);
  if (halt) await halt;
  return text ? JSON.parse(text) : null;
};
const stop = () => {
  let weiter!: () => void;
  halt = new Promise((r) => (weiter = r));
  return () => {
    halt = null;
    weiter();
  };
};

beforeEach(() => {
  localStorage.clear();
  gesendet = [];
  halt = null;
  einsatz = EINSATZ;
  einheiten = [
    einheit(1, 'San-Zug', 10),
    einheit(2, 'Betreuungsgruppe', 11),
    einheit(3, 'Logistiktrupp', null),
    einheit(4, 'Trupp Süd', null, { ueber_einheit_id: 1 }),
  ];
  aufgeloeste = [];
  fahrzeuge = [fahrzeug(20, 'Musterstadt 83-1', 1, 2), fahrzeug(21, 'Musterstadt 83-2', 1, 4)];
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/user-settings', () => HttpResponse.json({ eintraege: {} })),
    http.get(API, () => HttpResponse.json(einsatz)),
    http.get(`${API}/module-access`, () => HttpResponse.json(freigabenFixture())),
    http.get(`${API}/settings`, () => HttpResponse.json({ auto_etb_eintraege: 1 })),
    http.get(`${API}/sectors`, () =>
      HttpResponse.json([
        abschnitt(10, 'Sanitätsdienst'),
        abschnitt(11, 'Betreuung'),
        abschnitt(12, 'Nord', { ueber_abschnitt_id: 11 }),
        abschnitt(13, 'Bereitstellung'),
      ]),
    ),
    http.get(`${API}/units`, ({ request }) =>
      HttpResponse.json(new URL(request.url).search ? aufgeloeste : einheiten),
    ),
    http.get(`${API}/vehicles`, ({ request }) =>
      HttpResponse.json(new URL(request.url).search ? [] : fahrzeuge),
    ),
    http.get(`${API}/personnel`, ({ request }) =>
      HttpResponse.json(new URL(request.url).search ? [] : [person(1, 1), person(2, 1)]),
    ),
    http.get(`${API}/reports/check-ins`, () => HttpResponse.json(KEINE_RUECKMELDUNGEN)),
    http.get(`${API}/:segment/timeline/limits`, () =>
      HttpResponse.json({ max_dienst_minuten: 720, min_ruhe_minuten: 480 }),
    ),
    http.get('/api/vehicle-statuses', () => HttpResponse.json(KATALOG)),
    // Der Bestand gehört einem anderen Modul: Wer hier umgliedert, darf ihn oft nicht lesen.
    http.get('/api/vehicles', () => HttpResponse.json({ error: 'verboten' }, { status: 403 })),
    http.patch(`${API}/units/:eid`, async ({ request, params }) => {
      const { erwartet, ...patch } = await note(request);
      const e = einheiten.find((x) => x.id === Number(params.eid))!;
      const alt = e as unknown as Record<string, unknown>;
      if (Object.entries(erwartet ?? {}).some(([k, v]) => (alt[k] ?? null) !== v))
        return veraltet();
      einheiten = einheiten.map((x) => (x === e ? { ...x, ...patch } : x));
      return HttpResponse.json({ ...e, ...patch });
    }),
    http.patch(`${API}/vehicles/:id`, async ({ request, params }) => {
      const { status_id, erwartet } = await note(request);
      const f = fahrzeuge.find((x) => x.id === Number(params.id))!;
      if (erwartet && erwartet.status_id !== (f.status_id ?? null)) return veraltet();
      const neu = { ...fahrzeug(f.id, f.funkrufname, f.einheit_id!, status_id) };
      fahrzeuge = fahrzeuge.map((x) => (x === f ? neu : x));
      return HttpResponse.json({
        ...neu,
        status_ruecknahme: { status_id, vorher_status_id: f.status_id, gesetzt_at: 'x' },
      });
    }),
    http.post(`${API}/vehicles/:id/status/undo`, async ({ request, params }) => {
      const { vorher_status_id } = await note(request);
      const f = fahrzeuge.find((x) => x.id === Number(params.id))!;
      const neu = fahrzeug(f.id, f.funkrufname, f.einheit_id!, vorher_status_id);
      fahrzeuge = fahrzeuge.map((x) => (x === f ? neu : x));
      return HttpResponse.json(neu);
    }),
    http.put(`${API}/units/:eid/status`, async ({ request, params }) => {
      const { status_id, erwartet } = await note(request);
      const e = einheiten.find((x) => x.id === Number(params.eid))!;
      const vorher = e.status?.status?.status_id ?? null;
      if (erwartet && erwartet.status_id !== vorher) return veraltet();
      const neu = mitStand(e, status_id);
      einheiten = einheiten.map((x) => (x === e ? neu : x));
      return HttpResponse.json({
        ...neu,
        status_ruecknahme: { status_id, vorher_status_id: vorher, gesetzt_at: 'x' },
      });
    }),
    // Was die Tafel sonst noch liest, ist leer.
    http.get('/api/*', () => HttpResponse.json([])),
  );
});
afterEach(() => {
  setzeOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Umgebung() {
  client = useQueryClient();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  geh = navigate;
  gehMit = (pfad, state) => navigate(pfad, { state });
  return (
    <>
      <p data-testid="adresse">{pathname + search}</p>
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={(ziel) => navigate(ziel)} />
    </>
  );
}
let client: QueryClient;
let geh: (pfad: string) => void;
let gehMit: (pfad: string, state: object) => void;
const renderSeite = (suche = '?einheit=1') =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <Umgebung />
          <Routes>
            <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteSeite />} />
            <Route path="/weg" element={<p>woanders</p>} />
          </Routes>
        </QuittungProvider>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/kraefteuebersicht${suche}` },
  );

const akte = (titel = 'San-Zug') => screen.findByRole('complementary', { name: titel });
const knopf = async (name: string | RegExp, in_?: HTMLElement) =>
  within(in_ ?? (await akte())).findByRole('button', { name });
const spalte = (name: string) => screen.getByRole('region', { name });
const quittung = () => screen.getByRole('status', { name: 'Quittung' });
const druecke = async (name: string | RegExp, in_?: HTMLElement) =>
  userEvent.click(await knopf(name, in_));
/** Öffnet die Akte und die Wahl des Ziels. */
const waehleZiel = async (titel = 'San-Zug') => {
  await druecke('Verschieben', await akte(titel));
  return akte(`${titel} verschieben`);
};
const ziel = (a: HTMLElement, name: string) => within(a).getByRole('radio', { name });
const vergehe = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Was im Rahmen steht, weil die Akte es nicht mehr zeigen konnte. */
const imRahmen = () => document.querySelector('.ll-rahmen-ablehnung')?.textContent ?? '';
const neuLaden = () => act(() => client.invalidateQueries());

/** Meyer setzt San-Zug nach Nord, während hier die alte Tafel steht. */
const change = () => {
  einheiten = einheiten.map((e) =>
    e.id === 1
      ? {
          ...e,
          abschnitt_id: 12,
          vermerke: { abschnitt_id: { at: '2026-01-01 14:12:00', von: 'Meyer' } },
        }
      : e,
  );
};

/** Das nächste Schreiben an `pfad` lehnt der Server ab. */
const lehneAb = (pfad: string, error: string, methode: 'patch' | 'put' | 'post' = 'patch') =>
  server.use(
    http[methode](
      `${API}/${pfad}`,
      async ({ request }) => {
        await note(request);
        return HttpResponse.json({ error }, { status: 422 });
      },
      { once: true },
    ),
  );

const box = (x: number, y: number, width: number, height: number) =>
  ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }) as DOMRect;
/** jsdom misst nichts: Je Spalte steht eine Ablage, ein Unterabschnitt liegt in seiner Spalte. */
const flaecheVon = (el: Element): DOMRect => {
  const i = [...document.querySelectorAll('.ll-tafel section')].indexOf(el.closest('section')!);
  if (i >= 0 && el.matches('.ll-ablage'))
    return el.closest('.ll-gruppe') ? box(i * 300 + 10, 200, 280, 100) : box(i * 300, 0, 290, 400);
  if (i >= 0 && el.matches('.ll-einheit-name')) return box(i * 300 + 20, 210, 100, 30);
  return box(0, 0, 0, 0);
};
/** Zieht eine Einheit mit der Maus auf eine Spalte oder den Unterabschnitt in ihr. */
const ziehe = async (name: string, nach: string, wo: 'spalte' | 'gruppe' = 'spalte') => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return flaecheVon(this);
  });
  const block = await screen.findByRole('button', { name });
  const von = flaecheVon(block);
  const zeige = async (typ: string, x: number, y: number, el: EventTarget = document) => {
    await act(async () => {
      el.dispatchEvent(
        new PointerEvent(typ, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          buttons: 1,
          isPrimary: true,
          pointerType: 'mouse',
        }),
      );
      // dnd-kit misst die Ziele nach dem nächsten Bild.
      await new Promise((r) => setTimeout(r, 60));
    });
  };
  await zeige('pointerdown', von.x + 5, von.y + 5, block);
  await zeige('pointermove', von.x + 25, von.y + 15);
  const ablage = spalte(nach).querySelector(
    wo === 'gruppe' ? '.ll-gruppe .ll-ablage' : '.ll-ablage',
  )!;
  const auf = flaecheVon(ablage);
  await zeige('pointermove', auf.x + 50, auf.y + 50);
  await zeige('pointerup', auf.x + 50, auf.y + 50);
};

describe('Eine Einheit verschieben', () => {
  it('Verschieben, Ziel antippen, fertig: Sie steht sofort dort, und der Rückweg steht am Eintrag', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    const weiter = stop();
    await userEvent.click(ziel(wahl, 'Betreuung'));
    expect(within(spalte('Betreuung')).getByRole('button', { name: 'San-Zug' })).toBeVisible();
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    expect(gesendet).toEqual([
      ['PATCH units/1', { abschnitt_id: 11, erwartet: { abschnitt_id: 10 } }],
    ]);
    const a = await akte();
    expect(a).toHaveTextContent('San-Zug → Betreuung');
    await druecke('Zurücknehmen', a);
    await waitFor(() =>
      expect(
        within(spalte('Sanitätsdienst')).getByRole('button', { name: 'San-Zug' }),
      ).toBeVisible(),
    );
    expect(gesendet[1]).toEqual([
      'PATCH units/1',
      { abschnitt_id: 10, erwartet: { abschnitt_id: 11 } },
    ]);
    expect(a).not.toHaveTextContent('→');
    expect(quittung()).toHaveTextContent('Zurückgenommen: San-Zug → Betreuung');
  });

  it('auf der Tafel ist jeder Kopf ein Ziel, auch der eines leeren Abschnitts und eines Unterabschnitts', async () => {
    renderSeite();
    await waehleZiel();
    for (const name of ['Betreuung', 'Bereitstellung'])
      expect(within(spalte(name)).getByRole('button', { name })).toBeEnabled();
    expect(
      within(spalte('Neu / ohne Abschnitt')).getByRole('button', { name: 'Neu / ohne Abschnitt' }),
    ).toBeEnabled();
    expect(spalte('Sanitätsdienst')).toHaveTextContent('steht schon hier');
    expect(
      within(spalte('Sanitätsdienst')).queryByRole('button', { name: 'Sanitätsdienst' }),
    ).toBeNull();
    await userEvent.click(within(spalte('Betreuung')).getByRole('button', { name: 'Nord' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0][1]).toMatchObject({ abschnitt_id: 12 });
    // Danach sind es wieder Überschriften.
    expect(within(spalte('Bereitstellung')).queryByRole('button')).toBeNull();
  });

  it('ein Block auf der Tafel nimmt sie unter sich', async () => {
    renderSeite();
    await waehleZiel();
    await userEvent.click(
      within(spalte('Betreuung')).getByRole('button', { name: 'Betreuungsgruppe' }),
    );
    await waitFor(() =>
      expect(gesendet).toEqual([
        ['PATCH units/1', { ueber_einheit_id: 2, erwartet: { ueber_einheit_id: null } }],
      ]),
    );
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → unter Betreuungsgruppe'));
    expect(screen.getByTestId('adresse')).toHaveTextContent('einheit=1');
  });

  it('ein Doppelklick auf die Obereinheit öffnet sie nicht auch noch', async () => {
    renderSeite();
    await waehleZiel();
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    await userEvent.dblClick(
      within(spalte('Betreuung')).getByRole('button', { name: 'Betreuungsgruppe' }),
    );
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(screen.getByTestId('adresse')).toHaveTextContent('einheit=1');
  });

  it('mit der Tastatur bewegt der Pfeil, und Enter setzt', async () => {
    renderSeite();
    (await knopf('Verschieben')).focus();
    await userEvent.keyboard('{Enter}');
    const wahl = await akte('San-Zug verschieben');
    // Der Fokus steht am Platz, den sie hat.
    await waitFor(() => expect(ziel(wahl, 'Sanitätsdienst')).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    expect(ziel(wahl, 'Betreuung')).toHaveFocus();
    expect(gesendet).toEqual([]);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(await knopf('Verschieben')).toHaveFocus();
  });

  it('ein ungültiges Ziel nennt den Grund und sendet nichts', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    const trupp = ziel(wahl, 'Trupp Süd');
    expect(trupp).toHaveAttribute('aria-disabled', 'true');
    expect(trupp).toHaveAccessibleDescription('untersteht San-Zug');
    expect(ziel(wahl, 'Sanitätsdienst')).toHaveAccessibleDescription('steht schon hier');
    await userEvent.click(trupp);
    const block = screen.getByRole('button', { name: 'Trupp Süd' });
    expect(block).toHaveAccessibleDescription('untersteht San-Zug');
    await userEvent.click(block);
    expect(gesendet).toEqual([]);
    expect(wahl).toBeVisible();
  });

  it('eine unterstellte Einheit kann in den Abschnitt ihrer Obereinheit zurück und aus ihr heraus', async () => {
    einheiten = [einheiten[0], { ...einheiten[3], abschnitt_id: 11 }];
    renderSeite('?einheit=4');
    const wahl = await waehleZiel('Trupp Süd');
    expect(ziel(wahl, 'Wie San-Zug')).toBeEnabled();
    expect(ziel(wahl, 'San-Zug')).toHaveAccessibleDescription('untersteht ihr schon');
    // Ohne Abschnitt stünde sie bei ihrer Obereinheit, nicht in dieser Spalte.
    expect(spalte('Neu / ohne Abschnitt')).toHaveTextContent('untersteht San-Zug');
    await userEvent.click(ziel(wahl, 'Keiner Einheit unterstellt'));
    await waitFor(() =>
      expect(gesendet).toEqual([
        ['PATCH units/4', { ueber_einheit_id: null, erwartet: { ueber_einheit_id: 1 } }],
      ]),
    );
  });

  it.each(['in der Akte', 'auf der Tafel'])('Esc %s bricht ab', async (wo) => {
    renderSeite();
    const wahl = await waehleZiel();
    if (wo === 'auf der Tafel')
      within(spalte('Betreuung')).getByRole('button', { name: 'Betreuung' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(wahl).toHaveAccessibleName('San-Zug');
    expect(within(spalte('Betreuung')).queryByRole('button', { name: 'Betreuung' })).toBeNull();
    expect(gesendet).toEqual([]);
    await waitFor(async () => expect(await knopf('Verschieben')).toHaveFocus());
  });

  it('ein zweiter Druck sendet nicht noch einmal: „Verschieben“ wartet auf die Antwort', async () => {
    renderSeite();
    const weiter = stop();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    const taste = await knopf('Verschieben');
    expect(taste).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(taste);
    expect(await akte()).toBeVisible();
    weiter();
    await waitFor(() => expect(taste).not.toHaveAttribute('aria-busy'));
    expect(gesendet).toHaveLength(1);
  });

  it('auch nicht zwei Ziele vor dem nächsten Bild', async () => {
    renderSeite();
    const weiter = stop();
    const wahl = await waehleZiel();
    const [erstes, zweites] = [ziel(wahl, 'Betreuung'), ziel(wahl, 'Bereitstellung')];
    act(() => {
      fireEvent.click(erstes);
      fireEvent.click(zweites);
    });
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    expect(gesendet).toHaveLength(1);
  });

  it('die Quittung geht nach 10 s, am Eintrag bleibt der Rückweg 10 min', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderSeite();
    fireEvent.click(await knopf('Verschieben'));
    fireEvent.click(ziel(await akte('San-Zug verschieben'), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    await vergehe(10_500);
    expect(quittung()).toBeEmptyDOMElement();
    await vergehe(9 * 60_000);
    expect(await knopf('Zurücknehmen')).toBeVisible();
    await vergehe(60_000);
    expect(within(await akte()).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  });

  it('zwei verschobene Einheiten haben jede ihren Rückweg', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Logistiktrupp' }));
    await userEvent.click(ziel(await waehleZiel('Logistiktrupp'), 'Bereitstellung'));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'San-Zug' }));
    await druecke('Zurücknehmen');
    await waitFor(() => expect(gesendet).toHaveLength(3));
    expect(gesendet[2]).toEqual([
      'PATCH units/1',
      { abschnitt_id: 10, erwartet: { abschnitt_id: 11 } },
    ]);
  });

  it('geht der Rückweg nicht mehr, steht der Grund daneben', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    einheiten = einheiten.map((e) => (e.id === 1 ? { ...e, abschnitt_id: 13 } : e));
    await druecke('Zurücknehmen');
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent(
      'Nicht zurückgenommen: inzwischen geändert',
    );
    // Steht der neue Stand da, führt kein Weg mehr zurück; der Grund bleibt.
    await waitFor(async () =>
      expect(within(await akte()).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull(),
    );
    expect(await akte()).toHaveTextContent('Nicht zurückgenommen: inzwischen geändert');
    expect(await akte()).not.toHaveTextContent('→');
  });

  it('während der Zielwahl heißt die Taste oben „Abbrechen“ und bricht nur sie ab', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    expect(within(wahl).queryByRole('button', { name: 'Schließen' })).toBeNull();
    await druecke('Abbrechen', wahl);
    expect(await knopf('Schließen')).toBeVisible();
    expect(gesendet).toEqual([]);
  });

  it('mit der Tastatur zurückgenommen, steht der Fokus wieder auf „Verschieben“', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    (await knopf('Zurücknehmen')).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
    await waitFor(async () => expect(await knopf('Verschieben')).toHaveFocus());
  });
});

describe('Gezogen', () => {
  it('auf den eigenen Unterabschnitt ändert nichts, daneben schon', async () => {
    einheiten = einheiten.map((e) => (e.id === 1 ? { ...e, abschnitt_id: 12 } : e));
    renderSeite('');
    await ziehe('San-Zug', 'Betreuung', 'gruppe');
    expect(gesendet).toEqual([]);
    await ziehe('San-Zug', 'Betreuung');
    await waitFor(() =>
      expect(gesendet).toEqual([
        ['PATCH units/1', { abschnitt_id: 11, erwartet: { abschnitt_id: 12 } }],
      ]),
    );
  });

  it('zwei Einheiten kurz nacheinander: Beide gehen hinaus und haben ihren Rückweg', async () => {
    renderSeite('');
    await screen.findByRole('button', { name: 'San-Zug' });
    const weiter = stop();
    await ziehe('San-Zug', 'Bereitstellung');
    await ziehe('Logistiktrupp', 'Bereitstellung');
    expect(gesendet.map(([was]) => was)).toEqual(['PATCH units/1', 'PATCH units/3']);
    weiter();
    for (const name of ['San-Zug', 'Logistiktrupp']) {
      await userEvent.click(within(spalte('Bereitstellung')).getByRole('button', { name }));
      expect(await akte(name)).toHaveTextContent(`${name} → Bereitstellung`);
    }
  });

  it('wird die eine abgelehnt, bleibt die andere, wo sie hingezogen wurde', async () => {
    renderSeite('');
    await screen.findByRole('button', { name: 'San-Zug' });
    let lehneAb!: () => void;
    const gehalten = new Promise<void>((r) => (lehneAb = r));
    server.use(
      http.patch(`${API}/units/1`, async () => {
        await gehalten;
        return HttpResponse.json({ error: 'Abschnitt ist aufgelöst' }, { status: 422 });
      }),
    );
    await ziehe('San-Zug', 'Bereitstellung');
    const weiter = stop();
    await ziehe('Logistiktrupp', 'Bereitstellung');
    lehneAb();
    await waitFor(() => expect(imRahmen()).toContain('San-Zug: Nicht verschoben'));
    expect(within(spalte('Sanitätsdienst')).getByRole('button', { name: 'San-Zug' })).toBeVisible();
    expect(
      within(spalte('Bereitstellung')).getByRole('button', { name: 'Logistiktrupp' }),
    ).toBeVisible();
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Logistiktrupp → Bereitstellung'));
  });

  it('gelingt es beim zweiten Mal, steht nicht länger, dass es nicht ging', async () => {
    renderSeite('');
    await screen.findByRole('button', { name: 'San-Zug' });
    change();
    await ziehe('San-Zug', 'Bereitstellung');
    await waitFor(() => expect(imRahmen()).toContain('San-Zug nicht verschoben: Von Meyer'));
    await within(spalte('Betreuung')).findByRole('button', { name: 'San-Zug' });
    await ziehe('San-Zug', 'Bereitstellung');
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Bereitstellung'));
    expect(imRahmen()).toBe('');
  });

  it('war an der einen ein anderer schneller, steht sie bei ihm und die laufende andere bleibt', async () => {
    renderSeite('');
    await screen.findByRole('button', { name: 'Logistiktrupp' });
    let weiter!: () => void;
    const gehalten = new Promise<void>((r) => (weiter = r));
    server.use(
      http.patch(`${API}/units/3`, async () => {
        await gehalten;
        einheiten = einheiten.map((e) => (e.id === 3 ? { ...e, abschnitt_id: 13 } : e));
        return HttpResponse.json(einheiten.find((e) => e.id === 3));
      }),
    );
    await ziehe('Logistiktrupp', 'Bereitstellung');
    change();
    await ziehe('San-Zug', 'Bereitstellung');
    await waitFor(() => expect(imRahmen()).toMatch(/^San-Zug nicht verschoben: .*geändert: Nord/));
    const steht = () => {
      expect(within(spalte('Betreuung')).getByRole('button', { name: 'San-Zug' })).toBeVisible();
      expect(
        within(spalte('Bereitstellung')).getByRole('button', { name: 'Logistiktrupp' }),
      ).toBeVisible();
    };
    steht();
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Logistiktrupp → Bereitstellung'));
    steht();
  });

  it('lässt sich eine Einheit nicht noch einmal, solange ihr Schritt läuft', async () => {
    renderSeite('');
    const block = () => screen.getByRole('button', { name: 'San-Zug' });
    await waitFor(() => expect(block()).toHaveAttribute('data-ziehbar'));
    const weiter = stop();
    await ziehe('San-Zug', 'Bereitstellung');
    expect(block()).not.toHaveAttribute('data-ziehbar');
    expect(screen.getByRole('button', { name: 'Logistiktrupp' })).toHaveAttribute('data-ziehbar');
    weiter();
    await waitFor(() => expect(block()).toHaveAttribute('data-ziehbar'));
    await ziehe('San-Zug', 'Betreuung');
    await waitFor(() => expect(gesendet).toHaveLength(2));
  });
});

describe('Ein Rückweg, dessen Ergebnis noch gilt', () => {
  it('bleibt und wirkt, wenn der nächste Schritt derselben Einheit scheitert', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    await neuLaden();
    lehneAb('units/1', 'Abschnitt ist aufgelöst');
    const weiter = stop();
    await userEvent.click(ziel(await waehleZiel(), 'Bereitstellung'));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    // Die Anzeige eilt voraus, gespeichert ist noch der Schritt davor.
    expect(within(spalte('Bereitstellung')).getByRole('button', { name: 'San-Zug' })).toBeVisible();
    expect(await akte()).toHaveTextContent('San-Zug → Betreuung');
    weiter();
    await within(await akte()).findByRole('alert');
    expect(within(spalte('Betreuung')).getByRole('button', { name: 'San-Zug' })).toBeVisible();
    expect(quittung()).toHaveTextContent('San-Zug → Betreuung');
    await druecke('Zurücknehmen');
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
    expect(gesendet[2]).toEqual([
      'PATCH units/1',
      { abschnitt_id: 10, erwartet: { abschnitt_id: 11 } },
    ]);
  });

  it('auch am Fahrzeug', async () => {
    renderSeite();
    await druecke(/83-1/);
    await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
    await waitFor(() => expect(quittung()).toHaveTextContent('S2 → S3'));
    await neuLaden();
    lehneAb('vehicles/20', 'Einsatz ist beendet');
    const weiter = stop();
    await druecke(/83-1/);
    await userEvent.click(ziel(await akte(), 'S4 Am Einsatzort'));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    expect(await akte()).toHaveTextContent('S2 → S3');
    weiter();
    await within(await akte()).findByRole('alert');
    expect(quittung()).toHaveTextContent('S2 → S3');
    await druecke('Zurücknehmen');
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
    expect(gesendet[2][0]).toBe('POST vehicles/20/status/undo');
  });

  it('gelingt der nächste Schritt, gilt nur noch dessen Rückweg', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    await userEvent.click(ziel(await waehleZiel(), 'Bereitstellung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Bereitstellung'));
    expect(await akte()).not.toHaveTextContent('San-Zug → Betreuung');
    await druecke('Zurücknehmen');
    await waitFor(() => expect(gesendet).toHaveLength(3));
    expect(gesendet[2][1]).toEqual({ abschnitt_id: 11, erwartet: { abschnitt_id: 13 } });
  });

  it('war beim nächsten Schritt ein anderer schneller, geht er', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    await neuLaden();
    change();
    await userEvent.click(ziel(await waehleZiel(), 'Bereitstellung'));
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent('geändert: Nord');
    await waitFor(() => expect(quittung()).toBeEmptyDOMElement());
    expect(await akte()).not.toHaveTextContent('→');
  });

  it('bleibt am eigenen Stand, wenn der Zeiger die Tafel anhält und eine andere Akte aufgeht', async () => {
    einheiten = einheiten.map((e) => (e.id === 3 ? mitStand(e, 2) : e));
    renderSeite('?einheit=3');
    await druecke(/^Stand/, await akte('Logistiktrupp'));
    const weiter = stop();
    await userEvent.click(ziel(await akte('Logistiktrupp'), 'S3 Auf Anfahrt'));
    await userEvent.hover(screen.getByRole('button', { name: 'San-Zug' }));
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('S2 → S3'));
    await knopf(/^Stand S3 Auf Anfahrt/, await akte('Logistiktrupp'));
    await userEvent.click(screen.getByRole('button', { name: 'San-Zug' }));
    await akte();
    expect(quittung()).toHaveTextContent('S2 → S3');
    await userEvent.click(screen.getByRole('button', { name: 'Logistiktrupp' }));
    expect(await knopf('Zurücknehmen', await akte('Logistiktrupp'))).toBeVisible();
  });
});

/** Der erste Schritt gelang, der zweite läuft noch und wird gleich entschieden. */
const zweiSchritte = {
  Verschieben: {
    beginn: async () => {
      renderSeite();
      await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
      await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    },
    zweiter: async () => userEvent.click(ziel(await waehleZiel(), 'Bereitstellung')),
    scheitert: () => lehneAb('units/1', 'Abschnitt ist aufgelöst'),
    zurueckScheitert: () => lehneAb('units/1', 'Einsatz ist beendet'),
    beginnTaste: 'Verschieben',
    akte: 'San-Zug',
    grund: 'Abschnitt ist aufgelöst',
    alt: 'San-Zug → Betreuung',
    neu: 'San-Zug → Bereitstellung',
  },
  Fahrzeugstatus: {
    beginn: async () => {
      renderSeite();
      await druecke(/83-1/);
      await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
      await waitFor(() => expect(quittung()).toHaveTextContent('S2 → S3'));
    },
    zweiter: async () => {
      await druecke(/83-1/);
      await userEvent.click(ziel(await akte(), 'S4 Am Einsatzort'));
    },
    scheitert: () => lehneAb('vehicles/20', 'Einsatz ist beendet'),
    zurueckScheitert: () => lehneAb('vehicles/20/status/undo', 'Einsatz ist beendet', 'post'),
    beginnTaste: /83-1/,
    akte: 'San-Zug',
    grund: 'Einsatz ist beendet',
    alt: 'Musterstadt 83-1: S2 → S3',
    neu: 'Musterstadt 83-1: S3 → S4',
  },
  'eigener Stand': {
    beginn: async () => {
      einheiten = einheiten.map((e) => (e.id === 3 ? mitStand(e, 2) : e));
      renderSeite('?einheit=3');
      await druecke(/^Stand/, await akte('Logistiktrupp'));
      await userEvent.click(ziel(await akte('Logistiktrupp'), 'S3 Auf Anfahrt'));
      await waitFor(() => expect(quittung()).toHaveTextContent('S2 → S3'));
    },
    zweiter: async () => {
      await druecke(/^Stand/, await akte('Logistiktrupp'));
      await userEvent.click(ziel(await akte('Logistiktrupp'), 'S4 Am Einsatzort'));
    },
    scheitert: () => lehneAb('units/3/status', 'Einsatz ist beendet', 'put'),
    zurueckScheitert: () => lehneAb('units/3/status/undo', 'Einsatz ist beendet', 'post'),
    beginnTaste: /^Stand/,
    akte: 'Logistiktrupp',
    grund: 'Einsatz ist beendet',
    alt: 'Logistiktrupp: S2 → S3',
    neu: 'Logistiktrupp: S3 → S4',
  },
};
const inQuittung = () => quittung().parentElement!;
/** Beide Tasten, die denselben Schritt zurücknehmen. */
const rueckwege = async (titel: string) => [
  await knopf('Zurücknehmen', await akte(titel)),
  await knopf('Zurücknehmen', inQuittung()),
];

describe.each(Object.entries(zweiSchritte))('Zurücknehmen nach zwei Schritten: %s', (_, fall) => {
  beforeEach(async () => {
    // Den eigenen Stand nimmt der Server wie den eines Fahrzeugs zurück.
    server.use(
      http.post(`${API}/units/:eid/status/undo`, async ({ request, params }) => {
        const { vorher_status_id } = await note(request);
        einheiten = einheiten.map((e) =>
          e.id === Number(params.eid) ? mitStand(e, vorher_status_id) : e,
        );
        return HttpResponse.json(einheiten.find((e) => e.id === Number(params.eid)));
      }),
    );
    await fall.beginn();
  });
  /** Der zweite Schritt ist unterwegs; die Rückgabe lässt den Server antworten. */
  const beginZweiten = async () => {
    const weiter = stop();
    await fall.zweiter();
    await waitFor(() => expect(gesendet).toHaveLength(2));
    return weiter;
  };
  const zurueckgenommen = () =>
    waitFor(() => expect(quittung()).toHaveTextContent(`Zurückgenommen: ${fall.alt}`));

  it('gelungen, steht die Ablehnung des zweiten nicht mehr in der Akte', async () => {
    fall.scheitert();
    (await beginZweiten())();
    expect(await within(await akte(fall.akte)).findByRole('alert')).toHaveTextContent(fall.grund);
    (await knopf('Zurücknehmen', await akte(fall.akte))).focus();
    await userEvent.keyboard('{Enter}');
    await zurueckgenommen();
    expect(within(await akte(fall.akte)).queryByRole('alert')).toBeNull();
    expect(await akte(fall.akte)).not.toHaveTextContent(fall.grund);
    expect(document.body).not.toHaveFocus();
    // Auch nicht beim Schließen: Dann ginge in den Rahmen, was niemand lesen konnte.
    await druecke('Schließen', await akte(fall.akte));
    expect(imRahmen()).toBe('');
  });

  it('gelungen bei geschlossener Akte, steht sie nicht mehr im Rahmen und in der Akte', async () => {
    fall.scheitert();
    const weiter = await beginZweiten();
    await druecke('Schließen', await akte(fall.akte));
    weiter();
    await waitFor(() => expect(imRahmen()).toContain(fall.grund));
    await druecke('Zurücknehmen', inQuittung());
    await zurueckgenommen();
    expect(imRahmen()).toBe('');
    await userEvent.click(screen.getByRole('button', { name: fall.akte }));
    expect(within(await akte(fall.akte)).queryByRole('alert')).toBeNull();
    expect(await akte(fall.akte)).not.toHaveTextContent(fall.grund);
  });

  it('gesperrt mit Grund, solange der zweite läuft; gelingt er, gilt nur noch dessen Rückweg', async () => {
    const weiter = await beginZweiten();
    for (const taste of await rueckwege(fall.akte)) {
      expect(taste).toHaveAttribute('aria-disabled', 'true');
      expect(taste).toHaveAccessibleDescription('Wird gespeichert');
      expect(within(taste).getByText('Wird gespeichert')).toBeVisible();
      await userEvent.click(taste);
    }
    (await knopf('Zurücknehmen', await akte(fall.akte))).focus();
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent(fall.neu));
    expect(await akte(fall.akte)).not.toHaveTextContent(fall.alt);
    for (const taste of await rueckwege(fall.akte))
      expect(taste).not.toHaveAttribute('aria-disabled');
    expect(document.body).not.toHaveFocus();
    expect(gesendet).toHaveLength(2);
  });

  it('scheitert er, geht es wieder', async () => {
    fall.scheitert();
    const weiter = await beginZweiten();
    const [amEintrag, inDerQuittung] = await rueckwege(fall.akte);
    inDerQuittung.focus();
    await userEvent.keyboard('{Enter}');
    amEintrag.focus();
    await userEvent.keyboard('{Enter}');
    expect(gesendet).toHaveLength(2);
    weiter();
    await waitFor(() => expect(amEintrag).not.toHaveAttribute('aria-disabled'));
    expect(inDerQuittung).not.toHaveAttribute('aria-disabled');
    expect(amEintrag).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await zurueckgenommen();
    expect(gesendet).toHaveLength(3);
  });

  /** „Zurücknehmen“ ist mit der Tastatur gedrückt und unterwegs. */
  const beginZurueck = async (wo: string) => {
    const weiter = stop();
    const taste = await knopf(
      'Zurücknehmen',
      wo === 'Quittung' ? inQuittung() : await akte(fall.akte),
    );
    taste.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(2));
    return weiter;
  };
  const naechste = async () => [
    await knopf(fall.beginnTaste, await akte(fall.akte)),
    await knopf(`${fall.akte} entlassen`, await akte(fall.akte)),
  ];

  describe.each(['Eintrag', 'Quittung'])('solange es läuft, gedrückt an: %s', (wo) => {
    it.each(['gelingt', 'scheitert'])(
      'warten der nächste Schritt und „Entlassen“, danach gehen sie: es %s',
      async (ausgang) => {
        if (ausgang === 'scheitert') fall.zurueckScheitert();
        const weiter = await beginZurueck(wo);
        for (const taste of await naechste()) {
          expect(taste).toHaveAttribute('aria-disabled', 'true');
          await userEvent.click(taste);
        }
        expect(screen.queryByRole('radio')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Behalten' })).toBeNull();
        for (const taste of await rueckwege(fall.akte))
          expect(taste).toHaveAccessibleDescription('Wird gespeichert');
        (await naechste())[0].focus();
        weiter();
        if (ausgang === 'gelingt') await zurueckgenommen();
        else await screen.findByText('Nicht zurückgenommen: Einsatz ist beendet');
        for (const taste of await naechste()) expect(taste).not.toHaveAttribute('aria-disabled');
        expect((await naechste())[0]).toHaveFocus();
        expect(gesendet).toHaveLength(2);
        await fall.zweiter();
        await waitFor(() => expect(gesendet).toHaveLength(3));
      },
    );
  });

  it('gescheitert am Eintrag und dann über die Quittung gelungen: Der Grund steht nirgends mehr', async () => {
    fall.zurueckScheitert();
    await druecke('Zurücknehmen', await akte(fall.akte));
    expect(await within(await akte(fall.akte)).findByRole('alert')).toHaveTextContent(
      'Nicht zurückgenommen: Einsatz ist beendet',
    );
    await druecke('Zurücknehmen', inQuittung());
    await zurueckgenommen();
    expect(within(await akte(fall.akte)).queryByRole('alert')).toBeNull();
    // Auch nicht beim Schließen: Dann ginge in den Rahmen, was niemand lesen konnte.
    await druecke('Schließen', await akte(fall.akte));
    expect(imRahmen()).toBe('');
  });

  it('gescheitert nach dem Schließen und dann über die Quittung gelungen: auch nicht im Rahmen', async () => {
    fall.zurueckScheitert();
    const weiter = await beginZurueck('Eintrag');
    await druecke('Schließen', await akte(fall.akte));
    weiter();
    await waitFor(() => expect(imRahmen()).toContain('nicht zurückgenommen: Einsatz ist beendet'));
    await druecke('Zurücknehmen', inQuittung());
    await zurueckgenommen();
    expect(imRahmen()).toBe('');
  });

  it('auch wer die Seite verlässt und zurückkommt, wartet auf das Zurücknehmen', async () => {
    const { search } = new URL(screen.getByTestId('adresse').textContent!, 'http://x');
    act(() => geh('/weg'));
    const weiter = stop();
    await druecke('Zurücknehmen', inQuittung());
    act(() => geh(`/einsaetze/7/kraefteuebersicht${search}`));
    for (const taste of await naechste()) {
      expect(taste).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(taste);
    }
    weiter();
    await zurueckgenommen();
    for (const taste of await naechste()) expect(taste).not.toHaveAttribute('aria-disabled');
    // Was jetzt scheitert, kommt nach dem Zurücknehmen und bleibt.
    fall.scheitert();
    await fall.zweiter();
    expect(await within(await akte(fall.akte)).findByRole('alert')).toHaveTextContent(fall.grund);
  });

  it('und auf einen Schritt, der beim Verlassen noch lief', async () => {
    const { search } = new URL(screen.getByTestId('adresse').textContent!, 'http://x');
    const weiter = await beginZweiten();
    act(() => geh('/weg'));
    act(() => geh(`/einsaetze/7/kraefteuebersicht${search}`));
    for (const taste of await naechste()) {
      expect(taste).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(taste);
    }
    weiter();
    await waitFor(async () => expect((await naechste())[0]).not.toHaveAttribute('aria-disabled'));
    expect(gesendet).toHaveLength(2);
  });
});

describe('Solange „Zurücknehmen“ an einer Einheit läuft', () => {
  const beginZurueck = async () => {
    const weiter = stop();
    await druecke('Zurücknehmen', inQuittung());
    await waitFor(() => expect(gesendet).toHaveLength(2));
    return weiter;
  };

  it('nimmt eine offene Zielwahl nichts an, in der Akte und auf der Tafel, und danach wieder', async () => {
    await zweiSchritte.Verschieben.beginn();
    const wahl = await waehleZiel();
    const weiter = await beginZurueck();
    const ziele = () => [
      ziel(wahl, 'Bereitstellung'),
      ziel(wahl, 'Logistiktrupp'),
      within(spalte('Bereitstellung')).getByRole('button', { name: 'Bereitstellung' }),
      within(spalte('Neu / ohne Abschnitt')).getByRole('button', { name: 'Logistiktrupp' }),
    ];
    for (const eines of ziele()) {
      expect(eines).toHaveAttribute('aria-disabled', 'true');
      expect(eines).toHaveAccessibleDescription('Wird gespeichert');
      eines.focus();
      await userEvent.click(eines);
      expect(eines).toHaveFocus();
    }
    expect(document.querySelector('[data-ziel]')).toBeNull();
    expect(gesendet).toHaveLength(2);
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
    for (const eines of ziele()) expect(eines).not.toHaveAttribute('aria-disabled');
    expect(document.body).not.toHaveFocus();
    await userEvent.click(ziele()[2]);
    await waitFor(() =>
      expect(gesendet[2]).toEqual([
        'PATCH units/1',
        { abschnitt_id: 13, erwartet: { abschnitt_id: 10 } },
      ]),
    );
  });

  it('lässt sie sich nicht ziehen, eine andere schon', async () => {
    await zweiSchritte.Verschieben.beginn();
    await druecke('Schließen');
    const weiter = await beginZurueck();
    await ziehe('San-Zug', 'Bereitstellung');
    expect(gesendet).toHaveLength(2);
    await ziehe('Betreuungsgruppe', 'Bereitstellung');
    await waitFor(() => expect(gesendet).toHaveLength(3));
    expect(gesendet[2][0]).toBe('PATCH units/2');
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Betreuungsgruppe → Bereitstellung'));
    await ziehe('San-Zug', 'Bereitstellung');
    await waitFor(() => expect(gesendet).toHaveLength(4));
  });

  it('wartet auch „Trotzdem …“ einer offenen Frage', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuungsgruppe'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug'));
    const wahl = await waehleZiel();
    change();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    await knopf('Trotzdem nach Bereitstellung');
    lehneAb('units/1', 'Einsatz ist beendet');
    const weiter = stop();
    await druecke('Zurücknehmen');
    await waitFor(() => expect(gesendet).toHaveLength(3));
    const trotzdem = await knopf('Trotzdem nach Bereitstellung');
    expect(trotzdem).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(trotzdem);
    expect(gesendet).toHaveLength(3);
    weiter();
    await waitFor(() => expect(trotzdem).not.toHaveAttribute('aria-disabled'));
    await userEvent.click(trotzdem);
    await waitFor(() => expect(gesendet).toHaveLength(4));
  });

  it('gehen ihre Fahrzeuge und andere Einheiten weiter', async () => {
    await zweiSchritte.Verschieben.beginn();
    const weiter = await beginZurueck();
    expect(await knopf(/83-1/)).not.toHaveAttribute('aria-disabled');
    await userEvent.click(screen.getByRole('button', { name: 'Logistiktrupp' }));
    const a = await akte('Logistiktrupp');
    expect(await knopf('Verschieben', a)).not.toHaveAttribute('aria-disabled');
    expect(await knopf('Logistiktrupp entlassen', a)).not.toHaveAttribute('aria-disabled');
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
  });

  it('und an einem Fahrzeug gehen das andere und „Verschieben“ weiter', async () => {
    await zweiSchritte.Fahrzeugstatus.beginn();
    const weiter = await beginZurueck();
    expect(await knopf(/83-1/)).toHaveAttribute('aria-disabled', 'true');
    expect(await knopf(/83-2/)).not.toHaveAttribute('aria-disabled');
    expect(await knopf('Verschieben')).not.toHaveAttribute('aria-disabled');
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
  });
});

describe('Zurücknehmen an der einen Sache', () => {
  it('lässt die Ablehnung einer anderen Einheit stehen', async () => {
    await zweiSchritte.Verschieben.beginn();
    lehneAb('units/3', 'Einheit ist gesperrt');
    await userEvent.click(screen.getByRole('button', { name: 'Logistiktrupp' }));
    const weiter = stop();
    await userEvent.click(ziel(await waehleZiel('Logistiktrupp'), 'Bereitstellung'));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    // Hier läuft nur der Schritt der anderen.
    await userEvent.click(screen.getByRole('button', { name: 'San-Zug' }));
    expect(await knopf('Zurücknehmen')).not.toHaveAttribute('aria-disabled');
    weiter();
    await waitFor(() => expect(imRahmen()).toContain('Logistiktrupp: Nicht verschoben'));
    await druecke('Zurücknehmen');
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
    expect(imRahmen()).toContain('Logistiktrupp: Nicht verschoben');
    await userEvent.click(screen.getByRole('button', { name: 'Logistiktrupp' }));
    expect(await within(await akte('Logistiktrupp')).findByRole('alert')).toHaveTextContent(
      'Einheit ist gesperrt',
    );
  });

  it('lässt die Ablehnung eines anderen Fahrzeugs stehen', async () => {
    await zweiSchritte.Fahrzeugstatus.beginn();
    lehneAb('vehicles/21', 'Einsatz ist beendet');
    await druecke(/83-2/);
    await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
    await within(await akte()).findByRole('alert');
    await druecke('Zurücknehmen');
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
    expect(within(await akte()).getByRole('alert')).toHaveTextContent('Einsatz ist beendet');
  });

  it.each(['Eintrag', 'Quittung'])(
    'war beim zweiten Schritt ein anderer schneller, geht der Fokus vom Rückweg zur Frage: %s',
    async (wo) => {
      await zweiSchritte.Verschieben.beginn();
      await neuLaden();
      const wahl = await waehleZiel();
      change();
      const weiter = stop();
      await userEvent.click(ziel(wahl, 'Bereitstellung'));
      await waitFor(() => expect(gesendet).toHaveLength(2));
      (await knopf('Zurücknehmen', wo === 'Quittung' ? inQuittung() : undefined)).focus();
      weiter();
      await waitFor(async () => expect(await akte()).not.toHaveTextContent('→'));
      await waitFor(async () => expect(await knopf('So lassen')).toHaveFocus());
    },
  );
});

describe('Ein Rückweg, dessen Ergebnis nicht mehr gilt', () => {
  const ohneRueckweg = async (titel = 'San-Zug') => {
    await waitFor(() => expect(quittung()).toBeEmptyDOMElement());
    const a = await akte(titel);
    expect(a).not.toHaveTextContent('→');
    expect(within(a).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(imRahmen()).toBe('');
  };

  it('geht mit seiner Quittung, wenn jemand die Einheit weiterschiebt', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    await neuLaden();
    expect(await knopf('Zurücknehmen')).toBeVisible();
    change();
    await neuLaden();
    await ohneRueckweg();
  });

  it('auch am Fahrzeug, wenn jemand den Status weitersetzt', async () => {
    renderSeite();
    await druecke(/83-1/);
    await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
    await waitFor(() => expect(quittung()).toHaveTextContent('S2 → S3'));
    await neuLaden();
    expect(await knopf('Zurücknehmen')).toBeVisible();
    fahrzeuge = [fahrzeug(20, 'Musterstadt 83-1', 1, 4), fahrzeuge[1]];
    await neuLaden();
    await ohneRueckweg();
  });

  it('und eine andere Quittung bleibt dabei stehen', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    await userEvent.click(screen.getByRole('button', { name: 'Logistiktrupp' }));
    await userEvent.click(ziel(await waehleZiel('Logistiktrupp'), 'Bereitstellung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('Logistiktrupp → Bereitstellung'));
    change();
    await neuLaden();
    await within(spalte('Betreuung')).findByRole('button', { name: 'San-Zug' });
    await userEvent.click(screen.getByRole('button', { name: 'San-Zug' }));
    expect(await akte()).not.toHaveTextContent('→');
    expect(quittung()).toHaveTextContent('Logistiktrupp → Bereitstellung');
  });
});

describe('Ein anderer war schneller', () => {
  beforeEach(() => setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS));
  it('fragt in der Akte, wer wann was gesetzt hat, und überschreibt nur mit der zweiten Handlung', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    const frage = await within(await akte()).findByRole('alert');
    expect(frage).toHaveTextContent(/^Von Meyer um .*geändert: Nord/);
    expect(gesendet).toHaveLength(1);
    // 400 ms lang nimmt die Frage nichts an: Ein zweiter Druck auf das Ziel überschriebe sonst.
    await druecke('Trotzdem nach Bereitstellung');
    expect(gesendet).toHaveLength(1);
    await waitFor(async () => {
      await druecke('Trotzdem nach Bereitstellung');
      expect(gesendet).toHaveLength(2);
    });
    // Ersetzt wird genau der gezeigte Stand, kein dritter.
    expect(gesendet[1]).toEqual([
      'PATCH units/1',
      { abschnitt_id: 13, erwartet: { abschnitt_id: 12 } },
    ]);
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Bereitstellung'));
    expect(within(await akte()).queryByRole('alert')).toBeNull();
  });

  it('auch wenn die Änderung schon da ist und nur wartet: Geschickt wird der gesehene Platz', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    await act(() => client.invalidateQueries());
    expect(
      await within(wahl).findByRole('button', { name: '1 Änderung übernehmen' }),
    ).toBeVisible();
    expect(wahl).toHaveTextContent('Sanitätsdienst, Stärke');
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent('geändert: Nord');
    expect(gesendet).toEqual([
      ['PATCH units/1', { abschnitt_id: 13, erwartet: { abschnitt_id: 10 } }],
    ]);
  });

  it('„So lassen“ sendet nichts', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    await within(await akte()).findByRole('alert');
    await waitFor(async () => {
      const taste = within(await akte()).queryByRole('button', { name: 'So lassen' });
      if (taste) await userEvent.click(taste);
      expect(within(await akte()).queryByRole('alert')).toBeNull();
    });
    expect(gesendet).toHaveLength(1);
    expect(within(spalte('Betreuung')).getByRole('button', { name: 'San-Zug' })).toBeVisible();
  });

  it('ist die Akte schon zu, steht es im Rahmen, und „Öffnen“ führt zur Frage', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    const weiter = stop();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    await druecke('Schließen');
    weiter();
    expect(await screen.findByText(/^San-Zug nicht verschoben: Von Meyer um/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    expect(await knopf('Trotzdem nach Bereitstellung')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Öffnen' })).toBeNull();
  });

  it('mit der Tastatur steht der Fokus erst auf „So lassen“, danach auf „Verschieben“', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    ziel(wahl, 'Bereitstellung').focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => expect(await knopf('So lassen')).toHaveFocus());
    await waitFor(async () => {
      await userEvent.keyboard('{Enter}');
      expect(within(await akte()).queryByRole('alert')).toBeNull();
    });
    expect(await knopf('Verschieben')).toHaveFocus();
    expect(gesendet).toHaveLength(1);
  });

  it('wer die Seite verlassen hat, erfährt es im Rahmen', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    const weiter = stop();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    act(() => geh('/weg'));
    expect(await screen.findByText('woanders')).toBeVisible();
    weiter();
    await waitFor(() => expect(imRahmen()).toContain('San-Zug nicht verschoben: Von Meyer um'));
  });

  it('die Frage zu einer Einheit bleibt, wenn jemand eine andere verschiebt', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    await within(await akte()).findByRole('alert');
    // Kurz nach dem Ziel öffnet die Tafel nichts.
    const open = (name: string, id: number) =>
      waitFor(async () => {
        await userEvent.click(screen.getByRole('button', { name }));
        expect(screen.getByTestId('adresse')).toHaveTextContent(`einheit=${id}`);
      });
    await open('Logistiktrupp', 3);
    await userEvent.click(ziel(await waehleZiel('Logistiktrupp'), 'Bereitstellung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('Logistiktrupp → Bereitstellung'));
    await open('San-Zug', 1);
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent('geändert: Nord');
  });

  it('auch an einer Einheit, die inzwischen aufgelöst ist, steht der Grund', async () => {
    server.use(
      http.patch(`${API}/units/1`, () => {
        aufgeloeste = [einheiten[0]];
        einheiten = einheiten.filter((e) => e.id !== 1);
        return HttpResponse.json({ error: 'Einheit ist aufgelöst' }, { status: 409 });
      }),
    );
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(async () => expect(await akte()).toHaveTextContent('aufgelöst'));
    expect(within(await akte()).getByRole('alert')).toHaveTextContent('Einheit ist aufgelöst');
  });

  it('scheitert „Zurücknehmen“ erst nach dem Schließen, steht es im Rahmen', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    change();
    const weiter = stop();
    await druecke('Zurücknehmen');
    await waitFor(() => expect(gesendet).toHaveLength(2));
    await druecke('Schließen');
    weiter();
    await waitFor(() =>
      expect(imRahmen()).toContain('San-Zug → Betreuung nicht zurückgenommen: inzwischen geändert'),
    );
  });

  it('eine Ablehnung des Servers steht in der Akte, und die Einheit steht wieder, wo sie war', async () => {
    server.use(
      http.patch(`${API}/units/1`, () =>
        HttpResponse.json({ error: 'Abschnitt ist aufgelöst' }, { status: 422 }),
      ),
    );
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent(
      'Nicht verschoben: Abschnitt ist aufgelöst',
    );
    expect(within(spalte('Sanitätsdienst')).getByRole('button', { name: 'San-Zug' })).toBeVisible();
  });
});

describe('Während jemand ein Ziel sucht', () => {
  it('warten fremde Änderungen, und die Akte lässt sie übernehmen', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    einheiten = [...einheiten, einheit(9, 'Tauchergruppe', 13)];
    await act(() => client.invalidateQueries());
    const uebernehmen = await within(wahl).findByRole('button', { name: '1 Änderung übernehmen' });
    expect(screen.queryByRole('button', { name: 'Tauchergruppe' })).toBeNull();
    await userEvent.click(uebernehmen);
    expect(await screen.findByRole('button', { name: 'Tauchergruppe' })).toBeVisible();
    expect(wahl).toHaveAccessibleName('San-Zug verschieben');
  });

  it('ohne Netz ist Verschieben, Status und Entlassen gesperrt und nennt den Grund', async () => {
    renderSeite();
    await akte();
    await waitFor(async () => expect(await knopf(/83-1/)).toBeVisible());
    act(() => setzeOnline(false));
    for (const name of ['Verschieben', 'San-Zug entlassen', /83-1/])
      expect(await knopf(name)).toHaveAccessibleDescription(/Verbindung/);
    await druecke('Verschieben');
    expect(await akte()).toBeVisible();
  });

  it('wer die Einheiten nicht ändern darf, sieht weder Verschieben noch Entlassen', async () => {
    einsatz = { ...EINSATZ, meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') };
    renderSeite();
    expect(await akte()).toHaveTextContent('83-1');
    expect(within(await akte()).queryByRole('button', { name: 'Verschieben' })).toBeNull();
    expect(within(await akte()).queryByRole('button', { name: /entlassen/ })).toBeNull();
    expect(within(await akte()).queryByRole('button', { name: /83-1/ })).toBeNull();
  });
});

describe('Der Stand', () => {
  const setze = async (fahrzeugName: RegExp, text: string) => {
    await druecke(fahrzeugName);
    await waitFor(async () => {
      await userEvent.click(within(await akte()).getByRole('radio', { name: text }));
      expect(gesendet.length + (halt ? 1 : 0)).toBeGreaterThan(0);
    });
  };

  it('eines Fahrzeugs gilt mit dem Antippen, schickt den gesehenen Wert und steht als Rückweg da', async () => {
    renderSeite();
    await druecke(/83-1/);
    expect(ziel(await akte(), 'S2 Frei auf Wache')).toBeChecked();
    await userEvent.keyboard('{Escape}');
    await setze(/83-1/, 'S3 Auf Anfahrt');
    await waitFor(() => expect(quittung()).toHaveTextContent('Musterstadt 83-1: S2 → S3'));
    expect(gesendet).toEqual([['PATCH vehicles/20', { status_id: 3, erwartet: { status_id: 2 } }]]);
    // Kein Toast der alten Seiten.
    expect(document.querySelector('.ant-message')).toBeNull();
    expect(await knopf(/83-1 S3 Auf Anfahrt/)).toBeVisible();
    await druecke('Zurücknehmen', await akte());
    expect(await knopf(/83-1 S2 Frei auf Wache/)).toBeVisible();
    expect(gesendet[1][0]).toBe('POST vehicles/20/status/undo');
  });

  it('zeigt bei einem fremden Wechsel, was jetzt gilt, und überschreibt erst mit dem zweiten Antippen', async () => {
    renderSeite();
    await druecke(/83-1/);
    fahrzeuge = [
      { ...fahrzeug(20, 'Musterstadt 83-1', 1, 4), status_seit: '2026-01-01 14:12:00' },
      fahrzeuge[1],
    ];
    await waitFor(async () => {
      await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
      expect(gesendet).toHaveLength(1);
    });
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent(
      /^Um .* geändert: S4 Am Einsatzort$/,
    );
    await waitFor(async () => {
      const radio = within(await akte()).queryByRole('radio', { name: 'S3 Auf Anfahrt' });
      if (radio) await userEvent.click(radio);
      expect(gesendet).toHaveLength(2);
    });
    expect(gesendet[1][1]).toEqual({ status_id: 3, erwartet: { status_id: 4 } });
  });

  it('ein zweiter Druck sendet nicht noch einmal, auch nicht bei wartender Antwort', async () => {
    renderSeite();
    await druecke(/83-1/);
    const weiter = stop();
    await waitFor(async () => {
      await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
      expect(gesendet).toHaveLength(1);
    });
    await userEvent.click(ziel(await akte(), 'S4 Am Einsatzort'));
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('S2 → S3'));
    expect(gesendet).toHaveLength(1);
  });

  it('eine Ablehnung nach dem Schließen steht im Rahmen und führt zurück', async () => {
    server.use(
      http.patch(`${API}/vehicles/20`, async ({ request }) => {
        await note(request);
        return HttpResponse.json({ error: 'Einsatz ist beendet' }, { status: 422 });
      }),
    );
    renderSeite();
    await druecke(/83-1/);
    const weiter = stop();
    await waitFor(async () => {
      await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
      expect(gesendet).toHaveLength(1);
    });
    await druecke('Schließen');
    weiter();
    expect(await screen.findByText('San-Zug, Musterstadt 83-1: Einsatz ist beendet')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent('Einsatz ist beendet');
  });

  it('ist bei einem Fahrzeug außer Dienst gesperrt, das andere geht', async () => {
    fahrzeuge = [{ ...fahrzeuge[0], ausser_dienst: true }, fahrzeuge[1]];
    renderSeite();
    await waitFor(async () =>
      expect(await knopf(/83-1/)).toHaveAccessibleDescription('außer Dienst'),
    );
    await druecke(/83-1/);
    expect(within(await akte()).queryByRole('radio')).toBeNull();
    expect(await knopf(/83-2/)).not.toHaveAttribute('aria-disabled');
  });

  it('gehört der Einheit nur ohne Fahrzeuge', async () => {
    einheiten = einheiten.map((e) =>
      e.id === 1
        ? ({
            ...e,
            status: { kategorie: 'gebunden', quelle: 'gemischt', verteilung: [] },
            fahrzeug_mitglieder: [{ ef_id: 20, funkrufname: 'Musterstadt 83-1' }],
          } as unknown as Einheit)
        : e,
    );
    renderSeite('?einheit=3');
    await druecke(/^Stand/, await akte('Logistiktrupp'));
    await waitFor(async () => {
      await userEvent.click(ziel(await akte('Logistiktrupp'), 'S2 Frei auf Wache'));
      expect(gesendet).toEqual([
        ['PUT units/3/status', { status_id: 2, erwartet: { status_id: null } }],
      ]);
    });
    await waitFor(() => expect(quittung()).toHaveTextContent('Logistiktrupp: — → S2'));
    await userEvent.click(screen.getByRole('button', { name: 'San-Zug' }));
    expect(within(await akte()).queryByRole('button', { name: /^Stand/ })).toBeNull();
  });

  it('einer Einheit fragt bei einem fremden Wechsel wie der eines Fahrzeugs', async () => {
    einheiten = einheiten.map((e) => (e.id === 3 ? mitStand(e, 2) : e));
    renderSeite('?einheit=3');
    await druecke(/^Stand/, await akte('Logistiktrupp'));
    einheiten = einheiten.map((e) => (e.id === 3 ? mitStand(e, 4) : e));
    await userEvent.click(ziel(await akte('Logistiktrupp'), 'S3 Auf Anfahrt'));
    expect(await within(await akte('Logistiktrupp')).findByRole('alert')).toHaveTextContent(
      /^Um .* geändert: S4 Am Einsatzort$/,
    );
    await userEvent.click(ziel(await akte('Logistiktrupp'), 'S3 Auf Anfahrt'));
    await waitFor(() => expect(quittung()).toHaveTextContent('Logistiktrupp: S4 → S3'));
    expect(gesendet.map(([, body]) => body)).toEqual([
      { status_id: 3, erwartet: { status_id: 2 } },
      { status_id: 3, erwartet: { status_id: 4 } },
    ]);
  });

  it('einer Einheit fragt nicht, wenn der andere dasselbe gesetzt hat', async () => {
    einheiten = einheiten.map((e) => (e.id === 3 ? mitStand(e, 2) : e));
    renderSeite('?einheit=3');
    await druecke(/^Stand/, await akte('Logistiktrupp'));
    einheiten = einheiten.map((e) => (e.id === 3 ? mitStand(e, 3) : e));
    await userEvent.click(ziel(await akte('Logistiktrupp'), 'S3 Auf Anfahrt'));
    expect(await knopf(/^Stand S3 Auf Anfahrt/, await akte('Logistiktrupp'))).toBeVisible();
    expect(within(await akte('Logistiktrupp')).queryByRole('alert')).toBeNull();
    expect(gesendet).toHaveLength(1);
  });

  it('mit der Tastatur zurückgenommen, steht der Fokus wieder am Fahrzeug', async () => {
    renderSeite();
    await druecke(/83-1/);
    await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
    (await knopf('Zurücknehmen')).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => expect(await knopf(/83-1 S2 Frei auf Wache/)).toHaveFocus());
  });

  it('eine Ablehnung am einen Fahrzeug bleibt stehen, wenn es am anderen gelingt', async () => {
    let lehneAb!: () => void;
    const gehalten = new Promise<void>((r) => (lehneAb = r));
    server.use(
      http.patch(`${API}/vehicles/20`, async () => {
        await gehalten;
        return HttpResponse.json({ error: 'Einsatz ist beendet' }, { status: 422 });
      }),
    );
    renderSeite();
    await druecke(/83-1/);
    await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
    await druecke(/83-2/);
    const weiter = stop();
    const zweites = within(await akte()).getByRole('radiogroup', { name: /83-2/ });
    await userEvent.click(ziel(zweites, 'S3 Auf Anfahrt'));
    await druecke('Schließen');
    lehneAb();
    await waitFor(() => expect(imRahmen()).toContain('83-1: Einsatz ist beendet'));
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('83-2: S4 → S3'));
    expect(imRahmen()).toContain('83-1: Einsatz ist beendet');
  });
});

describe('Zwei Ablehnungen einer Einheit', () => {
  it('„Öffnen“ räumt nur die gezeigte, die andere rückt nach', async () => {
    lehneAb('vehicles/20', 'Einsatz ist beendet');
    lehneAb('vehicles/21', 'Einsatz ist beendet');
    renderSeite();
    const weiter = stop();
    for (const name of [/83-1/, /83-2/]) {
      await druecke(name);
      const wahl = within(await akte()).getByRole('radiogroup', { name });
      await userEvent.click(ziel(wahl, 'S3 Auf Anfahrt'));
    }
    await waitFor(() => expect(gesendet).toHaveLength(2));
    act(() => geh('/weg'));
    weiter();
    await waitFor(() => expect(imRahmen()).toContain('83-2: Einsatz ist beendet'));
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    await akte();
    await waitFor(() => expect(imRahmen()).toContain('83-1: Einsatz ist beendet'));
    // Die Akte steht schon da: Auch dann tut die Taste etwas.
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    await waitFor(() => expect(imRahmen()).toBe(''));
  });

  it('was die Akte selbst zeigt, steht nicht auch noch im Rahmen', async () => {
    lehneAb('vehicles/20', 'Einsatz ist beendet');
    renderSeite();
    const wahl = await waehleZiel();
    change();
    const verschieben = stop();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    const status = stop();
    await druecke(/83-1/);
    await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    await druecke('Schließen');
    verschieben();
    await waitFor(() => expect(imRahmen()).toContain('San-Zug nicht verschoben'));
    status();
    await waitFor(() => expect(imRahmen()).toContain('83-1: Einsatz ist beendet'));
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    expect(await knopf('Trotzdem nach Bereitstellung')).toBeVisible();
    await waitFor(() => expect(imRahmen()).toBe(''));
  });
});

describe('Eine Einheit entlassen', () => {
  beforeEach(() => setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS));
  let folge: object;
  beforeEach(() => {
    folge = {
      einheiten: [
        { id: 1, name: 'San-Zug' },
        { id: 4, name: 'Trupp Süd' },
      ],
      personal: [1, 2],
      fahrzeuge: [{ id: 20, funkrufname: 'Musterstadt 83-1' }],
      material: [],
    };
    server.use(
      http.get(`${API}/units/1/stand-down`, () => HttpResponse.json(folge)),
      http.post(`${API}/units/1/stand-down`, async ({ request }) => {
        const { expected } = await note(request);
        if (expected.personal.length !== 2 || (folge as { neu?: true }).neu) return veraltet();
        aufgeloeste = [einheiten[0]];
        einheiten = einheiten.filter((e) => e.id !== 1 && e.id !== 4);
        return HttpResponse.json({ ruecknahme_bis: '2026-01-01 00:00:00' });
      }),
      http.post(`${API}/units/1/stand-down/undo`, async ({ request }) => {
        await note(request);
        einheiten = [...aufgeloeste, ...einheiten];
        aufgeloeste = [];
        return HttpResponse.json({ ausgelassen: [{ bezeichnung: 'Person 2', grund: 'verplant' }] });
      }),
    );
  });

  it('nennt die Folge, braucht die zweite Handlung und lässt sich zurücknehmen', async () => {
    renderSeite();
    await druecke('San-Zug entlassen');
    const a = await akte();
    await waitFor(() =>
      expect(within(a).getByRole('alert')).toHaveTextContent(
        'San-Zug entlassen? 2 Personen und 83-1 verlassen den Einsatz. «Trupp Süd» wird mit aufgelöst.',
      ),
    );
    // Sofort nach der Folge nimmt die Taste nichts an.
    await userEvent.click(within(a).getByRole('button', { name: 'San-Zug entlassen' }));
    expect(gesendet).toEqual([]);
    await waitFor(async () => {
      await userEvent.click(within(a).getByRole('button', { name: 'San-Zug entlassen' }));
      expect(gesendet).toHaveLength(1);
    });
    expect(gesendet[0]).toEqual([
      'POST units/1/stand-down',
      { expected: { personal: [1, 2], vehicles: [20], material: [], units: [1, 4] } },
    ]);
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug entlassen'));
    await waitFor(async () => expect(await akte()).toHaveTextContent('aufgelöst'));
    await druecke('Zurücknehmen', await akte());
    await waitFor(() =>
      expect(quittung()).toHaveTextContent('San-Zug wieder im Einsatz, ohne Person 2 (verplant)'),
    );
    expect(await within(spalte('Sanitätsdienst')).findByRole('button', { name: 'San-Zug' }));
  });

  /** Entlässt San-Zug aus der offenen Akte. */
  const dismiss = async () => {
    await druecke('San-Zug entlassen');
    const a = await akte();
    await within(a).findByText(/2 Personen/);
    const vorher = gesendet.length;
    await waitFor(async () => {
      const [taste] = within(a).queryAllByRole('button', { name: 'San-Zug entlassen' });
      if (taste) await userEvent.click(taste);
      expect(gesendet).toHaveLength(vorher + 1);
    });
  };
  const moveAb = async (pfad: string) => {
    lehneAb(pfad, 'Abschnitt ist aufgelöst');
    await userEvent.click(ziel(await waehleZiel(), 'Bereitstellung'));
    await within(await akte()).findByRole('alert');
  };

  it('danach steht keine Ablehnung des Verschiebens und des Status mehr da', async () => {
    renderSeite();
    lehneAb('vehicles/20', 'Einsatz ist beendet');
    await moveAb('units/1');
    await druecke(/83-1/);
    await waitFor(async () => {
      await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
      expect(await akte()).toHaveTextContent('Einsatz ist beendet');
    });
    await dismiss();
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug entlassen'));
    await waitFor(async () => expect(await akte()).toHaveTextContent('aufgelöst'));
    expect(within(await akte()).queryByRole('alert')).toBeNull();
    await druecke('Schließen');
    expect(imRahmen()).toBe('');
  });

  it('danach steht auch keine Konfliktfrage mehr da', async () => {
    renderSeite();
    const wahl = await waehleZiel();
    change();
    await userEvent.click(ziel(wahl, 'Bereitstellung'));
    await knopf('Trotzdem nach Bereitstellung');
    await dismiss();
    await waitFor(async () => expect(await akte()).toHaveTextContent('San-Zug entlassen'));
    expect(await akte()).not.toHaveTextContent('Von Meyer');
  });

  it('danach steht auch im Rahmen nur noch, was andere Einheiten betrifft', async () => {
    renderSeite();
    // Beide scheitern erst, wenn niemand mehr ihre Akte sieht.
    lehneAb('units/3', 'Einheit ist gesperrt');
    lehneAb('units/1', 'Abschnitt ist aufgelöst');
    lehneAb('vehicles/20', 'Einsatz ist beendet');
    const weiter = stop();
    await userEvent.click(ziel(await waehleZiel(), 'Bereitstellung'));
    await druecke(/83-1/);
    await waitFor(async () => {
      await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
      expect(gesendet).toHaveLength(2);
    });
    act(() => geh('/einsaetze/7/kraefteuebersicht?einheit=3'));
    await userEvent.click(ziel(await waehleZiel('Logistiktrupp'), 'Bereitstellung'));
    await waitFor(() => expect(gesendet).toHaveLength(3));
    act(() => geh('/weg'));
    weiter();
    await waitFor(() => expect(imRahmen()).not.toBe(''));
    // Entlassen auf der alten Seite: Sie nennt die Einheit beim Zurückkommen.
    act(() =>
      gehMit('/einsaetze/7/kraefteuebersicht', { einheitEntlassen: { eid: 1, name: 'San-Zug' } }),
    );
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug entlassen'));
    expect(imRahmen()).toContain('Logistiktrupp: Nicht verschoben');
    await userEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(imRahmen()).toBe('');
  });

  it('solange es läuft, ist „Zurücknehmen“ des Verschiebens gesperrt', async () => {
    renderSeite();
    await userEvent.click(ziel(await waehleZiel(), 'Betreuung'));
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug → Betreuung'));
    const weiter = stop();
    await dismiss();
    for (const taste of await rueckwege('San-Zug')) {
      expect(taste).toHaveAccessibleDescription('Wird gespeichert');
      await userEvent.click(taste);
    }
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug entlassen'));
    expect(gesendet).toHaveLength(2);
    expect(await knopf('Zurücknehmen', inQuittung())).not.toHaveAttribute('aria-disabled');
  });

  it('solange es läuft, warten Verschieben und Status; scheitert es, gehen sie wieder', async () => {
    renderSeite();
    server.use(
      http.post(
        `${API}/units/1/stand-down`,
        async ({ request }) => {
          await note(request);
          return HttpResponse.json({ error: 'Einsatz ist beendet' }, { status: 422 });
        },
        { once: true },
      ),
    );
    const weiter = stop();
    await dismiss();
    const tasten = [await knopf('Verschieben'), await knopf(/83-1/), await knopf(/83-2/)];
    for (const taste of tasten) {
      expect(taste).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(taste);
    }
    expect(screen.queryByRole('radio')).toBeNull();
    weiter();
    await waitFor(() => expect(tasten[0]).not.toHaveAttribute('aria-disabled'));
    for (const taste of tasten) expect(taste).not.toHaveAttribute('aria-disabled');
    expect(gesendet).toHaveLength(1);
  });

  it('wartet auf einen Schritt an einem Fahrzeug der Einheit, der noch läuft', async () => {
    renderSeite();
    const weiter = stop();
    await druecke(/83-1/);
    await waitFor(async () => {
      await userEvent.click(ziel(await akte(), 'S3 Auf Anfahrt'));
      expect(gesendet).toHaveLength(1);
    });
    expect(await knopf('San-Zug entlassen')).toHaveAttribute('aria-disabled', 'true');
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('S2 → S3'));
    expect(await knopf('San-Zug entlassen')).not.toHaveAttribute('aria-disabled');
  });

  it('„Behalten“ sendet nichts', async () => {
    renderSeite();
    await druecke('San-Zug entlassen');
    await waitFor(async () => {
      const taste = within(await akte()).queryByRole('button', { name: /Behalten/ });
      if (taste) await userEvent.click(taste);
      expect(within(await akte()).queryByRole('alert')).toBeNull();
    });
    expect(gesendet).toEqual([]);
  });

  it('hat sich die Einheit geändert, ist niemand entlassen, und die neue Folge steht da', async () => {
    renderSeite();
    await druecke('San-Zug entlassen');
    const a = await akte();
    await within(a).findByText(/2 Personen/);
    folge = { ...folge, personal: [1, 2, 3], neu: true };
    await waitFor(async () => {
      await userEvent.click(within(a).getByRole('button', { name: 'San-Zug entlassen' }));
      expect(gesendet).toHaveLength(1);
    });
    expect(await within(a).findByText(/3 Personen/)).toBeVisible();
    expect(a).toHaveTextContent('Inzwischen geändert, nichts entlassen.');
    expect(screen.getByRole('button', { name: 'San-Zug' })).toBeVisible();
  });

  it('erst nach dem Schließen abgelehnt, steht es im Rahmen', async () => {
    renderSeite();
    await druecke('San-Zug entlassen');
    const a = await akte();
    await within(a).findByText(/2 Personen/);
    folge = { ...folge, neu: true };
    const weiter = stop();
    await waitFor(async () => {
      await userEvent.click(within(a).getByRole('button', { name: 'San-Zug entlassen' }));
      expect(gesendet).toHaveLength(1);
    });
    await druecke('Schließen');
    weiter();
    await waitFor(() =>
      expect(imRahmen()).toContain('San-Zug nicht entlassen: inzwischen geändert'),
    );
    expect(quittung()).toBeEmptyDOMElement();
  });

  it('hält der Zeiger dabei die Tafel an, bleibt der Rückweg auch neben der nächsten Akte', async () => {
    renderSeite();
    await druecke('San-Zug entlassen');
    const a = await akte();
    await within(a).findByText(/2 Personen/);
    const weiter = stop();
    await waitFor(async () => {
      await userEvent.click(within(a).getByRole('button', { name: 'San-Zug entlassen' }));
      expect(gesendet).toHaveLength(1);
    });
    await userEvent.hover(screen.getByRole('button', { name: 'Logistiktrupp' }));
    weiter();
    await waitFor(async () => expect(await akte()).toHaveTextContent('aufgelöst'));
    expect(quittung()).toHaveTextContent('San-Zug entlassen');
    await userEvent.click(screen.getByRole('button', { name: 'Logistiktrupp' }));
    await akte('Logistiktrupp');
    expect(quittung()).toHaveTextContent('San-Zug entlassen');
    act(() => geh('/einsaetze/7/kraefteuebersicht?einheit=1'));
    await druecke('Zurücknehmen');
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug wieder im Einsatz'));
  });

  it('nimmt ein anderer es zurück, geht auch hier der Rückweg', async () => {
    renderSeite();
    await druecke('San-Zug entlassen');
    const a = await akte();
    await within(a).findByText(/2 Personen/);
    await waitFor(async () => {
      await userEvent.click(within(a).getByRole('button', { name: 'San-Zug entlassen' }));
      expect(gesendet).toHaveLength(1);
    });
    await waitFor(async () => expect(await akte()).toHaveTextContent('aufgelöst'));
    expect(await knopf('Zurücknehmen')).toBeVisible();
    einheiten = [...aufgeloeste, ...einheiten];
    aufgeloeste = [];
    await neuLaden();
    await waitFor(() => expect(quittung()).toBeEmptyDOMElement());
    expect(await akte()).not.toHaveTextContent('Zurücknehmen');
  });
});
