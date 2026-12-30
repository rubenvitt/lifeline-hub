import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Einheit } from '../../api/types';
import { leerePraesenz, praesenzListener } from '../../live/praesenz';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { checkSchreibweg } from './akteFaelle';
import {
  akte,
  API,
  clearStand,
  druecke,
  klappe,
  knopf,
  neuLaden,
  note,
  renderSeite,
  resetStand,
  stand,
  veraltet,
} from './akteUmgebung';
import { EINSATZ } from './kraefteFixture';

/** Die Klappe „Angaben“: Jede Zeile schickt genau ihr Feld samt dem gesehenen Wert. */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const setzeSanZug = (teil: Partial<Einheit>) => {
  stand.einheiten = stand.einheiten.map((e) => (e.id === 1 ? { ...e, ...teil } : e));
};

beforeEach(() => {
  localStorage.clear();
  resetStand();
  setzeSanZug({
    typ_id: 3,
    typ_label: 'Zug',
    bemerkung: 'Zufahrt Nord',
    soll: { fuehrer: 1, unterfuehrer: 1, mannschaft: 6, gesamt: 8 } as Einheit['soll'],
    fuehrer_id: 1,
    fuehrer_name: 'Person 1',
    personal_mitglieder: [
      { ep_id: 1, name: 'Person 1' },
      { ep_id: 2, name: 'Person 2' },
    ] as Einheit['personal_mitglieder'],
    quali_soll: [{ qualifikation_id: 5, label: 'Notarzt', anzahl: 1 }],
    quali_soll_eigen: true,
    tz_fachaufgabe: 'betreuung',
  });
  server.use(
    http.get('/api/unit-types', () =>
      HttpResponse.json([
        { id: 3, label: 'Zug' },
        { id: 4, label: 'Gruppe' },
      ]),
    ),
    http.get('/api/qualifications', () =>
      HttpResponse.json([
        { id: 5, label: 'Notarzt' },
        { id: 6, label: 'Sprechfunker' },
      ]),
    ),
    // Die Soll-Stärke geht in 3 Feldern hinaus und kommt als eins zurück.
    http.patch(`${API}/units/1`, async ({ request }) => {
      const patch = await note(request);
      delete patch.erwartet;
      const { soll_fuehrer, soll_unterfuehrer, soll_mannschaft, quali_soll, ...rest } = patch;
      setzeSanZug({
        ...rest,
        ...(soll_fuehrer !== undefined && {
          soll: {
            fuehrer: soll_fuehrer,
            unterfuehrer: soll_unterfuehrer,
            mannschaft: soll_mannschaft,
          },
        }),
        ...(quali_soll && {
          quali_soll: quali_soll.map((q: { qualifikation_id: number; anzahl: number }) => ({
            ...q,
            label: q.qualifikation_id === 5 ? 'Notarzt' : 'Sprechfunker',
          })),
        }),
      });
      return HttpResponse.json(stand.einheiten[0]);
    }),
    http.patch(`${API}/units/1/position`, async ({ request }) => {
      const patch = await note(request);
      delete patch.erwartet;
      setzeSanZug(patch);
      return HttpResponse.json(stand.einheiten[0]);
    }),
    http.put(`${API}/units/:eid/presence`, () => new HttpResponse(null, { status: 204 })),
    http.delete(`${API}/units/:eid/presence`, () => new HttpResponse(null, { status: 204 })),
  );
});
afterEach(() => {
  leerePraesenz(7);
  clearStand();
});

const open = (a: HTMLElement) => klappe('Angaben', a);
/** Schreibt in ein offenes Feld oder öffnet es erst. */
const tippe = async (a: HTMLElement, feld: string, text: string) => {
  if (!within(a).queryByRole('textbox', { name: feld })) await druecke(new RegExp(`^${feld}`), a);
  const eingabe = await within(a).findByRole('textbox', { name: feld });
  await userEvent.clear(eingabe);
  await userEvent.type(eingabe, text);
  await druecke('Übernehmen', a);
};
const waehle = async (a: HTMLElement, feld: string, text: string) => {
  if (!within(a).queryByRole('radiogroup', { name: feld }))
    await druecke(new RegExp(`^${feld}`), a);
  await userEvent.click(await within(a).findByRole('radio', { name: text }));
};
const steht = (name: string) => async () => {
  await waitFor(async () => expect(await knopf(name)).toBeInTheDocument());
};

checkSchreibweg('Bemerkung', {
  taste: /^Bemerkung/,
  sendeTaste: 'Übernehmen',
  open,
  tu: (a) => tippe(a, 'Bemerkung', 'Zufahrt Süd'),
  sendet: ['PATCH units/1', { bemerkung: 'Zufahrt Süd', erwartet: { bemerkung: 'Zufahrt Nord' } }],
  gelungen: steht('Bemerkung Zufahrt Süd'),
  imRahmen: 'San-Zug, Bemerkung',
  fokus: 'Bemerkung Zufahrt Süd',
});

checkSchreibweg('Einheitsführer', {
  taste: /^Einheitsführer/,
  sendeTaste: 'Person 2',
  open,
  tu: (a) => waehle(a, 'Einheitsführer', 'Person 2'),
  sendet: ['PATCH units/1', { fuehrer_id: 2, erwartet: { fuehrer_id: 1 } }],
  gelungen: steht('Einheitsführer Person 2'),
  imRahmen: 'San-Zug, Einheitsführer',
  fokus: 'Einheitsführer Person 2',
});

checkSchreibweg('Fachaufgabe des Zeichens', {
  taste: /^Fachaufgabe/,
  sendeTaste: 'Verpflegung',
  open,
  tu: (a) => waehle(a, 'Fachaufgabe', 'Verpflegung'),
  sendet: [
    'PATCH units/1/position',
    { tz_fachaufgabe: 'verpflegung', erwartet: { tz_fachaufgabe: 'betreuung' } },
  ],
  gelungen: steht('Fachaufgabe Verpflegung'),
  imRahmen: 'San-Zug, Fachaufgabe',
  fokus: 'Fachaufgabe Verpflegung',
});

describe('Angaben', () => {
  const start = async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    return a;
  };

  it('schickt die Soll-Stärke als 3 Felder, die 3 gesehenen daneben', async () => {
    const a = await start();
    await tippe(a, 'Soll F/UF/M', '1/2/9');
    await waitFor(() =>
      expect(stand.gesendet).toEqual([
        [
          'PATCH units/1',
          {
            soll_fuehrer: 1,
            soll_unterfuehrer: 2,
            soll_mannschaft: 9,
            erwartet: { soll_fuehrer: 1, soll_unterfuehrer: 1, soll_mannschaft: 6 },
          },
        ],
      ]),
    );
    await steht('Soll F/UF/M 1/2/9')();
  });

  it.each([
    ['Soll F/UF/M', '1/2', 'Führer/Unterführer/Mannschaft, etwa 1/2/9'],
    ['Name', ' ', 'Name fehlt'],
  ])('%s mit „%s“ geht nicht hinaus und sagt, was hilft', async (feld, text, grund) => {
    const a = await start();
    await tippe(a, feld, text);
    expect(await within(a).findByRole('alert')).toHaveTextContent(grund);
    expect(stand.gesendet).toEqual([]);
  });

  it('sagt an einer Wahl, bevor sie gilt, dass es keinen Rückweg gibt, an einem Text nicht', async () => {
    const a = await start();
    const satz = 'Gilt sofort. Zurück geht es nur mit einer neuen Wahl.';
    expect(a).not.toHaveTextContent(satz);
    await druecke(/^Typ/, a);
    expect(within(a).getByRole('radiogroup', { name: 'Typ' })).toHaveAccessibleDescription(satz);
    await userEvent.keyboard('{Escape}');
    expect(a).not.toHaveTextContent(satz);
    // Am Textfeld steht der alte Wert im Feld, und es gilt erst mit „Übernehmen“.
    await druecke(/^Bemerkung/, a);
    expect(a).not.toHaveTextContent(satz);
  });

  it('sagt an „Weitere Qualifikation“, wie es dort zurückgeht: mit 0 im Soll', async () => {
    const a = await start();
    await druecke(/^Weitere Qualifikation/, a);
    expect(
      within(a).getByRole('radiogroup', { name: 'Weitere Qualifikation' }),
    ).toHaveAccessibleDescription('Gilt sofort, mit Soll 1. Zurück geht es mit Soll 0.');
  });

  it('sagt dort auch, dass das Soll danach nicht mehr dem Typ folgt, wenn es von ihm kommt', async () => {
    stand.einheiten = stand.einheiten.map((e) => ({ ...e, quali_soll_eigen: false }));
    const a = await start();
    await druecke(/^Weitere Qualifikation/, a);
    expect(
      within(a).getByRole('radiogroup', { name: 'Weitere Qualifikation' }),
    ).toHaveAccessibleDescription(
      'Gilt sofort, mit Soll 1. Das Soll folgt danach nicht mehr dem Typ, bis alle auf 0 stehen.',
    );
  });

  it('sagt an jedem Soll, dass es danach nicht mehr dem Typ folgt, solange es von ihm kommt', async () => {
    const beschreibung = async (a: HTMLElement, feld: string) => {
      await druecke(new RegExp(`^${feld}`), a);
      return within(a).findByRole('textbox', { name: feld });
    };
    const satz = 'Das Soll folgt danach nicht mehr dem Typ, bis alle auf 0 stehen';
    stand.einheiten = stand.einheiten.map((e) => ({ ...e, quali_soll_eigen: false }));
    const a = await start();
    expect(a).not.toHaveTextContent('nicht mehr dem Typ');
    expect(await beschreibung(a, 'Soll Notarzt')).toHaveAccessibleDescription(satz);
    // Ob diese 3 Zahlen vom Typ sind, sagt der Server nicht: Der Satz stimmt für beide.
    expect(await beschreibung(a, 'Soll F/UF/M')).toHaveAccessibleDescription(
      'Ein eigenes Soll folgt nicht mehr dem Typ, leer gilt wieder das des Typs',
    );
  });

  it('sagt es nicht an einem eigenen Soll und nicht ohne Typ', async () => {
    stand.einheiten = stand.einheiten.map((e) => ({
      ...e,
      typ_id: null,
      quali_soll_eigen: true,
    }));
    const a = await start();
    await druecke(/^Soll Notarzt/, a);
    await druecke(/^Soll F\/UF\/M/, a);
    expect(within(a).getByRole('textbox', { name: 'Soll F/UF/M' })).toBeInTheDocument();
    expect(a).not.toHaveTextContent('nicht mehr dem Typ');
  });

  it('ändert den Typ und nimmt ihn heraus', async () => {
    const a = await start();
    await waehle(a, 'Typ', 'Gruppe');
    await waitFor(() =>
      expect(stand.gesendet).toEqual([['PATCH units/1', { typ_id: 4, erwartet: { typ_id: 3 } }]]),
    );
    await steht('Typ Gruppe')();
    await waehle(a, 'Typ', 'ohne Typ');
    await waitFor(() =>
      expect(stand.gesendet[1]).toEqual([
        'PATCH units/1',
        { typ_id: null, erwartet: { typ_id: 4 } },
      ]),
    );
  });

  it('führt das Qualifikationssoll je Zeile: ändern, ergänzen, auf 0 weglassen', async () => {
    const a = await start();
    await tippe(a, 'Soll Notarzt', '2');
    const alt = [{ qualifikation_id: 5, anzahl: 1 }];
    const neu = [{ qualifikation_id: 5, anzahl: 2 }];
    await waitFor(() =>
      expect(stand.gesendet).toEqual([
        ['PATCH units/1', { quali_soll: neu, erwartet: { quali_soll: alt } }],
      ]),
    );
    await steht('Soll Notarzt 2')();
    await waehle(a, 'Weitere Qualifikation', 'Sprechfunker');
    await waitFor(() =>
      expect(stand.gesendet[1]).toEqual([
        'PATCH units/1',
        {
          quali_soll: [...neu, { qualifikation_id: 6, anzahl: 1 }],
          erwartet: { quali_soll: neu },
        },
      ]),
    );
    await steht('Soll Sprechfunker 1')();
    await tippe(a, 'Soll Notarzt', '0');
    await waitFor(() =>
      expect(stand.gesendet[2]).toEqual([
        'PATCH units/1',
        {
          quali_soll: [{ qualifikation_id: 6, anzahl: 1 }],
          erwartet: { quali_soll: [...neu, { qualifikation_id: 6, anzahl: 1 }] },
        },
      ]),
    );
  });

  it('nennt bei einem Konflikt, wer was wann geändert hat, und überschreibt erst auf Wunsch', async () => {
    const a = await start();
    setzeSanZug({
      bemerkung: 'Zufahrt West',
      vermerke: { bemerkung: { von: 'Meyer', at: '2026-01-01 14:12:00' } },
    });
    server.use(
      http.patch(
        `${API}/units/1`,
        async ({ request }) => {
          await note(request);
          return veraltet();
        },
        { once: true },
      ),
    );
    await tippe(a, 'Bemerkung', 'Zufahrt Süd');
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      /^Von Meyer um .*1512 geändert: Zufahrt West$/,
    );
    await druecke('Trotzdem übernehmen', a);
    await waitFor(() =>
      expect(stand.gesendet[1]).toEqual([
        'PATCH units/1',
        { bemerkung: 'Zufahrt Süd', erwartet: { bemerkung: 'Zufahrt West' } },
      ]),
    );
  });

  it('steht nach dem Konflikt schon da, was gewollt war, ist nichts zu entscheiden', async () => {
    const a = await start();
    setzeSanZug({ bemerkung: 'Zufahrt Süd' });
    server.use(http.patch(`${API}/units/1`, () => veraltet(), { once: true }));
    await tippe(a, 'Bemerkung', 'Zufahrt Süd');
    await steht('Bemerkung Zufahrt Süd')();
    expect(within(a).queryByRole('alert')).toBeNull();
  });

  it('eine Angabe, die niemand abgeschickt hat, steht beim nächsten Öffnen wieder da', async () => {
    const a = await start();
    await druecke(/^Bemerkung/, a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Bemerkung' }), ' und Süd');
    await druecke('Schließen', a);
    act(() => stand.geh('/einsaetze/7/kraefteuebersicht?einheit=1'));
    await akte();
    expect(screen.getByRole('textbox', { name: 'Bemerkung' })).toHaveValue('Zufahrt Nord und Süd');
  });

  it('sagt, wer die Angabe gerade bearbeitet', async () => {
    const a = await start();
    const [[, hoere]] = praesenzListener(7);
    act(() =>
      hoere(
        new MessageEvent('praesenz', {
          data: JSON.stringify({
            einsatz_id: 7,
            eintraege: [
              {
                objekt: 'einheit',
                einheit_id: 1,
                felder: ['bemerkung'],
                benutzer_id: 99,
                von: 'Meyer',
                fenster: 'x',
              },
            ],
          }),
        }),
      ),
    );
    expect(await knopf(/^Bemerkung/, a)).toHaveAccessibleDescription(
      'Wird gerade bearbeitet von Meyer',
    );
  });

  it('meldet die eigene Bearbeitung, solange das Feld offen ist', async () => {
    const praesenz: string[] = [];
    server.use(
      http.all(`${API}/units/1/presence`, async ({ request }) => {
        praesenz.push(
          `${request.method} ${((await request.json()) as { felder: string[] }).felder}`,
        );
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const a = await start();
    await druecke(/^Bemerkung/, a);
    await waitFor(() => expect(praesenz).toEqual(['PUT bemerkung']));
    await druecke('Abbrechen', a);
    await waitFor(() => expect(praesenz).toEqual(['PUT bemerkung', 'DELETE bemerkung']));
  });

  it('nennt die Herkunft aus einer Nachforderung', async () => {
    setzeSanZug({ nachforderung_id: 4 });
    const a = await start();
    expect(within(a).getByRole('link', { name: 'Nachforderung Nr. 4' })).toBeVisible();
  });

  it('zeigt ohne Schreibrecht nur, was eingetragen ist', async () => {
    stand.einsatz = {
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    const a = await start();
    const angaben = within(a).getByText('Bemerkung').closest('.ll-klappe')!;
    expect(angaben).toHaveTextContent('Zufahrt Nord');
    expect(angaben).toHaveTextContent('Person 1');
    expect(within(angaben as HTMLElement).queryAllByRole('button')).toEqual([]);
    expect(angaben).not.toHaveTextContent('Organisation');
  });

  it('ein Feld offen, das Netz fällt weg: Das Getippte bleibt, die Taste nennt den Grund', async () => {
    const a = await start();
    await druecke(/^Bemerkung/, a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Bemerkung' }), ' und Süd');
    const { setzeOnline } = await import('../../test/utils');
    act(() => setzeOnline(false));
    expect(await knopf('Übernehmen', a)).toHaveAccessibleDescription(/^Ohne Verbindung/);
    expect(within(a).getByRole('textbox', { name: 'Bemerkung' })).toHaveValue(
      'Zufahrt Nord und Süd',
    );
    await neuLaden();
    expect(stand.gesendet).toEqual([]);
  });
});
