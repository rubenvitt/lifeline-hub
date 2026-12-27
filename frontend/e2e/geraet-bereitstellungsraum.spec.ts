import { expect, test, type Page } from '@playwright/test';
import { eingeblendet } from './dialog-kern';
import { waehleIn } from './auswahl-kern';
import { anmeldenAlsAdmin } from './rollen-kern';
import { haeltStufe, ladeInDichte, stelleDichte } from './trefflaeche-kern';
import { durchreichen } from './netz-kern';

/**
 * Bereitstellungsraum (LFH-1042; Spec `funktionsansichten`): ein Tablet bei 1024 × 768 nimmt
 * seinen geplanten Raum in Betrieb, meldet eine Einheit an und wieder ab und schickt eine Meldung
 * an die Einsatzleitung. Auflösen, Stornieren und andere Räume gibt es auf dem Gerät nicht. Die
 * Belegung nennt „seit …“, und der Verlauf des eigenen Raums steht am Gerät mit Eintritt und
 * Austritt (LLH-1095, Spec `bereitstellungsraum-belegung`, „Verlauf auf der Detailseite“), in
 * `kompakt` und `handschuh`.
 *
 * Seeding als Admin über die API, die Gerätesitzung in einem eigenen Kontext. Kein `networkidle`
 * (LFH-385).
 *
 * Mutationsprobe: in `geraetSicht.ts` `br-verwalten` für Geräte auf `true` → der Schritt „kein
 * Stornieren“ wird rot.
 *
 * Ohne Netz (LLH-1075 Teil III, Spec `bereitstellungsraum-belegung`, „Eintreffen ohne Netz
 * vormerken“): das Tablet merkt ein Eintreffen vor und sendet es beim Wiederverbinden; eine
 * abgerissene Antwort (der Server bucht, die Antwort kommt nicht an) endet mit genau einer
 * Einheit und einer Meldung, und das Nachsenden selbst gelingt (201, nichts abgelehnt).
 * Mutationsprobe: in `useOfflineSync.ts` beim Nachsenden eine neue `client_id` setzen → der
 * Server erkennt die Wiederholung nicht und lehnt als Doppelbuchung ab (422), der Schritt
 * „Nachsenden 201“ wird rot.
 */

async function anlegen<T = { id: number }>(page: Page, pfad: string, data?: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, data === undefined ? {} : { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return (await antwort.json()) as T;
}

test('LFH-1042: BR-Tablet nimmt den Raum in Betrieb, meldet Kräfte an und ab und meldet', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await anmeldenAlsAdmin(page);
  const einsatz = await anlegen(page, '/api/incidents', { bezeichnung: `E2E BR ${Date.now()}` });
  const e = einsatz.id;
  const sportplatz = await anlegen(page, `/api/incidents/${e}/staging-areas`, {
    bezeichnung: 'BR Sportplatz',
  });
  await anlegen(page, `/api/incidents/${e}/staging-areas`, { bezeichnung: 'BR Schule' });
  await anlegen(page, `/api/incidents/${e}/units`, { name: 'LF Nord' });
  const kopplung = await anlegen<{ kopplung: { id: number }; code: { code: string } }>(
    page,
    `/api/incidents/${e}/devices`,
    { ansicht: 'bereitstellungsraum', stelle_id: sportplatz.id, bezeichnung: 'Tablet BR' },
  );

  const kontext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const tablet = await kontext.newPage();
  try {
    await tablet.goto(`/koppeln#${kopplung.code.code}`);
    await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/br/${sportplatz.id}$`));

    const nav = tablet.getByRole('navigation', { name: 'Gerätenavigation' });
    await expect(nav.getByRole('link')).toHaveText(['Raum', 'Material', 'Melden']);
    await expect(tablet.getByRole('heading', { level: 1, name: /BR Sportplatz/ })).toBeVisible();
    await expect(tablet.getByText('BR Schule')).toHaveCount(0);

    // Geplant: in Betrieb nehmen ja, stornieren nein; aktiv: auflösen nein.
    await expect(tablet.getByRole('button', { name: 'Stornieren' })).toHaveCount(0);
    await tablet.getByRole('button', { name: 'In Betrieb nehmen' }).click();
    await expect(tablet.getByRole('button', { name: 'In Betrieb nehmen' })).toHaveCount(0);
    await expect(tablet.getByRole('button', { name: 'Auflösen' })).toHaveCount(0);

    // Anmelden aus „Kräfte ohne BR“, abmelden aus der Belegung. Angemeldet nennt die Zeile, seit
    // wann die Einheit wartet (LLH-1095).
    await tablet.getByRole('button', { name: 'LF Nord zuweisen' }).click();
    // „Austragen“ steht im Aktionsmenü der Zeile, „Abrufen“ gibt es am Gerät nicht (LLH-1085).
    const weitere = tablet.getByRole('button', { name: 'Weitere Aktionen zu LF Nord' });
    await expect(weitere).toHaveCount(1);
    await expect(tablet.getByRole('button', { name: 'LF Nord abrufen' })).toHaveCount(0);
    await expect(tablet.getByTestId('br-belegung')).toContainText(/seit \d{4,6} · \d+ min/);
    await weitere.click();
    await tablet.getByRole('menuitem', { name: 'Austragen' }).click();
    await expect(tablet.getByText('Keine Einheiten bereitgestellt')).toBeVisible();

    // Verlauf des eigenen Raums: zugeklappt geladen erst beim Aufklappen, neueste zuerst.
    const verlauf = tablet.getByRole('button', {
      name: 'Verlauf des Bereitstellungsraums BR Sportplatz',
    });
    for (const { dichte, soll } of [
      { dichte: 'kompakt', soll: 30 },
      { dichte: 'handschuh', soll: 72 },
    ]) {
      await stelleDichte(tablet, dichte);
      await expect(verlauf).toHaveAttribute('aria-expanded', 'false');
      await haeltStufe(verlauf, soll, `Klappkopf „Verlauf“ (${dichte})`);
      await verlauf.click();
      await expect(verlauf).toHaveAttribute('aria-expanded', 'true');
      const eintraege = tablet.getByRole('list', { name: 'Verlauf' }).getByRole('listitem');
      await expect(eintraege).toHaveCount(2);
      await expect(eintraege.nth(0)).toContainText('Austritt');
      await expect(eintraege.nth(0)).toContainText('LF Nord');
      await expect(eintraege.nth(1)).toContainText('Eintritt');
      await expect(eintraege.nth(1)).toContainText('LF Nord');
    }

    await nav.getByRole('link', { name: 'Melden' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/meldungen$`));
    await expect(tablet.getByText('Noch keine Meldungen von dieser Stelle')).toBeVisible();
    await tablet.getByLabel('Inhalt').fill('Raum voll, weitere Kräfte zum BR Schule');
    await tablet.getByRole('button', { name: 'Erfassen', exact: true }).click();
    // Erst die Quittung des Servers: der Text allein stünde schon im Eingabefeld (ein gesteuertes
    // `textarea` trägt seinen Wert als Textinhalt), die Abfrage unten liefe dann der Meldung voraus.
    await expect(tablet.getByText(/Meldung #\d+ gesendet/)).toBeVisible();
    await expect(tablet.getByLabel('Inhalt')).toHaveValue('');
    await expect(tablet.getByText('Raum voll, weitere Kräfte zum BR Schule')).toBeVisible();

    // Die Einsatzleitung sieht den Raum als Status „aktiv“ und die Meldung mit dem Raum als Absender.
    const raum = await page.request.get(`/api/incidents/${e}/staging-areas/${sportplatz.id}`);
    expect(((await raum.json()) as { status: string }).status).toBe('aktiv');
    const meldungen = await page.request.get(`/api/incidents/${e}/reports`);
    const liste = (await meldungen.json()) as { inhalt: string; absender: string }[];
    expect(
      liste.find((m) => m.inhalt === 'Raum voll, weitere Kräfte zum BR Schule')?.absender,
    ).toBe('BR Sportplatz · Tablet BR');

    // LLH-1155: benennt die Einsatzleitung den Raum um, zieht der Gerätekopf ohne Neuanmeldung
    // nach. Die Sitzung des Tablets nennt weiter den alten Namen.
    const kopf = tablet.locator('[data-lfh="kopf-stelle"]');
    await expect(kopf).toContainText('BR Sportplatz');
    const umbenannt = await page.request.patch(
      `/api/incidents/${e}/staging-areas/${sportplatz.id}`,
      { data: { bezeichnung: 'BR Festwiese' } },
    );
    expect(umbenannt.ok(), `${umbenannt.status()} ${await umbenannt.text()}`).toBeTruthy();
    await expect(kopf).toContainText('BR Festwiese');
    await expect(kopf).not.toContainText('BR Sportplatz');
  } finally {
    await kontext.close();
  }
});

/**
 * LLH-1252 (Entscheidung Ruben 22.10.2026; Specs `funktionsansichten`, „Ansicht
 * Bereitstellungsraum“, und `material-am-ort`, „Material am Ort auf Geräten“): das Tablet zeigt
 * in der Sektion „Material“ die Posten seines Raums mit Menge und Status, nur lesend: ohne
 * Auswahl, Lösen, Ausgeben, Erfassen und Statuswahl. Posten anderer Räume und ohne Ort fehlen,
 * weil der Server die Materialliste für das Gerät zuschneidet.
 *
 * Mutationsprobe: im Handler `routes/einsatz_material.rs::liste` den Gerätezuschnitt entfernen →
 * die Sektion zeigt weiter nur den eigenen Raum (der Client filtert auf `br_id`), aber
 * `tests/geraet_kopplung.rs` wird rot; `darfSchreiben` am Gerät auf `true` → der Schritt „kein
 * Lösen“ wird rot.
 */
test('LLH-1252: BR-Tablet zeigt das Material seines Raums nur lesend', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await anmeldenAlsAdmin(page);
  const e = (
    await anlegen(page, '/api/incidents', { bezeichnung: `E2E BR Material ${Date.now()}` })
  ).id;
  const sportplatz = await anlegen(page, `/api/incidents/${e}/staging-areas`, {
    bezeichnung: 'BR Sportplatz',
  });
  const schule = await anlegen(page, `/api/incidents/${e}/staging-areas`, {
    bezeichnung: 'BR Schule',
  });
  await anlegen(page, `/api/incidents/${e}/material`, {
    adhoc: { bezeichnung: 'Rettungsdecke' },
    art: 'verbrauchsgut',
    menge: 10,
    br_id: sportplatz.id,
  });
  await anlegen(page, `/api/incidents/${e}/material`, {
    adhoc: { bezeichnung: 'Trage' },
    br_id: schule.id,
  });
  await anlegen(page, `/api/incidents/${e}/material`, { adhoc: { bezeichnung: 'Stromerzeuger' } });
  const kopplung = await anlegen<{ code: { code: string } }>(page, `/api/incidents/${e}/devices`, {
    ansicht: 'bereitstellungsraum',
    stelle_id: sportplatz.id,
    bezeichnung: 'Tablet BR',
  });

  const kontext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const tablet = await kontext.newPage();
  try {
    await tablet.goto(`/koppeln#${kopplung.code.code}`);
    await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/br/${sportplatz.id}$`));

    const sektion = tablet.getByTestId('br-material');
    await expect(sektion.getByText('Rettungsdecke', { exact: true })).toBeVisible();
    await expect(sektion).toContainText('1 Posten');
    await expect(sektion).toContainText('10');
    await expect(sektion.getByText('Trage', { exact: true })).toHaveCount(0);
    await expect(sektion.getByText('Stromerzeuger', { exact: true })).toHaveCount(0);
    // Kein Zuordnen, Lösen, Ausgeben, Erfassen und keine Statuswahl; die eine Handlung je Zeile
    // ist „Weitergeben“ an eine Einheit im Raum (LLH-2537).
    await expect(sektion.getByRole('combobox')).toHaveCount(0);
    await expect(sektion.getByRole('button')).toHaveCount(1);
    await expect(sektion.getByRole('button', { name: 'Rettungsdecke weitergeben' })).toBeVisible();

    // Ordnet die Führung einen Posten zu, steht er live am Tablet.
    const strom = (await (await page.request.get(`/api/incidents/${e}/material`)).json()) as {
      id: number;
      bezeichnung: string;
    }[];
    const id = strom.find((m) => m.bezeichnung === 'Stromerzeuger')!.id;
    const zugeordnet = await page.request.patch(`/api/incidents/${e}/material/${id}`, {
      data: { br_id: sportplatz.id },
    });
    expect(zugeordnet.ok(), `${zugeordnet.status()} ${await zugeordnet.text()}`).toBeTruthy();
    await expect(sektion.getByText('Stromerzeuger', { exact: true })).toBeVisible();
    await expect(sektion).toContainText('2 Posten');
  } finally {
    await kontext.close();
  }
});

/**
 * LLH-2555 (Entwurf LLH-2298, Weg A): das BR-Tablet bucht im Reiter „Material“ wie das UHS-Gerät.
 * Entnehmen über die Zähltaste ohne Menü, die Führung sieht die Ausgabe; ein Gerät des Raums geht
 * über eine Statusfläche auf „defekt“ und steht mit „Rückgängig“ da. „Weitergeben“ steht im Kopf
 * der Zählseite.
 *
 * Mutationsprobe: in `crates/lifeline-fachmodule/src/geraet/mod.rs` die Zeile `POST …/material/{em_id}/movements` aus
 * `BEREITSTELLUNGSRAUM` streichen → die Buchung kommt mit 403 zurück, der Schritt „ausgegeben 3“
 * bleibt rot.
 */
test('LLH-2555: BR-Tablet entnimmt Material des Raums und meldet den Gerätestatus', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await anmeldenAlsAdmin(page);
  const e = (
    await anlegen(page, '/api/incidents', { bezeichnung: `E2E BR Material buchen ${Date.now()}` })
  ).id;
  const sportplatz = await anlegen(page, `/api/incidents/${e}/staging-areas`, {
    bezeichnung: 'BR Sportplatz',
  });
  const saecke = await anlegen(page, `/api/incidents/${e}/material`, {
    adhoc: { bezeichnung: 'Sandsack' },
    art: 'verbrauchsgut',
    menge: 200,
    br_id: sportplatz.id,
  });
  await anlegen(page, `/api/incidents/${e}/material`, {
    adhoc: { bezeichnung: 'Tauchpumpe' },
    br_id: sportplatz.id,
  });
  const kopplung = await anlegen<{ code: { code: string } }>(page, `/api/incidents/${e}/devices`, {
    ansicht: 'bereitstellungsraum',
    stelle_id: sportplatz.id,
    bezeichnung: 'Tablet BR',
  });
  const ausgegeben = async () => {
    const liste = (await (await page.request.get(`/api/incidents/${e}/material`)).json()) as {
      id: number;
      ausgegeben: number;
    }[];
    return liste.find((m) => m.id === saecke.id)?.ausgegeben ?? -1;
  };

  const kontext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const tablet = await kontext.newPage();
  try {
    await tablet.goto(`/koppeln#${kopplung.code.code}`);
    await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/br/${sportplatz.id}$`));

    const nav = tablet.getByRole('navigation', { name: 'Gerätenavigation' });
    await nav.getByRole('link', { name: 'Material' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/material$`));
    await tablet.getByRole('button', { name: 'Entnehmen: Sandsack' }).click();
    await expect(tablet.getByRole('heading', { level: 1, name: 'Sandsack' })).toBeVisible();
    await expect(tablet.getByRole('button', { name: 'Sandsack weitergeben' })).toBeVisible();
    const plusEins = tablet.getByRole('button', { name: '+1 Entnehmen' });
    for (let i = 0; i < 3; i++) await plusEins.click();
    await tablet.getByRole('button', { name: 'Buchen', exact: true }).click();
    await expect.poll(ausgegeben).toBe(3);

    await nav.getByRole('link', { name: 'Material' }).click();
    await tablet.getByRole('button', { name: /^Status Tauchpumpe:/ }).click();
    const status = tablet.getByRole('group', { name: 'Status' });
    await status.getByRole('button', { name: /defekt/i }).click();
    await expect(status.getByRole('button', { name: /defekt/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(tablet.getByRole('button', { name: 'Rückgängig: Tauchpumpe' })).toBeVisible();
  } finally {
    await kontext.close();
  }
});

/**
 * LLH-1075 Teil II (Spec `bereitstellungsraum-belegung`, „Eintreffen buchen in der Oberfläche“):
 * der Einweiser am Tablet (`handschuh`) bucht eine erwartete Einheit mit einem Tipp und ein
 * unangemeldetes Fahrzeug; die Führung am Desktop (`kompakt`) sieht die Meldung, das Kennzeichen
 * „nicht übernommen“ im Meldebild und in der Einheitenliste und übernimmt mit Abschnitt, danach ist
 * das Kennzeichen weg. Der Teil „ohne Netz vorgemerkt“ folgt mit der Schreib-Warteschlange
 * (Teil III).
 *
 * Mutationsprobe: in `geraetSicht.ts` `br-eintreffen` nur für `uhs-tablet` → der Knopf fehlt am
 * Tablet, der Schritt „Eintreffen buchen“ wird rot.
 */
test('LLH-1075: Eintreffen am Tablet, Übernahme durch die Führung', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await anmeldenAlsAdmin(page);
  const einsatz = await anlegen(page, '/api/incidents', {
    bezeichnung: `E2E BR Tor ${Date.now()}`,
  });
  const e = einsatz.id;
  const raum = await anlegen(page, `/api/incidents/${e}/staging-areas`, {
    bezeichnung: 'BR Sportplatz',
  });
  await anlegen(page, `/api/incidents/${e}/staging-areas/${raum.id}/status`, {
    status: 'aktiv',
  });
  await anlegen(page, `/api/incidents/${e}/sectors`, { name: 'EA Nord' });
  await anlegen(page, `/api/incidents/${e}/units`, { name: 'HLF Musterstadt' });
  const kopplung = await anlegen<{ kopplung: { id: number }; code: { code: string } }>(
    page,
    `/api/incidents/${e}/devices`,
    { ansicht: 'bereitstellungsraum', stelle_id: raum.id, bezeichnung: 'Tablet Tor' },
  );

  const kontext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const tablet = await kontext.newPage();
  try {
    await tablet.goto(`/koppeln#${kopplung.code.code}`);
    await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/br/${raum.id}$`));
    await stelleDichte(tablet, 'handschuh');

    // Erwartet, ein Tipp.
    await tablet.getByRole('button', { name: 'Eintreffen buchen' }).click();
    const dialog = tablet.getByRole('dialog', { name: 'Eintreffen buchen' });
    await expect(dialog.getByRole('searchbox', { name: 'Suche' })).toBeFocused();
    // Gemessen erst, wenn die Einblendung steht (sonst skaliert `ant-zoom` den Kasten).
    await eingeblendet(dialog);
    const treffer = dialog.getByRole('button', { name: 'Eintreffen HLF Musterstadt' });
    await haeltStufe(treffer, 72, 'Trefferknopf „Eintreffen“ (handschuh)');
    await treffer.click();
    await expect(tablet.getByText('HLF Musterstadt gebucht')).toBeVisible();
    const belegung = tablet.getByTestId('br-belegung');
    await expect(belegung.getByText('HLF Musterstadt')).toBeVisible();

    // Unangemeldet: der Suchtext wird der Funkrufname.
    await tablet.getByRole('button', { name: 'Eintreffen buchen' }).click();
    await dialog.getByRole('searchbox', { name: 'Suche' }).fill('Florian Nachbar 3');
    await dialog.getByRole('button', { name: 'Nicht in der Liste' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Funkrufname' })).toHaveValue(
      'Florian Nachbar 3',
    );
    await dialog.getByRole('textbox', { name: 'Trägerorganisation' }).fill('FF Nachbarstadt');
    await dialog.getByRole('button', { name: 'Unangemeldet buchen' }).click();
    await expect(
      tablet.getByText('Florian Nachbar 3 unangemeldet gebucht, Einsatzleitung informiert'),
    ).toBeVisible();
    // Die Einheit heißt wie ihr Fahrzeug: Zeile der Einheit und Fahrzeugzeile darunter.
    await expect(belegung.getByText('Florian Nachbar 3', { exact: true })).toHaveCount(2);
    await expect(belegung.getByText('nicht übernommen')).toBeVisible();
  } finally {
    await kontext.close();
  }

  // Die Führung am Desktop.
  const einheiten = (await (await page.request.get(`/api/incidents/${e}/units`)).json()) as {
    id: number;
    name: string;
  }[];
  const neu = einheiten.find((x) => x.name === 'Florian Nachbar 3');
  expect(neu, 'die unangemeldete Einheit ist angelegt').toBeDefined();

  await ladeInDichte(page, `/einsaetze/${e}/meldungen`, 'kompakt');
  const karte = page.locator('[data-meldung-id]').filter({ hasText: 'Florian Nachbar 3' });
  await expect(karte.getByRole('button', { name: 'Übernehmen' })).toBeVisible();
  await expect(karte.getByRole('button', { name: 'Abweisen' })).toBeVisible();

  await page.goto(`/einsaetze/${e}/kraefteuebersicht`);
  const zelle = page
    .locator('[data-lfh="kraefte-tafel"] [data-lfh="tafel-karte"]')
    .filter({ hasText: 'Florian Nachbar 3' });
  await expect(zelle.getByText('nicht übernommen')).toBeVisible();

  await page.goto(`/einsaetze/${e}/einheiten/${neu!.id}`);
  const paneel = page.getByRole('region', { name: 'Übernahme' });
  await paneel.getByRole('button', { name: 'Übernehmen' }).click();
  const uebernahme = page.getByRole('dialog', { name: 'Florian Nachbar 3 übernehmen' });
  await waehleIn(uebernahme.getByRole('combobox', { name: 'Abschnitt' }), 'EA Nord');
  await uebernahme.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText('Florian Nachbar 3 übernommen')).toBeVisible();
  await expect(paneel).toHaveCount(0);
  await expect(page.getByText('nicht übernommen')).toHaveCount(0);

  // Die Gliederung ist seit LLH-2542 die Tafel: die Karte steht jetzt unter „EA Nord“.
  await page.goto(`/einsaetze/${e}/kraefteuebersicht`);
  const nord = page.locator('[data-lfh="tafel-spalte"]').filter({ hasText: 'EA Nord' });
  await expect(
    nord.locator('[data-lfh="tafel-karte"]').filter({ hasText: 'Florian Nachbar 3' }),
  ).toBeVisible();
  await expect(page.getByText('nicht übernommen')).toHaveCount(0);
});

test('LLH-1075 Teil III: Eintreffen ohne Netz, nach abgerissener Antwort genau einmal', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await anmeldenAlsAdmin(page);
  const einsatz = await anlegen(page, '/api/incidents', {
    bezeichnung: `E2E BR offline ${Date.now()}`,
  });
  const e = einsatz.id;
  const raum = await anlegen(page, `/api/incidents/${e}/staging-areas`, {
    bezeichnung: 'BR Sportplatz',
  });
  await anlegen(page, `/api/incidents/${e}/staging-areas/${raum.id}/status`, {
    status: 'aktiv',
  });
  await anlegen(page, `/api/incidents/${e}/units`, { name: 'LF Nachbarort' });
  const kopplung = await anlegen<{ kopplung: { id: number }; code: { code: string } }>(
    page,
    `/api/incidents/${e}/devices`,
    { ansicht: 'bereitstellungsraum', stelle_id: raum.id, bezeichnung: 'Tablet Tor' },
  );
  const einheitenNamens = async (name: string) =>
    (
      (await (await page.request.get(`/api/incidents/${e}/units`)).json()) as { name: string }[]
    ).filter((x) => x.name === name).length;

  const kontext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const tablet = await kontext.newPage();
  try {
    await tablet.goto(`/koppeln#${kopplung.code.code}`);
    await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/br/${raum.id}$`));
    const dialog = tablet.getByRole('dialog', { name: 'Eintreffen buchen' });
    const belegung = tablet.getByTestId('br-belegung');
    const vorgemerkt = tablet.getByTestId('br-vorgemerkt');

    // Ohne Netz: vorgemerkt, beim Wiederverbinden gebucht. Die Einheitenliste lädt erst nach den
    // Freigaben; der Knopf ist schon vorher bedienbar. Also erst mit Netz auf die Kraft im Dialog
    // warten, sonst fehlt sie unter Last ganz.
    await expect(tablet.getByRole('button', { name: 'Eintreffen buchen' })).toBeEnabled();
    await tablet.getByRole('button', { name: 'Eintreffen buchen' }).click();
    const lfNachbarort = dialog.getByRole('button', { name: 'Eintreffen LF Nachbarort' });
    await expect(lfNachbarort).toBeVisible({ timeout: 30_000 });
    await kontext.setOffline(true);
    await lfNachbarort.click();
    await expect(tablet.getByText('Offline vorgemerkt: Eintreffen LF Nachbarort')).toBeVisible();
    await expect(vorgemerkt.getByText('LF Nachbarort')).toBeVisible();
    await kontext.setOffline(false);
    await expect(vorgemerkt).toHaveCount(0, { timeout: 30_000 });
    await expect(belegung.getByText('LF Nachbarort', { exact: true })).toBeVisible();

    // Abgerissene Antwort: der Server bucht, die Antwort erreicht das Tablet nicht.
    const pfad = `/api/incidents/${e}/staging-areas/${raum.id}/arrival`;
    const angekommen: number[] = [];
    tablet.on('response', (r) => {
      if (new URL(r.url()).pathname === pfad) angekommen.push(r.status());
    });
    let ersterStatus = 0;
    await tablet.route(
      `**/api/incidents/${e}/staging-areas/${raum.id}/arrival`,
      async (route) => {
        ersterStatus = (await durchreichen(route)).status();
        await route.abort('connectionreset');
      },
      { times: 1 },
    );
    await tablet.getByRole('button', { name: 'Eintreffen buchen' }).click();
    await dialog.getByRole('searchbox', { name: 'Suche' }).fill('Florian Nachbar 7');
    await dialog.getByRole('button', { name: 'Nicht in der Liste' }).click();
    await dialog.getByRole('button', { name: 'Unangemeldet buchen' }).click();
    await expect(
      tablet.getByText('Offline vorgemerkt: Eintreffen Florian Nachbar 7'),
    ).toBeVisible();
    expect(ersterStatus, 'der erste Versuch hat gebucht').toBe(201);
    // Nachsenden 201: der Server erkennt die Wiederholung an der client_id und liefert die erste
    // Buchung, statt sie als Doppelbuchung abzulehnen.
    await expect
      .poll(() => angekommen, { message: 'Nachsenden 201', timeout: 30_000 })
      .toEqual([201]);
    await expect(vorgemerkt).toHaveCount(0, { timeout: 30_000 });
    await expect(tablet.getByText('abgelehnt – prüfen')).toHaveCount(0);
    await expect(belegung.getByText('nicht übernommen')).toBeVisible();
  } finally {
    await kontext.close();
  }

  expect(await einheitenNamens('Florian Nachbar 7'), 'genau eine Einheit').toBe(1);
  const meldungen = (await (await page.request.get(`/api/incidents/${e}/reports`)).json()) as {
    inhalt: string;
  }[];
  expect(
    meldungen.filter((m) => m.inhalt.includes('Florian Nachbar 7')),
    'genau eine Meldung an die Einsatzleitung',
  ).toHaveLength(1);
  const detail = (await (
    await page.request.get(`/api/incidents/${e}/staging-areas/${raum.id}`)
  ).json()) as { einheiten: { name: string }[] };
  expect(detail.einheiten.map((x) => x.name).sort()).toEqual([
    'Florian Nachbar 7',
    'LF Nachbarort',
  ]);
});

/**
 * LLH-1085 Teil II (Spec `bereitstellungsraum-belegung`, „Abruf in der Oberfläche“; Spec
 * `funktionsansichten`, „Ansicht Bereitstellungsraum“): die Führung am Desktop (`kompakt`) ruft eine
 * bereitgestellte Einheit mit Ziel-Abschnitt und Auftrag ab; das Tablet des Raums (`handschuh`)
 * sieht sie live unter „Abgerufen“, ohne „Abruf zurücknehmen“, und bucht „Ausrücken buchen“. Danach
 * ist die Einheit dem Abschnitt unterstellt, steht in keinem Raum mehr, und der Verlauf nennt Abruf
 * und Austritt mit Ziel.
 *
 * Mutationsprobe: in `BrDetailPage.tsx` „Ausrücken buchen“ hinter `abrufen` legen → der Knopf
 * fehlt am Tablet, der Schritt „Ausrücken buchen“ wird rot.
 */
test('LLH-1085: Führung ruft ab, das Tablet bucht das Ausrücken', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await anmeldenAlsAdmin(page);
  const einsatz = await anlegen(page, '/api/incidents', {
    bezeichnung: `E2E BR Abruf ${Date.now()}`,
  });
  const e = einsatz.id;
  const raum = await anlegen(page, `/api/incidents/${e}/staging-areas`, {
    bezeichnung: 'BR Sportplatz',
  });
  await anlegen(page, `/api/incidents/${e}/staging-areas/${raum.id}/status`, {
    status: 'aktiv',
  });
  const deich = await anlegen(page, `/api/incidents/${e}/sectors`, { name: 'EA Deich' });
  const hlf = await anlegen(page, `/api/incidents/${e}/units`, { name: 'HLF Deich' });
  await anlegen(page, `/api/incidents/${e}/staging-areas/${raum.id}/occupancy`, {
    objekt_typ: 'einheit',
    objekt_id: hlf.id,
    art: 'eintritt',
  });
  const kopplung = await anlegen<{ kopplung: { id: number }; code: { code: string } }>(
    page,
    `/api/incidents/${e}/devices`,
    { ansicht: 'bereitstellungsraum', stelle_id: raum.id, bezeichnung: 'Tablet Tor' },
  );

  const kontext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const tablet = await kontext.newPage();
  try {
    await tablet.goto(`/koppeln#${kopplung.code.code}`);
    await tablet.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(tablet).toHaveURL(new RegExp(`/geraet/${e}/br/${raum.id}$`));
    await stelleDichte(tablet, 'handschuh');
    const tabletAbgerufen = tablet.getByTestId('br-abgerufen');
    await expect(tabletAbgerufen.getByText('Keine Kraft abgerufen')).toBeVisible();
    await expect(tablet.getByRole('button', { name: 'HLF Deich abrufen' })).toHaveCount(0);

    // Die Führung ruft ab.
    await ladeInDichte(page, `/einsaetze/${e}/bereitstellungsraeume/${raum.id}`, 'kompakt');
    await page.getByRole('button', { name: 'HLF Deich abrufen' }).click();
    const dialog = page.getByRole('dialog', { name: 'HLF Deich abrufen' });
    await waehleIn(dialog.getByRole('combobox', { name: 'Ziel-Abschnitt' }), 'EA Deich');
    await dialog.getByRole('textbox', { name: 'Auftrag' }).fill('Sandsackverbau');
    await dialog.getByRole('button', { name: 'Abrufen' }).click();
    await expect(
      page.getByText(/^HLF Deich abgerufen → EA Deich · Auftrag Nr\. \d+$/),
    ).toBeVisible();
    await expect(page.getByTestId('br-abgerufen').getByText('HLF Deich')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Abruf zurücknehmen für HLF Deich' }),
    ).toBeVisible();

    // Das Tablet sieht den Abruf live, ohne Ton, und bucht das Ausrücken.
    await expect(tabletAbgerufen.getByText('HLF Deich')).toBeVisible();
    await expect(tabletAbgerufen.locator('[data-lfh="br-abruf"]')).toContainText(
      /abgerufen\s*\d{4,6} → EA Deich · Auftrag Nr\. \d+/,
    );
    await expect(
      tablet.getByRole('button', { name: 'Abruf zurücknehmen für HLF Deich' }),
    ).toHaveCount(0);
    const ausruecken = tablet.getByRole('button', { name: 'Ausrücken buchen für HLF Deich' });
    await eingeblendet(ausruecken);
    await haeltStufe(ausruecken, 72, 'Knopf „Ausrücken buchen“ (handschuh)');
    await ausruecken.click();
    await expect(tablet.getByText('Einheit „HLF Deich“ ausgerückt')).toBeVisible();
    await expect(tabletAbgerufen.getByText('Keine Kraft abgerufen')).toBeVisible();
    await expect(tablet.getByText('Keine Einheiten bereitgestellt')).toBeVisible();

    // Der Verlauf nennt Abruf und Austritt mit Ziel.
    await tablet
      .getByRole('button', { name: 'Verlauf des Bereitstellungsraums BR Sportplatz' })
      .click();
    const eintraege = tablet.getByRole('list', { name: 'Verlauf' }).getByRole('listitem');
    await expect(eintraege.nth(0)).toContainText('Austritt nach EA Deich');
    await expect(eintraege.nth(1)).toContainText(/Abruf nach EA Deich \(Auftrag Nr\. \d+\)/);
  } finally {
    await kontext.close();
  }

  // Unterstellt und in keinem Raum mehr.
  const einheiten = (await (await page.request.get(`/api/incidents/${e}/units`)).json()) as {
    id: number;
    abschnitt_id: number | null;
    aktueller_br_id: number | null;
  }[];
  const nachher = einheiten.find((x) => x.id === hlf.id);
  expect(nachher?.abschnitt_id).toBe(deich.id);
  expect(nachher?.aktueller_br_id ?? null).toBeNull();
});
