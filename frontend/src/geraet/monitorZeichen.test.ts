import { describe, expect, it, vi } from 'vitest';
import {
  MONITOR_ZEICHEN_EBENE,
  MONITOR_ZEICHEN_QUELLE,
  monitorZeichenDaten,
  sorgeFuerZeichenEbene,
} from './monitorZeichen';

/** Taktische Zeichen der Monitorkarte (LLH-2383). */
const SPEC = JSON.stringify({ v: 1, spec: { kind: 'formation' } });

describe('monitorZeichenDaten', () => {
  it('je Zeichen ein Punkt mit Bildschlüssel, die Zeichnung in der Registry', () => {
    const { fc, registry } = monitorZeichenDaten(
      [{ id: 3, lat: 52.5, lon: 13.4, zeichen_spec: SPEC }],
      'light',
    );
    expect(fc.features).toHaveLength(1);
    const [f] = fc.features;
    expect(f.geometry.coordinates).toEqual([13.4, 52.5]);
    expect(f.properties.id).toBe(3);
    expect(f.properties.icon.startsWith('ez|')).toBe(true);
    expect(f.properties.icon.startsWith('ez|dark|')).toBe(false);
    expect(registry.has(f.properties.icon)).toBe(true);
    // Kein Name: die Features tragen nur Kennung und Bild.
    expect(Object.keys(f.properties).sort()).toEqual(['icon', 'id']);
  });

  it('auf dunkler Grundlage mit dem Bildschlüssel des Render-Themes dark (LLH-1141)', () => {
    const { fc, registry } = monitorZeichenDaten(
      [{ id: 3, lat: 52.5, lon: 13.4, zeichen_spec: SPEC }],
      'dark',
    );
    const icon = fc.features[0].properties.icon;
    expect(icon.startsWith('ez|dark|')).toBe(true);
    expect(registry.has(icon)).toBe(true);
  });

  it('gleiche Zeichen teilen sich ein Bild, eine unlesbare Spec wird zum Platzhalter', () => {
    const { fc, registry } = monitorZeichenDaten(
      [
        { id: 1, lat: 52.5, lon: 13.4, zeichen_spec: SPEC },
        { id: 2, lat: 52.6, lon: 13.5, zeichen_spec: SPEC },
        { id: 3, lat: 52.7, lon: 13.6, zeichen_spec: 'kein json' },
      ],
      'light',
    );
    expect(fc.features).toHaveLength(3);
    expect(fc.features[0].properties.icon).toBe(fc.features[1].properties.icon);
    expect(fc.features[2].properties.icon).not.toBe(fc.features[0].properties.icon);
    expect(registry.size).toBe(2);
  });
});

describe('sorgeFuerZeichenEbene', () => {
  function karte() {
    const quellen = new Set<string>();
    const ebenen = new Set<string>();
    return {
      quellen,
      ebenen,
      getSource: vi.fn((id: string) => (quellen.has(id) ? {} : undefined)),
      addSource: vi.fn((id: string) => quellen.add(id)),
      getLayer: vi.fn((id: string) => (ebenen.has(id) ? {} : undefined)),
      addLayer: vi.fn((l: { id: string }) => ebenen.add(l.id)),
      moveLayer: vi.fn(),
    };
  }
  const leer = { type: 'FeatureCollection' as const, features: [] };

  it('legt Quelle und Symbol-Ebene einmal an, danach legt es die Ebene nach oben', () => {
    const k = karte();
    sorgeFuerZeichenEbene(k as never, leer);
    expect(k.addSource).toHaveBeenCalledWith(MONITOR_ZEICHEN_QUELLE, expect.anything());
    expect(k.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: MONITOR_ZEICHEN_EBENE,
        type: 'symbol',
        layout: expect.objectContaining({ 'icon-image': ['get', 'icon'] }),
      }),
    );
    sorgeFuerZeichenEbene(k as never, leer);
    expect(k.addSource).toHaveBeenCalledTimes(1);
    expect(k.addLayer).toHaveBeenCalledTimes(1);
    expect(k.moveLayer).toHaveBeenCalledWith(MONITOR_ZEICHEN_EBENE);
  });
});
