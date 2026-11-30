import { describe, expect, it } from 'vitest';

// Liegt außerhalb von `src/`, damit `tsc -b` in `vite.config.ts` nichts danebenschreibt.
import { vorlaufAssetPfad, vorlaufEinsetzen } from '../../scripts/vorlauf-einsetzen.mjs';

/**
 * Das Vite-Plugin `vorlaufSkript()` (LLH-2191, ADR-0117) baut Pfad und Tag mit diesen Funktionen.
 * Liegt das Skript nicht unter `assets/`, fehlt es in `/api/shell`, und die iOS-Hülle hinge beim
 * Start ohne Server am synchronen Skript (ADR-0082, `Vorrat.swift`, `isAssetPfad`).
 */
describe('vorlaufAssetPfad', () => {
  it('liegt gehasht unter assets/ und besteht die Prüfung der iOS-Hülle', () => {
    const pfad = vorlaufAssetPfad('0123456789abcdef');
    expect(pfad).toBe('assets/vorlauf-01234567.js');
    expect(pfad).toMatch(/^assets\/[A-Za-z0-9._-]+$/);
  });
});

describe('vorlaufEinsetzen', () => {
  const html = [
    '<head>',
    '    <title>lifeline-hub</title>',
    '    <link rel="stylesheet" href="/assets/x.css" />',
    '  </head>',
    '  <body><script type="module" src="/src/main.tsx"></script></body>',
  ].join('\n');

  it('setzt ein klassisches Skript direkt hinter den Titel, vor Stylesheets und Modul-Einstieg', () => {
    const neu = vorlaufEinsetzen(html, '/assets/vorlauf-01234567.js');
    const tag = '<script src="/assets/vorlauf-01234567.js"></script>';
    expect(neu).toContain(`</title>\n    ${tag}`);
    expect(neu.indexOf(tag)).toBeLessThan(neu.indexOf('<link rel="stylesheet"'));
    expect(neu.indexOf(tag)).toBeLessThan(neu.indexOf('type="module"'));
    expect(neu).not.toMatch(/vorlauf[^"]*"[^>]*\b(type|defer|async)\b/);
  });

  it('bricht ab, wenn index.html keinen Titel hat', () => {
    expect(() => vorlaufEinsetzen('<head></head>', '/assets/v.js')).toThrow(/<\/title>/);
  });
});
