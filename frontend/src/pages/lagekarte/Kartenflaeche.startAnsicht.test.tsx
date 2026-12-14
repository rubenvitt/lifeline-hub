import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { StyleSpecification } from 'maplibre-gl';

/**
 * Startansicht der Kartenfläche (LLH-2594): sie greift genau einmal je Karte, und eine Bedienung,
 * bevor sie entschieden ist, verbraucht sie. Die Karte ist ein Nachbau wie in
 * `Kartenflaeche.ressourcen.test.tsx`; `on` hält die Hörer fest, damit ein `movestart` mit
 * Bedienung ausgelöst werden kann.
 */
const karte = vi.hoisted(() => ({
  instanz: null as null | Record<string, ReturnType<typeof vi.fn>>,
  hoerer: {} as Record<string, ((e: unknown) => void)[]>,
}));

vi.mock('maplibre-gl', () => {
  class FakeMap {
    constructor() {
      karte.hoerer = {};
      const quellen = new Map<string, { setData: () => void }>();
      const ebenen = new Set<string>();
      const eigen: Record<string, unknown> = {
        get style() {
          return { _loaded: true };
        },
        on: (ev: string, a: unknown, b?: unknown) => {
          const cb = (typeof a === 'function' ? a : b) as (e: unknown) => void;
          (karte.hoerer[ev] ??= []).push(cb);
        },
        off: (ev: string, a: unknown, b?: unknown) => {
          const cb = typeof a === 'function' ? a : b;
          karte.hoerer[ev] = (karte.hoerer[ev] ?? []).filter((h) => h !== cb);
        },
        getSource: (id: string) => quellen.get(id),
        addSource: (id: string) => quellen.set(id, { setData: () => {} }),
        getLayer: (id: string) => (ebenen.has(id) ? {} : undefined),
        addLayer: (spec: { id: string }) => ebenen.add(spec.id),
        getCanvas: () => document.createElement('canvas'),
        getContainer: () => document.createElement('div'),
        getStyle: () => ({ layers: [] }),
        getLayersOrder: () => [...ebenen],
        once: (ev: string, cb: () => void) => {
          if (ev === 'style.load' || ev === 'load') cb();
        },
      };
      const proxy = new Proxy(eigen, {
        get(ziel, schluessel) {
          if (schluessel in ziel) return Reflect.get(ziel, schluessel);
          const spion = vi.fn();
          Reflect.set(ziel, schluessel, spion);
          return spion;
        },
      });
      karte.instanz = proxy as unknown as Record<string, ReturnType<typeof vi.fn>>;
      return proxy;
    }
  }
  class Leer {
    onAdd() {
      return document.createElement('div');
    }
    onRemove() {}
    remove() {}
    setLngLat() {
      return this;
    }
    addTo() {
      return this;
    }
    extend() {
      return this;
    }
  }
  const modul = {
    Map: FakeMap,
    AttributionControl: Leer,
    ScaleControl: Leer,
    Marker: Leer,
    LngLatBounds: Leer,
    setWorkerUrl: vi.fn(),
    setWorkerCount: vi.fn(),
    addProtocol: vi.fn(),
  };
  return { ...modul, default: modul };
});

vi.mock('./maplibreWorker', () => ({}));

import Kartenflaeche, { type KartenflaecheProps } from './Kartenflaeche';
import type { StartAnsicht } from './startAnsicht';

const STIL: StyleSpecification = { version: 8, sources: {}, layers: [] };
const RAHMEN: StartAnsicht = { art: 'rahmen', west: 9, sued: 52, ost: 9.5, nord: 52.4 };

function zeige(props: Partial<KartenflaecheProps> = {}) {
  const alle: KartenflaecheProps = { style: STIL, markers: [], ...props };
  const ansicht = render(<Kartenflaeche {...alle} />);
  return {
    neu: (mehr: Partial<KartenflaecheProps>) =>
      ansicht.rerender(<Kartenflaeche {...alle} {...mehr} />),
  };
}

const kamera = () => {
  const m = karte.instanz!;
  return m.fitBounds.mock.calls.length + m.jumpTo.mock.calls.length;
};

/** Eine Geste der Einsatzkraft: MapLibre setzt dann `originalEvent`. */
const geste = () => {
  for (const h of karte.hoerer.movestart ?? []) h({ originalEvent: new MouseEvent('mousedown') });
};

afterEach(() => {
  vi.clearAllMocks();
});

describe('Kartenflaeche: Startansicht (LLH-2594)', () => {
  it('passt den Rahmen ein, sobald er entschieden ist, und nur einmal', () => {
    const { neu } = zeige({ startAnsicht: undefined });
    expect(kamera()).toBe(0);

    neu({ startAnsicht: RAHMEN });
    expect(karte.instanz!.fitBounds).toHaveBeenCalledTimes(1);
    expect(karte.instanz!.fitBounds.mock.calls[0][0]).toEqual([
      [9, 52],
      [9.5, 52.4],
    ]);

    neu({ startAnsicht: { ...RAHMEN, ost: 10 } });
    expect(karte.instanz!.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('eine Bedienung vor dem Laden verbraucht die Startansicht: nichts zieht die Karte weg', () => {
    const onBedienung = vi.fn();
    const { neu } = zeige({ startAnsicht: undefined, onBedienung });

    geste();
    expect(onBedienung).toHaveBeenCalledTimes(1);

    neu({ startAnsicht: RAHMEN, onBedienung });
    expect(kamera()).toBe(0);
  });

  it('eine automatische Bewegung (Größenänderung) verbraucht sie nicht', () => {
    const { neu } = zeige({ startAnsicht: undefined });
    for (const h of karte.hoerer.movestart ?? []) h({});

    neu({ startAnsicht: RAHMEN });
    expect(karte.instanz!.fitBounds).toHaveBeenCalledTimes(1);
  });
});
