import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { anmelden, demoEinsatz, expect, fuelle, test } from './kern';

/** Wegwerf-Ansicht LLH-2718: Marke „gespielt“ und Schalter gespielt/besetzt. */
const ausgabe = process.env.VERIFY_AUSGABE ?? '/tmp/lifeline-verify';

test.use({ viewport: { width: 1440, height: 900 } });

test('gespielte Stelle', async ({ page }) => {
  mkdirSync(ausgabe, { recursive: true });
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(`Ausnahme: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) fehler.push(`${r.status()} ${r.url()}`);
  });
  await anmelden(page);
  const demo = await demoEinsatz(page);
  const e = demo.id;
  const uhs = ((await (await page.request.get(`/api/incidents/${e}/uhs`)).json()) as {
    id: number;
    storniert_at?: string | null;
  }[]).find((u) => !u.storniert_at)!;
  const einheit = ((await (await page.request.get(`/api/incidents/${e}/units`)).json()) as {
    id: number;
    aufgeloest_at?: string | null;
  }[]).find((x) => !x.aufgeloest_at)!;
  const script = await fuelle<{ id: number }>(page, 'post', '/api/exercise-scripts', {
    version: 1,
    format: 'lifeline-hub/drehbuch',
    title: 'Starkregen mit gespielten Stellen',
    seed: 4711,
    injects: [],
    cast: [
      { role: 'UHS 1', kind: 'uhs' },
      { role: 'Streife 1', kind: 'einheit' },
      { role: 'Leitstelle', kind: 'leitstelle' },
    ],
  });
  await fuelle(page, 'post', `/api/incidents/${e}/exercise`, {
    script_id: script.id,
    cast: [
      { role: 'UHS 1', uhs_id: uhs.id },
      { role: 'Streife 1', unit_id: einheit.id },
    ],
  });
  await fuelle(page, 'post', `/api/incidents/${e}/exercise/start`);
  await fuelle(page, 'put', `/api/incidents/${e}/exercise/cast/2/played`, { played: false });
  const m = await fuelle<{ id: number }>(page, 'post', `/api/incidents/${e}/reports`, {
    absender: 'UHS 1',
    meldeweg: 'funk',
    inhalt: 'UHS 1: Eine Person gefunden, ansprechbar. Bitte übernehmen.',
    ereigniszeit: new Date().toISOString().slice(0, 19).replace('T', ' '),
  });
  const p = await fuelle<{ id: number }>(page, 'post', `/api/incidents/${e}/persons`, {
    vorname: 'Mia',
    name: 'Muster',
    geschlecht: 'weiblich',
  });

  // Was der Takt (LLH-2717) und ein Modell (Teile 5–7) täten: Konto der Rolle als Verfasser.
  const lauf = JSON.parse(process.env.LIFELINE_DOKU_LAUF!) as { datenbank: string };
  const db = new DatabaseSync(lauf.datenbank);
  db.exec('PRAGMA busy_timeout = 5000');
  const org = db.prepare('SELECT org_id FROM einsatz WHERE id = ?').get(e) as { org_id: number };
  const konto = db
    .prepare(
      "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle) VALUES (?, 'UHS 1 · gespielt', 'geraet-verify-uhs1', '!', 'keiner', 'keine') RETURNING id",
    )
    .get(org.org_id) as { id: number };
  db.prepare(
    "UPDATE uebung_rolle SET konto_id = ?, lauf = '{\"lage\":\"1 von 10 Plätzen belegt\"}' WHERE rolle = 'UHS 1' AND uebung_id = (SELECT id FROM uebung WHERE einsatz_id = ? AND zustand <> 'beendet')",
  ).run(konto.id, e);
  db.prepare('UPDATE meldung SET erfasst_von_id = ? WHERE id = ?').run(konto.id, m.id);
  db.prepare(
    "UPDATE etb_eintrag SET erfasser_id = ? WHERE einsatz_id = ? AND inhalt LIKE '%Eine Person gefunden%'",
  ).run(konto.id, e);
  db.prepare('UPDATE einsatz_person SET erfasst_von = ? WHERE id = ?').run(konto.id, p.id);
  db.close();

  const bild = async (name: string) => {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const datei = join(ausgabe, `${name}.png`);
    await page.screenshot({ path: datei });
    console.log(`Bild: ${datei}`);
  };

  await page.goto(`/einsaetze/${e}/meldungen`);
  await expect(page.getByText('gespielt · UHS 1').first()).toBeVisible();
  await bild('01-meldungen');
  await page.goto(`/einsaetze/${e}/etb`);
  await expect(page.getByText('gespielt · UHS 1').first()).toBeVisible();
  await bild('02-etb');
  await page.goto(`/einsaetze/${e}/personen`);
  await expect(page.getByText('gespielt · UHS 1').first()).toBeVisible();
  await bild('03-personen');
  await page.goto(`/einsaetze/${e}/personen/${p.id}`);
  await expect(page.getByText('gespielt · UHS 1').first()).toBeVisible();
  await bild('04-person');
  await page.goto(`/einsaetze/${e}/einsatzdaten/regie`);
  const paneel = page.locator('[data-lfh="uebung-zuordnung"]');
  await expect(paneel).toBeVisible();
  await expect(page.getByText('1 von 10 Plätzen belegt')).toBeVisible();
  await bild('05-regie-stellen');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.getByText('1 von 10 Plätzen belegt')).toBeVisible();
  await bild('06-regie-stellen-dunkel');
  await page.goto(`/einsaetze/${e}/meldungen`);
  await expect(page.getByText('gespielt · UHS 1').first()).toBeVisible();
  await bild('07-meldungen-dunkel');
  expect(fehler).toEqual([]);
});
