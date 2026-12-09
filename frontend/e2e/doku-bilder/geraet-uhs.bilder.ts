import type { Browser, Page } from '@playwright/test';
import { waehleIn } from '../auswahl-kern';
import {
  KONTEXTE,
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „UHS-Tablet und UHS-Laptop“ (`docs/anwender/kapitel/geraet-uhs.md`): das
 * Tablet im Kontext Tablet, der Laptop am Tisch der UHS im Kontext Fükw. Gekoppelt an die UHS des
 * Demo-Einsatzes, jedes Gerät in einem eigenen Browserkontext wie in
 * `e2e/geraet-kopplung.spec.ts`.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep geraet-uhs`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   patienten.png   frontend/src/geraet/GeraetPatientenPage.tsx
 *   aufnahme.png    frontend/src/pages/personen/AufnahmePage.tsx (Gerätezweig)
 *   grundriss.png   frontend/src/pages/uhs/UhsDetailPage.tsx, frontend/src/pages/uhs/Grundriss.tsx
 *   sichtung.png    frontend/src/personen/Patientenkopf.tsx, frontend/src/personen/SichtungDialog.tsx, frontend/src/geraet/BestaetigtVonFeld.tsx
 *   laptop-uhs.png  frontend/src/geraet/GeraetStellePage.tsx, frontend/src/pages/uhs/UhsKraefte.tsx
 *   material-entnehmen.png  frontend/src/geraet/material/MaterialZaehlSeite.tsx
 *   material-status.png     frontend/src/geraet/material/MaterialGeraetStatus.tsx
 *   material-nachschub.png  frontend/src/geraet/material/NachschubMeldenPage.tsx,
 *                           frontend/src/geraet/material/nachschub.ts,
 *                           frontend/src/geraet/GeraetMeldungen.tsx (Bediendichte „Handschuh“)
 */

const KAPITEL = 'geraet-uhs';

type Ansicht = 'uhs-tablet' | 'uhs-laptop';

interface Uhs {
  id: number;
  bezeichnung: string;
}

async function demoUhs(page: Page, einsatz: number): Promise<Uhs> {
  const antwort = await page.request.get(`/api/incidents/${einsatz}/uhs`);
  expect(antwort.ok(), `UHS: ${antwort.status()}`).toBe(true);
  const [erste] = (await antwort.json()) as Uhs[];
  expect(erste, 'der Demo-Einsatz hat eine UHS').toBeDefined();
  return erste;
}

/**
 * Koppelt ein UHS-Gerät an die Demo-UHS: Kopplung als Einsatzleitung über die API, Einlösen in
 * einem eigenen Browserkontext über den QR-Weg (`/koppeln#CODE`).
 */
async function uhsGeraet(
  page: Page,
  browser: Browser,
  ansicht: Ansicht,
  bezeichnung: string,
  viewport: { width: number; height: number },
) {
  await anmelden(page);
  const demo = await demoEinsatz(page);
  const uhs = await demoUhs(page, demo.id);
  const k = await fuelle<{ code: { code: string } }>(
    page,
    'post',
    `/api/incidents/${demo.id}/devices`,
    { ansicht, stelle_id: uhs.id, bezeichnung },
  );
  const kontext = await browser.newContext({ viewport });
  const geraet = await kontext.newPage();
  await uhrAnhalten(geraet);
  await geraet.goto(`/koppeln#${k.code.code}`);
  await geraet.getByRole('button', { name: 'Gerät koppeln' }).click();
  await expect(geraet).toHaveURL(new RegExp(`/geraet/${demo.id}/patienten$`));
  const nav = geraet.getByRole('navigation', { name: 'Gerätenavigation' });
  return { kontext, geraet, nav, einsatz: demo.id, uhs };
}

test.describe(KAPITEL, () => {
  test('Patientenliste am Tablet', async ({ page, browser }) => {
    const { kontext, geraet } = await uhsGeraet(
      page,
      browser,
      'uhs-tablet',
      'Tablet Eingang',
      KONTEXTE.tablet,
    );
    try {
      await expect(geraet.getByRole('heading', { level: 1, name: 'Patienten' })).toBeVisible();
      await expect(geraet.getByRole('button', { name: 'Patient aufnehmen' })).toBeVisible();
      await expect(geraet.getByRole('table').getByRole('row').nth(1)).toBeVisible();
      // Der Zeiger stünde sonst noch über einer Zeile (Hover-Fläche im Bild).
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'patienten');
    } finally {
      await kontext.close();
    }
  });

  test('Aufnahme am Tablet', async ({ page, browser }) => {
    const { kontext, geraet, nav } = await uhsGeraet(
      page,
      browser,
      'uhs-tablet',
      'Tablet Eingang',
      KONTEXTE.tablet,
    );
    try {
      await nav.getByRole('link', { name: 'Aufnahme' }).click();
      await expect(geraet).toHaveURL(/\/aufnahme\?uhs=\d+$/);
      await geraet
        .locator('#sichtung')
        .getByRole('radio', { name: /^SK II,/ })
        .click();
      await fotografiere(geraet.locator('main'), KAPITEL, 'aufnahme');
      await geraet.getByRole('button', { name: 'Speichern und nächste' }).click();
      await expect(geraet.getByText(/Erfasst als R-\d{3} · SK II · im Wartebereich/)).toBeVisible();
    } finally {
      await kontext.close();
    }
  });

  test('Grundriss am Tablet, Patient einem Platz zuweisen', async ({ page, browser }) => {
    const { kontext, geraet, nav } = await uhsGeraet(
      page,
      browser,
      'uhs-tablet',
      'Tablet Eingang',
      KONTEXTE.tablet,
    );
    try {
      await nav.getByRole('link', { name: 'Grundriss' }).click();
      await expect(geraet.getByRole('button', { name: 'Plätze bearbeiten' })).toHaveCount(0);
      const platz = geraet.getByTestId('platz-karte').filter({ hasText: 'Behandlungsplatz 1' });
      await expect(platz).toBeVisible();
      await fotografiere(geraet.locator('main'), KAPITEL, 'grundriss');

      // Nachgeklickt: Tippen auf den freien Platz öffnet „Patient zuweisen“.
      await platz.click();
      const dialog = geraet.getByRole('dialog', { name: /^Patient zuweisen — Behandlungsplatz 1/ });
      await dialog.getByRole('radio', { name: /R-001 · Mustermann/ }).check();
      await dialog.getByRole('button', { name: 'Zuweisen' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(platz).toContainText('Mustermann');
    } finally {
      await kontext.close();
    }
  });

  test('Sichtung mit „Bestätigt von“', async ({ page, browser }) => {
    const { kontext, geraet, einsatz, uhs } = await uhsGeraet(
      page,
      browser,
      'uhs-tablet',
      'Tablet Eingang',
      KONTEXTE.tablet,
    );
    try {
      // Eine noch nicht gesichtete Person der UHS (die Demo-Patienten sind schon gesichtet).
      const person = await fuelle<{ id: number }>(
        page,
        'post',
        `/api/incidents/${einsatz}/persons`,
        {
          name: 'Neumann',
          uhs_id: uhs.id,
        },
      );
      const bestaetiger = (await (
        await geraet.request.get(`/api/incidents/${einsatz}/persons/confirmers`)
      ).json()) as { name: string; funktion: string | null }[];
      const mit = bestaetiger.find((b) => b.funktion) ?? bestaetiger[0];
      expect(mit, 'Personal im Demo-Einsatz').toBeDefined();
      const label = mit.funktion ? `${mit.name} · ${mit.funktion}` : mit.name;

      await geraet.goto(`/geraet/${einsatz}/patienten/${person.id}`);
      const kopf = geraet.getByRole('region', { name: 'Patientenkopf' });
      await kopf.getByRole('button', { name: /^Sichten, bisher ungesichtet|^Nachsichten/ }).click();
      const paneel = geraet.getByRole('region', { name: 'Sichtung erfassen' });
      await paneel.getByRole('radio', { name: /^SK II,/ }).click();
      await waehleIn(paneel.getByRole('combobox', { name: 'Bestätigt von' }), label);
      await paneel.getByRole('combobox', { name: 'Bestätigt von' }).blur();
      await fotografiere(kopf, KAPITEL, 'sichtung');
      await paneel.getByRole('button', { name: 'Übernehmen' }).click();
      await expect(paneel).toHaveCount(0);
      await expect(kopf.locator('[data-lfh="sichtung-zeit"]')).toContainText(
        `bestätigt: ${mit.name}`,
      );
    } finally {
      await kontext.close();
    }
  });

  test('Bereich „UHS“ am Laptop', async ({ page, browser }) => {
    const { kontext, geraet, nav } = await uhsGeraet(
      page,
      browser,
      'uhs-laptop',
      'Laptop Leitung',
      KONTEXTE.fuekw,
    );
    try {
      await expect(nav.getByRole('link')).toHaveText([
        'Patienten',
        'Aufnahme',
        'Grundriss',
        'Material',
        'UHS',
      ]);
      await nav.getByRole('link', { name: 'UHS' }).click();
      await expect(geraet).toHaveURL(/\/stelle$/);
      await geraet.getByRole('tab', { name: 'Kräfte' }).click();
      await expect(geraet.getByTestId('uhs-staerke')).toBeVisible();
      await expect(geraet.getByRole('button', { name: 'Einheit zuordnen' })).toHaveCount(0);
      await fotografiere(geraet.locator('main'), KAPITEL, 'laptop-uhs');

      // Nachgeklickt: Meldung an die Einsatzleitung.
      await geraet.getByRole('tab', { name: 'Meldungen' }).click();
      await geraet.getByLabel('Inhalt').fill('Decken werden knapp');
      await geraet.getByRole('button', { name: 'Erfassen', exact: true }).click();
      await expect(geraet.getByText(/Meldung #\d+ gesendet/)).toBeVisible();
      await expect(geraet.getByLabel('Inhalt')).toHaveValue('');

      // Nachgeklickt: der Laptop bearbeitet den Grundriss.
      await nav.getByRole('link', { name: 'Grundriss' }).click();
      await expect(geraet.getByRole('button', { name: 'Plätze bearbeiten' })).toBeVisible();
    } finally {
      await kontext.close();
    }
  });

  test('Material am Tablet: entnehmen und Gerätestatus', async ({ page, browser }) => {
    const { kontext, geraet, nav, einsatz, uhs } = await uhsGeraet(
      page,
      browser,
      'uhs-tablet',
      'Tablet Eingang',
      KONTEXTE.tablet,
    );
    try {
      const material = await materialDerUhs(page, einsatz, uhs.id);
      // Eine Buchung der Einsatzleitung vorab: „Letzte Buchungen“ zeigt Person und Gerät.
      await fuelle(
        page,
        'post',
        `/api/incidents/${einsatz}/material/${material.decken}/movements`,
        {
          kind: 'issue',
          quantity: 6,
        },
      );

      await nav.getByRole('link', { name: 'Material' }).click();
      await geraet.getByRole('button', { name: 'Entnehmen: Rettungsdecke' }).click();
      const plusEins = geraet.getByRole('button', { name: '+1 Entnehmen' });
      for (let i = 0; i < 2; i++) await plusEins.click();
      await geraet.getByRole('button', { name: 'Buchen', exact: true }).click();
      await expect(geraet.getByText('Tablet Eingang').first()).toBeVisible();
      for (let i = 0; i < 3; i++) await plusEins.click();
      await expect(geraet.locator('[data-lfh="sammlung-menge"]')).toHaveText('3');
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet.locator('main'), KAPITEL, 'material-entnehmen');
      await geraet.getByRole('button', { name: 'Buchen', exact: true }).click();

      await nav.getByRole('link', { name: 'Material' }).click();
      await geraet.getByRole('button', { name: /^Status Absaugpumpe:/ }).click();
      const status = geraet.getByRole('group', { name: 'Status' });
      await status.getByRole('button', { name: /defekt/i }).click();
      await expect(geraet.getByRole('button', { name: 'Rückgängig: Absaugpumpe' })).toBeVisible();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet.locator('main'), KAPITEL, 'material-status');
    } finally {
      await kontext.close();
    }
  });

  test('Nachschub melden am Tablet, mit Handschuh', async ({ page, browser }) => {
    const { kontext, geraet, nav, einsatz, uhs } = await uhsGeraet(
      page,
      browser,
      'uhs-tablet',
      'Tablet Eingang',
      KONTEXTE.tablet,
    );
    try {
      await materialDerUhs(page, einsatz, uhs.id);
      await geraet.getByRole('button', { name: 'Gerätemenü' }).click();
      await geraet.getByRole('menuitem', { name: 'Handschuh' }).click();
      await expect(geraet.getByRole('menu')).toHaveCount(0);

      await nav.getByRole('link', { name: 'Material' }).click();
      await geraet.getByRole('button', { name: 'Nachschub melden' }).click();
      await expect(
        geraet.getByRole('heading', { level: 1, name: 'Nachschub melden' }),
      ).toBeVisible();
      const inhalt = geraet.getByLabel('Inhalt');
      await expect(inhalt).toHaveValue(/Verbandpäckchen: Rest 6 von 40/);
      await inhalt.focus();
      await inhalt.blur();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet.locator('main'), KAPITEL, 'material-nachschub');
    } finally {
      await kontext.close();
    }
  });
});

/**
 * Material an der Demo-UHS für die Bilder (die Übungslage hat Material nur an Einheiten): je
 * Bezeichnung einmal angelegt, eine Wiederholung findet den Posten wieder.
 */
async function materialDerUhs(
  page: Page,
  einsatz: number,
  uhsId: number,
): Promise<{ decken: number }> {
  const antwort = await page.request.get(`/api/incidents/${einsatz}/material`);
  expect(antwort.ok(), `Material: ${antwort.status()}`).toBe(true);
  const vorhanden = (await antwort.json()) as {
    id: number;
    bezeichnung: string;
    uhs_id?: number;
  }[];
  const ids: Record<string, number> = {};
  const posten: { bezeichnung: string; menge?: number; art?: string }[] = [
    { bezeichnung: 'Rettungsdecke', menge: 50, art: 'verbrauchsgut' },
    { bezeichnung: 'Kühlkompresse', menge: 20, art: 'verbrauchsgut' },
    { bezeichnung: 'Verbandpäckchen', menge: 40, art: 'verbrauchsgut' },
    { bezeichnung: 'Absaugpumpe' },
    { bezeichnung: 'Beatmungsbeutel' },
  ];
  for (const p of posten) {
    const da = vorhanden.find((m) => m.bezeichnung === p.bezeichnung && m.uhs_id === uhsId);
    if (da) {
      ids[p.bezeichnung] = da.id;
      continue;
    }
    const neu = await fuelle<{ id: number }>(page, 'post', `/api/incidents/${einsatz}/material`, {
      adhoc: { bezeichnung: p.bezeichnung },
      ...(p.menge ? { menge: p.menge, art: p.art } : {}),
      uhs_id: uhsId,
    });
    ids[p.bezeichnung] = neu.id;
  }
  // Verbandpäckchen fast aufgebraucht: die Liste zeigt „knapp“.
  if (!vorhanden.some((m) => m.bezeichnung === 'Verbandpäckchen' && m.uhs_id === uhsId)) {
    await fuelle(
      page,
      'post',
      `/api/incidents/${einsatz}/material/${ids['Verbandpäckchen']}/movements`,
      { kind: 'issue', quantity: 34 },
    );
  }
  return { decken: ids['Rettungsdecke'] };
}
