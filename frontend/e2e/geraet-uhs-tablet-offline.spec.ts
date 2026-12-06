import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * UHS-Tablet ohne Netz (LLH-2493, ADR-0165): ein gekoppeltes Tablet hält den engen Stand seiner
 * Ansicht und startet nach einem Neuladen ohne Netz wieder in seine Patientenliste. Eine Aufnahme
 * merkt es vor und sendet sie, sobald das Netz zurück ist. Der Widerruf räumt den Stand.
 *
 * Wie `lagebild-offline.spec.ts` gegen den Prod-Bundle mit Service Worker: nur er liefert die
 * Shell ohne Netz. Die Vorbedingungen sind Teil der Aussage: der Stand liegt auf der Platte,
 * BEVOR das Netz weggeht, und `/api/health` scheitert danach nachweislich.
 *
 * Mutationsprobe: in `offline/lagebildSitzung.ts` den Gerätezweig wieder auf „nichts halten“
 * gestellt (`binden` liefert für ein Gerät `false`) → schon die Vorbedingung bleibt rot: kein
 * Stand auf der Platte (gemessen 06.12.2026).
 */

const distPfad = fileURLToPath(new URL('../dist', import.meta.url));
const bundleFehlt = !existsSync(`${distPfad}/sw.js`);
const lauf = process.env.LIFELINE_E2E_LAUF;
const backendUrl = lauf
  ? `http://127.0.0.1:${(JSON.parse(lauf) as { backendPort: number }).backendPort}`
  : '';

test.use({ baseURL: backendUrl || undefined });

async function anlegen<T = { id: number }>(page: Page, pfad: string, data?: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, data === undefined ? {} : { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return (await antwort.json()) as T;
}

/** Service Worker aktiv UND zuständig (Muster und Begründung: `lagebild-offline.spec.ts`). */
async function serviceWorkerZustaendig(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          if (!reg) return 'keine Registrierung';
          if (reg.active?.state !== 'activated') return `Zustand ${reg.active?.state ?? 'ohne'}`;
          return navigator.serviceWorker.controller ? 'aktiv und zuständig' : 'nicht zuständig';
        }),
      { timeout: 30_000, message: 'Service Worker wird nie aktiv/zuständig' },
    )
    .toBe('aktiv und zuständig');
}

/** Kopf und Query-Keys des vorgehaltenen Stands; `null`, wo nichts liegt. */
async function vorgehalten(
  page: Page,
): Promise<{ ansicht: string | null; keys: unknown[][] | null }> {
  return page.evaluate(
    () =>
      new Promise<{ ansicht: string | null; keys: unknown[][] | null }>((fertig) => {
        const leer = { ansicht: null, keys: null };
        const anfrage = indexedDB.open('lifeline-lagebild');
        anfrage.onerror = () => fertig(leer);
        anfrage.onsuccess = () => {
          const db = anfrage.result;
          if (!db.objectStoreNames.contains('stand')) {
            db.close();
            fertig(leer);
            return;
          }
          const store = db.transaction('stand').objectStore('stand');
          const kopf = store.get('kopf');
          const client = store.get('client');
          client.onsuccess = () => {
            const k = kopf.result as { benutzer?: { geraet?: { ansicht: string } } } | undefined;
            const c = client.result as
              { clientState: { queries: { queryKey: unknown[] }[] } } | undefined;
            db.close();
            fertig({
              ansicht: k?.benutzer?.geraet?.ansicht ?? null,
              keys: c ? c.clientState.queries.map((q) => q.queryKey) : null,
            });
          };
          client.onerror = () => {
            db.close();
            fertig(leer);
          };
        };
      }),
  );
}

async function koppeln(page: Page, bezeichnung: string) {
  await anmeldenAlsAdmin(page);
  const e = (await anlegen(page, '/api/incidents', { bezeichnung })).id;
  const nord = await anlegen(page, `/api/incidents/${e}/uhs`, {
    typ: 'behandlungsplatz',
    bezeichnung: 'UHS Nord',
  });
  await anlegen(page, `/api/incidents/${e}/uhs/${nord.id}/status`, { status: 'aktiv' });
  await anlegen(page, `/api/incidents/${e}/persons`, {
    name: 'Wartender',
    sichtung: 'sk2',
    uhs_id: nord.id,
  });
  const kopplung = await anlegen<{ kopplung: { id: number }; code: { code: string } }>(
    page,
    `/api/incidents/${e}/devices`,
    { ansicht: 'uhs-tablet', uhs_id: nord.id, bezeichnung: 'Tablet 1' },
  );
  return { e, nord, kopplung };
}

test.describe('UHS-Tablet ohne Netz (LLH-2493)', () => {
  test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

  test('startet ohne Netz in seine Patientenliste und sendet eine Aufnahme nach', async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const { e, kopplung } = await koppeln(page, `E2E Tablet offline ${Date.now()}`);
    const kontext = await browser.newContext({
      baseURL: backendUrl,
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const tablet = await kontext.newPage();
    const seitenFehler: string[] = [];
    tablet.on('pageerror', (f) => seitenFehler.push(f.message));
    try {
      await tablet.goto(`/koppeln#${kopplung.code.code}`);
      await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
      await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/patienten$`));
      await serviceWorkerZustaendig(tablet);
      await expect(tablet.getByText('Wartender').first()).toBeVisible();

      // Vorbedingung: der Stand der Ansicht liegt auf der Platte, mit der Kopplung im Kopf, und
      // nichts außerhalb der Liste (kein Personendetail, kein ETB).
      await expect
        .poll(async () => (await vorgehalten(tablet)).keys?.map((k) => k[0]) ?? [], {
          timeout: 20_000,
        })
        .toEqual(expect.arrayContaining(['einsatz', 'einsatz-personen']));
      const stand = await vorgehalten(tablet);
      expect(stand.ansicht).toBe('uhs-tablet');
      expect(
        stand.keys!.map((k) => k[0]).filter((k) => k === 'einsatz-person' || k === 'etb'),
      ).toEqual([]);

      // Netz weg, nachweislich.
      await kontext.setOffline(true);
      expect(
        await tablet.evaluate(() =>
          fetch('/api/health', { cache: 'no-store' }).then(
            (a) => `beantwortet ${a.status}`,
            () => 'scheitert',
          ),
        ),
      ).toBe('scheitert');

      // Neu laden: dieselbe Liste, gekennzeichnet, kein „Kopplung beendet“.
      await tablet.goto(`/geraet/${e}/patienten`);
      await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/patienten$`));
      await expect(tablet.getByRole('heading', { level: 1, name: 'Patienten' })).toBeVisible();
      await expect(tablet.getByText('Wartender').first()).toBeVisible();
      await expect(tablet.getByText(/· offline$/).first()).toBeVisible();

      // Aufnahme ohne Netz: vorgemerkt, nicht verloren.
      const nav = tablet.getByRole('navigation', { name: 'Gerätenavigation' });
      await nav.getByRole('link', { name: 'Aufnahme' }).click();
      await tablet
        .locator('#sichtung')
        .getByRole('radio', { name: /^SK II,/ })
        .click();
      await tablet.getByRole('button', { name: 'Speichern und nächste' }).click();
      await expect(tablet.getByText(/vorgemerkt/i).first()).toBeVisible();

      // Netz zurück: die Aufnahme kommt am Server an.
      await kontext.setOffline(false);
      await expect
        .poll(
          async () => {
            const antwort = await page.request.get(`/api/incidents/${e}/persons`);
            return ((await antwort.json()) as unknown[]).length;
          },
          { timeout: 30_000 },
        )
        .toBe(2);
      expect(seitenFehler).toEqual([]);
    } finally {
      await kontext.close();
    }
  });

  test('nach dem Widerruf liegt kein Stand mehr auf dem Tablet', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { e, kopplung } = await koppeln(page, `E2E Tablet Widerruf ${Date.now()}`);
    const kontext = await browser.newContext({ baseURL: backendUrl });
    const tablet = await kontext.newPage();
    try {
      await tablet.goto(`/koppeln#${kopplung.code.code}`);
      await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
      await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/patienten$`));
      await expect(tablet.getByText('Wartender').first()).toBeVisible();
      await expect
        .poll(async () => (await vorgehalten(tablet)).ansicht, { timeout: 20_000 })
        .toBe('uhs-tablet');

      await anlegen(page, `/api/incidents/${e}/devices/${kopplung.kopplung.id}/revoke`);
      await expect(tablet).toHaveURL(/\/kopplung-beendet$/);
      await expect.poll(async () => (await vorgehalten(tablet)).ansicht).toBeNull();
      expect((await vorgehalten(tablet)).keys).toBeNull();
    } finally {
      await kontext.close();
    }
  });
});
