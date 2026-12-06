import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { listeBefehle } from '../api/befehle';
import type { BefehlKopf } from '../api/types';
import { einheitDetailPfad } from '../routing/deeplinks';
import GeraetBefehle from './GeraetBefehle';

const geraet = vi.hoisted(() => ({ darf: false }));
vi.mock('./geraetSicht', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./geraetSicht')>();
  return { ...echt, useGeraetDarf: () => () => geraet.darf };
});

vi.mock('../api/befehle', () => ({
  ladeBefehl: vi.fn(),
  listeBefehle: vi.fn(),
  nimmBefehlQuittungZurueck: vi.fn(),
  quittiereBefehlEmpfang: vi.fn(),
}));

/**
 * Einsatzbefehle am Gerät (LLH-2376): ohne Netz und ohne Stand fehlen sie nicht still, sondern
 * stehen als „nicht geladen“ da. Ohne Befehle mit Stand bleibt der Abschnitt leer wie bisher.
 */
describe('GeraetBefehle', () => {
  afterEach(() => {
    setzeOnline(true);
    geraet.darf = false;
  });

  const probe = () => <GeraetBefehle einsatzId={1} darfSchreiben={false} isEigen={() => false} />;

  it('ohne Netz und ohne Stand: Ladefehler statt stillem Fehlen', async () => {
    setzeOnline(false);
    renderMitProviders(probe());
    expect(
      await screen.findByText('Einsatzbefehle konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(listeBefehle).not.toHaveBeenCalled();
  });

  it('mit Netz und ohne Befehle: nichts', async () => {
    vi.mocked(listeBefehle).mockResolvedValue([]);
    const { container } = renderMitProviders(probe());
    await vi.waitFor(() => expect(listeBefehle).toHaveBeenCalled());
    expect(screen.queryByText('Einsatzbefehle konnten nicht geladen werden')).toBeNull();
    expect(container.querySelector('[data-lfh="geraet-befehle"]')).toBeNull();
  });

  const befehl: BefehlKopf = {
    id: 7,
    einsatz_id: 1,
    ersteller_id: 1,
    ersteller_name: 'Huber',
    erstellt_at: '2026-06-11 08:00:00',
    etb_eintrag_id: null,
    freigegeben_at: '2026-06-11 08:40:00',
    freigegeben_von_id: 1,
    freigegeben_von_name: 'Huber',
    status: 'freigegeben',
    titel: 'Befehl an den Logistiktrupp',
    version: 1,
    vorgaenger_id: null,
    vorlage: 'befehl_lad',
    zeitstand: '2026-06-11 08:30:00',
    verteiler: [{ id: 4, empfaenger_typ: 'einheit', einheit_id: 9, snap_anzeige: 'Logistiktrupp' }],
    is_quittierbar: true,
  };

  it('am Gerät bleibt der Empfängername Text: kein Sprung in fremde Module (LLH-2437)', async () => {
    vi.mocked(listeBefehle).mockResolvedValue([befehl]);
    renderMitProviders(probe());
    expect(await screen.findByText('Logistiktrupp')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Logistiktrupp' })).toBeNull();
  });

  it('dieselbe Karte verlinkt, wo fremde Module erlaubt sind: die Sperre kommt vom Gerät', async () => {
    geraet.darf = true;
    vi.mocked(listeBefehle).mockResolvedValue([befehl]);
    renderMitProviders(probe());
    expect(await screen.findByRole('link', { name: 'Logistiktrupp' })).toHaveAttribute(
      'href',
      einheitDetailPfad(1, 9),
    );
  });
});
