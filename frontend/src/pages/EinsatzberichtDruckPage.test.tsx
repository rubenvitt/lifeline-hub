import { delay, http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import { Route, Routes, useLocation } from 'react-router';
import { meHandler, server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import { einsatzKeys } from '../api/queryKeys';
import { EinsatzAnzeigeProvider } from '../anzeige/AnzeigeKonventionenContext';
import { benutzerFixture, freigabenFixture } from '../test/fixtures';
import type { EinsatzberichtRoh } from '../druck/einsatzbericht/abruf';
import type { LageberichtQuelle } from '../druck/einsatzbericht/verdichtung';
import { BETROFFENEN_MERKMALE, rohBericht } from '../druck/einsatzbericht/testdaten';
import EinsatzberichtDruckPage from './EinsatzberichtDruckPage';

/**
 * Einsatzbericht (LFH-726): die Druckansicht zeigt den Bericht vollständig oder gar nicht, nennt
 * fehlende Rechte, kennzeichnet den laufenden Einsatz als vorläufig und lässt keinen Namen
 * Betroffener auf das Blatt.
 */

// Stand des Schnappschusses wie in den Testdaten (`rohBericht`): Der Kräfteverlauf (LLH-2546)
// reicht bei laufendem Einsatz bis zum Stand und schriebe sonst je Stunde seit März eine Zeile.
vi.mock('../offline/serveruhr', async (orig) => ({
  ...(await orig<typeof import('../offline/serveruhr')>()),
  serverJetzt: () => dayjs('2026-03-29T02:00:00.000Z'),
}));

const E = 5;
const kraft = benutzerFixture({ system_rolle: 'keiner', org_rolle: 'keine' });

function wert<T>(roh: EinsatzberichtRoh, k: keyof EinsatzberichtRoh['quellen']): T {
  const q = roh.quellen[k];
  if (q.zustand !== 'daten') throw new Error(`Testdaten ${k}`);
  return q.daten as T;
}

/** Bedient jede Quelle aus den Testdaten; zählt die Aufrufe je Pfad. */
function quellen(roh: EinsatzberichtRoh = rohBericht()) {
  const aufrufe = new Map<string, number>();
  const zaehle = (pfad: string) => aufrufe.set(pfad, (aufrufe.get(pfad) ?? 0) + 1);
  const json = (pfad: string, k: keyof EinsatzberichtRoh['quellen']) =>
    http.get(`/api/incidents/${E}${pfad}`, () => {
      zaehle(pfad);
      return HttpResponse.json(wert(roh, k));
    });
  // Beendete Kräfte liegen unter demselben Pfad mit Abfrageparameter (LLH-1079); msw trifft nur
  // den Pfad, der Handler unterscheidet selbst.
  const mitBeendeten = (
    pfad: string,
    k: keyof EinsatzberichtRoh['quellen'],
    param: string,
    kBeendet: keyof EinsatzberichtRoh['quellen'],
  ) =>
    http.get(`/api/incidents/${E}${pfad}`, ({ request }) => {
      const beendet = new URL(request.url).searchParams.has(param);
      zaehle(beendet ? `${pfad}?${param}=1` : pfad);
      return HttpResponse.json(wert(roh, beendet ? kBeendet : k));
    });
  const etb = wert<{ eintraege: unknown[] }>(roh, 'etbEntscheidungen');
  server.use(
    meHandler(kraft),
    json('', 'einsatz'),
    json('/command-post', 'fuehrungsstelle'),
    json('/members', 'mitglieder'),
    json('/briefings', 'lagebesprechungen'),
    mitBeendeten('/units', 'einheiten', 'aufgeloeste', 'einheitenAufgeloest'),
    json('/units/timeline', 'einheitenPerioden'),
    mitBeendeten('/personnel', 'personal', 'entlassene', 'personalEntlassen'),
    json('/personnel/timeline', 'personalPerioden'),
    json('/vehicles', 'fahrzeuge'),
    // LFH-931: die Liste trägt nur Köpfe, den Text des letzten freigegebenen Berichts das Detail.
    http.get(`/api/incidents/${E}/situation-reports`, () => {
      zaehle('/lageberichte');
      return HttpResponse.json(wert<LageberichtQuelle>(roh, 'lageberichte').liste);
    }),
    http.get(`/api/incidents/${E}/situation-reports/:lid`, () => {
      zaehle('/lageberichte/:lid');
      return HttpResponse.json(wert<LageberichtQuelle>(roh, 'lageberichte').letzter);
    }),
    json('/persons', 'personen'),
    json('/persons/whereabouts-details', 'personenVerbleibAngaben'),
    mitBeendeten('/material', 'material', 'entlassene', 'materialEntlassen'),
    json('/damages', 'schaeden'),
    json('/evacuation', 'evakuierung'),
    json('/care', 'betreuung'),
    json('/catering', 'verpflegung'),
    json('/etb/counts', 'etbZaehler'),
    http.get(`/api/incidents/${E}/etb`, ({ request }) => {
      zaehle('/etb');
      const typ = new URL(request.url).searchParams.get('typ');
      return HttpResponse.json(typ === 'entscheidung' ? etb.eintraege : []);
    }),
    http.get(`/api/incidents/${E}/module-access`, () => HttpResponse.json(freigabenFixture())),
  );
  return aufrufe;
}

/** Modulfreigaben, wie der Server sie für den Benutzer ausrechnet (LFH-669). */
function freigaben(abweichend: Parameters<typeof freigabenFixture>[0]) {
  server.use(
    http.get(`/api/incidents/${E}/module-access`, () =>
      HttpResponse.json(freigabenFixture(abweichend)),
    ),
  );
}

/** Zeigt die aktuelle Adresse, damit ein Test die Auswahl in der Query lesen kann. */
function Adresse() {
  const { search } = useLocation();
  return <output data-testid="adresse">{search}</output>;
}

function rendere(query = '', { gcTime }: { gcTime?: number } = {}) {
  const client = neuerQueryClient();
  // Die Testvorgabe `gcTime: 0` verdeckte, ob die Seite einen alten Schnappschuss behält.
  if (gcTime != null) client.setDefaultOptions({ queries: { retry: false, gcTime } });
  client.setQueryData(einsatzKeys.einstellungen(E), {
    einsatz_id: E,
    zeitzone: 'Europe/Berlin',
    org_defaults: { org_id: 1 },
  });
  return renderMitProviders(
    <EinsatzAnzeigeProvider einsatzId={E}>
      <Routes>
        <Route
          path="/einsaetze/:id/einsatzdaten/bericht"
          element={
            <>
              <EinsatzberichtDruckPage />
              <Adresse />
            </>
          }
        />
      </Routes>
    </EinsatzAnzeigeProvider>,
    { route: `/einsaetze/${E}/einsatzdaten/bericht${query}`, client },
  );
}

const druckKnopf = () => screen.queryByRole('button', { name: 'Drucken / als PDF' });

async function fertig() {
  await waitFor(() => expect(druckKnopf()).toBeEnabled());
}

describe('EinsatzberichtDruckPage', () => {
  it('zeigt die neun Blöcke in einer Druckwurzel, laufender Einsatz vorläufig', async () => {
    quellen();
    rendere();
    await fertig();
    const wurzeln = document.querySelectorAll('[data-lfh="druckwurzel"]');
    expect(wurzeln).toHaveLength(1);
    const titel = within(wurzeln[0] as HTMLElement)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(titel).toEqual([
      'Stammdaten',
      'Zeiten',
      'Führung',
      'Kräfte',
      'Kräfteverlauf',
      'Lage',
      'Bilanz',
      'Hilfeleistungen',
      'ETB-Auszug',
    ]);
    const kopf = document.querySelector('[data-lfh="druckkopf"]') as HTMLElement;
    expect(within(kopf).getByRole('heading', { level: 2 })).toHaveTextContent('Einsatzbericht');
    expect(kopf).toHaveTextContent('Vorläufig – Einsatz läuft');
    expect(kopf).toHaveTextContent('Stand');
    // Bilanz-Wasserfälle (LLH-2361): Betroffene im Block „Bilanz“, Personen im Block „Kräfte“.
    expect(
      [...document.querySelectorAll('[data-lfh="bericht-bilanz-bild"] svg[role="img"]')].map(
        (b) => b.getAttribute('aria-label')?.split(':')[0],
      ),
    ).toEqual(['Kräfte', 'Betroffene']);
    // Kräfteverlauf (LLH-2546): ein Bild, Zug 1 kommt in der Tabelle.
    const verlauf = document.querySelector(
      '[data-lfh="einsatzbericht-block-kraefteverlauf"]',
    ) as HTMLElement;
    expect(verlauf.querySelectorAll('svg[data-lfh="bericht-kraefteverlauf-bild"]')).toHaveLength(1);
    expect(within(verlauf).getByRole('cell', { name: 'Zug 1' })).toBeInTheDocument();
  });

  it('lässt keinen Namen, kein Geburtsdatum und keine Registriernummer Betroffener auf das Blatt', async () => {
    quellen();
    rendere();
    await fertig();
    const text = document.body.textContent ?? '';
    for (const merkmal of BETROFFENEN_MERKMALE) expect(text).not.toContain(merkmal);
  });

  it('abgeschlossener Einsatz trägt keinen Vorläufig-Vermerk', async () => {
    const roh = rohBericht();
    const einsatz = wert<object>(roh, 'einsatz');
    quellen(
      rohBericht({
        einsatz: {
          zustand: 'daten',
          daten: { ...einsatz, status: 'abgeschlossen', abgeschlossen_at: '2026-03-29T01:10:00' },
        } as never,
      }),
    );
    rendere();
    await fertig();
    expect(document.querySelector('[data-lfh="druckkopf"]')).not.toHaveTextContent('Vorläufig');
  });

  it('Rollensperre: nennt die fehlenden Module, ruft sie nicht ab und bietet kein Drucken an', async () => {
    const aufrufe = quellen();
    freigaben({ personen: { zugriff: false } });
    rendere();
    expect(await screen.findByText('Kein Zugriff: Betroffene')).toBeInTheDocument();
    expect(druckKnopf()).not.toBeInTheDocument();
    expect(aufrufe.get('/persons')).toBeUndefined();
    expect(document.querySelector('[data-lfh="druckwurzel"]')).toBeNull();
  });

  it('im Einsatz ausgeblendete Betreuung: druckbar, Vermerk, kein Abruf', async () => {
    const aufrufe = quellen();
    freigaben({ betreuung: { sichtbar: false } });
    rendere();
    await fertig();
    const bilanz = document.querySelector(
      '[data-lfh="einsatzbericht-block-bilanz"]',
    ) as HTMLElement;
    expect(within(bilanz).getAllByText('In diesem Einsatz nicht genutzt')).toHaveLength(1);
    expect(aufrufe.get('/care')).toBeUndefined();
    // Ausgeblendet ist nicht gesperrt: die Leiste trägt keinen Zusatz „kein Zugriff“.
    expect(
      within(screen.getByRole('region', { name: 'Blöcke' })).queryByText(/kein Zugriff/),
    ).toBeNull();
  });

  it('ein gescheiterter Abruf sperrt das Drucken und bietet einen neuen Versuch an', async () => {
    quellen();
    let versuche = 0;
    server.use(
      http.get(`/api/incidents/${E}/situation-reports`, () => {
        versuche += 1;
        return versuche === 1
          ? HttpResponse.json({ error: 'kaputt' }, { status: 500 })
          : HttpResponse.json([]);
      }),
    );
    rendere();
    expect(
      await screen.findByText('Der Einsatzbericht konnte nicht vollständig geladen werden'),
    ).toBeInTheDocument();
    expect(druckKnopf()).toBeDisabled();
    expect(document.querySelector('[data-lfh="druckwurzel"]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut laden' }));
    await fertig();
  });

  it('ein 403 trotz Freigabe: kein Zugriff, kein Drucken', async () => {
    quellen();
    server.use(
      http.get(`/api/incidents/${E}/damages`, () =>
        HttpResponse.json({ error: 'verboten' }, { status: 403 }),
      ),
    );
    rendere();
    expect(await screen.findByText('Kein Zugriff auf den Einsatzbericht')).toBeInTheDocument();
    expect(screen.getByText('Gesperrt: Schäden')).toBeInTheDocument();
    expect(druckKnopf()).not.toBeInTheDocument();
  });

  it('abgelaufene Aufbewahrungsfrist: der Server sperrt schon den Einsatz, Sackgasse ohne Neuversuch', async () => {
    quellen();
    // So antwortet der Server nach Ablauf der Frist (`berechtigung.rs`, `darf_lesen`).
    server.use(
      http.get(`/api/incidents/${E}`, () =>
        HttpResponse.json({ error: 'verboten' }, { status: 403 }),
      ),
    );
    rendere();
    expect(
      await screen.findByText('Kein Zugriff oder Aufbewahrungsfrist abgelaufen'),
    ).toBeInTheDocument();
    expect(druckKnopf()).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });

  it('ist ein Schnappschuss: Live-Änderungen ändern ihn nicht, „Neu laden“ holt den neuen Stand', async () => {
    quellen();
    const { client } = rendere();
    await fertig();
    const gesamt = () => {
      const block = document.querySelector('[data-lfh="einsatzbericht-block-etb"]') as HTMLElement;
      return within(block).getByText('Gesamt').nextElementSibling?.textContent;
    };
    const kopf = () => document.querySelector('[data-lfh="druckkopf"]') as HTMLElement;
    expect(gesamt()).toBe('3');
    expect(kopf()).toHaveTextContent('Großbrand Halle 3');

    // Der Server hat Neues; die Live-Ereignisse invalidieren Einsatzkopf und ETB.
    const roh = rohBericht();
    server.use(
      http.get(`/api/incidents/${E}`, () =>
        HttpResponse.json({ ...wert<object>(roh, 'einsatz'), bezeichnung: 'Umbenannt' }),
      ),
      http.get(`/api/incidents/${E}/etb/counts`, () =>
        HttpResponse.json({
          gesamt: 4,
          je_typ: {
            meldung: 3,
            anordnung: 0,
            entscheidung: 1,
            lage: 0,
            berichtigung: 0,
            system: 0,
          },
        }),
      ),
    );
    await client.invalidateQueries({ queryKey: einsatzKeys.einsatz(E) });
    await client.invalidateQueries({ queryKey: einsatzKeys.etbZaehler(E, {}) });
    await waitFor(() => expect(screen.getByText('Umbenannt')).toBeInTheDocument());
    expect(gesamt()).toBe('3');
    expect(kopf()).toHaveTextContent('Großbrand Halle 3');

    await userEvent.click(screen.getByRole('button', { name: 'Neu laden' }));
    await waitFor(() => expect(gesamt()).toBe('4'));
    expect(kopf()).toHaveTextContent('Umbenannt');
  });

  it('sperrt das Drucken, solange geladen wird', async () => {
    quellen();
    server.use(
      http.get(`/api/incidents/${E}/catering`, async () => {
        await delay(200);
        return HttpResponse.json({
          zeitfenster: [],
          stellen: [],
          empfaenger: { einheiten: [], abschnitte: [] },
        });
      }),
    );
    rendere();
    expect(await screen.findByText('Einsatzbericht wird geladen …')).toBeInTheDocument();
    expect(druckKnopf()).toBeDisabled();
    await fertig();
  });
});

describe('EinsatzberichtDruckPage – Auswahl der Blöcke (LFH-902)', () => {
  const blockTitel = () =>
    Array.from(
      document.querySelectorAll('[data-lfh="druckwurzel"] [data-lfh^="einsatzbericht-block-"] h3'),
    ).map((h) => h.textContent);
  const kopf = () => document.querySelector('[data-lfh="druckkopf"]') as HTMLElement;
  const adresse = () => screen.getByTestId('adresse').textContent ?? '';
  const auswahlleiste = () => screen.getByRole('region', { name: 'Blöcke' });

  it('ohne Auswahl: Standardumfang, alle neun gewählt, Anlagen nicht', async () => {
    quellen();
    rendere();
    await fertig();
    expect(kopf()).toHaveTextContent('Standardumfang');
    const leiste = auswahlleiste();
    expect(within(leiste).getByRole('checkbox', { name: 'Bilanz' })).toBeChecked();
    expect(
      within(leiste).getByRole('checkbox', { name: /Anlage Personal je Kopf/ }),
    ).not.toBeChecked();
    // Die Leiste ist Bedienung, nicht Blatt: sie liegt außerhalb der Druckwurzel.
    expect(leiste.closest('[data-lfh="druckwurzel"]')).toBeNull();
  });

  it('Bilanz abwählen: Block fehlt ganz, Adresse und Kopf tragen die Auswahl', async () => {
    quellen();
    rendere();
    await fertig();
    await userEvent.click(within(auswahlleiste()).getByRole('checkbox', { name: 'Bilanz' }));
    await fertig();
    await waitFor(() => expect(blockTitel()).not.toContain('Bilanz'));
    expect(blockTitel()).toEqual([
      'Stammdaten',
      'Zeiten',
      'Führung',
      'Kräfte',
      'Kräfteverlauf',
      'Lage',
      'Hilfeleistungen',
      'ETB-Auszug',
    ]);
    expect(document.querySelector('[data-lfh="einsatzbericht-block-bilanz"]')).toBeNull();
    expect(new URLSearchParams(adresse()).get('bloecke')).toBe(
      'stammdaten,zeiten,fuehrung,kraefte,kraefteverlauf,lage,hilfeleistungen,etb',
    );
    expect(kopf()).toHaveTextContent(
      'Auswahl: Stammdaten, Zeiten, Führung, Kräfte, Kräfteverlauf, Lage, Hilfeleistungen, ETB-Auszug',
    );
  });

  it('liest die Auswahl aus der Adresse, verwirft Unbekanntes und ruft nur Gewähltes ab', async () => {
    const aufrufe = quellen();
    rendere('?bloecke=stammdaten,kosten');
    await fertig();
    expect(blockTitel()).toEqual(['Stammdaten']);
    expect(kopf()).toHaveTextContent('Auswahl: Stammdaten');
    expect(kopf()).not.toHaveTextContent('kosten');
    expect(aufrufe.get('/persons')).toBeUndefined();
    expect(aufrufe.get('/lageberichte')).toBeUndefined();
  });

  it('eine frühere Auswahl lädt neu, statt einen alten Schnappschuss zu zeigen', async () => {
    const aufrufe = quellen();
    rendere('', { gcTime: 5 * 60_000 });
    await fertig();
    expect(aufrufe.get('/persons')).toBe(1);
    const bilanz = () => within(auswahlleiste()).getByRole('checkbox', { name: 'Bilanz' });
    await userEvent.click(bilanz());
    await waitFor(() => expect(blockTitel()).not.toContain('Bilanz'));
    await userEvent.click(bilanz());
    await waitFor(() => expect(blockTitel()).toContain('Bilanz'));
    await fertig();
    // Je Schnappschuss ein Abruf: die Hilfeleistungen lesen die Personen auch ohne Bilanz
    // (LLH-1575), also auch die Zwischenauswahl.
    expect(aufrufe.get('/persons')).toBe(3);
  });

  it('der letzte gewählte Block lässt sich nicht abwählen', async () => {
    quellen();
    rendere('?bloecke=stammdaten');
    await fertig();
    expect(within(auswahlleiste()).getByRole('checkbox', { name: 'Stammdaten' })).toBeDisabled();
    expect(within(auswahlleiste()).getByRole('checkbox', { name: 'Zeiten' })).toBeEnabled();
  });

  it('„Standardumfang“ setzt die Auswahl zurück', async () => {
    quellen();
    rendere('?bloecke=stammdaten');
    await fertig();
    await userEvent.click(within(auswahlleiste()).getByRole('button', { name: 'Standardumfang' }));
    await waitFor(() => expect(blockTitel()).toHaveLength(9));
    expect(adresse()).toBe('');
  });

  it('„Kurzbericht für den Auftraggeber“ wählt vier Blöcke und nennt sich im Kopf (LLH-1575)', async () => {
    const aufrufe = quellen();
    rendere();
    await fertig();
    await userEvent.click(
      within(auswahlleiste()).getByRole('button', { name: 'Kurzbericht für den Auftraggeber' }),
    );
    await waitFor(() =>
      expect(blockTitel()).toEqual(['Stammdaten', 'Zeiten', 'Kräfte', 'Hilfeleistungen']),
    );
    await fertig();
    expect(new URLSearchParams(adresse()).get('bloecke')).toBe(
      'stammdaten,zeiten,kraefte,hilfeleistungen',
    );
    expect(kopf()).toHaveTextContent('Kurzbericht für den Auftraggeber');
    expect(
      within(auswahlleiste()).getByRole('button', { name: 'Kurzbericht für den Auftraggeber' }),
    ).toBeDisabled();
    expect(aufrufe.get('/persons/whereabouts-details')).toBeGreaterThan(0);
  });

  it('Anlage Materialverbrauch ruft aktives und herausgenommenes Material ab (LLH-1575)', async () => {
    const aufrufe = quellen();
    rendere('?bloecke=materialverbrauch');
    await fertig();
    expect(blockTitel()).toEqual(['Anlage Materialverbrauch']);
    expect(aufrufe.get('/material')).toBe(1);
    expect(aufrufe.get('/material?entlassene=1')).toBe(1);
    const anlage = document.querySelector(
      '[data-lfh="einsatzbericht-block-materialverbrauch"]',
    ) as HTMLElement;
    expect(within(anlage).getByText('Rettungsdecke')).toBeInTheDocument();
  });

  it('Personen gesperrt, Bilanz und Hilfeleistungen abgewählt: druckbar ohne Abruf der Personen', async () => {
    const aufrufe = quellen();
    freigaben({ personen: { zugriff: false } });
    rendere();
    expect(await screen.findByText('Kein Zugriff: Betroffene')).toBeInTheDocument();
    // Die Leiste bleibt in der Sackgasse: dort liegt der Ausweg, der Block nennt sein Modul.
    const bilanz = within(auswahlleiste()).getByRole('checkbox', {
      name: 'Bilanz – kein Zugriff: Betroffene',
    });
    await userEvent.click(bilanz);
    await userEvent.click(
      within(auswahlleiste()).getByRole('checkbox', {
        name: 'Hilfeleistungen – kein Zugriff: Betroffene',
      }),
    );
    await fertig();
    expect(blockTitel()).not.toContain('Bilanz');
    expect(blockTitel()).not.toContain('Hilfeleistungen');
    expect(aufrufe.get('/persons')).toBeUndefined();
    expect(aufrufe.get('/persons/whereabouts-details')).toBeUndefined();
    // Auch abgewählt nennt der Block sein gesperrtes Modul: wer ihn wieder wählt, weiß vorher, warum
    // das Drucken dann sperrt.
    expect(
      within(auswahlleiste()).getByRole('checkbox', { name: 'Bilanz – kein Zugriff: Betroffene' }),
    ).not.toBeChecked();
  });

  it('Personal-Anlage: Namen der Einsatzkräfte im Blatt, der Kopf vermerkt den Personenbezug', async () => {
    const roh = rohBericht({
      personal: {
        zustand: 'daten',
        daten: [{ id: 11, name: 'Anna Helferin', funktion: 'Sprechfunkerin', einheit_id: 1 }],
      } as never,
    });
    quellen(roh);
    rendere('?bloecke=personal-kopf');
    await fertig();
    expect(blockTitel()).toEqual(['Anlage Personal je Kopf']);
    const anlage = document.querySelector(
      '[data-lfh="einsatzbericht-block-personal-kopf"]',
    ) as HTMLElement;
    expect(within(anlage).getByText('Anna Helferin')).toBeInTheDocument();
    expect(kopf()).toHaveTextContent('enthält Namen von Einsatzkräften');
  });
});
