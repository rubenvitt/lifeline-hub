import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FernmeldeFassung } from '../api/types';
import { abschnitt, daten, einheit, quellen, sg } from '../test/fernmeldenetz';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { ausschnittOptionen } from './ausschnitt';
import FassungAusgebenDialog from './FassungAusgebenDialog';
import type { FassungDaten } from './fassungQuellen';
import type { NetzQuellen } from './useNetzQuellen';

/**
 * Dialog „Ausgeben“ (LLH-2604): was er zeigt (nächste Nummer, Änderungen seit der
 * Vergleichsfassung, Lücken) und was er sendet.
 */

const DMO = sg(2, 'DMO', 'DMO 505');
const TMO = sg(1, 'TMO', 'TMO 311_F_EL');
const EA1 = abschnitt(4, { name: 'Sanitätsdienst', kurzbezeichnung: 'EA 1', sprechgruppen: [DMO] });

function netz(p: Parameters<typeof quellen>[0] = {}): NetzQuellen {
  const q = quellen({ abschnitte: daten([EA1]), ...p });
  return {
    abschnitte: q.abschnitte,
    einheiten: q.einheiten,
    fahrzeuge: q.fahrzeuge,
    mitglieder: q.mitglieder,
    sprechgruppen: q.sprechgruppen,
    fuehrungsstelle: q.fuehrungsstelle,
    stellen: q.stellen,
    skizze: q.skizze,
    freigaben: undefined,
    zeitstempel: [],
  };
}

function fassung(nummer: number, ausschnitt: string | null = null): FernmeldeFassung {
  return {
    id: nummer,
    einsatz_id: 7,
    nummer,
    gueltig_ab: '2026-12-15 08:00:00',
    plaene: ['funkplan'],
    ausschnitt,
    ausschnitt_name: ausschnitt ? 'EA 1 Sanitätsdienst' : null,
    seit_nummer: null,
    aenderungen: [],
    luecken: 0,
    stand_at: '2026-12-15 08:00:00',
    schema_version: 1,
    erstellt_von: 1,
    erstellt_at: '2026-12-15 08:00:00',
  };
}

function dokument(f: FernmeldeFassung, q: NetzQuellen) {
  const d: FassungDaten = {
    version: 1,
    stand_at: f.stand_at,
    ausgeblendet: [],
    abschnitte: [...q.abschnitte.daten],
    einheiten: [...q.einheiten.daten],
    fahrzeuge: [],
    sprechgruppen: [],
    fuehrungsstelle: { art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [] },
    stellen: [],
    skizze: q.skizze.daten!,
    mitglieder: [],
  };
  return { ...f, daten: d };
}

function zeige(o: {
  live: NetzQuellen;
  fassungen?: FernmeldeFassung[];
  ausschnitt?: string | null;
  luecken?: number | null;
}) {
  const onAusgegeben = vi.fn();
  const onSchliessen = vi.fn();
  renderMitProviders(
    <FassungAusgebenDialog
      einsatzId={7}
      live={o.live}
      fassungen={o.fassungen ?? []}
      plan="funkplan"
      ausschnitt={o.ausschnitt ?? null}
      ausschnittOptionen={ausschnittOptionen([EA1])}
      lueckenFuer={() =>
        o.luecken === null
          ? { zustand: 'laden', anzahl: null }
          : { zustand: 'daten', anzahl: o.luecken ?? 0 }
      }
      onAusgegeben={onAusgegeben}
      onSchliessen={onSchliessen}
    />,
  );
  return { onAusgegeben, onSchliessen };
}

describe('FassungAusgebenDialog', () => {
  it('erste Fassung: nennt die Nummer, sendet Plan, Gesamt und Lücken', async () => {
    let body: unknown;
    server.use(
      http.post('/api/incidents/7/staff/comms-editions', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...dokument(fassung(1), netz()) }, { status: 201 });
      }),
    );
    const { onAusgegeben } = zeige({ live: netz(), luecken: 3 });
    expect(await screen.findByText('Erste Fassung')).toBeInTheDocument();
    expect(screen.getByText('3 Lücken offen')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Ausgeben und drucken/ }));
    await waitFor(() => expect(onAusgegeben).toHaveBeenCalled());
    expect(body).toMatchObject({
      nummer: 1,
      plaene: ['funkplan'],
      ausschnitt: null,
      seit_nummer: null,
      aenderungen: [],
      luecken: 3,
    });
    expect(onAusgegeben.mock.calls[0]![1]).toBe('drucken');
  });

  it('zeigt die Änderungen seit der letzten Fassung und schickt sie mit', async () => {
    const alt = netz({
      einheiten: daten([einheit(9, { name: 'Sanitätstrupp', abschnitt_id: 4 })]),
    });
    const live = netz({
      abschnitte: daten([{ ...EA1, sprechgruppen: [TMO] }]),
      einheiten: daten([einheit(9, { name: 'Sanitätstrupp', abschnitt_id: 4 })]),
    });
    let body: { aenderungen?: string[]; seit_nummer?: number } = {};
    server.use(
      http.get('/api/incidents/7/staff/comms-editions/2', () =>
        HttpResponse.json(dokument(fassung(2), alt)),
      ),
      http.post('/api/incidents/7/staff/comms-editions', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(dokument(fassung(3), live), { status: 201 });
      }),
    );
    zeige({ live, fassungen: [fassung(2), fassung(1)] });
    expect(await screen.findByText('Seit Fassung 2')).toBeInTheDocument();
    expect(
      await screen.findByText('~ EA 1 Sanitätsdienst · Sprechgruppe DMO 505 → TMO 311_F_EL'),
    ).toBeInTheDocument();
    expect(screen.getByText(/wird Fassung/)).toHaveTextContent('wird Fassung 3');
    await userEvent.click(screen.getByRole('button', { name: /Ausgeben und drucken/ }));
    await waitFor(() => expect(body.seit_nummer).toBe(2));
    expect(body.aenderungen).toEqual([
      '~ EA 1 Sanitätsdienst · Sprechgruppe DMO 505 → TMO 311_F_EL',
    ]);
  });

  it('ohne gezählte Lücken bleibt Ausgeben gesperrt', async () => {
    zeige({ live: netz(), luecken: null });
    expect(await screen.findByText(/— lädt/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ausgeben und drucken/ })).toBeDisabled();
  });

  it('überholt (409): Fehler steht im Dialog, er bleibt offen', async () => {
    server.use(
      http.post('/api/incidents/7/staff/comms-editions', () =>
        HttpResponse.json({ error: 'Inzwischen wurde Fassung 1 ausgegeben.' }, { status: 409 }),
      ),
    );
    const { onAusgegeben, onSchliessen } = zeige({ live: netz() });
    await userEvent.click(await screen.findByRole('button', { name: /Ausgeben und drucken/ }));
    expect(await screen.findByText(/Inzwischen wurde Fassung 1 ausgegeben/)).toBeInTheDocument();
    expect(onAusgegeben).not.toHaveBeenCalled();
    expect(onSchliessen).not.toHaveBeenCalled();
  });
});
