import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import type { Nachforderung } from '../api/types';
import { ApiError } from '../api/client';
import { renderMitProviders } from '../test/utils';
import { einsatzFixture, freigabenFixture } from '../test/fixtures';
import { mitProzessZone } from '../test/prozessZone';
import ErwartetBlock, { EINTREFFEN_BUCHEN, ERWARTET_TITEL } from './ErwartetBlock';

const api = vi.hoisted(() => ({
  listeNachforderungen: vi.fn(),
  ladeEinsatz: vi.fn(),
  ladeModulFreigaben: vi.fn(),
  listeEinheiten: vi.fn(),
  listeBr: vi.fn(),
  listeAbschnitte: vi.fn(),
  listeEinheitTypen: vi.fn(),
}));
vi.mock('../api/einheitTypen', async (orig) => ({
  ...(await orig<typeof import('../api/einheitTypen')>()),
  listeEinheitTypen: api.listeEinheitTypen,
}));
vi.mock('../api/nachforderungen', async (orig) => ({
  ...(await orig<typeof import('../api/nachforderungen')>()),
  listeNachforderungen: api.listeNachforderungen,
}));
vi.mock('../api/einsaetze', async (orig) => ({
  ...(await orig<typeof import('../api/einsaetze')>()),
  ladeEinsatz: api.ladeEinsatz,
  ladeModulFreigaben: api.ladeModulFreigaben,
}));
vi.mock('../api/einheiten', async (orig) => ({
  ...(await orig<typeof import('../api/einheiten')>()),
  listeEinheiten: api.listeEinheiten,
}));
vi.mock('../api/einsatzBereitstellungsraum', async (orig) => ({
  ...(await orig<typeof import('../api/einsatzBereitstellungsraum')>()),
  listeBr: api.listeBr,
}));
vi.mock('../api/einsatzabschnitte', async (orig) => ({
  ...(await orig<typeof import('../api/einsatzabschnitte')>()),
  listeAbschnitte: api.listeAbschnitte,
}));

const nf = (over: Partial<Nachforderung> & { id: number }): Nachforderung => ({
  einsatz_id: 1,
  art: 'RTW',
  bezeichnung: null,
  anzahl: 2,
  adressat_kategorie: 'leitstelle',
  adressat_bezeichnung: null,
  begruendung: null,
  prioritaet: 'normal',
  status: 'zugesagt',
  zugesagt_at: '2026-12-05 08:10:00',
  unterwegs_at: null,
  eingetroffen_at: null,
  abgelehnt_at: null,
  abgelehnt_grund: null,
  angefordert_at: '2026-12-05 08:00:00',
  etb_nachforderung_id: 7,
  erstellt_von_id: 1,
  erstellt_at: '2026-12-05 08:00:00',
  erstellt_von_name: null,
  ist_offen: true,
  material_ids: [],
  einheit_ids: [],
  einheit_ids_am_raum: [],
  zusage_rufnamen: [],
  ziel_br_id: null,
  ...over,
});

/** Zugesagt mit Rufnamen, Ziel Bereitstellungsraum, Eintreffen 10:30 Berlin. */
const RTW = nf({
  id: 1,
  zusage_rufnamen: ['83-1', '83-2'],
  ziel_br_id: 4,
  eintreffen_erwartet_at: '2026-12-05 09:30:00',
});
/** Unterwegs ohne Rufnamen: nur in der Kräfteübersicht. */
const SAND = nf({ id: 2, art: 'Sandsäcke', anzahl: 200, status: 'unterwegs' });
/** Angefordert: ein Bedarf, kein Zulauf. */
const NEF = nf({ id: 3, art: 'NEF', status: 'angefordert', zugesagt_at: null });

function zeige(lesart: 'nachforderung' | 'rufname' = 'nachforderung') {
  return renderMitProviders(<ErwartetBlock einsatzId={1} lesart={lesart} />);
}

describe('ErwartetBlock (LLH-2295 D1/D4/D6)', () => {
  mitProzessZone('Europe/Berlin');

  beforeEach(() => {
    vi.useRealTimers();
    for (const f of Object.values(api)) f.mockReset();
    api.listeNachforderungen.mockResolvedValue([RTW, SAND, NEF]);
    api.ladeEinsatz.mockResolvedValue(einsatzFixture());
    api.ladeModulFreigaben.mockResolvedValue(freigabenFixture());
    api.listeEinheiten.mockResolvedValue([]);
    api.listeBr.mockResolvedValue([
      { id: 4, bezeichnung: 'BR Nord' } as unknown as Awaited<ReturnType<typeof api.listeBr>>,
    ]);
    api.listeAbschnitte.mockResolvedValue([]);
    api.listeEinheitTypen.mockResolvedValue([]);
  });

  it('Kräfteübersicht: je erwarteter Nachforderung eine Zeile mit Stufe, Eintreffen, Ziel und Sprung', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T09:00:00Z'));
    zeige();
    const block = await screen.findByRole('region', { name: ERWARTET_TITEL });
    const liste = within(block).getByRole('list', { name: ERWARTET_TITEL });
    const zeilen = within(liste).getAllByRole('listitem');
    // Mit Eintreffen zuerst, angefordert fehlt.
    expect(zeilen).toHaveLength(2);
    const rtw = zeilen[0];
    expect(within(rtw).getByRole('link', { name: 'Nachforderung 2× RTW ansehen' })).toHaveAttribute(
      'href',
      '/einsaetze/1/nachforderungen?nachforderung=1',
    );
    expect(rtw).toHaveTextContent('Wer: 83-1, 83-2');
    expect(within(rtw).getByText('Zugesagt')).toBeInTheDocument();
    expect(rtw).toHaveTextContent('Eintreffen 1030');
    expect(await within(rtw).findByText('→ BR Nord')).toBeInTheDocument();
    expect(rtw).not.toHaveTextContent('überfällig');
    expect(within(zeilen[1]).getByText('Unterwegs')).toBeInTheDocument();
    expect(zeilen[1]).toHaveTextContent('200× Sandsäcke');
    expect(within(block).queryByText(/NEF/)).toBeNull();
  });

  it('ein verstrichenes Eintreffen steht als überfällig', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    zeige();
    const block = await screen.findByRole('region', { name: ERWARTET_TITEL });
    expect(within(block).getAllByRole('listitem')[0]).toHaveTextContent('überfällig');
  });

  it('Fahrzeuge und Einheiten: je offenem Rufnamen eine Zeile, ohne Rufnamen nichts', async () => {
    zeige('rufname');
    const block = await screen.findByRole('region', { name: ERWARTET_TITEL });
    const zeilen = await within(block).findAllByRole('listitem');
    expect(zeilen.map((z) => within(z).getAllByRole('link')[0].textContent)).toEqual([
      '83-1',
      '83-2',
    ]);
    expect(zeilen[0]).toHaveTextContent('RTW');
    expect(within(block).queryByText(/Sandsäcke/)).toBeNull();
  });

  it('„Eintreffen buchen“ öffnet den Dialog des Eintreffens für diese Nachforderung (D4)', async () => {
    zeige();
    const block = await screen.findByRole('region', { name: ERWARTET_TITEL });
    const knopf = await within(block).findByRole('button', {
      name: `${EINTREFFEN_BUCHEN}: 2× RTW`,
    });
    await waitFor(() => expect(knopf).toBeEnabled());
    expect(screen.queryByText(/^Eintreffen: /)).toBeNull();
    await userEvent.click(knopf);
    expect(await screen.findByText(/^Eintreffen: .*RTW/)).toBeInTheDocument();
  });

  it('ohne Schreibrecht ist der Knopf gesperrt und nennt den Grund', async () => {
    api.ladeEinsatz.mockResolvedValue(einsatzFixture({ status: 'abgeschlossen' }));
    zeige();
    const block = await screen.findByRole('region', { name: ERWARTET_TITEL });
    const knopf = within(block).getByRole('button', { name: `${EINTREFFEN_BUCHEN}: 2× RTW` });
    await waitFor(() => expect(knopf).toBeDisabled());
    expect(within(block).getAllByText('Einsatz abgeschlossen')).toHaveLength(2);
  });

  it('ein Ladefehler steht als Fehlerzustand mit erneutem Abruf, nie als leere Liste', async () => {
    api.listeNachforderungen.mockRejectedValue(new ApiError(500, 'kaputt'));
    zeige();
    const block = await screen.findByRole('region', { name: ERWARTET_TITEL }, { timeout: 5000 });
    expect(within(block).getByRole('alert')).toBeInTheDocument();
    api.listeNachforderungen.mockResolvedValue([RTW]);
    await userEvent.click(within(block).getByRole('button', { name: 'Erneut abrufen' }));
    expect(await within(block).findByRole('list', { name: ERWARTET_TITEL })).toBeInTheDocument();
  });

  it('der Link-Auftrag ?erwartet=1 rollt den Block in Sicht und räumt die Adresse (D5)', async () => {
    const gerollt: Element[] = [];
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      gerollt.push(this);
    };
    let suche = '';
    function Adresse() {
      suche = useLocation().search;
      return null;
    }
    try {
      renderMitProviders(
        <Routes>
          <Route
            path="/einsaetze/:id/kraefteuebersicht"
            element={
              <>
                <ErwartetBlock einsatzId={1} lesart="nachforderung" />
                <Adresse />
              </>
            }
          />
        </Routes>,
        { route: '/einsaetze/1/kraefteuebersicht?erwartet=1' },
      );
      const block = await screen.findByRole('region', { name: ERWARTET_TITEL });
      await waitFor(() => expect(suche).toBe(''));
      expect(gerollt).toHaveLength(1);
      expect(gerollt[0].contains(block)).toBe(true);
    } finally {
      Element.prototype.scrollIntoView = vorher;
    }
  });

  it('ohne erwartete Nachforderung steht kein Block da', async () => {
    api.listeNachforderungen.mockResolvedValue([NEF]);
    zeige();
    await waitFor(() => expect(api.listeNachforderungen).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('region', { name: ERWARTET_TITEL })).toBeNull());
  });

  it('ohne Freigabe Nachforderungen: keine Abfrage, kein Block', async () => {
    api.ladeModulFreigaben.mockResolvedValue(
      freigabenFixture({ nachforderungen: { zugriff: false } }),
    );
    zeige();
    await waitFor(() => expect(api.ladeModulFreigaben).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: ERWARTET_TITEL })).toBeNull();
    expect(api.listeNachforderungen).not.toHaveBeenCalled();
  });
});
