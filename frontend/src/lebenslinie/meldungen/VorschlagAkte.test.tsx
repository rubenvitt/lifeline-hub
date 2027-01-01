import { readFileSync } from 'node:fs';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { benutzerFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { setzeOnline } from '../../test/utils';
import { BESTAETIGT, erledigt, meldung, SOFORT, vor, vorschlag } from './meldungFixture';
import {
  akte,
  amHandy,
  API,
  fuss,
  gruppen,
  hell,
  ort,
  renderSeite,
  resetStand,
  stand,
  uebernimmtAnders,
} from './meldungenUmgebung';

// Was ein Fremdsystem schickt und noch niemand geprüft hat: seine Gruppe in der Liste und seine Akte.
// Die Regeln dahinter prüft `vorschlaege.test.ts`.

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.vorschlaege = [vorschlag(1), vorschlag(2)];
});
afterEach(() => {
  setzeOnline(true);
  vi.restoreAllMocks();
});

const zeile = (name: RegExp) => screen.findByRole('button', { name });
const taste = (name: string | RegExp) => screen.findByRole('button', { name });
const druecke = async (name: string | RegExp) => userEvent.click(await taste(name));
const waitForFuss = (...texte: string[]) => waitFor(() => expect(fuss()).toEqual(texte));
const quittung = () => document.querySelector('.ll-quittung')?.textContent ?? '';
const gruppe = () => screen.findByRole('region', { name: /^Nicht geprüft/ });
/** Der Server meldet, dass sich an den Eingängen etwas geändert hat. */
const meldeLive = () =>
  act(async () => {
    await stand.client.invalidateQueries({ queryKey: einsatzKeys.meldungVorschlaege(7) });
    await stand.client.invalidateQueries({ queryKey: einsatzKeys.meldungen(7) });
  });
const OFFEN = ['Als Meldung übernehmen', 'Verwerfen'];
/** Der eine Rumpf, der an diesen Schritt ging. */
const rumpf = (schritt: string) =>
  stand.schritte
    .filter((s) => s.startsWith(schritt))
    .map((s) => JSON.parse(s.slice(s.indexOf('{'))) as Record<string, unknown>);

describe('Gruppe „Nicht geprüft“', () => {
  it('steht nach „Zuerst“ und vor „Neu“, der älteste Eingang zuerst', async () => {
    stand.meldungen.push(meldung(3, { ...SOFORT, ...BESTAETIGT }));
    renderSeite();
    await gruppe();
    await waitFor(() =>
      expect(gruppen()).toEqual([
        'Zuerst 1: Trupp 3',
        'Nicht geprüft 2: Knoten „Nord-1“, Knoten „Nord-2“',
        'Neu 1: Trupp 1',
        'Gelesen, ohne Bearbeiter 1: Trupp 2',
      ]),
    );
  });

  it('nennt an jeder Zeile die Quelle und dass sie niemand geprüft hat, ohne Nummer', async () => {
    renderSeite();
    const z = await zeile(/Funktext 1/);
    expect(z).toHaveTextContent('nicht geprüft, Mesh, nicht signiert');
    expect(z).not.toHaveTextContent('Nr.');
    expect(z.querySelector('[data-ungelesen]')).toBeNull();
  });

  it('zählt in keiner Frage und keiner Zahl mit, die Meldungen meint', async () => {
    renderSeite();
    await gruppe();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^neu/ })).toHaveTextContent(/1/),
    );
    await druecke(/^neu/);
    expect(gruppen()).toEqual(['Neu 1: Trupp 1']);
  });

  it('steht auch da, wenn es keine Meldung gibt', async () => {
    stand.meldungen = [];
    renderSeite();
    await gruppe();
    expect(await screen.findByText('Noch keine Meldung.')).toBeInTheDocument();
  });

  it('steht auch da, wenn die Meldungen nicht laden', async () => {
    stand.stoerung = { offen: 500 };
    renderSeite();
    await gruppe();
    expect(await screen.findByText(/^Meldungen:/)).toHaveTextContent('nicht geladen');
  });

  it('sagt, wenn sie nicht laden, statt still zu fehlen, und lädt erneut', async () => {
    stand.stoerung = { vorschlaege: 500 };
    renderSeite();
    const g = await gruppe();
    expect(within(g).getByRole('heading')).toHaveTextContent('Nicht geprüft —');
    expect(g).toHaveTextContent('Eingänge: nicht geladen');
    expect(gruppen()).toContain('Neu 1: Trupp 1');
    stand.stoerung = {};
    await userEvent.click(within(g).getByRole('button', { name: 'Erneut laden' }));
    expect(await zeile(/Funktext 1/)).toBeInTheDocument();
  });

  it('fehlt ganz, wenn es keinen gibt', async () => {
    stand.vorschlaege = [];
    renderSeite();
    await waitFor(() => expect(stand.abrufe).toContain('/report-suggestions'));
    await waitFor(() => expect(gruppen()).toHaveLength(2));
    expect(screen.queryByText(/Nicht geprüft/)).toBeNull();
  });

  it('ein gekoppeltes Gerät fragt nicht danach: Der Server gäbe ihm 403', async () => {
    server.use(
      http.get('/api/auth/me', () =>
        HttpResponse.json(
          benutzerFixture({ geraet: { ansicht: 'einheit' } } as unknown as Parameters<
            typeof benutzerFixture
          >[0]),
        ),
      ),
    );
    renderSeite();
    await waitFor(() => expect(gruppen()).toHaveLength(2));
    expect(stand.abrufe).not.toContain('/report-suggestions');
  });

  it('nennt, was über die gelieferten hinaus offen ist, und zählt es mit', async () => {
    stand.weitereVorschlaege = 12;
    renderSeite();
    const g = await gruppe();
    expect(within(g).getByRole('heading')).toHaveTextContent('Nicht geprüft 14');
    expect(g).toHaveTextContent('12 weitere stehen hier, sobald ältere geprüft sind.');
  });

  it('die Suche trifft sie auch, zählt sie aber getrennt', async () => {
    renderSeite();
    await gruppe();
    await userEvent.type(screen.getByRole('textbox', { name: /Suche/ }), 'funktext 2');
    await waitFor(() => expect(gruppen()).toEqual(['Nicht geprüft 1: Knoten „Nord-2“']));
    expect(screen.getByText('0 von 2, 1 nicht geprüft')).toBeInTheDocument();
    expect(screen.queryByText(/keine Treffer/)).toBeNull();
  });

  it('verfällt einer nach zwölf Stunden, geht seine Zeile auch ohne neuen Abruf', async () => {
    stand.vorschlaege = [vorschlag(1, { received_at: vor(12 * 60) }), vorschlag(2)];
    renderSeite();
    const g = await gruppe();
    expect(within(g).getByRole('heading')).toHaveTextContent('Nicht geprüft 1');
    expect(screen.queryByText('Funktext 1')).toBeNull();
  });
});

describe('Akte eines Eingangs', () => {
  it('hält Zeichen, die die Schreibrichtung drehen, in jedem fremden Feld', async () => {
    const css = readFileSync(`${import.meta.dirname}/VorschlagZeile.css`, 'utf8');
    const selektoren = /([^{}]*)\{\s*unicode-bidi: isolate/.exec(css)![1];
    renderSeite('meldungen?eingang=1');
    const a = await akte('Knoten „Nord-1“');
    for (const fremd of a.querySelectorAll('.ll-akte-wortlaut, .ll-eingang-angaben > dd'))
      expect(fremd.matches(selektoren), fremd.className).toBe(true);
  });

  it('zeigt den Wortlaut mit seinen Umbrüchen, Quelle, Absender, Zeit und dass niemand ihn prüfte', async () => {
    stand.vorschlaege = [vorschlag(1, { text: 'Erste Zeile\nzweite  Zeile' })];
    renderSeite();
    await userEvent.click(await zeile(/Erste Zeile/));
    expect(ort()).toBe('meldungen?eingang=1');
    const a = await akte('Knoten „Nord-1“');
    expect(a.querySelector('.ll-akte-wortlaut')?.textContent).toBe('Erste Zeile\nzweite  Zeile');
    expect(a).toHaveTextContent('Nicht geprüft');
    for (const wort of ['Mesh', 'Brücke Nord', 'Nord-1, !a1b2c3d1', 'nicht signiert'])
      expect(a).toHaveTextContent(wort);
    expect(fuss()).toEqual(OFFEN);
    expect(hell()).toBe('Als Meldung übernehmen');
  });

  it('kürzt einen überlangen Namen im Titel, nennt ihn aber ganz', async () => {
    const lang = 'x'.repeat(500);
    stand.vorschlaege = [vorschlag(1, { source: { ...vorschlag(1).source, sender_name: lang } })];
    renderSeite('meldungen?eingang=1');
    const titel = await screen.findByRole('heading', { name: /^Knoten „x+…“$/ });
    expect(titel.textContent!.length).toBeLessThan(60);
    expect(screen.getByRole('complementary')).toHaveTextContent(lang);
  });

  it('übernimmt mit einem Druck, vorbelegt wie heute, und zeigt die neue Meldung', async () => {
    const v = stand.vorschlaege[0];
    renderSeite();
    await userEvent.click(await zeile(/Funktext 1/));
    await druecke('Als Meldung übernehmen');
    await akte('Nord-1');
    expect(rumpf('uebernimm 1')).toEqual([
      expect.objectContaining({
        absender: 'Nord-1',
        inhalt: 'Funktext 1',
        meldeweg: 'funk',
        meldungsart: 'sonstige',
        ereigniszeit: v.sent_at,
        client_id: expect.any(String),
      }),
    ]);
    expect(ort()).toBe('meldungen?meldung=11');
    expect(quittung()).toContain('Nr. 111 aus Eingang erfasst');
    expect(screen.queryByText('Schon übernommen')).toBeNull();
    // Zurück führt zur Liste, nicht zum Eingang, den es nicht mehr gibt.
    act(() => stand.geh(-1));
    await waitFor(() => expect(ort()).toBe('meldungen'));
  });

  it.each([
    ['Als Meldung übernehmen', 'Nord-1'],
    ['Verwerfen', 'Knoten „Nord-2“'],
  ])(
    'nach eigenem „%s“ sagt sie nicht kurz, jemand anders sei es gewesen',
    async (name, danach) => {
      renderSeite('meldungen?eingang=1');
      await waitForFuss(...OFFEN);
      const gesagt: string[] = [];
      const beobachter = new MutationObserver(() => {
        const text = document.querySelector('.ll-eingang-akte [role=status]')?.textContent;
        if (text) gesagt.push(text);
      });
      beobachter.observe(document.body, { subtree: true, childList: true, characterData: true });
      await druecke(name);
      if (name === 'Verwerfen') await druecke(name);
      await akte(danach);
      beobachter.disconnect();
      expect(gesagt).toEqual([]);
    },
  );

  it('nach „Gelesen“ an ihr kommt der nächste Eingang, nicht die nächste Meldung', async () => {
    renderSeite();
    await userEvent.click(await zeile(/Funktext 1/));
    await druecke('Als Meldung übernehmen');
    await akte('Nord-1');
    await druecke('Gelesen, nächste');
    await akte('Knoten „Nord-2“');
    expect(ort()).toBe('meldungen?eingang=2');
  });

  it('geht die Antwort verloren, legt der zweite Druck keine zweite Meldung an', async () => {
    renderSeite('meldungen?eingang=1');
    let isErster = true;
    server.use(
      http.post(`${API}/report-suggestions/1/accept`, async ({ request }) => {
        stand.schritte.push(`uebernimm 1 ${await request.clone().text()}`);
        if (!isErster) return undefined;
        isErster = false;
        return HttpResponse.error();
      }),
    );
    await druecke('Als Meldung übernehmen');
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Eingang: Keine Antwort/);
    await waitForFuss(...OFFEN);
    await druecke('Als Meldung übernehmen');
    await akte('Nord-1');
    expect(new Set(rumpf('uebernimm 1').map((r) => r.client_id)).size).toBe(1);
  });

  it('verwirft erst nach der Rückfrage und zeigt den nächsten Eingang', async () => {
    renderSeite();
    await userEvent.click(await zeile(/Funktext 1/));
    await druecke('Verwerfen');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Eingang verwerfen? Er lässt sich danach nicht mehr übernehmen. Weiter geht es mit dem nächsten.',
    );
    expect(stand.schritte).toEqual([]);
    await druecke('Verwerfen');
    await akte('Knoten „Nord-2“');
    expect(stand.schritte).toEqual(['verwirf 1']);
    expect(quittung()).toMatch(/^Eingang von .+ verworfen/);
    await druecke('Verwerfen');
    expect(screen.getByRole('alert')).not.toHaveTextContent('nächsten');
    await druecke('Verwerfen');
    await waitFor(() => expect(ort()).toBe('meldungen'));
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('ein Doppeltipp auf die Zeile übernimmt nichts', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    renderSeite();
    await userEvent.click(await zeile(/Funktext 1/));
    await druecke('Als Meldung übernehmen');
    expect(stand.schritte).toEqual([]);
  });

  it('nennt den Grund, wenn der Server ablehnt und der Eingang noch offen ist', async () => {
    stand.ablehnung = { uebernimm: 'Vorschläge bearbeitet die führende Instanz.' };
    renderSeite('meldungen?eingang=1');
    await druecke('Als Meldung übernehmen');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Eingang nicht übernommen: Vorschläge bearbeitet die führende Instanz.',
    );
    expect(fuss()).toEqual(OFFEN);
  });

  it('ohne Schreibrecht steht da, warum nichts geht, und die Zeilen lassen sich lesen', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    renderSeite('meldungen?eingang=1');
    await waitFor(() =>
      expect(document.querySelector('.ll-akte-fuss')).toHaveTextContent(/^Nur lesen/),
    );
    expect(fuss()).toEqual([]);
    expect(screen.queryByRole('button', { name: /^Alle/ })).toBeNull();
  });

  it('ohne Netz bleibt er lesbar, die Schritte sind gesperrt mit Grund', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    act(() => setzeOnline(false));
    await waitFor(() =>
      expect(document.querySelector('.ll-akte-fuss')).toHaveTextContent(/Ohne Verbindung/),
    );
    expect(screen.getByRole('complementary')).toHaveTextContent('Funktext 1');
  });

  it('ein Link auf einen, den es nicht mehr gibt, sagt es', async () => {
    renderSeite('meldungen?eingang=99');
    expect(
      await screen.findByText(
        'Dieser Eingang ist nicht mehr offen: übernommen, verworfen oder abgelaufen.',
      ),
    ).toBeInTheDocument();
    expect(gruppen()).toContain('Neu 1: Trupp 1');
  });

  it('am Handy hat der Fuß zwei Tasten und kein „Mehr“', async () => {
    amHandy();
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    expect(screen.queryByRole('button', { name: 'Mehr' })).toBeNull();
  });
});

describe('Zwei prüfen denselben Eingang', () => {
  it('übernimmt ihn der andere zuerst, steht das da, mit dem Weg zur Meldung und ohne Neuerfassen', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    uebernimmtAnders(stand.vorschlaege[0]);
    await druecke('Als Meldung übernehmen');
    const a = screen.getByRole('complementary');
    await waitFor(() => expect(a).toHaveTextContent('Schon übernommen, steht als Nr. 111 da.'));
    expect(a).toHaveTextContent('Funktext 1');
    await waitForFuss('Nr. 111 öffnen');
    expect(stand.meldungen.filter((m) => m.inhalt === 'Funktext 1')).toHaveLength(1);
    await druecke('Nr. 111 öffnen');
    await akte('Nord-1');
    expect(ort()).toBe('meldungen?meldung=11');
  });

  it('auch ohne eigenen Druck, sobald der Server es meldet', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    uebernimmtAnders(stand.vorschlaege[0]);
    await meldeLive();
    await waitForFuss('Nr. 111 öffnen');
    expect(stand.schritte).toEqual([]);
  });

  it('findet sie auch, wenn sie schon erledigt ist', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    uebernimmtAnders(stand.vorschlaege[0], {
      status: 'erledigt',
      ist_offen: false,
      erledigt_at: vor(0),
    });
    await meldeLive();
    await waitForFuss('Nr. 111 öffnen');
  });

  it('hat der andere den Wortlaut geändert, behauptet sie nichts und bietet beides an', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    uebernimmtAnders(stand.vorschlaege[0], { inhalt: 'Funktext 1, berichtigt' });
    await meldeLive();
    await waitForFuss('Nr. 111 öffnen', 'Als neue Meldung erfassen');
    expect(screen.getByRole('complementary')).toHaveTextContent(
      'Nr. 111 kommt aus derselben Quelle und kann daraus entstanden sein.',
    );
  });

  it.each([
    ['Übernehmen', () => druecke('Als Meldung übernehmen')],
    [
      'Verwerfen',
      async () => {
        await druecke('Verwerfen');
        await druecke('Verwerfen');
      },
    ],
  ])('hat ihn der andere verworfen, steht es beim %s da', async (_, tu) => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    stand.vorschlaege = [stand.vorschlaege[1]];
    await tu();
    await waitForFuss('Als neue Meldung erfassen');
    expect(screen.getByRole('complementary')).toHaveTextContent(
      'Nicht mehr offen. Eine Meldung dazu wurde nicht gefunden.',
    );
    expect(quittung()).toBe('');
  });

  it('verfällt er unter der offenen Akte, bleibt der Text und lässt sich als neue Meldung erfassen', async () => {
    const v = vorschlag(1, { sent_at: vor(715), received_at: vor(714) });
    stand.vorschlaege = [v];
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    stand.vorschlaege = [];
    const spaeter = Date.now() + 10 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(spaeter);
    await meldeLive();
    await waitForFuss('Als neue Meldung erfassen');
    const a = screen.getByRole('complementary');
    expect(a).toHaveTextContent('Funktext 1');
    expect(a).toHaveTextContent(
      'Abgelaufen. Ein Eingang verfällt nach 12 Stunden. Eine Meldung dazu wurde nicht gefunden.',
    );
    await druecke('Als neue Meldung erfassen');
    await akte('Nord-1');
    expect(rumpf('erfasse')).toEqual([
      expect.objectContaining({
        inhalt: 'Funktext 1',
        absender: 'Nord-1',
        ereigniszeit: v.sent_at,
      }),
    ]);
    expect(quittung()).toContain('Nr. 111 erfasst');
  });

  it('erfassen beide den verfallenen neu, entsteht nur eine Meldung', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    const [v] = stand.vorschlaege;
    stand.vorschlaege = [];
    await meldeLive();
    await waitForFuss('Als neue Meldung erfassen');
    // Der andere war schneller; hier steht davon noch nichts.
    uebernimmtAnders(v, { maschinen_herkunft: null });
    await druecke('Als neue Meldung erfassen');
    await waitForFuss('Nr. 111 öffnen');
    expect(rumpf('erfasse')).toEqual([]);
  });

  it('drücken beide im selben Augenblick, trägt die Meldung bei beiden dieselbe Kennung', async () => {
    const [v] = stand.vorschlaege;
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    stand.vorschlaege = [];
    await meldeLive();
    await druecke('Als neue Meldung erfassen');
    await akte('Nord-1');
    expect(rumpf('erfasse')[0].client_id).toBe(`eingang-1-${v.received_at.replace(/\D/g, '')}`);
  });

  it('ein zweiter Tipp trifft nicht die Taste, die an ihrer Stelle erscheint', async () => {
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    // Das Öffnen liegt lange zurück: Es sperrt nur der Wechsel.
    uhr.mockReturnValue(60_000);
    stand.vorschlaege = [];
    await meldeLive();
    await druecke('Als neue Meldung erfassen');
    expect(rumpf('erfasse')).toEqual([]);
    uhr.mockReturnValue(60_000 + UNGEWOEHNLICH_SPERRE_MS);
    await druecke('Als neue Meldung erfassen');
    await akte('Nord-1');
    expect(rumpf('erfasse')).toHaveLength(1);
  });

  it('ist nicht zu laden, was daraus wurde, rät sie nicht', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    stand.vorschlaege = [];
    stand.stoerung = { abgeschlossen: 500 };
    await meldeLive();
    await taste('Erneut laden');
    expect(screen.getByRole('complementary')).toHaveTextContent(
      'Nicht mehr offen. Ob eine Meldung daraus wurde, ist nicht geladen.',
    );
    stand.stoerung = {};
    await druecke('Erneut laden');
    await waitForFuss('Als neue Meldung erfassen');
  });

  it('sind nicht alle erledigten geladen, sagt sie nur, wo sie gesucht hat, und drängt nicht', async () => {
    renderSeite('meldungen?eingang=1');
    await waitForFuss(...OFFEN);
    // Ein anderer nahm ihn und hakte ihn ab, danach kamen hundert weitere.
    const daraus = uebernimmtAnders(stand.vorschlaege[0], erledigt('08:00'));
    const juengere = Array.from({ length: 100 }, (_, i) => meldung(200 + i, erledigt('11:00')));
    stand.meldungen = [...stand.meldungen, ...juengere];
    await meldeLive();
    await waitForFuss('Als neue Meldung erfassen');
    expect(hell()).toBeUndefined();
    const a = screen.getByRole('complementary');
    expect(a).toHaveTextContent(
      'Nicht mehr offen. Unter den offenen und den jüngsten 100 erledigten Meldungen wurde keine dazu gefunden.',
    );
    expect(a).not.toHaveTextContent(/Abgelaufen|verworfen/);
    expect(stand.meldungen).toContain(daraus);
  });
});

describe('Eine Flut', () => {
  const VIELE = Array.from({ length: 200 }, (_, i) => vorschlag(i + 1, { sent_at: vor(5) }));
  const zeilen = async () => (await gruppe()).querySelectorAll('.ll-zeilen-zeile');
  beforeEach(() => {
    stand.vorschlaege = VIELE;
  });

  it('lässt vor „Neu“ nur drei Zeilen stehen und nennt den Rest an einer Taste', async () => {
    renderSeite();
    expect(await zeilen()).toHaveLength(3);
    expect(within(await gruppe()).getByRole('heading')).toHaveTextContent('Nicht geprüft 200');
    const mehr = await taste('197 weitere zeigen');
    expect(mehr).toHaveAttribute('aria-expanded', 'false');
    expect(await taste('Alle 200 von „Brücke Nord“ verwerfen')).toBeInTheDocument();
  });

  it('aufgeklappt bleibt sie es, auch über Akte und Frage hinweg, und geht wieder zu', async () => {
    renderSeite();
    await druecke('197 weitere zeigen');
    expect(await zeilen()).toHaveLength(200);
    await userEvent.click(await zeile(/^.*Funktext 150/));
    await druecke('Schließen');
    expect(await zeilen()).toHaveLength(200);
    await druecke(/^neu/);
    await druecke(/^neu/);
    expect(await zeilen()).toHaveLength(200);
    await druecke('Nur drei zeigen');
    expect(await zeilen()).toHaveLength(3);
  });

  it('„Alle verwerfen“ nimmt auch die eingeklappten, genau so viele, wie sie nennt', async () => {
    stand.vorschlaege = VIELE.slice(0, 6);
    renderSeite();
    await druecke('Alle 6 von „Brücke Nord“ verwerfen');
    await druecke('Alle 6 von „Brücke Nord“ verwerfen');
    await waitFor(() => expect(stand.schritte).toHaveLength(6));
    await waitFor(() => expect(quittung()).toContain('6 Eingänge von „Brücke Nord“ verworfen'));
  });

  it('die Suche zeigt jeden Treffer', async () => {
    renderSeite();
    await gruppe();
    await userEvent.type(screen.getByRole('textbox', { name: /Suche/ }), 'funktext 19');
    // 19, 119 und 190 bis 199.
    await waitFor(async () => expect(await zeilen()).toHaveLength(12));
    expect(screen.queryByRole('button', { name: /weitere zeigen/ })).toBeNull();
  });

  it('einer aus dem Link steht da und nimmt nach dem Schließen den Fokus', async () => {
    renderSeite('meldungen?eingang=150');
    await akte('Knoten „Nord-150“');
    expect(await zeilen()).toHaveLength(4);
    expect(await zeile(/Funktext 150/)).toHaveAttribute('aria-current', 'true');
    expect(await taste('196 weitere zeigen')).toBeInTheDocument();
    await druecke('Schließen');
    await waitFor(async () => expect(await zeile(/Funktext 150/)).toHaveFocus());
  });

  it('sagt erst aufgeklappt, dass darüber hinaus noch mehr offen sind', async () => {
    stand.weitereVorschlaege = 40;
    renderSeite();
    const g = await gruppe();
    expect(within(g).getByRole('heading')).toHaveTextContent('Nicht geprüft 240');
    expect(g).not.toHaveTextContent('stehen hier, sobald');
    expect(await taste('Diese 200 von „Brücke Nord“ verwerfen')).toBeInTheDocument();
    await druecke('197 weitere zeigen');
    expect(g).toHaveTextContent('40 weitere stehen hier, sobald ältere geprüft sind.');
  });

  it('ein einzelner Rest steht in der Einzahl', async () => {
    stand.vorschlaege = VIELE.slice(0, 4);
    renderSeite();
    expect(await taste('1 weiteren zeigen')).toBeInTheDocument();
  });
});

describe('Alle eines Zugangs verwerfen', () => {
  beforeEach(() => {
    stand.vorschlaege = [
      vorschlag(1),
      vorschlag(2),
      vorschlag(3),
      vorschlag(4, { access: { id: 'zugang-2', name: 'Süd' } }),
    ];
  });

  it('fragt nach und verwirft nur diesen Zugang, einzeln', async () => {
    renderSeite();
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '3 Eingänge von „Brücke Nord“ verwerfen? Danach lassen sie sich nicht mehr übernehmen.',
    );
    expect(stand.schritte).toEqual([]);
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    await waitFor(() => expect(gruppen()[0]).toBe('Nicht geprüft 1: Knoten „Nord-4“'));
    expect([...stand.schritte].sort()).toEqual(['verwirf 1', 'verwirf 2', 'verwirf 3']);
    expect(quittung()).toContain('3 Eingänge von „Brücke Nord“ verworfen');
  });

  it('lässt stehen, was nach dem Fragen dazukam, und die Frage bleibt dieselbe', async () => {
    renderSeite();
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    stand.vorschlaege = [...stand.vorschlaege, vorschlag(5)];
    await meldeLive();
    await taste('2 weitere zeigen');
    expect(screen.getByRole('alert')).toHaveTextContent('3 Eingänge von „Brücke Nord“ verwerfen?');
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    await waitFor(() =>
      expect(gruppen()[0]).toBe('Nicht geprüft 2: Knoten „Nord-4“, Knoten „Nord-5“'),
    );
    expect(stand.schritte).not.toContain('verwirf 5');
  });

  it('nach „Behalten“ zählt die nächste Frage die neuen mit', async () => {
    renderSeite();
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    stand.vorschlaege = [...stand.vorschlaege, vorschlag(5)];
    await meldeLive();
    await druecke('Behalten');
    await druecke('Alle 4 von „Brücke Nord“ verwerfen');
    expect(await screen.findByRole('alert')).toHaveTextContent('4 Eingänge');
  });

  it('sagt, was ein anderer inzwischen schon behandelt hat', async () => {
    renderSeite();
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    uebernimmtAnders(stand.vorschlaege[1]);
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    await waitFor(() =>
      expect(quittung()).toContain(
        '2 Eingänge von „Brücke Nord“ verworfen, 1 war schon nicht mehr offen',
      ),
    );
    expect(stand.meldungen.some((m) => m.inhalt === 'Funktext 2')).toBe(true);
  });

  it('scheitert ein Teil, nennt sie, wie viele es sind, und die übrigen stehen noch da', async () => {
    server.use(
      http.post(`${API}/report-suggestions/2/discard`, () =>
        HttpResponse.json({ error: 'Störung am Server' }, { status: 500 }),
      ),
    );
    renderSeite();
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    await druecke('Alle 3 von „Brücke Nord“ verwerfen');
    expect(await screen.findByText(/1 von 3 nicht verworfen: Störung am Server/)).toBeVisible();
    expect(gruppen()[0]).toBe('Nicht geprüft 2: Knoten „Nord-2“, Knoten „Nord-4“');
  });

  it('sagt nicht „alle“, wenn mehr offen sind, als dastehen', async () => {
    stand.weitereVorschlaege = 12;
    renderSeite();
    expect(await taste('Diese 3 von „Brücke Nord“ verwerfen')).toBeInTheDocument();
  });
});

describe('Herkunft einer übernommenen Meldung', () => {
  it('steht im Verlauf: aus welcher Quelle, und dass sie nicht signiert war', async () => {
    uebernimmtAnders(stand.vorschlaege[0]);
    renderSeite('meldungen?meldung=11');
    expect(await screen.findByRole('list', { name: 'Verlauf' })).toHaveTextContent(
      'Übernommen aus Mesh, Knoten „Nord-1“, nicht signiert',
    );
  });
});
