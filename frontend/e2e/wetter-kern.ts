import type { Page } from '@playwright/test';

/**
 * Stellt das Wetter des Einsatzes auf „keine Warnung“. Ohne das fragt das Backend für einen
 * verorteten Einsatzort Bright Sky: an einem Tag mit amtlicher Unwetterwarnung steht dann ein Alarm
 * in der Handy-Leiste, und die deckt unter `md` das unterste Ziel, das ein Test antippt (LLH-2523).
 * Vor dem ersten `page.goto` in den Einsatz aufrufen.
 */
export async function stelleWetterOhneWarnung(page: Page, einsatzId: string | number) {
  await page.route(`**/api/incidents/${einsatzId}/weather`, (route) =>
    route.fulfill({
      json: {
        warnungen: { zustand: 'ok', abgerufen_at: new Date().toISOString(), daten: [] },
        vorhersage: { zustand: 'ausfall' },
        aktuell: { zustand: 'ausfall' },
      },
    }),
  );
}
