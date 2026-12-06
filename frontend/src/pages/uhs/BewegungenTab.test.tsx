import { describe, it, expect } from 'vitest';
import { delay, http, HttpResponse } from 'msw';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '../../test/server';
import { freigabenFixture } from '../../test/fixtures';
import { einsatzKeys } from '../../api/queryKeys';
import { renderMitProviders, sortTarget } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import type { UhsDetail } from '../../api/types';
import BewegungenTab from './BewegungenTab';
import { kopfFilterWaehlen } from '../../test/kopfFilter';

const uhs = {
  einsatz_id: 1,
  plaetze: [],
  belegungen: [
    {
      id: 1,
      person_id: 10,
      art: 'eintritt',
      platz_id: null,
      notiz: null,
      zeitpunkt_at: '2026-06-23 10:00:00',
    },
  ],
} as unknown as UhsDetail;

describe('BewegungenTab (LFH-25)', () => {
  it('verlinkt die Person der Belegung auf ihre Detailseite', async () => {
    server.use(
      http.get('/api/incidents/1/persons', () =>
        HttpResponse.json([{ id: 10, registrier_nr: 7, name: 'Müller' }]),
      ),
    );
    renderMitProviders(<BewegungenTab uhs={uhs} />, { route: '/einsaetze/1/unfallhilfsstellen/3' });
    const link = await screen.findByRole('link', { name: /Müller/ });
    expect(link).toHaveAttribute('href', '/einsaetze/1/personen/10');
  });

  it('zeigt #id ohne Link, wenn die Person nicht geladen ist (bewusster Fallback)', async () => {
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([])));
    renderMitProviders(<BewegungenTab uhs={uhs} />, { route: '/einsaetze/1/unfallhilfsstellen/3' });
    /**
     * Auf die Personenzelle verengt: über der Sicht steht eine Werkzeugzeile, ein dokumentweites
     * `queryByRole('link')` koppelte an alles, was dort landet.
     */
    const personZelle = await screen.findByText('#10');
    expect(personZelle.closest('a')).toBeNull();
    expect(screen.queryByRole('link', { name: /R-\d{3}/ })).not.toBeInTheDocument();
  });

  // LLH-2198: Ohne Recht am Modul Personen liefert der Server die Belegung ohne `person_id`.
  it('zeigt ohne person_id einen Strich statt einer Kennung', async () => {
    server.use(
      http.get('/api/incidents/1/persons', () =>
        HttpResponse.json({ error: 'x' }, { status: 403 }),
      ),
    );
    const ohnePerson = {
      ...uhs,
      belegungen: [{ id: 1, art: 'eintritt', platz_id: null, zeitpunkt_at: '2026-06-23 10:00:00' }],
    } as unknown as UhsDetail;
    renderMitProviders(<BewegungenTab uhs={ohnePerson} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });
    await screen.findByText(/jun26$/);
    expect(screen.queryByText(/#undefined/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /#/ })).not.toBeInTheDocument();
  });

  // LLH-2247: Ohne Freigabe Personen fragt der Verlauf `/persons` gar nicht erst ab (kein 403).
  it('fragt ohne Freigabe Personen keine Personen ab', async () => {
    const abrufe: string[] = [];
    server.use(
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ personen: { zugriff: false } })),
      ),
      http.get('/api/incidents/1/persons', () => {
        abrufe.push('persons');
        return HttpResponse.json([]);
      }),
    );
    const { client } = renderMitProviders(<BewegungenTab uhs={uhs} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.modulFreigaben(1))?.status).toBe('success'),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(abrufe).toEqual([]);
    // Ohne Personen bleibt die Kennung der bewusste Rückfall `#id`, ohne Link.
    expect((await screen.findByText('#10')).closest('a')).toBeNull();
  });

  // LLH-2247 (Review): Solange die Freigaben laden, wartet auch die Personenliste; die Sicht lädt,
  // statt Kennungen `#id` ohne Personen zu zeigen.
  it('zeigt den Ladezustand, solange die Freigaben noch laden', async () => {
    server.use(
      http.get('/api/incidents/1/module-access', async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    const { container } = renderMitProviders(<BewegungenTab uhs={uhs} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });
    await waitFor(() => expect(container.querySelector('.ant-spin-spinning')).not.toBeNull());
  });

  // Zeiten laufen Mono mit `tabular-nums`; umhüllt wird an der Aufrufstelle, weil `ZeitAnzeige` ein
  // Fragment rendert.
  it('setzt die Zeit in die Zahlenschrift', async () => {
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([])));
    renderMitProviders(<BewegungenTab uhs={uhs} />, { route: '/einsaetze/1/unfallhilfsstellen/3' });
    const zeit = await screen.findByText(/jun26$/);
    expect(zeit.style.fontFamily).toContain('JetBrains Mono');
    expect(zeit.style.fontVariantNumeric).toBe('tabular-nums');
  });

  it('nennt die Rücknahme eines Austritts „Austragen zurückgenommen“ (LLH-1924)', async () => {
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([])));
    const mitRuecknahme = {
      ...uhs,
      belegungen: [
        ...uhs.belegungen,
        {
          id: 2,
          person_id: 10,
          art: 'austritt',
          platz_id: null,
          notiz: null,
          zeitpunkt_at: '2026-06-23 10:05:00',
        },
        {
          id: 3,
          person_id: 10,
          art: 'eintritt',
          platz_id: null,
          notiz: null,
          zeitpunkt_at: '2026-06-23 10:06:00',
          ruecknahme_von: 2,
        },
      ],
    } as unknown as UhsDetail;
    renderMitProviders(<BewegungenTab uhs={mitRuecknahme} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });
    expect(await screen.findByText('Austragen zurückgenommen')).toBeInTheDocument();
    expect(screen.getAllByText('Eintritt')).toHaveLength(1);
  });
});

/**
 * Zweite Fixture, absichtlich verdreht (2, 3, 1). Das Backend liefert `ORDER BY zeitpunkt_at DESC,
 * id DESC`; mit absteigender Fixture wäre der Test mit und ohne `sortWert` grün.
 */
const uhsDreiZeilen = {
  einsatz_id: 1,
  plaetze: [],
  belegungen: [
    {
      id: 2,
      person_id: 11,
      art: 'wechsel',
      platz_id: null,
      notiz: null,
      zeitpunkt_at: '2026-06-23 09:00:00',
    },
    {
      id: 3,
      person_id: 12,
      art: 'austritt',
      platz_id: null,
      notiz: 'Transportziel Klinik',
      zeitpunkt_at: '2026-06-23 11:00:00',
    },
    {
      id: 1,
      person_id: 10,
      art: 'eintritt',
      platz_id: null,
      notiz: null,
      zeitpunkt_at: '2026-06-23 08:00:00',
    },
  ],
} as unknown as UhsDetail;

const DREI_PERSONEN = [
  { id: 10, registrier_nr: 7, name: 'Müller' },
  { id: 11, registrier_nr: 8, name: 'Schulz' },
  { id: 12, registrier_nr: 9, name: 'Weber' },
];

/** Rendert die Drei-Zeilen-Fixture und wartet, bis die Personen aufgelöst SIND. */
async function rendereDrei() {
  server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json(DREI_PERSONEN)));
  const gerendert = renderMitProviders(<BewegungenTab uhs={uhsDreiZeilen} />, {
    route: '/einsaetze/1/unfallhilfsstellen/3',
  });
  /**
   * Das Warten ist tragend: `suchText`/`render` liefern `#10`, solange die Personenabfrage läuft,
   * und `R-007 · Müller` erst danach.
   */
  await screen.findByRole('link', { name: /Müller/ });
  return gerendert;
}

/** Das Suchfeld der Werkzeugzeile — `aria-label` ist `Suche in <bezeichnung>`. */
function suchfeld(): HTMLElement {
  return screen.getByRole('searchbox', { name: 'Suche in Bewegungen' });
}

/** Die Zeilenmenge des Tabellenzweigs, in Anzeigereihenfolge. */
function zeilenSchluessel(container: HTMLElement): (string | null)[] {
  // `tr.ant-table-row`, nicht `tr`: `sticky` schiebt eine verborgene Messzeile ein.
  return [...container.querySelectorAll('tr.ant-table-row')].map((r) =>
    r.getAttribute('data-row-key'),
  );
}

describe('BewegungenTab · Datensicht (LFH-330)', () => {
  /**
   * Falle: `zufluss` bleibt `'sammelbanner'` — die Zeilenschleuse friert die Zeilen ein, sobald der
   * Fokus in der Sicht liegt. Wer ins Suchfeld tippt und danach `uhs.belegungen` austauscht, sieht
   * eingefrorene Zeilen.
   */
  it('unter md steht die Kartenform im Baum, nicht die Tabelle', async () => {
    // `setzeViewportBreite` vor dem Render: antds Beobachter liest `matches` nur beim Abonnieren.
    setzeViewportBreite(390);
    server.use(
      http.get('/api/incidents/1/persons', () =>
        HttpResponse.json([{ id: 10, registrier_nr: 7, name: 'Müller' }]),
      ),
    );
    renderMitProviders(<BewegungenTab uhs={uhs} />, { route: '/einsaetze/1/unfallhilfsstellen/3' });

    // Der Personen-Link muss in beiden Zweigen bleiben: „0 columnheader" allein erfüllte auch eine
    // leere Komponente.
    expect(await screen.findByRole('link', { name: /Müller/ })).toBeInTheDocument();
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('am Fükw-Schirm steht die Tabelle im Baum (Gegenprobe)', async () => {
    // 1024 = VIEWPORT_STANDARD, bewusst nicht gesetzt — das belegt den Default.
    server.use(
      http.get('/api/incidents/1/persons', () =>
        HttpResponse.json([{ id: 10, registrier_nr: 7, name: 'Müller' }]),
      ),
    );
    renderMitProviders(<BewegungenTab uhs={uhs} />, { route: '/einsaetze/1/unfallhilfsstellen/3' });

    expect(await screen.findByRole('link', { name: /Müller/ })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').length).toBeGreaterThanOrEqual(5);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('filtert die Bewegungsarten über den Spaltenkopf auf die ZEILENMENGE', async () => {
    const { container } = await rendereDrei();
    expect(zeilenSchluessel(container)).toHaveLength(3);

    // Der Filter sitzt im Spaltenkopf (LLH-1086), mit Zähler je Wert.
    await kopfFilterWaehlen('Art', [/^Austritt \(\d+\)$/]);

    /**
     * Gemessen wird nur die Zeilenmenge: `getByText('Austritt')` erfüllte schon das Etikett des
     * Filters, und ein `trifft: () => true` fiele nur über die Zeilen auf.
     */
    expect(zeilenSchluessel(container)).toEqual(['3']);
    expect(screen.getByRole('link', { name: /Weber/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Müller/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Schulz/ })).not.toBeInTheDocument();
  });

  it('zeigt die neueste Bewegung zuerst, auch wenn die Quelle unsortiert liefert', async () => {
    const { container } = await rendereDrei();
    // Die Fixture liefert 2, 3, 1 — die Reihenfolge kommt aus dem Primitiv, nicht vom Server.
    expect(zeilenSchluessel(container)).toEqual(['3', '2', '1']);
  });

  it('über die Zeitspalte lässt sich auf älteste zuerst drehen', async () => {
    const { container } = await rendereDrei();
    const kopf = sortTarget(screen.getByRole('columnheader', { name: /Zeit/ }));

    /**
     * Antds Zyklus ist auf → ab → keine, die Sicht startet auf ab. Der erste Klick landet also bei
     * „keine Sortierung", der Lieferreihenfolge (antd meldet dabei `columnKey: undefined`).
     */
    await userEvent.click(kopf);
    expect(zeilenSchluessel(container)).toEqual(['2', '3', '1']);

    await userEvent.click(kopf);
    expect(zeilenSchluessel(container)).toEqual(['1', '2', '3']);
  });

  it('sucht über die angezeigte Personenkennung', async () => {
    const { container } = await rendereDrei();
    await userEvent.type(suchfeld(), 'R-007');
    expect(zeilenSchluessel(container)).toEqual(['1']);
    expect(screen.getByRole('link', { name: /Müller/ })).toBeInTheDocument();
  });

  it('sucht NICHT in der Notiz — der Suchraum ist festgelegt, nicht zufällig', async () => {
    /**
     * Ohne diesen Test wäre eine „alles durchsuchen"-Fassung ebenso grün. Zeile 3 trägt `notiz:
     * 'Transportziel Klinik'`, ist über 'Klinik' aber nicht findbar.
     */
    const { container } = await rendereDrei();
    await userEvent.type(suchfeld(), 'Klinik');
    expect(zeilenSchluessel(container)).toHaveLength(0);
    // Die Suche leert die Sicht, nicht der Bestand: der Leerzustand nennt die Einschränkung (LFH-967).
    expect(screen.getByText('Keine Treffer für die gewählten Filter')).toBeInTheDocument();
    expect(screen.queryByText('Keine Bewegungen erfasst')).toBeNull();
  });

  it('findet eine nicht aufgelöste Person unter ihrem angezeigten #id', async () => {
    // Gesucht wird, was angezeigt wird: `render` und `suchText` teilen `personEtikett`.
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([])));
    const { container } = renderMitProviders(<BewegungenTab uhs={uhs} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });
    await screen.findByText('#10');

    await userEvent.type(suchfeld(), '#10');
    expect(zeilenSchluessel(container)).toEqual(['1']);

    await userEvent.clear(suchfeld());
    await userEvent.type(suchfeld(), 'R-007');
    expect(zeilenSchluessel(container)).toHaveLength(0);
  });

  it('trägt keinen Spaltenschalter — keine der fünf Spalten ist abwählbar', async () => {
    /**
     * Kein Spaltenschalter, wenn keine Spalte abwählbar ist — ohne `abBreite` wäre sein Zähler
     * immer 0, ein Bedienelement ohne Entscheidung.
     */
    await rendereDrei();
    expect(screen.queryByRole('button', { name: /Spalten/ })).not.toBeInTheDocument();
  });

  it('die Karte trägt alle fünf Spalten: Person als Titel, Art als Etikett, drei Felder', async () => {
    /**
     * Pin: keine der fünf Spalten verschwindet unter `md` (Titel, Statusetikett, drei
     * Sekundärfelder).
     */
    setzeViewportBreite(390);
    server.use(
      http.get('/api/incidents/1/persons', () =>
        HttpResponse.json([{ id: 10, registrier_nr: 7, name: 'Müller' }]),
      ),
    );
    const { container } = renderMitProviders(<BewegungenTab uhs={uhs} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });
    await screen.findByRole('link', { name: /Müller/ });

    // Zweiter Kanal zur Farbe: das Etikett trägt Text.
    expect(screen.getByText('Eintritt')).toBeInTheDocument();
    const felder = [...container.querySelectorAll('[data-lfh="datensicht-feld"]')].map(
      (f) => f.textContent,
    );
    expect(felder).toHaveLength(3);
    expect(felder[0]).toContain('Zeit');
    expect(felder[1]).toBe('PlatzInbox');
    expect(felder[2]).toBe('Notiz—');
  });

  it('die Werkzeugzeile steht auch ohne Daten im Baum', async () => {
    // Eine Zeile, die erst mit der ersten Bewegung erschiene, verschöbe Inhalt (CLS ≤ 0,1).
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([])));
    const uhsOhneBewegungen = { ...uhs, belegungen: [] } as unknown as UhsDetail;
    renderMitProviders(<BewegungenTab uhs={uhsOhneBewegungen} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });

    expect(suchfeld()).toBeInTheDocument();
    // Der Artfilter sitzt im Spaltenkopf (LLH-1086), der auch leer steht.
    expect(screen.getByRole('button', { name: 'Art filtern' })).toBeInTheDocument();
    expect(await screen.findByText('Keine Bewegungen erfasst')).toBeInTheDocument();
    expect(suchfeld()).toBeInTheDocument();
  });

  // LLH-2493 (Review): ohne Netz trägt der Stand des Geräts keine Notiz der Belegung.
  it('zeigt eine von der Platte genommene Notiz als „nicht geladen“, nicht als Strich', async () => {
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([])));
    const gekuerzt = {
      ...uhs,
      belegungen: [{ ...uhs.belegungen[0], nicht_geladen: ['notiz'] }],
    } as unknown as UhsDetail;
    renderMitProviders(<BewegungenTab uhs={gekuerzt} />, {
      route: '/einsaetze/1/unfallhilfsstellen/3',
    });
    expect(await screen.findByText('nicht geladen')).toBeInTheDocument();
  });
});
