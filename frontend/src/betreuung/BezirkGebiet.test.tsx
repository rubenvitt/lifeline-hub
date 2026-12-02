import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import type { Evakuierungsbezirk } from '../api/types';
import { renderMitProviders, setzeOnline } from '../test/utils';
import BezirkGebiet from './BezirkGebiet';

const api = vi.hoisted(() => ({ listeZonen: vi.fn() }));
vi.mock('../api/lagezonen', () => api);
// MapLibre läuft in jsdom nicht; das Kartenbild ist hier nur sein Etikett.
vi.mock('./BezirkKartenbild', () => ({
  default: ({ etikett }: { etikett: string }) => <div>{etikett}</div>,
}));

const BEZIRK = { id: 5, bezeichnung: 'Uferstraße', flaechen: 2 } as Evakuierungsbezirk;

function zeige() {
  return renderMitProviders(<BezirkGebiet einsatzId={1} bezirk={BEZIRK} karteGesperrt={false} />);
}

describe('BezirkGebiet — Paneel „Gebiet“ (LLH-1076)', () => {
  beforeEach(() => {
    api.listeZonen.mockReset();
  });

  it('ein Ladefehler der Zonen heißt „Gebiet konnte nicht geladen werden“', async () => {
    api.listeZonen.mockRejectedValue(new Error('500'));
    zeige();
    expect(await screen.findByText('Gebiet konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Gebiet nicht darstellbar')).toBeNull();
  });

  it('gezählt, aber ohne lesbare Fläche: „Gebiet nicht darstellbar“', async () => {
    api.listeZonen.mockResolvedValue([]);
    zeige();
    expect(await screen.findByText('Gebiet nicht darstellbar')).toBeInTheDocument();
    expect(screen.queryByText('Gebiet konnte nicht geladen werden')).toBeNull();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('ohne Netz, ohne Stand: Ladefehler statt „Gebiet nicht darstellbar“', async () => {
      setzeOnline(false);
      api.listeZonen.mockResolvedValue([]);
      zeige();
      expect(await screen.findByText('Gebiet konnte nicht geladen werden')).toBeInTheDocument();
      expect(screen.queryByText('Gebiet nicht darstellbar')).toBeNull();
      expect(screen.queryByText('Gebiet wird geladen …')).toBeNull();
      expect(api.listeZonen).not.toHaveBeenCalled();
    });
  });
});
