/**
 * Bezugswege der Helfer-App für die Weiche `/helfer` (LLH-2373, ADR-0150, LLH-2384, ADR-0154,
 * `docs/betrieb/helfer-app.md`, „Bezug und Installation“).
 *
 * - iPhone auf einem stabilen Server: der App Store („nicht gelistet“, nur über diesen Link), sobald
 *   Apple die App freigegeben hat. Bis dahin und auf Alpha- und Beta-Servern TestFlight.
 * - iPhone sonst: der öffentliche Link der TestFlight-Gruppe „Extern“. Ihn vergibt Apple beim ersten
 *   Einschalten (`scripts/ios/testflight-verteilen.mjs --app helfer` schreibt ihn in die
 *   Zusammenfassung des Laufs); danach bleibt er fest und steht hier. Solange er fehlt, zeigt die
 *   Weiche nur den Text.
 * - Android: die feste APK des Kanal-Releases, das zum Stand dieses Servers passt (Alpha-Server →
 *   `android-helfer-alpha`). Ein Stand außerhalb der drei Kanäle bekommt keinen Link.
 */

/** Öffentlicher TestFlight-Link der Gruppe „Extern“; `null`, bis Apple ihn vergeben hat. */
export const HELFER_TESTFLIGHT_LINK: string | null = null;

/**
 * Link der App im App Store (`https://apps.apple.com/app/id6838950939`, nicht gelistet); `null`,
 * bis Apple die erste Version freigegeben hat, damit die Seite keinen toten Link zeigt.
 */
export const HELFER_APPSTORE_LINK: string | null = null;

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

/** App-Store-Link nur für einen stabilen Server, sonst `null` (dann gilt TestFlight). */
export function helferAppStoreLink(
  version: string,
  link: string | null = HELFER_APPSTORE_LINK,
): string | null {
  return link && helferKanal(version) === 'stabil' ? link : null;
}
