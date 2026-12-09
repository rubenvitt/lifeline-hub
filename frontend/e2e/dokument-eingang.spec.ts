import { expect, test } from '@playwright/test';
import { waehleIn } from './auswahl-kern';
import { MINI_JPEG } from './bildFixture';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Dokumenten-Eingang (LLH-2292, ADR-0173) im Browser, von der QR-Anzeige bis zur Übernahme:
 *
 * 1. Die Führung öffnet „QR-Code für Externe“; der Code kommt aus der Antwort der Anzeige (einen
 *    QR-Code liest der Test nicht).
 * 2. Ein Externer ohne Sitzung (eigener Kontext, keine Cookies) öffnet `/eingang#<code>`, trägt
 *    Name und Stelle ein und sendet ein Foto. Das läuft über den echten XHR-Upload mit Bearer.
 * 3. Die Anzeige zeigt den Eingang live; nach „Schließen“ übernimmt die Führung ihn als Dokument.
 *
 * Der Test-Server spricht kein TLS; `--dokument-eingang-allow-http` in `playwright.config.ts`
 * öffnet den Weg wie im abgeschlossenen Netz. Kein `networkidle` (SSE-Strom).
 */
const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

test('Externer schickt per QR-Code ein Foto, die Führung übernimmt es', async ({
  page,
  browser,
}) => {
  await anmeldenPerApi(page, ADMIN, PW);
  const einsatzId = await einsatzPerApi(page, `Eingang QR ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/dokumente`);

  const knopf = page.getByRole('button', { name: 'QR-Code für Externe' });
  await expect(knopf).toBeEnabled();
  const [antwort] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/document-inbox/displays') && r.request().method() === 'POST',
    ),
    knopf.click(),
  ]);
  expect(antwort.status()).toBe(201);
  const { code } = (await antwort.json()) as { code: string };
  const anzeige = page.getByRole('dialog');
  await expect(anzeige.locator('[data-lfh="qr-eingang-code"] svg')).toBeVisible();
  await expect(anzeige.getByText('Eingegangen (0)')).toBeVisible();

  // Der Externe: eigener Kontext, keine Sitzung.
  const extern = await browser.newContext();
  try {
    const handy = await extern.newPage();
    await handy.goto(`/eingang#${encodeURIComponent(code)}`);
    await handy.getByLabel('Name').fill('Max Polizist');
    await handy.getByLabel('Stelle').fill('PI Musterstadt');
    await handy.getByLabel('Hinweis').fill('Wasserstand Unterführung Nord');
    const [auswahl] = await Promise.all([
      handy.waitForEvent('filechooser'),
      handy.getByRole('button', { name: 'Datei wählen' }).click(),
    ]);
    await auswahl.setFiles({ name: 'IMG_4021.jpg', mimeType: 'image/jpeg', buffer: MINI_JPEG });
    await handy.getByRole('button', { name: 'Senden' }).click();
    await expect(handy.getByText('Danke, angekommen.')).toBeVisible();
    // Die Seite zeigt keinen Einsatz.
    await expect(handy.getByText('Eingang QR')).toHaveCount(0);
  } finally {
    await extern.close();
  }

  await expect(anzeige.getByText('Eingegangen (1)')).toBeVisible();
  await expect(anzeige.getByText('PI Musterstadt')).toBeVisible();
  await anzeige.getByRole('button', { name: 'Schließen' }).click();
  await expect(anzeige).toBeHidden();

  await expect(page.getByText('Eingang (1)')).toBeVisible();
  await expect(page.getByText('Extern: Max Polizist, PI Musterstadt')).toBeVisible();
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Titel')).toHaveValue('IMG_4021');
  await waehleIn(dialog.getByRole('combobox', { name: 'Kategorie' }), 'Foto');
  await dialog.getByRole('button', { name: 'Ablegen' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByText('Eingang (1)')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /IMG_4021/ }).first()).toBeVisible();
});

test('ein unbekannter Code nimmt nichts an', async ({ browser }) => {
  const extern = await browser.newContext();
  try {
    const handy = await extern.newPage();
    await handy.goto('/eingang#llh_de_unbekannt');
    await expect(handy.getByText('Dieser Code gilt nicht mehr.')).toBeVisible();
    await expect(handy.getByLabel('Name')).toHaveCount(0);
  } finally {
    await extern.close();
  }
});
