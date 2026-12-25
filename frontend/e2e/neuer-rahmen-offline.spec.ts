import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { anmeldenAls, anmeldenAlsAdmin, benutzerAnlegen, mitgliedEintragen } from './rollen-kern';

// Der neue Einsatzrahmen ohne Netz (Lebenslinie, ADR-0196): Kaltstart in einer Übung, der Rahmen
// steht wieder da und hat seine Schrift. Sein Chunk liegt im Precache. DINish liegt dort wie jede
// Schrift der App nicht: der Server liefert sie `immutable` aus (`src/static_files.rs`), sie kommt
// ohne Netz aus dem HTTP-Cache. Einen Laufzeit-Cache im Service Worker braucht sie deshalb nicht.
//
// PROD-BUNDLE nötig wie in `lagekarte-offline-precache.spec.ts` (dort die Herleitung). Ohne
// `dist/sw.js` laut übersprungen.
//
// Mutationsprobe: vor (3) den HTTP-Cache per CDP leeren (`Network.clearBrowserCache`) → die Schrift
// steht ohne Netz auf `error`.

const distPfad = fileURLToPath(new URL('../dist', import.meta.url));
const swPfad = `${distPfad}/sw.js`;
const bundleFehlt = !existsSync(swPfad);
const lauf = process.env.LIFELINE_E2E_LAUF;
const backendUrl = lauf
  ? `http://127.0.0.1:${(JSON.parse(lauf) as { backendPort: number }).backendPort}`
  : '';

test.use({ baseURL: backendUrl || undefined });

test('Kaltstart ohne Netz: der neue Rahmen steht mit seiner Schrift', async ({ page }) => {
  if (bundleFehlt) {
    console.warn(`ÜBERSPRUNGEN: ${swPfad} fehlt — vorher 'pnpm -C frontend build'.`);
  }
  test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

  // (0) Die Schrift liegt im Bau, aber nicht im Precache-Manifest.
  const schrift = readdirSync(`${distPfad}/assets`).find((n) => /^dinish-.*\.woff2$/.test(n));
  expect(schrift, 'keine dinish-*.woff2 in dist/assets').toBeDefined();
  expect(readFileSync(swPfad, 'utf8')).not.toContain(schrift!);

  // (1) Eine Übung und ein eigenes Konto mit Schalter: der Admin ist allen Fällen gemeinsam.
  await anmeldenAlsAdmin(page, { startseite: false });
  const angelegt = await page.request.post('/api/incidents', {
    data: { bezeichnung: 'E2E neuer Rahmen', einsatzart: 'uebung' },
  });
  expect(angelegt.ok(), await angelegt.text()).toBe(true);
  const einsatzId = ((await angelegt.json()) as { id: number }).id;
  const konto = await benutzerAnlegen(page, 'fuehrungspersonal');
  await mitgliedEintragen(page, String(einsatzId), konto.id, 'fuehrungspersonal');
  const schalter = await page.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });

  // (2) Online öffnen, bis der Service Worker zuständig ist (`prompt` kontrolliert erst eine
  //     Seite, die nach der Aktivierung lädt) und der Einsatz auf der Platte liegt.
  const einsatzname = page.locator('[data-lfh="ll-rahmen-kopf"] .ll-rahmen-einsatz');
  const schriftStand = () =>
    page.evaluate(() => [...document.fonts].find((f) => f.family === 'DINish')?.status ?? 'fehlt');
  await page.goto(`/einsaetze/${einsatzId}/etb`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => (navigator.serviceWorker.controller ? 'ja' : 'nein')), {
      timeout: 20_000,
      message: 'Service Worker wird nie zuständig',
    })
    .toBe('ja');
  await expect(einsatzname).toHaveText('E2E neuer Rahmen');
  await expect.poll(schriftStand).toBe('loaded');
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<boolean>((fertig) => {
              const anfrage = indexedDB.open('lifeline-lagebild');
              anfrage.onerror = () => fertig(false);
              anfrage.onsuccess = () => {
                const db = anfrage.result;
                if (!db.objectStoreNames.contains('stand')) {
                  db.close();
                  return fertig(false);
                }
                const lesen = db.transaction('stand').objectStore('stand').get('client');
                lesen.onsuccess = () => {
                  db.close();
                  fertig(JSON.stringify(lesen.result ?? '').includes('E2E neuer Rahmen'));
                };
              };
            }),
        ),
      { timeout: 20_000, message: 'der Einsatz liegt nicht im vorgehaltenen Lagebild' },
    )
    .toBe(true);

  // (3) Netz weg, Gegenkontrolle, Kaltstart nach einer Pause: Die Uhr steht fünf Minuten weiter,
  //     sonst gälte der Stand noch als frisch (10 s), und die App fragte den Server gar nicht.
  await page.context().setOffline(true);
  const gegen = await page.evaluate(() =>
    fetch('/api/health', { cache: 'no-store' }).then(
      (a) => `beantwortet ${a.status}`,
      () => 'gescheitert',
    ),
  );
  expect(gegen, 'offline muss /api/health scheitern').toBe('gescheitert');
  const kopf = `/api/incidents/${einsatzId}`;
  const fehlversuche = new Map([
    [kopf, 0],
    [`${kopf}/module-access`, 0],
  ]);
  page.on('requestfailed', (anfrage) => {
    const pfad = new URL(anfrage.url()).pathname;
    if (fehlversuche.has(pfad)) fehlversuche.set(pfad, fehlversuche.get(pfad)! + 1);
  });
  await page.clock.install({ time: new Date(Date.now() + 5 * 60_000) });
  await page.reload();
  await expect(einsatzname).toHaveText('E2E neuer Rahmen');
  await expect.poll(schriftStand).toBe('loaded');
  // Er steht auch noch, wenn die Abrufe endgültig gescheitert sind (ein Versuch, zwei
  // Wiederholungen). Die Freigaben fragt nur der Rahmen selbst ab.
  await expect
    .poll(() => Math.min(...fehlversuche.values()), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(3);
  await expect(einsatzname).toHaveText('E2E neuer Rahmen');
  await expect(page.getByRole('heading', { name: 'ETB' })).toBeVisible();
  await expect(page.getByText('Einsatz konnte nicht geladen werden')).toHaveCount(0);
  await page.context().setOffline(false);
});
