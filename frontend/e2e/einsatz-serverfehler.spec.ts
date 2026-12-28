import { expect, test, type Page, type Route } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Server gestört, Einsatz offen (LLH-2673, `offline/AGENTS.md`, „Ein Fehler mit Daten ist ein
 * Stand“): Antwortet der Server mit 500 oder seiner eigenen 503 (Überlast), bleibt der vorgehaltene
 * Einsatz lesbar, und der Kopf sagt „Server antwortet nicht richtig“ mit dem Stand. Ohne Stand
 * steht die Fehlerseite wie bisher, eine Ablehnung (404) nimmt den Inhalt weg.
 *
 * Der „andere Schirm“ schreibt über die API derselben Sitzung (`page.request` geht an
 * `page.route` vorbei); sein Live-Ereignis stößt die Abrufe an, die hier scheitern.
 *
 * Mutationsprobe: `isNichtGeladen` wieder mit `!istVerbindungsfehler` statt `istAblehnung` →
 * der Einsatz verschwindet hinter „Einsatz konnte nicht geladen werden“, beide Fälle rot.
 */

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const VORHER = 'Serverprobe vorher';
const SACKGASSE = 'Einsatz konnte nicht geladen werden';

async function anlegen(page: Page): Promise<number> {
  await anmeldenPerApi(page, 'admin', PW);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Serverfehler ${Date.now()}` },
  });
  expect(antwort.ok()).toBeTruthy();
  const id = (await antwort.json()).id as number;
  await eintragen(page, id, VORHER);
  return id;
}

async function eintragen(page: Page, id: number, inhalt: string) {
  const antwort = await page.request.post(`/api/incidents/${id}/etb`, {
    data: { typ: 'meldung', inhalt, von: 'ELW 1', an: 'Leitstelle' },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
}

/** Öffnet das ETB und wartet, bis der Live-Strom steht und der Eintrag da ist. */
async function oeffnen(page: Page, id: number) {
  const strom = page.waitForResponse(
    (r) => r.url().endsWith(`/api/incidents/${id}/live`) && r.status() === 200,
  );
  await page.goto(`/einsaetze/${id}/etb`);
  await strom;
  await expect(page.getByText(VORHER)).toBeVisible();
}

/** Jeder GET auf den Einsatz und seine Daten antwortet so; der Live-Strom bleibt. */
async function serverAntwortet(page: Page, id: number, status: number, body: unknown) {
  const pfad = `/api/incidents/${id}`;
  await page.route(
    (url) =>
      (url.pathname === pfad || url.pathname.startsWith(`${pfad}/`)) &&
      !url.pathname.endsWith('/live'),
    (route: Route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
        : route.fallback(),
  );
  return () => page.unrouteAll({ behavior: 'wait' });
}

/** Ein anderer Schirm ändert den Einsatz und schreibt ins ETB: Kopf und Liste laden neu. */
async function andererSchirm(page: Page, id: number, inhalt: string) {
  const kopf = page.waitForRequest(
    (r) => new URL(r.url()).pathname === `/api/incidents/${id}` && r.method() === 'GET',
  );
  const umbenannt = await page.request.patch(`/api/incidents/${id}`, {
    data: { bezeichnung: `E2E Serverfehler umbenannt ${Date.now()}` },
  });
  expect(umbenannt.ok(), await umbenannt.text()).toBeTruthy();
  await eintragen(page, id, inhalt);
  await kopf;
}

test.describe('Server gestört bei offenem Einsatz', () => {
  for (const [fall, status, body] of [
    ['500', 500, { error: 'interner Fehler' }],
    ['eigene 503 bei Überlast', 503, { error: 'Server überlastet' }],
  ] as const) {
    test(`${fall}: der Einsatz bleibt, der Kopf nennt den Stand`, async ({ page }) => {
      const id = await anlegen(page);
      await oeffnen(page, id);

      const freigeben = await serverAntwortet(page, id, status, body);
      await andererSchirm(page, id, 'Serverprobe während der Störung');

      const hinweis = page.locator('[data-lfh="stand-server"]');
      await expect(hinweis).toContainText(/Server antwortet nicht richtig · Stand \d{4}/);
      await expect(page.getByText(VORHER)).toBeVisible();
      await expect(page.getByText(SACKGASSE)).toHaveCount(0);
      await expect(page.getByText('Stand womöglich veraltet')).toHaveCount(0);

      // Zurück: „Erneut abrufen“ holt den Stand, der Hinweis geht.
      await freigeben();
      await hinweis.getByRole('button', { name: 'Erneut abrufen' }).click();
      await expect(page.getByText('Serverprobe während der Störung')).toBeVisible();
      await expect(hinweis).toHaveCount(0);
    });
  }

  test('ohne Stand steht die Fehlerseite wie bisher', async ({ page }) => {
    const id = await anlegen(page);
    await serverAntwortet(page, id, 500, { error: 'interner Fehler' });
    await page.goto(`/einsaetze/${id}/etb`);
    await expect(page.getByText(SACKGASSE)).toBeVisible();
    await expect(page.locator('[data-lfh="stand-server"]')).toHaveCount(0);
  });

  test('eine Ablehnung (404) nimmt den Inhalt weg', async ({ page }) => {
    const id = await anlegen(page);
    await oeffnen(page, id);
    await serverAntwortet(page, id, 404, { error: 'nicht gefunden' });
    await andererSchirm(page, id, 'Serverprobe nach der Ablehnung');
    await expect(page.getByText('Einsatz nicht gefunden')).toBeVisible();
    await expect(page.getByText(VORHER)).toHaveCount(0);
  });
});
