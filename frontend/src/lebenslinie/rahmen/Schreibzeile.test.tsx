import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { http, HttpResponse } from 'msw';
import { Link, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { EinsatzAnzeige, EtbEintragAnzeige } from '../../api/types';
import { alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import {
  entwuerfeLaden,
  entwuerfeLeerenFuerTests,
  entwurfSpeichern,
  patchZustand,
} from '../../etb/entwuerfe/entwurfStore';
import { queueLaden, queueLeerenFuerTests } from '../../offline/queue';
import { serverJetzt } from '../../offline/serveruhr';
import { KONTEXT_FUNKRUFNAME, ladeZuletzt, merkeZuletzt } from '../../stammdaten/zuletztVerwendet';
import { FakeEventSource } from '../../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { einheit } from '../../test/fernmeldenetz';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { setzeViewportBreite, setzeViewportHoehe, setzeZeigerGrob } from '../../test/viewport';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { Akte, Angabe, Seite, Taste } from '../bausteine';
import {
  replaceDateien,
  toZustand,
  useEntwurfsDateien,
} from '../../etb/entwuerfe/useEntwurfsDateien';
import { useEintragen } from './eintragenKontext';
import { registerEtbSicht } from './etbSicht';
import Rahmen from './Rahmen';

vi.mock('../../einsatz/useModulZaehler', async (original) => ({
  ...(await original<typeof import('../../einsatz/useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
vi.mock('../../hilfe/HilfeSeitenleisteProvider', () => ({
  useHilfeSeitenleiste: () => ({ oeffneHilfe: () => undefined, offen: false }),
}));
vi.mock('../schrift', () => ({ loadLebenslinieSchrift: () => Promise.resolve() }));

let einsatz: EinsatzAnzeige;
let gesendet: Record<string, unknown>[];
/** Was der Server auf einen Eintrag antwortet; ohne Angabe nimmt er ihn an. */
let antworte: (nr: number) => Response | Promise<Response> | undefined;

beforeEach(async () => {
  localStorage.clear();
  await entwuerfeLeerenFuerTests();
  await queueLeerenFuerTests();
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  setzeViewportBreite(1440);
  setzeViewportHoehe(900);
  einsatz = einsatzFixture({ id: 7, bezeichnung: 'Starkregen', einsatzart: 'uebung' });
  gesendet = [];
  antworte = () => undefined;
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/incidents', () => HttpResponse.json([einsatz])),
    http.get('/api/incidents/:id', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/:id/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
    http.get('/api/user-settings', () =>
      HttpResponse.json({
        eintraege: { etb_standard_rufname: JSON.stringify({ von: 'ELW 1', an: 'ELW 1' }) },
      }),
    ),
    http.get('/api/etb-snippets', () => HttpResponse.json([])),
    http.post('/api/incidents/7/etb', async ({ request }) => {
      const eintrag = (await request.json()) as Record<string, unknown>;
      gesendet.push(eintrag);
      return (
        (await antworte(gesendet.length)) ??
        HttpResponse.json(
          { ...eintrag, id: 900 + gesendet.length, lfd_nr: 167 + gesendet.length },
          { status: 201 },
        )
      );
    }),
  );
});
afterEach(() => setzeOnline(true));

const EINTRAG = {
  id: 910,
  lfd_nr: 184,
  typ: 'meldung',
  inhalt: 'Pegel 3,20 m',
  von: 'EA Nord',
  an: 'ELW 2',
  meldeweg: 'funk',
  erfasser_id: 1,
} as EtbEintragAnzeige;

/** Was die Seite des Tagebuchs über `useEintragen` tut. */
function SeitenTasten() {
  const eintragen = useEintragen();
  if (!eintragen) return <p>Hier trägt niemand ein</p>;
  return (
    <>
      <button onClick={() => eintragen.open()}>Seite: Eintragen</button>
      <button onClick={() => eintragen.open({ berichtigt: EINTRAG })}>Seite: Berichtigen</button>
    </>
  );
}

const NAV = [
  'einsatzdaten',
  'material',
  'personen',
  'chat',
  'infotelefon',
  'etb/druck',
  'einstellungen',
];

function AlteSeite() {
  return (
    <>
      <input aria-label="Feld der Seite" />
      <SeitenTasten />
      {NAV.map((modul) => (
        <Link key={modul} to={`/einsaetze/7/${modul}`}>
          Nach {modul}
        </Link>
      ))}
    </>
  );
}

/** Wählt Dateien am Entwurf `e-1`, wie die bisherige Seite des ETB. Sie steht hier, wo die Zeile fehlt. */
function Tagebuch() {
  const { getStand, change } = useEntwurfsDateien();
  const namen = getStand({ id: 'e-1' }).dateien.map((d) => d.name);
  const waehle = () => {
    const stand = change({ id: 'e-1' }, (bisher) =>
      replaceDateien(bisher, [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')]),
    );
    void patchZustand('e-1', toZustand(stand));
  };
  return (
    <>
      <button onClick={waehle}>Dateien wählen</button>
      <output aria-label="Dateien">{namen.join(' ')}</output>
      <AlteSeite />
    </>
  );
}

function NeueSeite() {
  return (
    <Seite
      titel="Material"
      form="bestand"
      haupt={{ text: 'Material buchen', onClick: () => undefined }}
      inhalt={<AlteSeite />}
      platz={
        <Akte
          key="1"
          titel="Pumpe 1"
          kopf={null}
          fuss={
            <Taste haupt onClick={() => {}}>
              Ausgeben
            </Taste>
          }
        >
          <Angabe name="Ort" wert="Lager" onUebernehmen={() => Promise.resolve()} />
        </Akte>
      }
    />
  );
}

async function renderRahmen(modul = 'einsatzdaten') {
  const ergebnis = renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route path="/einsaetze/:id" element={<Rahmen einsatzId={7} />}>
            <Route path="material" element={<NeueSeite />} />
            <Route path="etb/druck" element={<Tagebuch />} />
            <Route path="*" element={<AlteSeite />} />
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
  return ergebnis;
}

/** Hält die Antwort des Servers auf, bis der Test sie freigibt. */
function holdAntwort(antwort?: () => Response) {
  let release = () => {};
  const warten = new Promise<void>((r) => (release = r));
  antworte = async () => {
    await warten;
    return antwort?.() as Response;
  };
  return async () => act(async () => release());
}
const reject = (status: number, error: string) => () => HttpResponse.json({ error }, { status });

const text = () => screen.findByRole('textbox', { name: 'Text' });
const von = () => screen.findByRole('combobox', { name: 'Von' });
const taste = () =>
  screen.getByRole('button', { name: /^(Trotzdem e|E)intragen( als (gestern )?\w+)?$/ });
/** Klappt die Felder auf und zu; anders benannt als die Taste, die sendet. */
const oeffner = () => screen.findByRole('button', { name: /^(Eintragen|Schließen), / });
const blaue = () =>
  [...document.querySelectorAll('.ll-taste-haupt')].map(
    (e) => (e.querySelector('.ll-taste-text') ?? e).textContent,
  );
const go = (modul: string) => userEvent.click(screen.getByRole('link', { name: `Nach ${modul}` }));
const dazu = () => screen.getByRole('button', { name: 'Dazu' });
const meldeweg = () => screen.queryByRole('combobox', { name: 'Meldeweg' });
const veranlassung = () => screen.queryByRole('textbox', { name: 'Veranlassung' });
const eingang = () => screen.queryByRole('checkbox', { name: 'Meldungseingang' });
/** Je Datei, was dasteht. */
const dateien = () =>
  within(screen.queryByRole('list', { name: 'Dateien' }) ?? document.createElement('p'))
    .queryAllByRole('listitem')
    .filter((d) => d.children.length > 1)
    .map((d) => [...d.children].map((e) => e.textContent).join(' '));
const steht = () => screen.getByRole('status', { name: 'Quittung' });

describe('Schreibzeile am Rechner', () => {
  it('Enter trägt nur mit Fokus in der Zeile ein, mit Zeit, Art, Von und An', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Pumpe läuft');
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(screen.getByLabelText('Feld der Seite'), 'x{Enter}');
    expect(gesendet).toEqual([]);
    const [entwurf] = await entwuerfeLaden(1, 7);
    await userEvent.type(await text(), '{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      typ: 'meldung',
      inhalt: 'Pumpe läuft',
      von: 'EA Nord',
      an: 'ELW 1',
      in_meldungseingang: true,
      // Dieselbe wie im ETB: Dort ein zweites Mal gesendet, bleibt es ein Eintrag.
      client_id: entwurf.id,
    });
    await waitFor(() => expect(steht()).toHaveTextContent(/^Nr\. 168 eingetragen, \d{4}$/));
    expect(await text()).toHaveValue('');
    expect(await von()).toHaveValue('');
    expect(await text()).toHaveFocus();
  });

  it('sieht man den Eintrag im offenen Tagebuch nicht, sagt die Quittung wo und führt hin', async () => {
    let sage!: (ausser: { wo: string; show: () => void }) => void;
    const show = vi.fn();
    onTestFinished(registerEtbSicht(7, () => new Promise((r) => (sage = r))));
    await renderRahmen('material');
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe läuft{Enter}');
    await waitFor(() => expect(steht()).toHaveTextContent(/^Nr\. 168 eingetragen, \d{4}$/));
    // Noch keine Taste: Sie würde unter dem Finger zu einer anderen.
    expect(screen.queryByRole('button', { name: 'Berichtigen' })).toBeNull();
    act(() => sage({ wo: 'außerhalb des Filters', show }));
    await waitFor(() => expect(steht()).toHaveTextContent(/, außerhalb des Filters$/));
    await userEvent.click(screen.getByRole('button', { name: 'Ansehen' }));
    expect(show).toHaveBeenCalledOnce();
  });

  it('mit Text ist „Eintragen“ blau und jede Taste der Seite ruhig, nie zwei zugleich', async () => {
    await renderRahmen('material');
    await userEvent.click(screen.getByRole('button', { name: /Ort/ }));
    const angabe = screen.getByRole('textbox', { name: 'Ort' });
    await userEvent.type(angabe, ' 2');
    expect(blaue()).toEqual(['Material buchen', 'Übernehmen', 'Ausgeben']);
    await userEvent.type(await text(), 'P');
    expect(blaue()).toEqual(['Eintragen']);
    await userEvent.clear(await text());
    expect(blaue()).toEqual(['Material buchen', 'Übernehmen', 'Ausgeben']);
  });

  it('ohne Netz steht „vorgemerkt“ da, nach der Rückkehr geht der Eintrag hinaus', async () => {
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Damm hält');
    server.use(http.post('/api/incidents/7/etb', () => HttpResponse.error()));
    act(() => setzeOnline(false));
    await userEvent.type(await text(), '{Enter}');
    await waitFor(() => expect(steht()).toHaveTextContent('Vorgemerkt, noch nicht gesendet'));
    expect(await queueLaden(1, 7)).toHaveLength(1);
    expect(await text()).toHaveValue('');
    server.use(
      http.post('/api/incidents/7/etb', async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ id: 1, lfd_nr: 1 }, { status: 201 });
      }),
    );
    act(() => setzeOnline(true));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ inhalt: 'Damm hält', von: 'EA Nord' });
  });

  it('abgelehnt: Der Text bleibt, der Grund steht dort bis zum nächsten Versuch', async () => {
    antworte = (nr) =>
      nr === 1
        ? HttpResponse.json({ error: 'Kennung schon vergeben' }, { status: 409 })
        : undefined;
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Damm hält{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Kennung schon vergeben');
    expect(await text()).toHaveValue('Damm hält');
    expect(steht()).toBeEmptyDOMElement();
    await userEvent.type(await text(), '{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(2));
    // Die Kennung stand schon für einen anderen Eintrag; mit ihr käme er nie durch.
    expect(gesendet[1].client_id).not.toBe(gesendet[0].client_id);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it.each([
    [403, 'Keine Berechtigung'],
    [409, 'Kennung schon vergeben'],
    [422, 'Einsatz abgeschlossen'],
  ])('spät abgelehnt (%i): Wer inzwischen woanders tippt, tippt dort weiter', async (...fall) => {
    const release = holdAntwort(reject(...fall));
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Damm hält{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    const feld = screen.getByLabelText('Feld der Seite');
    await userEvent.type(feld, 'Pum');
    await release();
    expect(await screen.findByRole('alert')).toHaveTextContent(`Nicht eingetragen: ${fall[1]}`);
    expect(feld).toHaveFocus();
    await userEvent.keyboard('pe{Enter}');
    expect(feld).toHaveValue('Pumpe');
    expect(await text()).toHaveValue('Damm hält');
    expect(gesendet).toHaveLength(1);
  });

  it.each(['in der Zeile', 'nirgends'])(
    'spät abgelehnt, der Fokus steht %s: Er geht in den Text',
    async (wo) => {
      const release = holdAntwort(reject(422, 'Einsatz abgeschlossen'));
      await renderRahmen();
      await userEvent.type(await von(), 'EA Nord');
      await userEvent.type(await text(), 'Damm hält');
      await userEvent.click(taste());
      expect(taste()).toHaveFocus();
      if (wo === 'nirgends') act(() => taste().blur());
      await release();
      await screen.findByRole('alert');
      expect(await text()).toHaveFocus();
    },
  );

  it('ein übernommenes Von steht danach unter „Zuletzt verwendet“, wie aus dem ETB', async () => {
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    expect(ladeZuletzt(KONTEXT_FUNKRUFNAME)).toEqual([]);
    await userEvent.type(await text(), 'Pumpe läuft');
    expect(ladeZuletzt(KONTEXT_FUNKRUFNAME)).toEqual(['EA Nord']);
    await userEvent.type(await von(), ' 2{Control>}{Enter}{/Control}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(ladeZuletzt(KONTEXT_FUNKRUFNAME)).toEqual(['EA Nord 2', 'EA Nord']);
  });

  it('doppelt gedrückt trägt einmal ein, die Zeile steht schon auf dem nächsten', async () => {
    const release = holdAntwort();
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Einmal{Enter}{Enter}');
    await userEvent.click(taste());
    expect(await text()).toHaveValue('');
    expect(await text()).not.toHaveAttribute('readonly');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await screen.findByText('Wird gespeichert')).toBeVisible();
    await release();
    await waitFor(() => expect(steht()).toHaveTextContent('Nr. 168'));
    expect(gesendet).toHaveLength(1);
    expect(screen.queryByText('Wird gespeichert')).toBeNull();
  });

  it('nach Enter Getipptes steht nach der Antwort im Feld, auch bei langsamem Netz', async () => {
    const release = holdAntwort();
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Damm hält{Enter}Pumpe 2 läuft');
    await userEvent.type(await von(), 'EA Süd');
    await release();
    await waitFor(() => expect(steht()).toHaveTextContent('Nr. 168'));
    expect(gesendet).toEqual([expect.objectContaining({ inhalt: 'Damm hält', von: 'EA Nord' })]);
    expect(await text()).toHaveValue('Pumpe 2 läuft');
    expect(await von()).toHaveValue('EA Süd');
    expect(await von()).toHaveFocus();
    const offen = (await entwuerfeLaden(1, 7)).map((e) => e.inhalt);
    expect(offen).toEqual(['Pumpe 2 läuft']);
  });

  it('ein zweites Enter wartet auf die Antwort des ersten, jeder geht einmal hinaus', async () => {
    const release = holdAntwort();
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Erster{Enter}');
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Zweiter{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(await text()).toHaveValue('');
    await release();
    await waitFor(() => expect(gesendet).toHaveLength(2));
    expect(gesendet.map((e) => e.inhalt)).toEqual(['Erster', 'Zweiter']);
    expect(gesendet[0].client_id).not.toBe(gesendet[1].client_id);
    await waitFor(() => expect(steht()).toHaveTextContent('Nr. 169'));
    expect(await entwuerfeLaden(1, 7)).toEqual([]);
  });

  it('abgelehnt, als schon der nächste dastand: Beide Texte bleiben, „Zeigen“ holt ihn', async () => {
    const release = holdAntwort(reject(422, 'Einsatz abgeschlossen'));
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Damm hält{Enter}Pumpe');
    await release();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Vorheriger Eintrag nicht eingetragen: Einsatz abgeschlossen',
    );
    expect(await text()).toHaveValue('Pumpe');
    expect(await text()).toHaveFocus();

    antworte = () => undefined;
    await userEvent.click(screen.getByRole('button', { name: 'Zeigen' }));
    expect(await text()).toHaveValue('Damm hält');
    expect(screen.getByRole('alert')).toHaveTextContent('Nicht eingetragen: Einsatz abgeschlossen');
    await userEvent.click(screen.getByRole('button', { name: '1 beiseite' }));
    expect(await text()).toHaveValue('Pumpe');
    await userEvent.click(screen.getByRole('button', { name: 'Zeigen' }));
    expect(await text()).toHaveValue('Damm hält');

    // Geht er hinaus, steht das Begonnene wieder da.
    await userEvent.type(await text(), '{Enter}');
    expect(await text()).toHaveValue('Pumpe');
    await waitFor(() => expect(steht()).toHaveTextContent('Nr. 169'));
    expect(gesendet.map((e) => e.inhalt)).toEqual(['Damm hält', 'Damm hält']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zeigen' })).toBeNull();
  });

  it('der Entwurf übersteht Seitenwechsel und Neuladen', async () => {
    const { unmount } = await renderRahmen();
    await userEvent.type(await text(), 'Halb getippt');
    await go('material');
    await screen.findByRole('heading', { name: 'Material' });
    expect(await text()).toHaveValue('Halb getippt');
    await go('etb/druck');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    await go('material');
    expect(await text()).toHaveValue('Halb getippt');
    unmount();
    await renderRahmen();
    await waitFor(async () => expect(await text()).toHaveValue('Halb getippt'));
  });

  it('eine unlesbare Zeit übersteht eine Seite ohne die Zeile und hält danach noch an', async () => {
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe läuft');
    const zeit = () => screen.getByRole('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit());
    await userEvent.type(zeit(), 'abc');
    await go('etb/druck');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    await go('material');
    expect(await text()).toHaveValue('Pumpe läuft');
    expect(zeit()).toHaveValue('abc');
    await userEvent.type(await text(), '{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Zeit nicht lesbar');
    expect(gesendet).toEqual([]);
  });

  it('hat das ETB dem Entwurf inzwischen eine Zeit gegeben, gilt sie statt der unlesbaren', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Pumpe läuft');
    const zeit = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit());
    await userEvent.type(zeit(), 'abc');
    await go('etb/druck');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    const [entwurf] = await entwuerfeLaden(1, 7);
    await act(() =>
      entwurfSpeichern({
        ...entwurf,
        ereigniszeit: serverJetzt().subtract(1, 'hour').toISOString(),
      }),
    );
    await go('material');
    await text();
    await waitFor(() => expect(zeit().value).toMatch(/^\d{4,6}$/));
  });

  it('eine lesbare Zeit, die das ETB geändert hat, steht hier nicht mehr mit dem alten Text', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Pumpe läuft');
    const zeit = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit());
    await userEvent.type(zeit(), '0203');
    // Mit „Zurück“ des Browsers wird das Feld nicht verlassen.
    fireEvent.click(screen.getByRole('link', { name: 'Nach etb/druck' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    const [entwurf] = await entwuerfeLaden(1, 7);
    await act(() => entwurfSpeichern({ ...entwurf, ereigniszeit: '2026-05-29T12:00:00Z' }));
    await go('material');
    await waitFor(async () => expect(await text()).toHaveValue('Pumpe läuft'));
    expect(zeit().value).toMatch(/^\d{4,6}/);
    expect(zeit()).not.toHaveValue('0203');
  });

  it('Dateien aus dem ETB stehen auch hier und gehen mit', async () => {
    let nr = 40;
    server.use(
      http.post('/api/incidents/7/etb/attachments', () =>
        HttpResponse.json([{ id: ++nr }], { status: 201 }),
      ),
    );
    await entwurfSpeichern({
      id: 'e-1',
      benutzer_id: 1,
      einsatz_id: 7,
      inhalt: 'Pegelfoto',
      typ: 'meldung',
      erstellt_at: '2026-05-29T09:00:00Z',
      geaendert_at: '2026-05-29T09:00:00Z',
    });
    await renderRahmen('etb/druck');
    await userEvent.click(screen.getByRole('button', { name: 'Dateien wählen' }));
    await go('material');
    await waitFor(async () => expect(await text()).toHaveValue('Pegelfoto'));
    expect(dateien()).toEqual(['a.jpg 1 B Entfernen a.jpg', 'b.jpg 1 B Entfernen b.jpg']);
    // Im Tagebuch hängen sie weiter am Entwurf.
    await go('etb/druck');
    expect(await screen.findByLabelText('Dateien')).toHaveTextContent('a.jpg b.jpg');
    await go('material');
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.click(taste());
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ inhalt: 'Pegelfoto', anhang_ids: [41, 42] });
    expect(dateien()).toEqual([]);
  });

  it('ein geleerter Entwurf mit Dateien bleibt, sonst hingen sie im Tagebuch an nichts', async () => {
    await entwurfSpeichern({
      id: 'e-1',
      benutzer_id: 1,
      einsatz_id: 7,
      inhalt: 'Pegelfoto',
      typ: 'meldung',
      erstellt_at: '2026-05-29T09:00:00Z',
      geaendert_at: '2026-05-29T09:00:00Z',
    });
    await renderRahmen('etb/druck');
    await userEvent.click(screen.getByRole('button', { name: 'Dateien wählen' }));
    await go('material');
    await waitFor(async () => expect(await text()).toHaveValue('Pegelfoto'));
    await userEvent.clear(await text());
    await go('etb/druck');
    expect(await screen.findByLabelText('Dateien')).toHaveTextContent('a.jpg b.jpg');
    expect((await entwuerfeLaden(1, 7)).map((e) => [e.id, e.inhalt])).toEqual([['e-1', '']]);
  });

  it.each(['personen', 'chat', 'infotelefon'])('auf „%s“ ist sie zu', async (modul) => {
    await renderRahmen(modul);
    await oeffner();
    expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();
    await userEvent.click(await oeffner());
    expect(await text()).toHaveFocus();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Geöffnet und eingetragen{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    // Danach ist sie wieder zu, der Fokus steht auf der Taste.
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    expect(await oeffner()).toHaveFocus();
  });

  it('ein Entwurf bleibt auf einer Seite mit Personen verdeckt, blau ist dort nichts', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Halb getippt');
    await go('personen');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    expect(screen.getByText('Entwurf begonnen')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Halb getippt');
    expect(blaue()).toEqual([]);
    await userEvent.click(await oeffner());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();
    expect(await oeffner()).toHaveFocus();
  });

  it.each([
    ['ohne Schreibrecht', { meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }],
    [
      'im abgeschlossenen Einsatz',
      { status: 'abgeschlossen', abgeschlossen_at: '2026-05-29 09:00:00' },
    ],
  ] as const)('fehlt %s', async (_name, anders) => {
    einsatz = { ...einsatz, ...anders };
    await renderRahmen();
    expect(screen.queryByRole('button', { name: /eintragen/i })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();
  });

  it.each(['etb/druck', 'einstellungen'])(
    'fehlt auf „%s“, die Quittung hat dort ihren Platz',
    async (m) => {
      await renderRahmen(m);
      expect(screen.queryByRole('button', { name: /eintragen/i })).toBeNull();
      expect(steht()).toBeInTheDocument();
    },
  );

  it('steht auf dem Tagebuch wie überall', async () => {
    await renderRahmen('etb');
    expect(await text()).toBeInTheDocument();
  });

  it('nennt, was fehlt, und stellt den Fokus dorthin', async () => {
    await renderRahmen();
    await text();
    await userEvent.click(taste());
    expect(screen.getByRole('alert')).toHaveTextContent('Text fehlt');
    expect(await text()).toHaveFocus();
    await userEvent.type(await text(), 'Pumpe läuft{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Von fehlt');
    expect(await von()).toHaveFocus();
    // Enter wählt dort vielleicht noch einen Vorschlag: Es führt weiter, statt zu senden.
    await userEvent.type(await von(), 'EA Nord{Enter}');
    expect(await text()).toHaveFocus();
    expect(gesendet).toEqual([]);
  });

  it('eine Anordnung fragt nach An, ein Nachtrag nennt seine Zeit an der Taste', async () => {
    // Mittags, damit „-14 min“ am selben Tag bleibt: Kurz nach Mitternacht nennt die Taste
    // sonst „gestern“ (eigener Test weiter unten), und dieser Test hinge an der Wanduhr.
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(dayjs().hour(12).minute(0).second(0).toDate());
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await renderRahmen();
    await userEvent.selectOptions(
      await screen.findByRole('combobox', { name: 'Art' }),
      'Anordnung',
    );
    expect(screen.queryByRole('combobox', { name: 'Von' })).toBeNull();
    await userEvent.type(screen.getByRole('combobox', { name: 'An' }), 'EA Süd');
    const zeit = screen.getByRole('textbox', { name: 'Zeit' });
    expect(zeit).toHaveValue('jetzt');
    await userEvent.clear(zeit);
    await userEvent.type(zeit, '-14');
    expect(screen.getByText('Nachtrag, vor 14 min')).toBeInTheDocument();
    expect(taste()).toHaveTextContent(/^Eintragen als (gestern )?\d{4,6}/);
    await userEvent.type(await text(), 'Pumpen nach Nord{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ typ: 'anordnung', von: 'ELW 1', an: 'EA Süd' });
    const zeitpunkt = alsZeitpunkt(gesendet[0].ereigniszeit as string)!;
    expect(serverJetzt().diff(zeitpunkt, 'minute')).toBe(14);
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Zeit' })).toHaveValue('jetzt'));
  });

  it('eine unlesbare Zeit hält an, eine künftige fragt einmal nach', async () => {
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe läuft');
    const zeit = screen.getByRole('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit);
    await userEvent.type(zeit, 'abc{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent(/^Zeit nicht lesbar\. Beispiel: 1405$/);
    await userEvent.clear(zeit);
    await userEvent.type(zeit, '2561{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent(/^Zeit: Uhrzeit gibt es nicht$/);
    await userEvent.clear(zeit);
    await userEvent.type(zeit, '+30{Enter}');
    expect(gesendet).toEqual([]);
    expect(screen.getByText(/liegt 30 min in der Zukunft/)).toBeInTheDocument();
    expect(taste()).toHaveTextContent(/^Trotzdem eintragen/);
    await userEvent.type(zeit, '{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
  });

  it('die Taste nennt den Tag einer Zeit von gestern, ein anderes Jahr fragt einmal nach', async () => {
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe läuft');
    const zeit = screen.getByRole('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit);
    await userEvent.type(zeit, dayjs().subtract(1, 'day').format('DD.MM.YYYY HH:mm'));
    expect(taste()).toHaveTextContent(/^Eintragen als gestern \d\d:?\d\d/);
    const vorjahr = dayjs().subtract(1, 'year').subtract(2, 'day');
    await userEvent.clear(zeit);
    await userEvent.type(zeit, vorjahr.format('DD.MM.YYYY HH:mm'));
    expect(taste()).toHaveTextContent(
      new RegExp(`^Eintragen als \\d{6}[a-z]{3}${vorjahr.format('YY')}`),
    );
    await userEvent.type(zeit, '{Enter}');
    expect(gesendet).toEqual([]);
    expect(screen.getByText(`Zeit liegt im Jahr ${vorjahr.year()}`)).toBeInTheDocument();
    expect(taste()).toHaveTextContent(/^Trotzdem eintragen/);
    await userEvent.type(zeit, '{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
  });

  it('ein Befehl des ETB wirkt wie dort und steht nie im Tagebuch', async () => {
    await renderRahmen();
    await userEvent.type(await text(), '/lage ');
    expect(screen.getByRole('combobox', { name: 'Art' })).toHaveValue('lage');
    expect(await text()).toHaveValue('');
    await userEvent.type(await text(), 'Pegel fällt /zeit -20{Enter}');
    expect(gesendet).toEqual([]);
    expect(await text()).toHaveValue('Pegel fällt');
    await userEvent.clear(await text());
    await userEvent.type(await text(), '/foo{Enter}');
    // Das erste Enter gilt der Liste ohne Treffer.
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('„/foo“ ist kein Eintrag');
    expect(gesendet).toEqual([]);
  });

  it('zeigt, was ein Entwurf aus dem ETB mitbringt, und lässt es dort ändern', async () => {
    await entwurfSpeichern({
      id: 'e-1',
      benutzer_id: 1,
      einsatz_id: 7,
      inhalt: 'Zeile 1\nZeile 2',
      typ: 'meldung',
      meldeweg: 'funk',
      erstellt_at: '2026-05-29T09:00:00Z',
      geaendert_at: '2026-05-29T09:00:00Z',
    });
    await renderRahmen();
    await waitFor(async () => expect(await text()).toHaveValue('Zeile 1\nZeile 2'));
    expect(dazu()).toHaveAttribute('aria-expanded', 'false');
    expect(meldeweg()).toHaveValue('funk');
    await userEvent.selectOptions(meldeweg()!, 'Telefon');
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.click(taste());
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ meldeweg: 'telefon' });
    expect(meldeweg()).toBeNull();
  });

  it('Weiterschreiben schiebt die Quittung weg, die Taste auch', async () => {
    await renderRahmen();
    const enter = async () => {
      await userEvent.type(await von(), 'EA Nord');
      await userEvent.type(await text(), 'Pumpe läuft{Enter}');
      await waitFor(() => expect(steht()).toHaveTextContent(/eingetragen/));
    };
    await enter();
    // Am Tagebuch gibt es kein Zurücknehmen, nur das Berichtigen am Eintrag.
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    await userEvent.keyboard('N');
    expect(await text()).toHaveValue('N');
    expect(steht()).toBeEmptyDOMElement();
    await userEvent.clear(await text());
    await enter();
    await userEvent.click(taste());
    expect(steht()).toBeEmptyDOMElement();
    expect(await text()).toHaveFocus();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Schreibzeile am Tablet und am Handy', () => {
  it('am Tablet liegt „Eintragen“ unten und öffnet die Zeile an Stelle der Zeitlinie', async () => {
    setzeViewportBreite(1280);
    setzeViewportHoehe(720);
    await renderRahmen();
    await userEvent.click(await oeffner());
    expect(await text()).toHaveFocus();
    expect(screen.queryByRole('region', { name: 'Zeitlinie' })).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Eintragen' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('region', { name: 'Zeitlinie' })).toBeInTheDocument();
    expect(await oeffner()).toHaveFocus();
  });

  it.each([
    ['Handy', 390, 844],
    ['niedriges Handy', 390, 664],
    ['Handy quer', 844, 390],
    ['niedriges Tablet', 1280, 640],
    ['niedriger Rechner', 1440, 480],
  ])('%s: „Eintragen“ öffnet ein Blatt, danach ist es zu', async (_name, breite, hoehe) => {
    setzeViewportBreite(breite);
    setzeViewportHoehe(hoehe);
    await renderRahmen();
    await userEvent.click(await oeffner());
    const blatt = await screen.findByRole('complementary', { name: 'Eintragen' });
    expect(await text()).toHaveFocus();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Vom Handy');
    expect(blaue()).toEqual(['Eintragen']);
    await userEvent.click(within(blatt).getByRole('button', { name: 'Eintragen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    await waitFor(() => expect(steht()).toHaveTextContent('Nr. 168 eingetragen'));
    expect(screen.queryByRole('complementary', { name: 'Eintragen' })).toBeNull();
    expect(await oeffner()).toHaveFocus();
  });

  it('ein Entwurf bleibt beim Schließen, die Taste sagt es', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    await userEvent.type(await text(), 'Halb');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Eintragen, Entwurf begonnen' }));
    expect(await text()).toHaveValue('Halb');
  });

  it('abgelehnt, als das Blatt schon zu war: Es steht am Platz der Quittung', async () => {
    const release = holdAntwort(reject(422, 'Einsatz abgeschlossen'));
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    const blatt = await screen.findByRole('complementary', { name: 'Eintragen' });
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Zu spät');
    await userEvent.click(within(blatt).getByRole('button', { name: 'Eintragen' }));
    await userEvent.keyboard('{Escape}');
    await release();
    await waitFor(() =>
      expect(steht()).toHaveTextContent('Nicht eingetragen: Einsatz abgeschlossen'),
    );
  });

  it('danach steht es an der Taste, bis jemand den Eintrag ansieht und ändert', async () => {
    const release = holdAntwort(reject(422, 'Einsatz abgeschlossen'));
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Zu spät');
    await userEvent.click(taste());
    await userEvent.keyboard('{Escape}');
    // Er geht hinaus; der nächste ist noch leer.
    expect(await oeffner()).toHaveAccessibleName('Eintragen, neuer Eintrag');
    await release();
    await waitFor(async () =>
      expect(await oeffner()).toHaveAccessibleName('Eintragen, Entwurf nicht eingetragen'),
    );
    expect(await oeffner()).toHaveAttribute('data-stand', 'abgelehnt');
    await userEvent.click(await oeffner());
    expect(screen.getByRole('alert')).toHaveTextContent('Nicht eingetragen: Einsatz abgeschlossen');
    expect(blaue()).toEqual(['Eintragen']);
    await userEvent.type(await text(), '!');
    expect(await oeffner()).toHaveAccessibleName('Eintragen, Entwurf begonnen');
  });

  describe('abgelehnt und auf einer Seite ohne die Zeile gewesen', () => {
    const NICHT = 'Eintragen, Entwurf nicht eingetragen';
    const send = async () => {
      setzeViewportBreite(390);
      await renderRahmen();
      await userEvent.click(await oeffner());
      await userEvent.type(await von(), 'EA Nord');
      await userEvent.type(await text(), 'Zu spät');
      await userEvent.click(taste());
      await waitFor(() => expect(gesendet).toHaveLength(1));
      await userEvent.keyboard('{Escape}');
    };
    const away = async (modul = 'etb/druck') => {
      await go(modul);
      await waitFor(() =>
        expect(document.querySelector('[data-ll-oeffnet="eintragen"]')).toBeNull(),
      );
    };

    it.each([
      ['etb/druck', 422, 'Einsatz abgeschlossen'],
      ['einstellungen', 403, 'Keine Berechtigung'],
      // Dabei bekommt der Entwurf eine neue Kennung.
      ['etb/druck', 409, 'Kennung schon vergeben'],
    ])('trifft die Ablehnung erst dort ein (%s, %i), steht sie danach', async (modul, ...fall) => {
      const release = holdAntwort(reject(...fall));
      await send();
      await away(modul);
      await release();
      await waitFor(() => expect(steht()).toHaveTextContent(`Nicht eingetragen: ${fall[1]}`));
      await go('material');
      await waitFor(async () => expect(await oeffner()).toHaveAccessibleName(NICHT));
      await userEvent.click(await oeffner());
      expect(screen.getByRole('alert')).toHaveTextContent(`Nicht eingetragen: ${fall[1]}`);
      expect(await text()).toHaveValue('Zu spät');

      // Geändert ist sie vergessen, auch nach dem nächsten Weg dorthin.
      await userEvent.type(await text(), '!');
      expect(screen.queryByRole('alert')).toBeNull();
      await away(modul);
      await go('material');
      await waitFor(async () =>
        expect(await oeffner()).toHaveAccessibleName('Eintragen, Entwurf begonnen'),
      );
    });

    it('noch einmal gesendet, steht sie nicht mehr da', async () => {
      antworte = (nr) => (nr === 1 ? reject(422, 'Einsatz abgeschlossen')() : undefined);
      await send();
      await away();
      await go('material');
      await waitFor(async () => expect(await oeffner()).toHaveAccessibleName(NICHT));
      await userEvent.click(await oeffner());
      await userEvent.click(taste());
      await waitFor(async () =>
        expect(await oeffner()).toHaveAccessibleName('Eintragen, neuer Eintrag'),
      );
    });

    it('im ETB geändert, gilt sie nicht mehr', async () => {
      antworte = reject(422, 'Einsatz abgeschlossen');
      await send();
      await waitFor(async () => expect(await oeffner()).toHaveAccessibleName(NICHT));
      await away();
      const [entwurf] = await entwuerfeLaden(1, 7);
      await entwurfSpeichern({ ...entwurf, inhalt: 'Ganz anders' });
      await go('material');
      await waitFor(async () =>
        expect(await oeffner()).toHaveAccessibleName('Eintragen, Entwurf begonnen'),
      );
    });

    it('am Rechner steht der Grund wieder an der Zeile, der Fokus bleibt', async () => {
      antworte = reject(422, 'Einsatz abgeschlossen');
      await renderRahmen();
      await userEvent.type(await von(), 'EA Nord');
      await userEvent.type(await text(), 'Zu spät{Enter}');
      await screen.findByRole('alert');
      await go('etb/druck');
      expect(screen.queryByRole('alert')).toBeNull();
      // Wie „Zurück“: Danach steht der Fokus nirgends.
      act(() => (document.activeElement as HTMLElement).blur());
      fireEvent.click(screen.getByRole('link', { name: 'Nach einsatzdaten' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Einsatz abgeschlossen');
      expect(document.body).toHaveFocus();
    });
  });

  describe('spät angenommen', () => {
    const send = async (breite = 390, hoehe = 844) => {
      setzeViewportBreite(breite);
      setzeViewportHoehe(hoehe);
      await renderRahmen();
      await userEvent.click(await oeffner());
      await userEvent.type(await von(), 'EA Nord');
      await userEvent.type(await text(), 'Vom Handy');
      await userEvent.click(taste());
      await waitFor(() => expect(gesendet).toHaveLength(1));
    };
    const isEingetragen = () =>
      waitFor(() => expect(steht()).toHaveTextContent('Nr. 168 eingetragen'));

    it.each([
      ['Alarme', 'button', /^Alarme/, 'Alarme und Eingänge'],
      ['Bereiche', 'link', 'Führung', 'Führung'],
      ['Einsatzmenü', 'button', /^Einsatz Starkregen/, 'Starkregen'],
    ] as const)('bleibt offen, was inzwischen aufging: %s', async (_name, rolle, name, titel) => {
      const release = holdAntwort();
      await send();
      const oeffnet = screen.getByRole(rolle, { name });
      await userEvent.click(oeffnet);
      const blatt = await screen.findByRole('complementary', { name: titel });
      const fokus = document.activeElement;
      await release();
      await isEingetragen();
      expect(blatt).toBeInTheDocument();
      expect(fokus).toHaveFocus();
      expect(await oeffner()).toHaveAccessibleName('Eintragen, neuer Eintrag');
    });

    it('ist die Zeile schon zu, merkt sie sich keinen Rückweg für das nächste Mal', async () => {
      const release = holdAntwort();
      await send(1280, 720);
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();
      await release();
      await isEingetragen();
      await userEvent.click(await oeffner());
      // Im Kopf neben allem: Dort nimmt nichts den Fokus.
      await userEvent.click(document.querySelector('.ll-rahmen-oben')!);
      expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();
      expect(document.body).toHaveFocus();
    });
  });

  it('mit grobem Zeiger bricht Enter um, gesendet wird mit der Taste', async () => {
    setzeZeigerGrob(true);
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'eins{Enter}zwei');
    expect(await text()).toHaveValue('eins\nzwei');
    expect(gesendet).toEqual([]);
  });

  it('über der Bildschirmtastatur stehen nur die Felder', async () => {
    const vv = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    vi.stubGlobal('visualViewport', vv);
    vi.stubGlobal('innerHeight', 844);
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    fireEvent.focusIn(await text());
    const unten = document.querySelector<HTMLElement>('.ll-rahmen-unten')!;
    expect(unten).not.toHaveAttribute('data-tastatur');
    act(() => {
      vv.height = 508;
      vv.dispatchEvent(new Event('resize'));
    });
    expect(unten).toHaveAttribute('data-tastatur');
    expect(unten.style.getPropertyValue('--ll-tastatur')).toBe('336px');
    vi.unstubAllGlobals();
  });
});

describe('„Dazu“', () => {
  describe.each([
    ['am Rechner in der Zeile', 1440, 900],
    ['am Handy im Blatt', 390, 844],
    ['im flachen Fenster', 844, 390],
  ])('%s', (_name, breite, hoehe) => {
    const open = async () => {
      setzeViewportBreite(breite);
      setzeViewportHoehe(hoehe);
      await renderRahmen();
      if (breite < 1366) await userEvent.click(await oeffner());
      await von();
    };

    it('klappt auf und zu; Gesetztes steht auch zugeklappt da und lässt sich ändern', async () => {
      await open();
      expect(dazu()).toHaveAttribute('aria-expanded', 'false');
      expect([meldeweg(), veranlassung(), eingang()]).toEqual([null, null, null]);
      await userEvent.click(dazu());
      expect(dazu()).toHaveAttribute('aria-expanded', 'true');
      expect(meldeweg()).toHaveFocus();
      expect(document.getElementById(dazu().getAttribute('aria-controls')!)).toContainElement(
        meldeweg(),
      );
      expect(eingang()).toBeChecked();
      // Die Sendetaste bleibt dabei stehen, genau einmal.
      expect(taste()).toBeInTheDocument();
      await userEvent.selectOptions(meldeweg()!, 'Funk');
      await userEvent.type(veranlassung()!, 'Rückfrage');
      await userEvent.click(eingang()!);
      await userEvent.click(dazu());
      expect(dazu()).toHaveAttribute('aria-expanded', 'false');
      expect(meldeweg()).toHaveValue('funk');
      expect(veranlassung()).toHaveValue('Rückfrage');
      expect(eingang()).not.toBeChecked();
      await userEvent.selectOptions(meldeweg()!, 'ohne Angabe');
      expect(meldeweg()).toHaveFocus();
      await userEvent.type(await von(), 'EA Nord');
      expect(meldeweg()).toBeNull();
      await userEvent.type(await text(), 'Pumpe läuft');
      await userEvent.click(taste());
      await waitFor(() => expect(gesendet).toHaveLength(1));
      expect(gesendet[0]).toMatchObject({
        veranlassung: 'Rückfrage',
        in_meldungseingang: false,
      });
    });

    it('wer die Veranlassung zugeklappt leert, behält das Feld, bis er es verlässt', async () => {
      await open();
      await userEvent.click(dazu());
      await userEvent.type(veranlassung()!, 'ab');
      await userEvent.click(dazu());
      await userEvent.clear(veranlassung()!);
      expect(veranlassung()).toHaveFocus();
      await userEvent.type(veranlassung()!, 'neu');
      expect(veranlassung()).toHaveValue('neu');
      await userEvent.clear(veranlassung()!);
      await userEvent.click(await text());
      expect(veranlassung()).toBeNull();
    });
  });

  it('mit dem Fokus darin geschlossen, steht das leere Feld beim nächsten Öffnen nicht da', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    await userEvent.click(dazu());
    await userEvent.click(veranlassung()!);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(await oeffner());
    expect(await text()).toHaveFocus();
    expect(dazu()).toHaveAttribute('aria-expanded', 'false');
    expect(veranlassung()).toBeNull();
  });

  it('„Eingang“ fehlt unter „Dazu“, wo die Art keinen hat', async () => {
    await renderRahmen();
    await text();
    await userEvent.click(dazu());
    const art = screen.getByRole('combobox', { name: 'Art' });
    await userEvent.selectOptions(art, 'Anordnung');
    expect(eingang()).toBeNull();
    expect(meldeweg()).toBeInTheDocument();
    await userEvent.selectOptions(art, 'Lage');
    expect(eingang()).not.toBeChecked();
  });

  it('Mitarbeit bekommt nur Meldung und Lage, den Eingang nur bei der Meldung', async () => {
    einsatz = { ...einsatz, meine_rolle: 'mitarbeit', meine_rechte: rechteFuer('mitarbeit') };
    await renderRahmen();
    await text();
    await userEvent.click(dazu());
    const art = screen.getByRole('combobox', { name: 'Art' });
    expect(within(art).getAllByRole('option')).toHaveLength(2);
    expect(eingang()).toBeChecked();
    await userEvent.selectOptions(art, 'Lage');
    expect(eingang()).toBeNull();
  });

  it('mit gesperrtem Modul Meldungen steht der Eingang aus, der Grund daneben', async () => {
    server.use(
      http.get('/api/incidents/:id/module-access', () =>
        HttpResponse.json(freigabenFixture({ meldungen: { zugriff: false } })),
      ),
    );
    await renderRahmen();
    await text();
    await userEvent.click(dazu());
    await waitFor(() => expect(eingang()).toHaveAttribute('aria-disabled', 'true'));
    expect(eingang()).toHaveAccessibleDescription('Modul Meldungen gesperrt');
    await userEvent.click(eingang()!);
    expect(eingang()).not.toBeChecked();
  });

  it('Enter in der Veranlassung sendet am Rechner, mit dem Finger führt es in den Text', async () => {
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe läuft');
    await userEvent.click(dazu());
    act(() => setzeZeigerGrob(true));
    await userEvent.type(veranlassung()!, 'Rückfrage{Enter}');
    expect(await text()).toHaveFocus();
    expect(gesendet).toEqual([]);
    act(() => setzeZeigerGrob(false));
    await userEvent.type(veranlassung()!, '{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
  });

  it('„/weg“ führt ins Feld wie im ETB, auch wenn „Dazu“ zu ist', async () => {
    await renderRahmen();
    await userEvent.type(await text(), '/weg');
    // Ein Treffer in der Liste, Enter wählt ihn.
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(meldeweg()).toHaveFocus());
    expect(dazu()).toHaveAttribute('aria-expanded', 'false');
    expect(await text()).toHaveValue('');
    await userEvent.selectOptions(meldeweg()!, 'Funk');
    await userEvent.click(await text());
    expect(meldeweg()).toHaveValue('funk');
    expect(gesendet).toEqual([]);
  });
});

describe('Dateien unter „Dazu“', () => {
  const waehle = async (...namen: string[]) => {
    await userEvent.click(screen.getByRole('button', { name: 'Datei wählen' }));
    await userEvent.upload(
      document.querySelector<HTMLInputElement>('input[type="file"]')!,
      namen.map((n) => new File(['a'], n, { type: 'image/jpeg', lastModified: 1 })),
    );
  };
  const openBlatt = async () => {
    setzeViewportBreite(390);
    setzeViewportHoehe(844);
    await renderRahmen();
    await userEvent.click(await oeffner());
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pegelfoto');
    await userEvent.click(dazu());
    await waehle('a.jpg', 'b.jpg');
  };

  it('stehen auch zugeklappt da, lassen sich einzeln und zusammen entfernen', async () => {
    await openBlatt();
    await userEvent.click(dazu());
    expect(dateien()).toEqual(['a.jpg 1 B Entfernen a.jpg', 'b.jpg 1 B Entfernen b.jpg']);
    await userEvent.click(screen.getByRole('button', { name: 'Entfernen a.jpg' }));
    expect(dateien()).toEqual(['b.jpg 1 B Entfernen b.jpg']);
    expect(screen.getByRole('button', { name: 'Datei wählen' })).toHaveFocus();
    await waehle('a.jpg');
    await userEvent.click(screen.getByRole('button', { name: 'Alle entfernen' }));
    expect(dateien()).toEqual([]);
    // Unter dem Fokus verschwindet nichts, danach schon.
    expect(screen.getByRole('button', { name: 'Datei wählen' })).toHaveFocus();
    await userEvent.click(await text());
    expect(screen.queryByRole('button', { name: 'Datei wählen' })).toBeNull();
  });

  it('überleben das Schließen des Blatts und den Weg auf eine andere Seite', async () => {
    await openBlatt();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();
    await userEvent.click(await oeffner());
    expect(dateien()).toHaveLength(2);
    await userEvent.keyboard('{Escape}');
    await go('einstellungen');
    await go('material');
    await userEvent.click(await oeffner());
    expect(dateien()).toHaveLength(2);
    expect(await text()).toHaveValue('Pegelfoto');
  });

  it('kommt eine nicht hoch, steht der Eintrag samt Dateien wieder da, der Grund daneben', async () => {
    server.use(
      http.post('/api/incidents/7/etb/attachments', () =>
        HttpResponse.json({ error: 'Schadsoftware gefunden' }, { status: 422 }),
      ),
    );
    await openBlatt();
    await userEvent.click(taste());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nicht eingetragen: a.jpg nicht hochgeladen: Schadsoftware gefunden',
    );
    expect(await text()).toHaveValue('Pegelfoto');
    expect(dateien()).toHaveLength(2);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(await oeffner());
    expect(dateien()).toHaveLength(2);
    expect(gesendet).toEqual([]);
  });

  it('ohne Netz ist die Wahl gesperrt; mit gewählten sendet die Taste nicht und sagt warum', async () => {
    await openBlatt();
    act(() => setzeOnline(false));
    const wahl = screen.getByRole('button', { name: 'Datei wählen' });
    expect(wahl).toHaveAttribute('aria-disabled', 'true');
    expect(wahl).toHaveAccessibleDescription(/Braucht Netz/);
    await userEvent.click(taste());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ohne Netz geht der Eintrag nicht mit seinen Dateien hinaus',
    );
    expect(wahl).toHaveFocus();
    expect(await queueLaden(1, 7)).toEqual([]);
    expect(await text()).toHaveValue('Pegelfoto');
  });
});

describe('Eigene Stelle', () => {
  const stelle = () => screen.getByRole('combobox', { name: 'Eigene Stelle' });
  const uebernehmen = () => screen.queryByRole('button', { name: 'Übernehmen' });
  const an = () => screen.queryByRole('combobox', { name: 'An' });
  let gespeichert: unknown[];
  const mockStelle = (wert: object | null, antwort?: () => Response) => {
    gespeichert = [];
    server.use(
      http.get('/api/user-settings', () =>
        HttpResponse.json({
          eintraege: wert ? { etb_standard_rufname: JSON.stringify(wert) } : {},
        }),
      ),
      http.put('/api/user-settings/etb_standard_rufname', async ({ request }) => {
        const { wert: neu } = (await request.json()) as { wert: string };
        gespeichert.push(JSON.parse(neu));
        return antwort?.() ?? HttpResponse.json({ eintraege: { etb_standard_rufname: neu } });
      }),
    );
  };

  it('fehlt sie, fragt die Zeile Von und An; gesetzt füllt sie An, ohne im Entwurf zu stehen', async () => {
    mockStelle(null);
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await waitFor(() => expect(an()).toBeInTheDocument());
    await userEvent.click(dazu());
    expect(stelle()).toHaveValue('');
    expect(stelle()).toHaveAttribute('placeholder', 'zum Beispiel ELW 1');
    expect(uebernehmen()).toBeNull();
    // Enter übernimmt die Stelle, es sendet nicht.
    await userEvent.type(await text(), 'Pumpe läuft');
    await userEvent.type(stelle(), 'ELW 2{Enter}');
    await waitFor(() => expect(an()).toBeNull());
    expect(gespeichert).toEqual([{ von: 'ELW 2', an: 'ELW 2' }]);
    expect(gesendet).toEqual([]);
    expect(await text()).toHaveFocus();
    expect((await entwuerfeLaden(1, 7))[0].an).toBeUndefined();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ von: 'EA Nord', an: 'ELW 2' });
  });

  it('halb geändert hält sie das Eintragen an; Esc nimmt es zurück und schließt nichts', async () => {
    mockStelle({ von: 'ELW 1', an: 'ELW 1' });
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe läuft');
    await userEvent.click(dazu());
    await waitFor(() => expect(stelle()).toHaveValue('ELW 1'));
    await userEvent.type(stelle(), '2');
    await userEvent.click(dazu());
    expect(stelle()).toHaveValue('ELW 12');
    await userEvent.click(taste());
    expect(screen.getByRole('alert')).toHaveTextContent('Eigene Stelle noch nicht übernommen');
    expect(stelle()).toHaveFocus();
    expect(gesendet).toEqual([]);
    await userEvent.keyboard('{Escape}');
    expect(stelle()).toHaveValue('ELW 1');
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(taste());
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gespeichert).toEqual([]);
  });

  it('lehnt der Server ab, steht der Grund am Feld, und es gilt die alte', async () => {
    mockStelle({ von: 'ELW 1', an: 'S2' }, () =>
      HttpResponse.json({ error: 'Wert zu lang' }, { status: 400 }),
    );
    await renderRahmen();
    await userEvent.click(await text());
    await userEvent.click(dazu());
    await waitFor(() => expect(stelle()).toHaveValue('ELW 1'));
    // Ein zweiter Name für „An“ stammt aus dem ETB; wer die Stelle ändert, ändert ihn mit.
    expect(stelle()).toHaveAccessibleDescription(/Für „An“ gilt S2/);
    await userEvent.clear(stelle());
    await userEvent.type(stelle(), 'ELW 3');
    await userEvent.click(uebernehmen()!);
    expect(await screen.findByText('Nicht gespeichert: Wert zu lang')).toBeVisible();
    expect(stelle()).toHaveValue('ELW 3');
    expect(gespeichert).toEqual([{ von: 'ELW 3', an: 'ELW 3' }]);
  });
});

describe('Vorschläge für Von und An', () => {
  it('kommen aus denselben Quellen wie im ETB, in deren Folge', async () => {
    merkeZuletzt(KONTEXT_FUNKRUFNAME, 'Deichwache N', 'EA Süd');
    server.use(
      http.get('/api/incidents/7/units', () => HttpResponse.json([einheit(3, { name: 'EA Süd' })])),
      http.get('/api/external-agencies', () =>
        HttpResponse.json([
          { id: 4, bezeichnung: 'Wasserwerk', art: 'sonstige', aktiv: true, zustaendig: false },
        ]),
      ),
    );
    await renderRahmen();
    const feld = await von();
    await userEvent.click(feld);
    const werte = () =>
      [...document.getElementById(feld.getAttribute('list')!)!.querySelectorAll('option')].map(
        (o) => o.value,
      );
    await waitFor(() => expect(werte()).toEqual(['EA Süd', 'Wasserwerk', 'Deichwache N']));
  });
});

describe('Textbausteine, „/“ und „@“', () => {
  const EINGETROFFEN = {
    id: 1,
    label: 'Einheit eingetroffen',
    typ: 'lage',
    inhalt: '{einheit} an {ort} eingetroffen.',
    meldeweg: 'funk',
    veranlassung: null,
    sortier: 10,
    aktiv: true,
  };
  const UNVERAENDERT = {
    ...EINGETROFFEN,
    id: 2,
    label: 'Lage unverändert',
    inhalt: 'Lage unverändert.',
    meldeweg: null,
  };
  beforeEach(() => {
    server.use(
      http.get('/api/etb-snippets', () => HttpResponse.json([EINGETROFFEN, UNVERAENDERT])),
      http.get('/api/incidents/7/units', () => HttpResponse.json([einheit(3, { name: 'EA Süd' })])),
    );
  });
  const liste = () => screen.queryByRole('listbox', { name: 'Vorschläge' });
  const punkte = () =>
    within(screen.getByRole('listbox', { name: 'Vorschläge' }))
      .getAllByRole('option')
      .map((o) => o.textContent);
  const art = () => screen.getByRole('combobox', { name: 'Art' });
  const auswahl = async () => {
    const feld = (await text()) as HTMLTextAreaElement;
    return feld.value.slice(feld.selectionStart, feld.selectionEnd);
  };

  it.each([
    ['über „/“', 1440],
    ['unter „Dazu“ am Handy', 390],
  ])('%s eingesetzt, füllt man die Lücken nacheinander', async (_name, breite) => {
    setzeViewportBreite(breite);
    await renderRahmen();
    if (breite < 768) {
      await userEvent.click(await oeffner());
      await userEvent.click(dazu());
      await userEvent.click(screen.getByRole('button', { name: 'Textbaustein' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Einheit eingetroffen' }));
    } else {
      await userEvent.type(await text(), '/eingetr');
      await screen.findByRole('option', { name: 'Einheit eingetroffen' });
      await userEvent.keyboard('{Enter}');
    }
    expect(await text()).toHaveValue('[Einheit] an [Ort] eingetroffen.');
    expect(art()).toHaveValue('lage');
    expect(meldeweg()).toHaveValue('funk');
    expect(await text()).toHaveFocus();
    expect(await auswahl()).toBe('[Einheit]');
    await userEvent.keyboard('2. SEG');
    expect(screen.getByText('Lücke offen: Ort')).toBeInTheDocument();
    await userEvent.tab();
    expect(await auswahl()).toBe('[Ort]');
    await userEvent.keyboard('Halle 3');
    expect(await text()).toHaveValue('2. SEG an Halle 3 eingetroffen.');
    expect(screen.queryByText(/Lücke/)).toBeNull();
    // Ohne Lücke geht Tab weiter wie überall.
    await userEvent.tab();
    expect(await text()).not.toHaveFocus();
  });

  it('mit offener Lücke fragt die Taste einmal nach', async () => {
    await renderRahmen();
    await userEvent.type(await text(), '/eingetr');
    await screen.findByRole('option', { name: 'Einheit eingetroffen' });
    await userEvent.keyboard('{Enter}2. SEG');
    await userEvent.click(taste());
    expect(screen.getByRole('alert')).toHaveTextContent('Lücke „Ort“ ist noch offen');
    expect(await auswahl()).toBe('[Ort]');
    expect(gesendet).toEqual([]);
    expect(taste()).toHaveTextContent('Trotzdem eintragen');
    await userEvent.click(taste());
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      typ: 'lage',
      inhalt: '2. SEG an [Ort] eingetroffen.',
      meldeweg: 'funk',
    });
  });

  it('nimmt nichts weg, was schon dasteht', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Pegel fällt. /unver');
    await screen.findByRole('option', { name: 'Lage unverändert' });
    await userEvent.keyboard('{Enter}');
    expect(await text()).toHaveValue('Pegel fällt. Lage unverändert.');
  });

  it('„/“ am Zeilenanfang bietet Arten, Felder und Bausteine, mitten im Satz keine Arten', async () => {
    await renderRahmen();
    await userEvent.type(await text(), '/');
    await screen.findByRole('option', { name: 'Lage unverändert' });
    expect(punkte()).toEqual([
      '/meldung',
      '/anordnung',
      '/entscheidung',
      '/lage',
      'Ereigniszeit /zeit 1420',
      'Von',
      'An gesetzt',
      'Meldeweg',
      'Veranlassung',
      'Einheit eingetroffen',
      'Lage unverändert',
    ]);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(art()).toHaveValue('anordnung');
    expect(liste()).toBeNull();
    expect(await text()).toHaveValue('');
    await userEvent.type(await text(), 'Lage /an');
    expect(punkte()).toEqual(['An', 'Veranlassung']);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'An' })).toHaveFocus());
    expect(await text()).toHaveValue('Lage ');
  });

  it('„@“ setzt Von, bei einer Anordnung An, auch mit freiem Namen', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Damm hält @ea');
    await screen.findByRole('option', { name: 'Von: EA Süd' });
    await userEvent.keyboard('{Enter}');
    expect(await von()).toHaveValue('EA Süd');
    expect(await text()).toHaveValue('Damm hält ');
    expect(await text()).toHaveFocus();
    await userEvent.selectOptions(art(), 'Anordnung');
    await userEvent.type(await text(), '@Pegelwart');
    await userEvent.click(screen.getByRole('option', { name: 'An: Pegelwart' }));
    expect(screen.getByRole('combobox', { name: 'An' })).toHaveValue('Pegelwart');
  });

  it('bei offener Liste sendet Enter nie, Esc schließt nur sie', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(await oeffner());
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Damm hält /xyz');
    expect(liste()).toHaveTextContent('Kein Treffer');
    await userEvent.keyboard('{Enter}');
    expect(liste()).toBeNull();
    expect(gesendet).toEqual([]);
    await userEvent.type(await text(), ' /v');
    expect(liste()).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(liste()).toBeNull();
    expect(await text()).toHaveValue('Damm hält /xyz /v');
    await userEvent.type(await text(), 'o');
    expect(liste()).toBeInTheDocument();
    await userEvent.click(await von());
    expect(liste()).toBeNull();
  });
});

/** Drückt an der Seite, wie es die des Tagebuchs tut. */
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const blatt = (name: string) => screen.findByRole('complementary', { name });
/** Bestätigt eine Rückfrage; in den ersten 400 ms nimmt sie nichts an. */
const confirm = async (name: string) => {
  await screen.findAllByRole('alert');
  const frage = document.querySelector('.ll-rueckfrage-frage')!;
  await new Promise((r) => setTimeout(r, 420));
  await userEvent.click(within(frage as HTMLElement).getByRole('button', { name }));
};

describe('useEintragen', () => {
  it('öffnet am Handy das Blatt mit dem begonnenen Eintrag und dem Fokus im Text', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await press('Seite: Eintragen');
    await userEvent.type(await text(), 'Halb');
    await userEvent.keyboard('{Escape}');
    await press('Seite: Eintragen');
    await blatt('Eintragen');
    expect(await text()).toHaveValue('Halb');
    await waitFor(async () => expect(await text()).toHaveFocus());
  });

  it('am Rechner geht der Fokus in die Zeile', async () => {
    await renderRahmen();
    await text();
    await press('Seite: Eintragen');
    await waitFor(async () => expect(await text()).toHaveFocus());
  });

  it('klappt die Zeile auf, wo sie erst auf Druck kommt', async () => {
    await renderRahmen('personen');
    await press('Seite: Berichtigen');
    expect(await text()).toHaveValue('Pegel 3,20 m');
    expect(await text()).toHaveFocus();
  });

  it.each([
    ['auf der Seite ohne Schreibzeile', 'etb/druck', {}],
    ['ohne Recht', 'einsatzdaten', { meine_rechte: [] }],
    ['im abgeschlossenen Einsatz', 'einsatzdaten', { status: 'abgeschlossen' }],
  ] as const)('ist %s null: Dort fehlt die Taste', async (_, modul, over) => {
    einsatz = { ...einsatz, ...over } as EinsatzAnzeige;
    await renderRahmen(modul);
    expect(screen.getByText('Hier trägt niemand ein')).toBeInTheDocument();
  });
});

describe('Berichtigen', () => {
  it('am Handy: Der Kopf nennt die Nummer, unverändert sagt die Taste warum, Abbrechen führt zurück', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await press('Seite: Eintragen');
    await userEvent.type(await text(), 'Halb');
    await press('Seite: Berichtigen');
    const b = await blatt('Berichtigt Nr. 184');
    expect(await text()).toHaveValue('Pegel 3,20 m');
    expect(await von()).toHaveValue('EA Nord');
    expect(screen.getByRole('combobox', { name: 'An' })).toHaveValue('ELW 2');
    expect(meldeweg()).toHaveValue('funk');
    expect(screen.queryByRole('combobox', { name: 'Art' })).toBeNull();
    const senden = within(b).getByRole('button', { name: 'Eintragen' });
    expect(senden).toHaveAttribute('aria-disabled', 'true');
    expect(senden).toHaveAccessibleDescription('Noch nichts geändert');
    expect(blaue()).toEqual([]);

    // Ohne Änderung braucht es keine Frage.
    await userEvent.click(within(b).getByRole('button', { name: 'Abbrechen' }));
    await blatt('Eintragen');
    expect(await text()).toHaveValue('Halb');
    expect(screen.queryByRole('button', { name: /beiseite/ })).toBeNull();
  });

  it('geändert fragt Abbrechen nach; gesendet steht der begonnene Eintrag wieder da', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await press('Seite: Eintragen');
    await userEvent.type(await text(), 'Halb');
    await press('Seite: Berichtigen');
    const b = await blatt('Berichtigt Nr. 184');
    await userEvent.type(await text(), ', steigt');
    await userEvent.click(within(b).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Berichtigung von Nr. 184 verwerfen?');
    await userEvent.click(within(b).getByRole('button', { name: /Behalten/ }));
    expect(await text()).toHaveValue('Pegel 3,20 m, steigt');
    await userEvent.click(within(b).getByRole('button', { name: 'Eintragen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ typ: 'berichtigung', berichtigt_eintrag_id: 910 });
    await waitFor(() => expect(steht()).toHaveTextContent('Nr. 168 berichtigt Nr. 184'));
    await blatt('Eintragen');
    expect(await text()).toHaveValue('Halb');
  });

  it('unverändert geschlossen ist sie weg, der nächste Eintrag landet nicht in ihr', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await press('Seite: Berichtigen');
    await blatt('Berichtigt Nr. 184');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(await screen.findByRole('button', { name: 'Eintragen, neuer Eintrag' }));
    await blatt('Eintragen');
    expect(await text()).toHaveValue('');
  });

  it('am Rechner steht es über dem Text, mit Abbrechen', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Halb');
    await press('Seite: Berichtigen');
    expect(await screen.findByText('Berichtigt Nr. 184')).toBeVisible();
    await userEvent.type(await text(), '!');
    await press('Abbrechen');
    await confirm('Verwerfen');
    await waitFor(async () => expect(await text()).toHaveValue('Halb'));
    expect(screen.queryByText('Berichtigt Nr. 184')).toBeNull();
  });

  it('ein leeres An zeigt, dass die eigene Stelle gilt', async () => {
    await renderRahmen();
    await press('Seite: Berichtigen');
    const an = screen.getByRole('combobox', { name: 'An' });
    await userEvent.clear(an);
    expect(an).toHaveAttribute('placeholder', 'ELW 1');
  });
});

describe('Berichtigen an der Quittung', () => {
  const enter = async (inhalt = 'Pumpe läuft') => {
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), inhalt);
    await userEvent.click(taste());
    await waitFor(() => expect(steht()).not.toBeEmptyDOMElement());
  };
  const griff = () => screen.queryByRole('button', { name: 'Berichtigen' });

  it('öffnet den eben gesendeten Eintrag, auch von einer anderen Seite', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await press('Seite: Eintragen');
    await enter();
    await go('material');
    await screen.findByRole('heading', { name: 'Material' });
    await press('Berichtigen');
    await blatt('Berichtigt Nr. 168');
    expect(await text()).toHaveValue('Pumpe läuft');
    expect(steht()).toBeEmptyDOMElement();
  });

  it('fehlt ohne Netz und auf einer Seite ohne Schreibzeile', async () => {
    await renderRahmen();
    await enter();
    expect(griff()).toBeInTheDocument();
    await go('etb/druck');
    await waitFor(() => expect(griff()).toBeNull());
    expect(steht()).toHaveTextContent('Nr. 168');
    await go('einsatzdaten');
    await text();
    server.use(http.post('/api/incidents/7/etb', () => HttpResponse.error()));
    act(() => setzeOnline(false));
    await enter('Ohne Netz');
    expect(steht()).toHaveTextContent('Vorgemerkt');
    expect(griff()).toBeNull();
  });

  it('Mitarbeit hat ihn nur am eigenen Eintrag, der nicht als Meldung in der Lage steht', async () => {
    einsatz = { ...einsatz, meine_rolle: 'mitarbeit', meine_rechte: rechteFuer('mitarbeit') };
    const antwort = (inLage: boolean) =>
      HttpResponse.json(
        { ...EINTRAG, id: 901, lfd_nr: 168, erfasser_id: 1, meldung_in_lage: inLage },
        { status: 201 },
      );
    antworte = (nr) => antwort(nr === 1);
    await renderRahmen();
    await enter();
    expect(griff()).toBeNull();
    await enter('Zweiter');
    await waitFor(() => expect(griff()).toBeInTheDocument());
  });
});

describe('Beiseite', () => {
  it('„Neuer Eintrag“ macht am Handy Platz, „1 beiseite“ holt ihn zurück; die Taste erinnert daran', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await press('Seite: Eintragen');
    expect(screen.queryByRole('button', { name: 'Neuer Eintrag' })).toBeNull();
    await userEvent.type(await text(), 'Halb');
    await press('Neuer Eintrag');
    expect(await text()).toHaveValue('');
    expect(await text()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Eintragen, Entwurf beiseite' }));
    await press('1 beiseite');
    expect(await text()).toHaveValue('Halb');
    expect(await text()).toHaveFocus();
  });

  it('mehrere stehen mit Uhrzeit und Anfang zur Wahl; Verwerfen fragt nach', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await press('Seite: Eintragen');
    for (const t of ['Erster', 'Zweiter']) {
      await userEvent.type(await text(), t);
      await press('Neuer Eintrag');
    }
    await press('2 beiseite');
    const liste = () => within(screen.getByRole('list', { name: 'Beiseite' }));
    expect(liste().getAllByRole('listitem')).toHaveLength(2);
    // Die Taste sagt, was sie tut, und nennt den Eintrag; geholt ist er mit einem Druck.
    expect(liste().getByRole('button', { name: /^\d{4} Zweiter Zurückholen$/ })).toBeVisible();
    await userEvent.click(liste().getByRole('button', { name: /Erster Zurückholen$/ }));
    expect(await text()).toHaveValue('Erster');
    await press('Neuer Eintrag');
    await press('2 beiseite');
    await userEvent.click(
      within(liste().getByText('Zweiter').closest('li')!).getByRole('button', {
        name: 'Verwerfen',
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('„Zweiter“ verwerfen?');
    expect(await entwuerfeLaden(1, 7)).toHaveLength(2);
    await confirm('Verwerfen');
    await screen.findByRole('button', { name: '1 beiseite' });
    expect((await entwuerfeLaden(1, 7)).map((e) => e.inhalt)).toEqual(['Erster']);
  });

  it('am Rechner stehen „Neuer Eintrag“ und „Verwerfen“ unter „Dazu“', async () => {
    await renderRahmen();
    await userEvent.type(await text(), 'Halb');
    expect(screen.queryByRole('button', { name: 'Neuer Eintrag' })).toBeNull();
    await userEvent.click(dazu());
    await press('Verwerfen');
    await confirm('Verwerfen');
    await waitFor(async () => expect(await text()).toHaveValue(''));
    expect(await entwuerfeLaden(1, 7)).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Verwerfen' })).toBeNull();
  });

  it('ein abgelehnter lässt sich neben dem Grund verwerfen, nach der Frage', async () => {
    antworte = () => HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe{Enter}');
    await screen.findByText('Nicht eingetragen: Keine Berechtigung');
    await press('Verwerfen');
    expect(await text()).toHaveValue('Pumpe');
    await confirm('Verwerfen');
    await waitFor(async () => expect(await text()).toHaveValue(''));
    expect(screen.queryByText(/Nicht eingetragen/)).toBeNull();
  });

  it('was gerade hinausgeht, steht nach einem Umweg über das Tagebuch nirgends noch einmal', async () => {
    const release = holdAntwort();
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe{Enter}');
    await go('etb/druck');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    await go('einsatzdaten');
    expect(await text()).toHaveValue('');
    expect(screen.queryByRole('button', { name: /beiseite/ })).toBeNull();
    await release();
    await waitFor(() => expect(steht()).toHaveTextContent('Nr. 168'));
    expect(await text()).toHaveValue('');
    expect(screen.queryByRole('button', { name: /beiseite/ })).toBeNull();
    expect(gesendet).toHaveLength(1);
  });

  it.each([
    [409, 'Kennung schon vergeben'],
    [422, 'Nein'],
  ])('wird er dann abgelehnt (%i), steht er wieder da', async (status, error) => {
    const release = holdAntwort(reject(status, error));
    await renderRahmen();
    await userEvent.type(await von(), 'EA Nord');
    await userEvent.type(await text(), 'Pumpe{Enter}');
    await go('etb/druck');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull());
    await go('einsatzdaten');
    await text();
    await release();
    await userEvent.click(await screen.findByRole('button', { name: 'Zeigen' }));
    expect(await text()).toHaveValue('Pumpe');
    expect(await entwuerfeLaden(1, 7)).toHaveLength(1);
  });
});

describe('Eine Datei fehlt nach dem Neuladen', () => {
  it('steht auch zugeklappt da; „Weglassen“ gibt den Eintrag frei', async () => {
    await entwurfSpeichern({
      id: 'e-1',
      benutzer_id: 1,
      einsatz_id: 7,
      inhalt: 'Pumpe läuft',
      typ: 'meldung',
      von: 'EA Nord',
      datei_namen: ['Pegel.jpg'],
      erstellt_at: '2026-05-29T09:00:00Z',
      geaendert_at: '2026-05-29T09:00:00Z',
    });
    await renderRahmen();
    const hinweis = await screen.findByText('Nach dem Neuladen fehlt: Pegel.jpg');
    expect(hinweis).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Datei wählen' })).toBeVisible();
    await userEvent.click(taste());
    // Ein Satz, an derselben Stelle. Er kommt neu dazu, sonst läse ihn nicht jeder vor.
    expect(screen.getByRole('alert')).toHaveTextContent('Nicht eingetragen: Pegel.jpg fehlt');
    expect(screen.getAllByText(/Pegel\.jpg/)).toHaveLength(1);
    expect(hinweis).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Datei wählen' })).toHaveFocus();
    expect(gesendet).toEqual([]);
    await press('Weglassen');
    expect(screen.queryByText(/Pegel\.jpg/)).toBeNull();
    await userEvent.click(taste());
    await waitFor(() => expect(gesendet).toHaveLength(1));
  });
});
