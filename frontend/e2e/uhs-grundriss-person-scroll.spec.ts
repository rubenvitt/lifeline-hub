import { expect, test, type Page, type Locator } from '@playwright/test';
import { dialogSteht } from './dialog-kern';
import { einsatzDialogOeffnen } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';
import { lasseLosUeber } from './zug-kern';

// Gezogen wird zwischen Liste und Platz: das verlangt die Drei-Spalten-Form, und die steht erst,
// wenn die Fläche neben beiden Seitenspalten ganz in den Rahmen passt (`dreiSpaltenPassen` in
// `pages/uhs/grundrissLayout.ts`). Bei 1280 px neben Rail und Modulpanel steht die Reiterform.
// Die Höhe bleibt die des Standardfensters.
test.use({ viewport: { width: 1920, height: 720 } });

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

/** Mausgesten-Helfer: zieht das Zentrum von `quelle` auf das Zentrum von `ziel`. */
async function ziehe(page: Page, quelle: Locator, ziel: Locator) {
  const a = await quelle.boundingBox();
  const b = await ziel.boundingBox();
  await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2);
  await page.mouse.down();
  await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2, { steps: 16 });
  await lasseLosUeber(page, ziel);
}

/** Legt Einsatz + Person + aktive UHS mit einem Platz an und weist die Person ihm zu.
 *  Liefert den eindeutigen Personennamen. */
async function setupBelegterPlatz(page: Page): Promise<string> {
  await anmelden(page);
  const einsatzName = `E2E UHS Move ${Date.now()}`;
  await einsatzDialogOeffnen(page);
  await page.getByLabel('Bezeichnung').fill(einsatzName);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.waitForURL(/\/einsaetze\/\d+\//);
  const einsatzId = page.url().match(/\/einsaetze\/(\d+)\//)![1];

  await page.goto(`/einsaetze/${einsatzId}/personen`);
  await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
  const personName = `MovePat${Date.now()}`;
  // „Name" liegt unter „Weitere Angaben" eingeklappt.
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  await page.getByLabel('Name', { exact: true }).fill(personName);
  await page
    .getByRole('dialog', { name: 'Betroffene erfassen' })
    .getByRole('button', { name: 'Erfassen', exact: true })
    .click();
  await expect(page.getByText(personName).first()).toBeVisible();

  await page.goto(`/einsaetze/${einsatzId}/unfallhilfsstellen`);
  const uhsName = `BHP Move ${Date.now()}`;
  await page.getByRole('button', { name: 'Erste UHS anlegen' }).click();
  // Erst im stehenden Dialog klicken: in der Zoom-Einblendung ging der Klick auf „Anlegen“
  // unter Last verloren, kein POST, der Dialog blieb offen (`dialog-kern.ts`).
  const uhsDialog = await dialogSteht(page, 'Unfallhilfsstelle anlegen');
  await uhsDialog.getByPlaceholder('z. B. BHP 50').fill(uhsName);
  await uhsDialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(uhsDialog).toBeHidden();
  await page.getByRole('button', { name: uhsName, exact: true }).click();

  await page.getByRole('button', { name: 'Plätze anlegen' }).click();
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(page.getByText('Bett 1')).toBeVisible();
  await page.getByRole('button', { name: 'In Betrieb nehmen' }).click();
  await expect(page.getByRole('button', { name: 'Plätze bearbeiten' })).toBeVisible();

  // Die erste Belegung hängt künstlich: so steht die Last, unter der der Folgezug früher ins
  // Leere ging, in jedem Lauf.
  await page.route(
    '**/uhs-belegung',
    async (route) => {
      await new Promise((fertig) => setTimeout(fertig, 1_000));
      await route.continue();
    },
    { times: 1 },
  );

  // Person aus „Noch nicht aufgenommen" auf „Bett 1" ziehen → belegt.
  await ziehe(page, page.getByText(personName).first(), page.getByText('Bett 1'));
  await expect(page.getByText('belegt', { exact: true })).toBeVisible();
  await warteBisBelegungDurch(page, personName);
  return personName;
}

/**
 * Wartet, bis die Belegung samt Nachladen durch ist (LFH-389). „belegt" und die Marke auf dem
 * Platz stehen schon durch das OPTIMISTISCHE Update; solange `belegMut` läuft, ist die Marke aber
 * nicht ziehbar und `drop-transport` ruht — ein Folgezug in diesem Fenster ginge still ins Leere.
 * `pending` hält bis zum Ende aller Refetches, danach springt auch das Layout nicht mehr.
 * Gewartet wird auf die Ziehbarkeit selbst: das `aria-disabled` der dnd-kit-Marke.
 */
async function warteBisBelegungDurch(page: Page, personName: string) {
  const marke = page
    .locator('[aria-roledescription="draggable"]')
    .filter({ has: page.locator('[data-lfh="personenkarte"]', { hasText: personName }) });
  await expect(marke).toHaveCount(1);
  await expect(marke).toHaveAttribute('aria-disabled', 'false');
}

/** Drop-Target zu einem Spalten-Titel: der Paneel-Körper (zweites Kind), nicht der Kopf —
 *  dort sitzt das Droppable. */
function dropZone(page: Page, titel: string): Locator {
  return page.locator('[data-lfh="paneel"]', { hasText: titel }).locator(':scope > div').nth(1);
}

// Eine belegte Person in den Transport-Bereich ziehen öffnet den Abschluss-Screen (ändert
// Patientendaten, daher Modal statt Sofortbuchung).
test('UHS Grundriss: belegte Person in den Transport-Bereich ziehen öffnet den Abschluss-Screen', async ({
  page,
}) => {
  const personName = await setupBelegterPlatz(page);
  await ziehe(page, page.getByText(personName).first(), dropZone(page, 'Unterwegs'));
  // Der Abschluss-Screen ist der „Verbleib erfassen"-Dialog.
  await expect(page.getByRole('dialog')).toContainText('Verbleib erfassen');
});

// Eine belegte Person in den Wartebereich ziehen räumt den Platz; sie bleibt in der UHS.
test('UHS Grundriss: belegte Person in den Wartebereich ziehen räumt den Platz', async ({
  page,
}) => {
  const personName = await setupBelegterPlatz(page);
  const wartebereich = dropZone(page, 'Wartebereich (Eingang)');
  await ziehe(page, page.getByText(personName).first(), wartebereich);
  // Die Person steht im Wartebereich — erst ab hier läuft die Mutation sicher; vorher sähe das
  // Warten noch die freigegebene Marke auf dem Platz.
  await expect(wartebereich.getByText(personName)).toBeVisible();
  // Geprüft wird der Serverstand, nicht der optimistische: ein abgelehnter Wechsel rollte die
  // Person auf den Platz zurück.
  await warteBisBelegungDurch(page, personName);
  await expect(wartebereich.getByText(personName)).toBeVisible();
  await expect(page.getByText('belegt', { exact: true })).toBeHidden();
});

// Platz-Karten bleiben unabhängig von Belegung, Titellänge und Tag-Anzahl EXAKT gleich groß,
// sonst springt das Layout und Karten überlappen (LFH-17). Worst Case (langer zweizeiliger
// Titel + belegt + Aufbereitung) neben kurzen Karten: (a) alle gleich hoch, (b) keine höher
// als der Raster-Zeilenabstand (120 px), (c) keine Aktions-Icons abgeschnitten.
test('UHS Grundriss: alle Platz-Karten sind gleich groß (Belegung/Titel-Umbruch/Tags egal)', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzName = `E2E UHS Uniform ${Date.now()}`;
  await einsatzDialogOeffnen(page);
  await page.getByLabel('Bezeichnung').fill(einsatzName);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.waitForURL(/\/einsaetze\/\d+\//);
  const einsatzId = page.url().match(/\/einsaetze\/(\d+)\//)![1];

  await page.goto(`/einsaetze/${einsatzId}/personen`);
  await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
  const personName = `UniPat${Date.now()}`;
  // „Name" liegt unter „Weitere Angaben" eingeklappt.
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  await page.getByLabel('Name', { exact: true }).fill(personName);
  await page
    .getByRole('dialog', { name: 'Betroffene erfassen' })
    .getByRole('button', { name: 'Erfassen', exact: true })
    .click();
  await expect(page.getByText(personName).first()).toBeVisible();

  await page.goto(`/einsaetze/${einsatzId}/unfallhilfsstellen`);
  const uhsName = `BHP Uniform ${Date.now()}`;
  await page.getByRole('button', { name: 'Erste UHS anlegen' }).click();
  // Erst im stehenden Dialog klicken: in der Zoom-Einblendung ging der Klick auf „Anlegen“
  // unter Last verloren, kein POST, der Dialog blieb offen (`dialog-kern.ts`).
  const uhsDialog = await dialogSteht(page, 'Unfallhilfsstelle anlegen');
  await uhsDialog.getByPlaceholder('z. B. BHP 50').fill(uhsName);
  await uhsDialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(uhsDialog).toBeHidden();
  await page.getByRole('button', { name: uhsName, exact: true }).click();

  // Lange (2-zeilige) Titel: Behandlungsplatz; kurze: Bett.
  await page.getByRole('button', { name: 'Plätze anlegen' }).click();
  await page.getByRole('combobox', { name: 'Platz-Typ' }).click({ force: true });
  await page.getByText('Behandlungsplatz', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Menge' }).fill('2');
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(page.getByText('Behandlungsplatz 2')).toBeVisible();
  await page.getByRole('button', { name: 'Plätze anlegen' }).click();
  await page.getByRole('combobox', { name: 'Platz-Typ' }).click({ force: true });
  await page.getByText('Bett', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Menge' }).fill('1');
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(page.getByText('Bett 1')).toBeVisible();

  await page.getByRole('button', { name: 'In Betrieb nehmen' }).click();
  await expect(page.getByRole('button', { name: 'Plätze bearbeiten' })).toBeVisible();

  // Behandlungsplatz 1 belegen (2-zeiliger Titel + belegt + Person + Aktionen).
  await ziehe(page, page.getByText(personName).first(), page.getByText('Behandlungsplatz 1'));
  await expect(page.getByText('belegt', { exact: true })).toBeVisible();
  // Erst nach dem Nachladen ins Menü: ein später Refetch räumte ein offenes Platzmenü ab.
  await warteBisBelegungDurch(page, personName);
  // Behandlungsplatz 2 zusätzlich auf „aufbereitung" — die Tag-Zeile als dritte Varianzquelle.
  const bp2 = page.locator('[data-testid="platz-karte"]', { hasText: 'Behandlungsplatz 2' });
  // CSS-Selektor auf das echte <button>: `getByRole` träfe den Karten-Div, den dnd-kit mit
  // `role="button"` versieht.
  //
  await bp2.locator('button[aria-label^="Platzaktionen"]').click();
  await page.getByRole('menuitem', { name: 'als in Aufbereitung markieren' }).click();
  await expect(bp2.getByText('aufbereitung')).toBeVisible();

  // Alle Karten messen: Höhen + ob Buttons unter die Kartenunterkante ragen (= geclippt).
  const mess = await page.locator('[data-testid="platz-karte"]').evaluateAll((karten) =>
    karten.map((c) => {
      const r = c.getBoundingClientRect();
      const btns = Array.from(c.querySelectorAll('button'));
      const maxBtnBottom = btns.length
        ? Math.max(...btns.map((b) => b.getBoundingClientRect().bottom))
        : r.bottom;
      return {
        h: Math.round(r.height),
        w: r.width,
        overflow: Math.round(maxBtnBottom - r.bottom),
      };
    }),
  );
  const hoehen = mess.map((m) => m.h);
  expect(hoehen.length).toBeGreaterThanOrEqual(3);
  // (a) alle gleich groß (±1px Rundung), (b) ≤ Raster-Zeilenabstand im gestreckten Maß (die
  // Fläche streckt Karte und Raster gemeinsam, LLH-1940), (c) keine geclippten Icons.
  const faktor = mess[0].w / 140;
  expect(Math.max(...hoehen) - Math.min(...hoehen)).toBeLessThanOrEqual(1);
  expect(Math.max(...hoehen)).toBeLessThanOrEqual(Math.ceil(120 * faktor));
  for (const m of mess) expect(m.overflow).toBeLessThanOrEqual(1);
});

/** scrollWidth/clientWidth des nächsten scroll-baren Vorfahren einer Karte. */
async function scrollAhneMasse(
  karte: Locator,
): Promise<{ scrollWidth: number; clientWidth: number }> {
  return karte.evaluate((el) => {
    let n: HTMLElement | null = el as HTMLElement;
    while (n) {
      const o = getComputedStyle(n).overflow + getComputedStyle(n).overflowX;
      if (o.includes('auto') || o.includes('scroll')) {
        return { scrollWidth: n.scrollWidth, clientWidth: n.clientWidth };
      }
      n = n.parentElement;
    }
    return { scrollWidth: 0, clientWidth: 0 };
  });
}

// Eine Personenkarte, die beim Drag per `transform` INLINE in der linken Spalte
// (overflow:auto) verschoben wird, vergrößert deren Scroll-Region. Deshalb rendert der
// Person-Drag über ein DragOverlay (Portal); gemessen WÄHREND des Drags.
test('UHS Grundriss: Person-Drag sprengt nicht die Scroll-Region der linken Spalte', async ({
  page,
}) => {
  await anmelden(page);

  const einsatzName = `E2E UHS PersonScroll ${Date.now()}`;
  await einsatzDialogOeffnen(page);
  await page.getByLabel('Bezeichnung').fill(einsatzName);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.waitForURL(/\/einsaetze\/\d+\//);
  const einsatzId = page.url().match(/\/einsaetze\/(\d+)\//)![1];

  // Person per Schnellerfassung anlegen (landet in „Noch nicht aufgenommen").
  await page.goto(`/einsaetze/${einsatzId}/personen`);
  await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
  const personName = `PatScroll${Date.now()}`;
  // „Name" liegt unter „Weitere Angaben" eingeklappt.
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  await page.getByLabel('Name', { exact: true }).fill(personName);
  await page
    .getByRole('dialog', { name: 'Betroffene erfassen' })
    .getByRole('button', { name: 'Erfassen', exact: true })
    .click();
  await expect(page.getByText(personName)).toBeVisible();

  // UHS anlegen (frischer Einsatz → Leerzustand mit „Erste UHS anlegen").
  await page.goto(`/einsaetze/${einsatzId}/unfallhilfsstellen`);
  const uhsName = `BHP PersonScroll ${Date.now()}`;
  await page.getByRole('button', { name: 'Erste UHS anlegen' }).click();
  // Erst im stehenden Dialog klicken: in der Zoom-Einblendung ging der Klick auf „Anlegen“
  // unter Last verloren, kein POST, der Dialog blieb offen (`dialog-kern.ts`).
  const uhsDialog = await dialogSteht(page, 'Unfallhilfsstelle anlegen');
  await uhsDialog.getByPlaceholder('z. B. BHP 50').fill(uhsName);
  await uhsDialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(uhsDialog).toBeHidden();
  await expect(page.getByRole('button', { name: uhsName, exact: true })).toBeVisible();

  // Detail öffnen — der Grundriss wird direkt angezeigt (Personen-Spalten + Fläche).
  await page.getByRole('button', { name: uhsName, exact: true }).click();

  // Personenkarte in der linken Spalte finden (Marke mit Reg.-Nr. · Name).
  const karte = page.getByText(personName).first();
  await expect(karte).toBeVisible();

  // Vor dem Drag: Container scrollt nicht horizontal.
  const vor = await scrollAhneMasse(karte);
  expect(vor.scrollWidth).toBeLessThanOrEqual(vor.clientWidth + 1);

  // Weit nach rechts/unten ziehen und die Maus gedrückt halten — der Transform wirkt nur
  // während des Drags.
  const box = await karte.boundingBox();
  expect(box).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 400, cy + 200, { steps: 16 });

  // Die scrollbare Region der Spalte darf nicht über ihre sichtbare Breite wachsen.
  const waehrend = await scrollAhneMasse(karte);
  await page.mouse.up();

  expect(waehrend.scrollWidth).toBeLessThanOrEqual(waehrend.clientWidth + 1);
});

// Eine belegte Platz-Karte bleibt unter dem Raster-Zeilenabstand (SCHRITT_Y = 120 px) und
// überlappt nicht die nächste Zeile (LFH-17) — mit langem Namen als Stresstest der Ellipsis.
test('UHS Grundriss: belegte Platz-Karte bleibt unter dem Raster-Zeilenabstand (kein Overlap)', async ({
  page,
}) => {
  await anmelden(page);

  const einsatzName = `E2E UHS Overlap ${Date.now()}`;
  await einsatzDialogOeffnen(page);
  await page.getByLabel('Bezeichnung').fill(einsatzName);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.waitForURL(/\/einsaetze\/\d+\//);
  const einsatzId = page.url().match(/\/einsaetze\/(\d+)\//)![1];

  // Person mit absichtlich LANGEM Namen (stresst die Ellipsis-Begrenzung des Labels).
  await page.goto(`/einsaetze/${einsatzId}/personen`);
  await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
  const personName = `Maximiliane-Charlotte von Lindenberg-Hohenfels ${Date.now()}`;
  // „Name" liegt unter „Weitere Angaben" eingeklappt.
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  await page.getByLabel('Name', { exact: true }).fill(personName);
  await page
    .getByRole('dialog', { name: 'Betroffene erfassen' })
    .getByRole('button', { name: 'Erfassen', exact: true })
    .click();
  await expect(page.getByText(personName).first()).toBeVisible();

  await page.goto(`/einsaetze/${einsatzId}/unfallhilfsstellen`);
  const uhsName = `BHP Overlap ${Date.now()}`;
  await page.getByRole('button', { name: 'Erste UHS anlegen' }).click();
  // Erst im stehenden Dialog klicken: in der Zoom-Einblendung ging der Klick auf „Anlegen“
  // unter Last verloren, kein POST, der Dialog blieb offen (`dialog-kern.ts`).
  const uhsDialog = await dialogSteht(page, 'Unfallhilfsstelle anlegen');
  await uhsDialog.getByPlaceholder('z. B. BHP 50').fill(uhsName);
  await uhsDialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(uhsDialog).toBeHidden();
  await expect(page.getByRole('button', { name: uhsName, exact: true })).toBeVisible();
  await page.getByRole('button', { name: uhsName, exact: true }).click();

  // 6 Plätze (geplant) → Raster legt Bett 6 genau eine Zeile (120px) UNTER Bett 1.
  await page.getByRole('button', { name: 'Plätze anlegen' }).click();
  const menge = page.getByRole('spinbutton', { name: 'Menge' });
  await menge.fill('6');
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(page.getByText('Bett 6')).toBeVisible();

  // UHS in Betrieb nehmen, damit die Belegung serverseitig akzeptiert wird.
  await page.getByRole('button', { name: 'In Betrieb nehmen' }).click();
  await expect(page.getByRole('button', { name: 'Plätze bearbeiten' })).toBeVisible();

  // Person auf „Bett 1" (oben links, Raster-Position 10/10) ziehen.
  const personKarte = page.getByText(personName).first();
  const bett1Text = page.getByText('Bett 1');
  const pBox = await personKarte.boundingBox();
  const zielBox = await bett1Text.boundingBox();
  await page.mouse.move(pBox!.x + pBox!.width / 2, pBox!.y + pBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(zielBox!.x + zielBox!.width / 2, zielBox!.y + zielBox!.height / 2, {
    steps: 16,
  });
  await lasseLosUeber(page, bett1Text);

  // Belegung bestätigt (Karte zeigt „belegt").
  await expect(page.getByText('belegt', { exact: true })).toBeVisible();

  // Reale Unterkante der absolut positionierten Karte über der Oberkante von Bett 6: sonst ragt
  // sie hinein. Im gestreckten Maß gemessen, die Fläche streckt Raster und Karte gemeinsam
  // (LLH-1940).
  const kasten = (text: Locator) =>
    text.evaluate((el) => {
      let n: HTMLElement | null = el as HTMLElement;
      while (n) {
        if (getComputedStyle(n).position === 'absolute') {
          const r = n.getBoundingClientRect();
          return { oben: r.top, unten: r.bottom, hoehe: r.height };
        }
        n = n.parentElement;
      }
      return null;
    });
  const bett1 = await kasten(bett1Text);
  const bett6 = await kasten(page.getByText('Bett 6'));
  expect(bett1!.hoehe).toBeGreaterThan(0);
  expect(bett1!.unten, 'Bett 1 ragt nicht in die nächste Rasterzeile').toBeLessThanOrEqual(
    bett6!.oben,
  );
});

// Gegenprobe: das DragOverlay darf die Kollisionserkennung nicht brechen — `over` wird aus
// dem Original-Rect berechnet, ein Person→Platz-Drop löst weiter die Belegung aus.
test('UHS Grundriss: Person-Drop auf einen Platz löst die Belegung weiterhin aus', async ({
  page,
}) => {
  await anmelden(page);

  const einsatzName = `E2E UHS PersonDrop ${Date.now()}`;
  await einsatzDialogOeffnen(page);
  await page.getByLabel('Bezeichnung').fill(einsatzName);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.waitForURL(/\/einsaetze\/\d+\//);
  const einsatzId = page.url().match(/\/einsaetze\/(\d+)\//)![1];

  await page.goto(`/einsaetze/${einsatzId}/personen`);
  await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
  const personName = `PatDrop${Date.now()}`;
  // „Name" liegt unter „Weitere Angaben" eingeklappt.
  await page.getByRole('button', { name: /Weitere Angaben/ }).click();
  await page.getByLabel('Name', { exact: true }).fill(personName);
  await page
    .getByRole('dialog', { name: 'Betroffene erfassen' })
    .getByRole('button', { name: 'Erfassen', exact: true })
    .click();
  await expect(page.getByText(personName)).toBeVisible();

  await page.goto(`/einsaetze/${einsatzId}/unfallhilfsstellen`);
  const uhsName = `BHP PersonDrop ${Date.now()}`;
  await page.getByRole('button', { name: 'Erste UHS anlegen' }).click();
  // Erst im stehenden Dialog klicken: in der Zoom-Einblendung ging der Klick auf „Anlegen“
  // unter Last verloren, kein POST, der Dialog blieb offen (`dialog-kern.ts`).
  const uhsDialog = await dialogSteht(page, 'Unfallhilfsstelle anlegen');
  await uhsDialog.getByPlaceholder('z. B. BHP 50').fill(uhsName);
  await uhsDialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(uhsDialog).toBeHidden();
  await expect(page.getByRole('button', { name: uhsName, exact: true })).toBeVisible();
  await page.getByRole('button', { name: uhsName, exact: true }).click();

  // Einen Platz anlegen (Default: Bett ×1) — erscheint als Drop-Ziel in der Mittelfläche.
  await page.getByRole('button', { name: 'Plätze anlegen' }).click();
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const platzFrei = page.getByText('frei', { exact: true }).first();
  await expect(platzFrei).toBeVisible();

  // POST auf den Belegungs-Endpoint einsammeln.
  const belegRegex = /\/api\/incidents\/\d+\/persons\/\d+\/uhs-occupancy$/;
  const belegungPromise = page.waitForRequest(
    (req) => req.method() === 'POST' && belegRegex.test(req.url()),
  );

  // Person aus der linken Spalte auf den Platz ziehen.
  const personKarte = page.getByText(personName).first();
  const pBox = await personKarte.boundingBox();
  const zielBox = await platzFrei.boundingBox();
  expect(pBox).not.toBeNull();
  expect(zielBox).not.toBeNull();
  await page.mouse.move(pBox!.x + pBox!.width / 2, pBox!.y + pBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(zielBox!.x + zielBox!.width / 2, zielBox!.y + zielBox!.height / 2, {
    steps: 16,
  });
  await lasseLosUeber(page, platzFrei);

  // Der Drop traf den PLATZ (platz_id gesetzt). Die UHS ist 'geplant', das Backend lehnt die
  // Belegung fachlich ab — für den Drop irrelevant.
  const req = await belegungPromise;
  const body = JSON.parse(req.postData() ?? '{}') as { platz_id?: number | null };
  expect(typeof body.platz_id).toBe('number');
});

// Die Personenmarke hält ihre Höhe dichteunabhängig: die belegte Platzkarte hängt an
// `SCHRITT_Y = 120` (der Streifen ist mit 24 px eingeplant, `Grundriss.tsx`). Die Marke
// mischt Mono und Satzschrift in einer Zeile — deshalb im Browser, in zwei Stufen.
test('UHS Grundriss: Personenmarke auf der Platzkarte behält ihre Höhe in jeder Dichtestufe', async ({
  page,
}) => {
  const personName = await setupBelegterPlatz(page);
  const karte = page.locator('[data-testid="platz-karte"]', { hasText: 'Bett 1' });
  const marke = karte.locator('[data-lfh="personenkarte"]');

  const messungen: { dichte: string; marke: number; karte: number; breite: number }[] = [];
  for (const dichte of ['kompakt', 'handschuh']) {
    await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
    await expect(marke).toContainText(personName);
    messungen.push({
      dichte,
      marke: (await marke.boundingBox())!.height,
      karte: (await karte.boundingBox())!.height,
      breite: (await karte.boundingBox())!.width,
    });
  }

  const [kompakt, handschuh] = messungen;
  expect(kompakt.marke, 'die Marke passt in den eingeplanten 24-px-Streifen').toBeLessThanOrEqual(
    24,
  );
  expect(handschuh.marke, 'die Marke wächst nicht mit der Dichte').toBe(kompakt.marke);
  // Die Platzkarte behält ihre Grundgröße; gestreckt wird sie nur mit der Fläche, und die ist in
  // „Handschuh“ um den höheren Kopf kleiner (LLH-1940, design.md D7). Gleich bleiben deshalb
  // Seitenverhältnis und Bindung an den Zeilenabstand, nicht die Pixel.
  for (const m of messungen) {
    expect(m.karte / m.breite, `Seitenverhältnis in ${m.dichte}`).toBeCloseTo(116 / 140, 2);
    expect(m.karte, `unter dem gestreckten Zeilenabstand in ${m.dichte}`).toBeLessThanOrEqual(
      Math.ceil((120 * m.breite) / 140),
    );
  }
});
