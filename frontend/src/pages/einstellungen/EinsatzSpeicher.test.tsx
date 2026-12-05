import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { neuerQueryClient, renderMitProviders } from '../../test/utils';
import { erzeugeQueryClient } from '../../api/queryClient';
import { freigabenFixture } from '../../test/fixtures';
import EinsatzSpeicher from './EinsatzSpeicher';
import type { IncidentStorage } from '../../api/speicherBelegung';

/** Sektion „Speicher“ (LLH-2459): Belegung, Ablagen mit Weg zum Aufräumen, größte Dateien. */

const { freigaben } = vi.hoisted(() => ({ freigaben: { wert: undefined as unknown } }));

vi.mock('../../api/speicherBelegung', () => ({ ladeSpeicherBelegung: vi.fn() }));
vi.mock('../../einsatz/useSprungSperre', () => ({ useModulFreigaben: () => freigaben.wert }));

import { ladeSpeicherBelegung } from '../../api/speicherBelegung';

const MIB = 1024 * 1024;

const BELEGUNG: IncidentStorage = {
  used_bytes: 3 * 1024 * MIB,
  notice_threshold_bytes: 2 * 1024 * MIB,
  mirror_of: null,
  areas: [
    { area: 'map_backgrounds', bytes: 2 * 1024 * MIB, files: 3 },
    { area: 'persons', bytes: 1024 * MIB, files: 4 },
  ],
  largest_files: [
    {
      area: 'map_backgrounds',
      name: 'lageplan.tif',
      bytes: 900 * MIB,
      created_at: '2026-12-05 13:02:00',
      owner_id: null,
    },
    { area: 'persons', name: null, bytes: 120 * MIB, created_at: null, owner_id: null },
  ],
};

function rendern(client = neuerQueryClient()) {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einstellungen/speicher" element={<EinsatzSpeicher />} />
    </Routes>,
    { route: '/einsaetze/5/einstellungen/speicher', datenRouter: true, client },
  );
}

describe('EinsatzSpeicher', () => {
  beforeEach(() => {
    freigaben.wert = freigabenFixture();
    vi.mocked(ladeSpeicherBelegung).mockReset().mockResolvedValue(BELEGUNG);
  });

  it('zeigt Belegung und Grenze und je Ablage, was Entfernen bewirkt, mit Weg dorthin', async () => {
    rendern();
    expect(await screen.findByText('Belegt 3,0 GB · Hinweis ab 2,0 GB')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Belegung über der Hinweisgrenze' }),
    ).toBeInTheDocument();
    const zeile = screen
      .getAllByRole('row')
      .find((r) => within(r).queryByText('Kartenhintergründe') && within(r).queryByText('3'))!;
    expect(within(zeile).getByText('gibt Platz frei')).toBeInTheDocument();
    expect(within(zeile).getByRole('link', { name: 'Kartenhintergründe öffnen' })).toHaveAttribute(
      'href',
      '/einsaetze/5/lagekarte',
    );
    expect(screen.getByText('Entfernen gibt nur dort Platz frei', { exact: false })).toBeVisible();
  });

  it('zeigt am Spiegel die führende Instanz statt Grenze, Balken und Spalte „Entfernen“', async () => {
    vi.mocked(ladeSpeicherBelegung).mockResolvedValue({
      ...BELEGUNG,
      notice_threshold_bytes: null,
      mirror_of: 'Kreisverband Nord',
    });
    rendern();
    expect(
      await screen.findByText(
        'Diesen Einsatz führt Kreisverband Nord. Die Speicherwarnung gilt für den Server dort; aufräumen lässt sich nur dort. Die Zahlen unten sind die Kopie auf diesem Server.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Hinweisgrenze/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Entfernen' })).toBeNull();
    expect(screen.queryByText('gibt Platz frei')).toBeNull();
    expect(screen.getByText('Belegt 3,0 GB')).toBeInTheDocument();
  });

  it('zeigt den Spiegel-Hinweis ohne Warnung über veraltete Alert-Props', async () => {
    vi.mocked(ladeSpeicherBelegung).mockResolvedValue({
      ...BELEGUNG,
      mirror_of: 'Kreisverband Nord',
    });
    const fehler = vi.spyOn(console, 'error').mockImplementation(() => {});
    rendern();
    await screen.findByText('Diesen Einsatz führt Kreisverband Nord.', { exact: false });
    expect(fehler.mock.calls.flat().join(' ')).not.toMatch(/deprecated/i);
    fehler.mockRestore();
  });

  it('lädt beim erneuten Öffnen frisch, statt den Stand des letzten Besuchs zu zeigen', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false, staleTime: 10_000 } });
    const erster = rendern(client);
    await screen.findByText('Belegt 3,0 GB · Hinweis ab 2,0 GB');
    erster.unmount();
    rendern(client);
    await screen.findByText('Belegt 3,0 GB · Hinweis ab 2,0 GB');
    await vi.waitFor(() => expect(ladeSpeicherBelegung).toHaveBeenCalledTimes(2));
  });

  it('zeigt „Noch keine Dateien“, wenn nichts belegt ist', async () => {
    vi.mocked(ladeSpeicherBelegung).mockResolvedValue({
      ...BELEGUNG,
      used_bytes: 0,
      areas: [],
      largest_files: [],
    });
    rendern();
    expect(await screen.findByText('Noch keine Dateien')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('zeigt eine Datei ohne Namen als „Datei in Personen“ ohne Sprung', async () => {
    rendern();
    const zelle = await screen.findByText('Datei in Personen');
    const zeile = zelle.closest('tr')!;
    expect(within(zeile).queryByRole('link')).toBeNull();
    // Die Kartendatei daneben führt zur Lagekarte.
    expect(screen.getByRole('link', { name: 'lageplan.tif öffnen' })).toHaveAttribute(
      'href',
      '/einsaetze/5/lagekarte',
    );
  });

  it('bietet ohne Freigabe des Moduls kein „Öffnen“ an, die Zahlen bleiben', async () => {
    freigaben.wert = freigabenFixture({ personen: { sichtbar: false } });
    rendern();
    expect((await screen.findAllByText('Personen')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Personen öffnen' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Kartenhintergründe öffnen' })).toBeInTheDocument();
  });
});
