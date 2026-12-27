import type { APIResponse, Page, Route } from '@playwright/test';

/**
 * `route.fetch()` mit der Herkunft, die der Browser selbst meldet (LLH-2190, ADR-0141).
 *
 * Playwright reicht beim Umweg die Köpfe der Seite weiter, aber kein Fetch Metadata: `Origin`
 * kommt mit, `Sec-Fetch-Site` nicht. Hinter dem Vite-Proxy (`changeOrigin: true`) passt `Origin`
 * nicht zum umgeschriebenen `Host`, und die Herkunftsprüfung (`crates/lifeline-fachmodule/src/origin_check.rs`) weist jede
 * schreibende Anfrage mit 403 ab. Der Browser selbst schickt `same-origin`; dasselbe trägt der
 * Umweg nach. Lesende Anfragen prüft die Schicht nicht, für sie ist es gleich.
 */
export function durchreichen(route: Route): Promise<APIResponse> {
  return route.fetch({
    headers: { ...route.request().headers(), 'sec-fetch-site': 'same-origin' },
  });
}

/**
 * Die API-Antworten tragen im `Date`-Kopf die gestellte Uhr (LLH-2417): Die Seite rechnet nach
 * der Serveruhr (`offline/serveruhr.ts`) und misst sie am `Date`-Kopf jeder eigenen Antwort.
 * Stünde dort die echte Zeit, rechnete sie eine mit `page.clock` gestellte Uhr auf die echte
 * zurück. Nur der Pfad `/api/` (`**\/api/**` träfe auch die Module unter `src/api/`), der
 * Live-Strom misst nicht und geht unverändert durch. `zeit` liefert die gestellte Zeit beim
 * Empfang der Antwort.
 */
export async function serveruhrGestellt(page: Page, zeit: () => Date): Promise<void> {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      if (route.request().headers()['accept']?.includes('text/event-stream')) {
        await route.continue();
        return;
      }
      let antwort;
      let body;
      try {
        antwort = await durchreichen(route);
        // Den Körper hier holen, nicht per `response` an `fulfill` übergeben (LLH-2519): dann
        // liest Playwright ihn erst beim Ausliefern aus dem Speicher von `context.request`. Den
        // leert `context.close()` am Testende als ERSTES, vor dem Schließen der Seite; ein
        // Handler, der genau dann ausliefert, scheiterte mit „Fetch response has been disposed“
        // und machte einen grünen Test rot. Mit dem Körper in der Hand hängt das Ausliefern
        // nicht mehr an diesem Speicher.
        body = await antwort.body();
      } catch {
        // Ein Abriss beim Umweg ist Netz, nicht Prüfgegenstand: die Seite bekommt ihn wie echt.
        await route.abort('connectionreset').catch(() => {});
        return;
      }
      await route.fulfill({
        response: antwort,
        body,
        headers: { ...antwort.headers(), date: zeit().toUTCString() },
      });
    },
  );
}
