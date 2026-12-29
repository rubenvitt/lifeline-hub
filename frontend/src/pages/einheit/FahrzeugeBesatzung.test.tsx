import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { eintraegeVon, erwarteBrowsermenue, oeffneKontextmenue } from '../../test/kontextmenue';
import { einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { warteAufMenueFokus } from '../../test/menue';
import { useState, type ComponentProps } from 'react';
import type { Einheit, EinsatzFahrzeug, EinsatzPersonal, ModulFreigaben } from '../../api/types';
import {
  buildBesatzungMittel,
  buildEinheitRechte,
  mitGehaltenenFahrzeugen,
  visibleBesatzungRows,
} from './einheitAnsichtKern';
import FahrzeugeBesatzung from './FahrzeugeBesatzung';
import { useBesatzungErrors } from './useBesatzungErrors';
import { MittelMarkeAnbieter } from '../../kraefte/arbeitsplatz/mittelMarke';

/**
 * Paneel „Fahrzeuge und Besatzung“ (LLH-1036 Teil II, design.md D5, D9, D10): die Rechnung des
 * Kräftebaums (`mittelDerEinheit`), ein Menü je Person, „Aus Einheit lösen“ je Fahrzeug, ohne
 * Freigabe Personal oder Fahrzeuge die Mitglieder flach mit Hinweis. Zugeordnet wird über die
 * Sammelroute, je Fahrzeug auch „Personal der Einheit übernehmen“ (LLH-1267).
 */

const person = (id: number, name: string, teil: Partial<EinsatzPersonal> = {}): EinsatzPersonal =>
  ({
    id,
    name,
    einheit_id: 10,
    fahrzeug_id: null,
    staerke_position: null,
    einsatzfunktion: null,
    funktion: null,
    ...teil,
  }) as EinsatzPersonal;

const fahrzeug = (id: number, funkrufname: string, teil: Partial<EinsatzFahrzeug> = {}) =>
  ({
    id,
    funkrufname,
    einheit_id: 10,
    fahrzeugtyp: 'HLF 20',
    soll_besatzung: { fuehrer: 1, unterfuehrer: 1, mannschaft: 4 },
    status_id: 102,
    status_label: '2 – Frei auf Wache',
    status_kategorie: 'verfuegbar',
    ...teil,
  }) as EinsatzFahrzeug;

const PERSONAL = [
  person(2, 'Bernd Mann', { fahrzeug_id: 30, staerke_position: 'mannschaft' }),
  person(1, 'Anna Führer', { fahrzeug_id: 30, staerke_position: 'fuehrer' }),
  person(3, 'Clara Unter', {
    fahrzeug_id: 30,
    staerke_position: 'unterfuehrer',
    einsatzfunktion: 'Maschinistin',
  }),
  person(4, 'Dora Ohne'),
  person(5, 'Emil Fremdfahrer', { fahrzeug_id: 99 }),
  person(6, 'Fritz Gast', { einheit_id: 11, fahrzeug_id: 30 }),
];
const FAHRZEUGE = [
  fahrzeug(31, '83-2'),
  fahrzeug(30, '83-1'),
  fahrzeug(99, 'Florian 9', { einheit_id: 11 }),
];

function einheit(o: Partial<Einheit> = {}): Einheit {
  return {
    id: 10,
    name: '1. Zug',
    fuehrer_id: 1,
    aufgeloest_at: null,
    personal_mitglieder: [
      { ep_id: 1, name: 'Anna Führer', staerke_position: 'fuehrer', ist_fuehrer: true },
      { ep_id: 2, name: 'Bernd Mann', staerke_position: 'mannschaft', ist_fuehrer: false },
      { ep_id: 3, name: 'Clara Unter', staerke_position: 'unterfuehrer', ist_fuehrer: false },
      { ep_id: 4, name: 'Dora Ohne', staerke_position: null, ist_fuehrer: false },
      { ep_id: 5, name: 'Emil Fremdfahrer', staerke_position: null, ist_fuehrer: false },
    ],
    fahrzeug_mitglieder: [
      {
        ef_id: 30,
        funkrufname: '83-1',
        fahrzeugtyp: 'HLF 20',
        status: {
          status_id: 102,
          label: '2 – Frei auf Wache',
          kategorie: 'verfuegbar',
          fms_anker: 2,
          sortier: 2,
        },
      },
      { ef_id: 31, funkrufname: '83-2', fahrzeugtyp: 'HLF 20', status: null },
    ],
    material_mitglieder: [],
    ...o,
  } as unknown as Einheit;
}
const GAST = { ...einheit(), id: 11, name: 'Gr 2' } as Einheit;

const KATALOG = [
  {
    id: 102,
    label: '2 – Frei auf Wache',
    kategorie: 'verfuegbar',
    farbe: null,
    fms_anker: 2,
    sortier: 2,
  },
  {
    id: 103,
    label: '3 – Einsatz übernommen',
    // Eine der drei Kategorien, die die Datenbank zulässt (CHECK in migrations/0008).
    kategorie: 'gebunden',
    farbe: null,
    fms_anker: 3,
    sortier: 3,
  },
  {
    id: 107,
    label: '7 – Transport',
    kategorie: 'gebunden',
    farbe: null,
    fms_anker: 7,
    sortier: 7,
  },
];

/** Hält die Gründe wie die Seite; ob ein Grund ohne Zeile in den Seitenhinweis geht, prüft deren Test. */
function WithErrors(props: Omit<ComponentProps<typeof FahrzeugeBesatzung>, 'errors'>) {
  return <FahrzeugeBesatzung {...props} errors={useBesatzungErrors(null)} />;
}

interface Optionen {
  e?: Einheit;
  personal?: readonly EinsatzPersonal[] | undefined;
  fahrzeuge?: readonly EinsatzFahrzeug[] | undefined;
  darfSchreiben?: boolean;
  freigaben?: ModulFreigaben;
  listState?: 'daten' | 'laden' | 'fehler';
  helferLesbar?: boolean;
  /** Markiertes Mittel des Arbeitsplatzes (`?mittel=`, LLH-2559). */
  markiert?: string | null;
}

function zeige({
  e = einheit(),
  personal = PERSONAL,
  fahrzeuge = FAHRZEUGE,
  darfSchreiben = true,
  freigaben = freigabenFixture(),
  listState = 'daten',
  helferLesbar = false,
  markiert = null,
}: Optionen = {}) {
  server.use(http.get('/api/vehicle-statuses', () => HttpResponse.json(KATALOG)));
  const rechte = buildEinheitRechte(darfSchreiben, freigaben, einsatzFixture());
  const onSetFuehrer = vi.fn<(epId: number) => Promise<unknown>>().mockResolvedValue(undefined);
  const onReload = vi.fn();
  const r = renderMitProviders(
    <MittelMarkeAnbieter value={markiert}>
      <WithErrors
        einsatzId={1}
        helferLesbar={helferLesbar}
        einheit={e}
        // Wie die Seite: ohne Freigabe oder solange eine Liste lädt bzw. fehlt, keine Liste.
        mittel={buildBesatzungMittel(
          e,
          [e, GAST],
          listState === 'daten' ? personal : undefined,
          listState === 'daten' ? fahrzeuge : undefined,
          rechte,
        )}
        personal={rechte.hasBesatzung && listState === 'daten' ? personal : undefined}
        rechte={rechte}
        listState={listState}
        onReload={onReload}
        onSetFuehrer={onSetFuehrer}
      />
    </MittelMarkeAnbieter>,
  );
  return { ...r, onSetFuehrer, onReload };
}

const paneel = () => screen.getByRole('region', { name: 'Fahrzeuge und Besatzung' });
const gruppe = (name: string) => screen.getByRole('group', { name });
const namenIn = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-lfh="einheit-person"] [data-lfh="einheit-person-name"]')].map(
    (n) => n.textContent,
  );
const personZeile = (name: string) =>
  screen
    .getByText(name, {
      selector: '[data-lfh="einheit-person-name"], [data-lfh="einheit-person-name"] *',
    })
    .closest('[data-lfh="einheit-person"]') as HTMLElement;
const fahrzeugZeile = (funkrufname: string) =>
  within(gruppe(`Fahrzeug ${funkrufname}`))
    .getByText(funkrufname)
    .closest('[data-lfh="einheit-fahrzeug"]') as HTMLElement;

/**
 * Das offene antd-Menü (`frontend/AGENTS.md`, „Datensatz-Aktionen werden gebündelt“). Jede Person
 * hat ihr eigenes Portal, das beim ersten Öffnen ans Ende von `body` kommt; das zuletzt
 * geöffnete ist deshalb das letzte, auch solange das vorige noch ausblendet. Zurück kommt es erst,
 * wenn sein `autoFocus` verbraucht ist (`test/menue.ts`).
 */
async function oeffneMenue(name: string) {
  await userEvent.click(screen.getByRole('button', { name: `Aktionen zu Person ${name}` }));
  await warteAufMenueFokus();
  return waitFor(() => {
    const offen = document.querySelectorAll<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    expect(offen.length).toBeGreaterThan(0);
    return offen[offen.length - 1];
  });
}
/** Öffnet das ⋮ eines Fahrzeugs (LLH-1722) und liefert das offene Menü. */
async function oeffneFahrzeugMenue(funkrufname: string) {
  await userEvent.click(
    within(fahrzeugZeile(funkrufname)).getByRole('button', {
      name: `Aktionen zu Fahrzeug ${funkrufname}`,
    }),
  );
  await warteAufMenueFokus();
  return waitFor(() => {
    const offen = document.querySelectorAll<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    expect(offen.length).toBeGreaterThan(0);
    return offen[offen.length - 1];
  });
}
/** Wählt am Status eines Fahrzeugs einen Eintrag, im zuletzt geöffneten Menü. */
async function waehleStatus(funkrufname: string, eintrag: string) {
  await userEvent.click(
    within(fahrzeugZeile(funkrufname)).getByRole('button', {
      name: `Status von ${funkrufname} ändern`,
    }),
  );
  await warteAufMenueFokus();
  const menue = await waitFor(() => {
    const offen = document.querySelectorAll<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    expect(offen.length).toBeGreaterThan(0);
    return offen[offen.length - 1];
  });
  await userEvent.click(within(menue).getByText(eintrag));
}
const eintraege = (menue: HTMLElement) =>
  within(menue)
    .getAllByRole('menuitem')
    .map((m) => m.textContent);

describe('FahrzeugeBesatzung · Gruppierung (D5)', () => {
  it('Fahrzeuge in Funkrufname-Folge, je mit Besatzung EF, F, UF, M; der Rest unter „Ohne Fahrzeug“', () => {
    zeige();
    const fahrzeugGruppen = within(paneel())
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'));
    expect(fahrzeugGruppen).toEqual(['Fahrzeug 83-1', 'Fahrzeug 83-2', 'Ohne Fahrzeug']);
    expect(namenIn(gruppe('Fahrzeug 83-1'))).toEqual(['Anna Führer', 'Clara Unter', 'Bernd Mann']);
    expect(namenIn(gruppe('Fahrzeug 83-2'))).toEqual([]);
    expect(namenIn(gruppe('Ohne Fahrzeug'))).toEqual(['Dora Ohne', 'Emil Fremdfahrer']);
    // Marken EF und Position, Funktion als Nebentext.
    expect(personZeile('Anna Führer')).toHaveTextContent(/^FEF/);
    expect(personZeile('Clara Unter')).toHaveTextContent('Maschinistin');
  });

  it('nennt Besatzung Ist/Soll mit Wort und die fremde Besatzung am Fahrzeug', () => {
    zeige();
    const zeile = fahrzeugZeile('83-1');
    expect(zeile).toHaveTextContent('Ist 1/1/2//4 · Soll 1/1/4//6');
    expect(zeile).toHaveTextContent('unterbesetzt');
    expect(zeile).toHaveTextContent('davon 1 aus Gr 2');
    expect(zeile).toHaveTextContent('HLF 20');
    expect(fahrzeugZeile('83-2')).toHaveTextContent('Besatzung nicht erfasst');
  });

  it('eine Person auf dem Fahrzeug einer anderen Einheit fährt dort', () => {
    zeige();
    expect(personZeile('Emil Fremdfahrer')).toHaveTextContent('fährt auf Florian 9');
    expect(within(paneel()).queryByText('Fritz Gast')).toBeNull();
  });

  it('Einheit ohne Fahrzeug: Personal ohne Zwischenebene', () => {
    zeige({
      e: einheit({ fahrzeug_mitglieder: [] }),
      personal: [person(4, 'Dora Ohne'), person(7, 'Gerd Zwei')],
      fahrzeuge: [],
    });
    expect(within(paneel()).queryByRole('group')).toBeNull();
    expect(within(paneel()).queryByText('Ohne Fahrzeug')).toBeNull();
    expect(namenIn(paneel())).toEqual(['Dora Ohne', 'Gerd Zwei']);
  });

  it('Namen und Funkrufnamen springen in ihr Modul', () => {
    zeige();
    expect(
      within(personZeile('Anna Führer')).getByRole('link', { name: 'Anna Führer' }),
    ).toHaveAttribute('href', '/einsaetze/1/personal/1');
    expect(within(fahrzeugZeile('83-1')).getByRole('link', { name: '83-1' })).toHaveAttribute(
      'href',
      '/einsaetze/1/fahrzeuge?fahrzeug=30',
    );
  });
});

describe('FahrzeugeBesatzung · ohne Freigabe Personal oder Fahrzeuge (D5)', () => {
  it('Personal gesperrt: Fahrzeuge und Mitglieder flach, Hinweis, kein Link ins Personal', () => {
    zeige({ freigaben: freigabenFixture({ personal: { zugriff: false } }) });
    expect(within(paneel()).getByRole('status')).toHaveTextContent(
      'Ohne Besatzung Modul Personal gesperrt',
    );
    expect(within(paneel()).queryByRole('group')).toBeNull();
    expect(namenIn(paneel())).toEqual([
      'Anna Führer',
      'Bernd Mann',
      'Clara Unter',
      'Dora Ohne',
      'Emil Fremdfahrer',
    ]);
    expect(within(paneel()).queryByText(/fährt auf/)).toBeNull();
    expect(within(paneel()).queryByText(/Ist \d/)).toBeNull();
    expect(within(paneel()).queryByRole('link', { name: 'Anna Führer' })).toBeNull();
    // Die Fahrzeuge stehen weiter, Status als Wort, Funkrufname als Link (Fahrzeuge frei).
    const zeile = screen.getByText('83-1').closest('[data-lfh="einheit-fahrzeug"]') as HTMLElement;
    expect(zeile).toHaveTextContent('Frei auf Wache');
    expect(within(zeile).getByRole('link', { name: '83-1' })).toBeInTheDocument();
    expect(within(zeile).queryByRole('button', { name: /^Status von/ })).toBeNull();
  });

  it('ohne Namen vom Server (LLH-2694): nur die Zahl und „keine Freigabe“', () => {
    const ohneNamen = einheit().personal_mitglieder.map((p) => ({ ...p, name: undefined }));
    zeige({
      e: einheit({ personal_mitglieder: ohneNamen }),
      freigaben: freigabenFixture({ personal: { zugriff: false } }),
    });
    expect(namenIn(paneel())).toEqual([]);
    expect(paneel().querySelector('[data-lfh="einheit-personen-gesperrt"]')).toHaveTextContent(
      '5 Kräfte · keine Freigabe',
    );
  });

  it('Fahrzeuge gesperrt: ebenso flach, kein Link ins Fahrzeugmodul, Menü ohne Besatzungswege', async () => {
    zeige({ freigaben: freigabenFixture({ fahrzeuge: { zugriff: false } }) });
    expect(within(paneel()).getByRole('status')).toHaveTextContent(
      'Ohne Besatzung Modul Fahrzeuge gesperrt',
    );
    expect(within(paneel()).queryByRole('link', { name: '83-1' })).toBeNull();
    expect(within(paneel()).getByRole('link', { name: 'Dora Ohne' })).toBeInTheDocument();
    expect(eintraege(await oeffneMenue('Dora Ohne'))).toEqual([
      'Als Einheitsführer',
      'Aus Einheit lösen',
    ]);
  });

  it('Gegenprobe: mit beiden Freigaben kein Hinweis, Besatzung steht', () => {
    zeige();
    expect(within(paneel()).queryByRole('status')).toBeNull();
    expect(gruppe('Fahrzeug 83-1')).toBeInTheDocument();
  });
});

describe('FahrzeugeBesatzung · Menü je Person (D9)', () => {
  it('Person ohne Fahrzeug: Einheitsführer, auf jedes Fahrzeug, neutral aus der Einheit (LLH-1722)', async () => {
    zeige();
    const menue = await oeffneMenue('Dora Ohne');
    expect(eintraege(menue)).toEqual([
      'Als Einheitsführer',
      'Auf 83-1',
      'Auf 83-2',
      'Aus Einheit lösen',
    ]);
    // Lösen hat einen Rückweg: kein Trenner, kein Rot (Spec `datensatz-aktionsmenue`).
    expect(within(menue).queryByRole('separator')).toBeNull();
  });

  it('der Einheitsführer auf 83-1: auf das andere Fahrzeug, vom Fahrzeug lösen', async () => {
    zeige();
    expect(eintraege(await oeffneMenue('Anna Führer'))).toEqual([
      'Auf 83-2',
      'Vom Fahrzeug lösen',
      'Aus Einheit lösen',
    ]);
  });

  it('„Auf 83-2“ geht über die Sammelroute mit genau dieser Kraft, „Vom Fahrzeug lösen“ löst sie', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.post('/api/incidents/1/vehicles/:efId/crew', async ({ params, request }) => {
        aufrufe.push(`POST ${params.efId} ${JSON.stringify(await request.json())}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.put('/api/incidents/1/vehicles/:efId/crew/:epId', ({ params }) => {
        aufrufe.push(`PUT ${params.efId}/${params.epId}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('/api/incidents/1/vehicles/:efId/crew/:epId', ({ params }) => {
        aufrufe.push(`DELETE ${params.efId}/${params.epId}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();
    await userEvent.click(within(await oeffneMenue('Dora Ohne')).getByText('Auf 83-2'));
    await userEvent.click(within(await oeffneMenue('Clara Unter')).getByText('Vom Fahrzeug lösen'));
    await waitFor(() => expect(aufrufe).toEqual(['POST 31 {"ep_ids":[4]}', 'DELETE 30/3']));
  });

  it('„Als Einheitsführer“ geht über den Kopfweg, „Aus Einheit lösen“ über die Einheit', async () => {
    const geloest: string[] = [];
    server.use(
      http.delete('/api/incidents/1/units/10/personnel/:epId', ({ params }) => {
        geloest.push(String(params.epId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { onSetFuehrer } = zeige();
    await userEvent.click(within(await oeffneMenue('Dora Ohne')).getByText('Als Einheitsführer'));
    expect(onSetFuehrer).toHaveBeenCalledWith(4);
    await userEvent.click(within(await oeffneMenue('Bernd Mann')).getByText('Aus Einheit lösen'));
    await waitFor(() => expect(geloest).toEqual(['2']));
  });

  it('zwei schnelle Aktionen: der Grund steht an der Zeile, die abgelehnt wurde', async () => {
    let lehneAb: () => void = () => {};
    const ersteAblehnung = new Promise<void>((r) => (lehneAb = r));
    server.use(
      http.post('/api/incidents/1/vehicles/:efId/crew', async ({ params }) => {
        if (params.efId === '30') {
          await ersteAblehnung;
          return HttpResponse.json({ error: 'Fahrzeug ist voll' }, { status: 409 });
        }
        await delay('infinite');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();
    await userEvent.click(within(await oeffneMenue('Dora Ohne')).getByText('Auf 83-1'));
    await userEvent.click(within(await oeffneMenue('Emil Fremdfahrer')).getByText('Auf 83-2'));
    lehneAb();
    expect(await within(personZeile('Dora Ohne')).findByText('Fahrzeug ist voll')).toHaveAttribute(
      'data-fehler',
    );
    expect(personZeile('Emil Fremdfahrer').querySelector('[data-fehler]')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });
  it('abgelehnte Kraft: der Grund je Person aus der Antwort steht an ihrer Zeile', async () => {
    server.use(
      http.post('/api/incidents/1/vehicles/31/crew', () =>
        HttpResponse.json(
          {
            error: 'Nicht alle Personen lassen sich zuordnen',
            zeilen: [{ art: 'personal', id: 4, grund: 'entlassen' }],
          },
          { status: 422 },
        ),
      ),
    );
    zeige();
    await userEvent.click(within(await oeffneMenue('Dora Ohne')).getByText('Auf 83-2'));
    expect(
      await within(personZeile('Dora Ohne')).findByText(
        'Nicht auf das Fahrzeug gesetzt: entlassen',
      ),
    ).toHaveAttribute('data-fehler');
  });

  it('Rückmeldung vor der Antwort: der Auslöser der Person lädt, der einer anderen nicht', async () => {
    server.use(
      http.post('/api/incidents/1/vehicles/:efId/crew', async () => {
        await delay('infinite');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();
    await userEvent.click(within(await oeffneMenue('Dora Ohne')).getByText('Auf 83-2'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Aktionen zu Person Dora Ohne' })).toHaveClass(
        'ant-btn-loading',
      ),
    );
    expect(screen.getByRole('button', { name: 'Aktionen zu Person Bernd Mann' })).not.toHaveClass(
      'ant-btn-loading',
    );
  });
});

describe('FahrzeugeBesatzung · Fahrzeugzeile (D10)', () => {
  it('FMS-Status an der Zeile setzen schickt `status_id` und den gesehenen Status als Altwert', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/incidents/1/vehicles/30', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(FAHRZEUGE[1]);
      }),
    );
    zeige();
    await userEvent.click(
      within(fahrzeugZeile('83-1')).getByRole('button', { name: /^Status von 83-1/ }),
    );
    await userEvent.click(await screen.findByText('S3 · Einsatz übernommen'));
    await waitFor(() => expect(bodies).toEqual([{ status_id: 103, erwartet: { status_id: 102 } }]));
  });

  it('„Aus Einheit lösen“ steht neutral im ⋮ des Fahrzeugs, kein roter Knopf; der Grund steht an der Zeile (LLH-1722)', async () => {
    server.use(
      http.delete('/api/incidents/1/units/10/vehicles/30', () =>
        HttpResponse.json({ error: 'Fahrzeug ist gebunden' }, { status: 409 }),
      ),
    );
    zeige();
    expect(within(paneel()).queryByRole('button', { name: 'Aus Einheit lösen' })).toBeNull();
    const menue = await oeffneFahrzeugMenue('83-1');
    expect(eintraege(menue)).toEqual(['Aus Einheit lösen']);
    expect(within(menue).queryByRole('separator')).toBeNull();
    await userEvent.click(within(menue).getByText('Aus Einheit lösen'));
    expect(await within(fahrzeugZeile('83-1')).findByText('Fahrzeug ist gebunden')).toHaveAttribute(
      'data-fehler',
    );
    expect(fahrzeugZeile('83-2').querySelector('[data-fehler]')).toBeNull();
  });

  it('abgelehnte FMS-Wahl: der Grund steht an der Fahrzeugzeile, kein Toast', async () => {
    server.use(
      http.patch('/api/incidents/1/vehicles/30', () =>
        HttpResponse.json({ error: 'Status ist gesperrt' }, { status: 409 }),
      ),
      // Der Status steht noch wie gesehen: kein Feldkonflikt, also keine Rückfrage.
      http.get('/api/incidents/1/vehicles', () => HttpResponse.json(FAHRZEUGE)),
    );
    zeige();
    await waehleStatus('83-1', 'S3 · Einsatz übernommen');
    expect(await within(fahrzeugZeile('83-1')).findByText('Status ist gesperrt')).toHaveAttribute(
      'data-fehler',
    );
    expect(fahrzeugZeile('83-2').querySelector('[data-fehler]')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('FMS-Wahl an einem zweiten Fahrzeug, während die erste noch läuft, geht hinaus', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.patch('/api/incidents/1/vehicles/:efId', async ({ params, request }) => {
        aufrufe.push(`${params.efId}:${JSON.stringify(await request.json())}`);
        if (params.efId === '30') await delay('infinite');
        return HttpResponse.json(FAHRZEUGE[0]);
      }),
    );
    zeige();
    await waehleStatus('83-1', 'S3 · Einsatz übernommen');
    await waitFor(() =>
      expect(
        within(fahrzeugZeile('83-1')).getByRole('button', { name: /^Status von 83-1 ändern/ }),
      ).toBeDisabled(),
    );
    await waehleStatus('83-2', 'S3 · Einsatz übernommen');
    await waitFor(() =>
      expect(aufrufe).toEqual([
        '30:{"status_id":103,"erwartet":{"status_id":102}}',
        '31:{"status_id":103,"erwartet":{"status_id":102}}',
      ]),
    );
  });

  /** Gesehen S2, inzwischen hat jemand S3 gesetzt, gewählt wird S7. */
  async function fremderWechsel() {
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/incidents/1/vehicles/30', async ({ request }) => {
        const body = (await request.json()) as { erwartet?: unknown };
        bodies.push(body);
        return body.erwartet
          ? HttpResponse.json({ error: 'geändert', grund: 'veraltet' }, { status: 409 })
          : HttpResponse.json(fahrzeug(30, '83-1', { status_id: 107 }));
      }),
      http.get('/api/incidents/1/vehicles', () =>
        HttpResponse.json([
          fahrzeug(31, '83-2'),
          fahrzeug(30, '83-1', { status_id: 103, status_label: '3 – Einsatz übernommen' }),
        ]),
      ),
    );
    zeige();
    await waehleStatus('83-1', 'S7 · Transport');
    return bodies;
  }

  it('fremder Wechsel: fragt „Zwischenzeitlich geändert“, „Übernehmen“ setzt ohne Altwert', async () => {
    const bodies = await fremderWechsel();
    expect(await screen.findByRole('dialog')).toHaveTextContent('Zwischenzeitlich geändert');
    expect(
      screen.getByText('Status von 83-1 inzwischen: „S3 · Einsatz übernommen“'),
    ).toBeInTheDocument();
    // Die Rückfrage ist kein Fehler an der Zeile.
    expect(fahrzeugZeile('83-1').querySelector('[data-fehler]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() =>
      expect(bodies).toEqual([
        { status_id: 107, erwartet: { status_id: 102 } },
        { status_id: 107 },
      ]),
    );
  });

  it('fremder Wechsel verworfen: nichts wird geschrieben, die Zeile ist wieder frei', async () => {
    const bodies = await fremderWechsel();
    await userEvent.click(await screen.findByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() =>
      expect(
        within(fahrzeugZeile('83-1')).getByRole('button', {
          name: /^Status von 83-1 ändern/,
          hidden: true,
        }),
      ).toBeEnabled(),
    );
    expect(bodies).toHaveLength(1);
    expect(fahrzeugZeile('83-1').querySelector('[data-fehler]')).toBeNull();
  });

  it('„Aus Einheit lösen“ lädt bis zur Antwort am ⋮, nur an seiner Zeile', async () => {
    server.use(
      http.delete('/api/incidents/1/units/10/vehicles/30', async () => {
        await delay('infinite');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();
    await userEvent.click(within(await oeffneFahrzeugMenue('83-1')).getByText('Aus Einheit lösen'));
    await waitFor(() =>
      expect(
        within(fahrzeugZeile('83-1')).getByRole('button', { name: /Aktionen zu Fahrzeug 83-1/ }),
      ).toHaveClass('ant-btn-loading'),
    );
    expect(
      within(fahrzeugZeile('83-2')).getByRole('button', { name: 'Aktionen zu Fahrzeug 83-2' }),
    ).not.toHaveClass('ant-btn-loading');
  });
});

/**
 * Rückweg und gehaltene Zeile (LLH-1722, Spec `einheit-ansicht`, „Lösen in der Einheit
 * zurücknehmen“; `bedien-muster`, „Gelöste Zeile hält ihre Stelle“): die Zeile des gelösten
 * Fahrzeugs bleibt als „Gelöst · Rückgängig“ stehen, die Besatzung gedämpft darunter; der
 * nächste Tipp an derselben Stelle trifft die träge Marke, nicht das nächste Fahrzeug.
 */
describe('FahrzeugeBesatzung · Rückweg nach dem Lösen (LLH-1722)', () => {
  function mitschnitt() {
    const aufrufe: string[] = [];
    server.use(
      http.delete('/api/incidents/1/units/10/vehicles/:efId', ({ params }) => {
        aufrufe.push(`DELETE ${params.efId}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.put('/api/incidents/1/units/10/vehicles/:efId', ({ params, request }) => {
        aufrufe.push(`PUT ${params.efId}${new URL(request.url).search}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    return aufrufe;
  }

  it('die gelöste Zeile steht als „Gelöst“ mit „Rückgängig“, die Besatzung gedämpft darunter', async () => {
    mitschnitt();
    zeige();
    await userEvent.click(within(await oeffneFahrzeugMenue('83-1')).getByText('Aus Einheit lösen'));
    const marke = await within(gruppe('Fahrzeug 83-1')).findByRole('button', {
      name: '83-1 gelöst',
    });
    expect(marke).toHaveAttribute('aria-disabled', 'true');
    expect(
      within(gruppe('Fahrzeug 83-1')).getByRole('button', {
        name: 'Rückgängig: 83-1 zurück in die Einheit',
      }),
    ).toBeInTheDocument();
    // Die Besatzung steht weiter unter dem Platzhalter, ohne Menüs.
    expect(namenIn(gruppe('Fahrzeug 83-1'))).toEqual(['Anna Führer', 'Clara Unter', 'Bernd Mann']);
    expect(
      within(gruppe('Fahrzeug 83-1')).queryAllByRole('button', { name: /^Aktionen zu Person/ }),
    ).toHaveLength(0);
    expect(await screen.findByText('83-1 aus Einheit gelöst')).toBeInTheDocument();
  });

  it('zwei Tipps an der Stelle des ⋮ lösen nur ein Fahrzeug', async () => {
    const aufrufe = mitschnitt();
    zeige();
    await userEvent.click(within(await oeffneFahrzeugMenue('83-1')).getByText('Aus Einheit lösen'));
    const marke = await within(gruppe('Fahrzeug 83-1')).findByRole('button', {
      name: '83-1 gelöst',
    });
    await userEvent.click(marke);
    await userEvent.click(marke);
    expect(aufrufe).toEqual(['DELETE 30']);
    // Das Menü, das gelöst hat, schließt (sein Trigger bleibt unsichtbar stehen, darum steht es in
    // jsdom im Ausblenden); die Marke öffnet keines.
    expect(
      document.querySelectorAll('.ant-dropdown:not(.ant-dropdown-hidden):not(.ant-slide-up-leave)'),
    ).toHaveLength(0);
  });

  it('„Rückgängig“ in der Zeile ordnet mit `nur_wenn_frei` wieder zu', async () => {
    const aufrufe = mitschnitt();
    zeige();
    await userEvent.click(within(await oeffneFahrzeugMenue('83-1')).getByText('Aus Einheit lösen'));
    await userEvent.click(
      await within(gruppe('Fahrzeug 83-1')).findByRole('button', {
        name: 'Rückgängig: 83-1 zurück in die Einheit',
      }),
    );
    await waitFor(() => expect(aufrufe).toEqual(['DELETE 30', 'PUT 30?nur_wenn_frei=1']));
  });

  it('„Rückgängig“ im Hinweis geht denselben Weg', async () => {
    const aufrufe = mitschnitt();
    zeige();
    await userEvent.click(within(await oeffneFahrzeugMenue('83-1')).getByText('Aus Einheit lösen'));
    const hinweis = (await screen.findByText('83-1 aus Einheit gelöst')).closest(
      '.ant-message-notice',
    ) as HTMLElement;
    await userEvent.click(within(hinweis).getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(aufrufe).toEqual(['DELETE 30', 'PUT 30?nur_wenn_frei=1']));
  });

  it('steht das Fahrzeug inzwischen in einer anderen Einheit, steht der Grund an der gehaltenen Zeile', async () => {
    mitschnitt();
    server.use(
      http.put('/api/incidents/1/units/10/vehicles/30', () =>
        HttpResponse.json({ error: '83-1 steht inzwischen in Einheit «Gr 2»' }, { status: 409 }),
      ),
    );
    zeige();
    await userEvent.click(within(await oeffneFahrzeugMenue('83-1')).getByText('Aus Einheit lösen'));
    await userEvent.click(
      await within(gruppe('Fahrzeug 83-1')).findByRole('button', {
        name: 'Rückgängig: 83-1 zurück in die Einheit',
      }),
    );
    expect(
      await within(gruppe('Fahrzeug 83-1')).findByText('83-1 steht inzwischen in Einheit «Gr 2»'),
    ).toHaveAttribute('data-fehler');
  });

  /** Wie die Seite: hält die Gründe gegen die sichtbaren Zeilen samt der gehaltenen. */
  function Seite({ e, fahrzeuge }: { e: Einheit; fahrzeuge: readonly EinsatzFahrzeug[] }) {
    const rechte = buildEinheitRechte(true, freigabenFixture(), einsatzFixture());
    const mittel = buildBesatzungMittel(e, [e, GAST], PERSONAL, fahrzeuge, rechte);
    const [gehalten, setGehalten] = useState<ReadonlyMap<number, string>>(() => new Map());
    const errors = useBesatzungErrors(
      mitGehaltenenFahrzeugen(visibleBesatzungRows(e, mittel), gehalten),
    );
    return (
      <>
        <output data-testid="seitenhinweis">{errors.orphaned.length}</output>
        <FahrzeugeBesatzung
          einsatzId={1}
          einheit={e}
          mittel={mittel}
          personal={PERSONAL}
          rechte={rechte}
          listState="daten"
          onSetFuehrer={() => Promise.resolve()}
          errors={errors}
          onGehalten={setGehalten}
        />
      </>
    );
  }

  it('fällt 83-1 aus der Quelle, hält seine Zeile die Stelle, und ein abgelehntes Rückgängig steht einmal', async () => {
    mitschnitt();
    server.use(http.get('/api/vehicle-statuses', () => HttpResponse.json(KATALOG)));
    const reihenfolge = () =>
      screen.getAllByRole('group', { name: /^Fahrzeug / }).map((g) => g.getAttribute('aria-label'));
    const { rerender } = renderMitProviders(<Seite e={einheit()} fahrzeuge={FAHRZEUGE} />);
    await screen.findByRole('group', { name: 'Fahrzeug 83-1' });
    const vorher = reihenfolge();
    await userEvent.click(within(await oeffneFahrzeugMenue('83-1')).getByText('Aus Einheit lösen'));
    await within(gruppe('Fahrzeug 83-1')).findByRole('button', { name: '83-1 gelöst' });

    // Die Quelle zeigt 83-1 nicht mehr: es hängt an keiner Einheit, seine Besatzung bleibt in ihr.
    const ohne83_1 = einheit({
      fahrzeug_mitglieder: einheit().fahrzeug_mitglieder.filter((m) => m.ef_id !== 30),
    });
    const fahrzeugeOhne = FAHRZEUGE.map((f) => (f.id === 30 ? { ...f, einheit_id: null } : f));
    rerender(<Seite e={ohne83_1} fahrzeuge={fahrzeugeOhne} />);
    expect(reihenfolge()).toEqual(vorher);
    const zeile = gruppe('Fahrzeug 83-1');
    expect(zeile).toHaveAttribute('data-geloest');
    expect(namenIn(zeile)).toEqual(['Anna Führer', 'Clara Unter', 'Bernd Mann']);
    // Besatzungsangabe, Statuswahl und Übernehmen stehen unsichtbar an ihrem Platz: die Höhe bleibt.
    expect(zeile.querySelector('[data-lfh="einheit-besatzung"]')).not.toBeNull();
    expect(
      within(zeile).getByText('Personal der Einheit übernehmen').closest('span[style]'),
    ).toHaveStyle({ visibility: 'hidden' });
    // Die Besatzung steht nicht zusätzlich unter „Ohne Fahrzeug“.
    const ohne = screen.queryByRole('group', { name: 'Ohne Fahrzeug' });
    expect(ohne == null ? [] : namenIn(ohne)).not.toContain('Anna Führer');

    server.use(
      http.put('/api/incidents/1/units/10/vehicles/30', () =>
        HttpResponse.json({ error: '83-1 steht inzwischen in Einheit «Gr 2»' }, { status: 409 }),
      ),
    );
    await userEvent.click(
      within(zeile).getByRole('button', { name: 'Rückgängig: 83-1 zurück in die Einheit' }),
    );
    expect(
      await within(zeile).findByText('83-1 steht inzwischen in Einheit «Gr 2»'),
    ).toHaveAttribute('data-fehler');
    expect(screen.getAllByText('83-1 steht inzwischen in Einheit «Gr 2»')).toHaveLength(1);
    expect(screen.getByTestId('seitenhinweis')).toHaveTextContent('0');
  });

  it('nach „Aus Einheit lösen“ einer Person: Rückgängig ordnet zu, beim Einheitsführer samt Führung', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.delete(
        '/api/incidents/1/units/10/personnel/:epId',
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.put('/api/incidents/1/units/10/personnel/:epId', ({ params, request }) => {
        aufrufe.push(`PUT ${params.epId}${new URL(request.url).search}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();
    await userEvent.click(within(await oeffneMenue('Anna Führer')).getByText('Aus Einheit lösen'));
    const hinweis = (await screen.findByText('Anna Führer aus Einheit gelöst')).closest(
      '.ant-message-notice',
    ) as HTMLElement;
    await userEvent.click(within(hinweis).getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(aufrufe).toEqual(['PUT 1?nur_wenn_frei=1&als_fuehrer=1']));
  });

  it('nach „Vom Fahrzeug lösen“: Rückgängig setzt die Person wieder auf ihr Fahrzeug', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.delete(
        '/api/incidents/1/vehicles/30/crew/3',
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.put('/api/incidents/1/vehicles/:efId/crew/:epId', ({ params, request }) => {
        aufrufe.push(`PUT ${params.efId}/${params.epId}${new URL(request.url).search}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();
    await userEvent.click(within(await oeffneMenue('Clara Unter')).getByText('Vom Fahrzeug lösen'));
    const hinweis = (await screen.findByText('Clara Unter vom Fahrzeug gelöst')).closest(
      '.ant-message-notice',
    ) as HTMLElement;
    await userEvent.click(within(hinweis).getByRole('button', { name: 'Rückgängig' }));
    // Nimmt sie keinem anderen Fahrzeug weg (LLH-1924).
    await waitFor(() => expect(aufrufe).toEqual(['PUT 30/3?nur_wenn_frei=1']));
  });
});

describe('FahrzeugeBesatzung · Personal der Einheit übernehmen (LLH-1267)', () => {
  const uebernehmenKnopf = (funkrufname: string) =>
    within(fahrzeugZeile(funkrufname)).getByRole('button', {
      name: 'Personal der Einheit übernehmen',
    });

  it('je Fahrzeug: der Dialog schlägt die freien Kräfte der Einheit vor, Übernehmen schickt sie in einem Schritt', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/vehicles/31/crew', async ({ request }) => {
        bodies.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige({
      personal: [...PERSONAL, person(7, 'Gerd Unter', { staerke_position: 'unterfuehrer' })],
    });
    expect(uebernehmenKnopf('83-1')).toBeEnabled();
    await userEvent.click(uebernehmenKnopf('83-2'));
    const dialog = await screen.findByRole('dialog', { name: 'Personal der Einheit auf 83-2' });
    // Nur die freien Kräfte der Einheit: nicht wer sitzt, nicht wer auf fremdem Fahrzeug fährt.
    expect(
      within(dialog)
        .getAllByRole('checkbox')
        .map((c) => c.closest('label')?.textContent),
    ).toEqual(['Gerd UnterUnterführer', 'Dora Ohne']);
    expect(within(dialog).getByRole('checkbox', { name: /Gerd Unter/ })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: /Dora Ohne/ })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(bodies).toEqual([{ ep_ids: [7, 4] }]));
  });

  it('die Vorwahl zählt die sitzende Besatzung gegen das Soll, der Einheitsführer steht vorn', async () => {
    // 83-1: Soll 1/1/4, es sitzen F, UF, M. Frei sind ein Unterführer, Dora und der Führer der
    // Einheit (ohne Position, als Mannschaft); drei Mannschaftsplätze sind offen, der UF-Platz nicht.
    zeige({
      e: einheit({ fuehrer_id: 8 }),
      personal: [
        ...PERSONAL,
        person(7, 'Gerd Unter', { staerke_position: 'unterfuehrer' }),
        person(8, 'Zora Leitung'),
      ],
    });
    await userEvent.click(uebernehmenKnopf('83-1'));
    const dialog = await screen.findByRole('dialog', { name: 'Personal der Einheit auf 83-1' });
    expect(
      within(dialog)
        .getAllByRole('checkbox')
        .map((c) => c.closest('label')?.textContent),
    ).toEqual(['Zora Leitung', 'Gerd UnterUnterführer', 'Dora Ohne']);
    expect(within(dialog).getByRole('checkbox', { name: /Zora Leitung/ })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: /Gerd Unter/ })).not.toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: /Dora Ohne/ })).toBeChecked();
  });

  it('nach dem Übernehmen ist ein alter Grund an der Person geräumt', async () => {
    server.use(
      http.post('/api/incidents/1/vehicles/31/crew', () =>
        HttpResponse.json({ error: 'Fahrzeug ist storniert' }, { status: 409 }),
      ),
      http.post('/api/incidents/1/vehicles/30/crew', () => new HttpResponse(null, { status: 204 })),
    );
    zeige();
    await userEvent.click(within(await oeffneMenue('Dora Ohne')).getByText('Auf 83-2'));
    expect(
      await within(personZeile('Dora Ohne')).findByText('Fahrzeug ist storniert'),
    ).toBeVisible();
    await userEvent.click(uebernehmenKnopf('83-1'));
    const dialog = await screen.findByRole('dialog', { name: 'Personal der Einheit auf 83-1' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(within(paneel()).queryByText('Fahrzeug ist storniert')).toBeNull());
  });

  it('ohne freie Kräfte der Einheit gesperrt, der Grund steht daneben', () => {
    zeige({
      personal: PERSONAL.map((p) => (p.id === 4 ? { ...p, fahrzeug_id: 31 } : p)),
    });
    expect(uebernehmenKnopf('83-1')).toBeDisabled();
    expect(fahrzeugZeile('83-1')).toHaveTextContent('keine freien Kräfte der Einheit');
  });

  it('ohne Freigabe Fahrzeuge oder Personal (keine Besatzung) fehlt der Knopf', () => {
    const { unmount } = zeige({ freigaben: freigabenFixture({ fahrzeuge: { zugriff: false } }) });
    expect(
      within(paneel()).queryByRole('button', { name: 'Personal der Einheit übernehmen' }),
    ).toBeNull();
    unmount();
    zeige({ freigaben: freigabenFixture({ personal: { zugriff: false } }) });
    expect(
      within(paneel()).queryByRole('button', { name: 'Personal der Einheit übernehmen' }),
    ).toBeNull();
  });
});

describe('FahrzeugeBesatzung · Listen laden oder fehlen', () => {
  it('Ladezustand: benannt, ohne Zeilen und ohne Menüs', () => {
    zeige({ listState: 'laden' });
    expect(screen.getByLabelText('Fahrzeuge und Besatzung wird geladen')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(paneel().querySelectorAll('[data-lfh="einheit-person"]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /^Aktionen zu Person / })).toBeNull();
  });

  it('Fehlerzustand: Alarm mit „Erneut abrufen“, Mitglieder flach ohne Besatzungswege', async () => {
    const { onReload } = zeige({ listState: 'fehler' });
    const alarm = within(paneel()).getByRole('alert');
    await userEvent.click(within(alarm).getByRole('button', { name: 'Erneut abrufen' }));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(namenIn(paneel())).toEqual([
      'Anna Führer',
      'Bernd Mann',
      'Clara Unter',
      'Dora Ohne',
      'Emil Fremdfahrer',
    ]);
    expect(screen.queryByRole('group', { name: 'Ohne Fahrzeug' })).toBeNull();
    expect(eintraege(await oeffneMenue('Dora Ohne'))).toEqual([
      'Als Einheitsführer',
      'Aus Einheit lösen',
    ]);
  });
});

describe('FahrzeugeBesatzung · ohne Schreibrecht (D14)', () => {
  it('Beobachter: keine Menüs, keine Lösen-Knöpfe, FMS als Wort, Links bleiben', () => {
    zeige({ darfSchreiben: false });
    expect(within(paneel()).queryAllByRole('button', { name: /^Aktionen zu Person/ })).toHaveLength(
      0,
    );
    expect(within(paneel()).queryByRole('button', { name: 'Aus Einheit lösen' })).toBeNull();
    expect(
      within(paneel()).queryAllByRole('button', { name: /^Aktionen zu Fahrzeug/ }),
    ).toHaveLength(0);
    expect(
      within(paneel()).queryByRole('button', { name: 'Personal der Einheit übernehmen' }),
    ).toBeNull();
    expect(within(paneel()).queryByRole('button', { name: /^Status von/ })).toBeNull();
    expect(fahrzeugZeile('83-1')).toHaveTextContent('Frei auf Wache');
    expect(within(paneel()).getByRole('link', { name: 'Anna Führer' })).toBeInTheDocument();
  });
});

describe('FahrzeugeBesatzung · Kontextmenü (LLH-1599)', () => {
  it('Rechtsklick auf eine Person zeigt die Einträge ihres ⋮; die Wahl wirkt wie dort', async () => {
    const bodies: string[] = [];
    server.use(
      http.post('/api/incidents/1/vehicles/:efId/crew', ({ params }) => {
        bodies.push(String(params.efId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();
    const ausDemMenue = eintraegeVon(await oeffneMenue('Dora Ohne'));
    await userEvent.keyboard('{Escape}');

    const zeile = personZeile('Dora Ohne');
    const kontext = await oeffneKontextmenue(zeile);
    expect(kontext).toHaveAttribute('aria-label', 'Aktionen zu Person Dora Ohne');
    expect(eintraegeVon(kontext)).toEqual(ausDemMenue);
    await userEvent.click(within(kontext).getByRole('menuitem', { name: 'Auf 83-2' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
  });

  it('Rechtsklick auf den Namens-Link lässt das Browsermenü', () => {
    zeige();
    const link = within(personZeile('Dora Ohne')).getByRole('link', { name: 'Dora Ohne' });
    erwarteBrowsermenue(link);
  });

  it('ohne Schreibrecht hat die Person keine Aktion, das Browsermenü bleibt', () => {
    zeige({ darfSchreiben: false });
    erwarteBrowsermenue(personZeile('Dora Ohne'));
  });
});

describe('FahrzeugeBesatzung – markiertes Mittel (LLH-2559)', () => {
  it('hebt die Zeile des markierten Fahrzeugs und der markierten Person hervor', async () => {
    zeige({ markiert: 'ep-2' });
    await screen.findByText('Bernd Mann');
    expect(personZeile('Bernd Mann')).toHaveClass('zeile-hervorgehoben');
    expect(personZeile('Bernd Mann')).toHaveAttribute('data-mittel', 'ep-2');
    expect(personZeile('Anna Führer')).not.toHaveClass('zeile-hervorgehoben');
  });

  it('ohne Markierung ist keine Zeile hervorgehoben', async () => {
    zeige();
    await screen.findByText('Bernd Mann');
    expect(document.querySelector('.zeile-hervorgehoben')).toBeNull();
  });
});

describe('FahrzeugeBesatzung – Helfer-App (LLH-2393, seit LLH-2559 im Arbeitsplatz)', () => {
  const helfer = (id: number, personId: number, state: string, phone?: string) => ({
    id,
    state,
    display_name: `Gerät ${id}`,
    person: { id: personId, name: 'egal' },
    phone,
    created_at: '2026-12-03 10:00:00',
    expires_at: '2026-12-03 20:00:00',
    is_tracker: false,
    paused: false,
    person_requested: false,
    wants_tracking: false,
  });
  const uebersicht = (helpers: unknown[]) => ({
    enrollment_open: false,
    helpers,
    person_tracking_allowed: true,
  });

  it('aktiver Helfer: Zeichen am Namen, Telefon als tel:-Link, „kein Telefon“ ohne Nummer', async () => {
    server.use(
      http.get('/api/incidents/1/helpers', () =>
        HttpResponse.json(
          uebersicht([
            helfer(1, 2, 'aktiv', '0151 000/000-00'),
            helfer(2, 3, 'aktiv'),
            helfer(3, 4, 'unbestaetigt', '0151 111 111'),
          ]),
        ),
      ),
    );
    zeige({ helferLesbar: true });
    const link = await screen.findByRole('link', { name: '0151 000/000-00' });
    expect(link).toHaveAttribute('href', 'tel:015100000000');
    expect(personZeile('Bernd Mann')).toContainElement(link);
    expect(
      within(personZeile('Bernd Mann')).getByRole('img', { name: 'Helfer-App' }),
    ).toBeInTheDocument();
    expect(within(personZeile('Clara Unter')).getByText('kein Telefon')).toBeInTheDocument();
    // ohne Helfer und mit nicht aktivem Helfer: unverändert
    for (const name of ['Anna Führer', 'Dora Ohne']) {
      expect(within(personZeile(name)).queryByRole('img', { name: 'Helfer-App' })).toBeNull();
      expect(within(personZeile(name)).queryByText('kein Telefon')).toBeNull();
    }
  });

  it('ohne Leitungsrecht: die Helfer werden gar nicht erst abgefragt', async () => {
    let abgefragt = false;
    server.use(
      http.get('/api/incidents/1/helpers', () => {
        abgefragt = true;
        return HttpResponse.json(uebersicht([helfer(1, 2, 'aktiv', '0151 1')]));
      }),
    );
    zeige();
    await screen.findByText('Bernd Mann');
    await new Promise((r) => setTimeout(r, 50));
    expect(abgefragt).toBe(false);
    expect(screen.queryByRole('img', { name: 'Helfer-App' })).toBeNull();
  });

  it('403 der Helferabfrage: nichts, keine Meldung', async () => {
    let abgefragt = false;
    server.use(
      http.get('/api/incidents/1/helpers', () => {
        abgefragt = true;
        return HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
      }),
    );
    zeige({ helferLesbar: true });
    await waitFor(() => expect(abgefragt).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('img', { name: 'Helfer-App' })).toBeNull();
    expect(screen.queryByText(/Berechtigung/)).toBeNull();
  });
});
