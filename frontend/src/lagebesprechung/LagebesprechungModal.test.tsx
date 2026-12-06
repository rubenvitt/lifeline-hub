import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lagebesprechung, LagebesprechungStand } from '../api/types';
import { server } from '../test/server';
import { mitProzessZone } from '../test/prozessZone';
import { mitVorgehenderGeraeteuhr } from '../test/vorgehendeUhr';
import { AnzeigeKonventionenProvider } from '../anzeige/AnzeigeKonventionenContext';
import { renderMitProviders } from '../test/utils';
import { tippeZeit } from '../test/zeitEingabe';
import LagebesprechungModal from './LagebesprechungModal';
import { zeigeAbschlussToast } from './abschlussToast';

/**
 * Nur `Date` steht still (`toFake`): `userEvent`, MSW und antds Animationen laufen auf echten
 * Timern weiter; mit voll gefälschten Timern hinge `findBy*`.
 */
const JETZT = new Date('2026-09-13T10:00:00Z');
const wireAb = (minuten: number) =>
  dayjs(JETZT).add(minuten, 'minute').utc().format('YYYY-MM-DD HH:mm:ss');
/** Getippt wird ein vollständiger Zeitpunkt (ISO), damit die Feldart keinen Tag wählt. */
const ZEITFORMAT = 'YYYY-MM-DD HH:mm';
const MONATE = ['jan', 'feb', 'mrz', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
/** Erwartete Anzeige im Feld: volle DTG in der Browserzone („131245sep26“). */
const dtgLokal = (d: dayjs.Dayjs) => `${d.format('DDHHmm')}${MONATE[d.month()]}${d.format('YY')}`;
const GRUND = 'Die nächste Lagebesprechung muss nach dem Zeitpunkt liegen';

const stand = (over: Partial<LagebesprechungStand> = {}): LagebesprechungStand => ({
  anzahl_lagebesprechungen: 3,
  ...over,
});
const antwort = (letzte: Partial<Lagebesprechung> = {}): LagebesprechungStand => ({
  anzahl_lagebesprechungen: 4,
  letzte_lagebesprechung: {
    id: 9,
    einsatz_id: 1,
    lfd_nr: 4,
    abgehalten_at: wireAb(0),
    entschluss: 'Lage unverändert',
    etb_eintrag_id: 77,
    erfasst_von_id: 1,
    erfasst_at: wireAb(0),
    ...letzte,
  },
});

let gesendet: Record<string, unknown>[];
let postAntwort: () => Response;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(JETZT);
  gesendet = [];
  postAntwort = () => HttpResponse.json(antwort(), { status: 201 });
  server.use(
    http.post('/api/incidents/1/briefings', async ({ request }) => {
      gesendet.push((await request.json()) as Record<string, unknown>);
      return postAntwort();
    }),
  );
});
afterEach(() => vi.useRealTimers());

function Ort() {
  const ort = useLocation();
  return <output aria-label="Ort">{ort.pathname + ort.search}</output>;
}

/** Wie die Seite: montiert = offen, Toast mit dem `navigate` des Aufrufers. */
function Harness({ daten }: { daten: LagebesprechungStand }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [offen, setOffen] = useState(true);
  return (
    <>
      {offen && (
        <LagebesprechungModal
          einsatzId={1}
          stand={daten}
          onAbgeschlossen={(eigene) =>
            zeigeAbschlussToast(message, { einsatzId: 1, eigene, navigate })
          }
          onSchliessen={() => setOffen(false)}
        />
      )}
      <Ort />
    </>
  );
}

function zeige(daten: LagebesprechungStand = stand()) {
  renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/lagebesprechung" element={<Harness daten={daten} />} />
      <Route path="/einsaetze/:id/etb" element={<Ort />} />
    </Routes>,
    { route: '/einsaetze/1/lagebesprechung' },
  );
  return screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });
}

/** Das `.ant-form-item` eines Feldes über seine Beschriftung. */
function feldItem(dialog: HTMLElement, label: string): HTMLElement {
  const item = [...dialog.querySelectorAll<HTMLElement>('.ant-form-item')].find(
    (i) => i.querySelector('.ant-form-item-label')?.textContent === label,
  );
  if (!item) throw new Error(`Feld „${label}" nicht gefunden`);
  return item;
}

/** Eingabe eines Feldes über seine Beschriftung — unabhängig vom `for`-Weg des Zeitfelds. */
function feld(dialog: HTMLElement, label: string): HTMLInputElement {
  const eingabe = feldItem(dialog, label).querySelector<HTMLInputElement>('input, textarea');
  if (!eingabe) throw new Error(`Feld „${label}" nicht gefunden`);
  return eingabe;
}

/**
 * Zählt die BEDIENBAREN Felder: die Rollen-Abfrage blendet den eingeklappten Bereich aus
 * (`forceRender` hält sein Feld im Baum, `CSSMotion` setzt `display: none` direkt ans Element).
 */
function sichtbareFelder(dialog: HTMLElement): number {
  const rollen = ['textbox', 'spinbutton', 'combobox', 'checkbox', 'radio', 'switch'] as const;
  const felder = new Set<Element>();
  for (const rolle of rollen) {
    for (const el of within(dialog).queryAllByRole(rolle)) {
      const item = el.closest('.ant-form-item');
      if (item) felder.add(item);
    }
  }
  return felder.size;
}

/** Gezählt wird die Message-Queue selbst. */
function toastsMit(wortlaut: string) {
  return [...document.querySelectorAll<HTMLElement>('.ant-message')].filter((n) =>
    n.textContent?.includes(wortlaut),
  );
}

async function absenden(dialog: HTMLElement, entschluss = 'Lage unverändert') {
  const u = userEvent.setup();
  await u.type(feld(dialog, 'Entschluss'), entschluss);
  await u.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
  await waitFor(() => expect(gesendet).toHaveLength(1));
  return u;
}

describe('LagebesprechungModal · Erfassungs-Norm', () => {
  /** Das erste Feld ist eine TextArea (Enter bleibt Zeilenumbruch); geprüft wird die Struktur, aus
      der „Enter sendet" folgt. */
  it('keine Modal-Fusszeile, Absende-Knopf im <form>, Fokus im Entschluss', async () => {
    const dialog = await zeige();
    expect(dialog.querySelector('.ant-modal-footer')).toBeNull();
    expect(
      within(dialog).getByRole('button', { name: 'Abschließen' }).closest('form'),
    ).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(feld(dialog, 'Entschluss')));
  });
});

describe('LagebesprechungModal · Feldbudget', () => {
  it('zeigt zwei Felder; der Zeitpunkt liegt eingeklappt IM Baum', async () => {
    const dialog = await zeige();
    // Vorbedingung: die Eingabe des Zeitfelds wird von der Rollenliste erfasst — sonst wäre die Zahl
    // unten aus dem falschen Grund richtig.
    expect(within(dialog).getAllByRole('textbox')).toContain(
      feld(dialog, 'Nächste Lagebesprechung'),
    );
    // GENAU zwei, nicht „höchstens drei": eine Obergrenze deckte eine Zählung, die ein Feld verliert.
    expect(sichtbareFelder(dialog)).toBe(2);
    // Im Baum (forceRender → der Zeitpunkt geht zugeklappt mit), aber nicht sichtbar.
    expect(feld(dialog, 'Zeitpunkt der Besprechung')).not.toBeVisible();
  });

  it('der leere Zeitpunkt nennt seinen wirksamen Wert als Platzhalter, ohne Erklärsatz', async () => {
    const dialog = await zeige();
    expect(feld(dialog, 'Zeitpunkt der Besprechung').placeholder).toBe('jetzt');
    expect(feldItem(dialog, 'Zeitpunkt der Besprechung').textContent).not.toMatch(/Leer/);
  });

  it('Aufklappen erhöht die Zahl der sichtbaren Felder', async () => {
    const dialog = await zeige();
    const vorher = sichtbareFelder(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    await waitFor(() => expect(sichtbareFelder(dialog)).toBe(vorher + 1));
  });
});

describe('LagebesprechungModal · Vorbelegung und Tri-State', () => {
  it('belegt einen zukünftigen Termin vor — einen vergangenen nicht', async () => {
    const dialog = await zeige(stand({ naechste_lagebesprechung_at: wireAb(45) }));
    expect(feld(dialog, 'Nächste Lagebesprechung').value).toBe(
      dtgLokal(dayjs(JETZT).add(45, 'minute')),
    );
  });

  it('lässt das Feld bei vergangenem Termin leer (Gegenfall)', async () => {
    const dialog = await zeige(stand({ naechste_lagebesprechung_at: wireAb(-5) }));
    expect(feld(dialog, 'Nächste Lagebesprechung').value).toBe('');
  });

  it('unverändert abgeschickt → der Schlüssel naechste_at FEHLT', async () => {
    const dialog = await zeige(stand({ naechste_lagebesprechung_at: wireAb(45) }));
    await absenden(dialog);
    expect(gesendet[0]).toEqual({ entschluss: 'Lage unverändert', abgehalten_at: wireAb(0) });
  });

  /**
   * `stand` wird live invalidiert, die Maske friert beim ÖFFNEN ein. Neu gerendert wird mit einem
   * NEUEN Element, sonst übersprünge React den Teilbaum und der Test wäre trivial grün.
   */
  it('friert den Termin beim Öffnen ein: ein live geänderter Stand ändert weder Feld noch Body', async () => {
    const routen = (daten: LagebesprechungStand) => (
      <Routes>
        <Route path="/einsaetze/:id/lagebesprechung" element={<Harness daten={daten} />} />
      </Routes>
    );
    const { rerender } = renderMitProviders(
      routen(stand({ naechste_lagebesprechung_at: wireAb(45) })),
      { route: '/einsaetze/1/lagebesprechung' },
    );
    const dialog = await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });

    rerender(routen(stand({ naechste_lagebesprechung_at: wireAb(90) })));
    expect(feld(dialog, 'Nächste Lagebesprechung').value).toBe(
      dtgLokal(dayjs(JETZT).add(45, 'minute')),
    );
    await absenden(dialog);
    // Fremd geändert (Regel 2 in `abschlussBody`): der unberührte Termin geht nicht mit.
    expect(Object.keys(gesendet[0])).not.toContain('naechste_at');
  });

  it('„kein Termin" → naechste_at ist null', async () => {
    const dialog = await zeige(stand({ naechste_lagebesprechung_at: wireAb(45) }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'kein Termin' }));
    await absenden(dialog);
    expect(gesendet[0]).toHaveProperty('naechste_at', null);
  });

  it('vergangener Termin, leer gelassen → null, nicht weggelassen (Ruling 1)', async () => {
    const dialog = await zeige(stand({ naechste_lagebesprechung_at: wireAb(-5) }));
    await absenden(dialog);
    expect(gesendet[0]).toHaveProperty('naechste_at', null);
  });

  it('bietet genau +30 min / +1 h / +2 h an', async () => {
    const dialog = await zeige();
    for (const label of ['+30 min', '+1 h', '+2 h']) {
      expect(within(dialog).getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(within(dialog).queryByRole('button', { name: '+15 min' })).toBeNull();
  });

  /**
   * Bezug der Schnellwahl ist der SPÄTERE von Zeitpunkt der Besprechung und jetzt. Jeder der drei
   * Fälle trennt eine andere Fehlrechnung ab (nur Zeitpunkt · nur Wanduhr).
   */
  async function setzeZeitpunkt(dialog: HTMLElement, minuten: number) {
    const u = userEvent.setup();
    await u.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    // Kein `toBeVisible` als Wartebedingung: jsdom beendet die Aufklapp-Bewegung nicht. Die Aussage
    // trägt der gesendete Body.
    const eingabe = feld(dialog, 'Zeitpunkt der Besprechung');
    await tippeZeit(u, eingabe, dayjs(JETZT).add(minuten, 'minute').format(ZEITFORMAT));
  }

  it('Schnellwahl: der Zeitpunkt liegt zurück (eingefroren, die Wanduhr läuft) → ab jetzt', async () => {
    const dialog = await zeige();
    // Die Wanduhr läuft zehn Minuten weiter, der eingefrorene Zeitpunkt nicht; ab dem Zeitpunkt
    // gerechnet läge der Termin zehn Minuten näher als gewählt.
    vi.setSystemTime(new Date(JETZT.getTime() + 10 * 60_000));
    await userEvent.click(within(dialog).getByRole('button', { name: '+1 h' }));
    await absenden(dialog);
    expect(gesendet[0]).toMatchObject({ abgehalten_at: wireAb(0), naechste_at: wireAb(70) });
  });

  it('Schnellwahl: nachträglich erfasste Besprechung (Zeitpunkt −60 min) → ab jetzt', async () => {
    const dialog = await zeige();
    await setzeZeitpunkt(dialog, -60);
    await userEvent.click(within(dialog).getByRole('button', { name: '+1 h' }));
    await absenden(dialog);
    // Ab dem Zeitpunkt gerechnet käme wireAb(0) an: „+1 h" läge in der Vergangenheit.
    expect(gesendet[0]).toMatchObject({ abgehalten_at: wireAb(-60), naechste_at: wireAb(60) });
  });

  it('Schnellwahl: Zeitpunkt in der Zukunft → ab dem Zeitpunkt (Gegenfall)', async () => {
    const dialog = await zeige();
    await setzeZeitpunkt(dialog, 30);
    await userEvent.click(within(dialog).getByRole('button', { name: '+1 h' }));
    const u = userEvent.setup();
    await u.type(feld(dialog, 'Entschluss'), 'Lage unverändert');
    // Ein Zeitpunkt in der Zukunft fragt einmal nach (LLH-2468).
    await u.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
    await u.click(await within(dialog).findByRole('button', { name: 'Trotzdem abschließen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    // Ab jetzt gerechnet käme wireAb(60) an — nur 30 min nach der Besprechung.
    expect(gesendet[0]).toMatchObject({ abgehalten_at: wireAb(30), naechste_at: wireAb(90) });
  });
});

describe('LagebesprechungModal · Zeitpunkt in der Zukunft (LLH-2468)', () => {
  it('fragt einmal nach, klappt „Weitere Angaben“ auf und schließt beim zweiten Druck ab', async () => {
    const dialog = await zeige();
    const u = userEvent.setup();
    const kopf = within(dialog).getByRole('button', { name: /Weitere Angaben/ });
    await u.click(kopf);
    // Tab statt Enter: Enter im Feld wäre schon der erste Druck.
    const eingabe = feld(dialog, 'Zeitpunkt der Besprechung');
    await u.clear(eingabe);
    await u.type(eingabe, `${dayjs(JETZT).add(30, 'minute').format(ZEITFORMAT)}{Tab}`);
    await u.click(kopf);
    await waitFor(() => expect(kopf).toHaveAttribute('aria-expanded', 'false'));
    await u.type(feld(dialog, 'Entschluss'), 'Lage unverändert');
    await u.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
    const trotzdem = await within(dialog).findByRole('button', { name: 'Trotzdem abschließen' });
    expect(gesendet).toHaveLength(0);
    expect(kopf).toHaveAttribute('aria-expanded', 'true');
    expect(within(dialog).getByText('liegt 30 min in der Zukunft')).toBeInTheDocument();
    expect(within(dialog).queryByText('in 30 min')).not.toBeInTheDocument();
    await u.click(trotzdem);
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ abgehalten_at: wireAb(30) });
  });

  it('der vorbelegte Zeitpunkt „jetzt“ schließt beim ersten Druck ab (Gegenaussage)', async () => {
    const dialog = await zeige();
    await absenden(dialog);
    expect(within(dialog).queryByText(/in der Zukunft/)).toBeNull();
  });
});

describe('LagebesprechungModal · Zeichengrenze des Entschlusses (LLH-1111)', () => {
  it('über 10.000 Zeichen bleibt der Entschluss ganz stehen, die Meldung steht am Feld, kein POST', async () => {
    const dialog = await zeige();
    const entschluss = feld(dialog, 'Entschluss');
    fireEvent.change(entschluss, { target: { value: 'e'.repeat(10_001) } });
    expect(entschluss).toHaveValue('e'.repeat(10_001));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
    expect(
      await within(dialog).findByText('Entschluss darf höchstens 10.000 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(gesendet).toHaveLength(0);
  });

  it('genau 10.000 Zeichen gehen hinaus (Gegenfall)', async () => {
    const dialog = await zeige();
    fireEvent.change(feld(dialog, 'Entschluss'), { target: { value: 'e'.repeat(10_000) } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abschließen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toHaveProperty('entschluss', 'e'.repeat(10_000));
  });
});

describe('LagebesprechungModal · Termin nach dem Zeitpunkt (Spiegel des 422)', () => {
  const ZU_FRUEH = 'Die nächste Lagebesprechung muss nach dem Zeitpunkt der Besprechung liegen';

  async function setzeTermin(dialog: HTMLElement, minuten: number) {
    const u = userEvent.setup();
    const eingabe = feld(dialog, 'Nächste Lagebesprechung');
    await tippeZeit(u, eingabe, dayjs(JETZT).add(minuten, 'minute').format(ZEITFORMAT));
  }
  const abschliessen = (dialog: HTMLElement) =>
    userEvent.click(within(dialog).getByRole('button', { name: 'Abschließen' }));

  it('Termin vor dem Zeitpunkt → Meldung AM Feld, kein POST', async () => {
    const dialog = await zeige();
    await setzeTermin(dialog, -30);
    await userEvent.type(feld(dialog, 'Entschluss'), 'Lage unverändert');
    await abschliessen(dialog);

    const item = feldItem(dialog, 'Nächste Lagebesprechung');
    await waitFor(() =>
      expect(item.querySelector('.ant-form-item-explain-error')).toHaveTextContent(ZU_FRUEH),
    );
    expect(gesendet).toHaveLength(0);
  });

  it('Termin nach dem Zeitpunkt → genau ein POST, ohne Meldung (Gegenfall)', async () => {
    const dialog = await zeige();
    await setzeTermin(dialog, 30);
    await userEvent.type(feld(dialog, 'Entschluss'), 'Lage unverändert');
    await abschliessen(dialog);

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toHaveProperty('naechste_at', wireAb(30));
    expect(screen.queryByText(ZU_FRUEH)).toBeNull();
  });
});

describe('LagebesprechungModal · Fehler im Modal, Erfolg im Toast', () => {
  it('zeigt den Grund eines abgelehnten POST IM Dialog und nicht im Toast', async () => {
    postAntwort = () => HttpResponse.json({ error: GRUND }, { status: 422 });
    const dialog = await zeige();
    await absenden(dialog);

    const treffer = await within(dialog).findByText(GRUND);
    expect(treffer.closest('.ant-message')).toBeNull();
    expect(toastsMit(GRUND)).toHaveLength(0);
    expect(within(dialog).getByText('Abschluss fehlgeschlagen')).toBeInTheDocument();
    // Offen und mit stehendem Wortlaut — die Hülle leert nur bei Erfolg.
    expect(dialog).not.toHaveClass('ant-zoom-leave');
    expect(feld(dialog, 'Entschluss')).toHaveValue('Lage unverändert');
  });

  /** Der Klick im Toast wechselt die Route wirklich (Gegenaussage zur Queue-Zählung oben). */
  it('quittiert per Toast und führt über ihn zum eigenen ETB-Eintrag', async () => {
    const dialog = await zeige();
    const u = await absenden(dialog);

    await waitFor(() => expect(toastsMit('Lagebesprechung Nr. 4 abgeschlossen')).toHaveLength(1));
    const [toast] = toastsMit('Lagebesprechung Nr. 4 abgeschlossen');
    await u.click(within(toast).getByRole('button', { name: 'Zum ETB-Eintrag' }));
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Ort' })).toHaveTextContent(
        '/einsaetze/1/etb?eintrag=77',
      ),
    );
  });

  it('verlinkt bei einer fremden Zeile in der Antwort nur auf das ETB', async () => {
    postAntwort = () =>
      HttpResponse.json(
        antwort({ lfd_nr: 5, entschluss: 'Fremder Entschluss', etb_eintrag_id: 88 }),
        {
          status: 201,
        },
      );
    const dialog = await zeige();
    const u = await absenden(dialog);

    await waitFor(() => expect(toastsMit('Lagebesprechung abgeschlossen')).toHaveLength(1));
    expect(toastsMit('Nr. 5')).toHaveLength(0);
    const [toast] = toastsMit('Lagebesprechung abgeschlossen');
    await u.click(within(toast).getByRole('button', { name: 'Zum ETB' }));
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Ort' })).toHaveTextContent(
        /^\/einsaetze\/1\/etb$/,
      ),
    );
  });
});

/**
 * LFH-692 (Spec `zeiteingabe`): Browser auf UTC, Organisation auf Europe/Berlin. Termin und
 * Zeitpunkt der Besprechung stehen in Berlin, gesendet wird derselbe absolute Zeitpunkt.
 */
describe('LagebesprechungModal · Anzeigezone (LFH-692)', () => {
  mitProzessZone('UTC');

  function zeigeBerlin(daten: LagebesprechungStand) {
    renderMitProviders(
      <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
        <Routes>
          <Route path="/einsaetze/:id/lagebesprechung" element={<Harness daten={daten} />} />
        </Routes>
      </AnzeigeKonventionenProvider>,
      { route: '/einsaetze/1/lagebesprechung' },
    );
    return screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });
  }

  it('Termin und Zeitpunkt erscheinen mit der Berliner Uhrzeit; unverändert geht nichts verschoben hinaus', async () => {
    const dialog = await zeigeBerlin(stand({ naechste_lagebesprechung_at: wireAb(45) }));
    // 10:45 UTC → 12:45 Berlin; jetzt 10:00 UTC → 12:00 Berlin.
    expect(feld(dialog, 'Nächste Lagebesprechung').value).toBe('131245sep26');
    expect(feld(dialog, 'Zeitpunkt der Besprechung').value).toBe('131200sep26');
    await absenden(dialog);
    expect(gesendet[0]).toEqual({ entschluss: 'Lage unverändert', abgehalten_at: wireAb(0) });
  });

  it('die Schnellwahl „+1 h“ zeigt 13:00 Berlin und sendet 11:00 UTC', async () => {
    const dialog = await zeigeBerlin(stand());
    const u = userEvent.setup();
    await u.click(within(dialog).getByRole('button', { name: '+1 h' }));
    expect(feld(dialog, 'Nächste Lagebesprechung').value).toBe('131300sep26');
    await absenden(dialog);
    expect(gesendet[0]).toMatchObject({ naechste_at: '2026-09-13 11:00:00' });
  });
});

/** LFH-1031: Zeitpunkt, Schnellwahl und Spiegel des 422 nehmen „jetzt“ nach der Serveruhr. */
describe('LagebesprechungModal · Gerät mit 5 min Vorlauf (LFH-1031)', () => {
  mitVorgehenderGeraeteuhr(JETZT.getTime());

  it('ein leerer Zeitpunkt und „+1 h“ gelten ab der Serverzeit', async () => {
    const dialog = await zeige();
    await userEvent.click(within(dialog).getByRole('button', { name: '+1 h' }));
    await absenden(dialog);
    expect(gesendet[0]).toMatchObject({ abgehalten_at: wireAb(0), naechste_at: wireAb(60) });
  });

  it('ein Termin 3 min nach der Serverzeit ist zulässig, obwohl die Geräteuhr schon weiter ist', async () => {
    const dialog = await zeige();
    const termin = feld(dialog, 'Nächste Lagebesprechung');
    await tippeZeit(userEvent.setup(), termin, dayjs(JETZT).add(3, 'minute').format(ZEITFORMAT));
    await absenden(dialog);
    expect(gesendet[0]).toMatchObject({ abgehalten_at: wireAb(0), naechste_at: wireAb(3) });
  });

  it('ein eingetragener Zeitpunkt geht unverändert hinaus', async () => {
    const dialog = await zeige();
    await userEvent.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    const eingabe = feld(dialog, 'Zeitpunkt der Besprechung');
    await tippeZeit(userEvent.setup(), eingabe, dayjs(JETZT).add(-20, 'minute').format(ZEITFORMAT));
    await absenden(dialog);
    expect(gesendet[0]).toMatchObject({ abgehalten_at: wireAb(-20) });
  });
});
