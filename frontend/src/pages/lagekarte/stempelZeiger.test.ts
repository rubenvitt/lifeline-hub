import { describe, expect, it } from 'vitest';
import { wortkatalog } from '../../zeichen/wortkatalog';
import { stempelZeiger } from './stempelZeiger';

describe('stempelZeiger (LLH-2575)', () => {
  const rtw = wortkatalog().find((e) => e.id === 'rtw')!.zeichenSpec;

  it('ist das Zeichen halbdurchsichtig mit Hotspot in der Mitte und Fadenkreuz als Rückfall', () => {
    const wert = stempelZeiger(rtw, 'light');
    expect(wert).toMatch(/^url\("data:image\/svg\+xml;charset=utf-8,.+"\) 20 20, crosshair$/);
    const svg = decodeURIComponent(wert.slice(wert.indexOf(',') + 1, wert.indexOf('")')));
    expect(svg).toContain('<svg opacity="0.6" ');
  });

  it('auf dunkler Grundlage ein anderes Bild (Render-Theme dark)', () => {
    expect(stempelZeiger(rtw, 'dark')).not.toBe(stempelZeiger(rtw, 'light'));
  });
});
