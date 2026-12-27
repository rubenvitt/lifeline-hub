import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { testZeile } from '../../kraefte/meldebild/testZeile';
import type { Tafel, TafelSpalte } from '../../kraefte/tafel/tafelKern';
import {
  offenJeSpalte,
  offenText,
  passtText,
  spalteVonAbschnitt,
  spalteVonBlock,
  spalteVonEinheit,
  umfangText,
  vorgabeOffen,
} from './klappen';
import { useKlappen } from './useKlappen';
import type { OffeneSache } from './zuerstZeilen';

const eh = (id: number, children: ReturnType<typeof testZeile>[] = []) =>
  testZeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, bezeichnung: `E${id}`, children });

const spalte = (id: number, ...gruppen: [number, ...ReturnType<typeof eh>[]][]): TafelSpalte =>
  ({
    key: `sp-${id}`,
    abschnittId: id,
    name: `Abschnitt ${id}`,
    einheiten: gruppen.reduce((n, [, ...karten]) => n + karten.length, 0),
    gruppen: gruppen.map(([abschnittId, ...karten], tiefe) => ({
      key: `ab-${abschnittId}`,
      abschnittId,
      tiefe,
      karten,
    })),
  }) as unknown as TafelSpalte;

const tafel = {
  ohne: { karten: [eh(1)], nichtUebernommen: [eh(2)], nichtEingeteilt: null, staerke: null },
  spalten: [
    spalte(10, [10, eh(3, [eh(4)])], [12, eh(5)]),
    spalte(11, [11]),
    spalte(13, [13, eh(6)]),
  ],
} as unknown as Tafel;
const leer = { ...tafel, ohne: { ...tafel.ohne, karten: [], nichtUebernommen: [] } } as Tafel;

const sache = (
  id: number | null,
  stand: OffeneSache['stand'] = 'beachten',
  art: OffeneSache['art'] = 'ausfall',
): OffeneSache => ({ art, id, stand, wort: '', text: '' });

describe('In welchem Abschnitt etwas steht', () => {
  it('findet Einheit, Untereinheit und Unterabschnitt', () => {
    expect(spalteVonEinheit(tafel, 2)).toBe('ohne');
    expect(spalteVonEinheit(tafel, 4)).toBe('sp-10');
    expect(spalteVonEinheit(tafel, 5)).toBe('sp-10');
    expect(spalteVonEinheit(tafel, 99)).toBeNull();
    expect(spalteVonBlock(tafel, 'eh-6')).toBe('sp-13');
    // Erwartetes und „Nicht eingeteilt“ stehen unter „Neu / ohne Abschnitt“.
    expect(spalteVonBlock(tafel, 'nf-1')).toBe('ohne');
    expect(spalteVonAbschnitt(tafel, 12)).toBe('sp-10');
    expect(spalteVonAbschnitt(tafel, 99)).toBeNull();
  });

  it('verteilt Offenes auf die Abschnitte', () => {
    const je = offenJeSpalte(tafel, [
      sache(4),
      sache(5, 'handeln'),
      sache(null),
      sache(6, 'ruhig', 'eintreffen'),
    ]);
    expect(je.get('sp-10')).toHaveLength(2);
    // Beim Eintreffen ist die Nummer die der Nachforderung, nicht der Einheit 6.
    expect(je.get('ohne')).toHaveLength(2);
    expect(je.get('sp-13')).toBeUndefined();
  });
});

describe('Was am Anfang offen steht', () => {
  const vorgabe = (t: Tafel, ...offen: OffeneSache[]) =>
    vorgabeOffen(t, 0, offenJeSpalte(t, offen));

  it('die Abschnitte mit Fälligem', () => {
    expect(vorgabe(tafel, sache(6, 'handeln'), sache(4))).toEqual(['sp-10', 'sp-13']);
  });

  it('Erwartetes allein ist nicht fällig: dann der erste, in dem etwas steht', () => {
    expect(vorgabe(leer, sache(1, 'ruhig', 'eintreffen'))).toEqual(['sp-10']);
    expect(vorgabeOffen(leer, 1, new Map())).toEqual(['ohne']);
    expect(vorgabe(tafel)).toEqual(['ohne']);
  });
});

describe('Was der Kopf sagt', () => {
  it('nennt Einheiten und Erwartetes', () => {
    expect(umfangText(3, 0)).toBe('3 Einheiten');
    expect(umfangText(1, 2)).toBe('1 Einheit, 2 erwartet');
    expect(umfangText(0, 1)).toBe('1 erwartet');
    expect(umfangText(0, 0)).toBe('');
  });

  it('nennt, wie viele zur Frage passen, auch Erwartetes und nicht Eingeteiltes', () => {
    const treffer = {
      einheitIds: new Set([4, 5, 6]),
      personalIds: new Set<number>(),
      nachforderungIds: new Set([1]),
      mittelKeys: new Set<string>(),
    };
    expect(passtText(tafel, 'sp-10', treffer, false)).toBe('2 passen');
    expect(passtText(tafel, 'sp-13', treffer, false)).toBe('1 passt');
    expect(passtText(tafel, 'sp-11', treffer, false)).toBe('');
    expect(passtText(tafel, 'ohne', treffer, true)).toBe('2 passen');
  });

  it('nennt Offenes mit dem dringendsten Stand', () => {
    expect(offenText([sache(1), sache(2, 'handeln')])).toEqual({ text: '2 offen', art: 'handeln' });
    expect(offenText([sache(1, 'ruhig')])).toEqual({ text: '1 offen', art: 'ruhig' });
    expect(offenText(undefined)).toBeNull();
  });
});

describe('useKlappen', () => {
  const start = (vorgabe: string[] | null, gewaehlt: string | null = null) =>
    renderHook((p: { vorgabe: string[] | null; gewaehlt: string | null }) => useKlappen(p), {
      initialProps: { vorgabe, gewaehlt },
      wrapper: StrictMode,
    });

  it('übernimmt die Vorgabe einmal; was später fällig wird, klappt nichts auf', () => {
    const { result, rerender } = start(null);
    expect([...result.current.offen]).toEqual([]);
    rerender({ vorgabe: ['sp-1'], gewaehlt: null });
    expect([...result.current.offen]).toEqual(['sp-1']);
    rerender({ vorgabe: ['sp-2'], gewaehlt: null });
    expect([...result.current.offen]).toEqual(['sp-1']);
  });

  it('schaltet um und behält das', () => {
    const { result, rerender } = start(['sp-1']);
    act(() => result.current.toggle('sp-1'));
    act(() => result.current.toggle('sp-2'));
    rerender({ vorgabe: ['sp-1'], gewaehlt: null });
    expect([...result.current.offen]).toEqual(['sp-2']);
  });

  it('öffnet den Abschnitt der gewählten Einheit, auch wenn sie ihn wechselt; danach gilt die Hand', () => {
    const { result, rerender } = start(['sp-1'], 'sp-2');
    expect([...result.current.offen].sort()).toEqual(['sp-1', 'sp-2']);
    rerender({ vorgabe: ['sp-1'], gewaehlt: 'sp-3' });
    expect(result.current.offen.has('sp-3')).toBe(true);
    act(() => result.current.toggle('sp-3'));
    expect(result.current.offen.has('sp-3')).toBe(false);
  });

  it('die Suche öffnet, wo ihr Treffer steht, und schließt es wieder, wenn sie weiterzieht', () => {
    const { result } = start(['sp-1']);
    act(() => result.current.showSuche('sp-2'));
    expect(result.current.offen.has('sp-2')).toBe(true);
    act(() => result.current.showSuche('sp-3'));
    expect([...result.current.offen]).toEqual(['sp-1', 'sp-3']);
    // Was schon offen stand, bleibt es.
    act(() => result.current.showSuche('sp-1'));
    act(() => result.current.showSuche(null));
    expect([...result.current.offen]).toEqual(['sp-1']);
  });

  it('was die Suche öffnete und jemand wählt, bleibt offen', () => {
    const { result, rerender } = start([]);
    act(() => result.current.showSuche('sp-2'));
    rerender({ vorgabe: [], gewaehlt: 'sp-2' });
    act(() => result.current.showSuche(null));
    expect([...result.current.offen]).toEqual(['sp-2']);
  });
});
