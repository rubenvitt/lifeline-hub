/**
 * Bezugswege der Helfer-App für die Weiche `/helfer` (LLH-2373, ADR-0150,
 * `docs/betrieb/helfer-app.md`, „Bezug und Installation“).
 *
 * - iPhone: der öffentliche Link der TestFlight-Gruppe „Extern“. Ihn vergibt Apple beim ersten
 *   Einschalten (`scripts/ios/testflight-verteilen.mjs --app helfer` schreibt ihn in die
 *   Zusammenfassung des Laufs); danach bleibt er fest und steht hier (LLH-2400). Ohne Link zeigte
 *   die Weiche nur den Text.
 * - Android: die feste APK des Kanal-Releases, das zum Stand dieses Servers passt (Alpha-Server →
 *   `android-helfer-alpha`). Ein Stand außerhalb der drei Kanäle bekommt keinen Link.
 */

/** Öffentlicher TestFlight-Link der Gruppe „Extern“ (App „Lifeline Helfer“, LLH-2400). */
export const HELFER_TESTFLIGHT_LINK: string | null = 'https://testflight.apple.com/join/BHQQMKzq';

const RELEASES = 'https://github.com/rubenvitt/lifeline-hub/releases/download';

export type HelferKanal = 'alpha' | 'beta' | 'stabil';

/** Kanal zur Version des Servers (`1.0.0-alpha.211` → alpha, `1.0.0` → stabil). */
export function helferKanal(version: string): HelferKanal | null {
  const treffer = /^\d+\.\d+\.\d+(?:-(alpha|beta)\.\d+)?$/.exec(version);
  if (!treffer) return null;
  return (treffer[1] as 'alpha' | 'beta' | undefined) ?? 'stabil';
}

/** Feste APK des passenden Kanals, `null` ohne Kanal. */
export function helferApkLink(version: string): string | null {
  const kanal = helferKanal(version);
  return kanal ? `${RELEASES}/android-helfer-${kanal}/lifeline-helfer.apk` : null;
}
