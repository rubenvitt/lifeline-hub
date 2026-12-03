import type { APIResponse, Route } from '@playwright/test';

/**
 * `route.fetch()` mit der Herkunft, die der Browser selbst meldet (LLH-2190, ADR-0141).
 *
 * Playwright reicht beim Umweg die Köpfe der Seite weiter, aber kein Fetch Metadata: `Origin`
 * kommt mit, `Sec-Fetch-Site` nicht. Hinter dem Vite-Proxy (`changeOrigin: true`) passt `Origin`
 * nicht zum umgeschriebenen `Host`, und die Herkunftsprüfung (`src/origin_check.rs`) weist jede
 * schreibende Anfrage mit 403 ab. Der Browser selbst schickt `same-origin`; dasselbe trägt der
 * Umweg nach. Lesende Anfragen prüft die Schicht nicht, für sie ist es gleich.
 */
export function durchreichen(route: Route): Promise<APIResponse> {
  return route.fetch({
    headers: { ...route.request().headers(), 'sec-fetch-site': 'same-origin' },
  });
}
