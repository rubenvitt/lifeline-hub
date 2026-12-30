import { http, HttpResponse } from 'msw';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import * as dateiSpeichern from '../../components/dateiSpeichern';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { einsatzFixture, freigabenFixture } from '../../test/fixtures';
import type { EinsatzAnzeige, Helferstunden } from '../../api/types';
import HelferstundenPaneel from './HelferstundenPaneel';

/**
 * Paneel „Helferstunden“ (LLH-2115, Teil 1): erst am abgeschlossenen Einsatz, nur mit Lesen im
 * Modul Personal; eine Zeile je Periode, Marken „bis Abschluss“ und „ohne Kennung“, CSV-Export.
 */

const ABGESCHLOSSEN_AT = '2026-12-01 18:00:00';

const abgeschlossen = (): EinsatzAnzeige =>
  einsatzFixture({ id: 7, status: 'abgeschlossen', abgeschlossen_at: ABGESCHLOSSEN_AT });

const stunden: Helferstunden = {
  closed_at: ABGESCHLOSSEN_AT,
  minutes: 735,
  without_timeline: 1,
  persons: [
    {
      personnel_id: 11,
      name: 'Helfer A',
      has_source_id: true,
      minutes: 270,
      periods: [
        {
          start_at: '2026-12-01 08:00:00',
          end_at: '2026-12-01 12:30:00',
          minutes: 270,
          until_closure: false,
        },
      ],
    },
    {
      personnel_id: 12,
      name: 'Spontankraft B',
      has_source_id: false,
      minutes: 465,
      periods: [
        {
          start_at: '2026-12-01 06:00:00',
          end_at: '2026-12-01 10:00:00',
          minutes: 240,
          until_closure: false,
        },
        {
          start_at: '2026-12-01 14:15:00',
          end_at: ABGESCHLOSSEN_AT,
          minutes: 225,
          until_closure: true,
        },
      ],
    },
  ],
};

function setup(
  einsatz: EinsatzAnzeige,
  freigaben = freigabenFixture(),
): { abrufe: () => number; exporte: string[] } {
  let abrufe = 0;
  const exporte: string[] = [];
  server.use(
    http.get('/api/incidents/7/module-access', () => HttpResponse.json(freigaben)),
    http.get('/api/incidents/7/personnel/volunteer-hours', () => {
      abrufe += 1;
      return HttpResponse.json(stunden);
    }),
    http.get('/api/incidents/7/personnel/volunteer-hours/export', ({ request }) => {
      exporte.push(new URL(request.url).search);
      return new HttpResponse('name;beginn\n', { headers: { 'Content-Type': 'text/csv' } });
    }),
  );
  renderMitProviders(<HelferstundenPaneel einsatz={einsatz} />, {
    route: '/einsaetze/7/einsatzdaten',
  });
  return { abrufe: () => abrufe, exporte };
}

describe('HelferstundenPaneel (LLH-2115)', () => {
  it('zeigt je Periode eine Zeile mit Summe und Marken', async () => {
    setup(abgeschlossen());
    const paneel = await screen.findByRole('region', { name: 'Helferstunden' });
    expect(await within(paneel).findAllByText('Spontankraft B')).toHaveLength(2);
    expect(within(paneel).getAllByText('Helfer A')).toHaveLength(1);
    expect(within(paneel).getByText('2 Personen · 12 h 15 min')).toBeInTheDocument();
    expect(within(paneel).getAllByText('ohne Kennung')).toHaveLength(2);
    expect(within(paneel).getAllByText('bis Abschluss')).toHaveLength(1);
    expect(within(paneel).getByText('1 ohne Zeitachse')).toBeInTheDocument();
  });

  it('exportiert die CSV in der Schreibweise des Einsatzes', async () => {
    const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    const { exporte } = setup(abgeschlossen());
    await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }));
    await expect.poll(() => speichern.mock.calls.length).toBe(1);
    expect(exporte).toEqual(['']);
    expect(speichern.mock.calls[0][1]).toMatch(
      /^helferstunden-einsatz-7-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/,
    );
  });

  it('fehlt am laufenden Einsatz und fragt nichts ab', async () => {
    const { abrufe } = setup(einsatzFixture({ id: 7 }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('region', { name: 'Helferstunden' })).toBeNull();
    expect(abrufe()).toBe(0);
  });

  it('fehlt ohne Lesen im Modul Personal', async () => {
    const { abrufe } = setup(abgeschlossen(), freigabenFixture({ personal: { zugriff: false } }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('region', { name: 'Helferstunden' })).toBeNull();
    expect(abrufe()).toBe(0);
  });
});
