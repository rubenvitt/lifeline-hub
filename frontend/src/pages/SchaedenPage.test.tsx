import { http, HttpResponse } from 'msw';
import { act, fireEvent, isInaccessible, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Fragment } from 'react';
import { HandyRahmen } from '../test/HandyRahmen';
import { setzeViewportBreite } from '../test/viewport';
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router';
import { meHandler, server } from '../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../test/utils';
import { erfassungsSitzungBinden } from '../components/erfassungsSitzung';
import { einsatzKeys } from '../api/queryKeys';
import SchaedenPage from './SchaedenPage';
import { benutzerFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import { schaedenAttrappe } from '../test/schaedenAttrappe';
import * as dateiSpeichern from '../components/dateiSpeichern';
import { kopfFilterWaehlen } from '../test/kopfFilter';
import { AdresseSteht } from '../test/adresseSteht';
import {
  queueLeerenFuerTests,
  schreibaktionEinreihen,
  schreibaktionenLaden,
} from '../offline/queue';
import { rechteFuer } from '../test/rechte';

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  sessionStorage.clear();
  // Ort-Zeile unter dem Schadensort (LLH-1121).
  server.use(
    http.get('/api/incidents/:eid/place-preview', () =>
      HttpResponse.json({ ortsname: null, peilung: null }),
    ),
  );
});

// MapLibre läuft in jsdom nicht; der Ausschnitt hat eigene Tests (`anzeige/Kartenausschnitt.test.tsx`).
vi.mock('../anzeige/Kartenausschnitt', () => ({
  Kartenausschnitt: ({ punkt }: { punkt: { lat: number; lon: number } | null }) => (
    <div data-testid="kartenausschnitt">{punkt && `${punkt.lat},${punkt.lon}`}</div>
  ),
}));
afterEach(() => vi.unstubAllGlobals());

// Normaler Benutzer (kein System-Admin): geprüft wird die Einsatz-Rolle; dass die Systemrolle
// fürs Schreiben nicht zählt, deckt schreibrecht.test.ts ab.
const nutzer = benutzerFixture({ org_rolle: 'fuehrungskraft' });
const einsatzAktiv = {
  id: 1,
  bezeichnung: 'Lage',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
  org_id: 5,
  org_name: 'DRK Musterstadt',
};
const einsatzBeobachter = {
  id: 1,
  bezeichnung: 'Lage',
  status: 'aktiv',
  meine_rolle: 'beobachter',
  meine_rechte: rechteFuer('beobachter'),
  org_id: 5,
  org_name: 'DRK Musterstadt',
};

const einePerson = {
  id: 42,
  einsatz_id: 1,
  registrier_nr: 7,
  status: 'betroffen',
  name: 'Meier',
  vorname: 'Anna',
};
const eineEinsatzkraft = { id: 99, einsatz_id: 1, name: 'Schulz', funktion: 'Sanitäter' };

/**
 * Comboboxen im Erfassungsdialog bei aufgeklappten „Weiteren Angaben“: Typ, Ausmaß, Gefahr,
 * Schadensgrad (LLH-1115), Geschädigt.
 */
const GESCHAEDIGT = 4;

function basisSchaden(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    einsatz_id: 1,
    registrier_nr: 1,
    status: 'offen',
    typ: 'sachschaden',
    ausmass: 'gering',
    ort: 'Hauptstr. 17',
    beschreibung: '',
    lat: null,
    lon: null,
    geschaedigt_person_id: null,
    geschaedigt_personal_id: null,
    geschaedigt_organisation_id: null,
    geschaedigt_kontakt: null,
    uebergeben_an: null,
    uebergeben_at: null,
    abschluss_grund: null,
    abschluss_at: null,
    erfasst_at: '2026-05-29 10:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-05-29 10:00:00',
    geaendert_von: 1,
    storniert_at: null,
    storniert_von: null,
    geschaedigt_registrier_nr: null,
    geschaedigt_storniert_at: null,
    geschaedigt_personal_name: null,
    geschaedigt_organisation_name: null,
    ...overrides,
  };
}

function render(
  einsatzObj: object,
  schaeden: object[],
  personen: object[] = [],
  personal: object[] = [],
  { route = '/einsaetze/1/schaeden', isHandyRahmen = false } = {},
) {
  const Rahmen = isHandyRahmen ? HandyRahmen : Fragment;
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzObj)),
    ...schaedenAttrappe(1, () => schaeden).handler,
    // Quellen der Geschädigt-Combobox (mounten beim Öffnen der Formulare):
    http.get('/api/incidents/1/persons/selection', () => HttpResponse.json(personen)),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json(personal)),
  );
  return renderMitProviders(
    <Rahmen>
      <Routes>
        <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
        <Route path="/einsaetze/:id/schaeden/:schadenId" element={<div>SCHADEN-DETAIL</div>} />
        <Route path="/einsaetze/:id/personen" element={<div>Personen-Modul</div>} />
      </Routes>
    </Rahmen>,
    { route },
  );
}

function SchadenEinsatzWechsel() {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/einsaetze/2/schaeden')}>Zu Einsatz B</button>;
}

/** Rendert SchaedenPage mit konfigurierbarer Route (z.B. mit Query-Params). */
function renderSchaedenPage(route: string) {
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
    ...schaedenAttrappe(1, () => []).handler,
    http.get('/api/incidents/1/persons/selection', () => HttpResponse.json([])),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
  );
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
    </Routes>,
    { route },
  );
}

/** Rendert SchaedenPage mit wählbarem Einsatz-Objekt und Route. */
function renderSchaedenPageMitEinsatz(einsatzObj: object, route: string) {
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzObj)),
    ...schaedenAttrappe(1, () => []).handler,
    http.get('/api/incidents/1/persons/selection', () => HttpResponse.json([])),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
  );
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
    </Routes>,
    { route },
  );
}

/**
 * antd-Dropdown-Option im Portal anhand des Labels treffen (Tabellenzellen tragen denselben Text →
 * über `.ant-select-item-option` abgrenzen).
 */
async function waehleOption(label: string) {
  const option = (await screen.findAllByText(label)).find((el) =>
    el.closest('.ant-select-item-option'),
  );
  expect(option).toBeTruthy();
  await userEvent.click(option!);
}

/** Modal-Dialog isolieren (auf der Listenseite gibt es nur die Erfassung). */
async function modalDialog() {
  return (await screen.findAllByRole('dialog'))[0];
}

/**
 * Wartet, bis die Dialogfelder aus dem Baum verschwunden sind — die Sonde für „geschlossen" (die
 * Hülle rendert mit `destroyOnHidden`).
 *
 * Der Anstoß in der Schleife ist nötig: jsdom feuert für die Schließbewegung kein Ende-Ereignis,
 * das Modal bliebe in `ant-zoom-leave-active` stehen. `transitionend` beendet die Bewegung,
 * `animationend` nicht (trotz des Klassennamens); beide zu feuern kostet nichts. Geprüft wird nur
 * Verhalten — die Felder sind weg.
 */
async function warteBisDialogWeg() {
  await waitFor(() => {
    const modal = document.querySelector<HTMLElement>('.ant-modal');
    if (modal) {
      fireEvent.transitionEnd(modal);
      fireEvent.animationEnd(modal);
    }
    // Über die Rolle, nicht über `queryByLabelText('Ort')`: auch die Spalte „Ort" trägt diesen
    // zugänglichen Namen, und die Warteschleife liefe in den Timeout. Ein `<th>` ist keine
    // `textbox`.
    expect(screen.queryByRole('textbox', { name: 'Ort' })).not.toBeInTheDocument();
  });
}

/** Die drei Pflichtfelder der Erfassung füllen (Typ, Ausmaß, Ort). */
async function fuelleSchaden(dialog: HTMLElement, typ: string, ausmass: string, ort: string) {
  await userEvent.click(within(dialog).getAllByRole('combobox')[0]); // Typ
  await waehleOption(typ);
  await userEvent.click(within(dialog).getAllByRole('combobox')[1]); // Ausmaß
  await waehleOption(ausmass);
  await userEvent.type(within(dialog).getByLabelText('Ort'), ort);
}

async function oeffneWeitereAngaben(dialog: HTMLElement) {
  const schalter = within(dialog).getByRole('button', { name: /Weitere Angaben/ });
  if (schalter.getAttribute('aria-expanded') === 'false') await userEvent.click(schalter);
  // jsdom beendet die opacity-Animation nicht selbst. Die Rolle prüft, dass der Inhalt nicht mehr
  // aus dem Zugänglichkeitsbaum verborgen ist.
  await within(dialog).findByRole('textbox', { name: 'Beschreibung' });
}

describe('SchaedenPage', () => {
  /**
   * Der Kopf kommt aus `EinsatzSeite`, nicht aus einem handgebauten Rahmen: Breadcrumb und
   * Status-Tag und kein zweiter Überschriftenknoten.
   */
  it('trägt den gemeinsamen Modulkopf: Breadcrumb, eine Überschrift ohne Einsatzstatus', async () => {
    render(einsatzAktiv, [basisSchaden()]);
    expect(await screen.findByRole('link', { name: 'Einsätze' })).toBeInTheDocument();
    // Genau „Schäden“: der Einsatzstatus hängt nicht mehr am h1 (LFH-954), er steht bei nicht
    // aktivem Einsatz im Seitenkopf des Rahmens (`EinsatzSeite.test.tsx`).
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Schäden$/);
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('weist Beobachter im Kopf auf die fehlende Schreibberechtigung hin', async () => {
    render({ ...einsatzBeobachter, status: 'abgeschlossen' }, [basisSchaden()]);
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="rechte-hinweis"]')?.textContent).toBe(
        'Nur Ansicht Einsatz abgeschlossen',
      ),
    );
  });

  // LLH-1675: Am Spiegel fehlten die Knöpfe ohne Grund auf der Seite.
  it('am Spiegel nennt die Seite die führende Instanz', async () => {
    render(
      {
        ...einsatzAktiv,
        spiegel: {
          gegenstelle: 'ELW 1',
          beendet: false,
          antraege_ausstehend: 0,
          antraege_abgelehnt: 0,
          bruchstelle: 0,
        },
      },
      [basisSchaden()],
    );
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="rechte-hinweis"]')?.textContent).toBe(
        'Nur Ansicht Spiegel von ELW 1',
      ),
    );
    // Erfassen ist am Spiegel ein Antrag an die führende Instanz (LLH-2495, `darfBeantragen`).
    expect(screen.getByRole('button', { name: 'Schaden erfassen' })).toBeInTheDocument();
  });

  /**
   * Die Liste läuft über `Datensicht`. Beleg sind die drei Dinge, die das Primitiv mitbringt: die
   * „seit"-Spalte, das Suchfeld und der Spaltenschalter.
   */
  it('rendert die Liste über das Datensicht-Primitiv mit „seit"-Spalte und Suche', async () => {
    render(einsatzAktiv, [basisSchaden()]);
    expect(await screen.findByRole('columnheader', { name: /seit/ })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('S-Nr., Ort, Beschreibung')).toBeInTheDocument();
    const werkzeuge = document.querySelector('[data-lfh="datensicht-werkzeuge"]') as HTMLElement;
    expect(within(werkzeuge).getByRole('button', { name: /^Spalten/ })).toBeInTheDocument();
  });

  it('sucht über Registriernummer, Ort und Beschreibung', async () => {
    render(einsatzAktiv, [
      basisSchaden({ id: 10, registrier_nr: 1, ort: 'Hauptstr. 17', beschreibung: 'Dachziegel' }),
      basisSchaden({ id: 11, registrier_nr: 2, ort: 'Bahnweg 3', beschreibung: 'Ölspur' }),
    ]);
    await screen.findByText('S-001');
    await userEvent.type(screen.getByPlaceholderText('S-Nr., Ort, Beschreibung'), 'Ölspur');
    // Die Suche wirkt am Server (LFH-1075): entprellt, dann die Antwort.
    // Die Gegenhälfte: ohne sie wäre der Fall auch grün, wenn die Suche nichts filterte.
    await waitFor(() => {
      expect(screen.getByText('S-002')).toBeInTheDocument();
      expect(screen.queryByText('S-001')).not.toBeInTheDocument();
    });
  });

  /**
   * Verortungsstand. Beide Hälften: eine Aussage allein wäre auch grün, wenn die Spalte in jeder
   * Zeile dasselbe zeigte.
   */
  it('zeigt in der Liste, ob ein Schaden verortet ist', async () => {
    render(einsatzAktiv, [
      basisSchaden({ id: 10, registrier_nr: 1, lat: 52.1, lon: 8.5 }),
      basisSchaden({ id: 11, registrier_nr: 2 }),
    ]);
    await screen.findByText('S-001');
    expect(screen.getByRole('columnheader', { name: /Verortet/ })).toBeInTheDocument();
    expect(screen.getByLabelText('verortet')).toBeInTheDocument();
    expect(screen.getByLabelText('nicht verortet')).toBeInTheDocument();
  });

  it.each([true, false])(
    'Erfassung mit Koordinate=%s aktualisiert den Verortungsstand der Liste',
    async (mitKoordinate) => {
      const schaeden: object[] = [];
      let gesendet: Record<string, unknown> = {};
      server.use(
        http.post('/api/incidents/1/damages', async ({ request }) => {
          gesendet = (await request.json()) as Record<string, unknown>;
          // Nur das versandte Paar kommt beim nächsten Listen-GET zurück; eine feste verortete
          // Antwort verdeckte einen vergessenen Request-Wert.
          const angelegt = basisSchaden({
            typ: gesendet.typ,
            ausmass: gesendet.ausmass,
            ort: gesendet.ort,
            lat: gesendet.lat ?? null,
            lon: gesendet.lon ?? null,
          });
          schaeden.push(angelegt);
          return HttpResponse.json(angelegt, { status: 201 });
        }),
      );
      render(einsatzAktiv, schaeden);
      await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
      const dialog = await modalDialog();
      // Die Koordinate kommt über das Ortsfeld (LLH-1121): getippt wird sie erkannt.
      await fuelleSchaden(
        dialog,
        'Sachschaden',
        'gering',
        mitKoordinate ? '52.100, 8.500' : 'Hauptstr. 17',
      );
      await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
      await warteBisDialogWeg();

      const zeile = await screen.findByRole('row', { name: /S-001/ });
      expect(
        within(zeile).getByLabelText(mitKoordinate ? 'verortet' : 'nicht verortet'),
      ).toBeInTheDocument();
      expect(
        within(zeile).queryByLabelText(mitKoordinate ? 'nicht verortet' : 'verortet'),
      ).not.toBeInTheDocument();
      if (mitKoordinate) {
        expect(gesendet).toMatchObject({ lat: 52.1, lon: 8.5 });
      } else {
        expect(gesendet.lat ?? null).toBeNull();
        expect(gesendet.lon ?? null).toBeNull();
      }
      expect(gesendet).not.toHaveProperty('koordinaten');
    },
  );

  it('Feldbudget: zeigt vier Kernfelder und zählt die optionalen Angaben nur aufgeklappt', async () => {
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    const sichtbareFelder = () =>
      [...dialog.querySelectorAll<HTMLElement>('.ant-form-item')].filter(
        (feld) => !isInaccessible(feld),
      );
    expect(sichtbareFelder()).toHaveLength(4);
    expect(within(dialog).queryByRole('textbox', { name: 'Beschreibung' })).not.toBeInTheDocument();

    const weitereAngaben = within(dialog).getByRole('button', { name: /Weitere Angaben/ });
    expect(weitereAngaben).toHaveAttribute('aria-expanded', 'false');
    await oeffneWeitereAngaben(dialog);
    // Aufgeklappt: Beschreibung, Schadensgrad (LLH-1115), Geschädigt. Die Koordinate kommt über
    // das Ortsfeld (LLH-1121).
    expect(sichtbareFelder()).toHaveLength(7);
    await userEvent.type(within(dialog).getByLabelText('Beschreibung'), 'Dachziegel');

    const panel = within(dialog)
      .getByRole('textbox', { name: 'Beschreibung' })
      .closest('.ant-collapse-panel')!;
    await userEvent.click(weitereAngaben);
    await waitFor(() => {
      // jsdom liefert keinen CSS-Übergang. Collapse akzeptiert nur das Ende der Höhenanimation;
      // danach muss der Inhalt verborgen sein.
      const ende = new window.Event('transitionend', { bubbles: true });
      Object.defineProperty(ende, 'propertyName', { value: 'height' });
      fireEvent(panel, ende);
      expect(sichtbareFelder()).toHaveLength(4);
    });
    await oeffneWeitereAngaben(dialog);
    expect(within(dialog).getByLabelText('Beschreibung')).toHaveValue('Dachziegel');
  });

  it('zeigt offene Schäden mit S-Nummer, Typ und Ausmaß', async () => {
    render(einsatzAktiv, [
      basisSchaden(),
      basisSchaden({
        id: 11,
        registrier_nr: 2,
        status: 'abgeschlossen',
        abschluss_grund: 'behoben',
      }),
    ]);
    expect(await screen.findByText('S-001')).toBeInTheDocument();
    expect(screen.getByText('Hauptstr. 17')).toBeInTheDocument();
    // abgeschlossen ist in der Default-Sicht „Offen" nicht sichtbar:
    expect(screen.queryByText('S-002')).not.toBeInTheDocument();
  });

  it('filtert per Tab auf Abgeschlossen', async () => {
    render(einsatzAktiv, [
      basisSchaden(),
      basisSchaden({
        id: 11,
        registrier_nr: 2,
        status: 'abgeschlossen',
        abschluss_grund: 'behoben',
      }),
    ]);
    await screen.findByText('S-001');
    await userEvent.click(screen.getByRole('radio', { name: 'Abgeschlossen' }));
    expect(await screen.findByText('S-002')).toBeInTheDocument();
  });

  it('versteckt Schreib-Buttons für Beobachter', async () => {
    render(einsatzBeobachter, [basisSchaden()]);
    await screen.findByText('S-001');
    expect(screen.queryByRole('button', { name: 'Schaden erfassen' })).not.toBeInTheDocument();
  });

  it('Zeilen-Klick navigiert auf die Schaden-Detailseite', async () => {
    render(einsatzAktiv, [basisSchaden({ id: 10, registrier_nr: 1 })]);
    await userEvent.click((await screen.findAllByText('Hauptstr. 17'))[0]);
    expect(await screen.findByText('SCHADEN-DETAIL')).toBeInTheDocument();
  });

  it('Erfassung schickt Pflichtfelder', async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.post('/api/incidents/1/damages', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    // Typ + Ausmaß sind Pflicht ohne Default → beide antd-Selects bedienen, dann Ort tippen.
    await userEvent.click(within(dialog).getAllByRole('combobox')[0]); // Typ
    await waehleOption('Umweltschaden');
    await userEvent.click(within(dialog).getAllByRole('combobox')[1]); // Ausmaß
    await waehleOption('groß');
    await userEvent.type(within(dialog).getByLabelText('Ort'), 'Hauptstr. 17');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body.typ).toBe('umweltschaden'));
    expect(body.ausmass).toBe('gross');
    expect(body.ort).toBe('Hauptstr. 17');
  });

  /**
   * Serienmodus — Partnerpaar mit dem Fall darunter. „Der Dialog bleibt offen" allein wäre auch
   * grün, wenn sich der Dialog nie schlösse; erst der zweite Fall mit derselben Sonde macht daraus
   * eine Aussage über die Verzweigung.
   *
   * Sonde ist das Ortsfeld, nicht die Dialog-Rolle: mit `destroyOnHidden` stehen die Felder genau
   * so lange im Baum, wie der Dialog offen ist, der Modal-Rahmen dagegen über seine
   * Schließ-Animation hinweg.
   */
  it('„Speichern und nächste" lässt den Dialog offen und behält den Ort', async () => {
    const koerper: Record<string, unknown>[] = [];
    server.use(
      http.post('/api/incidents/1/damages', async ({ request }) => {
        koerper.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    // Der Schalter steht per Vorgabe aus — ohne ihn gäbe es keine Übernahme.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Werte behalten' }));
    await fuelleSchaden(dialog, 'Umweltschaden', 'groß', 'Hauptstr. 17');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern und nächste' }));

    await waitFor(() => expect(koerper).toHaveLength(1));
    await waitFor(() =>
      expect(sessionStorage.getItem('lfh:erfassung:1:schaden:ort')).toBe('Hauptstr. 17'),
    );
    // Der Datensatz ist angekommen (Zähler der Hülle) …
    expect(await screen.findByText('Erfasst: 1')).toBeInTheDocument();
    // … der Dialog steht offen, und der Ort hat das Speichern überlebt (Wertübernahme). Über die
    // Rolle: „Ort" ist auch ein Spaltenkopf.
    expect(screen.getByRole('textbox', { name: 'Ort' })).toHaveValue('Hauptstr. 17');
  });

  /**
   * „Geschädigt" liegt außerhalb des Form-Stores im lokalen State — die Hülle kennt den Wert nicht.
   * Läge der Reset nur an `onFertig` (das beim Serien-Speichern nie läuft), wanderte die Zuordnung
   * des ersten Schadens still auf den zweiten.
   *
   * Beide Absendungen: nur `koerper[1] === null` wäre auch grün, wenn die Zuordnung nie angekommen
   * wäre — erst die 42 in `koerper[0]` macht daraus „geleert".
   */
  it('Serien-Speichern trägt den Geschädigten NICHT, den verorteten Ort schon in den nächsten Schaden', async () => {
    const koerper: Record<string, unknown>[] = [];
    server.use(
      http.post('/api/incidents/1/damages', async ({ request }) => {
        koerper.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, [], [einePerson], [eineEinsatzkraft]);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    // „Werte behalten" an: der Ort wandert mit (Übernahme), der Geschädigte nicht (lokaler State).
    // Ohne den Schalter bewiese die zweite Hälfte nichts.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Werte behalten' }));
    await fuelleSchaden(dialog, 'Sachschaden', 'gering', '52.100, 8.500');
    await oeffneWeitereAngaben(dialog);
    await userEvent.click(within(dialog).getAllByRole('combobox')[GESCHAEDIGT]);
    await waehleOption('R-007 · Anna Meier');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(koerper).toHaveLength(1));

    // Zweiter Schaden: Typ und Ausmaß neu wählen, Ort ist übernommen, Geschädigt unberührt.
    await userEvent.click(within(dialog).getAllByRole('combobox')[0]);
    await waehleOption('Umweltschaden');
    await userEvent.click(within(dialog).getAllByRole('combobox')[1]);
    await waehleOption('groß');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(koerper).toHaveLength(2));
    expect(koerper[0].geschaedigt_person_id).toBe(42);
    expect(koerper[0]).toMatchObject({ lat: 52.1, lon: 8.5 });
    expect(koerper[1].geschaedigt_person_id).toBeNull();
    // Der Ort wandert mit seiner Koordinate (LLH-1121, design.md D4).
    expect(koerper[1]).toMatchObject({ ort: '52.100, 8.500', lat: 52.1, lon: 8.5 });
  });

  it('„Erfassen" schließt den Dialog', async () => {
    const koerper: Record<string, unknown>[] = [];
    server.use(
      http.post('/api/incidents/1/damages', async ({ request }) => {
        koerper.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await fuelleSchaden(dialog, 'Umweltschaden', 'groß', 'Hauptstr. 17');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(koerper).toHaveLength(1));
    await warteBisDialogWeg();
  });

  it('merkt den Ort nach Erfolg fürs Wiederöffnen, ohne die eigene Organisation vorzuwählen', async () => {
    let versuche = 0;
    server.use(
      http.post('/api/incidents/1/damages', () => {
        versuche += 1;
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const ersterDialog = await modalDialog();
    await oeffneWeitereAngaben(ersterDialog);
    expect(within(ersterDialog).getAllByRole('combobox')[GESCHAEDIGT]).toHaveValue('');
    await fuelleSchaden(ersterDialog, 'Sachschaden', 'gering', 'Hauptstr. 17');
    await userEvent.click(within(ersterDialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(versuche).toBe(1));
    await warteBisDialogWeg();

    await userEvent.click(screen.getByRole('button', { name: 'Schaden erfassen' }));
    const zweiterDialog = await modalDialog();
    await oeffneWeitereAngaben(zweiterDialog);
    await waitFor(() =>
      expect(within(zweiterDialog).getByLabelText('Ort')).toHaveValue('Hauptstr. 17'),
    );
    expect(
      within(zweiterDialog).getByRole('checkbox', { name: 'Werte behalten' }),
    ).not.toBeChecked();
    expect(within(zweiterDialog).getAllByRole('combobox')[GESCHAEDIGT]).toHaveValue('');
    expect(within(zweiterDialog).getByText('Nicht verortet')).toBeInTheDocument();
  });

  it('merkt den Ort bei einem fehlgeschlagenen Schaden nicht und lässt den Wortlaut stehen', async () => {
    let versuche = 0;
    server.use(
      http.post('/api/incidents/1/damages', () => {
        versuche += 1;
        // 422: eine fachliche Ablehnung. Eine 500 des eigenen Servers merkt die Erfassung seit
        // LLH-2495 vor (`offline/AGENTS.md`, „Vorgemerkt heißt nicht offline“).
        return HttpResponse.json({ error: 'Schaden abgelehnt' }, { status: 422 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await fuelleSchaden(dialog, 'Sachschaden', 'gering', 'Fehlerort Schaden');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(versuche).toBe(1));
    expect(within(dialog).getByLabelText('Ort')).toHaveValue('Fehlerort Schaden');
    expect(sessionStorage.getItem('lfh:erfassung:1:schaden:ort')).toBeNull();
  });

  /**
   * Der Dialog wartet auf die Antwort (LFH-1077, design.md D3): solange angelegt wird, sind Kreuz
   * und Abbrechen gesperrt, sonst hätte eine Ablehnung keinen Ort mehr. Erst der Erfolg schließt
   * und merkt den Ort.
   */
  it('sperrt das Schließen, solange angelegt wird; erst der Erfolg schließt und merkt den Ort', async () => {
    let postGestartet!: () => void;
    let antwortFreigeben!: () => void;
    let postBeantwortet = false;
    const postStart = new Promise<void>((resolve) => {
      postGestartet = resolve;
    });
    const antwortGate = new Promise<void>((resolve) => {
      antwortFreigeben = resolve;
    });
    render(einsatzAktiv, []);
    server.use(
      ...schaedenAttrappe(1, () =>
        postBeantwortet ? [basisSchaden({ id: 99, ort: 'Wartort Schaden' })] : [],
      ).handler,
      http.post('/api/incidents/1/damages', async () => {
        postGestartet();
        await antwortGate;
        postBeantwortet = true;
        return HttpResponse.json(basisSchaden({ id: 99, ort: 'Wartort Schaden' }), {
          status: 201,
        });
      }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await fuelleSchaden(dialog, 'Sachschaden', 'gering', 'Wartort Schaden');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await postStart;
    expect(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    expect(sessionStorage.getItem('lfh:erfassung:1:schaden:ort')).toBeNull();

    await act(async () => {
      antwortFreigeben();
    });
    await warteBisDialogWeg();
    await waitFor(() =>
      expect(sessionStorage.getItem('lfh:erfassung:1:schaden:ort')).toBe('Wartort Schaden'),
    );
  });

  it('setzt beim Einsatzwechsel alle Schadenwerte zurück und lädt nur den B-Sitzungsort', async () => {
    // Gemerkt vom angemeldeten Benutzer: ungebundene Werte verwirft die Anmeldung (LFH-785).
    erfassungsSitzungBinden(nutzer.id);
    sessionStorage.setItem('lfh:erfassung:1:schaden:ort', 'Schadenort A');
    sessionStorage.setItem('lfh:erfassung:1:schaden:ort_koordinate', '52.1,8.5');
    sessionStorage.setItem('lfh:erfassung:2:schaden:ort', 'Schadenort B');
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:einsatzId', ({ params }) => {
        const id = Number(params.einsatzId);
        return HttpResponse.json({ ...einsatzAktiv, id, bezeichnung: `Lage ${id}` });
      }),
      ...schaedenAttrappe(1, () => []).handler,
      ...schaedenAttrappe(2, () => []).handler,
      http.get('/api/incidents/:einsatzId/persons/selection', ({ params }) =>
        HttpResponse.json(params.einsatzId === '1' ? [einePerson] : []),
      ),
      http.get('/api/incidents/:einsatzId/personnel', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/schaeden"
          element={
            <>
              <SchadenEinsatzWechsel />
              <SchaedenPage />
            </>
          }
        />
      </Routes>,
      { route: '/einsaetze/1/schaeden' },
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialogA = await modalDialog();
    await waitFor(() => expect(within(dialogA).getByLabelText('Ort')).toHaveValue('Schadenort A'));
    await userEvent.click(within(dialogA).getAllByRole('combobox')[0]);
    await waehleOption('Sachschaden');
    await userEvent.click(within(dialogA).getAllByRole('combobox')[1]);
    await waehleOption('gering');
    await oeffneWeitereAngaben(dialogA);
    await userEvent.type(within(dialogA).getByLabelText('Beschreibung'), 'Nur Einsatz A');
    await userEvent.click(within(dialogA).getAllByRole('combobox')[GESCHAEDIGT]);
    await waehleOption('R-007 · Anna Meier');
    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));

    const dialogB = await modalDialog();
    await waitFor(() => expect(within(dialogB).getByLabelText('Ort')).toHaveValue('Schadenort B'));
    expect(within(dialogB).getAllByRole('combobox')[0]).toHaveValue('');
    expect(within(dialogB).getAllByRole('combobox')[1]).toHaveValue('');
    await oeffneWeitereAngaben(dialogB);
    expect(within(dialogB).getByLabelText('Beschreibung')).toHaveValue('');
    expect(within(dialogB).getAllByRole('combobox')[GESCHAEDIGT]).toHaveValue('');
    expect(within(dialogB).getByText('Nicht verortet')).toBeInTheDocument();
  });

  it('Erfassung: Betroffene Person aus Combobox → geschaedigt_person_id', async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.post('/api/incidents/1/damages', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, [], [einePerson], [eineEinsatzkraft]);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await userEvent.click(within(dialog).getAllByRole('combobox')[0]); // Typ
    await waehleOption('Sachschaden');
    await userEvent.click(within(dialog).getAllByRole('combobox')[1]); // Ausmaß
    await waehleOption('gering');
    await userEvent.type(within(dialog).getByLabelText('Ort'), 'Hauptstr. 17');
    // Geschädigt-Combobox öffnen und die betroffene Person wählen.
    await oeffneWeitereAngaben(dialog);
    await userEvent.click(within(dialog).getAllByRole('combobox')[GESCHAEDIGT]);
    await waehleOption('R-007 · Anna Meier');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body.geschaedigt_person_id).toBe(42));
    expect(body.geschaedigt_personal_id).toBeNull();
    expect(body.geschaedigt_organisation_id).toBeNull();
    expect(body.geschaedigt_kontakt).toBeNull();
  });

  it('Erfassung: Einsatzkraft aus Combobox → geschaedigt_personal_id', async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.post('/api/incidents/1/damages', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, [], [einePerson], [eineEinsatzkraft]);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await userEvent.click(within(dialog).getAllByRole('combobox')[0]);
    await waehleOption('Sachschaden');
    await userEvent.click(within(dialog).getAllByRole('combobox')[1]);
    await waehleOption('gering');
    await userEvent.type(within(dialog).getByLabelText('Ort'), 'Hauptstr. 17');
    await oeffneWeitereAngaben(dialog);
    await userEvent.click(within(dialog).getAllByRole('combobox')[GESCHAEDIGT]);
    await waehleOption('Schulz · Sanitäter');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body.geschaedigt_personal_id).toBe(99));
    expect(body.geschaedigt_person_id).toBeNull();
    expect(body.geschaedigt_organisation_id).toBeNull();
    expect(body.geschaedigt_kontakt).toBeNull();
  });

  it('Erfassung: Freitext → externer Kontakt (geschaedigt_kontakt)', async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.post('/api/incidents/1/damages', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, [], [einePerson], [eineEinsatzkraft]);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await userEvent.click(within(dialog).getAllByRole('combobox')[0]);
    await waehleOption('Sachschaden');
    await userEvent.click(within(dialog).getAllByRole('combobox')[1]);
    await waehleOption('gering');
    await userEvent.type(within(dialog).getByLabelText('Ort'), 'Hauptstr. 17');
    // In die Geschädigt-Combobox tippen → synthetische „extern"-Option erscheint.
    await oeffneWeitereAngaben(dialog);
    const geschaedigt = within(dialog).getAllByRole('combobox')[GESCHAEDIGT];
    await userEvent.click(geschaedigt);
    await userEvent.type(geschaedigt, 'Familie Krause');
    const externOption = (await screen.findAllByText(/Als externen Kontakt/)).find((el) =>
      el.closest('.ant-select-item-option'),
    );
    expect(externOption).toBeTruthy();
    await userEvent.click(externOption!);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body.geschaedigt_kontakt).toBe('Familie Krause'));
    expect(body.geschaedigt_person_id).toBeNull();
    expect(body.geschaedigt_personal_id).toBeNull();
    expect(body.geschaedigt_organisation_id).toBeNull();
  });

  it('öffnet via ?neu=1 die Schadens-Erfassung', async () => {
    renderSchaedenPage('/einsaetze/1/schaeden?neu=1');
    // Im Dialog gesucht: der Kopfknopf trägt denselben Wortlaut (LFH-1151).
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Schaden erfassen')).toBeInTheDocument();
  });

  it('öffnet via ?neu=1 die Erfassungsmaske NICHT für Beobachter', async () => {
    renderSchaedenPageMitEinsatz(einsatzBeobachter, '/einsaetze/1/schaeden?neu=1');
    // Tabelle muss laden (Seite ist gerendert); leer steht die Startfläche (LLH-2640).
    await screen.findByText('Noch kein Schaden erfasst');
    expect(screen.queryByText('Schaden erfassen')).not.toBeInTheDocument();
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1558): Bis der Router die Räumung committet, steht `?neu=1` noch
   * in der Adresse der Seite (`AdresseSteht`). Kommt das Schreibrecht nach dem Schließen neu an
   * (Einsatz lädt neu), öffnet die Erfassung nicht noch einmal. Bisher schützte davor nur, dass die
   * Seite den Parameter aus der Instanz des Routers löschte (gegen die Klon-Regel, LFH-156).
   */
  it('ein hängender Router-Commit öffnet die geschlossene Erfassung nach neuem Recht nicht wieder (LLH-1558)', async () => {
    let einsatz: object = einsatzAktiv;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz)),
      ...schaedenAttrappe(1, () => []).handler,
      http.get('/api/incidents/1/persons/selection', () => HttpResponse.json([])),
      http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
    );
    const { client } = renderMitProviders(
      <AdresseSteht>
        <Routes>
          <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
        </Routes>
      </AdresseSteht>,
      { route: '/einsaetze/1/schaeden?neu=1' },
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await warteBisDialogWeg();

    einsatz = einsatzBeobachter;
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Schaden erfassen' })).not.toBeInTheDocument(),
    );
    einsatz = einsatzAktiv;
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    expect(await screen.findByRole('button', { name: 'Schaden erfassen' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ein neuer Link ?neu=1 öffnet die Erfassung wieder (LLH-1558)', async () => {
    function Suche() {
      return <output data-testid="suche">{useLocation().search}</output>;
    }
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      ...schaedenAttrappe(1, () => []).handler,
      http.get('/api/incidents/1/persons/selection', () => HttpResponse.json([])),
      http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
        </Routes>
        <Suche />
        <Link to="/einsaetze/1/schaeden?neu=1">neuer-link</Link>
      </>,
      { route: '/einsaetze/1/schaeden?neu=1' },
    );
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await warteBisDialogWeg();

    await userEvent.click(screen.getByRole('link', { name: 'neuer-link' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
  });

  it('verlinkt eine geschädigte Person auf ihre Detailseite (LFH-25)', async () => {
    render(einsatzAktiv, [
      basisSchaden({ id: 1, geschaedigt_person_id: 50, geschaedigt_registrier_nr: 7 }),
    ]);
    const link = await screen.findByRole('link', { name: /R-007/ });
    expect(link).toHaveAttribute('href', '/einsaetze/1/personen/50');
  });

  it('verlinkt jede Schaden-Registriernummer nativ und lässt Modifier-Klicks nicht zur Zeile hochsteigen', async () => {
    render(einsatzAktiv, [
      basisSchaden({ id: 10, registrier_nr: 1 }),
      basisSchaden({ id: 11, registrier_nr: 3 }),
    ]);
    const link = await screen.findByRole('link', { name: 'S-001' });
    const links = screen.getAllByRole('link', { name: /^S-00[13]$/ });
    expect(links).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'S-001' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'S-003' })).toHaveLength(1);
    expect(link).toHaveAttribute('href', '/einsaetze/1/schaeden/10');

    const modifierKlick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      metaKey: true,
    });
    fireEvent(link, modifierKlick);

    expect(modifierKlick.defaultPrevented).toBe(false);
    expect(screen.queryByText('SCHADEN-DETAIL')).not.toBeInTheDocument();
  });

  it('verlinkt eine geschädigte Einsatzkraft auf die Personal-Liste (LFH-25)', async () => {
    render(einsatzAktiv, [
      basisSchaden({ id: 2, geschaedigt_personal_id: 99, geschaedigt_personal_name: 'Schulz' }),
    ]);
    const link = await screen.findByRole('link', { name: /Schulz/ });
    expect(link).toHaveAttribute(
      'href',
      '/einsaetze/1/kraefteuebersicht?ansicht=personen&personal=99',
    );
  });

  it('verlinkt eine stornierte Geschädigt-Person NICHT (bleibt grauer Text)', async () => {
    render(einsatzAktiv, [
      basisSchaden({
        id: 3,
        geschaedigt_person_id: 50,
        geschaedigt_registrier_nr: 7,
        geschaedigt_storniert_at: '2026-05-30 10:00:00',
      }),
    ]);
    expect(await screen.findByText(/Geschädigt \(storniert\): R-007/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /R-007/ })).not.toBeInTheDocument();
  });

  /**
   * Partnerpaar: die negative Hälfte allein belegte nichts; erst der Fall darunter mit demselben
   * Literal macht sie zu einer Aussage über die Zustandsweiche.
   */
  it('zeigt bei gescheitertem Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/damages', () => new HttpResponse(null, { status: 500 })),
      ...schaedenAttrappe(1, () => []).handler,
      http.get('/api/incidents/1/persons/selection', () => HttpResponse.json([])),
      http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
      </Routes>,
      { route: '/einsaetze/1/schaeden' },
    );

    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.getByText('Schäden konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Keine Schäden in dieser Sicht')).not.toBeInTheDocument();
    expect(screen.queryByText('Noch kein Schaden erfasst')).not.toBeInTheDocument();
  });

  it('zeigt bei leerer Menge die Startfläche und KEINEN Fehler', async () => {
    render(einsatzAktiv, []);

    expect(await screen.findByText('Noch kein Schaden erfasst')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Kaltstart ohne Netz: Ladefehler statt „Keine Schäden in dieser Sicht“', async () => {
      setzeOnline(false);
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, die Schäden nicht.
      const client = neuerQueryClient();
      client.setQueryData(einsatzKeys.einsatz(1), einsatzAktiv);
      server.use(meHandler(nutzer));
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
        </Routes>,
        { route: '/einsaetze/1/schaeden', client },
      );

      expect(await screen.findByText('Schäden konnten nicht geladen werden')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText('Keine Schäden in dieser Sicht')).toBeNull();
    });
  });

  /**
   * Veralteter Stand = `isError` mit Zeilen im Zwischenspeicher — nicht `isFetching`, nicht
   * `isStale`. Der Ablauf ist der echte: geglückter Abruf, dann gescheiterte Aktualisierung; ein
   * vorbefüllter Cache ließe offen, ob TanStack nach einem Hintergrund-Fehlschlag auf `error`
   * stellt.
   */
  it('meldet den veralteten Stand, wenn die Aktualisierung mit Zeilen im Cache scheitert', async () => {
    const { client } = render(einsatzAktiv, [basisSchaden()]);
    await screen.findByText('S-001');

    server.use(http.get('/api/incidents/1/damages', () => new HttpResponse(null, { status: 500 })));
    await client.refetchQueries({ queryKey: einsatzKeys.schaeden(1) });

    expect(await screen.findByText(/Aktualisierung fehlgeschlagen/)).toBeInTheDocument();
    // Die Zeile aus dem Zwischenspeicher bleibt stehen — der Fehler verdrängt sie nicht.
    expect(screen.getByText('S-001')).toBeInTheDocument();
    expect(screen.queryByText('Schäden konnten nicht geladen werden')).not.toBeInTheDocument();
  });
});

/** Einstieg in den Druck (LFH-727, design.md D7): sekundär im Kopf, mit der aktiven Sicht. */
describe('SchaedenPage — Einstieg in den Druck (LFH-727)', () => {
  async function druckLink(): Promise<HTMLElement> {
    const kopf = await waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(k).not.toBeNull();
      return k!;
    });
    return within(kopf).findByRole('link', { name: 'Druckansicht' });
  }

  it('nimmt die Vorgabe-Sicht „offen“ ausdrücklich mit und folgt einem Wechsel', async () => {
    render(einsatzAktiv, [basisSchaden()]);
    await screen.findByText('S-001');
    const link = await druckLink();
    expect(link).toHaveAttribute('href', '/einsaetze/1/schaeden/druck?sicht=offen');
    expect(link).not.toHaveClass('ant-btn-primary');
    await userEvent.click(screen.getByRole('radio', { name: 'Alle' }));
    await waitFor(async () =>
      expect(await druckLink()).toHaveAttribute('href', '/einsaetze/1/schaeden/druck'),
    );
  });

  it('steht auch für Beobachter ohne Schreibrecht da', async () => {
    render(einsatzBeobachter, [basisSchaden()]);
    await screen.findByText('S-001');
    expect(await druckLink()).toBeInTheDocument();
  });
});

/** Gefahr und Schadensgrad in der Liste, Filter nach Gefahr und CSV (LLH-1115). */
describe('SchaedenPage — Gefahr und CSV (LLH-1115)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('nennt Gefahr und Schadensgrad in Worten, ohne Angabe einen Strich', async () => {
    render(einsatzAktiv, [
      basisSchaden({ gefahrenart: 'elektrizitaet', schadensgrad: 'zerstoert' }),
      basisSchaden({ id: 11, registrier_nr: 2 }),
    ]);
    const mit = await screen.findByRole('row', { name: /S-001/ });
    expect(within(mit).getByText('Elektrizität · total zerstört')).toBeInTheDocument();
    const ohne = screen.getByRole('row', { name: /S-002/ });
    expect(within(ohne).getAllByText('—').length).toBeGreaterThan(0);
  });

  it('der Filter „Gefahr“ geht an den Server', async () => {
    const attrappe = schaedenAttrappe(1, () => [
      basisSchaden({ gefahrenart: 'atemgifte' }),
      basisSchaden({ id: 11, registrier_nr: 2 }),
    ]);
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      ...attrappe.handler,
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/schaeden" element={<SchaedenPage />} />
      </Routes>,
      { route: '/einsaetze/1/schaeden' },
    );
    await screen.findByText('S-002');
    // Der Filter sitzt im Spaltenkopf (LLH-1086).
    await kopfFilterWaehlen('Gefahr', ['Atemgifte']);
    await waitFor(() => expect(screen.queryByText('S-002')).toBeNull());
    expect(screen.getByText('S-001')).toBeInTheDocument();
    expect(attrappe.abrufe[attrappe.abrufe.length - 1].get('gefahrenart')).toBe('atemgifte');
  });

  it('„CSV exportieren“ lädt den Export und speichert ihn', async () => {
    const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    render(einsatzBeobachter, [basisSchaden()]);
    // Nach `render`: sonst finge die Einzelabruf-Route der Attrappe `/export` als Schaden-ID.
    server.use(
      http.get(
        '/api/incidents/1/damages/export',
        () => new HttpResponse('registrier_nr;status\nS-001;offen\n'),
      ),
    );
    await screen.findByText('S-001');
    await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }));
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    const [datei, name] = speichern.mock.calls[0];
    expect(await (datei as Blob).text()).toContain('S-001');
    expect(name).toMatch(/^schaeden-einsatz-1-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/);
  });

  it('ein gescheiterter Export meldet sich an der Seite', async () => {
    const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    render(einsatzAktiv, [basisSchaden()]);
    server.use(
      http.get('/api/incidents/1/damages/export', () =>
        HttpResponse.json({ error: 'Kein Zugriff auf das Modul Schäden' }, { status: 403 }),
      ),
    );
    await screen.findByText('S-001');
    await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }));
    expect(await screen.findByText('Kein Zugriff auf das Modul Schäden')).toBeInTheDocument();
    expect(screen.getByText('Export fehlgeschlagen')).toBeInTheDocument();
    expect(speichern).not.toHaveBeenCalled();
  });
});

/** LLH-1826: der Reiter steht in der Adresse und überlebt Weg und Zurück. */
describe('SchaedenPage — Reiter in der Adresse (LLH-1826)', () => {
  function Ort() {
    return <output data-testid="ort">{useLocation().search}</output>;
  }
  function renderMitOrt(route = '/einsaetze/1/schaeden') {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      ...schaedenAttrappe(1, () => []).handler,
    );
    return renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/schaeden"
          element={
            <>
              <Ort />
              <SchaedenPage />
            </>
          }
        />
      </Routes>,
      { route },
    );
  }

  it('die Wahl „Übergeben“ steht in der Adresse, die Vorgabe nicht', async () => {
    renderMitOrt();
    await userEvent.click(await screen.findByRole('radio', { name: /^Übergeben/ }));
    await waitFor(() => expect(screen.getByTestId('ort').textContent).toBe('?sicht=uebergeben'));
    await userEvent.click(screen.getByRole('radio', { name: /^Offen/ }));
    await waitFor(() => expect(screen.getByTestId('ort').textContent).toBe(''));
  });

  it('?sicht=alle zeigt den Reiter „Alle“', async () => {
    renderMitOrt('/einsaetze/1/schaeden?sicht=alle');
    expect(await screen.findByRole('radio', { name: /^Alle/ })).toBeChecked();
  });
});

/**
 * Schaden ohne Netz (LLH-2495): die Erfassung merkt vor, die Seite zeigt Vorgemerktes über der
 * Liste, nicht in ihr und nicht in den Kennzahlen.
 */
describe('SchaedenPage — Erfassen ohne Netz (LLH-2495)', () => {
  beforeEach(async () => {
    await queueLeerenFuerTests();
  });
  afterEach(() => setzeOnline(true));

  it('ohne Netz vorgemerkt: kein Server-Aufruf, die Queue hat eine Zeile, die Seite zeigt sie', async () => {
    const gesendet = vi.fn();
    server.use(
      http.post('/api/incidents/1/damages', () => {
        gesendet();
        return HttpResponse.json(basisSchaden(), { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    setzeOnline(false);
    await fuelleSchaden(dialog, 'Umweltschaden', 'groß', 'Hauptstr. 17');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern und nächste' }));

    expect(await within(dialog).findByText('nicht gesendet: 1')).toBeInTheDocument();
    expect(screen.queryByText('Erfasst: 1')).not.toBeInTheDocument();
    expect(await screen.findByText('Offline vorgemerkt: Schaden')).toBeInTheDocument();
    expect(gesendet).not.toHaveBeenCalled();
    const [zeile] = await schreibaktionenLaden(nutzer.id, 1);
    expect(zeile.aktion).toMatchObject({
      art: 'schaden',
      bezeichnung: 'Umweltschaden · Hauptstr. 17',
      daten: { typ: 'umweltschaden', ausmass: 'gross', ort: 'Hauptstr. 17' },
    });
    const block = await screen.findByRole('region', { name: 'Nicht gesendet' });
    expect(within(block).getByText(/Umweltschaden · Hauptstr. 17/)).toBeInTheDocument();
  });

  it('zeigt vorgemerkten Schaden unter Nicht gesendet, nicht in Liste und Kennzahlen', async () => {
    await schreibaktionEinreihen(nutzer.id, 1, {
      art: 'schaden',
      bezeichnung: 'Sachschaden · Bahnhofstr. 3',
      daten: {
        typ: 'sachschaden',
        ausmass: 'gering',
        ort: 'Bahnhofstr. 3',
        client_id: 's-1',
        zeitpunkt_at: '2026-12-06 09:00:00',
      },
    });
    render(einsatzAktiv, [basisSchaden()]);
    const block = await screen.findByRole('region', { name: 'Nicht gesendet' });
    expect(within(block).getByText(/Sachschaden · Bahnhofstr. 3/)).toBeInTheDocument();
    // Die Kennzahl im Kopf bleibt beim Serverwert, die Liste trägt nur den Serverschaden.
    expect(await screen.findByText('1 Schäden · 1 offen')).toBeInTheDocument();
    expect(await screen.findByText('Hauptstr. 17')).toBeInTheDocument();
    expect(screen.getAllByText(/Bahnhofstr. 3/)).toHaveLength(1);
  });

  it('am Spiegel geht das Erfassen als Antrag: „Beantragt: Schaden“', async () => {
    server.use(
      http.post('/api/incidents/1/damages', () =>
        HttpResponse.json(
          { antrag: { id: 3, art: 'schaden', zustand: 'ausstehend' } },
          { status: 202 },
        ),
      ),
    );
    render(
      {
        ...einsatzAktiv,
        spiegel: {
          gegenstelle: 'ELW 1',
          beendet: false,
          antraege_ausstehend: 0,
          antraege_abgelehnt: 0,
          bruchstelle: 0,
        },
      },
      [],
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await fuelleSchaden(dialog, 'Umweltschaden', 'groß', 'Hauptstr. 17');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    expect(await screen.findByText('Beantragt: Schaden')).toBeInTheDocument();
  });

  it('Geschädigt bietet keine vorgemerkte Person an', async () => {
    await schreibaktionEinreihen(nutzer.id, 1, {
      art: 'person',
      daten: { name: 'Vorgemerkt', vorname: 'Vera', client_id: 'p-1' } as never,
    });
    render(einsatzAktiv, [], [einePerson]);
    await userEvent.click(await screen.findByRole('button', { name: 'Schaden erfassen' }));
    const dialog = await modalDialog();
    await oeffneWeitereAngaben(dialog);
    await userEvent.click(within(dialog).getAllByRole('combobox')[GESCHAEDIGT]);
    expect(await screen.findByText(/Meier/)).toBeInTheDocument();
    expect(screen.queryByText(/Vorgemerkt/)).not.toBeInTheDocument();
  });
});

/**
 * Startfläche der leeren Gesamtmenge (LLH-2640, Variante A): der Weg des Kopfes, nur bei leerem
 * Bestand über alle Status.
 */
describe('SchaedenPage · Startfläche der leeren Liste (LLH-2640)', () => {
  it('zeigt den Weg statt Suche, Spaltenköpfen und Nullen; er öffnet die Erfassung', async () => {
    render(einsatzAktiv, []);
    expect(
      await screen.findByRole('heading', { name: 'Noch kein Schaden erfasst' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('columnheader')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(
      screen.queryByText('0 Schäden · 0 offen', { ignore: '[data-lfh="meta-platzhalter"]' }),
    ).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ersten Schaden erfassen' }));
    const dialog = await modalDialog();
    expect(within(dialog).getByText('Schaden erfassen')).toBeInTheDocument();
  });

  it('ohne Schreibrecht steht der Weg gesperrt mit Grund', async () => {
    render({ ...einsatzAktiv, status: 'abgeschlossen' }, []);
    const kachel = await screen.findByRole('button', { name: 'Ersten Schaden erfassen' });
    expect(kachel).toBeDisabled();
    expect(document.getElementById(kachel.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit Schäden keine Startfläche, auch nicht im leeren Reiter', async () => {
    render(einsatzAktiv, [basisSchaden()]);
    await screen.findByText('S-001');
    expect(screen.queryByRole('heading', { name: 'Noch kein Schaden erfasst' })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Abgeschlossen' }));
    expect(await screen.findByText('Keine Schäden in dieser Sicht')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Noch kein Schaden erfasst' })).toBeNull();
  });
});

describe('SchaedenPage am Handy im neuen Rahmen', () => {
  const FILTER = /^Filter( \(\d+\))?$/;
  const filter = () => screen.getByRole('button', { name: FILTER });
  const status = () => screen.queryByRole('radiogroup', { name: 'Schäden nach Status filtern' });
  beforeEach(() => setzeViewportBreite(390));

  it('stellt den Status hinter die Taste „Filter“ der Liste, die Suche bleibt', async () => {
    render(einsatzAktiv, [basisSchaden()], [], [], { isHandyRahmen: true });
    expect(await screen.findByText('S-001')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Filter/ })).toHaveLength(1);
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(status()).toBeNull();
    expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull();
  });

  it('bleibt beim Wechsel offen, behält den Fokus und nennt den Status als Text', async () => {
    render(einsatzAktiv, [basisSchaden()], [], [], { isHandyRahmen: true });
    await screen.findByText('S-001');
    await userEvent.click(filter());
    await userEvent.click(screen.getByRole('radio', { name: 'Übergeben' }));
    expect(await screen.findByText('Status: Übergeben')).toBeInTheDocument();
    expect(filter()).toHaveAttribute('aria-expanded', 'true');
    expect(filter()).toHaveAccessibleName('Filter (1)');
    expect(screen.getByRole('radio', { name: 'Übergeben' })).toHaveFocus();
    // „Alle“ verbirgt nichts: Text ja, Zahl nein.
    await userEvent.click(screen.getByRole('radio', { name: 'Alle' }));
    expect(await screen.findByText('Status: Alle')).toBeInTheDocument();
    expect(filter()).toHaveAccessibleName('Filter');
    await userEvent.click(screen.getByRole('button', { name: 'Status: Alle aufheben' }));
    expect(screen.queryByText('Status: Alle')).toBeNull();
    expect(filter()).toHaveFocus();
    expect(screen.getByRole('radio', { name: 'Offen' })).toBeChecked();
  });

  it('nennt die Vorgabe, sobald sie Schäden verbirgt', async () => {
    render(
      einsatzAktiv,
      [basisSchaden(), { ...basisSchaden(), id: 2, status: 'uebergeben' }],
      [],
      [],
      { isHandyRahmen: true },
    );
    expect(await screen.findByText('Status: Offen (1 von 2)')).toBeInTheDocument();
    expect(filter()).toHaveAccessibleName('Filter');
  });

  it('hebt mit „Alle aufheben“ Status, Spaltenfilter und Suche in einem Zug auf', async () => {
    render(einsatzAktiv, [basisSchaden()], [], [], {
      route: '/einsaetze/1/schaeden?sicht=uebergeben&q=S-0&f.typ=sachschaden',
      isHandyRahmen: true,
    });
    const gesetzt = await screen.findByRole('group', { name: 'Gesetzte Filter' });
    expect(filter()).toHaveAccessibleName('Filter (2)');
    await userEvent.click(within(gesetzt).getByRole('button', { name: 'Alle aufheben' }));
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull(),
    );
    expect(filter()).toHaveAccessibleName('Filter');
    expect(filter()).toHaveFocus();
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });
});
