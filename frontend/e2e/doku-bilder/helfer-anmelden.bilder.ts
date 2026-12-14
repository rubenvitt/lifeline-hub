import { request, type APIRequestContext, type Page } from '@playwright/test';
import {
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  skizze,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Helfer anmelden“ (`docs/anwender/kapitel/helfer-anmelden.md`), nur die
 * Abläufe im Web (Verwaltung und Einsatzleitung); die Bilder der Helfer-App entstehen nicht hier,
 * sondern über `scripts/helfer/doku-bilder.sh`. Helfergeräte beantragt die Spec wie die App ohne
 * Sitzung (`POST /api/helper-devices/enroll` mit dem Code des Org-QR) und meldet sie mit ihrem
 * Geräteschlüssel am Demo-Einsatz an (`…/me/incidents/{id}/join`), wie `tests/helfer_geraet.rs`.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder e2e/doku-bilder/helfer-anmelden.bilder.ts`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   helfergeraete.png    frontend/src/stammdaten/HelferGeraeteTab.tsx (Org-QR, „Beantragt“,
 *                        „Freigeschaltet“), frontend/src/stammdaten/HelferGruppenPaneel.tsx
 *   einladung.png        frontend/src/pages/einstellungen/EinsatzHelfer.tsx (Dialog „Helfer anmelden“)
 *   wartende-helfer.png  frontend/src/pages/einstellungen/EinsatzHelfer.tsx,
 *                        frontend/src/pages/einstellungen/helferKern.ts
 *   bestaetigen.png      frontend/src/pages/einstellungen/HelferBestaetigenDialog.tsx
 *   skizze-vermittlung.png  docs/anwender/skizzen/helfer-anmelden/vermittlung.svg (Skizze)
 */

const KAPITEL = 'helfer-anmelden';
const HELFER = 'Max M.';
const ZIEL = 'Logistiktrupp';

/** Ein Helfergerät wie aus der App: Name beim Antrag, Gerätename, eigenes oder geteiltes Handy. */
interface Antrag {
  name: string;
  device_name: string;
  shared: boolean;
}

/** Kontext ohne Sitzung, wie die App; mit `schluessel` als `Authorization: Bearer`. */
async function appKontext(schluessel?: string): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: test.info().project.use.baseURL,
    extraHTTPHeaders: schluessel ? { Authorization: `Bearer ${schluessel}` } : undefined,
  });
}

/** Beantragt ein Helfergerät mit dem Code des Org-QR; liefert Geräteschlüssel und Kennung. */
async function beantrage(page: Page, code: string, antrag: Antrag) {
  const app = await appKontext();
  let schluessel: string;
  try {
    ({ key: schluessel } = await fuelle<{ key: string }>(
      app,
      'post',
      '/api/helper-devices/enroll',
      {
        code,
        ...antrag,
      },
    ));
  } finally {
    await app.dispose();
  }
  const geraete = (await (await page.request.get('/api/helper-devices')).json()) as {
    id: number;
    name: string;
  }[];
  // Das jüngste Gerät dieses Namens: die Tests eines Laufs teilen die Datenbank.
  const ids = geraete.filter((g) => g.name === antrag.name).map((g) => g.id);
  expect(ids.length, `Helfergerät ${antrag.name}`).toBeGreaterThan(0);
  return { schluessel, id: Math.max(...ids) };
}

test.describe(KAPITEL, () => {
  test('Helfergeräte mit Org-QR, beantragt und freigeschaltet', async ({ page }) => {
    await anmelden(page);
    const { code } = await fuelle<{ code: string }>(
      page,
      'post',
      '/api/helper-devices/invitations',
    );
    const eigenes = await beantrage(page, code, {
      name: HELFER,
      device_name: 'Google Pixel 9',
      shared: false,
    });
    await fuelle(page, 'post', `/api/helper-devices/${eigenes.id}/confirm`);
    await beantrage(page, code, { name: 'Erika M.', device_name: 'iPhone', shared: false });
    await beantrage(page, code, {
      name: 'Geteiltes Gerät',
      device_name: 'Samsung Galaxy XCover7',
      shared: true,
    });

    await uhrAnhalten(page);
    await page.goto('/admin/stammdaten/helfergeraete');
    await expect(page.getByRole('heading', { name: 'Helfergeräte' })).toBeVisible();
    // Den QR samt Code zeigt die Seite nur gleich nach dem Erstellen oder Ersetzen.
    await page.getByRole('button', { name: 'Ersetzen …' }).click();
    await page.getByRole('button', { name: 'Org-QR ersetzen' }).click();
    const qr = page.getByRole('img', { name: 'QR-Code der Organisation' });
    await expect(qr).toBeVisible();
    await expect(page.getByRole('button', { name: 'Freischalten' })).toHaveCount(2);
    await expect(page.getByText('geteilt', { exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    // Org-QR und Listen nebeneinander: das Raster unter dem Seitenkopf.
    const inhalt = qr.locator('xpath=ancestor::div[contains(@style,"grid-template-columns")][1]');
    await fotografiere(inhalt, KAPITEL, 'helfergeraete');
  });

  test('Dialog „Helfer anmelden“ mit QR-Code', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    // Einladen geht auch ohne „Ortung im Einsatz“ der Organisation.
    await page.goto(`/einsaetze/${demo.id}/einstellungen/geraete`);
    const bereich = page.locator('section#helfer');
    await bereich.getByRole('button', { name: 'Helfer einladen' }).click();
    const einladen = page.getByRole('dialog', { name: 'Helfer einladen' });
    await expect(einladen.getByTitle('4 Stunden')).toBeVisible();
    await einladen.getByRole('button', { name: 'Einladen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Helfer anmelden' });
    await expect(dialog.locator('[data-lfh="helfer-code"]')).toBeVisible();
    await expect(dialog.locator('svg').first()).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'einladung');

    // Nachgeklickt: danach zeigt der Bereich nur noch „Einladung gültig bis …“.
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(bereich.getByText(/^Einladung gültig bis/)).toBeVisible();
  });

  test('Wartender Helfer mit Profil, bestätigen und als Kraft aufnehmen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    // „möchte geortet werden“ gibt es nur, wenn die Organisation Ortung erlaubt.
    await fuelle(page, 'put', '/api/org-settings', { ortung_im_einsatz: true });
    const einheiten = (await (
      await page.request.get(`/api/incidents/${demo.id}/units`)
    ).json()) as { id: number; name: string }[];
    const ziel = einheiten.find((e) => e.name === ZIEL);
    expect(ziel, `${ZIEL} im Demo-Einsatz`).toBeDefined();

    const { code } = await fuelle<{ code: string }>(
      page,
      'post',
      '/api/helper-devices/invitations',
    );
    const geraet = await beantrage(page, code, {
      name: HELFER,
      device_name: 'Google Pixel 9',
      shared: false,
    });
    await fuelle(page, 'post', `/api/helper-devices/${geraet.id}/confirm`);
    // „Ich bin dabei“ aus der Liste der App, mit dem Profil vom Handy.
    const app = await appKontext(geraet.schluessel);
    try {
      await fuelle(app, 'post', `/api/helper-devices/me/incidents/${demo.id}/join`, {
        profile: {
          name: HELFER,
          qualifications: ['Sanitäter', 'Sprechfunker'],
          phone: '0151 2345678',
        },
        target: { kind: 'unit', id: ziel!.id },
        track: true,
        track_person: false,
      });
    } finally {
      await app.dispose();
    }

    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/geraete`);
    const bereich = page.locator('section#helfer');
    const wartend = bereich.locator('[data-lfh="helfer-gruppe-wartet"]');
    await expect(wartend.locator('[data-lfh="helfer-name"]')).toHaveText([HELFER]);
    await expect(wartend.getByLabel('Qualifikationen')).toContainText('Sanitäter');
    await expect(wartend.getByText('möchte geortet werden')).toBeVisible();
    await expect(page.getByText('1 Helfer wartet auf Bestätigung')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(bereich, KAPITEL, 'wartende-helfer');

    // „Bestätigen …“ öffnet den Dialog mit Profil, „Als Kraft aufnehmen“ und dem Wunschziel.
    await wartend.getByRole('button', { name: 'Bestätigen …' }).click();
    const maske = page.getByRole('dialog', { name: `Helfer bestätigen — ${HELFER}` });
    await expect(maske.getByTitle(ZIEL)).toBeVisible();
    await expect(maske.getByLabel('Funktion')).toHaveValue('Sanitäter');
    await page.mouse.move(0, 0);
    await fotografiere(maske, KAPITEL, 'bestaetigen');
  });

  test('Skizze Einsatz am ELW, Handy am Hub', async ({ page }) => {
    await skizze(page, KAPITEL, 'vermittlung');
  });
});
