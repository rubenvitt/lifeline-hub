import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { testZeile } from '../../kraefte/meldebild/testZeile';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { Tafel, TafelSpalte } from '../../kraefte/tafel/tafelKern';
import {
  gefundenJeSpalte,
  offenJeSpalte,
  offenText,
  passtText,
  spalteVonAbschnitt,
  spalteVonBlock,
  spalteVonEinheit,
  umfangText,
  vorgabeOffen,
} from './klappen';
import { useKlappen, type KlappenFrage } from './useKlappen';
import type { OffeneSache } from './zuerstZeilen';

const eh = (
  id: number,
  children: ReturnType<typeof testZeile>[] = [],
  teil: Partial<RasterZeile> = {},
) =>
  testZeile({
    key: `eh-${id}`,
    art: 'einheit',
    einheitId: id,
    bezeichnung: `E${id}`,
    children,
    ...teil,
  });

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

  const auftrag = { nr: 5, text: 'Deich', ueberfaellig: true } as RasterZeile['auftrag'];
  const ruft = testZeile({
    key: 'ef-1',
    art: 'fahrzeug',
    status: { wort: 'Sprechwunsch', ton: 'achtung' } as RasterZeile['status'],
  });
  it.each([
    ['ein überfälliger Auftrag', eh(6, [], { auftrag }), 'handeln'],
    ['ein Sprechwunsch', eh(6, [ruft]), 'beachten'],
    ['„noch nicht übernommen“', eh(6, [], { isNichtUebernommen: true }), 'beachten'],
    ['dasselbe an einer Untereinheit', eh(7, [eh(6, [], { auftrag })]), 'handeln'],
  ])('dazu, was nur am Block steht: %s', (_, zeile, stand) => {
    const mit = { ...tafel, spalten: [...tafel.spalten.slice(0, 2), spalte(13, [13, zeile])] };
    const je = offenJeSpalte(mit, []);
    expect(offenText(je.get('sp-13'))).toEqual({ text: '1 offen', art: stand });
    expect(vorgabeOffen(mit, 0, je)).toEqual(['sp-13']);
    // Zusammen mit dem, was über der Tafel steht, zählt jede Sache einmal.
    expect(offenText(offenJeSpalte(mit, [sache(6)]).get('sp-13'))?.text).toBe('2 offen');
  });

  it('auch, was nach einem Zurücknehmen offenblieb: ruhig wie am Block, und doch offen', () => {
    const je = offenJeSpalte(tafel, [], (id) => id === 6);
    expect(offenText(je.get('sp-13'))).toEqual({ text: '1 offen', art: 'ruhig' });
    expect(vorgabeOffen(tafel, 0, je)).toEqual(['sp-13']);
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
    expect(passtText(tafel, 'sp-11', treffer, false)).toBe('0 passen');
    expect(passtText(tafel, 'ohne', treffer, true)).toBe('2 passen');
  });

  it('zählt die Treffer der Suche je Abschnitt', () => {
    const je = gefundenJeSpalte(tafel, ['eh-1', 'nf-1', 'eh-4', 'eh-6']);
    expect([...je]).toEqual([
      ['ohne', 2],
      ['sp-10', 1],
      ['sp-13', 1],
    ]);
  });

  it('nennt Offenes mit dem dringendsten Stand', () => {
    expect(offenText([sache(1), sache(2, 'handeln')])).toEqual({ text: '2 offen', art: 'handeln' });
    expect(offenText([sache(1, 'ruhig')])).toEqual({ text: '1 offen', art: 'ruhig' });
    expect(offenText(undefined)).toBeNull();
  });
});

describe('useKlappen', () => {
  interface Eingabe {
    vorgabe: string[] | null;
    gewaehlt?: string | null;
    isVollstaendig?: boolean;
    hasAkte?: boolean;
    frage?: KlappenFrage;
  }
  const renderKlappen = (initialProps: Eingabe) =>
    renderHook(
      ({ gewaehlt = null, isVollstaendig = true, hasAkte = false, frage = null, ...p }: Eingabe) =>
        useKlappen({ ...p, gewaehlt, isVollstaendig, hasAkte, frage }),
      { initialProps, wrapper: StrictMode },
    );
  const start = (vorgabe: string[] | null, gewaehlt: string | null = null) =>
    renderKlappen({ vorgabe, gewaehlt });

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

  describe('fehlt beim ersten Bild noch etwas', () => {
    const spaet = () => renderKlappen({ vorgabe: ['ohne'], isVollstaendig: false });
    const offen = ({ result }: ReturnType<typeof spaet>) => [...result.current.offen];

    it('gilt die Vorgabe danach noch einmal, und nur einmal', () => {
      const k = spaet();
      expect(offen(k)).toEqual(['ohne']);
      k.rerender({ vorgabe: ['sp-1'], isVollstaendig: false });
      expect(offen(k)).toEqual(['ohne']);
      k.rerender({ vorgabe: ['sp-2'] });
      expect(offen(k)).toEqual(['sp-2']);
      k.rerender({ vorgabe: ['sp-3'], isVollstaendig: false });
      k.rerender({ vorgabe: ['sp-3'] });
      expect(offen(k)).toEqual(['sp-2']);
    });

    it('nicht mehr, wenn inzwischen jemand gerollt hat', () => {
      const k = spaet();
      act(() => void window.dispatchEvent(new Event('scroll')));
      k.rerender({ vorgabe: ['sp-2'] });
      expect(offen(k)).toEqual(['ohne']);
    });

    it.each([
      ['geklappt', (k: ReturnType<typeof useKlappen>) => k.toggle('sp-1'), ['ohne', 'sp-1']],
      ['gesucht', (k: ReturnType<typeof useKlappen>) => k.showSuche('sp-1'), ['ohne', 'sp-1']],
    ])('nicht mehr, wenn inzwischen jemand %s hat', (_, griff, soll) => {
      const k = spaet();
      act(() => griff(k.result.current));
      k.rerender({ vorgabe: ['sp-2'] });
      expect(offen(k)).toEqual(soll);
    });

    it('nicht mehr, wenn inzwischen ein Finger oder der Fokus auf der Tafel steht', () => {
      document.body.innerHTML =
        '<div class="ll-kraefte"><button>innen</button></div><button>außen</button>';
      const [innen, aussen] = document.querySelectorAll('button');
      const nach = (tu: () => void) => {
        const k = spaet();
        act(tu);
        k.rerender({ vorgabe: ['sp-2'] });
        k.unmount();
        return offen(k);
      };
      const finger = (wo: Element) => () =>
        void wo.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(nach(finger(innen))).toEqual(['ohne']);
      expect(nach(() => innen.focus())).toEqual(['ohne']);
      innen.blur();
      expect(nach(finger(aussen))).toEqual(['sp-2']);
      expect(nach(() => aussen.focus())).toEqual(['sp-2']);
      // Stand er schon dort, bevor es etwas aufzuklappen gab, zählt es genauso.
      innen.focus();
      expect(nach(() => undefined)).toEqual(['ohne']);
      document.body.innerHTML = '';
    });

    it('nicht mehr, wenn schon gerollt ist oder eine Frage gewählt', () => {
      vi.stubGlobal('scrollY', 240);
      const gerollt = spaet();
      vi.unstubAllGlobals();
      gerollt.rerender({ vorgabe: ['sp-2'] });
      expect(offen(gerollt)).toEqual(['ohne']);
      const gefragt = renderKlappen({
        vorgabe: ['ohne'],
        isVollstaendig: false,
        frage: 'unbekannt',
      });
      gefragt.rerender({ vorgabe: ['sp-2'] });
      expect(offen(gefragt)).toEqual(['ohne']);
    });

    it('nicht mehr, wenn inzwischen jemand eine Akte geöffnet hat', () => {
      const k = spaet();
      k.rerender({ vorgabe: ['ohne'], isVollstaendig: false, hasAkte: true });
      k.rerender({ vorgabe: ['sp-2'], hasAkte: true });
      expect(offen(k)).toEqual(['ohne']);
    });

    it('der Abschnitt der Akte aus einem Link bleibt dabei offen', () => {
      const link = { hasAkte: true, vorgabe: ['ohne'], gewaehlt: 'ohne' };
      const k = renderKlappen({ ...link, isVollstaendig: false });
      k.rerender({ ...link, vorgabe: ['sp-2'], gewaehlt: 'sp-1' });
      expect(offen(k).sort()).toEqual(['sp-1', 'sp-2']);
    });
  });

  describe('eine Frage', () => {
    const frage = (key: string, ...passend: string[]) => ({ key, passend });
    const offen = (k: ReturnType<typeof renderKlappen>) => [...k.result.current.offen].sort();

    it('klappt auf, was passt, und zu, was „0 passen“ hat; „Alle zeigen“ stellt es wie vorher', () => {
      const k = start(['sp-1', 'sp-2']);
      act(() => k.result.current.toggle('ohne'));
      expect(offen(k)).toEqual(['ohne', 'sp-1', 'sp-2']);
      k.rerender({ vorgabe: ['sp-1'], frage: 'unbekannt' });
      expect(offen(k)).toEqual(['ohne', 'sp-1', 'sp-2']);
      k.rerender({ vorgabe: ['sp-1'], frage: frage('erwartet', 'sp-3') });
      expect(offen(k)).toEqual(['sp-3']);
      k.rerender({ vorgabe: ['sp-1'], frage: frage('auftrag', 'sp-2') });
      expect(offen(k)).toEqual(['sp-2']);
      k.rerender({ vorgabe: ['sp-1'] });
      expect(offen(k)).toEqual(['ohne', 'sp-1', 'sp-2']);
    });

    it('ändert nichts, wenn sich nur die Treffer ändern, und lässt von Hand klappen', () => {
      const k = start(['sp-1']);
      k.rerender({ vorgabe: ['sp-1'], frage: frage('erwartet', 'sp-2') });
      act(() => k.result.current.toggle('sp-1'));
      k.rerender({ vorgabe: ['sp-1'], frage: frage('erwartet', 'sp-3') });
      expect(offen(k)).toEqual(['sp-1', 'sp-2']);
    });

    it('lässt den Abschnitt der gewählten Einheit offen', () => {
      const k = start(['sp-1'], 'sp-1');
      k.rerender({ vorgabe: ['sp-1'], gewaehlt: 'sp-1', frage: frage('erwartet', 'sp-2') });
      expect(offen(k)).toEqual(['sp-1', 'sp-2']);
    });

    it('aus einem Link wartet, bis die Tafel steht, und schlägt die Vorgabe', () => {
      const k = renderKlappen({ vorgabe: null, frage: frage('erwartet', 'sp-2') });
      expect(offen(k)).toEqual([]);
      k.rerender({ vorgabe: ['sp-1'], frage: frage('erwartet', 'sp-2') });
      expect(offen(k)).toEqual(['sp-2']);
      k.rerender({ vorgabe: ['sp-1'] });
      expect(offen(k)).toEqual(['sp-1']);
    });
  });
});
