import { expect, test, type Page } from '@playwright/test';
import { dialogSteht } from './dialog-kern';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/** Ein freigegebener Lagebericht in einem frischen Einsatz; liefert die Seite des Berichts. */
async function freigegebenerLagebericht(page: Page, marke: number): Promise<string> {
  const einsatzId = await einsatzPerApi(page, `E2E Ausgang ${marke}`);
  const api = `/api/incidents/${einsatzId}/situation-reports`;
  const bericht = await page.request.post(api, {
    data: {
      vorlage: 'freitext',
      titel: 'Lage Ausgang',
      abschnitte: [{ schluessel: 'text', text: 'Pegel steigt' }],
    },
  });
  expect(bericht.status(), `Lagebericht: ${await bericht.text()}`).toBe(201);
  const berichtId = ((await bericht.json()) as { id: number }).id;
  const frei = await page.request.post(`${api}/${berichtId}/release`);
  expect(frei.ok(), `Freigabe: ${await frei.text()}`).toBe(true);
  return `/einsaetze/${einsatzId}/lageberichte/${berichtId}`;
}

/**
 * Ausgang per E-Mail (LLH-2093) und per Matrix (LLH-2094): ein freigegebener Lagebericht geht an
 * eine Externe Stelle, die Versandliste zeigt „übergeben“. Der e2e-Server stellt weder über SMTP
 * noch über einen Homeserver zu, sondern mit dem aufzeichnenden Doppel (`--ausgang-testzusteller`,
 * `playwright.config.ts`, nur Debug-Build), das beide Kanäle annimmt. Anbindungen und Stellen legt
 * der Test über die API an; den Matrix-Raum trägt er in den Stammdaten über die Oberfläche ein.
 * Zustellung, Wiederholung und Fehlerfälle stehen in `tests/ausgang_lauf.rs` und
 * `tests/ausgang_matrix.rs`.
 */
test('Lagebericht freigeben, an die Leitstelle senden, Versandliste zeigt „übergeben“', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page);
  const marke = Date.now();

  // Der Mailserver der Org: eine SMTP-Anbindung (je Org höchstens eine) mit Passwort.
  const vorhanden = await page.request.get('/api/admin/adapter');
  expect(vorhanden.ok(), await vorhanden.text()).toBe(true);
  const { adapter: liste } = (await vorhanden.json()) as { adapter: { art: string }[] };
  if (!liste.some((a) => a.art === 'smtp')) {
    const angelegt = await page.request.post('/api/admin/adapter', {
      data: {
        art: 'smtp',
        name: 'Ausgang e2e',
        einstellungen: {
          host: 'mail.example.org',
          port: 587,
          verschluesselung: 'starttls',
          benutzer: 'versand',
          absender: 'einsatz@example.org',
        },
      },
    });
    expect(angelegt.status(), `Anbindung: ${await angelegt.text()}`).toBe(201);
    const id = ((await angelegt.json()) as { id: string }).id;
    const passwort = await page.request.put(`/api/admin/adapter/${id}/secrets/passwort`, {
      data: { wert: 'e2e-nur-fuer-den-test' },
    });
    expect(passwort.status(), `Passwort: ${await passwort.text()}`).toBe(204);
  }

  // Die Leitstelle mit Mailadresse (Katalog der Org; am Ende deaktiviert).
  const stelleName = `Leitstelle e2e ${marke}`;
  const stelle = await page.request.post('/api/external-agencies', {
    data: { bezeichnung: stelleName, art: 'leitstelle' },
  });
  expect(stelle.status(), `Stelle: ${await stelle.text()}`).toBe(201);
  const stelleId = ((await stelle.json()) as { id: number }).id;
  try {
    const kanal = await page.request.post(`/api/external-agencies/${stelleId}/channels`, {
      data: { channel: 'email', address: `lage-${marke}@leitstelle.example`, label: 'Lage' },
    });
    expect(kanal.status(), `Kanal: ${await kanal.text()}`).toBe(201);

    await page.goto(await freigegebenerLagebericht(page, marke));
    await page.getByRole('button', { name: 'Senden', exact: true }).click();
    const dialog = await dialogSteht(page, 'Senden', { exact: true });
    const haken = dialog.getByRole('checkbox', { name: new RegExp(stelleName) });
    await expect(haken).toBeVisible();
    if (!(await haken.isChecked())) await haken.check();
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await expect(dialog).toBeHidden();

    const liste2 = page.locator('[data-lfh="versandliste"]');
    await expect(liste2).toContainText(stelleName);
    await expect(liste2).toContainText(`lage-${marke}@leitstelle.example`);
    await expect(liste2.locator('[data-state="uebergeben"]')).toHaveCount(1, { timeout: 20_000 });
    await expect(liste2).toContainText('übergeben');
  } finally {
    await page.request.patch(`/api/external-agencies/${stelleId}`, { data: { aktiv: false } });
  }
});

test('Matrix-Raum an der Stelle eintragen, Lagebericht senden, Versandliste zeigt „übergeben“', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page);
  const marke = Date.now();

  // Das Matrix-Konto der Org (je Org höchstens eine Anbindung) mit Access-Token. Ihre
  // Verbindungsprüfung erreicht keinen Homeserver; gestört hält den Versand nicht auf.
  const vorhanden = await page.request.get('/api/admin/adapter');
  expect(vorhanden.ok(), await vorhanden.text()).toBe(true);
  const { adapter: liste } = (await vorhanden.json()) as { adapter: { art: string }[] };
  if (!liste.some((a) => a.art === 'matrix')) {
    const angelegt = await page.request.post('/api/admin/adapter', {
      data: {
        art: 'matrix',
        name: 'Matrix e2e',
        einstellungen: { homeserver: 'https://matrix.example.org' },
      },
    });
    expect(angelegt.status(), `Anbindung: ${await angelegt.text()}`).toBe(201);
    const id = ((await angelegt.json()) as { id: string }).id;
    const token = await page.request.put(`/api/admin/adapter/${id}/secrets/access_token`, {
      data: { wert: 'e2e-nur-fuer-den-test' },
    });
    expect(token.status(), `Token: ${await token.text()}`).toBe(204);
  }

  const stelleName = `Lagezentrum e2e ${marke}`;
  const stelle = await page.request.post('/api/external-agencies', {
    data: { bezeichnung: stelleName, art: 'behoerde' },
  });
  expect(stelle.status(), `Stelle: ${await stelle.text()}`).toBe(201);
  const stelleId = ((await stelle.json()) as { id: number }).id;
  const raum = `#lage-${marke}:example.org`;
  try {
    // Den Raum trägt die Verwaltung an der Stelle ein.
    await page.goto('/admin/stammdaten/externe-stellen');
    const zeile = page.getByRole('row').filter({ hasText: stelleName });
    await zeile.getByRole('button', { name: 'Bearbeiten' }).click();
    const bearbeiten = await dialogSteht(page, 'Externe Stelle bearbeiten');
    await bearbeiten.getByRole('radio', { name: 'Matrix' }).check();
    await bearbeiten.getByRole('textbox', { name: 'Matrix-Raum' }).fill(raum);
    const angelegt = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/external-agencies/${stelleId}/channels`) &&
        r.request().method() === 'POST',
    );
    await bearbeiten.getByRole('button', { name: 'Adresse hinzufügen' }).click();
    expect((await angelegt).status()).toBe(201);
    await expect(bearbeiten.getByText(raum, { exact: true })).toBeVisible();

    await page.goto(await freigegebenerLagebericht(page, marke));
    await page.getByRole('button', { name: 'Senden', exact: true }).click();
    const dialog = await dialogSteht(page, 'Senden', { exact: true });
    const haken = dialog.getByRole('checkbox', { name: new RegExp(`Matrix ${stelleName}`) });
    await expect(haken).toBeVisible();
    if (!(await haken.isChecked())) await haken.check();
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await expect(dialog).toBeHidden();

    const versandliste = page.locator('[data-lfh="versandliste"]');
    await expect(versandliste).toContainText(`Matrix ${stelleName} · ${raum}`);
    await expect(versandliste.locator('[data-state="uebergeben"]')).toHaveCount(1, {
      timeout: 20_000,
    });
    await expect(versandliste).toContainText('übergeben');
  } finally {
    await page.request.patch(`/api/external-agencies/${stelleId}`, { data: { aktiv: false } });
  }
});

/**
 * Ausgang per Threema (LLH-2096): eine Threema-ID an der Stelle, Senden, die Versandliste zeigt
 * „übergeben“. Die Art `threema` prüft neben den Test-Zustellern ohne Netz; zugestellt wird über
 * das aufzeichnende Doppel. Verschlüsselung und Gateway stehen in `crates/lifeline-fachmodule/src/ausgang/zusteller/threema.rs`.
 */
test('Threema-ID an der Stelle eintragen, Lagebericht senden, Versandliste zeigt „übergeben“', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page);
  const marke = Date.now();

  const vorhanden = await page.request.get('/api/admin/adapter');
  expect(vorhanden.ok(), await vorhanden.text()).toBe(true);
  const { adapter: liste } = (await vorhanden.json()) as { adapter: { art: string }[] };
  if (!liste.some((a) => a.art === 'threema')) {
    const angelegt = await page.request.post('/api/admin/adapter', {
      data: { art: 'threema', name: 'Threema e2e', einstellungen: { gateway_id: '*E2ETEST' } },
    });
    expect(angelegt.status(), `Anbindung: ${await angelegt.text()}`).toBe(201);
    const id = ((await angelegt.json()) as { id: string }).id;
    for (const [platz, wert] of [
      ['secret', 'e2e-nur-fuer-den-test'],
      ['privater_schluessel', '05'.repeat(32)],
    ]) {
      const gesetzt = await page.request.put(`/api/admin/adapter/${id}/secrets/${platz}`, {
        data: { wert },
      });
      expect(gesetzt.status(), `${platz}: ${await gesetzt.text()}`).toBe(204);
    }
  }

  const stelleName = `Kreis Threema e2e ${marke}`;
  const stelle = await page.request.post('/api/external-agencies', {
    data: { bezeichnung: stelleName, art: 'behoerde' },
  });
  expect(stelle.status(), `Stelle: ${await stelle.text()}`).toBe(201);
  const stelleId = ((await stelle.json()) as { id: number }).id;
  try {
    await page.goto('/admin/stammdaten/externe-stellen');
    const zeile = page.getByRole('row').filter({ hasText: stelleName });
    await zeile.getByRole('button', { name: 'Bearbeiten' }).click();
    const bearbeiten = await dialogSteht(page, 'Externe Stelle bearbeiten');
    await bearbeiten.getByRole('radio', { name: 'Threema' }).check();
    await bearbeiten.getByRole('textbox', { name: 'Threema-ID' }).fill('echo echo');
    const angelegt = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/external-agencies/${stelleId}/channels`) &&
        r.request().method() === 'POST',
    );
    await bearbeiten.getByRole('button', { name: 'Adresse hinzufügen' }).click();
    expect((await angelegt).status()).toBe(201);
    await expect(bearbeiten.getByText('ECHOECHO', { exact: true })).toBeVisible();

    await page.goto(await freigegebenerLagebericht(page, marke));
    await page.getByRole('button', { name: 'Senden', exact: true }).click();
    const dialog = await dialogSteht(page, 'Senden', { exact: true });
    const haken = dialog.getByRole('checkbox', { name: new RegExp(`Threema ${stelleName}`) });
    await expect(haken).toBeVisible();
    if (!(await haken.isChecked())) await haken.check();
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await expect(dialog).toBeHidden();

    const versandliste = page.locator('[data-lfh="versandliste"]');
    await expect(versandliste).toContainText(`Threema ${stelleName} · ECHOECHO`);
    await expect(versandliste.locator('[data-state="uebergeben"]')).toHaveCount(1, {
      timeout: 20_000,
    });
  } finally {
    await page.request.patch(`/api/external-agencies/${stelleId}`, { data: { aktiv: false } });
  }
});

/**
 * Ausgang per Fax (LLH-2095): eine Faxnummer an der Stelle, Senden per Fax, die Versandliste
 * zeigt nach der Abfrage beim Doppel „zugestellt“. Das Fax-Doppel hängt am selben Schalter
 * (`--ausgang-testzusteller`) und meldet jedes Fax beim ersten Abfragen als gesendet; die erste
 * Abfrage kommt 30 s nach der Übergabe. Fehlerfälle stehen in `tests/ausgang_lauf.rs`.
 */
test('Lagebericht per Fax senden, Versandliste zeigt „zugestellt“', async ({ page }) => {
  test.setTimeout(120_000);
  await anmeldenAlsAdmin(page);
  const marke = Date.now();

  const vorhanden = await page.request.get('/api/admin/adapter');
  expect(vorhanden.ok(), await vorhanden.text()).toBe(true);
  const { adapter: liste } = (await vorhanden.json()) as { adapter: { art: string }[] };
  if (!liste.some((a) => a.art === 'sipgate_fax')) {
    const angelegt = await page.request.post('/api/admin/adapter', {
      data: {
        art: 'sipgate_fax',
        name: 'Fax e2e',
        einstellungen: { token_id: 'token-e2e', faxline_id: 'f0', absender_kennung: 'ELW 1' },
      },
    });
    expect(angelegt.status(), `Anbindung: ${await angelegt.text()}`).toBe(201);
    const id = ((await angelegt.json()) as { id: string }).id;
    const token = await page.request.put(`/api/admin/adapter/${id}/secrets/token`, {
      data: { wert: 'e2e-nur-fuer-den-test' },
    });
    expect(token.status(), `Token: ${await token.text()}`).toBe(204);
  }

  const stelleName = `Kreis Fax e2e ${marke}`;
  const stelle = await page.request.post('/api/external-agencies', {
    data: { bezeichnung: stelleName, art: 'behoerde' },
  });
  expect(stelle.status(), `Stelle: ${await stelle.text()}`).toBe(201);
  const stelleId = ((await stelle.json()) as { id: number }).id;
  try {
    const kanal = await page.request.post(`/api/external-agencies/${stelleId}/channels`, {
      data: { channel: 'fax', address: '0511 123456' },
    });
    expect(kanal.status(), `Kanal: ${await kanal.text()}`).toBe(201);

    const einsatzId = await einsatzPerApi(page, `E2E Fax ${marke}`);
    const api = `/api/incidents/${einsatzId}/situation-reports`;
    const bericht = await page.request.post(api, {
      data: {
        vorlage: 'freitext',
        titel: 'Lage Fax',
        abschnitte: [{ schluessel: 'text', text: 'Pegel steigt' }],
      },
    });
    expect(bericht.status(), `Lagebericht: ${await bericht.text()}`).toBe(201);
    const berichtId = ((await bericht.json()) as { id: number }).id;
    const frei = await page.request.post(`${api}/${berichtId}/release`);
    expect(frei.ok(), `Freigabe: ${await frei.text()}`).toBe(true);

    await page.goto(`/einsaetze/${einsatzId}/lageberichte/${berichtId}`);
    await page.getByRole('button', { name: 'Senden', exact: true }).click();
    const dialog = await dialogSteht(page, 'Senden', { exact: true });
    const haken = dialog.getByRole('checkbox', { name: new RegExp(`Fax ${stelleName}`) });
    await expect(haken).toBeVisible();
    await haken.check();
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await expect(dialog).toBeHidden();

    const versand = page.locator('[data-lfh="versandliste"]');
    await expect(versand).toContainText(`Fax ${stelleName} · +49511123456`);
    await expect(versand.locator('[data-state="zugestellt"]')).toHaveCount(1, { timeout: 90_000 });
    await expect(versand).toContainText('zugestellt');
  } finally {
    await page.request.patch(`/api/external-agencies/${stelleId}`, { data: { aktiv: false } });
  }
});
