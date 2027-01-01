import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import EtbEntwurfsTabs from '../../etb/entwuerfe/EtbEntwurfsTabs';
import {
  entwuerfeLaden,
  entwuerfeLeerenFuerTests,
  entwuerfeRaeumen,
  entwurfSpeichern,
  patchZustand,
} from '../../etb/entwuerfe/entwurfStore';
import type { EtbEntwurf } from '../../etb/entwuerfe/entwurfModell';
import { resetUnterwegsFuerTests } from '../../etb/entwuerfe/unterwegs';
import { useEntwurfsDateien } from '../../etb/entwuerfe/useEntwurfsDateien';
import { useStandardRufname } from '../../etb/useStandardRufname';
import { queueLaden, queueLeerenFuerTests } from '../../offline/queue';
import { useEtbErfassung } from '../../offline/useEtbErfassung';
import { FakeEventSource } from '../../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { findeToast } from '../../test/toast';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { setzeViewportBreite, setzeViewportHoehe } from '../../test/viewport';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import Rahmen from './Rahmen';

/**
 * Vom Druck auf „Eintragen“ bis zur Antwort, über Seiten, Fenster und Neuladen hinweg: Schreibzeile und
 * die echten Reiter des ETB an denselben Entwürfen, dazu ein Server mit der Regel des echten.
 */

vi.mock('../../einsatz/useModulZaehler', async (original) => ({
  ...(await original<typeof import('../../einsatz/useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
vi.mock('../../hilfe/HilfeSeitenleisteProvider', () => ({
  useHilfeSeitenleiste: () => ({ oeffneHilfe: () => undefined, offen: false }),
}));
vi.mock('../schrift', () => ({ loadLebenslinieSchrift: () => Promise.resolve() }));

type Eintrag = Record<string, unknown> & { client_id: string; inhalt: string };

let einsatz: EinsatzAnzeige;
let isHandy: boolean;
/** Was im Tagebuch steht. */
let tagebuch: Eintrag[];
let uploads: number;
/** Vor der Antwort auf die wievielte Datei und den wievielten Druck; ohne Angabe antwortet er gleich. */
let vorDatei: (nr: number) => Promise<void> | undefined;
/** `null`: Der Eintrag steht, die Antwort kommt nie an. */
let vorEintrag: (nr: number) => Promise<Response | void> | Response | null | undefined;
/** Nummern, die der Server nicht (mehr) kennt. */
let verfallen: number[];

const KONFLIKT =
  'client_id bereits für einen anderen Eintrag verwendet: dieser Wortlaut ist nicht erfasst. Erneut senden legt ihn als eigenen Eintrag an.';

beforeEach(async () => {
  localStorage.clear();
  await entwuerfeLeerenFuerTests();
  await queueLeerenFuerTests();
  resetUnterwegsFuerTests();
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  isHandy = false;
  setzeViewportBreite(1440);
  setzeViewportHoehe(900);
  einsatz = einsatzFixture({ id: 7, bezeichnung: 'Starkregen', einsatzart: 'uebung' });
  tagebuch = [];
  uploads = 0;
  vorDatei = () => undefined;
  vorEintrag = () => undefined;
  verfallen = [];
  let drucke = 0;
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/incidents', () => HttpResponse.json([einsatz])),
    http.get('/api/incidents/:id', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/:id/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
    http.get('/api/incidents/:id/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/:id/units', () => HttpResponse.json([])),
    http.get('/api/user-settings', () =>
      HttpResponse.json({
        eintraege: { etb_standard_rufname: JSON.stringify({ von: 'ELW 1', an: 'ELW 1' }) },
      }),
    ),
    http.get('/api/etb-snippets', () => HttpResponse.json([])),
    http.post('/api/incidents/7/etb/attachments', async () => {
      uploads += 1;
      const nr = uploads;
      await vorDatei(nr);
      return HttpResponse.json([{ id: 40 + nr, dateiname: 'x' }], { status: 201 });
    }),
    // Wie `ist_derselbe_eintrag` und `pruefe_anhaenge` in `crates/lifeline-einsatz/src/etb/repo.rs`.
    http.post('/api/incidents/7/etb', async ({ request }) => {
      const e = (await request.json()) as Eintrag;
      drucke += 1;
      const vorweg = vorEintrag(drucke);
      const antwort = await vorweg;
      if (antwort) return antwort;
      const ids = (x: Eintrag) => JSON.stringify([...((x.anhang_ids as number[]) ?? [])].sort());
      const da = tagebuch.find((x) => x.client_id === e.client_id);
      if (da)
        return da.inhalt === e.inhalt && ids(da) === ids(e)
          ? HttpResponse.json(da, { status: 201 })
          : HttpResponse.json({ error: KONFLIKT }, { status: 409 });
      if (((e.anhang_ids as number[]) ?? []).some((id) => verfallen.includes(id)))
        return HttpResponse.json({ error: 'Anhang unbekannt' }, { status: 400 });
      const neu = { ...e, id: 900 + tagebuch.length, lfd_nr: 168 + tagebuch.length };
      tagebuch.push(neu);
      return vorweg === null
        ? new Promise<Response>(() => {})
        : HttpResponse.json(neu, { status: 201 });
    }),
  );
});
afterEach(() => setzeOnline(true));

const NAV = ['einsatzdaten', 'etb/druck'];
const Wege = () =>
  NAV.map((modul) => (
    <Link key={modul} to={`/einsaetze/7/${modul}`}>
      Nach {modul}
    </Link>
  ));

/**
 * Die Reiter der bisherigen Seite des ETB, wie `EtbPage` sie stellt: Im bisherigen Rahmen, etwa in einem
 * anderen Tab, schreibt sie an denselben Entwürfen. Hier stehen sie, wo der Rahmen keine Schreibzeile hat.
 */
function Etb() {
  const { erfassen } = useEtbErfassung(7, 1);
  const rufname = useStandardRufname();
  const dateien = useEntwurfsDateien();
  const [behalten, setBehalten] = useState(false);
  return (
    <>
      <EtbEntwurfsTabs
        einsatzId={7}
        erfassen={async (e) => void (await erfassen(e))}
        bausteine={[]}
        einsatz={einsatz}
        rufname={rufname}
        werteBehalten={behalten}
        onWerteBehaltenChange={setBehalten}
        dateien={dateien}
      />
      <Wege />
    </>
  );
}

async function renderRahmen(modul = 'einsatzdaten') {
  const ansicht = renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route path="/einsaetze/:id" element={<Rahmen einsatzId={7} />}>
            <Route path="etb/druck" element={<Etb />} />
            <Route path="*" element={<Wege />} />
          </Route>
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${modul}` },
  );
  await screen.findByRole('link', { name: 'Nach etb/druck' });
  await waitFor(() =>
    expect(document.querySelector('.ll-rahmen-einsatz')).toHaveTextContent('Starkregen'),
  );
  return ansicht;
}
/** Neu geladen: Der Tab weiß nur noch, was auf dem Gerät liegt. */
async function reload(ansicht: { unmount: () => void }, modul?: string) {
  ansicht.unmount();
  resetUnterwegsFuerTests();
  return renderRahmen(modul);
}

/** Hält an, bis der Test freigibt. */
function hold() {
  let release = () => {};
  const warten = new Promise<void>((r) => (release = r));
  return { warten, release: () => act(async () => release()) };
}

const text = () => screen.findByRole('textbox', { name: 'Text' });
const von = () => screen.findByRole('combobox', { name: 'Von' });
const taste = () => screen.getByRole('button', { name: /^(Trotzdem e|E)intragen$/ });
const oeffner = () => screen.findByRole('button', { name: /^(Eintragen|Schließen), / });
const press = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const go = (modul: string) => userEvent.click(screen.getByRole('link', { name: `Nach ${modul}` }));
const eintraege = () => tagebuch.map((e) => e.inhalt);
/** Lässt Antworten und Schreibaufträge auslaufen, wo gerade nichts geschehen soll. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 100)));

const datei = (name: string, inhalt = 'abc') =>
  new File([inhalt], name, { type: 'image/jpeg', lastModified: 1 });
/** Öffnet die Dateiwahl der Schreibzeile und liefert ihr Eingabefeld. */
const openWahl = async () => {
  if (!screen.queryByRole('button', { name: 'Datei wählen' })) await press('Dazu');
  await press('Datei wählen');
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
};
const waehle = async (...namen: string[]) =>
  userEvent.upload(
    await openWahl(),
    namen.map((n) => datei(n)),
  );
/** Die Namen der Dateien, die an der Schreibzeile stehen. */
const dateien = () =>
  within(screen.queryByRole('list', { name: 'Dateien' }) ?? document.createElement('p'))
    .queryAllByRole('listitem')
    .map((d) => d.firstElementChild?.textContent);
const write = async (inhalt: string) => {
  if (isHandy) await userEvent.click(await oeffner());
  await userEvent.type(await von(), 'EA Nord');
  await userEvent.type(await text(), inhalt);
};

/* Das ETB. */
const feld = () => screen.findByPlaceholderText(/Inhalt/);
const erfassen = () => screen.getByRole('button', { name: /(E|e)rfassen$/ });
const writeEtb = async (inhalt: string) => {
  await userEvent.type(await screen.findByRole('combobox', { name: 'Von' }), 'EA Nord{Enter}');
  await userEvent.type(await feld(), inhalt);
};
/** Öffnet dort die Dateiwahl und liefert ihr Eingabefeld. */
const openWahlEtb = async () => {
  await press(/^(Anhang|Datei wählen)$/);
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
};
const waehleEtb = async (name: string) => userEvent.upload(await openWahlEtb(), datei(name));
const listeEtb = () => screen.queryByRole('list', { name: 'Gewählte Anhänge' });

const nein = () => HttpResponse.json({ error: 'Nein' }, { status: 422 });
const platte = async () => (await entwuerfeLaden(1, 7)).map((e) => e.inhalt);

const entwurf = (over: Partial<EtbEntwurf> = {}): EtbEntwurf => ({
  id: 'e-1',
  benutzer_id: 1,
  einsatz_id: 7,
  inhalt: 'Pegelfoto',
  typ: 'meldung',
  von: 'EA Nord',
  erstellt_at: '2026-05-29T09:00:00Z',
  geaendert_at: '2026-05-29T09:00:00Z',
  ...over,
});

describe('Was hinausgeht, steht auf keiner Fläche noch einmal', () => {
  it('mit Datei gesendet und ins ETB gewechselt: Dort lässt er sich weder ändern noch senden', async () => {
    const upload = hold();
    vorDatei = () => upload.warten;
    await renderRahmen();
    await write('Pegelfoto');
    await waehle('a.jpg');
    await userEvent.click(taste());
    await waitFor(() => expect(uploads).toBe(1));
    await go('etb/druck');
    expect(await feld()).toHaveValue('');
    await settle();
    expect(screen.queryByText('Pegelfoto')).toBeNull();
    await upload.release();
    await waitFor(() => expect(eintraege()).toEqual(['Pegelfoto']));
    await settle();
    expect(await feld()).toHaveValue('');
    expect(screen.queryByText('Pegelfoto')).toBeNull();
    expect(await entwuerfeLaden(1, 7)).toEqual([]);
  });

  it('auch in einem neuen Rahmen nicht, etwa nach dem Wechsel des Einsatzes', async () => {
    const antwort = hold();
    vorEintrag = () => antwort.warten;
    const ansicht = await renderRahmen();
    await write('Pumpe');
    await userEvent.click(taste());
    await waitFor(async () => expect(await text()).toHaveValue(''));
    ansicht.unmount();
    await renderRahmen();
    expect(await text()).toHaveValue('');
    expect(screen.queryByRole('button', { name: /beiseite/ })).toBeNull();
    await antwort.release();
    await waitFor(() => expect(eintraege()).toEqual(['Pumpe']));
  });

  it('dort abgelehnt, steht er im ETB als Entwurf da', async () => {
    const antwort = hold();
    vorEintrag = () =>
      antwort.warten.then(() => HttpResponse.json({ error: 'Nein' }, { status: 422 }));
    await renderRahmen();
    await write('Pumpe');
    await userEvent.click(taste());
    await waitFor(async () => expect(await text()).toHaveValue(''));
    await go('etb/druck');
    expect(await feld()).toHaveValue('');
    await antwort.release();
    await userEvent.click(await screen.findByRole('tab', { name: /Pumpe/ }));
    expect(await feld()).toHaveValue('Pumpe');
  });

  it('im ETB gesendet, noch beim Hochladen: Die Schreibzeile zeigt ihn nicht', async () => {
    const upload = hold();
    vorDatei = () => upload.warten;
    await renderRahmen('etb/druck');
    await writeEtb('Pegelfoto');
    await waehleEtb('a.jpg');
    await userEvent.click(erfassen());
    await waitFor(() => expect(uploads).toBe(1));
    await go('einsatzdaten');
    expect(await text()).toHaveValue('');
    expect(screen.queryByRole('button', { name: /beiseite/ })).toBeNull();
    await upload.release();
    await waitFor(() => expect(eintraege()).toEqual(['Pegelfoto']));
    await settle();
    expect(await text()).toHaveValue('');
    expect(screen.queryByRole('button', { name: /beiseite/ })).toBeNull();
    expect(await entwuerfeLaden(1, 7)).toEqual([]);
  });

  it('im ETB gesendet und abgelehnt, steht er in der Schreibzeile wieder da', async () => {
    const antwort = hold();
    vorEintrag = () =>
      antwort.warten.then(() => HttpResponse.json({ error: 'Nein' }, { status: 422 }));
    await renderRahmen('etb/druck');
    await writeEtb('Pumpe{Enter}');
    await go('einsatzdaten');
    expect(await text()).toHaveValue('');
    expect(screen.queryByRole('button', { name: /beiseite/ })).toBeNull();
    await antwort.release();
    await press('1 beiseite');
    expect(await text()).toHaveValue('Pumpe');
  });
});

describe('Neu geladen, bevor die Antwort da war', () => {
  it('gilt die hochgeladene Datei als vorhanden, und derselbe Eintrag bleibt einer', async () => {
    vorEintrag = (nr) => (nr === 1 ? null : undefined);
    const ansicht = await renderRahmen();
    await write('Pegelfoto');
    await waehle('a.jpg');
    await userEvent.click(taste());
    await waitFor(() => expect(eintraege()).toEqual(['Pegelfoto']));
    await reload(ansicht);
    await waitFor(async () => expect(await text()).toHaveValue('Pegelfoto'));
    expect(screen.queryByText(/Nach dem Neuladen/)).toBeNull();
    expect(dateien()).toEqual(['a.jpg']);
    expect(screen.getByText('3 B')).toBeVisible();
    await userEvent.click(taste());
    await waitFor(async () => expect(await text()).toHaveValue(''));
    await waitFor(async () => expect(await entwuerfeLaden(1, 7)).toEqual([]));
    expect(eintraege()).toEqual(['Pegelfoto']);
    expect(uploads).toBe(1);
  });

  it('dasselbe im ETB', async () => {
    vorEintrag = (nr) => (nr === 1 ? null : undefined);
    const ansicht = await renderRahmen('etb/druck');
    await writeEtb('Pegelfoto');
    await waehleEtb('a.jpg');
    await userEvent.click(erfassen());
    await waitFor(() => expect(eintraege()).toEqual(['Pegelfoto']));
    await reload(ansicht, 'etb/druck');
    await waitFor(async () => expect(await feld()).toHaveValue('Pegelfoto'));
    expect(listeEtb()).toHaveTextContent('a.jpg · 3 B');
    await userEvent.click(erfassen());
    await waitFor(async () => expect(await feld()).toHaveValue(''));
    await waitFor(async () => expect(await entwuerfeLaden(1, 7)).toEqual([]));
    expect(eintraege()).toEqual(['Pegelfoto']);
    expect(uploads).toBe(1);
  });

  it('war erst eine von zweien oben, fehlt nur die andere; entfernt fehlt die obere auch nicht', async () => {
    vorDatei = (nr) => (nr === 2 ? new Promise(() => {}) : undefined);
    const ansicht = await renderRahmen();
    await write('Zwei Fotos');
    await waehle('a.jpg', 'b.jpg');
    await userEvent.click(taste());
    await waitFor(() => expect(uploads).toBe(2));
    const zweite = await reload(ansicht);
    await screen.findByText('Nach dem Neuladen fehlt: b.jpg');
    expect(dateien()).toEqual(['a.jpg']);
    await press('Entfernen a.jpg');
    await press('Weglassen');
    await reload(zweite);
    await waitFor(async () => expect(await text()).toHaveValue('Zwei Fotos'));
    expect(dateien()).toEqual([]);
    expect(screen.queryByText(/Nach dem Neuladen/)).toBeNull();
    await userEvent.click(taste());
    await waitFor(() => expect(tagebuch).toHaveLength(1));
    expect(tagebuch[0]).not.toHaveProperty('anhang_ids');
  });

  it('kennt der Server die Nummer nicht mehr, fehlt die Datei; neu gewählt geht sie neu hinauf', async () => {
    verfallen = [33];
    await entwurfSpeichern(
      entwurf({
        datei_namen: ['a.jpg'],
        hochgeladen: [{ name: 'a.jpg', size: 3, lastModified: 1, anhang_id: 33 }],
      }),
    );
    const ansicht = await renderRahmen();
    await waitFor(() => expect(dateien()).toEqual(['a.jpg']));
    await userEvent.click(taste());
    await screen.findByText('Nicht eingetragen: Anhang unbekannt');
    expect(screen.getByText('Nach dem Neuladen fehlt: a.jpg')).toBeVisible();
    expect(dateien()).toEqual([]);
    await reload(ansicht);
    await screen.findByText('Nach dem Neuladen fehlt: a.jpg');
    await waehle('a.jpg');
    await userEvent.click(taste());
    await waitFor(() => expect(tagebuch).toHaveLength(1));
    expect(tagebuch[0].anhang_ids).toEqual([41]);
  });

  it('ohne Netz geht er auch mit hochgeladener Datei nicht hinaus und nicht in die Vormerkung', async () => {
    await entwurfSpeichern(
      entwurf({
        datei_namen: ['a.jpg'],
        hochgeladen: [{ name: 'a.jpg', size: 3, lastModified: 1, anhang_id: 33 }],
      }),
    );
    await renderRahmen();
    await waitFor(() => expect(dateien()).toEqual(['a.jpg']));
    act(() => setzeOnline(false));
    await userEvent.click(taste());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ohne Netz geht der Eintrag nicht mit seiner Datei hinaus',
    );
    expect([tagebuch, await queueLaden(1, 7)]).toEqual([[], []]);
  });
});

const SATZ =
  'Aus diesem Entwurf steht schon ein Eintrag im ETB, mit anderem Text oder anderen Dateien.';

describe('Aus diesem Entwurf steht schon ein Eintrag im ETB (409)', () => {
  beforeEach(async () => {
    tagebuch = [{ client_id: 'e-1', inhalt: 'Pumpe', id: 900, lfd_nr: 168 }];
    await entwurfSpeichern(entwurf({ inhalt: 'Pumpe läuft' }));
  });
  afterEach(() => vi.useRealTimers());

  it('die Schreibzeile sagt es, der zweite Druck fällt nicht aus Versehen und legt einen zweiten an', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    let uhr = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => uhr);
    const ansicht = await renderRahmen();
    await waitFor(async () => expect(await text()).toHaveValue('Pumpe läuft'));
    await userEvent.click(await text());
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByRole('alert')).toHaveTextContent(`Nicht eingetragen: ${SATZ}`);
    expect(screen.queryByText(/client_id/)).toBeNull();
    expect(taste()).toHaveTextContent('Trotzdem eintragen');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await settle();
    expect(eintraege()).toEqual(['Pumpe']);
    // Auch geändert und neu geladen steht es noch da: Der andere Eintrag ist ja noch im ETB.
    await userEvent.type(await text(), ' wieder');
    expect(screen.getByRole('alert')).toHaveTextContent(SATZ);
    await reload(ansicht);
    expect(await screen.findByRole('alert')).toHaveTextContent(SATZ);
    expect(taste()).toHaveTextContent('Trotzdem eintragen');
    uhr += UNGEWOEHNLICH_SPERRE_MS;
    await userEvent.click(taste());
    await waitFor(() => expect(eintraege()).toEqual(['Pumpe', 'Pumpe läuft wieder']));
    vi.restoreAllMocks();
  });

  it('hing die Datei schon an jenem, fehlt sie nach dem Neuladen; noch gewählt geht sie neu hinauf', async () => {
    verfallen = [33, 41];
    await patchZustand('e-1', {
      datei_namen: ['a.jpg'],
      hochgeladen: [{ name: 'a.jpg', size: 3, lastModified: 1, anhang_id: 33 }],
    });
    await renderRahmen();
    await waitFor(() => expect(dateien()).toEqual(['a.jpg']));
    await waehle('b.jpg');
    await userEvent.click(taste());
    await screen.findByText(new RegExp(SATZ));
    expect(screen.getByText('Nach dem Neuladen fehlt: a.jpg')).toBeVisible();
    expect(dateien()).toEqual(['b.jpg']);
    await press('Weglassen');
    await userEvent.click(taste());
    await waitFor(() => expect(tagebuch).toHaveLength(2));
    expect(tagebuch[1]).toMatchObject({ inhalt: 'Pumpe läuft', anhang_ids: [42] });
  });

  it('das ETB sagt es ebenso', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    let uhr = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => uhr);
    const ansicht = await renderRahmen('etb/druck');
    await waitFor(async () => expect(await feld()).toHaveValue('Pumpe läuft'));
    await userEvent.type(await feld(), '{Enter}');
    expect(await screen.findByText(new RegExp(`^Nicht erfasst: ${SATZ}`))).toBeVisible();
    expect(screen.queryByText(/client_id/)).toBeNull();
    expect(erfassen()).toHaveTextContent('Trotzdem erfassen');
    await waitFor(() => expect(erfassen()).not.toHaveClass('ant-btn-loading'));
    await userEvent.click(erfassen());
    await settle();
    expect(eintraege()).toEqual(['Pumpe']);
    await reload(ansicht, 'etb/druck');
    expect(await screen.findByText(new RegExp(SATZ))).toBeVisible();
    uhr += UNGEWOEHNLICH_SPERRE_MS;
    await userEvent.click(erfassen());
    await waitFor(() => expect(eintraege()).toEqual(['Pumpe', 'Pumpe läuft']));
    vi.restoreAllMocks();
  });

  it('fehlt dort am Handy auch die Datei, steht nacheinander nur ein Hinweis', async () => {
    setzeViewportBreite(390);
    setzeViewportHoehe(844);
    tagebuch = [{ client_id: 'e-0', inhalt: 'Pumpe', id: 900, lfd_nr: 168 }];
    await entwurfSpeichern(entwurf({ inhalt: 'Pumpe läuft', schon_im_etb: true }));
    await patchZustand('e-1', { datei_namen: ['a.jpg'] });
    await renderRahmen('etb/druck');
    await userEvent.click(await feld());
    const weglassen = () => screen.queryByRole('button', { name: 'Weglassen' });
    expect(await screen.findByText(new RegExp(SATZ))).toBeVisible();
    expect(screen.getByText('Nach dem Neuladen fehlt: a.jpg')).toBeVisible();
    expect(weglassen()).toBeNull();
    await userEvent.click(erfassen());
    expect(await screen.findByText('Nicht erfasst: a.jpg fehlt')).toBeVisible();
    expect(screen.queryByText(new RegExp(SATZ))).toBeNull();
    await userEvent.click(weglassen()!);
    expect(await screen.findByText(new RegExp(SATZ))).toBeVisible();
    await userEvent.click(erfassen());
    await waitFor(() => expect(eintraege()).toEqual(['Pumpe', 'Pumpe läuft']));
  });
});

describe('Die Dateiwahl gehört ihrem Entwurf', () => {
  /** Der vorige Eintrag ist unterwegs, die Dateiwahl für den nächsten offen. */
  const openWaehrendUnterwegs = async (antwort?: Response) => {
    const h = hold();
    vorEintrag = (nr) => (nr === 1 ? h.warten.then(() => antwort as Response) : undefined);
    await renderRahmen();
    await write('Eintrag 1');
    await userEvent.click(taste());
    await waitFor(async () => expect(await text()).toHaveValue(''));
    return { wahl: await openWahl(), release: h.release };
  };
  const handy = () => {
    isHandy = true;
    setzeViewportBreite(390);
    setzeViewportHoehe(844);
  };

  it('am Handy bleibt das Blatt offen, wenn der vorige währenddessen angenommen wird', async () => {
    handy();
    const { wahl, release } = await openWaehrendUnterwegs();
    await release();
    await waitFor(() => expect(eintraege()).toEqual(['Eintrag 1']));
    await screen.findByText(/Nr\. 168 eingetragen/);
    await settle();
    expect(screen.getByRole('textbox', { name: 'Text' })).toBeVisible();
    await userEvent.upload(wahl, datei('b.jpg'));
    expect(dateien()).toEqual(['b.jpg']);
  });

  it('wird er abgelehnt, drängt er sich nicht davor und bekommt die Datei nie', async () => {
    const { wahl, release } = await openWaehrendUnterwegs(nein());
    await release();
    await screen.findByText('Vorheriger Eintrag nicht eingetragen: Nein');
    expect(await text()).toHaveValue('');
    await userEvent.upload(wahl, datei('fuer-2.jpg'));
    expect(dateien()).toEqual(['fuer-2.jpg']);
    await press('Zeigen');
    expect(await text()).toHaveValue('Eintrag 1');
    expect(dateien()).toEqual([]);
  });

  it('abgebrochen gilt wieder das Übliche: Der abgelehnte kommt zurück', async () => {
    const { wahl, release } = await openWaehrendUnterwegs(nein());
    act(() => void wahl.dispatchEvent(new Event('cancel', { bubbles: true })));
    await release();
    await waitFor(async () => expect(await text()).toHaveValue('Eintrag 1'));
  });

  it('kennt der Browser kein Abbrechen, endet sie mit dem nächsten Druck auf der Seite', async () => {
    handy();
    const { release } = await openWaehrendUnterwegs();
    await userEvent.click(await text());
    await release();
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
  });

  it('kommt die Wahl erst danach an, steht die Datei an ihrem Entwurf, auch von einer anderen Seite', async () => {
    await renderRahmen();
    await write('Erster');
    const wahl = await openWahl();
    await press('Neuer Eintrag');
    await userEvent.type(await text(), 'Zweiter');
    await go('etb/druck');
    await feld();
    await userEvent.upload(wahl, datei('a.jpg'));
    await go('einsatzdaten');
    await waitFor(async () => expect(await text()).toHaveValue('Zweiter'));
    expect(dateien()).toEqual([]);
    await press('1 beiseite');
    expect(await text()).toHaveValue('Erster');
    expect(dateien()).toEqual(['a.jpg']);
  });

  it('ist der Entwurf schon hinaus, sagt die Zeile es, statt die Datei zu verschlucken', async () => {
    await renderRahmen();
    await write('Erster');
    const wahl = await openWahl();
    await userEvent.click(taste());
    await waitFor(() => expect(eintraege()).toEqual(['Erster']));
    await userEvent.upload(wahl, datei('a.jpg'));
    expect(await screen.findByText(/a\.jpg nicht angehängt/)).toBeVisible();
    expect(dateien()).toEqual([]);
  });

  it('im ETB drängt sich ein abgelehnter ebenso wenig davor', async () => {
    const h = hold();
    vorEintrag = () => h.warten.then(nein);
    await renderRahmen('etb/druck');
    await writeEtb('Eintrag 1{Enter}');
    await waitFor(async () => expect(await feld()).toHaveValue(''));
    const wahl = await openWahlEtb();
    await h.release();
    await screen.findByRole('tab', { name: /Eintrag 1, nicht erfasst/ });
    expect(wahl.isConnected).toBe(true);
    await userEvent.upload(wahl, datei('fuer-2.jpg'));
    expect(await feld()).toHaveValue('');
    expect(listeEtb()).toHaveTextContent('fuer-2.jpg');
  });
});

describe('Dateien beider Flächen', () => {
  it('im ETB gewählt und in der Schreibzeile gesehen, im ETB entfernt: fehlt danach nicht', async () => {
    await renderRahmen('etb/druck');
    await writeEtb('Foto');
    await waehleEtb('a.jpg');
    await go('einsatzdaten');
    await waitFor(() => expect(dateien()).toEqual(['a.jpg']));
    await go('etb/druck');
    await press('Anhang a.jpg entfernen');
    await go('einsatzdaten');
    await waitFor(async () => expect(await text()).toHaveValue('Foto'));
    expect(screen.queryByText(/fehlt/)).toBeNull();
    await userEvent.click(taste());
    await waitFor(() => expect(eintraege()).toEqual(['Foto']));
  });

  it('auch ein Entwurf, den die Schreibzeile nie zeigte, merkt sich seine Dateien', async () => {
    const ansicht = await renderRahmen('etb/druck');
    await writeEtb('Foto');
    await waehleEtb('a.jpg');
    await press('+ weiterer Entwurf');
    await waitFor(async () => expect(await feld()).toHaveValue(''));
    await userEvent.type(await feld(), 'Anderer');
    await reload(ansicht);
    await waitFor(async () => expect(await text()).toHaveValue('Anderer'));
    await press('1 beiseite');
    expect(await text()).toHaveValue('Foto');
    expect(screen.getByText('Nach dem Neuladen fehlt: a.jpg')).toBeVisible();
  });
});

describe('Das ETB und eine fehlende Datei', () => {
  it('sagt es und sendet nicht, bis sie gewählt ist', async () => {
    await entwurfSpeichern(entwurf({ datei_namen: ['a.jpg'] }));
    await renderRahmen('etb/druck');
    await screen.findByText('Nach dem Neuladen fehlt: a.jpg');
    await userEvent.click(erfassen());
    expect(await screen.findByText('Nicht erfasst: a.jpg fehlt')).toBeVisible();
    await settle();
    expect(eintraege()).toEqual([]);
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    await press('Datei wählen');
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();
    await userEvent.upload(
      document.querySelector<HTMLInputElement>('input[type="file"]')!,
      datei('a.jpg'),
    );
    expect(screen.queryByText(/fehlt/)).toBeNull();
    await userEvent.click(erfassen());
    await waitFor(() => expect(tagebuch).toHaveLength(1));
    expect(tagebuch[0].anhang_ids).toEqual([41]);
  });

  it('„Weglassen“ gibt ihn frei, auch nach dem nächsten Neuladen', async () => {
    await entwurfSpeichern(entwurf({ datei_namen: ['a.jpg', 'b.jpg'] }));
    const ansicht = await renderRahmen('etb/druck');
    await screen.findByText('Nach dem Neuladen fehlen: a.jpg, b.jpg');
    await press('Weglassen');
    expect(screen.queryByText(/fehlen/)).toBeNull();
    await reload(ansicht, 'etb/druck');
    await waitFor(async () => expect(await feld()).toHaveValue('Pegelfoto'));
    expect(screen.queryByText(/fehlen/)).toBeNull();
    await userEvent.click(erfassen());
    await waitFor(() => expect(eintraege()).toEqual(['Pegelfoto']));
  });

  it('ein Entwurf ohne die Felder verhält sich wie bisher', async () => {
    await entwurfSpeichern(entwurf());
    await renderRahmen('etb/druck');
    await waitFor(async () => expect(await feld()).toHaveValue('Pegelfoto'));
    await userEvent.click(erfassen());
    await waitFor(() => expect(eintraege()).toEqual(['Pegelfoto']));
  });
});

/** Ein zweites Fenster schreibt denselben Entwurf um, dieses erfährt davon nichts. */
describe('Gelöscht wird nur die Fassung, die man sah', () => {
  const SPAETER = '2026-05-29T09:05:00Z';
  const berichtigung = (inhalt: string) =>
    entwurf({
      inhalt,
      typ: 'berichtigung',
      berichtigt: { id: 5, laufende_nummer: 5, original: { inhalt: 'Damm', von: 'EA Nord' } },
    });

  it('„Abbrechen“ an einer hier unveränderten Berichtigung lässt die andere Fassung stehen', async () => {
    await entwurfSpeichern(berichtigung('Damm'));
    const ansicht = await renderRahmen();
    await waitFor(async () => expect(await text()).toHaveValue('Damm'));
    await entwurfSpeichern({
      ...berichtigung('Damm bei km 4 gebrochen'),
      geaendert_at: SPAETER,
    });
    await press('Abbrechen');
    expect(await screen.findByRole('button', { name: '1 beiseite' })).toBeVisible();
    expect(await platte()).toEqual(['Damm bei km 4 gebrochen']);
    await press('1 beiseite');
    expect(await text()).toHaveValue('Damm bei km 4 gebrochen');
    // Er ist wieder offen, nicht für immer „unterwegs“.
    await userEvent.type(await text(), ', Lage stabil');
    await reload(ansicht);
    await waitFor(async () =>
      expect(await text()).toHaveValue('Damm bei km 4 gebrochen, Lage stabil'),
    );
  });

  it.each([
    ['mit mehr Text', { inhalt: 'Damm bei km 4 gebrochen' }],
    ['nur mit anderem Von', { von: 'EA Süd' }],
  ])(
    'hier gesendet, dort %s weitergeschrieben: Er steht mit neuer Kennung da und sagt, was ist',
    async (_, dort) => {
      await entwurfSpeichern(entwurf({ inhalt: 'Damm' }));
      const ansicht = await renderRahmen();
      await waitFor(async () => expect(await text()).toHaveValue('Damm'));
      await entwurfSpeichern(entwurf({ inhalt: 'Damm', ...dort, geaendert_at: SPAETER }));
      await userEvent.click(taste());
      await waitFor(() => expect(eintraege()).toEqual(['Damm']));
      expect(await screen.findByText(new RegExp(`^Vorheriger Eintrag.*${SATZ}`))).toBeVisible();
      const [rest] = await entwuerfeLaden(1, 7);
      expect(rest).toMatchObject({ inhalt: 'Damm', ...dort, schon_im_etb: true });
      expect(rest.id).not.toBe('e-1');
      await reload(ansicht);
      expect(await screen.findByRole('alert')).toHaveTextContent(SATZ);
      await press('Trotzdem eintragen');
      await waitFor(() => expect(tagebuch).toHaveLength(2));
      expect(tagebuch[1]).toMatchObject({ inhalt: 'Damm', von: 'EA Nord', ...dort });
      await waitFor(async () => expect(await platte()).toEqual([]));
    },
  );

  it('dasselbe im ETB: Der Reiter mit der anderen Fassung kommt wieder', async () => {
    await entwurfSpeichern(entwurf({ inhalt: 'Damm' }));
    await renderRahmen('etb/druck');
    await waitFor(async () => expect(await feld()).toHaveValue('Damm'));
    await entwurfSpeichern(entwurf({ inhalt: 'Damm bei km 4 gebrochen', geaendert_at: SPAETER }));
    await userEvent.type(await feld(), '{Enter}');
    await userEvent.click(await screen.findByRole('tab', { name: /Damm bei km 4.*nicht erfasst/ }));
    expect(await feld()).toHaveValue('Damm bei km 4 gebrochen');
    expect(eintraege()).toEqual(['Damm']);
    expect(await platte()).toEqual(['Damm bei km 4 gebrochen']);
  });

  it('im ETB verworfen, dort weitergeschrieben: Die andere Fassung bleibt als Reiter', async () => {
    await entwurfSpeichern(entwurf({ id: 'e-0', inhalt: 'Pumpe', erstellt_at: SPAETER }));
    await entwurfSpeichern(entwurf({ inhalt: 'Damm' }));
    await renderRahmen('etb/druck');
    await userEvent.click(await screen.findByRole('tab', { name: 'Damm' }));
    await entwurfSpeichern(entwurf({ inhalt: 'Damm bei km 4 gebrochen', geaendert_at: SPAETER }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Entwurf verwerfen' })[0]);
    await press('Verwerfen');
    await waitFor(async () => expect(await feld()).toHaveValue('Pumpe'));
    await userEvent.click(await screen.findByRole('tab', { name: 'Damm bei km 4 gebrochen' }));
    expect(await feld()).toHaveValue('Damm bei km 4 gebrochen');
  });
});

describe('Eine Fläche, die es nicht mehr gibt, räumt nicht auf', () => {
  it('im ETB gesendet, in der Schreibzeile am nächsten geschrieben, dann abgelehnt: Dessen Text bleibt', async () => {
    const antwort = hold();
    vorEintrag = (nr) => (nr === 1 ? antwort.warten.then(nein) : undefined);
    const ansicht = await renderRahmen('etb/druck');
    await writeEtb('Pumpe{Enter}');
    await waitFor(async () => expect(await feld()).toHaveValue(''));
    await userEvent.type(await screen.findByRole('combobox', { name: 'Von' }), 'EA Nord{Enter}');
    await settle();
    await go('einsatzdaten');
    await waitFor(async () => expect(await von()).toHaveValue('EA Nord'));
    await userEvent.type(await text(), 'Damm gebrochen');
    const merker = localStorage.getItem('etb-entwurf-aktiv-1-7');
    await antwort.release();
    await settle();
    expect((await platte()).sort()).toEqual(['Damm gebrochen', 'Pumpe']);
    expect(localStorage.getItem('etb-entwurf-aktiv-1-7')).toBe(merker);
    await userEvent.type(await text(), ' bei km 4');
    const wieder = await reload(ansicht);
    await waitFor(async () => expect(await text()).toHaveValue('Damm gebrochen bei km 4'));
    await userEvent.click(taste());
    await waitFor(() => expect(eintraege()).toEqual(['Damm gebrochen bei km 4']));
    wieder.unmount();
  });

  it('auch wenn die Schreibzeile ihn erst zeigt: Was danach getippt wird, bleibt', async () => {
    const antwort = hold();
    vorEintrag = (nr) => (nr === 1 ? antwort.warten.then(nein) : undefined);
    const ansicht = await renderRahmen('etb/druck');
    await writeEtb('Pumpe{Enter}');
    await waitFor(async () => expect(await feld()).toHaveValue(''));
    await userEvent.type(await screen.findByRole('combobox', { name: 'Von' }), 'EA Nord{Enter}');
    await settle();
    await go('einsatzdaten');
    await waitFor(async () => expect(await von()).toHaveValue('EA Nord'));
    await antwort.release();
    await settle();
    await userEvent.type(await text(), 'Damm gebrochen');
    const wieder = await reload(ansicht);
    await waitFor(async () => expect(await text()).toHaveValue('Damm gebrochen'));
    expect(await von()).toHaveValue('EA Nord');
    wieder.unmount();
  });

  it('nach dem Abmelden legt eine späte Antwort nichts wieder auf das Gerät', async () => {
    const antwort = hold();
    tagebuch = [{ client_id: 'e-1', inhalt: 'Pumpe', id: 900, lfd_nr: 168 }];
    await entwurfSpeichern(entwurf({ inhalt: 'Pumpe läuft' }));
    vorEintrag = () => antwort.warten;
    const ansicht = await renderRahmen();
    await waitFor(async () => expect(await text()).toHaveValue('Pumpe läuft'));
    await userEvent.click(taste());
    await settle();
    ansicht.unmount();
    await entwuerfeRaeumen();
    await antwort.release();
    await settle();
    expect(await platte()).toEqual([]);
    expect(Object.keys(localStorage).filter((k) => k.includes('entwuerfe'))).toEqual([]);
  });
});

describe('Ein Doppeldruck trägt nur einen Eintrag ein', () => {
  let uhr: number;
  beforeEach(async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    uhr = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => uhr);
    await entwurfSpeichern(
      entwurf({
        id: 'halb',
        inhalt: 'Halber Sa',
        an: 'ELW 1',
        erstellt_at: '2026-05-29T08:00:00Z',
        beiseite: { seit: '2026-05-29T09:00:00Z', wartet: true },
      }),
    );
    await entwurfSpeichern(entwurf({ inhalt: 'Pumpe läuft', an: 'ELW 1', schon_im_etb: true }));
    localStorage.setItem('etb-entwurf-aktiv-1-7', 'e-1');
  });
  afterEach(() => vi.restoreAllMocks());

  const surfaces = [
    ['Schreibzeile', 'einsatzdaten', text, taste],
    ['ETB', 'etb/druck', feld, erfassen],
  ] as const;
  const open = async (modul: string, eingabe: typeof text) => {
    await renderRahmen(modul);
    await waitFor(async () => expect(await eingabe()).toHaveValue('Pumpe läuft'));
    uhr += UNGEWOEHNLICH_SPERRE_MS;
  };

  it.each(surfaces)('%s: zweimal auf „Trotzdem …“', async (_, modul, eingabe, knopf) => {
    await open(modul, eingabe);
    await userEvent.click(knopf());
    await waitFor(async () => expect(await eingabe()).toHaveValue('Halber Sa'));
    await userEvent.click(knopf());
    await settle();
    expect(eintraege()).toEqual(['Pumpe läuft']);
    // Danach geht er wie immer.
    uhr += UNGEWOEHNLICH_SPERRE_MS;
    await userEvent.click(knopf());
    await waitFor(() => expect(eintraege()).toEqual(['Pumpe läuft', 'Halber Sa']));
  });

  it.each(surfaces)('%s: zweimal Enter', async (_, modul, eingabe) => {
    await open(modul, eingabe);
    await userEvent.click(await eingabe());
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => expect(await eingabe()).toHaveValue('Halber Sa'));
    await userEvent.click(await eingabe());
    await userEvent.keyboard('{Enter}');
    await settle();
    expect(eintraege()).toEqual(['Pumpe läuft']);
  });

  it.each(surfaces)('%s: wer danach getippt hat, sendet sofort', async (_, modul, eingabe) => {
    await open(modul, eingabe);
    await userEvent.type(await eingabe(), '{Enter}');
    await waitFor(async () => expect(await eingabe()).toHaveValue('Halber Sa'));
    await userEvent.type(await eingabe(), 'tz{Enter}');
    await waitFor(() => expect(eintraege()).toEqual(['Pumpe läuft', 'Halber Satz']));
  });
});

describe('Die Dateiwahl im ETB', () => {
  it('kommt ihre Datei an, wenn der Entwurf schon weg ist, sagt es die Seite', async () => {
    const antwort = hold();
    vorEintrag = () => antwort.warten.then(nein);
    await renderRahmen('etb/druck');
    await writeEtb('Eintrag 1{Enter}');
    await waitFor(async () => expect(await feld()).toHaveValue(''));
    const wahl = await openWahlEtb();
    await userEvent.click(await feld());
    await antwort.release();
    await waitFor(async () => expect(await feld()).toHaveValue('Eintrag 1'));
    await userEvent.upload(wahl, datei('fuer-2.jpg'));
    await findeToast(/^fuer-2\.jpg nicht angehängt: Der Eintrag ist nicht mehr offen$/);
    expect(listeEtb()).toBeNull();
  });

  it('steht inzwischen ein anderer Entwurf da, hängt sie trotzdem an ihrem', async () => {
    await renderRahmen('etb/druck');
    await writeEtb('Erster');
    const wahl = await openWahlEtb();
    await press('+ weiterer Entwurf');
    await waitFor(async () => expect(await feld()).toHaveValue(''));
    await userEvent.upload(wahl, datei('a.jpg'));
    expect(listeEtb()).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: 'Erster' }));
    await waitFor(() => expect(listeEtb()).toHaveTextContent('a.jpg'));
  });
});
