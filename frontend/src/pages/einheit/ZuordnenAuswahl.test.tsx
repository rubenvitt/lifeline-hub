import { describe, expect, it, onTestFinished } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import type { EinsatzFahrzeug, EinsatzPersonal, ModulFreigaben } from '../../api/types';
import { buildEinheitRechte } from './einheitAnsichtKern';
import ZuordnenAuswahl from './ZuordnenAuswahl';

/**
 * „Person zuordnen …“ und „Fahrzeug zuordnen …“ (LLH-1036 Teil II, design.md D7, D8): ein
 * Einsatz-Eintrag geht über den Zuordnungsweg der Einheit, ein Stamm-Eintrag über die
 * Sammel-Disposition aus LLH-1100 mit genau einer Kraft und der Einheit. Der Grund einer
 * Ablehnung steht unter der Auswahl, kein Toast.
 */

const stammPerson = (id: number, name: string, teil: Record<string, unknown> = {}) => ({
  id,
  name,
  ist_demo: false,
  personalnummer: null,
  traegerorganisation: null,
  qualifikationen: [],
  dienststatus: 'im_dienst',
  ...teil,
});
const stammFahrzeug = (id: number, funkrufname: string, teil: Record<string, unknown> = {}) => ({
  id,
  funkrufname,
  ist_demo: false,
  fahrzeugtyp: null,
  dienststatus: 'im_dienst',
  ...teil,
});

const EINSATZ_PERSONAL = [
  { id: 5, name: 'Erika Frei', einheit_id: null, personal_id: 50 },
  { id: 6, name: 'Gebunden', einheit_id: 3, personal_id: 51 },
] as unknown as EinsatzPersonal[];
const EINSATZ_FAHRZEUGE = [
  { id: 30, funkrufname: '83-1', einheit_id: null, fahrzeug_id: 70 },
] as unknown as EinsatzFahrzeug[];

const LEITUNG = einsatzFixture({ meine_rechte: rechteFuer('einsatzleitung') });

function stammHandler() {
  return [
    http.get('/api/personnel', () =>
      HttpResponse.json([
        stammPerson(50, 'Erika Frei'),
        stammPerson(51, 'Gebunden'),
        stammPerson(52, 'Erika Muster', { personalnummer: 'P-7' }),
        stammPerson(53, 'Demo Dora', { ist_demo: true }),
      ]),
    ),
    http.get('/api/vehicles', () =>
      HttpResponse.json([
        stammFahrzeug(70, '83-1'),
        stammFahrzeug(71, 'Florian 2', { fahrzeugtyp: 'RTW' }),
      ]),
    ),
    // Die Entlassenen (`?entlassene=1`): keine.
    http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
    http.get('/api/incidents/1/vehicles', () => HttpResponse.json([])),
  ];
}

function zeige(
  art: 'personal' | 'fahrzeug',
  {
    freigaben = freigabenFixture(),
    darfSchreiben = true,
    einsatz = LEITUNG,
  }: {
    freigaben?: ModulFreigaben;
    darfSchreiben?: boolean;
    einsatz?: ReturnType<typeof einsatzFixture>;
  } = {},
) {
  server.use(...stammHandler());
  const rechte = buildEinheitRechte(darfSchreiben, freigaben, einsatz);
  return renderMitProviders(
    art === 'personal' ? (
      <ZuordnenAuswahl
        art="personal"
        einsatzId={1}
        einheitId={10}
        rechte={rechte}
        einsatzList={{ data: EINSATZ_PERSONAL, isError: false, error: null }}
      />
    ) : (
      <ZuordnenAuswahl
        art="fahrzeug"
        einsatzId={1}
        einheitId={10}
        rechte={rechte}
        einsatzList={{ data: EINSATZ_FAHRZEUGE, isError: false, error: null }}
      />
    ),
  );
}

/**
 * Beide Auswahlfelder zugleich, mit einem Mitschnitt aller Abrufe: das freigegebene Feld ist der
 * Inhaltsanker. Ist seine Stammliste abgerufen, wäre es die des gesperrten auch, denn beide
 * Abfragen starten beim Einhängen.
 */
function zeigeBeideMitMitschnitt(freigaben: ModulFreigaben) {
  const abgerufen: string[] = [];
  const mitschnitt = ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    abgerufen.push(`${url.pathname}${url.search}`);
  };
  server.events.on('request:start', mitschnitt);
  onTestFinished(() => server.events.removeListener('request:start', mitschnitt));
  server.use(...stammHandler());
  const rechte = buildEinheitRechte(true, freigaben, LEITUNG);
  renderMitProviders(
    <>
      <ZuordnenAuswahl
        art="personal"
        einsatzId={1}
        einheitId={10}
        rechte={rechte}
        einsatzList={{ data: EINSATZ_PERSONAL, isError: false, error: null }}
      />
      <ZuordnenAuswahl
        art="fahrzeug"
        einsatzId={1}
        einheitId={10}
        rechte={rechte}
        einsatzList={{ data: EINSATZ_FAHRZEUGE, isError: false, error: null }}
      />
    </>,
  );
  return abgerufen;
}

async function oeffne(platzhalter: string) {
  const feld = [...document.querySelectorAll<HTMLElement>('.ant-select')].find((s) =>
    s.textContent?.includes(platzhalter),
  );
  expect(feld, `Auswahlfeld „${platzhalter}“ nicht gefunden`).toBeTruthy();
  await userEvent.click(within(feld!).getByRole('combobox'));
}

/** Die Gruppen der offenen Liste mit ihren Einträgen, in Folge, sobald `anker` steht. */
async function gruppenDerListe(anker = 'Aus dem Stamm') {
  await screen.findByText(anker, { selector: '.ant-select-item-group' });
  const zeilen = [
    ...document.querySelectorAll<HTMLElement>(
      '.ant-select-item-group, .ant-select-item-option-content',
    ),
  ];
  return zeilen.map((z) => z.textContent);
}

async function waehle(platzhalter: string, eintrag: string) {
  await oeffne(platzhalter);
  await userEvent.click(
    await screen.findByText(
      (_, el) =>
        typeof el?.className === 'string' &&
        el.className.includes('ant-select-item-option-content') &&
        el.textContent === eintrag,
    ),
  );
}

describe('ZuordnenAuswahl · Person (D7)', () => {
  it('Gruppen: frei im Einsatz, Stamm ohne aktiv Disponierte, Demo hinten', async () => {
    zeige('personal');
    await oeffne('Person zuordnen …');
    expect(await gruppenDerListe()).toEqual([
      'Im Einsatz frei',
      'Erika Frei',
      'Aus dem Stamm',
      'Erika Muster (P-7)',
      'Demo-Daten',
      'Demo DoraDemo',
    ]);
  });

  it('Einsatz-Eintrag: ordnet über die Einheit zu', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.put('/api/incidents/1/units/10/personnel/:epId', ({ params }) => {
        aufrufe.push(String(params.epId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige('personal');
    await waehle('Person zuordnen …', 'Erika Frei');
    await waitFor(() => expect(aufrufe).toEqual(['5']));
  });

  it('Stamm-Eintrag: Sammel-Disposition mit genau dieser Person und der Einheit, ohne Fahrzeug', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/personnel/bulk', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json([]);
      }),
    );
    zeige('personal');
    await waehle('Person zuordnen …', 'Erika Muster (P-7)');
    await waitFor(() =>
      expect(bodies).toEqual([{ personal_ids: [52], einheit_id: 10, fahrzeug_id: null }]),
    );
  });

  it('abgelehnt mit Grund der Zeile: „Nicht zugeordnet“ mit „außer Dienst“ unter der Auswahl, kein Toast', async () => {
    server.use(
      http.post('/api/incidents/1/personnel/bulk', () =>
        HttpResponse.json(
          {
            error: 'Nicht disponiert',
            zeilen: [{ art: 'personal', id: 52, grund: 'außer Dienst' }],
          },
          { status: 422 },
        ),
      ),
    );
    zeige('personal');
    await waehle('Person zuordnen …', 'Erika Muster (P-7)');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Nicht zugeordnet');
    expect(alert).toHaveTextContent('außer Dienst');
    expect(alert).not.toHaveTextContent('Nicht disponiert');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('ohne Freigabe Personal: gesperrt mit Kurzgrund, keine Stammliste abgefragt', async () => {
    const abgerufen = zeigeBeideMitMitschnitt(freigabenFixture({ personal: { zugriff: false } }));
    const feld = screen.getByRole('combobox', { name: 'Person zuordnen' });
    expect(feld).toBeDisabled();
    expect(feld).toHaveAccessibleDescription('Modul Personal gesperrt');
    // Anker: die Fahrzeug-Seite hat ihre Stammliste und ihre Entlassenen abgerufen.
    await waitFor(() =>
      expect(abgerufen).toEqual(
        expect.arrayContaining([
          '/api/vehicles?nur_im_dienst=true',
          '/api/incidents/1/vehicles?entlassene=1',
        ]),
      ),
    );
    expect(abgerufen.filter((a) => /^\/api\/(personnel|incidents\/1\/personnel)/.test(a))).toEqual(
      [],
    );
  });

  it('Rückmeldung vor der Antwort: die Auswahl lädt, bis der Server antwortet', async () => {
    server.use(
      http.post('/api/incidents/1/personnel/bulk', async () => {
        await delay('infinite');
        return HttpResponse.json([]);
      }),
    );
    zeige('personal');
    await waehle('Person zuordnen …', 'Erika Muster (P-7)');
    await waitFor(() =>
      expect(document.querySelector('.ant-select .anticon-loading')).not.toBeNull(),
    );
  });

  it('ohne Schreibrecht: keine Auswahl', () => {
    zeige('personal', { darfSchreiben: false });
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

describe('ZuordnenAuswahl · Fahrzeug (D8)', () => {
  it('Gruppen wie bei Personen; der Stamm-Eintrag geht über die Sammel-Disposition', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/vehicles/bulk', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json([]);
      }),
    );
    zeige('fahrzeug');
    await oeffne('Fahrzeug zuordnen …');
    expect(await gruppenDerListe()).toEqual([
      'Im Einsatz frei',
      '83-1',
      'Aus dem Stamm',
      'Florian 2 (RTW)',
    ]);
    await userEvent.click(screen.getByText('Florian 2 (RTW)'));
    await waitFor(() => expect(bodies).toEqual([{ fahrzeug_ids: [71], einheit_id: 10 }]));
  });

  it('Einsatz-Eintrag: ordnet über die Einheit zu', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.put('/api/incidents/1/units/10/vehicles/:efId', ({ params }) => {
        aufrufe.push(String(params.efId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige('fahrzeug');
    await waehle('Fahrzeug zuordnen …', '83-1');
    await waitFor(() => expect(aufrufe).toEqual(['30']));
  });

  it('ohne Freigabe Fahrzeuge: gesperrt mit Kurzgrund, keine Stammliste abgefragt', async () => {
    const abgerufen = zeigeBeideMitMitschnitt(freigabenFixture({ fahrzeuge: { zugriff: false } }));
    expect(screen.getByRole('combobox', { name: 'Fahrzeug zuordnen' })).toHaveAccessibleDescription(
      'Modul Fahrzeuge gesperrt',
    );
    await waitFor(() =>
      expect(abgerufen).toEqual(
        expect.arrayContaining([
          '/api/personnel?nur_im_dienst=true',
          '/api/incidents/1/personnel?entlassene=1',
        ]),
      ),
    );
    expect(abgerufen.filter((a) => /^\/api\/(vehicles|incidents\/1\/vehicles)/.test(a))).toEqual(
      [],
    );
  });

  it('Stamm-Fahrzeug abgelehnt: „Nicht zugeordnet“ mit dem Grund der Zeile unter dem Feld', async () => {
    server.use(
      http.post('/api/incidents/1/vehicles/bulk', () =>
        HttpResponse.json(
          {
            error: 'Nicht disponiert',
            zeilen: [{ art: 'fahrzeug', id: 71, grund: 'außer Dienst' }],
          },
          { status: 422 },
        ),
      ),
    );
    zeige('fahrzeug');
    await waehle('Fahrzeug zuordnen …', 'Florian 2 (RTW)');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Nicht zugeordnet');
    expect(alert).toHaveTextContent('außer Dienst');
    expect(alert).not.toHaveTextContent('Nicht disponiert');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });
});

describe('ZuordnenAuswahl · anlegen an Ort und Stelle (LLH-2275)', () => {
  it('Person: ein unbekannter Name wird ad hoc disponiert und in die Einheit gesetzt', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.post('/api/incidents/1/personnel', async ({ request }) => {
        // Die API-Schicht legt der Anlage eine Kennung bei (LLH-2695).
        const { client_id, ...rest } = (await request.json()) as { client_id?: unknown };
        aufrufe.push(`POST ${JSON.stringify(rest)} · Kennung ${typeof client_id}`);
        return HttpResponse.json({ id: 77, name: 'Neu Nina' });
      }),
      http.put('/api/incidents/1/units/10/personnel/:epId', ({ params }) => {
        aufrufe.push(`PUT ${String(params.epId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige('personal');
    await oeffne('Person zuordnen …');
    await userEvent.keyboard('Neu Nina');
    await waehle('Person zuordnen …', '„Neu Nina“ als Person anlegen');
    await waitFor(() =>
      expect(aufrufe).toEqual(['POST {"adhoc":{"name":"Neu Nina"}} · Kennung string', 'PUT 77']),
    );
  });

  it('Fahrzeug: ein unbekannter Funkrufname wird ad hoc disponiert und zugeordnet', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.post('/api/incidents/1/vehicles', async ({ request }) => {
        // Die API-Schicht legt der Anlage eine Kennung bei (LLH-2695).
        const { client_id, ...rest } = (await request.json()) as { client_id?: unknown };
        aufrufe.push(`POST ${JSON.stringify(rest)} · Kennung ${typeof client_id}`);
        return HttpResponse.json({ id: 88, funkrufname: '12-83-9' });
      }),
      http.put('/api/incidents/1/units/10/vehicles/:efId', ({ params }) => {
        aufrufe.push(`PUT ${String(params.efId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige('fahrzeug');
    await oeffne('Fahrzeug zuordnen …');
    await userEvent.keyboard('12-83-9');
    await waehle('Fahrzeug zuordnen …', '„12-83-9“ als Fahrzeug anlegen');
    await waitFor(() =>
      expect(aufrufe).toEqual([
        'POST {"adhoc":{"funkrufname":"12-83-9"}} · Kennung string',
        'PUT 88',
      ]),
    );
  });

  it('ein Name aus dem Stamm bietet kein Anlegen an', async () => {
    zeige('personal');
    await oeffne('Person zuordnen …');
    await screen.findByText('Aus dem Stamm', { selector: '.ant-select-item-group' });
    await userEvent.keyboard('erika muster');
    expect(screen.queryByText(/als Person anlegen/)).not.toBeInTheDocument();
  });
});

/**
 * Eine eigene Rolle, die Einheiten schreibt, aber nicht Personal oder Fahrzeuge (LLH-2525): „Aus
 * dem Stamm“ und das Anlegen disponieren im Modul der Kraft, der Server lehnt sie ohne Recht dort
 * mit 403 ab. „Im Einsatz frei“ schreibt nur die Einheit und bleibt.
 */
describe('ZuordnenAuswahl · eigene Rolle ohne Recht im Modul der Kraft (LLH-2525)', () => {
  const nurEinheiten = einsatzFixture({
    meine_rolle: null,
    meine_rechte: ['module:einheiten:write'],
  });

  it('Person: nur „Im Einsatz frei“, kein Stamm, kein Anlegen', async () => {
    zeige('personal', { einsatz: nurEinheiten });
    await oeffne('Person zuordnen …');
    expect(await gruppenDerListe('Im Einsatz frei')).toEqual(['Im Einsatz frei', 'Erika Frei']);
    await userEvent.keyboard('Neu Nina');
    expect(screen.queryByText(/als Person anlegen/)).not.toBeInTheDocument();
  });

  it('Fahrzeug: nur „Im Einsatz frei“, kein Stamm, kein Anlegen', async () => {
    zeige('fahrzeug', { einsatz: nurEinheiten });
    await oeffne('Fahrzeug zuordnen …');
    expect(await gruppenDerListe('Im Einsatz frei')).toEqual(['Im Einsatz frei', '83-1']);
    await userEvent.keyboard('12-83-9');
    expect(screen.queryByText(/als Fahrzeug anlegen/)).not.toBeInTheDocument();
  });
});
