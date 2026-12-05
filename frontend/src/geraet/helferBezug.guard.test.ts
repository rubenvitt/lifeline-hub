import { describe, expect, it } from 'vitest';
import seite from '../../../website/src/daten/helfer-app.json';
import {
  HELFER_APPSTORE_LINK,
  HELFER_KANAELE,
  HELFER_TESTFLIGHT_LINK,
  helferApkLinkFuerKanal,
} from './helferBezug';

/**
 * Wächter der Bezugswege auf der Website (LLH-2385, LLH-2406, `website/AGENTS.md`, „Kopien statt
 * zweiter Quelle“).
 *
 * ── Warum ──────────────────────────────────────────────────────────────────────
 * Die Seite „Helfer-App“ (`/helfer-app/`) baut ohne die App und führt die Links deshalb als Kopie
 * (`website/src/daten/helfer-app.json`). Quelle ist `helferBezug.ts` (ADR-0150). Ein QR-Code auf
 * einem verteilten Blatt, der auf einen alten Link zeigt, fällt erst beim Scannen auf.
 *
 * ── Was er prüft ───────────────────────────────────────────────────────────────
 * Derselbe TestFlight-Link, derselbe App-Store-Link (`null`, bis Apple die App freigegeben hat;
 * die Seite zeigt den Weg erst mit Link) und je Kanal dieselbe feste APK, in der Reihenfolge
 * `HELFER_KANAELE`.
 *
 * Gelesen wird die JSON-Datei (Vitest übersetzt keine `.ts` unter `website/`, siehe
 * `websiteModule.guard.test.ts`).
 */
describe('Bezugswege der Website (LLH-2385)', () => {
  it('gleichen helferBezug.ts', () => {
    expect(seite.testflight).toBe(HELFER_TESTFLIGHT_LINK);
    expect(seite.appstore).toBe(HELFER_APPSTORE_LINK);
    expect(seite.android.map(({ kanal, url }) => ({ kanal, url }))).toEqual(
      HELFER_KANAELE.map((kanal) => ({ kanal, url: helferApkLinkFuerKanal(kanal) })),
    );
  });
});
