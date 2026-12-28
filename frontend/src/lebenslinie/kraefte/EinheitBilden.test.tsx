import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useBlocker } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EinheitTyp } from '../../api/types';
import { erzeugeQueryClient } from '../../api/queryClient';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { server } from '../../test/server';
import { setzeOnline } from '../../test/utils';
import {
  akte,
  API,
  bilde,
  bildeAusVorlage,
  clearStand,
  druecke,
  imRahmen,
  klappe,
  knopf,
  ladeNichts,
  lehneAb,
  neuLaden,
  quittung,
  renderSeite as renderMitClient,
  resetStand,
  setzeLokal,
  stand,
  stop,
  verliereAntwort,
} from './akteUmgebung';
import { einheit, person } from './kraefteFixture';
import { vorlage, vorschau, vorschauFahrzeug, vorschauPerson } from './vorlageFixture';

/*
 * „Einheit bilden“ im Seitenplatz. Der Server nähme dieselbe Einheit zweimal an und sagt nach einer
 * verlorenen Antwort nichts: Das Formular bildet nie still doppelt und behauptet nichts, was niemand
 * weiß.
 */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const TYPEN = [
  { id: 4, label: 'Zug', sortier: 1 },
  { id: 2, label: 'Staffel', sortier: 2 },
] as EinheitTyp[];
const bei3 = { zustand: 'gebunden', einheit_id: 3, einheit_name: 'Logistiktrupp' } as const;
const bei2 = { zustand: 'gebunden', einheit_id: 2, einheit_name: 'Betreuungsgruppe' } as const;

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.einheitTypen = TYPEN;
  stand.vorlagen = [vorlage(1, 'Sanitätszug'), vorlage(2, 'Rettungsstaffel', 1)];
  stand.vorschauen = [vorschau()];
});
afterEach(clearStand);

const formular = (titel = 'Einheit bilden') => akte(titel);
const nameFeld = async () => within(await formular()).findByRole('textbox', { name: 'Name' });
const tippe = async (name: string) => {
  const feld = await nameFeld();
  await userEvent.clear(feld);
  await userEvent.type(feld, name);
};
const waehle = async (titel: string, option: string, a?: HTMLElement) => {
  const in_ = a ?? (await formular());
  await klappe(titel, in_);
  const teil = [...in_.querySelectorAll('details')].find((d) =>
    d.querySelector('summary')!.textContent!.startsWith(titel),
  )!;
  await userEvent.click(await within(teil).findByRole('radio', { name: option }));
};
const kasten = async (name: string) => within(await formular()).findByRole('checkbox', { name });
/** Die blaue Taste unten; ihr Text ändert sich mit der Auswahl. */
const haupt = async (titel?: string) =>
  (await formular(titel)).querySelector<HTMLElement>('.ll-akte-fuss .ll-taste-haupt')!;
const hauptText = async () => (await haupt()).querySelector('.ll-taste-text')!.textContent;
const bildeJetzt = async (titel?: string) => userEvent.click(await haupt(titel));
const fuss = async () => (await formular()).querySelector('.ll-akte-fuss')!;
const gebildete = () => stand.gesendet.filter(([was]) => was.startsWith('POST units'));
const NEU = '?bilden=neu';
const renderSeite = (suche = NEU, imRouter?: React.ReactNode) =>
  renderMitClient(suche, erzeugeQueryClient({ queries: { retry: false } }), imRouter);
/** Hält jeden Wechsel an, der das Formular schlösse. */
function Verlassen() {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.search.includes('bilden') && !nextLocation.search.includes('bilden'),
  );
  return blocker.state === 'blocked' ? (
    <button type="button" onClick={() => blocker.reset()}>
      Bleiben
    </button>
  ) : null;
}
const mitVorlage = async () => {
  renderSeite();
  await klappeUndVorlage();
};
const klappeUndVorlage = async () => {
  const a = await formular();
  await within(a).findByRole('radio', { name: 'ohne Vorlage', hidden: true });
  await waehle('Vorlage', 'Sanitätszug', a);
  await within(a).findByRole('checkbox', { name: '83-1' });
};

describe('Ohne Vorlage', () => {
  it('nötig ist nur der Name, alles andere bleibt leer; danach steht die Akte der neuen Einheit da', async () => {
    renderSeite('');
    await screen.findByRole('button', { name: 'San-Zug' });
    await act(async () => stand.geh(NEU));
    await formular();
    expect(await hauptText()).toBe('Einheit bilden');
    expect(await fuss()).toHaveTextContent('Ein ETB-Eintrag. Lässt sich nicht zurücknehmen.');
    await tippe('Fachgruppe Licht');
    await bildeJetzt();
    const neu = await akte('Fachgruppe Licht');
    await waitFor(() => expect(neu).toHaveFocus());
    expect(gebildete()).toEqual([
      ['POST units', { name: 'Fachgruppe Licht', typ_id: null, abschnitt_id: null }],
    ]);
    expect(quittung()).toHaveTextContent('Fachgruppe Licht gebildet');
    expect(quittung()).not.toHaveTextContent('Zurücknehmen');
    // Zurück führt zur Tafel, nicht in ein leeres Formular.
    await act(async () => stand.geh(-1));
    expect(stand.ort()).toBe('/einsaetze/7/kraefteuebersicht');
  });

  it('ohne Namen geht nichts hinaus, und der Fokus steht am Feld', async () => {
    renderSeite();
    await formular();
    await bildeJetzt();
    expect(await nameFeld()).toBeInvalid();
    expect(await nameFeld()).toHaveFocus();
    expect(await nameFeld()).toHaveAttribute('data-grund-im-fuss');
    expect(gebildete()).toEqual([]);
  });

  it('nennt den gewählten Typ und nimmt Abschnitt und Obereinheit mit', async () => {
    renderSeite();
    await tippe('Erkunder');
    await waehle('Typ', 'Staffel');
    expect(await hauptText()).toBe('Staffel bilden');
    await waehle('Unterstellt', 'San-Zug');
    const a = await formular();
    // Der Abschnitt folgt der Obereinheit, solange ihn niemand gewählt hat.
    expect(within(a).getByRole('radio', { name: 'Sanitätsdienst', hidden: true })).toBeChecked();
    expect(within(a).getByRole('button', { name: /^Vorlage / })).toHaveAccessibleDescription(
      'Unter einer Einheit geht es nur ohne Vorlage',
    );
    await bildeJetzt();
    await akte('Erkunder');
    expect(gebildete()[0][1]).toEqual({
      name: 'Erkunder',
      typ_id: 2,
      abschnitt_id: 10,
      ueber_einheit_id: 1,
    });
  });

  it('sagt, wenn es den Namen schon gibt, und bildet trotzdem', async () => {
    renderSeite();
    await tippe('san-zug');
    expect(await nameFeld()).toHaveAccessibleDescription('„san-zug“ gibt es schon.');
    await bildeJetzt();
    await akte('san-zug');
    expect(gebildete()).toHaveLength(1);
  });

  it('geht auch, wenn die Vorlagen nicht laden', async () => {
    server.use(
      http.get('/api/unit-templates', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    renderSeite();
    const a = await formular();
    await within(a).findByText('Ohne Vorlage geht es weiter.');
    await tippe('Erkunder');
    await bildeJetzt();
    await akte('Erkunder');
  });
});

describe('Aus einer Vorlage', () => {
  it('schlägt den Namen vor, nimmt mit, was frei ist, und wählt keine Person', async () => {
    await mitVorlage();
    expect(await nameFeld()).toHaveValue('Sanitätszug');
    expect(await kasten('11-1')).toBeChecked();
    expect(await kasten('83-1')).toBeChecked();
    expect(await kasten('Anna')).not.toBeChecked();
    expect(await hauptText()).toBe('Zug mit 1 Untereinheit und 2 Fahrzeugen bilden');
    await druecke('alle 2 übernehmen', await formular());
    expect(await hauptText()).toBe('Zug mit 1 Untereinheit, 2 Fahrzeugen und 2 Kräften bilden');
    await userEvent.click(await kasten('83-1'));
    expect(await kasten('Anna')).toHaveAccessibleDescription('Rettungsstaffel, ohne Fahrzeug');
    await bildeJetzt();
    await akte('Sanitätszug');
    expect(gebildete()).toEqual([
      [
        'POST units/from-template',
        {
          vorlage_id: 1,
          erwartet_stand: 'a1',
          name: 'Sanitätszug',
          abschnitt_id: null,
          fahrzeuge: [{ fahrzeug_id: 101, umhaengen: false }],
          personal: [
            { personal_id: 201, umhaengen: false },
            { personal_id: 202, umhaengen: false },
          ],
          material: [],
        },
      ],
    ]);
    expect(quittung()).toHaveTextContent(
      'Sanitätszug gebildet, 1 Untereinheit, 1 Fahrzeug, 2 Kräfte',
    );
  });

  it('nennt den Typ aus der Vorlage, und warum es keine Obereinheit gibt', async () => {
    await mitVorlage();
    const a = await formular();
    expect(within(a).getByRole('button', { name: /^Typ / })).toHaveAccessibleDescription(
      'Kommt aus der Vorlage',
    );
    expect(within(a).getByRole('button', { name: /^Unterstellt / })).toHaveAccessibleDescription(
      'Aus einer Vorlage nur ohne Obereinheit, danach verschieben',
    );
  });

  it('behält einen getippten Namen und zählt sonst weiter', async () => {
    stand.einheiten = [...stand.einheiten, einheit(5, 'Sanitätszug', null)];
    await mitVorlage();
    expect(await nameFeld()).toHaveValue('Sanitätszug 2');
    await tippe('Zug Nord');
    await waehle('Vorlage', 'ohne Vorlage');
    expect(await nameFeld()).toHaveValue('Zug Nord');
  });

  it('mit Handschuh steht eine lange Folge im Formular, und der Fuß führt hin', async () => {
    localStorage.setItem('lifeline-hub.dichte', 'handschuh');
    stand.vorschauen[0].knoten[1].personal[0] = vorschauPerson(201, 'Anna', {
      ...bei2,
      ep_id: 1,
      einheitsfuehrer: true,
    });
    await mitVorlage();
    await userEvent.click(await kasten('Anna'));
    expect(await fuss()).toHaveTextContent('Ändert auch anderes. Lässt sich nicht zurücknehmen.');
    expect(await fuss()).not.toHaveTextContent('Führung endet');
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Ansehen' }));
    expect(document.activeElement).toHaveTextContent(
      'Fehlt dann bei Betreuungsgruppe: Anna (Führung endet).',
    );
  });

  it('wer woanders eingesetzt ist, ist nie vorgewählt; gewählt sagt die Folge, wem er fehlt', async () => {
    stand.vorschauen[0].knoten[1].personal[0] = vorschauPerson(201, 'Anna', {
      ...bei2,
      ep_id: 1,
      einheitsfuehrer: true,
    });
    stand.vorschauen[0].knoten[1].fahrzeuge.push(
      vorschauFahrzeug(103, '85-1', { zustand: 'ausser_dienst' }),
    );
    await mitVorlage();
    expect(await kasten('Anna')).not.toBeChecked();
    expect(await kasten('Anna')).toHaveAccessibleDescription(
      'führt Betreuungsgruppe, würde dort fehlen',
    );
    expect(await formular()).toHaveTextContent('85-1, außer Dienst');
    await userEvent.click(await kasten('Anna'));
    expect(await fuss()).toHaveTextContent(
      'Fehlt dann bei Betreuungsgruppe: Anna (Führung endet).',
    );
    await bildeJetzt();
    await akte('Sanitätszug');
    expect((gebildete()[0][1] as { personal: unknown }).personal).toEqual([
      { personal_id: 201, umhaengen: true, erwartet_einheit_id: 2, erwartet_ef_id: null },
    ]);
  });

  it('wer auf einem mitkommenden Fahrzeug sitzt, zählt mit und lässt sich nicht abwählen', async () => {
    stand.vorschauen[0].knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', {
      zustand: 'frei',
      ef_id: 20,
    });
    stand.vorschauen[0].knoten[1].personal[0] = vorschauPerson(201, 'Anna', {
      zustand: 'frei',
      ep_id: 1,
      ef_id: 20,
      fahrzeug_id: 102,
      fahrzeug_name: '83-1',
    });
    stand.personal = [{ ...person(1, null), fahrzeug_id: 20 }];
    await mitVorlage();
    expect(await kasten('Anna')).toBeChecked();
    expect(await kasten('Anna')).toHaveAccessibleDescription(/kommt mit 83-1 mit/);
    expect(await hauptText()).toBe('Zug mit 1 Untereinheit, 2 Fahrzeugen und 1 Kraft bilden');
  });

  it('lädt die Vorschau nicht, bleibt „Ohne Vorlage“ offen', async () => {
    stand.vorschauen = [];
    renderSeite();
    const a = await formular();
    await within(a).findByRole('radio', { name: 'Sanitätszug', hidden: true });
    await waehle('Vorlage', 'Sanitätszug', a);
    expect(await knopf('Ohne Vorlage bilden', a)).toBeVisible();
    expect(await haupt()).toHaveAccessibleDescription(/^Vorlage nicht geladen/);
    await druecke('Ohne Vorlage bilden', a);
    await tippe('Erkunder');
    await bildeJetzt();
    await akte('Erkunder');
  });
});

describe('Ist eine Vorlage gewählt', () => {
  const kopf = async () =>
    [...(await formular()).querySelectorAll('summary')].find((s) =>
      s.textContent!.startsWith('Vorlage'),
    )!;
  const isOffen = async () => (await kopf()).parentElement!.hasAttribute('open');

  it('klappt die Auswahl zu, die Zeile nennt sie und behält den Fokus; sie geht wieder auf', async () => {
    await mitVorlage();
    expect(await isOffen()).toBe(false);
    expect(await kopf()).toHaveTextContent('Vorlage, Sanitätszug');
    expect(await kopf()).toHaveFocus();
    await userEvent.click(await kopf());
    expect(await isOffen()).toBe(true);
    // Dieselbe noch einmal bestätigt sie nur: Was sonst gewählt ist, bleibt.
    await userEvent.click(await kasten('Anna'));
    await userEvent.click(within(await formular()).getByRole('radio', { name: 'Sanitätszug' }));
    expect(await isOffen()).toBe(false);
    expect(await kasten('Anna')).toBeChecked();
    await waehle('Vorlage', 'ohne Vorlage');
    expect(await isOffen()).toBe(false);
    expect(await kopf()).toHaveTextContent('Vorlage, ohne Vorlage');
  });

  it('mit der Tastatur erst mit Enter, nicht beim Wandern', async () => {
    renderSeite('?bilden=vorlage');
    const erste = await within(await formular()).findByRole('radio', { name: 'ohne Vorlage' });
    act(() => erste.focus());
    await userEvent.keyboard('{ArrowDown}');
    expect(within(await formular()).getByRole('radio', { name: 'Sanitätszug' })).toHaveFocus();
    expect(await isOffen()).toBe(true);
    expect(await kopf()).toHaveTextContent('Vorlage, ohne Vorlage');
    await userEvent.keyboard('{Enter}');
    expect(await isOffen()).toBe(false);
    expect(await kopf()).toHaveTextContent('Vorlage, Sanitätszug');
    expect(await kopf()).toHaveFocus();
  });

  it('trifft der zweite Klick eines Doppelklicks nichts, was darunter hochrückt', async () => {
    await mitVorlage();
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    await waehle('Vorlage', 'ohne Vorlage');
    await waehle('Vorlage', 'Sanitätszug');
    const zeile = await kasten('83-1');
    fireEvent.click(zeile, { detail: 2 });
    expect(zeile).toBeChecked();
    fireEvent.click(zeile, { detail: 1 });
    expect(zeile).not.toBeChecked();
  });
});

describe('Lehnt der Server ab', () => {
  it('steht der Grund an der Zeile, der Fokus dort, und nichts ist gebildet', async () => {
    await mitVorlage();
    stand.vorschauen = [vorschau()];
    stand.vorschauen[0].knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', bei3);
    lehneAb('units/from-template', '1 Kraft lässt sich nicht mitnehmen', 'post', {
      zeilen: [{ art: 'fahrzeug', id: 102, grund: 'in «Logistiktrupp»' }],
    });
    await bildeJetzt();
    await waitFor(async () => expect(await kasten('83-1')).toBeInvalid());
    await waitFor(async () => expect(await kasten('83-1')).toHaveFocus());
    expect(await kasten('83-1')).toHaveAccessibleDescription(
      'RTW, ist bei Logistiktrupp, würde dort fehlen inzwischen vergeben',
    );
    expect(await kasten('83-1')).not.toBeChecked();
    // Der ganze Satz steht zuoberst im Formular, bei der Taste eine Zeile, die hinführt.
    expect(within(await formular()).getByRole('alert')).toHaveTextContent(
      'Nichts gebildet: 1 Kraft lässt sich nicht mitnehmen',
    );
    expect(await fuss()).toHaveTextContent('Nichts gebildet: 1 Grund');
    (await haupt()).focus();
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Ansehen' }));
    expect(await kasten('83-1')).toHaveFocus();
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Ansehen' }));
    expect(within(await formular()).getByRole('alert')).toHaveFocus();
    expect(stand.einheiten).toHaveLength(4);
    // Der nächste Druck nimmt es nicht still mit.
    await bildeJetzt();
    await akte('Sanitätszug');
    expect((gebildete()[1][1] as { fahrzeuge: unknown }).fahrzeuge).toEqual([
      { fahrzeug_id: 101, umhaengen: false },
    ]);
  });

  it('steht die Zeile noch, wo sie war, nennt der Grund den Ort', async () => {
    await mitVorlage();
    lehneAb('units/from-template', '1 Kraft lässt sich nicht mitnehmen', 'post', {
      zeilen: [{ art: 'fahrzeug', id: 102, grund: 'in «Logistiktrupp»' }],
    });
    await bildeJetzt();
    await waitFor(async () => expect(await kasten('83-1')).toBeInvalid());
    expect(await kasten('83-1')).toHaveAccessibleDescription('RTW in «Logistiktrupp»');
  });

  it('öffnet der Grund die Klappe seiner Zeile, auch wenn jemand sie zugeklappt hat', async () => {
    await mitVorlage();
    const teil = async () =>
      [...(await formular()).querySelectorAll('details')].find((d) =>
        d.querySelector('summary')!.textContent!.startsWith('Rettungsstaffel'),
      )!;
    for (const mal of [1, 2]) {
      if ((await teil()).open) await userEvent.click((await teil()).querySelector('summary')!);
      expect((await teil()).open).toBe(false);
      lehneAb('units/from-template', '1 Kraft lässt sich nicht mitnehmen', 'post', {
        zeilen: [{ art: 'fahrzeug', id: 102, grund: 'in «Logistiktrupp»' }],
      });
      await bildeJetzt();
      await waitFor(() => expect(gebildete()).toHaveLength(mal));
      await waitFor(async () => expect((await teil()).open).toBe(true));
      await waitFor(async () => expect(await kasten('83-1')).toHaveFocus());
    }
  });

  it('steht der Fokus auch an einer Zeile, die gar nicht mehr geht', async () => {
    await mitVorlage();
    stand.vorschauen = [vorschau()];
    stand.vorschauen[0].knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', {
      zustand: 'ausser_dienst',
    });
    lehneAb('units/from-template', '1 Kraft lässt sich nicht mitnehmen', 'post', {
      zeilen: [{ art: 'fahrzeug', id: 102, grund: 'außer Dienst' }],
    });
    await bildeJetzt();
    await waitFor(() => expect(document.activeElement).toHaveTextContent('83-1, außer Dienst'));
  });

  const ansehen = async () =>
    userEvent.click(within(await formular()).getByRole('button', { name: 'Ansehen' }));
  const lehneZweiAb = () =>
    lehneAb('units/from-template', '2 Kräfte lassen sich nicht mitnehmen', 'post', {
      zeilen: [
        { art: 'fahrzeug', id: 101, grund: 'in «Betreuungsgruppe»' },
        { art: 'fahrzeug', id: 102, grund: 'in «Logistiktrupp»' },
      ],
    });

  it.each([
    ['unverändert ist', () => undefined],
    [
      'ausbleibt',
      () =>
        server.use(
          http.get(`${API}/units/from-template/:id`, () =>
            HttpResponse.json({ error: 'x' }, { status: 503 }),
          ),
        ),
    ],
  ])('folgt der Fuß den offenen Gründen, auch wenn die Vorschau %s', async (_, stelle) => {
    await mitVorlage();
    stelle();
    lehneZweiAb();
    await bildeJetzt();
    await waitFor(async () => expect(await fuss()).toHaveTextContent('Nichts gebildet: 2 Gründe'));
    await ansehen();
    expect(await kasten('11-1')).toHaveFocus();
    await userEvent.click(await kasten('11-1'));
    expect(await fuss()).toHaveTextContent('Nichts gebildet: 1 Grund');
    await ansehen();
    expect(await kasten('83-1')).toHaveFocus();
    // Was mit den Gründen nichts zu tun hat, nimmt sie nicht mit.
    await tippe('Zug Nord');
    expect(await fuss()).toHaveTextContent('Nichts gebildet: 1 Grund');
    await userEvent.click(await kasten('83-1'));
    expect(await fuss()).not.toHaveTextContent('Nichts gebildet');
    expect(within(await formular()).queryByRole('button', { name: 'Ansehen' })).toBeNull();
    expect(await fuss()).toHaveTextContent('Ein ETB-Eintrag. Lässt sich nicht zurücknehmen.');
  });

  it('zählt der Fuß einen fehlenden Namen zu den Gründen, und „Ansehen“ findet beide', async () => {
    await mitVorlage();
    lehneAb('units/from-template', '1 Kraft lässt sich nicht mitnehmen', 'post', {
      zeilen: [{ art: 'fahrzeug', id: 102, grund: 'in «Logistiktrupp»' }],
    });
    await bildeJetzt();
    await waitFor(async () => expect(await fuss()).toHaveTextContent('1 Grund'));
    await userEvent.clear(await nameFeld());
    await bildeJetzt();
    expect(await fuss()).toHaveTextContent('Nichts gebildet: 2 Gründe');
    await ansehen();
    expect(await nameFeld()).toHaveFocus();
    expect(await nameFeld()).not.toHaveAttribute('data-grund-im-fuss');
    await ansehen();
    expect(await kasten('83-1')).toHaveFocus();
  });

  it('zählt der Fuß nicht mehr, was gar nicht mehr mitkommen kann', async () => {
    await mitVorlage();
    stand.vorschauen = [vorschau()];
    stand.vorschauen[0].knoten[0].fahrzeuge = [];
    stand.vorschauen[0].knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', {
      zustand: 'ausser_dienst',
    });
    lehneZweiAb();
    await bildeJetzt();
    await waitFor(async () => expect(await fuss()).toHaveTextContent('2 Gründe'));
    await tippe('Zug Nord');
    expect(await fuss()).not.toHaveTextContent('Nichts gebildet');
    expect(await fuss()).toHaveTextContent('Kommt nicht mehr mit: 1');
  });

  it('nimmt „keine“ die Gründe der abgewählten Zeilen mit', async () => {
    stand.vorschauen[0].knoten[1].fahrzeuge.push(vorschauFahrzeug(103, '83-2'));
    await mitVorlage();
    lehneZweiAb();
    await bildeJetzt();
    await waitFor(async () => expect(await fuss()).toHaveTextContent('2 Gründe'));
    await userEvent.click(within(await formular()).getByRole('button', { name: 'keine' }));
    expect(await kasten('83-1')).not.toBeInvalid();
    expect(await fuss()).not.toHaveTextContent('Nichts gebildet');
  });

  it('nennt es eine geänderte Vorlage so und zeigt sie neu', async () => {
    await mitVorlage();
    stand.vorschauen = [vorschau({ stand: 'a2', knoten: [vorschau().knoten[0]] })];
    lehneAb('units/from-template', 'veraltet', 'post', { status: 409, grund: 'veraltet' });
    await bildeJetzt();
    await waitFor(async () =>
      expect(within(await formular()).getByRole('alert')).toHaveTextContent(
        'Nichts gebildet: Die Vorlage hat inzwischen jemand geändert, sie steht jetzt neu da',
      ),
    );
    expect(await fuss()).toHaveTextContent('Nichts gebildet');
    expect(await hauptText()).toBe('Zug mit 1 Fahrzeug bilden');
    await bildeJetzt();
    await akte('Sanitätszug');
    expect(gebildete()[1][1]).toMatchObject({ erwartet_stand: 'a2' });
  });

  it('bleibt eine aufgelöste Obereinheit nicht gewählt stehen, als gäbe es sie', async () => {
    renderSeite('?bilden=unter-1');
    const titel = 'Untereinheit bilden';
    const a = await formular(titel);
    await userEvent.type(await within(a).findByRole('textbox', { name: 'Name' }), 'Trupp Nord');
    stand.einheiten = stand.einheiten.filter((e) => e.id !== 1);
    lehneAb('units', 'Die Einheit ist aufgelöst', 'post', { status: 409 });
    await bildeJetzt(titel);
    await within(a).findByText(/Nichts gebildet: Die Einheit ist aufgelöst/);
    await waitFor(() =>
      expect(a.querySelector('.ll-akte-fuss')).toHaveTextContent(
        'Die Obereinheit gibt es nicht mehr',
      ),
    );
    expect(within(a).getByRole('textbox', { name: 'Name' })).toHaveValue('Trupp Nord');
  });

  it('war sie die einzige Einheit, lässt sich „keiner Einheit“ wählen', async () => {
    stand.einheiten = [stand.einheiten[0]];
    renderSeite('?bilden=unter-1');
    const titel = 'Untereinheit bilden';
    const a = await formular(titel);
    await userEvent.type(await within(a).findByRole('textbox', { name: 'Name' }), 'Trupp Nord');
    stand.einheiten = [];
    await neuLaden();
    await waitFor(async () =>
      expect(await haupt(titel)).toHaveAccessibleDescription('Die Obereinheit gibt es nicht mehr'),
    );
    await waehle('Unterstellt', 'keiner Einheit', a);
    // Es gibt nichts mehr zu wählen; die Frage bleibt trotzdem stehen, wo der Fokus ist.
    expect(within(a).getByRole('radio', { name: 'keiner Einheit' })).toHaveFocus();
    await bildeJetzt(titel);
    await akte('Trupp Nord');
  });

  it('holt eine zurückkehrende Vorlagen-Frage den Fokus nicht nach oben', async () => {
    renderSeite();
    const a = await formular();
    await within(a).findByRole('radio', { name: 'ohne Vorlage', hidden: true });
    await waehle('Vorlage', 'ohne Vorlage', a);
    await waehle('Unterstellt', 'San-Zug', a);
    await waehle('Unterstellt', 'keiner Einheit', a);
    expect(within(a).getByRole('radio', { name: 'keiner Einheit' })).toHaveFocus();
  });

  it('fehlt danach der Name, geht der Fokus dorthin, auch wenn ein Grund noch dasteht', async () => {
    await mitVorlage();
    lehneAb('units/from-template', '1 Kraft lässt sich nicht mitnehmen', 'post', {
      zeilen: [{ art: 'fahrzeug', id: 102, grund: 'in «Logistiktrupp»' }],
    });
    await bildeJetzt();
    await waitFor(async () => expect(await kasten('83-1')).toHaveFocus());
    await userEvent.clear(await nameFeld());
    const bildeOhneNamen = async () => {
      await bildeJetzt();
      await waitFor(async () => expect(await nameFeld()).toHaveFocus());
    };
    await bildeOhneNamen();
    await bildeOhneNamen();
  });
});

describe('Ändert jemand etwas, während das Formular offen steht', () => {
  it('fällt ein vergebenes Fahrzeug heraus und wird genannt', async () => {
    await mitVorlage();
    stand.vorschauen = [vorschau()];
    stand.vorschauen[0].knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', bei3);
    await neuLaden();
    await waitFor(async () =>
      expect(await formular()).toHaveTextContent(
        'Kommt nicht mehr mit: 83-1, inzwischen bei Logistiktrupp',
      ),
    );
    expect(await fuss()).toHaveTextContent('Kommt nicht mehr mit: 1');
    expect(await hauptText()).toBe('Zug mit 1 Untereinheit und 1 Fahrzeug bilden');
    // Gesendet werden kann trotzdem: Was der Druck bewirkt und dass er endgültig ist, bleibt daneben.
    expect(await fuss()).toHaveTextContent('Ein ETB-Eintrag. Lässt sich nicht zurücknehmen.');
    // Wer es doch will, wählt es ausdrücklich.
    await userEvent.click(await kasten('83-1'));
    expect(await formular()).not.toHaveTextContent('Kommt nicht mehr mit');
    await bildeJetzt();
    await akte('Sanitätszug');
    expect((gebildete()[0][1] as { fahrzeuge: unknown[] }).fahrzeuge[1]).toEqual({
      fahrzeug_id: 102,
      umhaengen: true,
      erwartet_einheit_id: 3,
    });
  });
});

it('Setzt jemand eine gewählte Person woanders ein, zählt sie nicht mehr und wird genannt', async () => {
  await mitVorlage();
  await userEvent.click(await kasten('Anna'));
  expect(await hauptText()).toBe('Zug mit 1 Untereinheit, 2 Fahrzeugen und 1 Kraft bilden');
  stand.vorschauen = [vorschau()];
  stand.vorschauen[0].knoten[1].personal[0] = vorschauPerson(201, 'Anna', { ...bei2, ep_id: 1 });
  await neuLaden();
  await waitFor(async () =>
    expect(await formular()).toHaveTextContent(
      'Kommt nicht mehr mit: Anna, inzwischen bei Betreuungsgruppe',
    ),
  );
  expect(await fuss()).toHaveTextContent('Kommt nicht mehr mit: 1');
  expect(await hauptText()).toBe('Zug mit 1 Untereinheit und 2 Fahrzeugen bilden');
  await bildeJetzt();
  await akte('Sanitätszug');
  expect((gebildete()[0][1] as { personal: unknown[] }).personal).toEqual([]);
});

describe.each([
  ['ohne Vorlage', false],
  ['aus Vorlage', true],
])('Die Antwort geht verloren, %s', (_, isVorlage) => {
  const pfad = isVorlage ? 'units/from-template' : 'units';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- der Body, wie er kam
  const buche = (body: any) => void (isVorlage ? bildeAusVorlage(body) : bilde(body.name));
  const fuelle = async () => {
    renderSeite();
    if (isVorlage) await klappeUndVorlage();
    await tippe('Zug Nord');
  };

  it('gebildet: Es sagt, dass es sie jetzt gibt, bietet sie an und bildet keine zweite', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post', buche);
    await bildeJetzt();
    const a = await formular();
    await within(a).findByText(
      /kam keine Antwort. Jetzt gibt es „Zug Nord“, vorher stand sie nicht/,
    );
    expect(a).not.toHaveTextContent('Nichts gebildet');
    // Er steht oben; wer unten gedrückt hat, sähe ihn sonst nicht.
    expect(document.activeElement).toHaveTextContent(/^Auf „Zug Nord bilden“ kam keine Antwort/);
    expect(await nameFeld()).toHaveValue('Zug Nord');
    expect(await haupt()).toHaveAccessibleDescription('Erst klären, ob „Zug Nord“ die eigene ist');
    await bildeJetzt();
    expect(gebildete()).toHaveLength(1);
    await druecke('„Zug Nord“ öffnen', a);
    await akte('Zug Nord');
    // Die Eingaben stehen noch da, solange niemand sagt, dass es die eigene ist.
    await act(async () => stand.geh(-1));
    expect(await nameFeld()).toHaveValue('Zug Nord');
    await druecke('Ist die eigene', await formular());
    await akte('Zug Nord');
    await act(async () => stand.geh(`/einsaetze/7/kraefteuebersicht${NEU}`));
    expect(await nameFeld()).toHaveValue('');
    expect(await formular()).not.toHaveTextContent('keine Antwort');
  });

  it('nicht gebildet: ungewiss, mit dem neuen Stand; der zweite Druck bildet genau eine', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post');
    await bildeJetzt();
    const a = await formular();
    await within(a).findByText(/ob es sie gibt, ist ungewiss. Um \S+ gab es sie nicht/);
    expect(a).not.toHaveTextContent('Nichts gebildet');
    await bildeJetzt();
    await akte('Zug Nord');
    expect(stand.einheiten.filter((e) => e.name === 'Zug Nord')).toHaveLength(1);
    // Damit ist nichts mehr ungewiss.
    await act(async () => stand.geh(`/einsaetze/7/kraefteuebersicht${NEU}`));
    expect(await formular()).not.toHaveTextContent('keine Antwort');
  });

  it('kommt sie erst danach an, geht der zweite Druck nicht hinaus', async () => {
    await fuelle();
    let body: unknown;
    verliereAntwort(pfad, 'post', (b) => (body = b));
    await bildeJetzt();
    const a = await formular();
    await within(a).findByText(/ob es sie gibt, ist ungewiss. Um/);
    buche(body);
    await bildeJetzt();
    await within(a).findByText('Nicht noch einmal gesendet: „Zug Nord“ gibt es jetzt');
    expect(document.activeElement).toHaveTextContent(/^Auf „Zug Nord bilden“ kam keine Antwort/);
    expect(gebildete()).toHaveLength(1);
    expect(stand.einheiten.filter((e) => e.name === 'Zug Nord')).toHaveLength(1);
  });

  it('lädt danach auch der Stand nicht, geht der zweite Druck nicht hinaus', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post', buche);
    server.use(http.get(`${API}/units`, () => HttpResponse.error()));
    await bildeJetzt();
    const a = await formular();
    await within(a).findByText(/ob es sie gibt, ist ungewiss\.$/);
    // Ginge der Hinweis jetzt weg, sendete der nächste Druck ungeprüft.
    const schliessen = within(a).getByRole('button', { name: 'Hinweis schließen' });
    expect(schliessen).toHaveAccessibleDescription('Erst mit neuem Stand der Einheiten');
    await userEvent.click(schliessen);
    await bildeJetzt();
    await within(a).findByText(/^Nicht noch einmal gesendet: Die Einheiten laden nicht/);
    expect(gebildete()).toHaveLength(1);
  });

  it('setzt danach ein Schritt an der Tafel die Einheiten lokal, gilt das nicht als neuer Stand', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post', buche);
    const ladeWieder = ladeNichts();
    await bildeJetzt();
    const a = await formular();
    await within(a).findByText(/ob es sie gibt, ist ungewiss\.$/);
    await setzeLokal();
    expect(within(a).getByText(/ob es sie gibt, ist ungewiss\.$/)).toBeVisible();
    const schliessen = within(a).getByRole('button', { name: 'Hinweis schließen' });
    expect(schliessen).toHaveAccessibleDescription('Erst mit neuem Stand der Einheiten');
    await userEvent.click(schliessen);
    ladeWieder();
    await bildeJetzt();
    await within(a).findByText('Nicht noch einmal gesendet: „Zug Nord“ gibt es jetzt');
    expect(gebildete()).toHaveLength(1);
  });

  it('nach dem Verlassen der Seite: Der Rahmen sagt es, und das Formular weiß es danach noch', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post', buche);
    const weiter = stop();
    await bildeJetzt();
    await waitFor(() => expect(gebildete()).toHaveLength(1));
    await act(async () => stand.geh('/weg'));
    weiter();
    await waitFor(() =>
      expect(imRahmen()).toContain(
        'Keine Antwort auf „Zug Nord bilden“. Jetzt gibt es „Zug Nord“, vorher stand sie nicht da',
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: /Öffnen/ }));
    const a = await formular();
    await within(a).findByText(/Jetzt gibt es „Zug Nord“/);
    await tippe('Zug Nord');
    await bildeJetzt();
    expect(gebildete()).toHaveLength(1);
  });

  it('nach dem Verlassen, nicht gebildet: Der Rahmen sagt „ungewiss“, danach entsteht genau eine', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post');
    const weiter = stop();
    await bildeJetzt();
    await waitFor(() => expect(gebildete()).toHaveLength(1));
    await act(async () => stand.geh('/weg'));
    weiter();
    await waitFor(() => expect(imRahmen()).toContain('Ungewiss, ob „Zug Nord“ gebildet ist'));
    await userEvent.click(screen.getByRole('button', { name: /Öffnen/ }));
    await within(await formular()).findByText(/ob es sie gibt, ist ungewiss/);
    await tippe('Zug Nord');
    await bildeJetzt();
    await akte('Zug Nord');
    expect(stand.einheiten.filter((e) => e.name === 'Zug Nord')).toHaveLength(1);
  });

  it('ist es eine andere, geht die eigene danach hinaus', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post', () => bilde('Zug Nord'));
    await bildeJetzt();
    await druecke('Ist eine andere', await formular());
    // Ob es die eigene gibt, ist damit nicht entschieden.
    expect(await formular()).toHaveTextContent(/ist ungewiss. Um \S+ gab es keine weitere\./);
    await bildeJetzt();
    await akte('Zug Nord');
    expect(gebildete()).toHaveLength(2);
  });

  it('sind es zwei neue dieses Namens, nimmt „Ist eine andere“ nur die eine aus', async () => {
    await fuelle();
    verliereAntwort(pfad, 'post', (b) => {
      bilde('Zug Nord');
      buche(b);
    });
    await bildeJetzt();
    const a = await formular();
    const [fremde, eigene] = stand.einheiten.filter((e) => e.name === 'Zug Nord');
    await druecke('Ist eine andere', a);
    expect(a).toHaveTextContent('Jetzt gibt es „Zug Nord“, vorher stand sie nicht da');
    expect(await haupt()).toHaveAccessibleDescription('Erst klären, ob „Zug Nord“ die eigene ist');
    await bildeJetzt();
    expect(gebildete()).toHaveLength(1);
    await druecke('Ist die eigene', a);
    await akte('Zug Nord');
    expect(stand.ort()).toContain(`einheit=${eigene.id}`);
    expect(eigene.id).not.toBe(fremde.id);
  });

  it('kommt die eigene erst nach „Ist eine andere“ an, geht der zweite Druck nicht hinaus', async () => {
    await fuelle();
    let body: unknown;
    verliereAntwort(pfad, 'post', (b) => {
      bilde('Zug Nord');
      body = b;
    });
    await bildeJetzt();
    const a = await formular();
    await druecke('Ist eine andere', a);
    buche(body);
    await bildeJetzt();
    await within(a).findByText('Nicht noch einmal gesendet: „Zug Nord“ gibt es jetzt');
    expect(gebildete()).toHaveLength(1);
    expect(stand.einheiten.filter((e) => e.name === 'Zug Nord')).toHaveLength(2);
  });
});

describe('Solange gespeichert wird', () => {
  it('ist das Formular gesperrt, und ein zweiter Druck sendet nicht noch einmal', async () => {
    await mitVorlage();
    const weiter = stop();
    const taste = await haupt();
    await userEvent.click(taste);
    await userEvent.click(taste);
    await userEvent.type(await nameFeld(), ' neu{Control>}{Enter}{/Control}');
    expect(await nameFeld()).toHaveValue('Sanitätszug');
    expect(await kasten('83-1')).toHaveAttribute('aria-disabled', 'true');
    expect(taste).toHaveAttribute('aria-busy', 'true');
    weiter();
    await akte('Sanitätszug');
    expect(gebildete()).toHaveLength(1);
  });

  it('kommt die Antwort in eine wartende Verlassen-Rückfrage, bildet kein weiterer Druck dieselbe noch einmal', async () => {
    renderSeite(NEU, <Verlassen />);
    await tippe('Zug Nord');
    const weiter = stop();
    await bildeJetzt();
    await waitFor(() => expect(gebildete()).toHaveLength(1));
    await act(async () => stand.geh('?einheit=1'));
    const bleiben = await screen.findByRole('button', { name: 'Bleiben' });
    await bildeJetzt();
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Zug Nord gebildet'));
    // Die Rückfrage wartet noch, und auch nach „Bleiben“ steht das Formular da.
    await bildeJetzt();
    await userEvent.click(bleiben);
    expect(await haupt()).toHaveAccessibleDescription('„Zug Nord“ ist gebildet');
    await bildeJetzt();
    await userEvent.type(await nameFeld(), '{Enter}');
    expect(gebildete()).toHaveLength(1);
    // Erst eine Änderung macht daraus wieder eine neue Einheit.
    await tippe('Zug Süd');
    expect(await haupt()).not.toHaveAttribute('aria-disabled');
  });

  it('sendet auch ein neu geöffnetes Formular nichts, bis die erste Antwort da ist', async () => {
    renderSeite();
    await tippe('Zug Nord');
    const weiter = stop();
    await bildeJetzt();
    await waitFor(() => expect(gebildete()).toHaveLength(1));
    await act(async () => stand.geh('/weg'));
    await act(async () => stand.geh(`/einsaetze/7/kraefteuebersicht${NEU}`));
    await tippe('Zug Nord');
    expect(await haupt()).toHaveAttribute('aria-busy', 'true');
    await bildeJetzt();
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Zug Nord gebildet'));
    expect(gebildete()).toHaveLength(1);
    // Das neue Formular bleibt stehen und nennt, dass es den Namen jetzt gibt.
    await waitFor(async () =>
      expect(await nameFeld()).toHaveAccessibleDescription('„Zug Nord“ gibt es schon.'),
    );
  });
});

it('Läuft schon eine Bildung, wartet auch das Formular an einer anderen Adresse', async () => {
  renderSeite();
  await tippe('Zug Nord');
  const weiter = stop();
  await bildeJetzt();
  await waitFor(() => expect(gebildete()).toHaveLength(1));
  await act(async () => stand.geh('/einsaetze/7/kraefteuebersicht?bilden=unter-1'));
  const titel = 'Untereinheit bilden';
  const a = await formular(titel);
  await userEvent.type(await within(a).findByRole('textbox', { name: 'Name' }), 'Trupp Nord');
  expect(await haupt(titel)).toHaveAttribute('aria-busy', 'true');
  await bildeJetzt(titel);
  expect(gebildete()).toHaveLength(1);
  weiter();
  await waitFor(() => expect(quittung()).toHaveTextContent('Zug Nord gebildet'));
  await waitFor(async () => expect(await haupt(titel)).not.toHaveAttribute('aria-busy'));
  await bildeJetzt(titel);
  await akte('Trupp Nord');
  expect(gebildete()).toHaveLength(2);
});

it('Lädt die neue Einheit nicht nach, schließt das Formular, statt sie für verschwunden zu erklären', async () => {
  renderSeite();
  await tippe('Zug Nord');
  server.use(http.get(`${API}/units`, () => HttpResponse.error()));
  await bildeJetzt();
  await waitFor(() => expect(quittung()).toHaveTextContent('Zug Nord gebildet'));
  await waitFor(() => expect(stand.ort()).toBe('/einsaetze/7/kraefteuebersicht'));
  expect(document.body).not.toHaveTextContent('gibt es nicht mehr');
});

describe('Sind die Einheiten noch nie geladen', () => {
  it('ist Bilden gesperrt: Niemand wüsste danach, welche die eigene ist', async () => {
    let kommt!: () => void;
    const da = new Promise<void>((ja) => (kommt = ja));
    server.use(
      http.get(`${API}/units`, async () => {
        await da;
        return undefined;
      }),
    );
    renderSeite();
    await tippe('Zug Nord');
    expect(await haupt()).toHaveAccessibleDescription('Einheiten laden noch');
    await bildeJetzt();
    expect(gebildete()).toEqual([]);
    kommt();
    await waitFor(async () => expect(await haupt()).not.toHaveAttribute('aria-disabled'));
    await bildeJetzt();
    await akte('Zug Nord');
  });

  it('behauptet eine Untereinheit nicht, sie gehöre zu keiner Einheit', async () => {
    const ladeWieder = ladeNichts(500);
    renderSeite('?bilden=unter-1');
    const a = await formular('Untereinheit bilden');
    const unterstellt = () =>
      [...a.querySelectorAll('summary')].find((s) => s.textContent!.startsWith('Unterstellt'));
    await waitFor(() =>
      expect(unterstellt()).toHaveTextContent('Unterstellt, Einheiten nicht geladen'),
    );
    ladeWieder();
    await druecke('Noch einmal laden', a);
    await waitFor(() => expect(unterstellt()).toHaveTextContent('Unterstellt, San-Zug'));
  });

  it('scheitert der Abruf, sagt das Formular es und lädt auf Druck neu', async () => {
    const ladeWieder = ladeNichts(500);
    renderSeite();
    await tippe('Zug Nord');
    await waitFor(async () =>
      expect(await haupt()).toHaveAccessibleDescription('Einheiten nicht geladen'),
    );
    await bildeJetzt();
    expect(gebildete()).toEqual([]);
    ladeWieder();
    await druecke('Noch einmal laden', await formular());
    await waitFor(async () => expect(await haupt()).not.toHaveAttribute('aria-disabled'));
    expect(await nameFeld()).toHaveValue('Zug Nord');
  });
});

describe('Ohne Netz', () => {
  it('ist es vorher gesperrt, und was getippt ist, bleibt', async () => {
    renderSeite();
    await tippe('Zug Nord');
    await act(async () => setzeOnline(false));
    expect(await haupt()).toHaveAccessibleDescription(/^Ohne Verbindung/);
    await bildeJetzt();
    expect(gebildete()).toEqual([]);
    await act(async () => setzeOnline(true));
    expect(await nameFeld()).toHaveValue('Zug Nord');
  });
});

describe('Die Wege hinein', () => {
  it('aus der leeren Tafel: „Aus Vorlage“ zeigt die Vorlagen gleich, „Eigene Einheit bilden“ nicht', async () => {
    stand.einheiten = [];
    stand.personal = [];
    stand.fahrzeuge = [];
    renderSeite('');
    await userEvent.click(await screen.findByRole('button', { name: 'Aus Vorlage (2)' }));
    expect(
      await within(await formular()).findByRole('radio', { name: 'Sanitätszug' }),
    ).toBeVisible();
    await druecke(/Schließen|zurück/, await formular());
    await userEvent.click(await screen.findByRole('button', { name: 'Eigene Einheit bilden' }));
    await formular();
    expect(stand.ort()).toContain(NEU);
  });

  it('aus der Akte: Die neue steht unter ihr, in ihrem Abschnitt', async () => {
    renderSeite('?einheit=1');
    await klappe('Weiteres');
    await druecke('Untereinheit bilden');
    const titel = 'Untereinheit bilden';
    const a = await formular(titel);
    expect(a).toHaveTextContent('unter San-Zug');
    await userEvent.type(await within(a).findByRole('textbox', { name: 'Name' }), 'Trupp Nord');
    await bildeJetzt(titel);
    await akte('Trupp Nord');
    expect(gebildete()[0][1]).toEqual({
      name: 'Trupp Nord',
      typ_id: null,
      abschnitt_id: 10,
      ueber_einheit_id: 1,
    });
  });
});
