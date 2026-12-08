import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import { erzeugeQueryClient } from '../api/queryClient';
import { einsatzKeys } from '../api/queryKeys';
import { EinsatzAnzeigeProvider } from '../anzeige/AnzeigeKonventionenContext';
import { setzeEtbOrdnung } from '../etb/ordnungStore';
import EtbDruckPage from './EtbDruckPage';
import { rechteFuer } from '../test/rechte';

/**
 * ETB-Druckansicht (LFH-22, design.md D5): die Zusicherungen einer Beweisunterlage —
 * Vollständigkeit, Ordnung nach Nummer, Nachträge, Berichtigungen in beiden Richtungen, Zeiten in
 * der Org-Zone — und dass ein unvollständiger Stand nicht druckbar ist.
 */

const EINSATZ = {
  id: 7,
  bezeichnung: 'Hochwasser Nord',
  einsatznummer_intern: 'E-2026-0007',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
};

function eintrag(lfd_nr: number, over: Record<string, unknown> = {}) {
  return {
    id: lfd_nr * 10,
    lfd_nr,
    typ: 'meldung',
    inhalt: `Inhalt ${lfd_nr}`,
    von: null,
    an: null,
    meldeweg: null,
    veranlassung: null,
    erfasser_id: 1,
    erfasser_name: 'Admin',
    ereigniszeit: '2026-09-25 06:00:00',
    received_at: '2026-09-25 06:00:10',
    erfasst_lokal_at: null,
    berichtigt_eintrag_id: null,
    folgeauftraege: [],
    anhaenge: [],
    ...over,
  };
}

/** Liste des Tagebuchs wie der Server: `typ` filtert, Cursor wird bedient. */
function tagebuch(alle: ReturnType<typeof eintrag>[]) {
  server.use(
    http.get('/api/incidents/7/etb', ({ request }) => {
      const url = new URL(request.url);
      const typ = url.searchParams.get('typ');
      const vor = Number(url.searchParams.get('before_lfd_nr') ?? Infinity);
      return HttpResponse.json(
        alle
          .filter((e) => (typ ? e.typ === typ : true) && e.lfd_nr < vor)
          .sort((a, b) => b.lfd_nr - a.lfd_nr),
      );
    }),
  );
}

/**
 * Anzeigezone der Tests: Asia/Tokyo, bewusst nicht die Gate-Zone. `check-all.sh` und die CI setzen
 * `TZ=Europe/Berlin`; mit Berlin als Org-Zone wäre jede Zeitaussage auch grün, wenn die Seite in
 * Maschinenzeit formatierte.
 */
const ZONE = 'Asia/Tokyo';

function rendere(suche = '', client = neuerQueryClient()) {
  server.use(
    http.get('/api/incidents/7', () => HttpResponse.json(EINSATZ)),
    http.get('/api/incidents/7/settings', () =>
      HttpResponse.json({ einsatz_id: 7, zeitzone: ZONE, org_defaults: { org_id: 1 } }),
    ),
    http.get('/api/incidents/7/units', () => HttpResponse.json([{ id: 3, name: '1. Zug' }])),
  );
  client.setQueryData(einsatzKeys.einstellungen(7), {
    einsatz_id: 7,
    zeitzone: ZONE,
    org_defaults: { org_id: 1 },
  });
  return renderMitProviders(
    <EinsatzAnzeigeProvider einsatzId={7}>
      <Routes>
        <Route path="/einsaetze/:id/etb/druck" element={<EtbDruckPage />} />
        <Route path="/einsaetze/:id/etb" element={<div>ETB-SEITE</div>} />
      </Routes>
    </EinsatzAnzeigeProvider>,
    { route: `/einsaetze/7/etb/druck${suche}`, client },
  );
}

/** Zeilen der Drucktabelle als Nummernfolge. */
function nummern(): number[] {
  return Array.from(document.querySelectorAll('[data-lfh="etb-druck-tabelle"] tbody tr')).map(
    (tr) => Number(tr.querySelector('td')!.textContent),
  );
}

function zeileNr(nr: number): HTMLElement {
  const tr = Array.from(
    document.querySelectorAll<HTMLElement>('[data-lfh="etb-druck-tabelle"] tbody tr'),
  ).find((z) => z.querySelector('td')!.textContent === String(nr));
  if (!tr) throw new Error(`keine Zeile Nr. ${nr}`);
  return tr;
}

async function fertig() {
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled(),
  );
}

describe('EtbDruckPage', () => {
  it('ordnet aufsteigend nach laufender Nummer, anders als die Zeitachse', async () => {
    server.use(
      http.get('/api/incidents/7/etb', () =>
        HttpResponse.json([eintrag(3), eintrag(1), eintrag(2)]),
      ),
    );
    rendere();
    await fertig();
    expect(nummern()).toEqual([1, 2, 3]);
  });

  it('trägt genau eine Druckwurzel mit dem am Bildschirm sichtbaren Druckkopf darin', async () => {
    tagebuch([eintrag(1), eintrag(2), eintrag(3)]);
    rendere();
    await fertig();
    const wurzeln = document.querySelectorAll<HTMLElement>('[data-lfh="druckwurzel"]');
    expect(wurzeln).toHaveLength(1);
    const kopf = wurzeln[0].querySelector<HTMLElement>('[data-lfh="druckkopf"]');
    expect(kopf).not.toBeNull();
    expect(kopf).not.toHaveClass('druckkopf--nur-druck');
    expect(wurzeln[0]).toContainElement(
      document.querySelector<HTMLElement>('[data-lfh="etb-druck-tabelle"]'),
    );
  });

  it('nennt im Kopf Zahl, Stand mit höchster Nummer und „vollständiges Tagebuch"', async () => {
    tagebuch([eintrag(1), eintrag(2), eintrag(3)]);
    // Vollständig nur mit eingeblendeten Systemeinträgen (kwc2yszv D6).
    rendere('?system=an');
    await fertig();
    const kopf = within(document.querySelector<HTMLElement>('[data-lfh="druckkopf"]')!);
    expect(kopf.getByText(/^3\sEinträge$/)).toBeInTheDocument();
    expect(kopf.getByText(/bis Nr\. 3$/)).toBeInTheDocument();
    expect(kopf.getByText('vollständiges Tagebuch')).toBeInTheDocument();
    expect(kopf.getByText('Hochwasser Nord (E-2026-0007)')).toBeInTheDocument();
  });

  it('nennt die Auswahl aus der Adresse im Kopf, mit Einheitenname statt Kennung', async () => {
    tagebuch([eintrag(1)]);
    rendere('?typ=meldung&einheit_id=3&system=aus');
    await fertig();
    const kopf = within(document.querySelector<HTMLElement>('[data-lfh="druckkopf"]')!);
    expect(
      await kopf.findByText('Typ: Meldung · betrifft 1. Zug · ohne Systemeinträge'),
    ).toBeInTheDocument();
  });

  it('ohne Merkmal druckt sie das vollständige Tagebuch (Spec `etb-druck`, „Ungefiltert“)', async () => {
    const abrufe: URLSearchParams[] = [];
    server.use(
      http.get('/api/incidents/7/etb', ({ request }) => {
        abrufe.push(new URL(request.url).searchParams);
        return HttpResponse.json([eintrag(1)]);
      }),
    );
    rendere();
    await fertig();
    expect(abrufe.length).toBeGreaterThan(0);
    expect(abrufe.every((p) => p.get('ohne_system') === null)).toBe(true);
    const kopf = within(document.querySelector<HTMLElement>('[data-lfh="druckkopf"]')!);
    expect(kopf.getByText('vollständiges Tagebuch')).toBeInTheDocument();
  });

  it('mit `system=aus` (Vorgabe der Seite) druckt sie ohne Systemeinträge und sagt es im Kopf (Review S7)', async () => {
    const abrufe: URLSearchParams[] = [];
    server.use(
      http.get('/api/incidents/7/etb', ({ request }) => {
        abrufe.push(new URL(request.url).searchParams);
        return HttpResponse.json([eintrag(1)]);
      }),
    );
    rendere('?system=aus');
    await fertig();
    expect(abrufe.length).toBeGreaterThan(0);
    expect(abrufe.every((p) => p.get('ohne_system') === 'true')).toBe(true);
    const kopf = within(document.querySelector<HTMLElement>('[data-lfh="druckkopf"]')!);
    expect(kopf.getByText('ohne Systemeinträge')).toBeInTheDocument();
  });

  it('setzt einen Nachtrag an seine Nummer, mit Ereigniszeit und „nachgetragen um"', async () => {
    tagebuch([
      eintrag(11),
      // 07:15Z = 16:15 in Tokio, erfasst 08:40Z = 17:40 (Berlin wäre 09:15/10:40).
      eintrag(12, { ereigniszeit: '2026-09-25 07:15:00', received_at: '2026-09-25 08:40:00' }),
      eintrag(13),
    ]);
    rendere();
    await fertig();
    expect(nummern()).toEqual([11, 12, 13]);
    const zeile = within(zeileNr(12));
    expect(zeile.getByText('251615sep26')).toBeInTheDocument();
    expect(zeile.getByText('nachgetragen um 1740')).toBeInTheDocument();
    // Gegenaussage: ein pünktlich erfasster Eintrag trägt keinen Nachtrag.
    expect(within(zeileNr(11)).queryByText(/nachgetragen/)).toBeNull();
  });

  it('zeigt Zeiten in der Org-Zone, nicht in UTC und nicht in Maschinenzeit', async () => {
    tagebuch([eintrag(1, { ereigniszeit: '2026-09-25 06:00:00' })]);
    rendere();
    await fertig();
    // 06:00Z = 15:00 in Tokio; UTC wäre 06:00, die Gate-Zone Berlin 08:00.
    expect(within(zeileNr(1)).getByText('251500sep26')).toBeInTheDocument();
  });

  /**
   * Ein unbekannter Typ in der Adresse fällt ganz weg — weder an den Server noch im Kopf. Auf
   * Seitenebene belegt; den Parser-Fall prüft `deeplinks.test.ts`.
   */
  it('verwirft einen unbekannten Typ aus der Adresse: kein `typ` am Server, „vollständiges Tagebuch" im Kopf', async () => {
    const typen: (string | null)[] = [];
    server.use(
      http.get('/api/incidents/7/etb', ({ request }) => {
        typen.push(new URL(request.url).searchParams.get('typ'));
        return HttpResponse.json([eintrag(1)]);
      }),
    );
    rendere('?typ=quatsch&system=an');
    await fertig();
    expect(typen.length).toBeGreaterThan(0);
    expect(
      typen.every((t) => t === null),
      `typ am Server: ${typen.join(',')}`,
    ).toBe(true);
    const kopf = within(document.querySelector<HTMLElement>('[data-lfh="druckkopf"]')!);
    expect(kopf.getByText('vollständiges Tagebuch')).toBeInTheDocument();
    expect(kopf.queryByText(/quatsch/)).toBeNull();
  });

  /**
   * Wer die Druckansicht innerhalb der Cache-Frist wieder öffnet, bekommt den aktuellen Stand.
   * Schnappschuss heißt: keine stille Ergänzung einer offenen Ansicht, nicht: alte Daten beim
   * Öffnen.
   *
   * Nicht mit `neuerQueryClient()`: dessen `gcTime: 0` räumt den Eintrag beim Verlassen weg, und
   * der Test wäre trivial grün.
   */
  it('lädt beim erneuten Öffnen neu, statt den Stand des letzten Besuchs zu zeigen', async () => {
    const alle = [eintrag(1), eintrag(2)];
    tagebuch(alle);
    const client = erzeugeQueryClient({
      queries: { retry: false },
      mutations: { retry: false },
    });
    const erster = rendere('', client);
    await fertig();
    expect(nummern()).toEqual([1, 2]);
    erster.unmount();

    alle.push(eintrag(3));
    rendere('', client);
    await waitFor(() => expect(nummern()).toEqual([1, 2, 3]));
    await fertig();
  });

  it('zeigt Berichtigungen in beiden Richtungen', async () => {
    tagebuch([eintrag(7), eintrag(20, { typ: 'berichtigung', berichtigt_eintrag_id: 70 })]);
    rendere();
    await fertig();
    expect(within(zeileNr(7)).getByText('berichtigt durch Nr. 20')).toBeInTheDocument();
    expect(within(zeileNr(20)).getByText('berichtigt Nr. 7')).toBeInTheDocument();
  });

  it('nennt „berichtigt durch" auch, wenn die Berichtigung nicht zur Auswahl gehört', async () => {
    tagebuch([eintrag(7), eintrag(20, { typ: 'berichtigung', berichtigt_eintrag_id: 70 })]);
    rendere('?typ=meldung');
    await fertig();
    expect(nummern()).toEqual([7]);
    expect(within(zeileNr(7)).getByText('berichtigt durch Nr. 20')).toBeInTheDocument();
  });

  it('sagt es in Worten, wenn der Grundeintrag einer Berichtigung außerhalb der Auswahl liegt', async () => {
    tagebuch([eintrag(7), eintrag(20, { typ: 'berichtigung', berichtigt_eintrag_id: 70 })]);
    rendere('?typ=berichtigung');
    await fertig();
    expect(nummern()).toEqual([20]);
    expect(
      within(zeileNr(20)).getByText('berichtigt einen Eintrag außerhalb dieser Auswahl'),
    ).toBeInTheDocument();
  });

  it('nennt die Anhänge eines Eintrags mit Name und Größe, als Text und nicht als Verweis', async () => {
    const anhang = (id: number, dateiname: string, groesse: number) => ({
      id,
      einsatz_id: 7,
      dateiname,
      mime: 'application/pdf',
      groesse,
      hochgeladen_von: 1,
      erstellt_at: '2026-09-25 06:00:20',
    });
    tagebuch([
      eintrag(1),
      eintrag(2, {
        anhaenge: [anhang(1, 'Lageskizze.pdf', 1536), anhang(2, 'IMG_0001.jpg', 2 * 1024 * 1024)],
      }),
      eintrag(3, { anhaenge: [anhang(3, 'Funkspruch.txt', 512)] }),
    ]);
    rendere();
    await fertig();
    const liste = within(zeileNr(2)).getByRole('list', { name: 'Anhänge zu Nr. 2' });
    expect(
      within(liste)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Lageskizze.pdf · 1,5 KB', 'IMG_0001.jpg · 2,0 MB']);
    expect(within(zeileNr(2)).getByText('Anhänge')).toBeInTheDocument();
    expect(within(zeileNr(3)).getByText('Anhang')).toBeInTheDocument();
    expect(within(zeileNr(3)).getByRole('listitem')).toHaveTextContent('Funkspruch.txt · 512 B');
    // Auf Papier führt ein Verweis nirgendwohin.
    expect(zeileNr(2).querySelector('a')).toBeNull();
    // Ein Eintrag ohne Anhänge nennt keine.
    expect(within(zeileNr(1)).queryByRole('list')).toBeNull();
    expect(within(zeileNr(1)).queryByText(/Anh(a|ä)ng/)).toBeNull();
  });

  it('sperrt Drucken, solange geladen wird, und nennt den Fortschritt', async () => {
    let freigeben!: () => void;
    const tor = new Promise<void>((r) => (freigeben = r));
    server.use(
      http.get('/api/incidents/7/etb', async () => {
        await tor;
        return HttpResponse.json([eintrag(1)]);
      }),
    );
    rendere();
    expect(await screen.findByText(/Einträge geladen/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Drucken / als PDF' })).toBeDisabled();
    freigeben();
    await fertig();
  });

  it('sperrt Drucken nach einem Fehler und bietet „Erneut laden" an', async () => {
    let scheitern = true;
    server.use(
      http.get('/api/incidents/7/etb', () =>
        scheitern
          ? HttpResponse.json({ error: 'Interner Serverfehler' }, { status: 500 })
          : HttpResponse.json([eintrag(1)]),
      ),
    );
    rendere();
    const erneut = await screen.findByRole('button', { name: 'Erneut laden' });
    expect(screen.getByRole('button', { name: 'Drucken / als PDF' })).toBeDisabled();
    expect(nummern()).toEqual([]);
    scheitern = false;
    await userEvent.click(erneut);
    await fertig();
    expect(nummern()).toEqual([1]);
  });

  it('trägt über den Spaltenköpfen eine Laufzeile mit Einsatz und Stand, die sich je Seite wiederholt (LLH-1837)', async () => {
    tagebuch([eintrag(1), eintrag(2), eintrag(3)]);
    rendere('?system=an');
    await fertig();
    const kopfzeilen = document.querySelectorAll<HTMLElement>(
      '[data-lfh="etb-druck-tabelle"] thead tr',
    );
    // Die Laufzeile gehört zum wiederholten Tabellenkopf, vor den Spaltenköpfen.
    expect(kopfzeilen).toHaveLength(2);
    const lauf = kopfzeilen[0].querySelector<HTMLElement>('[data-lfh="etb-druck-laufzeile"]');
    expect(lauf).not.toBeNull();
    expect(lauf!.textContent).toMatch(
      /^Einsatztagebuch · Hochwasser Nord \(E-2026-0007\) · Stand \S+ · bis Nr\. 3$/,
    );
    // Über alle Spalten, damit sie keine Spaltenbreite bestimmt.
    expect(lauf!.closest('th')).toHaveAttribute('colspan', '6');
    // Derselbe Stand wie im Druckkopf.
    const stand = within(document.querySelector<HTMLElement>('[data-lfh="druckkopf"]')!).getByText(
      /bis Nr\. 3$/,
    );
    expect(lauf!.textContent).toContain(`Stand ${stand.textContent}`);
  });

  it('verdichtet Systemeinträge zu einer Zeile an ihrer Nummer, ohne Lücke in der Folge (LLH-1837)', async () => {
    tagebuch([
      eintrag(86, { inhalt: 'Lage stabil', von: 'Florian 1' }),
      eintrag(87, { typ: 'system', inhalt: 'Einheit „RTW 1“ alarmiert', erfasser_name: 'Erika' }),
      eintrag(88, { typ: 'system', inhalt: 'Dokument abgelegt', erfasser_name: 'Erika' }),
      eintrag(89, { typ: 'anordnung', inhalt: 'Erkunden', an: 'ELW' }),
    ]);
    rendere('?system=an');
    await fertig();
    expect(nummern()).toEqual([86, 87, 88, 89]);
    for (const nr of [87, 88]) {
      const zeile = zeileNr(nr);
      expect(zeile).toHaveAttribute('data-lfh', 'etb-druck-system');
      const zellen = zeile.querySelectorAll('td');
      // Nr., Zeit und eine Zelle über Typ, Von/An, Inhalt und Erfasser.
      expect(zellen).toHaveLength(3);
      expect(zellen[2]).toHaveAttribute('colspan', '4');
      expect(zellen[2].textContent).toMatch(/^System · .+ · Erika$/);
      expect(within(zeile).getByText('251500sep26')).toBeInTheDocument();
    }
    expect(within(zeileNr(87)).getByText(/Einheit „RTW 1“ alarmiert/)).toBeInTheDocument();
    // Gewöhnliche Einträge bleiben in voller Form.
    for (const nr of [86, 89]) {
      expect(zeileNr(nr)).not.toHaveAttribute('data-lfh', 'etb-druck-system');
      expect(zeileNr(nr).querySelectorAll('td')).toHaveLength(6);
    }
  });

  it('behält an einem verdichteten Systemeintrag Nachtrag und Berichtigung (LLH-1837)', async () => {
    tagebuch([
      eintrag(5, {
        typ: 'system',
        inhalt: 'Status geändert',
        ereigniszeit: '2026-09-25 07:15:00',
        received_at: '2026-09-25 08:40:00',
      }),
      eintrag(6, { typ: 'berichtigung', berichtigt_eintrag_id: 50, inhalt: 'Korrektur' }),
    ]);
    rendere('?system=an');
    await fertig();
    const zeile = within(zeileNr(5));
    expect(zeile.getByText('nachgetragen um 1740')).toBeInTheDocument();
    expect(zeile.getByText('berichtigt durch Nr. 6')).toBeInTheDocument();
  });

  it('bleibt bei leerer Auswahl druckbar und sagt es', async () => {
    tagebuch([]);
    rendere('?q=nichts');
    await fertig();
    expect(screen.getByText('Keine Einträge in dieser Auswahl')).toBeInTheDocument();
    // Ohne Tabelle keine Laufzeile; Einsatz und Stand nennt der Druckkopf.
    expect(document.querySelector('[data-lfh="etb-druck-laufzeile"]')).toBeNull();
  });

  it('zeigt ohne Lesezugriff keine Einträge und bietet kein Drucken an', async () => {
    server.use(
      http.get('/api/incidents/7/etb', () =>
        HttpResponse.json({ error: 'Modul gesperrt' }, { status: 403 }),
      ),
    );
    rendere();
    expect(await screen.findByText(/Kein Zugriff auf das Einsatztagebuch/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Drucken / als PDF' })).toBeNull();
    expect(nummern()).toEqual([]);
  });
});

describe('EtbDruckPage — Ordnung der Zeitachse (LLH-2289)', () => {
  afterEach(() => {
    localStorage.clear();
    setzeEtbOrdnung('nr');
  });

  it('liest die Gerätewahl nicht: der Abruf trägt kein `ordnung`', async () => {
    setzeEtbOrdnung('zeit');
    const abfragen: string[] = [];
    server.use(
      http.get('/api/incidents/7/etb', ({ request }) => {
        abfragen.push(request.url);
        return HttpResponse.json([eintrag(2), eintrag(1)]);
      }),
    );
    rendere();
    await fertig();
    expect(nummern()).toEqual([1, 2]);
    expect(abfragen.length).toBeGreaterThan(0);
    for (const url of abfragen) expect(new URL(url).searchParams.has('ordnung')).toBe(false);
  });
});
