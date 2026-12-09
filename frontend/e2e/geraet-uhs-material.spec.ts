import { expect, test, type Page } from '@playwright/test';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Material im Feld am UHS-Tablet (LLH-2536, Entwurf LLH-2298 Weg A): das Tablet bucht eine
 * Entnahme ohne Menü über die Zähltaste, die Führung sieht den Rest sofort; ohne Netz merkt es
 * die Entnahme vor und sendet sie nach der Rückkehr des Netzes genau einmal. Der Gerätestatus
 * wechselt über eine Fläche und steht danach mit „Rückgängig“ da.
 *
 * Seeding als Admin über die API, das Tablet in einem eigenen Kontext (eigener Cookie-Jar). Kein
 * `networkidle` (LFH-385).
 *
 * Mutationsprobe: in `useOfflineSync` den Zweig `materialbewegung` gestrichen → die vorgemerkte
 * Entnahme kommt nie an, der Schritt nach `setOffline(false)` bleibt rot (gemessen 09.12.2026).
 */

async function anlegen<T = { id: number }>(page: Page, pfad: string, data?: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, data === undefined ? {} : { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return (await antwort.json()) as T;
}

async function ausgegeben(page: Page, e: number, emId: number): Promise<number> {
  const antwort = await page.request.get(`/api/incidents/${e}/material`);
  expect(antwort.ok()).toBeTruthy();
  const liste = (await antwort.json()) as { id: number; ausgegeben: number }[];
  return liste.find((m) => m.id === emId)?.ausgegeben ?? -1;
}

test('LLH-2536: Tablet entnimmt Material, auch ohne Netz, und meldet den Gerätestatus', async ({
  page,
  browser,
}) => {
  await anmeldenAlsAdmin(page);
  const { id: e } = await anlegen(page, '/api/incidents', {
    bezeichnung: `E2E Material im Feld ${Date.now()}`,
  });
  const nord = await anlegen(page, `/api/incidents/${e}/uhs`, {
    typ: 'behandlungsplatz',
    bezeichnung: 'UHS Nord',
  });
  await anlegen(page, `/api/incidents/${e}/uhs/${nord.id}/status`, { status: 'aktiv' });
  const decken = await anlegen(page, `/api/incidents/${e}/material`, {
    adhoc: { bezeichnung: 'Rettungsdecke' },
    menge: 50,
    art: 'verbrauchsgut',
    uhs_id: nord.id,
  });
  await anlegen(page, `/api/incidents/${e}/material`, {
    adhoc: { bezeichnung: 'Absaugpumpe' },
    uhs_id: nord.id,
  });
  const kopplung = await anlegen<{ code: { code: string } }>(page, `/api/incidents/${e}/devices`, {
    ansicht: 'uhs-tablet',
    uhs_id: nord.id,
    bezeichnung: 'Tablet 1',
  });

  const kontext = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    hasTouch: true,
  });
  const tablet = await kontext.newPage();
  try {
    await tablet.goto(`/koppeln#${kopplung.code.code}`);
    await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/patienten$`));

    const nav = tablet.getByRole('navigation', { name: 'Gerätenavigation' });
    await nav.getByRole('link', { name: 'Material' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/material$`));
    await expect(tablet.getByRole('heading', { level: 1, name: 'Material' })).toBeVisible();

    // Entnehmen ohne Menü: Zeile → Zähltaste dreimal → Buchen.
    await tablet.getByRole('button', { name: 'Entnehmen: Rettungsdecke' }).click();
    await expect(tablet.getByRole('heading', { level: 1, name: 'Rettungsdecke' })).toBeVisible();
    const plusEins = tablet.getByRole('button', { name: '+1 Entnehmen' });
    for (let i = 0; i < 3; i++) await plusEins.click();
    await tablet.getByRole('button', { name: 'Buchen', exact: true }).click();
    await expect.poll(() => ausgegeben(page, e, decken.id)).toBe(3);
    await expect(tablet.getByText('UHS Nord · Tablet 1').first()).toBeVisible();

    // Ohne Netz: vorgemerkt, an der Zeile ausstehend, nach der Rückkehr genau einmal gebucht.
    await kontext.setOffline(true);
    for (let i = 0; i < 2; i++) await plusEins.click();
    await tablet.getByRole('button', { name: 'Buchen', exact: true }).click();
    await expect(tablet.getByText('Offline vorgemerkt: 2 × Rettungsdecke')).toBeVisible();
    await nav.getByRole('link', { name: 'Material' }).click();
    await expect(tablet.getByText('Offline vorgemerkt · 1 Buchung')).toBeVisible();
    expect(await ausgegeben(page, e, decken.id)).toBe(3);

    await kontext.setOffline(false);
    await expect(tablet.getByText('Offline vorgemerkt · 1 Buchung')).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect.poll(() => ausgegeben(page, e, decken.id)).toBe(5);

    // Gerätestatus: eine Fläche, danach steht die Quittung mit „Rückgängig“.
    await tablet.getByRole('button', { name: /^Status Absaugpumpe:/ }).click();
    const status = tablet.getByRole('group', { name: 'Status' });
    await status.getByRole('button', { name: /defekt/i }).click();
    await expect(status.getByRole('button', { name: /defekt/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(tablet.getByRole('button', { name: 'Rückgängig: Absaugpumpe' })).toBeVisible();
  } finally {
    await kontext.close();
  }
});
