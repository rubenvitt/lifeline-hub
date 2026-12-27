import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { use } from 'react';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { erzeugeQueryClient } from '../../api/queryClient';
import { server } from '../../test/server';
import {
  akte,
  API,
  bucheBewegung,
  clearStand,
  druecke,
  imRahmen,
  klappe,
  knopf,
  ladeNichts,
  neuLaden,
  posten,
  quittung,
  renderSeite as renderMitClient,
  resetStand,
  setzeLokal,
  spalte,
  stand,
  stop,
  verliereAntwort,
} from './akteUmgebung';
import { EINSATZ } from './kraefteFixture';

/*
 * Was von den eigenen Schritten an den Kräften den Wechsel der Seite übersteht: Der Rahmen hält es, je
 * Einsatz und Person. Es gilt auch, wenn die Antwort erst danach kommt oder ausbleibt.
 */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

/** Wer angemeldet ist, wenn es nicht die Person vom Anfang ist. */
const andere = vi.hoisted(() => ({ id: undefined as number | undefined }));
vi.mock('../../auth/AuthContext', async (importActual) => {
  const echt = await importActual<typeof import('../../auth/AuthContext')>();
  return {
    ...echt,
    useAuth: () => {
      const wert = echt.useAuth();
      return andere.id === undefined || !wert.benutzer
        ? wert
        : { ...wert, benutzer: { ...wert.benutzer, id: andere.id } };
    },
  };
});

beforeEach(() => {
  localStorage.clear();
  andere.id = undefined;
  resetStand();
  stand.material = [posten(41, 'Wolldecke', { art: 'verbrauchsgut', menge: 100, einheit_id: 1 })];
});
afterEach(clearStand);

/** Wie in der App bleibt der Stand einer verlassenen Seite liegen; sonst räumen Tests ihn sofort. */
const renderSeite = () =>
  renderMitClient(undefined, erzeugeQueryClient({ queries: { retry: false } }));
const NIE = () => new Promise<never>(() => {});
const verlasse = () => act(async () => stand.geh('/weg'));
/** Zurück auf die Seite: mit offener Akte, oder erst auf die Tafel und von dort in die Akte. */
const kehreZurueck = async (akteOffen = true, einsatzId = 7) => {
  await act(async () =>
    stand.geh(`/einsaetze/${einsatzId}/kraefteuebersicht${akteOffen ? '?einheit=1' : ''}`),
  );
  if (!akteOffen) await userEvent.click(await screen.findByRole('button', { name: 'San-Zug' }));
  return akte();
};
const kennungen = () =>
  stand.gesendet
    .filter(([w]) => w.endsWith('/movements'))
    .map(([, body]) => (body as { client_id: string }).client_id);
const ausgegeben = () => stand.material[0].ausgegeben;
const zeile = (a: HTMLElement) => a.querySelector('[data-angabe="Wolldecke ausgeben"]');
const oeffneFeld = async (a: HTMLElement) => {
  await klappe('Material', a);
  await druecke(/^Wolldecke ausgeben/, a);
};
const gibAus = async (a: HTMLElement) => {
  await oeffneFeld(a);
  await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
  await druecke('Übernehmen', a);
};
const inQuittung = () => quittung().parentElement!;
const NICHT_DOPPELT = 'Dieselbe Menge noch einmal übernehmen bucht nicht doppelt.';

describe.each([
  ['kommt die Antwort nie an, bevor jemand die Seite verlässt', true],
  ['bleibt die Antwort erst aus, wenn die Seite schon verlassen ist', false],
])('Eine Ausgabe: %s', (_, isVorher) => {
  describe.each([
    ['mit offener Akte zurück', true],
    ['über die Tafel zurück', false],
  ])('%s', (_, akteOffen) => {
    /** 20 gebucht, die Antwort ging verloren, die Seite ist verlassen. */
    const verliereUndGeh = async (tuDavor?: () => void) => {
      renderSeite();
      const a = await akte();
      await klappe('Material', a);
      tuDavor?.();
      verliereAntwort('material/41/movements', 'post', (body) => bucheBewegung(41, body));
      const weiter = isVorher ? () => {} : stop();
      await gibAus(a);
      if (isVorher) await waitFor(() => expect(zeile(a)).toHaveTextContent('ungewiss'));
      else await waitFor(() => expect(kennungen()).toHaveLength(1));
      await verlasse();
      weiter();
      if (!isVorher)
        await waitFor(() => expect(imRahmen()).toContain('Ausgabe von 20 ungewiss: Keine Antwort'));
    };

    it('bucht dieselbe Menge nicht doppelt, solange nichts neu geladen ist', async () => {
      await verliereUndGeh(() => server.use(http.get(`${API}/material`, NIE)));
      const a = await kehreZurueck(akteOffen);
      await oeffneFeld(a);
      expect(zeile(a)).toHaveTextContent(`Ausgabe von 20 ungewiss. ${NICHT_DOPPELT}`);
      await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
      await druecke('Übernehmen', a);
      await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
      expect(kennungen()[1]).toBe(kennungen()[0]);
      expect(ausgegeben()).toBe(20);
    });

    it('nennt danach, was ungewiss ist, und erst wer es liest, bucht eine neue', async () => {
      await verliereUndGeh();
      const a = await kehreZurueck(akteOffen);
      await klappe('Material', a);
      await waitFor(() =>
        expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss, inzwischen 20 ausgegeben'),
      );
      await druecke(/^Wolldecke ausgeben/, a);
      expect(zeile(a)).toHaveTextContent('Übernehmen bucht eine neue Ausgabe.');
      expect(kennungen()).toHaveLength(1);
    });
  });
});

it('Ein Abruf von vor dem Scheitern zählt auch dann nicht als neu geladen, wenn er erst danach kommt', async () => {
  renderSeite();
  const a = await akte();
  await klappe('Material', a);
  // Ein Abruf hängt schon, bevor gebucht ist: Er bringt den Stand davor.
  const davor = stand.material;
  let kommt!: () => void;
  const haengt = new Promise<void>((r) => (kommt = r));
  server.use(
    http.get(`${API}/material`, async () => {
      await haengt;
      return HttpResponse.json(davor);
    }),
  );
  act(() => void stand.client.invalidateQueries());
  verliereAntwort('material/41/movements', 'post', (body) => bucheBewegung(41, body));
  const weiter = stop();
  await gibAus(a);
  await waitFor(() => expect(kennungen()).toHaveLength(1));
  await verlasse();
  weiter();
  await waitFor(() => expect(imRahmen()).toContain('Ausgabe von 20 ungewiss'));
  await act(async () => {
    kommt();
    await new Promise((r) => setTimeout(r, 50));
  });
  server.use(http.get(`${API}/material`, NIE));
  const b = await kehreZurueck();
  await oeffneFeld(b);
  expect(zeile(b)).toHaveTextContent(`Ausgabe von 20 ungewiss. ${NICHT_DOPPELT}`);
});

describe('Ist der Wechsel bestellt, die neue Seite aber noch nicht da', () => {
  /** Die neue Seite lädt, bis der Test es sagt; so lange bleibt die alte im Bild. */
  const renderMitHalt = () => {
    let kommt!: () => void;
    const da = new Promise<void>((ja) => (kommt = ja));
    const Zielseite = () => {
      if (useLocation().pathname === '/weg') use(da);
      return null;
    };
    renderMitClient(undefined, erzeugeQueryClient({ queries: { retry: false } }), <Zielseite />);
    return () => act(async () => kommt());
  };
  /** Verstellt die Uhr der Lesezeit, ohne zu warten. */
  const stelleUhr = () => {
    const start = performance.now();
    let vergangen = 0;
    const uhr = vi.spyOn(performance, 'now').mockImplementation(() => start + vergangen);
    onTestFinished(() => uhr.mockRestore());
    return (ms: number) => (vergangen += ms);
  };

  it('ist in der alten Akte nichts mehr gelesen: Die Meldung steht danach im Rahmen', async () => {
    const zeichne = renderMitHalt();
    const a = await akte();
    verliereAntwort('material/41/movements', 'post');
    const weiter = stop();
    await gibAus(a);
    await waitFor(() => expect(kennungen()).toHaveLength(1));
    await verlasse();
    expect(a).toBeVisible();
    const vergehe = stelleUhr();
    weiter();
    await waitFor(() => expect(zeile(a)).toHaveTextContent('ungewiss'));
    vergehe(5_000);
    await zeichne();
    await screen.findByText('woanders');
    expect(imRahmen()).toContain('Ausgabe von 20 ungewiss: Keine Antwort');
  });

  it('bleibt gelesen, was davor lange genug dastand', async () => {
    const zeichne = renderMitHalt();
    const a = await akte();
    verliereAntwort('material/41/movements', 'post');
    const vergehe = stelleUhr();
    await gibAus(a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('ungewiss'));
    vergehe(1_500);
    await verlasse();
    vergehe(5_000);
    await zeichne();
    await screen.findByText('woanders');
    expect(imRahmen()).toBe('');
  });
});

it('Setzt danach ein eigener Schritt das Material am Gerät, ist damit nichts neu geladen', async () => {
  renderSeite();
  const a = await akte();
  verliereAntwort('material/41/movements', 'post', (body) => bucheBewegung(41, body));
  await oeffneFeld(a);
  ladeNichts();
  await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
  await druecke('Übernehmen', a);
  await waitFor(() => expect(zeile(a)).toHaveTextContent('ungewiss'));
  await setzeLokal();
  expect(zeile(a)).toHaveTextContent(`Ausgabe von 20 ungewiss. ${NICHT_DOPPELT}`);
});

it('Gelingt die Ausgabe erst nach dem Verlassen, steht ihr Rückweg danach an der Einheit', async () => {
  renderSeite();
  const weiter = stop();
  await gibAus(await akte());
  await waitFor(() => expect(kennungen()).toHaveLength(1));
  await verlasse();
  weiter();
  await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
  const a = await kehreZurueck();
  await waitFor(() => expect(a).toHaveTextContent('20 Wolldecke ausgegeben'));
  expect(a).not.toHaveTextContent('ungewiss');
  await druecke('Zurücknehmen', a);
  await waitFor(() => expect(ausgegeben()).toBe(0));
});

describe('Ein Zurücknehmen einer Ausgabe ohne Antwort', () => {
  const UNGEWISS = '20 Wolldecke ausgegeben. Ungewiss, ob zurückgenommen: Keine Antwort';
  it.each([
    ['am Eintrag gedrückt, dann verlassen', true],
    ['auf einer anderen Seite in der Quittung gedrückt', false],
  ])('steht noch da: %s', async (_, amEintrag) => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
    await waitFor(() => expect(stand.client.isFetching()).toBe(0));
    if (!amEintrag) await verlasse();
    verliereAntwort('material/41/movements', 'post', (body) => bucheBewegung(41, body));
    await druecke('Zurücknehmen', amEintrag ? a : inQuittung());
    await waitFor(() => expect(document.body).toHaveTextContent('Ungewiss, ob zurückgenommen'));
    if (amEintrag) await verlasse();
    const b = await kehreZurueck();
    // Es ist nichts mehr ausgegeben: Der Rückweg geht, der Hinweis bleibt, bis ihn jemand schließt.
    await waitFor(() => expect(b).toHaveTextContent(UNGEWISS));
    await druecke('Hinweis schließen', b);
    expect(b).not.toHaveTextContent('Ungewiss');
    expect(document.body).not.toHaveFocus();
    await verlasse();
    expect(await kehreZurueck()).not.toHaveTextContent('Ungewiss');
  });

  it('kam es nie an, bleibt daneben „Zurücknehmen“ mit derselben Kennung', async () => {
    renderSeite();
    await gibAus(await akte());
    await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
    await verlasse();
    verliereAntwort('material/41/movements', 'post');
    await druecke('Zurücknehmen', inQuittung());
    await waitFor(() => expect(kennungen()).toHaveLength(2));
    const a = await kehreZurueck();
    await waitFor(() => expect(a).toHaveTextContent('Ungewiss, ob zurückgenommen: Keine Antwort'));
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(ausgegeben()).toBe(0));
    expect(kennungen()[2]).toBe(kennungen()[1]);
    await waitFor(() => expect(a).not.toHaveTextContent('Ungewiss'));
  });
});

describe('Eine Entlassung zurückgenommen', () => {
  const OHNE_PERSON_2 = 'San-Zug wieder im Einsatz, ohne Person 2 (verplant)';
  const UNGEWISS =
    'San-Zug wieder im Einsatz. Ungewiss, ob alles zurück ist: siehe Einsatztagebuch';
  const wiederDa = () => {
    stand.einheiten = [...stand.aufgeloeste, ...stand.einheiten];
    stand.aufgeloeste = [];
  };
  beforeEach(() => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    server.use(
      http.get(`${API}/units/1/stand-down`, () =>
        HttpResponse.json({
          einheiten: [{ id: 1, name: 'San-Zug' }],
          personal: [1, 2],
          fahrzeuge: [],
          material: [],
        }),
      ),
      http.post(`${API}/units/1/stand-down`, () => {
        stand.aufgeloeste = [stand.einheiten[0]];
        stand.einheiten = stand.einheiten.filter((e) => e.id !== 1 && e.id !== 4);
        return HttpResponse.json({ ruecknahme_bis: '2026-01-01 00:00:00' });
      }),
      http.post(`${API}/units/1/stand-down/undo`, async () => {
        if (stand.halt) await stand.halt;
        wiederDa();
        return HttpResponse.json({ ausgelassen: [{ bezeichnung: 'Person 2', grund: 'verplant' }] });
      }),
    );
  });
  const entlasse = async () => {
    renderSeite();
    await druecke('San-Zug entlassen');
    const a = await akte();
    await within(a).findByText(/2 Personen/);
    await waitFor(async () => {
      const [taste] = within(a).queryAllByRole('button', { name: 'San-Zug entlassen' });
      if (taste) await userEvent.click(taste);
      expect(quittung()).toHaveTextContent('San-Zug entlassen');
    });
    await waitFor(async () => expect(await akte()).toHaveTextContent('aufgelöst'));
  };
  const block = async () =>
    (await within(spalte('Sanitätsdienst')).findByRole('button', { name: 'San-Zug' })).closest(
      'li',
    )!;
  const tafel = async () => {
    await act(async () => stand.geh('/einsaetze/7/kraefteuebersicht'));
    await screen.findByRole('region', { name: 'Sanitätsdienst' });
  };

  it.each(['davor', 'während es läuft', 'danach'])(
    'nennt, was ausgelassen ist, wenn jemand die Seite verließ: %s',
    async (wann) => {
      await entlasse();
      if (wann === 'davor') await verlasse();
      const weiter = wann === 'während es läuft' ? stop() : () => {};
      await druecke('Zurücknehmen', inQuittung());
      if (wann === 'während es läuft') await verlasse();
      weiter();
      await waitFor(() => expect(quittung()).toHaveTextContent(OHNE_PERSON_2));
      if (wann === 'danach') await verlasse();
      await tafel();
      await waitFor(async () => expect(await block()).toHaveTextContent(OHNE_PERSON_2));
      const a = await kehreZurueck();
      expect(a).toHaveTextContent(OHNE_PERSON_2);
      await druecke('Hinweis schließen', a);
      await verlasse();
      expect(await kehreZurueck()).not.toHaveTextContent('verplant');
    },
  );

  it.each([
    ['ganz zurück', wiederDa, UNGEWISS],
    ['nie angekommen', () => undefined, 'Ungewiss, ob zurückgenommen: Keine Antwort'],
  ])('ohne Antwort auf einer anderen Seite, %s: sagt, was offen ist', async (_, tu, satz) => {
    await entlasse();
    await verlasse();
    verliereAntwort('units/1/stand-down/undo', 'post', tu);
    await druecke('Zurücknehmen', inQuittung());
    await waitFor(() => expect(inQuittung()).toHaveTextContent('Ungewiss, ob zurückgenommen'));
    const a = await kehreZurueck();
    await waitFor(async () => expect(await akte()).toHaveTextContent(satz));
    expect(a).not.toHaveTextContent(/Zurückgenommen/);
  });

  it('ohne Antwort und ohne neuen Abruf entscheidet nichts, was am Gerät gesetzt ist', async () => {
    await entlasse();
    verliereAntwort('units/1/stand-down/undo', 'post', wiederDa);
    const ladeWieder = ladeNichts();
    await druecke('Zurücknehmen', inQuittung());
    await waitFor(() => expect(inQuittung()).toHaveTextContent('Ungewiss, ob zurückgenommen'));
    await setzeLokal();
    ladeWieder();
    await neuLaden();
    // Erst dieser Stand sagt es: Die Einheit ist wieder da.
    await waitFor(async () => expect(await akte()).toHaveTextContent(UNGEWISS));
  });

  it('eine andere Person am selben Gerät sieht den Hinweis nicht', async () => {
    await entlasse();
    await druecke('Zurücknehmen', inQuittung());
    await waitFor(() => expect(quittung()).toHaveTextContent(OHNE_PERSON_2));
    await verlasse();
    andere.id = 99;
    const a = await kehreZurueck();
    expect(a).not.toHaveTextContent('verplant');
    await tafel();
    expect(await block()).not.toHaveTextContent('verplant');
  });
});

it('Eine andere Person am selben Gerät sieht keine ungewisse Ausgabe und nimmt ihre Kennung nicht', async () => {
  renderSeite();
  const a = await akte();
  verliereAntwort('material/41/movements', 'post');
  await gibAus(a);
  await waitFor(() => expect(zeile(a)).toHaveTextContent('ungewiss'));
  await verlasse();
  andere.id = 99;
  const b = await kehreZurueck();
  await klappe('Material', b);
  expect(b).not.toHaveTextContent('ungewiss');
  await gibAus(b);
  await waitFor(() => expect(kennungen()).toHaveLength(2));
  expect(kennungen()[1]).not.toBe(kennungen()[0]);
});

/** Einsatz 8 ist derselbe Stand unter anderer Nummer. */
const zeigeAuchAcht = () => {
  const ACHT = '/api/incidents/8';
  server.use(
    http.get(`${ACHT}/*`, ({ request }) => fetch(request.url.replace(ACHT, API))),
    http.get(ACHT, () => HttpResponse.json({ ...EINSATZ, id: 8 })),
  );
};

it('Bleibt die Antwort erst im anderen Einsatz aus, steht auch dann in keinem etwas davon', async () => {
  zeigeAuchAcht();
  renderSeite();
  verliereAntwort('material/41/movements', 'post', (body) => bucheBewegung(41, body));
  const weiter = stop();
  await gibAus(await akte());
  await waitFor(() => expect(kennungen()).toHaveLength(1));
  await kehreZurueck(true, 8);
  weiter();
  await waitFor(() => expect(ausgegeben()).toBe(20));
  for (const einsatzId of [8, 7]) {
    const b = await kehreZurueck(true, einsatzId);
    await klappe('Material', b);
    await neuLaden();
    await waitFor(() => expect(b).toHaveTextContent('80 von 100 übrig'));
    expect(document.body).not.toHaveTextContent(/ungewiss/i);
  }
});

it('Ein anderer Einsatz zeigt nichts davon, auch mit denselben Nummern', async () => {
  zeigeAuchAcht();
  renderSeite();
  const a = await akte();
  await gibAus(a);
  await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
  verliereAntwort('material/41/movements', 'post');
  await druecke('Zurücknehmen', a);
  await waitFor(() => expect(a).toHaveTextContent('Ungewiss, ob zurückgenommen'));
  verliereAntwort('material/41/movements', 'post');
  await gibAus(a);
  await waitFor(() => expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss'));
  for (const einsatzId of [8, 7]) {
    const b = await kehreZurueck(true, einsatzId);
    await klappe('Material', b);
    await waitFor(() => expect(zeile(b)).toBeInTheDocument());
    await neuLaden();
    expect(b).not.toHaveTextContent(/ungewiss/i);
    expect(within(b).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(await knopf(/^Wolldecke ausgeben/, b)).not.toHaveAttribute('aria-disabled');
  }
});
