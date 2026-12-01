import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Kein Inline-Skript in `index.html` (LLH-2191, ADR-0127): die App-CSP erlaubt Skripte nur vom
 * eigenen Server (`script-src 'self'`). Theme und Helligkeit setzt deshalb das Vorlauf-Skript
 * `vorlauf.js`; das Vite-Plugin `vorlaufSkript()` gibt es gehasht unter `assets/` aus, damit es
 * im Vorrat von Service Worker und iOS-Hülle liegt (`/api/shell`, ADR-0082).
 */
describe('Vorlauf-Skript statt Inline-Skript (LLH-2191)', () => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
  const vorlauf = readFileSync(resolve(__dirname, 'vorlauf.js'), 'utf8');
  const viteConfig = readFileSync(resolve(__dirname, '../../vite.config.ts'), 'utf8');

  it('index.html enthält kein Inline-Skript', () => {
    // Groß und klein: HTML-Tags kennen keine Schreibweise, `<SCRIPT>` wäre genauso ein Skript
    // (CodeQL js/bad-tag-filter, Alert #73, LLH-2350).
    const tags = html.match(/<script\b[^>]*>/gi) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toMatch(/\bsrc=/i);
  });

  it('das Vorlauf-Skript setzt Theme und Helligkeit', () => {
    expect(vorlauf).toContain("localStorage.getItem('lifeline-hub.theme')");
    expect(vorlauf).toContain("localStorage.getItem('lifeline-hub.helligkeit')");
  });

  it('vite.config bindet das Plugin ein', () => {
    expect(viteConfig).toContain('vorlaufSkript()');
  });
});
