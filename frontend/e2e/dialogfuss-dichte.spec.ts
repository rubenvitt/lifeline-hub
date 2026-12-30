import { expect, test, type Locator, type Page } from '@playwright/test';
import { dialogSteht, eingeblendet } from './dialog-kern';
import { einsatzPerApi } from './einsatz-kern';
import { zeigeLeistenAnsicht } from './leisten-kern';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Fußfuge eines Dialogs mit antds STANDARDFUSS (LFH-653, Spec `einsatztauglichkeit-layout`,
 * „Abstand zwischen den Knöpfen eines Dialogfußes“, Szenario „Dialog mit Standardfuß“).
 *
 * antd trennt die Knöpfe seiner eigenen Füße mit `marginXS` (4 / 4 / 8 px). Die Regel in
 * `src/index.css` setzt den Folgeknopf auf `var(--ant-padding)` (12 / 20 / 24). Ob die Variable AM
 * KNOPF auflöst und die Regel antds `:where(…)`-Selektor schlägt, belegt nur der Browser — der
 * Modal-Fuß hat von den drei Füßen den spezifischsten Selektor. Der Titelabstand bleibt antds
 * `marginXS`; die Regel darf ihn nicht mitnehmen.
 *
 * Messfläche: „Neue Ansicht" auf der Lagekarte, ein `<Modal>` mit `onOk`/`onCancel` und ohne
 * `footer` — also genau antds Fuß.
 *
 * Nur als Admin (LFH-435 geprüft): der Dialog setzt Schreibrecht voraus, ohne es gibt es keinen
 * Fuß zu messen. Die Fuge selbst hängt an keiner Rolle — sie kommt aus einer globalen Stilregel.
 */

const TABLET = { width: 1024, height: 768 };
const SUBPIXEL = 0.5;
const DICHTE_SCHLUESSEL = 'lifeline-hub.dichte';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

/** Böden als Literale. `fuge: null` = nur gemessen (Fükw, Ausnahme der Leitlinie). `titel` ist
 *  antds `marginXS` der Stufe (Raster `xs`, Spec `abstandsraster`), der unverändert bleiben soll. */
const STAFFEL = [
  { dichte: 'kompakt', soll: 30, fuge: null, titel: 4 },
  { dichte: 'komfortabel', soll: 48, fuge: 8, titel: 4 },
  { dichte: 'handschuh', soll: 72, fuge: 16, titel: 8 },
] as const;

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, 'admin', PW, optionen);
}

async function kasten(ziel: Locator) {
  const k = await ziel.boundingBox();
  expect(k, 'kein Kasten messbar').not.toBeNull();
  return k!;
}

const zehntel = (n: number) => Math.round(n * 10) / 10;

for (const { dichte, soll, fuge: fugeBoden, titel } of STAFFEL) {
  test(`Standardfuß „Neue Ansicht", Stufe ${dichte}: Fuge, Knopfhöhe, Titelabstand`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await anmelden(page, { startseite: false });
    const r = await page.request.post('/api/incidents', {
      data: { bezeichnung: `E2E Dialogfuß ${dichte} ${Date.now()}` },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    const { id } = (await r.json()) as { id: number };

    await page.setViewportSize(TABLET);
    await page.goto(`/einsaetze/${id}/lagekarte`);
    await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
      DICHTE_SCHLUESSEL,
      dichte,
    ] as const);
    await page.reload();
    // Wache: trennt „Fuge zu schmal" von „Stufe gar nicht angekommen".
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    // Die Kartenansicht steht fest im Kopf der Ansicht „Ebenen“ (LLH-1028).
    await zeigeLeistenAnsicht(page, 'Ebenen');
    await page.getByRole('button', { name: 'Ansichts-Aktionen' }).click();
    await page.getByRole('menuitem', { name: /Neue Ansicht/ }).click();

    // Erst nach der Zoom-Einblendung messen: währenddessen ist der Dialog skaliert.
    const dialog = await dialogSteht(page, 'Neue Ansicht');
    // Vorbedingung: wirklich antds Fuß, nicht ein selbstgebauter.
    const fuss = dialog.locator('.ant-modal-footer');
    await expect(fuss.locator('> .ant-btn')).toHaveCount(2);

    const abbrechen = await kasten(fuss.getByRole('button', { name: 'Abbrechen' }));
    const speichern = await kasten(fuss.getByRole('button', { name: 'Speichern' }));
    const fuge = zehntel(speichern.x - (abbrechen.x + abbrechen.width));
    const kopfzeile = await kasten(dialog.locator('.ant-modal-header'));
    const inhalt = await kasten(dialog.locator('.ant-modal-body'));
    const titelabstand = zehntel(inhalt.y - (kopfzeile.y + kopfzeile.height));

    test.info().annotations.push({
      type: 'messwert',
      description: `${dichte}: Fuge Abbrechen|Speichern ${fuge} px, Knöpfe ${zehntel(abbrechen.height)} / ${zehntel(speichern.height)} px, Titelabstand ${titelabstand} px`,
    });

    for (const [name, k] of [
      ['Abbrechen', abbrechen],
      ['Speichern', speichern],
    ] as const) {
      expect(
        k.height,
        `${name} (${dichte}): ${k.height} px, Soll ≥ ${soll}`,
      ).toBeGreaterThanOrEqual(soll - SUBPIXEL);
    }
    if (fugeBoden !== null) {
      expect(fuge, `Fuge (${dichte}): ${fuge} px, Soll ≥ ${fugeBoden}`).toBeGreaterThanOrEqual(
        fugeBoden - SUBPIXEL,
      );
    }
    expect(
      Math.abs(titelabstand - titel),
      `Titelabstand (${dichte}): ${titelabstand} px, unverändert ${titel}`,
    ).toBeLessThanOrEqual(SUBPIXEL);
  });
}

/**
 * Rückfrage mit UMBRECHENDEM Fuß (LLH-2667): „Zwischenzeitlich geändert“ (`useFeldKonflikt`) trägt
 * „Verwerfen und neu laden“ und „Meine Änderung übernehmen“. antds Rückfragefenster ist fest
 * 416 px breit, die beiden passen in keiner Stufe nebeneinander. Vorher lagen sie senkrecht mit
 * 0 px aufeinander: die Randfuge wirkte nur waagerecht. `gap` am Fuß hält dieselbe Fuge auch
 * zwischen den Zeilen; gemessen wird, was zwischen den Knöpfen liegt, gleich ob neben- oder
 * untereinander.
 *
 * Diskriminierend: ohne die Regel misst die senkrechte Fuge 0 px (rot in komfortabel und
 * handschuh), mit ihr 20 / 24 px. Den Konflikt löst ein PATCH an derselben Angabe aus, während
 * sie offen ist.
 */
for (const { dichte, soll, fuge: fugeBoden } of STAFFEL) {
  test(`Rückfrage „Zwischenzeitlich geändert“, Stufe ${dichte}: Fuge auch umgebrochen`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await anmelden(page, { startseite: false });
    const id = await einsatzPerApi(page, `E2E Konfliktfuß ${dichte} ${Date.now()}`);

    await page.setViewportSize(TABLET);
    await page.goto(`/einsaetze/${id}/einsatzdaten`);
    await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
      DICHTE_SCHLUESSEL,
      dichte,
    ] as const);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    await page.getByRole('button', { name: 'Leitstellen-Nr. eintragen' }).click();
    await page.getByRole('textbox', { name: 'Leitstellen-Nr.' }).fill('ILS-4712');
    const fremd = await page.request.patch(`/api/incidents/${id}`, {
      data: { leitstellen_nr: 'ILS-4711' },
    });
    expect(fremd.ok(), await fremd.text()).toBe(true);
    await page.getByRole('button', { name: 'Leitstellen-Nr. speichern' }).click();

    const dialog = await eingeblendet(
      page.getByRole('dialog').filter({ hasText: 'Zwischenzeitlich geändert' }),
    );
    const verwerfen = await kasten(dialog.getByRole('button', { name: 'Verwerfen und neu laden' }));
    const meine = await kasten(dialog.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    // Nebeneinander zählt der waagerechte, untereinander der senkrechte Abstand.
    const untereinander = meine.y >= verwerfen.y + verwerfen.height - SUBPIXEL;
    const fuge = untereinander
      ? zehntel(meine.y - (verwerfen.y + verwerfen.height))
      : zehntel(meine.x - (verwerfen.x + verwerfen.width));

    test.info().annotations.push({
      type: 'messwert',
      description: `${dichte}: Fuge Verwerfen|Meine ${fuge} px (${untereinander ? 'untereinander' : 'nebeneinander'}), Knöpfe ${zehntel(verwerfen.height)} / ${zehntel(meine.height)} px`,
    });

    for (const [name, k] of [
      ['Verwerfen und neu laden', verwerfen],
      ['Meine Änderung übernehmen', meine],
    ] as const) {
      expect(
        k.height,
        `${name} (${dichte}): ${k.height} px, Soll ≥ ${soll}`,
      ).toBeGreaterThanOrEqual(soll - SUBPIXEL);
    }
    // Kompakt nimmt die Leitlinie aus (Fükw), aber aufeinander liegen dürfen sie auch dort nicht.
    expect(
      fuge,
      `Fuge (${dichte}): ${fuge} px, Soll ${fugeBoden === null ? '> 0' : `≥ ${fugeBoden}`}`,
    ).toBeGreaterThanOrEqual((fugeBoden ?? 1) - SUBPIXEL);
  });
}
