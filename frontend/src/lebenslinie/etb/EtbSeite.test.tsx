import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { erzeugeQueryClient } from '../../api/queryClient';
import { einsatzKeys } from '../../api/queryKeys';
import { setzeEtbOrdnung } from '../../etb/ordnungStore';
import {
  abgelehntEntfernen,
  abgelehntLaden,
  queueAblehnen,
  queueEinreihen,
  queueLaden,
  queueLeerenFuerTests,
} from '../../offline/queue';
import { rollGedaechtnisRaeumen } from '../../routing/rollGedaechtnis';
import { etbFilterPfad, etbPfad } from '../../routing/deeplinks';
import { freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { eintrag, system } from './etbFixture';
import {
  legeHinterDenRand,
  offene,
  ort,
  renderSeite,
  resetStand,
  stand,
  texte,
} from './etbUmgebung';

const ziel = (pfad: string) => pfad.replace('/einsaetze/7/', '');
const zeile = (text: string) =>
  screen.getByText(text, { selector: '.ll-etb-text' }).closest('button')!;
const geladen = () => waitFor(() => expect(texte().length).toBeGreaterThan(0));
const suche = () => screen.getByRole('textbox', { name: 'Suche' });
const openFilter = async (user = userEvent.setup()) => {
  await user.click(screen.getByRole('button', { name: /^Filter(:|$)/ }));
  return user;
};

/** Hinter dem Horizont: ein Buch, länger als eine Seite der Liste. */
const langesBuch = (n: number) =>
  Array.from({ length: n }, (_, i) => eintrag(i + 1, { inhalt: `Nr ${i + 1}` }));

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  rollGedaechtnisRaeumen();
  await queueLeerenFuerTests();
  setzeEtbOrdnung('nr');
  setzeViewportBreite(390);
  resetStand();
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  window.scrollBy = vi.fn() as typeof window.scrollBy;
  Element.prototype.scrollIntoView = vi.fn();
});

describe('Tagebuch lesen', () => {
  it('zeigt das Älteste oben, das Jüngste unten, ohne Systemeinträge', async () => {
    renderSeite();
    await geladen();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ETB');
    expect(texte()).toEqual(['Pegel steigt', 'Deich sichern', 'Deich gesichert']);
    expect(screen.getByRole('heading', { name: 'Donnerstag, 1. Januar 2026' })).toBeInTheDocument();
  });

  it('öffnet einen Eintrag an seiner Stelle, höchstens einen zugleich', async () => {
    const user = userEvent.setup();
    renderSeite();
    await geladen();
    await user.click(zeile('Pegel steigt'));
    expect(screen.getByText(/^Eingetragen von Vitt/)).toBeInTheDocument();
    await user.click(zeile('Deich gesichert'));
    expect(offene()).toEqual(['Deich gesichert']);
    await user.click(zeile('Deich gesichert'));
    expect(offene()).toEqual([]);
  });

  it('klappt gebündelte Systemeinträge auf und zeigt jeden für sich', async () => {
    const user = userEvent.setup();
    stand.buch = [system(1), system(2), system(3), eintrag(4)];
    renderSeite('etb?system=an');
    await user.click(await screen.findByRole('button', { name: /3 Systemeinträge/ }));
    const text2 = screen.getByRole('button', { name: /Text 2/ });
    const gerollt = legeHinterDenRand(text2.closest('li')!);
    await user.click(text2);
    expect(screen.getAllByText(/^Eingetragen von Vitt/)).toHaveLength(1);
    expect(gerollt()).toBe(100);
  });

  it('ein offener Systemeintrag bleibt für sich, wenn ein dritter dazukommt', async () => {
    stand.buch = [eintrag(1), system(2), system(3)];
    stand.marke = { neue_anzahl: 0 };
    const { client } = renderSeite('etb?system=an');
    await geladen();
    await userEvent.click(zeile('Text 3'));
    const add = async (...nummern: number[]) => {
      stand.buch.push(...nummern.map((nr) => system(nr)));
      await act(() => client.invalidateQueries({ queryKey: einsatzKeys.etb(7) }));
    };
    await add(4);
    expect(await screen.findByRole('button', { name: '1 neuen zeigen' })).toBeInTheDocument();
    expect(offene()).toEqual(['Text 3']);
    expect(zeile('Text 3')).toHaveFocus();
    // Zugeklappt bleibt er die Zeile unter dem Fokus; was nach ihm kommt, darf bündeln.
    await userEvent.click(zeile('Text 3'));
    await add(5, 6);
    act(() => zeile('Text 3').blur());
    expect(await screen.findByRole('button', { name: /3 Systemeinträge/ })).toBeVisible();
    expect(texte()).toContain('Text 3');
  });

  it('ein offenes Bündel bleibt eins und offen, wenn es wächst', async () => {
    stand.buch = [eintrag(1), system(2), system(3), system(4)];
    stand.marke = { neue_anzahl: 0 };
    const { client } = renderSeite('etb?system=an');
    await userEvent.click(await screen.findByRole('button', { name: /3 Systemeinträge/ }));
    stand.buch.push(system(5));
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.etb(7) }));
    const buendel = await screen.findByRole('button', { name: /4 Systemeinträge/ });
    expect(buendel).toHaveAttribute('aria-expanded', 'true');
  });

  it('zeigt Vorgemerktes unten, ohne Nummer, auch unter einem Filter', async () => {
    await queueEinreihen(1, 7, {
      typ: 'meldung',
      inhalt: 'Noch nicht gesendet',
      client_id: 'x-1',
    });
    setzeOnline(false);
    renderSeite('etb?typ=anordnung');
    expect(await screen.findByRole('heading', { name: 'Vorgemerkt' })).toBeInTheDocument();
    expect(zeile('Noch nicht gesendet')).toHaveTextContent('vorgemerkt');
  });

  it('zeigt Abgelehntes mit seinem Grund, nach dem Vorgemerkten', async () => {
    await queueEinreihen(1, 7, { typ: 'meldung', inhalt: 'Zu früh', client_id: 'x-2' });
    const [eingereiht] = await queueLaden(1, 7);
    await queueAblehnen(1, eingereiht, 'Zeit liegt in der Zukunft');
    renderSeite();
    expect(await screen.findByText('abgelehnt: Zeit liegt in der Zukunft')).toBeInTheDocument();
    expect(texte().pop()).toBe('Zu früh');
  });

  it('hat nach Zurück denselben Eintrag offen', async () => {
    const user = userEvent.setup();
    renderSeite();
    await geladen();
    await user.click(zeile('Deich sichern'));
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    act(() => stand.geh(-1));
    await waitFor(() => expect(offene()).toEqual(['Deich sichern']));
  });

  it('auch nach Zurück auf der Seite selbst, und Vorwärts führt wieder hin', async () => {
    stand.marke = { neue_anzahl: 1, hoechste_lfd_nr: 4, gesichtet_lfd_nr: 3 };
    renderSeite('etb?typ=meldung');
    await geladen();
    await userEvent.click(zeile('Pegel steigt'));
    await userEvent.click(screen.getByRole('button', { name: 'Zur Stelle' }));
    await waitFor(() => expect(offene()).toEqual(['Deich sichern']));
    await waitFor(() => expect(ort()).toBe('etb'));
    act(() => stand.geh(-1));
    await waitFor(() => expect(offene()).toEqual(['Pegel steigt']));
    expect(ort()).toBe('etb?typ=meldung');
    act(() => stand.geh(1));
    await waitFor(() => expect(offene()).toEqual(['Deich sichern']));
    act(() => stand.geh(-1));
    await waitFor(() => expect(offene()).toEqual(['Pegel steigt']));
  });

  it('ein Filterwechsel lässt offen, was offen ist', async () => {
    renderSeite();
    await geladen();
    await userEvent.click(zeile('Pegel steigt'));
    await openFilter();
    await userEvent.click(screen.getByRole('radio', { name: /^Meldung/ }));
    await waitFor(() => expect(texte()).toEqual(['Pegel steigt', 'Deich gesichert']));
    expect(offene()).toEqual(['Pegel steigt']);
  });

  it('führt unter „Mehr“ zum Druck, mit dem Filter der Seite', async () => {
    const user = userEvent.setup();
    renderSeite('etb?typ=meldung');
    await geladen();
    await user.click(screen.getByRole('button', { name: 'Druckansicht' }));
    expect(ort()).toBe('etb/druck?typ=meldung&system=aus');
  });
});

describe('?neu=1', () => {
  it('öffnet „Eintragen“ einmal und räumt die Adresse, der Rest bleibt', async () => {
    renderSeite('etb?typ=meldung&neu=1');
    await waitFor(() => expect(stand.geoeffnet).toEqual([{}]));
    expect(ort()).toBe('etb?typ=meldung');
  });

  it('öffnet nach Filterwechsel, Weggehen und Zurück nicht noch einmal', async () => {
    renderSeite('etb?neu=1');
    await waitFor(() => expect(stand.geoeffnet).toHaveLength(1));
    await geladen();
    const user = await openFilter();
    await user.click(screen.getByRole('radio', { name: /^Anordnung/ }));
    await waitFor(() => expect(ort()).toContain('typ=anordnung'));
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    act(() => stand.geh(-1));
    await waitFor(() => expect(ort()).toContain('typ=anordnung'));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(stand.geoeffnet).toHaveLength(1);
  });

  it('öffnet auf derselben Seite bei jedem neuen Auftrag', async () => {
    renderSeite('etb?neu=1');
    await waitFor(() => expect(stand.geoeffnet).toHaveLength(1));
    act(() => stand.geh('/einsaetze/7/etb?neu=1'));
    await waitFor(() => expect(stand.geoeffnet).toHaveLength(2));
  });

  it('kommt das Recht später, geht der Auftrag nicht mit einem Filterwechsel verloren', async () => {
    let los!: () => void;
    const halt = new Promise<void>((r) => (los = r));
    server.use(
      http.get('/api/incidents/7/module-access', async () => {
        await halt;
        return HttpResponse.json(freigabenFixture({}));
      }),
    );
    renderSeite('etb?neu=1');
    await waitFor(() => expect(ort()).toBe('etb'));
    expect(stand.geoeffnet).toEqual([]);
    await geladen();
    const user = await openFilter();
    await user.click(screen.getByRole('radio', { name: /^Anordnung/ }));
    los();
    await waitFor(() => expect(stand.geoeffnet).toEqual([{}]));
  });

  it('wer nicht eintragen darf, bekommt nur die Seite', async () => {
    stand.hasEintragen = false;
    renderSeite('etb?neu=1');
    await geladen();
    await waitFor(() => expect(ort()).toBe('etb'));
    expect(stand.geoeffnet).toEqual([]);
  });
});

describe('Adressen', () => {
  it.each([
    [etbPfad(7), ['Pegel steigt', 'Deich sichern', 'Deich gesichert']],
    [etbPfad(7, { q: 'deich' }), ['Deich sichern', 'Deich gesichert']],
    [etbPfad(7, { typ: 'anordnung' }), ['Deich sichern']],
    [etbPfad(7, { typ: 'system' }), ['Text 1']],
    [etbPfad(7, { system: true }), ['Text 1', 'Pegel steigt', 'Deich sichern', 'Deich gesichert']],
    [etbPfad(7, { von: '2026-01-01 12:00:00' }), ['Später']],
    [
      etbPfad(7, { bis: '2026-01-01 12:00:00' }),
      ['Pegel steigt', 'Deich sichern', 'Deich gesichert'],
    ],
    [etbPfad(7, { einheit_id: 5 }), ['Später']],
    [etbFilterPfad(7, { q: 'deich', typ: 'meldung' }), ['Deich gesichert']],
  ])('%s', async (pfad, erwartet) => {
    if (pfad.includes('von=') || pfad.includes('einheit_id='))
      stand.buch.push(
        eintrag(5, {
          inhalt: 'Später',
          ereigniszeit: '2026-01-01 13:00:00',
          received_at: '2026-01-01 13:00:00',
          einheiten: [{ id: 5, name: 'THW' }],
        } as never),
      );
    renderSeite(ziel(pfad));
    await waitFor(() => expect(texte()).toEqual(erwartet));
    expect(ort()).toBe(ziel(pfad));
  });

  it('führt mit ?eintrag= hin, öffnet ihn und räumt die Adresse', async () => {
    renderSeite('etb?eintrag=2');
    await waitFor(() => expect(offene()).toEqual(['Pegel steigt']));
    await waitFor(() => expect(ort()).toBe('etb'));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'center' }),
    );
  });

  it('lädt so weit zurück, bis der gesuchte Eintrag dasteht', async () => {
    stand.buch = langesBuch(250);
    renderSeite('etb?eintrag=20');
    await waitFor(() => expect(offene()).toEqual(['Nr 20']), { timeout: 5000 });
  });

  it('sagt, dass der gesuchte Eintrag nicht zum Filter passt, zeigt ihn und bietet den Rückweg', async () => {
    const user = userEvent.setup();
    renderSeite('etb?typ=anordnung&eintrag=2');
    await waitFor(() => expect(offene()).toEqual(['Pegel steigt']));
    expect(screen.getByRole('status', { name: 'Quittung' })).toHaveTextContent(
      'Der Eintrag passt nicht zum Filter. Der Filter ist aufgehoben.',
    );
    await waitFor(() => expect(ort()).toBe('etb'));
    await user.click(screen.getByRole('button', { name: 'Filter wieder setzen' }));
    await waitFor(() => expect(texte()).toEqual(['Deich sichern']));
    expect(ort()).toBe('etb?typ=anordnung');
  });

  it('blendet für einen Systemeintrag die Systemeinträge ein und sagt es', async () => {
    renderSeite('etb?eintrag=1');
    await waitFor(() => expect(offene()).toEqual(['Text 1']));
    expect(screen.getByRole('status', { name: 'Quittung' })).toHaveTextContent(
      'Systemeinträge eingeblendet, um den Eintrag zu zeigen.',
    );
  });

  it('gibt bei einer Störung auf, ohne etwas über den Filter zu behaupten', async () => {
    stand.buch = langesBuch(150);
    renderSeite('etb?typ=meldung');
    await geladen();
    stand.stoerung.liste = 500;
    act(() => stand.geh('/einsaetze/7/etb?typ=meldung&eintrag=3'));
    await waitFor(() => expect(ort()).toBe('etb?typ=meldung'), { timeout: 5000 });
    expect(screen.getByRole('status', { name: 'Quittung' })).toHaveTextContent('');
  });
});

describe('?eintrag= ohne geladene Liste', () => {
  const quittung = () => screen.getByRole('status', { name: 'Quittung' });
  const OHNE_NETZ = 'Einträge auf diesem Gerät nicht geladen, ohne Netz.';

  it('bleibt ohne Netz stehen und wird erfüllt, sobald geladen ist', async () => {
    setzeOnline(false);
    renderSeite('etb?typ=anordnung&eintrag=3');
    await screen.findByText(OHNE_NETZ);
    expect(ort()).toBe('etb?typ=anordnung&eintrag=3');
    expect(quittung()).toHaveTextContent('');
    act(() => setzeOnline(true));
    await waitFor(() => expect(offene()).toEqual(['Deich sichern']));
    await waitFor(() => expect(ort()).toBe('etb?typ=anordnung'));
    expect(quittung()).toHaveTextContent('');
  });

  it.each(['nr', 'zeit'] as const)(
    'behauptet nach einer Störung nichts, „Erneut laden“ öffnet ihn: Ordnung %s',
    async (ordnung) => {
      setzeEtbOrdnung(ordnung);
      stand.stoerung.liste = 500;
      renderSeite('etb?typ=meldung&eintrag=2');
      await screen.findByText(/^Einträge nicht geladen: /);
      expect(ort()).toBe('etb?typ=meldung&eintrag=2');
      expect(quittung()).toHaveTextContent('');
      stand.stoerung = {};
      await userEvent.click(screen.getByRole('button', { name: 'Erneut laden' }));
      await waitFor(() => expect(offene()).toEqual(['Pegel steigt']));
      await waitFor(() => expect(ort()).toBe('etb?typ=meldung'));
      expect(quittung()).toHaveTextContent('');
    },
  );
});

describe('?eintrag= auf Neueres als die gehaltene Liste', () => {
  const quittung = () => screen.getByRole('status', { name: 'Quittung' });
  /** Hält wie im Betrieb: Was die Seite schon zeigte, steht beim nächsten Mal gleich da. */
  const haltender = (staleTime = 10_000) =>
    erzeugeQueryClient({ queries: { retry: false, gcTime: 300_000, staleTime } });
  const NEU = eintrag(5, { inhalt: 'Pumpe läuft' });
  /** Ungefiltert geladen, dann gefiltert; der Neue steht in der gehaltenen Liste noch nicht. */
  const openGefiltert = async (suffix: string, client = haltender()) => {
    renderSeite(`etb${suffix}`, { client });
    await geladen();
    act(() => stand.geh(`/einsaetze/7/etb?typ=anordnung${suffix.replace('?', '&')}`));
    await waitFor(() => expect(texte()).toEqual(['Deich sichern']));
    stand.buch.push(NEU);
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.etb(7) }));
    return client;
  };

  it.each(['', '?system=an'])(
    'wartet den laufenden Abruf ab und behauptet nichts: etb%s',
    async (suffix) => {
      await openGefiltert(suffix);
      let weiter = () => {};
      stand.halt = new Promise((r) => (weiter = r));
      act(() => stand.geh(`/einsaetze/7/etb${suffix || '?'}${suffix && '&'}eintrag=5`));
      await waitFor(() => expect(texte()).toContain('Deich gesichert'));
      expect(quittung()).toHaveTextContent('');
      weiter();
      await waitFor(() => expect(offene()).toEqual(['Pumpe läuft']));
      await waitFor(() => expect(ort()).toBe(`etb${suffix}`));
      expect(quittung()).toHaveTextContent('');
    },
  );

  it('fragt bei überholtem Stand einmal nach, dann gilt die Antwort', async () => {
    const client = haltender(0);
    renderSeite('etb?system=an', { client });
    await geladen();
    stand.abrufe = [];
    act(() => stand.geh('/einsaetze/7/etb?system=an&eintrag=99'));
    await waitFor(() =>
      expect(quittung()).toHaveTextContent('Diesen Eintrag gibt es in diesem Tagebuch nicht.'),
    );
    await waitFor(() => expect(ort()).toBe('etb?system=an'));
    expect(stand.abrufe).toHaveLength(1);
  });

  it('auch das erste Blatt eines noch leeren Buchs', async () => {
    stand.buch = [];
    const client = haltender(0);
    renderSeite('etb?system=an', { client });
    await screen.findByText(/^Noch kein Eintrag\./);
    stand.buch = [eintrag(1, { inhalt: 'Der erste' })];
    act(() => stand.geh('/einsaetze/7/etb?system=an&eintrag=1'));
    await waitFor(() => expect(offene()).toEqual(['Der erste']));
    expect(quittung()).toHaveTextContent('');
  });

  it('scheitert der Abruf, bleibt der Auftrag, bis wieder geladen ist', async () => {
    await openGefiltert('');
    stand.stoerung.liste = 500;
    stand.abrufe = [];
    act(() => stand.geh('/einsaetze/7/etb?eintrag=5'));
    const satz = await screen.findByText(/^Stand \d{4}$/);
    expect(ort()).toBe('etb?eintrag=5');
    expect(quittung()).toHaveTextContent('');
    stand.stoerung = {};
    await userEvent.click(
      within(satz.parentElement!).getByRole('button', { name: 'Erneut laden' }),
    );
    await waitFor(() => expect(offene()).toEqual(['Pumpe läuft']));
    expect(stand.abrufe).toHaveLength(2);
    expect(quittung()).toHaveTextContent('');
  });

  it('ohne Netz auch dann, wenn der Stand eben erst kam', async () => {
    renderSeite('etb', { client: haltender() });
    await geladen();
    stand.buch.push(NEU);
    act(() => setzeOnline(false));
    act(() => stand.geh('/einsaetze/7/etb?eintrag=5'));
    await waitFor(() => expect(ort()).toBe('etb?eintrag=5'));
    act(() => setzeOnline(true));
    await waitFor(() => expect(offene()).toEqual(['Pumpe läuft']));
    expect(quittung()).toHaveTextContent('');
  });

  it('ohne Netz ebenso, bis es wieder da ist', async () => {
    await openGefiltert('');
    act(() => setzeOnline(false));
    act(() => stand.geh('/einsaetze/7/etb?eintrag=5'));
    await screen.findByText(/^Stand \d{4}, ohne Netz$/);
    await waitFor(() => expect(texte()).toContain('Deich gesichert'));
    expect(ort()).toBe('etb?eintrag=5');
    expect(quittung()).toHaveTextContent('');
    act(() => setzeOnline(true));
    await waitFor(() => expect(offene()).toEqual(['Pumpe läuft']));
    expect(quittung()).toHaveTextContent('');
  });
});

describe('Suche und Filter', () => {
  it('sucht kurz nach dem Tippen, markiert den Fund und nennt die Zahl', async () => {
    const user = userEvent.setup();
    renderSeite();
    await geladen();
    await user.type(suche(), 'deich');
    await waitFor(() => expect(ort()).toBe('etb?q=deich'));
    await waitFor(() => expect(texte()).toEqual(['Deich sichern', 'Deich gesichert']));
    expect(document.querySelectorAll('[data-zeile] mark')).toHaveLength(2);
    expect(await screen.findByText(/^2 von 3/)).toBeInTheDocument();
    expect(suche()).toHaveValue('deich');
  });

  it('verliert beim Weitertippen nichts', async () => {
    const user = userEvent.setup();
    renderSeite();
    await geladen();
    await user.type(suche(), 'dei');
    await waitFor(() => expect(ort()).toBe('etb?q=dei'));
    await user.type(suche(), 'ch s');
    await waitFor(() => expect(ort()).toBe('etb?q=deich%20s'));
    expect(suche()).toHaveValue('deich s');
  });

  it('wählt eine Art mit zwei Griffen und schließt die Fläche', async () => {
    renderSeite();
    await geladen();
    const user = await openFilter();
    await user.click(await screen.findByRole('radio', { name: 'Anordnung' }));
    await waitFor(() => expect(texte()).toEqual(['Deich sichern']));
    expect(screen.queryByRole('radio', { name: 'Anordnung' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Filter$/ })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Filter aufheben' }));
    await waitFor(() => expect(ort()).toBe('etb'));
    expect(screen.getByRole('button', { name: /^Filter$/ })).toHaveFocus();
  });

  it('nennt je Art, wie viele es gibt, gezählt vom Server', async () => {
    renderSeite();
    await geladen();
    await openFilter();
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Meldung' })).toHaveTextContent('Meldung2'),
    );
    expect(screen.getByRole('radio', { name: 'Alle' })).toHaveTextContent('Alle3');
  });

  it('behält ein halb getipptes Wort, wenn eine Art gewählt wird', async () => {
    renderSeite();
    await geladen();
    const user = userEvent.setup();
    await user.type(suche(), 'deich');
    await openFilter(user);
    await user.click(screen.getByRole('radio', { name: 'Meldung' }));
    await waitFor(() => expect(ort()).toBe('etb?q=deich&typ=meldung'));
  });

  it('hebt mit dem Filter auch das Getippte auf', async () => {
    renderSeite('etb?q=deich');
    await waitFor(() => expect(texte()).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Filter aufheben' }));
    await waitFor(() => expect(texte()).toHaveLength(3));
    expect(suche()).toHaveValue('');
    expect(ort()).toBe('etb');
  });

  it('hebt den Filter mit Strg und Rücktaste in der Leiste auf, wie bisher', async () => {
    renderSeite('etb?q=deich&typ=anordnung');
    await waitFor(() => expect(texte()).toEqual(['Deich sichern']));
    await userEvent.type(suche(), '{Control>}{Backspace}{/Control}');
    await waitFor(() => expect(texte()).toHaveLength(3));
    expect(suche()).toHaveValue('');
    expect(ort()).toBe('etb');
  });

  it('blendet Systemeinträge ein', async () => {
    renderSeite();
    await geladen();
    const user = await openFilter();
    await user.click(screen.getByRole('checkbox', { name: 'Systemeinträge zeigen' }));
    await waitFor(() => expect(texte()).toContain('Text 1'));
    expect(ort()).toBe('etb?system=an');
  });

  it('grenzt den Zeitraum mit zwei getippten Zeiten ein und nennt Unlesbares', async () => {
    renderSeite();
    await geladen();
    const user = await openFilter();
    await user.click(screen.getByRole('radio', { name: 'Von, bis' }));
    await user.type(screen.getByRole('textbox', { name: 'Von' }), 'gestern irgendwann');
    await user.click(screen.getByRole('button', { name: 'Übernehmen' }));
    expect(screen.getByRole('textbox', { name: 'Von' })).toBeInvalid();
    await user.clear(screen.getByRole('textbox', { name: 'Von' }));
    await user.type(screen.getByRole('textbox', { name: 'Von' }), '010000jan26');
    await user.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(ort()).toMatch(/^etb\?von=/));
    expect(screen.queryByRole('textbox', { name: 'Von' })).toBeNull();
  });

  it('fragt nach Einheiten nur mit deren Freigabe', async () => {
    renderSeite();
    await geladen();
    const user = await openFilter();
    await user.click(await screen.findByRole('radio', { name: 'THW FGr W/P' }));
    await waitFor(() => expect(ort()).toBe('etb?einheit_id=5'));
  });

  it('bietet ohne Freigabe keine Einheiten an', async () => {
    stand.freigaben = { einheiten: { sichtbar: false, zugriff: false } };
    renderSeite();
    await geladen();
    await openFilter();
    expect(screen.queryByRole('radiogroup', { name: 'Einheit' })).toBeNull();
  });

  it('bietet die Einheiten von vor dem Entzug nicht weiter an', async () => {
    const { client } = renderSeite();
    await geladen();
    await openFilter();
    expect(await screen.findByRole('radio', { name: 'THW FGr W/P' })).toBeInTheDocument();
    stand.freigaben = { einheiten: { sichtbar: false, zugriff: false } };
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.modulFreigaben(7) }));
    await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Einheit' })).toBeNull());
  });

  it('nimmt dem Strom unter der offenen Fläche den Druck', async () => {
    renderSeite();
    await geladen();
    expect(zeile('Pegel steigt').closest('[inert]')).toBeNull();
    const user = await openFilter();
    expect(zeile('Pegel steigt').closest('[inert]')).not.toBeNull();
    await user.keyboard('{Escape}');
    expect(zeile('Pegel steigt').closest('[inert]')).toBeNull();
  });

  it('schließt die Fläche mit Esc und gibt den Fokus zurück', async () => {
    renderSeite();
    await geladen();
    const user = await openFilter();
    await user.click(screen.getByRole('radio', { name: 'Alle' }));
    await openFilter(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('radiogroup', { name: 'Art' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Filter$/ })).toHaveFocus();
  });

  it('zeigt am Rechner Art, Systemeinträge und Reihenfolge ohne Umweg', async () => {
    setzeViewportBreite(1440);
    renderSeite();
    await geladen();
    await userEvent.click(screen.getByRole('radio', { name: 'Anordnung' }));
    await waitFor(() => expect(ort()).toBe('etb?typ=anordnung'));
    expect(screen.getByRole('radio', { name: 'nach Zeit' })).toBeInTheDocument();
  });

  it.each([820, 1280, 1440])(
    'legt mit Handschuh bei %i px alles hinter „Filter“ und nennt, was gesetzt ist',
    async (breite) => {
      setzeViewportBreite(breite);
      localStorage.setItem('lifeline-hub.dichte', 'handschuh');
      renderSeite();
      await geladen();
      expect(screen.queryAllByRole('radiogroup')).toEqual([]);
      expect(screen.queryByRole('checkbox')).toBeNull();
      const user = await openFilter();
      for (const name of ['Art', 'Reihenfolge', 'Zeitraum'])
        expect(screen.getByRole('radiogroup', { name })).toBeInTheDocument();
      await user.click(screen.getByRole('radio', { name: 'Anordnung' }));
      await waitFor(() => expect(ort()).toBe('etb?typ=anordnung'));
      expect(screen.queryAllByRole('radiogroup')).toEqual([]);
      expect(await screen.findByText(/^1 von 3, Anordnung$/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Filter aufheben' })).toBeInTheDocument();
    },
  );

  it.each(['komfortabel', 'handschuh'])(
    'nennt am Tablet (%s) den Filter auch neben einem alten Stand ohne Umweg',
    async (dichte) => {
      setzeViewportBreite(820);
      localStorage.setItem('lifeline-hub.dichte', dichte);
      stand.einsatz = { ...stand.einsatz, status: 'abgeschlossen' };
      const { client } = renderSeite('etb?typ=meldung');
      await geladen();
      stand.stoerung.liste = 500;
      await act(() => client.refetchQueries({ queryKey: ['etb'] }));
      expect(await screen.findByRole('button', { name: 'Erneut laden' })).toBeInTheDocument();
      expect(screen.getByText(/^2 von 3, Meldung$/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Filter aufheben' })).toBeInTheDocument();
    },
  );

  it('steht quer am Handy im Kopf der Seite und hält ihn, solange die Fläche offen ist', async () => {
    setzeViewportBreite(844);
    renderSeite('etb?typ=meldung', { isQuer: true });
    await geladen();
    const kopf = within(screen.getByTestId('hinweis-ort'));
    expect(kopf.getByRole('textbox', { name: 'Suche' })).toBeInTheDocument();
    const filter = await kopf.findByRole('button', { name: 'Filter: 2 von 3' });
    expect(screen.getByTestId('kopf')).not.toHaveAttribute('data-haelt');
    await userEvent.click(filter);
    expect(screen.getByTestId('kopf')).toHaveAttribute('data-haelt');
    await userEvent.click(kopf.getByRole('button', { name: 'Filter aufheben' }));
    await waitFor(() => expect(ort()).toBe('etb'));
    expect(screen.getByTestId('kopf')).not.toHaveAttribute('data-haelt');
  });
});

describe('Reihenfolge', () => {
  beforeEach(() => {
    stand.buch.push(
      eintrag(5, {
        inhalt: 'Nachgetragen',
        ereigniszeit: '2026-01-01 10:00:00',
        received_at: '2026-01-01 12:00:00',
      }),
    );
  });

  it('ordnet nach Zeit, wie der Server es tut, und merkt es sich', async () => {
    const { unmount } = renderSeite();
    await geladen();
    expect(texte().pop()).toBe('Nachgetragen');
    const user = await openFilter();
    await user.click(screen.getByRole('radio', { name: 'nach Zeit' }));
    await waitFor(() => expect(texte()[0]).toBe('Nachgetragen'));
    unmount();
    renderSeite();
    await waitFor(() => expect(texte()[0]).toBe('Nachgetragen'));
  });

  it('sagt nach Zeit an jeder Zeile, was neu ist, statt einer Linie', async () => {
    setzeEtbOrdnung('zeit');
    stand.marke = {
      neue_anzahl: 1,
      hoechste_lfd_nr: 5,
      gesichtet_lfd_nr: 4,
      gesichtet_at: '2026-01-01 11:30:00',
    };
    renderSeite();
    await geladen();
    await waitFor(() => expect(zeile('Nachgetragen')).toHaveTextContent(/neu/));
    expect(zeile('Pegel steigt')).not.toHaveTextContent(/neu/);
    expect(document.querySelector('.ll-strom-neuseit')).toBeNull();
    expect(screen.getByText(/^Neu seit 011230, 1 Eintrag$/)).toBeInTheDocument();
  });

  it('bietet ohne Netz keine Reihenfolge an, die nie geladen war', async () => {
    renderSeite();
    await geladen();
    act(() => setzeOnline(false));
    await openFilter();
    expect(screen.getByRole('radio', { name: 'nach Zeit' })).toHaveAccessibleDescription(
      'ohne Netz nicht geladen',
    );
  });
});

describe('Lesemarke', () => {
  beforeEach(() => {
    stand.marke = {
      neue_anzahl: 1,
      hoechste_lfd_nr: 4,
      gesichtet_lfd_nr: 3,
      gesichtet_at: '2026-01-01 20:34:00',
    };
  });
  const linie = () => document.querySelector<HTMLElement>('.ll-strom-neuseit');

  it('kommt mit dem Strom: Käme sie danach, rückte alles, was schon dasteht', async () => {
    let release = () => {};
    stand.haltMarke = new Promise<void>((r) => (release = r));
    renderSeite();
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))));
    expect(texte()).toEqual([]);
    expect(screen.getByText('Einträge werden geladen')).toBeInTheDocument();
    await act(async () => release());
    await geladen();
    expect(linie()).not.toBeNull();
  });

  it('steht als Linie vor dem ersten Ungelesenen und rückt nur von Hand weiter', async () => {
    renderSeite();
    await waitFor(() => expect(linie()).not.toBeNull());
    expect(linie()).toHaveTextContent('Neu seit 012134, 1 Eintrag');
    expect(linie()!.nextElementSibling).toHaveTextContent('Deich gesichert');
    expect(stand.gemerkt).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Als gelesen merken' }));
    await waitFor(() => expect(linie()).toBeNull());
    expect(stand.gemerkt).toEqual([4]);
  });

  it('nennt den Grund, wenn das Merken scheitert, und bietet es weiter an', async () => {
    stand.stoerung.marke = 500;
    renderSeite();
    await userEvent.click(await screen.findByRole('button', { name: 'Als gelesen merken' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nicht gemerkt');
    expect(screen.getByRole('button', { name: 'Als gelesen merken' })).toBeInTheDocument();
  });

  it('steht unter einem Filter darüber und führt zur Stelle', async () => {
    renderSeite('etb?typ=meldung');
    await geladen();
    expect(await screen.findByText(/^Neu seit 012134, 1 Eintrag$/)).toBeInTheDocument();
    expect(linie()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Zur Stelle' }));
    await waitFor(() => expect(offene()).toEqual(['Deich sichern']));
  });

  describe('solange Neues unten wartet', () => {
    const merken = () => screen.queryByRole('button', { name: 'Als gelesen merken' });
    /** Jemand liest Nr. 2, da kommen zwei dazu. */
    const openMitWartenden = async (pfad: string) => {
      const { client } = renderSeite(pfad);
      await geladen();
      await userEvent.click(zeile('Pegel steigt'));
      stand.buch.push(eintrag(5), eintrag(6));
      stand.marke = { ...stand.marke, neue_anzahl: 3, hoechste_lfd_nr: 6 };
      await act(() => client.invalidateQueries({ queryKey: einsatzKeys.etb(7) }));
      await screen.findByText(/^Neu seit 012134, 3 Einträge$/);
      return screen.findByRole('button', { name: '2 neue zeigen' });
    };

    it('merkt nur, was dasteht; gezeigt ist der Rest noch neu', async () => {
      const zeigen = await openMitWartenden('etb');
      await userEvent.click(merken()!);
      await waitFor(() => expect(linie()).toBeNull());
      expect(stand.gemerkt).toEqual([4]);
      expect(merken()).toBeNull();
      await userEvent.click(zeigen);
      await waitFor(() => expect(linie()).toHaveTextContent('Neu seit 012134, 2 Einträge'));
      expect(linie()!.nextElementSibling).toHaveTextContent('Text 5');
      await userEvent.click(merken()!);
      await waitFor(() => expect(linie()).toBeNull());
      expect(stand.gemerkt).toEqual([4, 6]);
    });

    it('bietet es unter einem Filter nicht an, wenn nur noch Wartendes übrig ist', async () => {
      const zeigen = await openMitWartenden('etb?typ=meldung');
      await userEvent.click(merken()!);
      expect(await screen.findByText(/^Neu seit 012134, 2 Einträge$/)).toBeInTheDocument();
      expect(stand.gemerkt).toEqual([4]);
      expect(merken()).toBeNull();
      expect(screen.getByRole('button', { name: 'Zur Stelle' })).toBeInTheDocument();
      await userEvent.click(zeigen);
      await userEvent.click(await screen.findByRole('button', { name: 'Als gelesen merken' }));
      await waitFor(() => expect(screen.queryByText(/^Neu seit/)).toBeNull());
      expect(stand.gemerkt).toEqual([4, 6]);
    });

    it('wartet nach einem Filterwechsel nichts mehr, merkt es alles', async () => {
      await openMitWartenden('etb');
      act(() => stand.geh('/einsaetze/7/etb?typ=lage'));
      await screen.findByText('Kein Eintrag passt.');
      await userEvent.click(merken()!);
      await waitFor(() => expect(stand.gemerkt).toEqual([6]));
    });
  });

  it('steht darüber, wenn zwischen Marke und Fenster Einträge fehlen', async () => {
    stand.buch = langesBuch(150);
    stand.marke = { ...stand.marke, gesichtet_lfd_nr: 5, hoechste_lfd_nr: 150, neue_anzahl: 145 };
    renderSeite();
    await geladen();
    expect(await screen.findByText(/^Neu seit 012134, 145 Einträge$/)).toBeInTheDocument();
    expect(linie()).toBeNull();
  });
});

describe('Zustände', () => {
  it('lädt: Suche und Filter stehen schon da', async () => {
    let fertig!: () => void;
    stand.halt = new Promise((r) => (fertig = r));
    renderSeite();
    expect(await screen.findByText('Einträge werden geladen')).toBeInTheDocument();
    expect(suche()).toBeEnabled();
    expect(screen.queryByText(/Noch kein Eintrag/)).toBeNull();
    fertig();
    await geladen();
  });

  it('leer: sagt es, nennt den nächsten Schritt und die ausgeblendeten Systemeinträge', async () => {
    stand.buch = [system(1)];
    renderSeite();
    expect(await screen.findByText(/^Noch kein Eintrag\./)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Systemeinträge zeigen' }));
    await waitFor(() => expect(texte()).toEqual(['Text 1']));
  });

  it('leer, aber etwas vorgemerkt oder abgelehnt: behauptet nicht, es gebe keinen Eintrag', async () => {
    stand.buch = [];
    await queueEinreihen(1, 7, { typ: 'meldung', inhalt: 'Der erste', client_id: 'x-1' });
    const [erster] = await queueLaden(1, 7);
    await queueAblehnen(1, erster, 'Zu früh');
    renderSeite();
    await screen.findByText('Der erste');
    await waitFor(() => expect(screen.queryByText('Einträge werden geladen')).toBeNull());
    expect(screen.queryByText(/Noch kein Eintrag/)).toBeNull();
    const [abgelehnter] = await abgelehntLaden(1, 7);
    await act(async () => void (await abgelehntEntfernen(1, abgelehnter.id!)));
    expect(await screen.findByText(/^Noch kein Eintrag\./)).toBeInTheDocument();
  });

  it('kein Treffer: sagt es und hebt den Filter auf', async () => {
    renderSeite('etb?q=nirgends');
    expect(await screen.findByText('Kein Eintrag passt.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Filter aufheben' }));
    await geladen();
  });

  it('Fehler: Grund und „Erneut laden“, und danach steht das Buch da', async () => {
    stand.stoerung.liste = 500;
    renderSeite();
    expect(await screen.findByText(/Einträge nicht geladen/)).toHaveTextContent(
      'Störung am Server',
    );
    expect(screen.queryByText(/Noch kein Eintrag/)).toBeNull();
    stand.stoerung = {};
    await userEvent.click(screen.getByRole('button', { name: 'Erneut laden' }));
    await geladen();
  });

  it('ohne Netz, nie geladen: sagt genau das', async () => {
    setzeOnline(false);
    renderSeite();
    expect(
      await screen.findByText('Einträge auf diesem Gerät nicht geladen, ohne Netz.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Noch kein|Kein Eintrag/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Erneut laden' })).toBeNull();
  });

  it('ohne Netz: das Geladene bleibt stehen, mit seinem Stand', async () => {
    renderSeite();
    await geladen();
    act(() => setzeOnline(false));
    expect(await screen.findByText(/^Stand \d{4}, ohne Netz$/)).toBeInTheDocument();
    expect(texte()).toHaveLength(3);
  });

  it('ohne Netz und im Stand leer: behauptet nicht, es gebe nichts', async () => {
    stand.buch = [];
    renderSeite();
    await screen.findByText(/^Noch kein Eintrag\./);
    act(() => setzeOnline(false));
    expect(await screen.findByText(/^Im Stand von \S+ steht hier kein Eintrag\.$/)).toBeVisible();
    expect(screen.queryByText(/Noch kein Eintrag/)).toBeNull();
  });

  it('nicht mehr zu erreichen: Der Stand bleibt mit seiner Uhrzeit, „Erneut laden“ steht daneben', async () => {
    const { client } = renderSeite();
    await geladen();
    stand.stoerung.liste = 500;
    await act(() => client.refetchQueries({ queryKey: ['etb'] }));
    const satz = await screen.findByText(/^Stand \d{4}$/);
    expect(texte()).toHaveLength(3);
    stand.stoerung = {};
    await userEvent.click(
      within(satz.parentElement!).getByRole('button', { name: 'Erneut laden' }),
    );
    await waitFor(() => expect(satz).not.toBeInTheDocument());
  });

  it('ohne Freigabe: sagt es und zeigt auch keinen alten Stand', async () => {
    const { client } = renderSeite();
    await geladen();
    stand.stoerung.liste = 403;
    await act(() => client.refetchQueries({ queryKey: ['etb'] }));
    expect(
      await screen.findByText(/^Das Tagebuch ist für dieses Konto nicht freigegeben\./),
    ).toBeVisible();
    expect(texte()).toEqual([]);
  });

  it('abgeschlossen: sagt, warum hier nichts mehr dazukommt', async () => {
    stand.einsatz = { ...stand.einsatz, status: 'abgeschlossen' };
    renderSeite();
    await geladen();
    expect(await screen.findByText(/^Nur lesen: .*abgeschlossen/)).toBeInTheDocument();
  });

  it('ohne Recht einzutragen: sagt es', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: rechteFuer('beobachter') };
    renderSeite();
    await geladen();
    expect(await screen.findByText(/^Nur lesen: /)).toBeInTheDocument();
  });
});

describe('Nachträge vor der Lagebesprechung', () => {
  it('nennt, was erst danach eingetragen wurde, und zeigt es', async () => {
    stand.lb = { abgehalten_at: '2026-01-01 12:00:00', etb_eintrag_id: 4 };
    stand.buch.push(
      eintrag(5, { inhalt: 'Spät notiert', received_at: '2026-01-01 12:30:00' }),
      eintrag(6, {
        inhalt: 'Danach',
        ereigniszeit: '2026-01-01 12:40:00',
        received_at: '2026-01-01 12:40:00',
      }),
    );
    renderSeite(ziel(etbPfad(7, { von: '2026-01-01 12:00:00' })));
    await waitFor(() => expect(texte()).toEqual(['Danach']));
    const satz = await screen.findByText(/^1 Nachtrag vor 011300 eingetragen$/);
    await userEvent.click(within(satz.parentElement!).getByRole('button', { name: 'Zeigen' }));
    await waitFor(() => expect(texte()).toContain('Spät notiert'));
  });

  it.each([
    [390, 'hand', 2],
    [390, 'handschuh', 1],
    [1280, 'handschuh', 1],
  ])(
    '%i px, %s: höchstens %i Hinweise über dem Strom, der Rest in der Fläche',
    async (breite, hand, n) => {
      setzeViewportBreite(breite);
      localStorage.setItem('lifeline-hub.dichte', hand === 'hand' ? 'komfortabel' : 'handschuh');
      stand.lb = { abgehalten_at: '2026-01-01 12:00:00', etb_eintrag_id: 4 };
      stand.marke = {
        neue_anzahl: 1,
        hoechste_lfd_nr: 5,
        gesichtet_lfd_nr: 4,
        gesichtet_at: '2026-01-01 12:00:00',
      };
      const nach = '2026-01-01 12:40:00';
      stand.buch.push(
        eintrag(5, { inhalt: 'Spät notiert', received_at: '2026-01-01 12:30:00' }),
        eintrag(6, { inhalt: 'Danach', ereigniszeit: nach, received_at: nach }),
      );
      renderSeite(ziel(etbPfad(7, { von: '2026-01-01 12:00:00' })));
      await geladen();
      const hinweise = () => document.querySelectorAll('.ll-etb-hinweis');
      await waitFor(() => expect(hinweise()).toHaveLength(n));
      expect(screen.getByRole('button', { name: 'Filter aufheben' })).toBeInTheDocument();
      await openFilter();
      await waitFor(() => expect(hinweise()).toHaveLength(3));
    },
  );
});
