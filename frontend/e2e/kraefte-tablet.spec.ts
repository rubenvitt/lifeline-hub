import { expect, test, type Locator, type Page } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { anmelden, tafelKarte } from './meldebild-kern';

/**
 * Kräfte-Tafel und Arbeitsplatz am Tablet (LLH-2544, Entwurf E1–E6): Kontext `tablet` 1280 × 800
 * mit Finger, in `komfortabel` und `handschuh`. Belegt Prüfliste 1 (Treffläche ≥ 48 bzw. 72 px),
 * 2 (Handschuh: alles bedienbar, jede Umgliederung über das Menü) und 13 (Fokus nie unter dem
 * klebenden Spaltenkopf). Die Fükw-Form (`kompakt`) bleibt: sechs Fragen, keine Seitenmarke,
 * drei Spalten im Arbeitsplatz.
 *
 * `hasTouch` geht nur über `test.use`; der Fükw-Durchgang prüft deshalb nur, was ohne Finger gilt.
 */
test.use({ hasTouch: true, viewport: { width: 1280, height: 800 } });

const SUBPIXEL = 0.5;
const STAFFEL = [
  { dichte: 'komfortabel', soll: 48 },
  { dichte: 'handschuh', soll: 72 },
] as const;

const PERSON = 'Exempel, Tim';
const FREI = 'Vorlage, Svenja';

async function seede(page: Page) {
  const einsatz = await einsatzPerApi(page, 'Tablet Musterstadt');
  const basis = `/api/incidents/${einsatz}`;
  const neu = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}${pfad}`, { data });
    expect(antwort.ok(), `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  const nord = await neu('/sectors', { name: 'Abschnitt Nord' });
  await neu('/sectors', { name: 'Abschnitt Süd' });
  await neu('/sectors', { name: 'Abschnitt Hafen' });
  await neu('/sectors', { name: 'Abschnitt Bahnhof' });
  const zug = await neu('/units', { name: '1. Zug Nordwest', abschnitt_id: nord });
  // Genug Karten in einer Spalte, dass die Tafel senkrecht rollt (Prüfliste 13).
  for (let i = 1; i <= 6; i++) {
    await neu('/units', { name: `Gruppe Nord ${i}`, abschnitt_id: nord });
  }
  const trupp = await neu('/units', { name: 'Trupp Logistik' });
  const person = await neu('/personnel', { adhoc: { name: PERSON } });
  const platz = await page.request.put(`${basis}/personnel/${person}/placement`, {
    data: { unit_id: trupp, vehicle_id: null },
  });
  expect(platz.ok(), `Seeding placement: ${platz.status()} ${await platz.text()}`).toBe(true);
  const frei = await neu('/personnel', { adhoc: { name: FREI } });
  return { einsatz, nord, zug, trupp, person, frei };
}

async function lade(page: Page, pfad: string, dichte: string) {
  await page.addInitScript((d) => localStorage.setItem('lifeline-hub.dichte', d), dichte);
  await page.goto(pfad);
  await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
}

async function hoehe(ziel: Locator): Promise<number> {
  const b = await ziel.boundingBox();
  expect(b, 'Ziel steht im Layout').not.toBeNull();
  return b!.height;
}

async function haeltStufe(ziel: Locator, soll: number, name: string) {
  const h = await hoehe(ziel);
  expect(h, `${name}: ${h}px, Soll ≥ ${soll}`).toBeGreaterThanOrEqual(soll - SUBPIXEL);
}

async function alleHalten(ziele: Locator, soll: number, name: string, anzahl: number) {
  await expect(ziele).toHaveCount(anzahl);
  for (let i = 0; i < anzahl; i++) await haeltStufe(ziele.nth(i), soll, `${name} ${i + 1}`);
}

/** Die Seite rollt nicht waagerecht; die Tafel rollt in sich. */
async function keinSeitenueberlauf(page: Page, wo: string) {
  const m = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(m.scroll, `${wo}: Seite rollt waagerecht`).toBeLessThanOrEqual(m.client + SUBPIXEL);
}

for (const { dichte, soll } of STAFFEL) {
  test(`Tafel am Tablet (${dichte}): drei Fragen, Seitenmarke, Griffe ≥ ${soll} px, Menüweg mit dem Finger`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await anmelden(page, { startseite: false });
    const s = await seede(page);
    await lade(page, `/einsaetze/${s.einsatz}/kraefteuebersicht`, dichte);
    const tafel = page.getByRole('region', { name: 'Tafel nach Abschnitten' });
    const trupp = tafelKarte(page, `eh-${s.trupp}`);
    await expect(trupp.getByRole('button', { name: PERSON, exact: true })).toBeVisible();

    // Fragezeile (E2): zwei Fragen und „Weitere Fragen“, die vier übrigen in der Blase.
    const zeile = page.locator('[data-lfh="fragezeile"]');
    await expect(zeile).toHaveAttribute('data-form', 'tablet');
    await alleHalten(zeile.locator(':scope > button'), soll, 'Feld der Fragezeile', 3);
    const weitere = zeile.locator('[data-lfh="frage-weitere"]');
    await expect(weitere).toHaveAccessibleName(/^Weitere Fragen: Da \d+, Ablösung/);
    await weitere.tap();
    const blase = page.getByRole('group', { name: 'Weitere Fragen' });
    await alleHalten(blase.getByRole('button'), soll, 'Frage in der Blase', 4);
    await blase.getByRole('button', { name: /^Wer ist da/ }).tap();
    await expect(blase.getByRole('button', { name: /^Wer ist da/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(blase).toBeHidden();
    await expect(weitere).toHaveAttribute('data-gewaehlt', 'true');
    await expect(weitere).toHaveAccessibleName(/^Weitere Fragen: Da \d+ \(gewählt\)/);
    // Wahl zurücknehmen, damit nichts gedämpft ist.
    await weitere.tap();
    await blase.getByRole('button', { name: /^Wer ist da/ }).tap();
    await page.keyboard.press('Escape');
    await expect(weitere).not.toHaveAttribute('data-gewaehlt', 'true');

    // Griffe (E4): Kartenname, ⋮ und Personenname in der Stufe, Mittelzeile ≥ 40 px.
    await haeltStufe(trupp.locator('[data-lfh="tafel-karte-name"]'), soll, 'Kartenname');
    await haeltStufe(
      trupp.getByRole('button', { name: 'Aktionen zu Trupp Logistik' }),
      soll,
      '⋮ der Karte',
    );
    await haeltStufe(trupp.getByRole('button', { name: PERSON, exact: true }), soll, 'Person');
    const mittel = trupp.locator('[data-lfh="tafel-mittel"]').first();
    expect(await hoehe(mittel), 'Mittelzeile').toBeGreaterThanOrEqual(40 - SUBPIXEL);

    // Name und Stärke einer Karte überlagern sich nicht (Befund vor LLH-2544).
    for (const karte of await tafel.locator('[data-lfh="tafel-karte"]').all()) {
      const name = await karte.locator('[data-lfh="tafel-karte-name"]').first().boundingBox();
      const staerke = await karte.locator('[data-lfh="tafel-staerke"]').first().boundingBox();
      if (!name || !staerke) continue;
      expect(
        name.x + name.width,
        `Name reicht nicht unter die Stärke (${await karte.getAttribute('data-key')})`,
      ).toBeLessThanOrEqual(staerke.x + SUBPIXEL);
    }

    // Seitenmarke (E3): ein Strich je Spalte in der Stufe; ein Tipp rollt die Spalte an den Rand.
    const spalten = tafel.locator('[data-lfh="tafel-spalte"]');
    const n = await spalten.count();
    expect(n, 'mehr Spalten als im Bild').toBeGreaterThanOrEqual(4);
    const striche = page.locator('[data-lfh="tafel-seitenmarke-strich"]');
    await alleHalten(striche, soll, 'Strich der Seitenmarke', n);
    await striche.last().tap();
    const letzte = spalten.last();
    await expect(async () => {
      const t = (await tafel.boundingBox())!;
      const l = (await letzte.boundingBox())!;
      expect(l.x + l.width).toBeLessThanOrEqual(t.x + t.width + 2);
    }).toPass();
    await expect(striche.last()).toHaveAttribute('data-sichtbar', 'true');
    await expect(striche.first()).not.toHaveAttribute('data-sichtbar', 'true');
    await striche.first().tap();
    await expect(striche.first()).toHaveAttribute('data-sichtbar', 'true');
    await keinSeitenueberlauf(page, `Tafel ${dichte}`);

    // Kein Ziehen am Tablet: der Kopf trägt keinen Griff-Cursor.
    const cursor = await trupp
      .locator('[data-lfh="tafel-karte-kopf"]')
      .evaluate((e) => getComputedStyle(e).cursor);
    expect(cursor).not.toBe('grab');

    // Umgliedern nur über das Menü, mit dem Finger (Akzeptanz: jede Umgliederung über das Menü).
    await trupp.getByRole('button', { name: PERSON, exact: true }).tap();
    await page.getByRole('menuitem', { name: 'In Einheit …' }).tap();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: '1. Zug Nordwest', exact: true }).tap();
    const zug = tafelKarte(page, `eh-${s.zug}`);
    await expect(zug.getByRole('button', { name: PERSON, exact: true })).toBeVisible();
    await expect(page.locator('[data-lfh="tafel-quittung"]')).toContainText(
      `${PERSON} → 1. Zug Nordwest`,
    );
  });
}

test('Tafel am Tablet (handschuh): ein Fokus mit Tab steht nie unter dem Spaltenkopf (Prüfliste 13)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await anmelden(page, { startseite: false });
  const s = await seede(page);
  await lade(page, `/einsaetze/${s.einsatz}/kraefteuebersicht`, 'handschuh');
  const tafel = page.getByRole('region', { name: 'Tafel nach Abschnitten' });
  await expect(tafelKarte(page, `eh-${s.zug}`)).toBeVisible();
  await tafel.focus();
  const verdeckt: string[] = [];
  let gesehen = 0;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const befund = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const flaeche = document.querySelector('[data-lfh="kraefte-tafel"]');
      if (!el || !flaeche?.contains(el)) return { drin: false as const };
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const frei = hit != null && (hit === el || el.contains(hit));
      return {
        drin: true as const,
        frei,
        was: `${el.tagName} „${(el.textContent ?? '').trim().slice(0, 30)}“ unter ${
          hit?.closest('[data-lfh]')?.getAttribute('data-lfh') ?? hit?.tagName
        }`,
      };
    });
    if (!befund.drin) {
      if (gesehen > 0) break;
      continue;
    }
    gesehen++;
    if (!befund.frei) verdeckt.push(befund.was);
  }
  expect(gesehen, 'Tab erreicht Ziele in der Tafel').toBeGreaterThan(5);
  expect(verdeckt, 'verdeckte Fokusziele').toEqual([]);
});

for (const { dichte, soll } of STAFFEL) {
  test(`Arbeitsplatz am Tablet (${dichte}): Einheit allein, Gliederung und Personen als Seitenblätter`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await anmelden(page, { startseite: false });
    const s = await seede(page);
    await lade(page, `/einsaetze/${s.einsatz}/einheiten/${s.trupp}`, dichte);
    const leiste = page.locator('[data-lfh="arbeitsplatz-blaetter"]');
    await expect(leiste).toBeVisible();
    await expect(page.locator('[data-lfh="einheit-arbeitsplatz"]')).toHaveAttribute(
      'data-form',
      'tablet',
    );
    // Gliederung und Personen stehen nicht neben der Einheit.
    await expect(page.locator('[data-lfh="arbeitsplatz-personen"]')).toHaveCount(0);
    await alleHalten(leiste.getByRole('button'), soll, 'Knopf der Leiste', 2);
    await keinSeitenueberlauf(page, `Arbeitsplatz ${dichte}`);

    // Personenblatt: „→ Einheit“ ordnet zu, das Blatt bleibt offen und nennt die Zuordnung.
    await leiste.getByRole('button', { name: 'Personen · 1 frei' }).tap();
    const personen = page.locator('[data-lfh="arbeitsplatz-blatt-personen"]');
    const zuordnen = personen.getByRole('button', { name: `${FREI} nach Trupp Logistik` });
    await haeltStufe(zuordnen, soll, '„→ Trupp Logistik“');
    await zuordnen.tap();
    await expect(personen.locator('[data-lfh="arbeitsplatz-zuletzt"]')).toHaveText(
      `Zugeordnet: ${FREI} → Trupp Logistik`,
    );
    await expect(personen).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(personen).toBeHidden();
    await expect(leiste.getByRole('button', { name: 'Personen · 0 frei' })).toBeVisible();

    // Gliederung: ein Tipp auf eine Einheit wechselt sie und schließt das Blatt.
    await leiste.getByRole('button', { name: 'Gliederung' }).tap();
    const gliederung = page.locator('[data-lfh="arbeitsplatz-blatt-gliederung"]');
    const ziel = gliederung.getByRole('link', { name: /1\. Zug Nordwest/ });
    await haeltStufe(ziel, soll, 'Einheit der Gliederung');
    await ziel.tap();
    await expect(page).toHaveURL(new RegExp(`/einheiten/${s.zug}(\\?|$)`));
    await expect(gliederung).toBeHidden();
  });
}
