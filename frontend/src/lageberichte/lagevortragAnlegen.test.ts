import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { legeLageberichtAn } from '../api/lageberichte';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import { legeLagevortragAn } from './lagevortragAnlegen';
import { loadStartinhalt } from './startinhalt';

vi.mock('../api/lageberichte', () => ({ legeLageberichtAn: vi.fn() }));
vi.mock('./startinhalt', () => ({ loadStartinhalt: vi.fn() }));

let qc: QueryClient;

beforeEach(() => {
  qc = new QueryClient();
  vi.mocked(legeLageberichtAn).mockReset();
  vi.mocked(legeLageberichtAn).mockResolvedValue({ id: 77 } as Awaited<
    ReturnType<typeof legeLageberichtAn>
  >);
  vi.mocked(loadStartinhalt).mockReset();
  vi.mocked(loadStartinhalt).mockResolvedValue([{ schluessel: 'eigene_lage', text: '# Eigene' }]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('legeLagevortragAn (LLH-2293)', () => {
  it('ohne Lagebild: ein POST mit Vorlage und Titel, ohne Abschnitte', async () => {
    const neu = await legeLagevortragAn({
      qc,
      einsatzId: 3,
      vorlage: 'lagebeurteilung',
      ausLagebild: false,
      konventionen: DEFAULT_KONVENTIONEN,
    });
    expect(neu.id).toBe(77);
    expect(loadStartinhalt).not.toHaveBeenCalled();
    expect(legeLageberichtAn).toHaveBeenCalledTimes(1);
    const [einsatzId, daten] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(einsatzId).toBe(3);
    expect(daten).toMatchObject({ vorlage: 'lagebeurteilung' });
    expect(daten.titel).toMatch(/^Lagebeurteilung \S+$/);
    expect(daten).not.toHaveProperty('abschnitte');
  });

  it('mit Lagebild für den Lagevortrag zur Information: Startinhalt im selben POST', async () => {
    await legeLagevortragAn({
      qc,
      einsatzId: 3,
      vorlage: 'lagebericht',
      ausLagebild: true,
      konventionen: DEFAULT_KONVENTIONEN,
    });
    expect(loadStartinhalt).toHaveBeenCalledTimes(1);
    expect(vi.mocked(loadStartinhalt).mock.calls[0][0]).toBe('lagebericht');
    expect(vi.mocked(loadStartinhalt).mock.calls[0][1]).toMatchObject({ qc, einsatzId: 3 });
    expect(legeLageberichtAn).toHaveBeenCalledTimes(1);
    const [, daten] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(daten).toMatchObject({ vorlage: 'lagebericht' });
    expect(daten.titel).toMatch(/^Lageüberblick /);
    expect(daten.abschnitte).toEqual([{ schluessel: 'eigene_lage', text: '# Eigene' }]);
  });

  it('eine Vorlage ohne Quellen bekommt keinen Abschnitt, auch mit Lagebild', async () => {
    vi.mocked(loadStartinhalt).mockResolvedValue(undefined);
    await legeLagevortragAn({
      qc,
      einsatzId: 3,
      vorlage: 'lagebeurteilung',
      ausLagebild: true,
      konventionen: DEFAULT_KONVENTIONEN,
    });
    const [, daten] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(daten).not.toHaveProperty('abschnitte');
  });
});
