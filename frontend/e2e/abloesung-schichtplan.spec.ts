import { expect, test, type Locator, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { lasseLosUeber } from './zug-kern';

/**
 * Ablösung, Schichtplan (LLH-1554): Raster mit Aufziehen, Verschieben, Kanten und Personen ziehen,
 * dazu derselbe Ablauf nur mit der Tastatur — gegen den echten Server.
 *
 * Gesät werden die Einheiten „Streife 2“ und „RTW 1“ und die Kräfte „Anna Plan“ und „Ben Plan“
 * (ad hoc, ohne Einheit, also „Verfügbar“). Geprüft wird jeweils, was der Server danach hält:
 * die Zeit eines Blocks liegt auf 5 Minuten und dauert mindestens 10, ein verschobener Block
 * wechselt die Zeile, eine gezogene Person steht im Block.
 *
 * jsdom sieht weder Zeigerzüge noch dnd-kit; deshalb hier.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

interface Block {
  id: number;
  von: string;
  bis: string;
  posten: { art: string; einheit_id?: number | null };
  personen?: { name: string }[] | null;
}

const MIN = 60_000;
const ms = (wire: string) => Date.parse(`${wire.replace(' ', 'T')}Z`);

/** Zeigerzug in Schritten von `von` nach `nach` (Seitenkoordinaten). */
async function zug(page: Page, von: { x: number; y: number }, nach: { x: number; y: number }) {
  await page.mouse.move(von.x, von.y);
  await page.mouse.down();
  await page.mouse.move(nach.x, nach.y, { steps: 12 });
  await page.mouse.up();
}

async function mitte(l: Locator) {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

test('Schichtplan: Block aufziehen, verschieben, Kante ziehen, Person ziehen', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await anmelden(page, { startseite: false });

  const neu = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Schichtplan ${Date.now()}` },
  });
  expect(neu.ok(), `Seeding Einsatz: ${neu.status()}`).toBeTruthy();
  const einsatzId = ((await neu.json()) as { id: number }).id;
  const basis = `/api/incidents/${einsatzId}`;
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const streife = await sende('units', { name: 'Streife 2' });
  const rtw = await sende('units', { name: 'RTW 1' });
  await sende('personnel', { adhoc: { name: 'Anna Plan' } });
  const bloecke = async () => {
    const antwort = await page.request.get(`${basis}/reliefs/shift-plan`);
    return ((await antwort.json()) as { bloecke: Block[] }).bloecke;
  };

  await page.goto(`/einsaetze/${einsatzId}/abloesung?ansicht=plan`);
  const raster = page.getByRole('region', { name: 'Schichtplan' });
  const spurStreife = raster.locator(
    `[data-raster-zeile="einheit:${streife.id}"] [data-lfh="schichtplan-spur"]`,
  );
  const spurRtw = raster.locator(
    `[data-raster-zeile="einheit:${rtw.id}"] [data-lfh="schichtplan-spur"]`,
  );
  await expect(spurStreife).toBeVisible();
  await expect(
    page.getByRole('complementary', { name: 'Personen zum Einteilen' }).getByText('Anna Plan'),
  ).toBeVisible();

  // ── Aufziehen ──────────────────────────────────────────────────────────────────────────
  const s = await mitte(spurStreife);
  await zug(page, { x: s.b.x + s.b.width * 0.5, y: s.y }, { x: s.b.x + s.b.width * 0.7, y: s.y });
  const block = raster.locator('[data-lfh="schichtplan-block"]');
  await expect(block).toHaveCount(1);
  await expect.poll(async () => (await bloecke()).length).toBe(1);
  const [angelegt] = await bloecke();
  expect(angelegt.posten.einheit_id).toBe(streife.id);
  const dauer = ms(angelegt.bis) - ms(angelegt.von);
  expect(dauer).toBeGreaterThanOrEqual(10 * MIN);
  expect(ms(angelegt.von) % (5 * MIN)).toBe(0);
  expect(ms(angelegt.bis) % (5 * MIN)).toBe(0);
  await expect(block).toHaveAttribute('data-ampel', 'ohne-soll');

  // ── Verschieben in die Zeile des RTW, eine halbe Blockbreite später ───────────────────────
  const k = await mitte(block);
  const r = await mitte(spurRtw);
  await zug(page, { x: k.x, y: k.y }, { x: k.x + k.b.width / 2, y: r.y });
  await expect.poll(async () => (await bloecke())[0].posten.einheit_id).toBe(rtw.id);
  const [verschoben] = await bloecke();
  expect(ms(verschoben.bis) - ms(verschoben.von)).toBe(dauer);
  expect(ms(verschoben.von)).toBeGreaterThan(ms(angelegt.von));

  // ── Rechte Kante ziehen: der Block wird länger ───────────────────────────────────────────
  const imRtw = raster.locator(
    `[data-raster-zeile="einheit:${rtw.id}"] [data-lfh="schichtplan-block"]`,
  );
  await expect(imRtw).toHaveCount(1);
  const kb = (await imRtw.boundingBox())!;
  await zug(
    page,
    { x: kb.x + kb.width - 3, y: kb.y + kb.height / 2 },
    { x: kb.x + kb.width + kb.width / 2, y: kb.y + kb.height / 2 },
  );
  await expect
    .poll(async () => {
      const [b] = await bloecke();
      return ms(b.bis) - ms(b.von);
    })
    .toBeGreaterThan(dauer);
  expect(ms((await bloecke())[0].von)).toBe(ms(verschoben.von));

  // ── Person aus der Seitenleiste auf den Block ziehen ─────────────────────────────────────
  const anna = page.locator('[data-lfh="schichtplan-person"]').filter({ hasText: 'Anna Plan' });
  const a = await mitte(anna);
  const z = await mitte(imRtw);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(z.x, z.y, { steps: 16 });
  await lasseLosUeber(page, imRtw);
  await expect
    .poll(async () => (await bloecke())[0].personen?.map((p) => p.name))
    .toEqual(['Anna Plan']);
  await expect(imRtw).toContainText('Anna Plan');
});

test('Schichtplan: derselbe Ablauf nur mit der Tastatur', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await anmelden(page, { startseite: false });

  const neu = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Schichtplan Tastatur ${Date.now()}` },
  });
  const einsatzId = ((await neu.json()) as { id: number }).id;
  const basis = `/api/incidents/${einsatzId}`;
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const streife = await sende('units', { name: 'Streife 3' });
  const uhs = await sende('uhs', { bezeichnung: 'UHS Markt', typ: 'behandlungsplatz' });
  await sende('personnel', { adhoc: { name: 'Ben Plan' } });
  const bloecke = async () => {
    const antwort = await page.request.get(`${basis}/reliefs/shift-plan`);
    return ((await antwort.json()) as { bloecke: Block[] }).bloecke;
  };

  await page.goto(`/einsaetze/${einsatzId}/abloesung?ansicht=plan`);
  await expect(page.getByRole('region', { name: 'Schichtplan' })).toBeVisible();

  // ── Anlegen: „Block anlegen“ per Tab erreichen ───────────────────────────────────────────
  const anlegen = page.getByRole('button', { name: 'Block anlegen' });
  await anlegen.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Block anlegen' });
  await expect(dialog).toBeVisible();
  // Fokus steht im ersten Feld (Posten).
  await page.keyboard.type('Streife 3');
  await page.keyboard.press('Enter');
  // Zwischen den Feldern liegt je ein Kalenderknopf; die Felder direkt fassen statt Tab zu zählen.
  await dialog.getByRole('textbox', { name: 'Beginn' }).focus();
  await page.keyboard.type('2300');
  await dialog.getByRole('textbox', { name: 'Ende' }).focus();
  await page.keyboard.type('2330');
  await dialog.getByRole('combobox', { name: 'Personen' }).focus();
  await page.keyboard.type('Ben');
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await bloecke()).length).toBe(1);
  const [angelegt] = await bloecke();
  expect(angelegt.posten.einheit_id).toBe(streife.id);
  expect(ms(angelegt.bis) - ms(angelegt.von)).toBe(30 * MIN);
  expect(angelegt.personen?.map((p) => p.name)).toEqual(['Ben Plan']);

  // ── Verschieben: Block per Tab fassen, im Dialog Posten und Ende ändern ─────────────────
  await page.getByRole('radio', { name: 'Einsatz' }).click();
  const block = page.locator('[data-lfh="schichtplan-block"]');
  await block.focus();
  await page.keyboard.press('Enter');
  const bearbeiten = page.getByRole('dialog', { name: 'Block Streife 3' });
  await expect(bearbeiten).toBeVisible();
  await page.keyboard.type('UHS Markt');
  await page.keyboard.press('Enter');
  const ende = bearbeiten.getByRole('textbox', { name: 'Ende' });
  await ende.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('2345');
  await bearbeiten.getByRole('button', { name: 'Speichern' }).focus();
  await page.keyboard.press('Enter');
  await expect(bearbeiten).toBeHidden();
  await expect.poll(async () => (await bloecke())[0].posten.art).toBe('uhs');
  const [geaendert] = await bloecke();
  expect(ms(geaendert.bis) - ms(geaendert.von)).toBe(45 * MIN);
  expect(geaendert.personen?.map((p) => p.name)).toEqual(['Ben Plan']);
  expect(uhs.id).toBeGreaterThan(0);
});

test('Schichtplan: Kopie per Zug und per Dialog, Blöcke erzeugen mit Konflikt (LLH-1584)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await anmelden(page, { startseite: false });

  const neu = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Schichtplan Kopie ${Date.now()}` },
  });
  const einsatzId = ((await neu.json()) as { id: number }).id;
  const basis = `/api/incidents/${einsatzId}`;
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const streife = await sende('units', { name: 'Streife 4' });
  const rtw = await sende('units', { name: 'RTW 4' });
  const ktw = await sende('units', { name: 'KTW 4' });
  const cara = await sende('personnel', { adhoc: { name: 'Cara Plan' } });
  const bloecke = async () => {
    const antwort = await page.request.get(`${basis}/reliefs/shift-plan`);
    return (
      (await antwort.json()) as {
        bloecke: (Block & { soll_anzahl?: number | null; notiz?: string | null })[];
      }
    ).bloecke;
  };

  // Ein Block in der nächsten vollen Stunde an der Streife: Soll 2, Cara, mit Notiz. Die 12-h-Spanne
  // beginnt zwei Stunden vor jetzt, er steht also im Raster.
  const wire = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
  const stunde = Math.ceil(Date.now() / (60 * MIN)) * 60 * MIN;
  const original = await sende('reliefs/shift-plan/blocks', {
    posten: { art: 'einheit', einheit_id: streife.id },
    von: wire(stunde),
    bis: wire(stunde + 60 * MIN),
    soll_anzahl: 2,
    personen: [{ art: 'einsatz', einsatz_personal_id: cara.id }],
    notiz: 'Schlüssel an der Wache',
  });
  expect(original).toBeTruthy();

  await page.goto(`/einsaetze/${einsatzId}/abloesung?ansicht=plan`);
  const raster = page.getByRole('region', { name: 'Schichtplan' });
  const blockStreife = raster.locator(
    `[data-raster-zeile="einheit:${streife.id}"] [data-lfh="schichtplan-block"]`,
  );
  const spurRtw = raster.locator(
    `[data-raster-zeile="einheit:${rtw.id}"] [data-lfh="schichtplan-spur"]`,
  );
  await expect(blockStreife).toHaveCount(1);

  // ── Kopie per Zug: Alt halten, in die Zeile des RTW ziehen ───────────────────────────────
  const k = await mitte(blockStreife);
  const r = await mitte(spurRtw);
  await page.keyboard.down('Alt');
  await page.mouse.move(k.x, k.y);
  await page.mouse.down();
  await page.mouse.move(k.x, r.y, { steps: 12 });
  await expect(raster).toHaveAttribute('data-zug', 'kopieren');
  await expect(raster.locator('[data-lfh="schichtplan-schatten"]')).toContainText('Kopie');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(async () => (await bloecke()).length).toBe(2);
  const kopie = (await bloecke()).find((b) => b.posten.einheit_id === rtw.id)!;
  expect(ms(kopie.von)).toBe(stunde);
  expect(ms(kopie.bis)).toBe(stunde + 60 * MIN);
  expect(kopie.personen?.map((p) => p.name)).toEqual(['Cara Plan']);
  expect(kopie.soll_anzahl).toBe(2);
  expect(kopie.notiz ?? null).toBeNull();
  // Das Original steht unverändert.
  const davor = (await bloecke()).find((b) => b.posten.einheit_id === streife.id)!;
  expect(ms(davor.von)).toBe(stunde);

  // ── Kopie per Dialog: als nächster Block, ohne Personen; der Dialog zeigt die Kopie ───────
  await blockStreife.click();
  const dialog = page.getByRole('dialog', { name: 'Block Streife 4' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Als nächsten Block kopieren' }).click();
  await expect.poll(async () => (await bloecke()).length).toBe(3);
  const folge = (await bloecke()).find(
    (b) => b.posten.einheit_id === streife.id && ms(b.von) === stunde + 60 * MIN,
  )!;
  expect(ms(folge.bis)).toBe(stunde + 120 * MIN);
  expect(folge.personen ?? []).toEqual([]);
  expect(folge.soll_anzahl).toBe(2);
  await expect(dialog).toBeVisible();
  // Die Kopie trägt Cara nicht: der Dialog zeigt jetzt den Folgeblock.
  await expect(dialog.getByText('Cara Plan')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();

  // ── Blöcke erzeugen am KTW, zweimal derselbe Zeitraum: beim zweiten Mal ein Konflikt ──
  // Seit LLH-2418 (A2) unter „Mehr“ der Werkzeugzeile.
  const erzeuge = async () => {
    await page.getByRole('button', { name: /^Mehr zum / }).click();
    await page.getByRole('menuitem', { name: 'Blöcke erzeugen' }).click();
    const d = page.getByRole('dialog', { name: 'Blöcke erzeugen' });
    await expect(d).toBeVisible();
    await page.keyboard.type('KTW 4');
    await page.keyboard.press('Enter');
    await d.getByRole('textbox', { name: 'Beginn' }).focus();
    await page.keyboard.type('2300');
    await d.getByRole('textbox', { name: 'Ende' }).focus();
    await page.keyboard.type('2330');
    await d.getByRole('textbox', { name: 'Länge je Schicht' }).fill('30 min');
    await d.getByRole('button', { name: 'Blöcke erzeugen' }).click();
    return d;
  };
  const erster = await erzeuge();
  await expect(erster).toBeHidden();
  await expect
    .poll(async () => (await bloecke()).filter((b) => b.posten.einheit_id === ktw.id).length)
    .toBe(1);
  const zweiter = await erzeuge();
  await expect(zweiter.locator('[data-lfh="schichtplan-erzeugen-konflikte"] li')).toHaveCount(1);
  await expect(zweiter.locator('[data-lfh="schichtplan-erzeugen-konflikte"]')).toContainText(
    'überschneidet sich mit',
  );
  await expect(zweiter).toBeVisible();
  expect((await bloecke()).filter((b) => b.posten.einheit_id === ktw.id)).toHaveLength(1);
});

test('Schichtplan (LLH-1600): Kontextmenü eines Blocks — kopieren, bearbeiten, löschen', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await anmelden(page, { startseite: false });

  const neu = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Schichtplan Kontextmenü ${Date.now()}` },
  });
  const einsatzId = ((await neu.json()) as { id: number }).id;
  const basis = `/api/incidents/${einsatzId}`;
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const streife = await sende('units', { name: 'Streife 6' });
  const bloecke = async () => {
    const antwort = await page.request.get(`${basis}/reliefs/shift-plan`);
    return ((await antwort.json()) as { bloecke: Block[] }).bloecke;
  };
  const wire = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
  const stunde = Math.ceil(Date.now() / (60 * MIN)) * 60 * MIN;
  await sende('reliefs/shift-plan/blocks', {
    posten: { art: 'einheit', einheit_id: streife.id },
    von: wire(stunde),
    bis: wire(stunde + 60 * MIN),
  });

  await page.goto(`/einsaetze/${einsatzId}/abloesung?ansicht=plan`);
  const raster = page.getByRole('region', { name: 'Schichtplan' });
  const bloeckeImRaster = raster.locator(
    `[data-raster-zeile="einheit:${streife.id}"] [data-lfh="schichtplan-block"]`,
  );
  await expect(bloeckeImRaster).toHaveCount(1);
  const menue = page.getByRole('menu', { name: /^Aktionen zu Streife 6/ });

  // ── Rechtsklick: Menü am Block, „Als nächsten Block kopieren“ kopiert ohne Dialog ──────────
  await bloeckeImRaster.first().click({ button: 'right' });
  await expect(menue).toBeVisible();
  await expect(menue.getByRole('menuitem')).toHaveText([
    'Bearbeiten',
    'Als nächsten Block kopieren',
    'Block löschen …',
  ]);
  await menue.getByRole('menuitem', { name: 'Als nächsten Block kopieren' }).click();
  await expect(menue).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => (await bloecke()).length).toBe(2);
  await expect(bloeckeImRaster).toHaveCount(2);
  const folge = (await bloecke()).find((b) => ms(b.von) === stunde + 60 * MIN)!;
  expect(ms(folge.bis)).toBe(stunde + 120 * MIN);

  // ── Tastatur: Umschalt+F10 am fokussierten Block, „Bearbeiten“ öffnet den Blockdialog ─────
  // Die Maus weg: stünde sie über dem neuen Menü, machte ihr Hover einen anderen Eintrag aktiv.
  await page.mouse.move(0, 0);
  await bloeckeImRaster.first().focus();
  await page.keyboard.press('Shift+F10');
  await expect(menue).toBeVisible();
  await expect(menue.getByRole('menuitem', { name: 'Bearbeiten' })).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Block Streife 6' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();

  // ── Löschen fragt im Dialog nach; „Behalten“ lässt ihn stehen, „Block löschen“ löscht ──────
  const zweiter = raster.locator(`[data-lfh="schichtplan-block"][data-block-id="${folge.id}"]`);
  await zweiter.click({ button: 'right' });
  await menue.getByRole('menuitem', { name: 'Block löschen …' }).click();
  const rueckfrage = page.getByRole('dialog', { name: 'Block löschen?' });
  await expect(rueckfrage).toBeVisible();
  await rueckfrage.getByRole('button', { name: 'Behalten' }).click();
  await expect(rueckfrage).toBeHidden();
  expect(await bloecke()).toHaveLength(2);
  await zweiter.click({ button: 'right' });
  await menue.getByRole('menuitem', { name: 'Block löschen …' }).click();
  await rueckfrage.getByRole('button', { name: 'Block löschen' }).click();
  await expect.poll(async () => (await bloecke()).map((b) => b.id)).not.toContain(folge.id);
  await expect(bloeckeImRaster).toHaveCount(1);
});

/** Wire-Zeit des Servers (`YYYY-MM-DD HH:mm:ss`, UTC), auf 5 Minuten abgerundet. */
function wireZeit5(msZeit: number): string {
  const d = new Date(Math.floor(msZeit / (5 * MIN)) * 5 * MIN);
  const zwei = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${zwei(d.getUTCMonth() + 1)}-${zwei(d.getUTCDate())} ` +
    `${zwei(d.getUTCHours())}:${zwei(d.getUTCMinutes())}:00`
  );
}

/**
 * Kriterium 12 der Prüfliste (LLH-1586) für die Zeilen des Schichtplans im Einsatz, Spec
 * `kraefte-schichtplan`, „Zeilen ohne Sprung“ (LLH-1604): die Pause steht immer zuletzt, jede neue
 * Einheit kommt also VOR ihr ins Raster. Der Zeiger steht über einem Pausenblock; eine Einheit,
 * die der „andere Schirm“ (`page.request`, dasselbe Konto) anlegt, wartet hinter dem Sammelbanner,
 * der Block bleibt stehen. „anzeigen“ stellt die Einheit in ihre Zeile.
 */
test('Schichtplan (LLH-1604): eine fremde Einheit wartet hinter dem Banner, nichts springt', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await anmelden(page);

  const neu = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Schichtplan Schleuse ${Date.now()}` },
  });
  expect(neu.ok(), `Seeding Einsatz: ${neu.status()}`).toBeTruthy();
  const einsatzId = ((await neu.json()) as { id: number }).id;
  const basis = `/api/incidents/${einsatzId}`;
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  await sende('units', { name: 'Streife 2' });
  await sende('reliefs/shift-plan/blocks', {
    posten: { art: 'pause' },
    von: wireZeit5(Date.now()),
    bis: wireZeit5(Date.now() + 2 * 60 * MIN),
  });

  const strom = page.waitForResponse(
    (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
  );
  await page.goto(`/einsaetze/${einsatzId}/abloesung?ansicht=plan`);
  await strom;
  const raster = page.getByRole('region', { name: 'Schichtplan' });
  const zeilen = raster.locator('[data-lfh="schichtplan-zeile"]');
  const unterZeiger = raster.locator('[data-raster-zeile="pause"] [data-lfh="schichtplan-block"]');
  await expect(unterZeiger).toBeVisible();
  await expect(zeilen).toHaveCount(2); // Streife 2, Pause
  await unterZeiger.hover();
  const vorher = (await unterZeiger.boundingBox())!;

  const ktw = await sende('units', { name: 'KTW 9' });

  const banner = page.locator('[data-lfh="schichtplan-schleuse"] [data-lfh="sammelbanner"]');
  await expect(banner, 'die neue Einheit wartet hinter dem Banner').toContainText('1 neuer Posten');
  await expect(zeilen).toHaveCount(2);
  const nachher = (await unterZeiger.boundingBox())!;
  expect(
    { x: nachher.x, y: nachher.y, breite: nachher.width, hoehe: nachher.height },
    'der Block unter dem Zeiger bleibt, wo er war',
  ).toEqual({ x: vorher.x, y: vorher.y, breite: vorher.width, hoehe: vorher.height });

  await banner.getByRole('button', { name: 'anzeigen' }).click();
  await expect(banner).toHaveCount(0);
  await expect(raster.locator(`[data-raster-zeile="einheit:${ktw.id}"]`)).toBeVisible();
  await expect(zeilen).toHaveCount(3);
});
