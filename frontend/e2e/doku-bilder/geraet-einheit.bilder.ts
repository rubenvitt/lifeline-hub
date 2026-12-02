import type { Browser, Page } from '@playwright/test';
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
 * Bilder des Kapitels „Einheit am Gerät“ (`docs/anwender/kapitel/geraet-einheit.md`): ein Handy
 * der Einheit, Kontext Handy, eigener Browserkontext wie in `e2e/geraet-kopplung.spec.ts`. Die
 * Einheiten des Demo-Einsatzes führen alle Fahrzeuge; ihr Status wäre am Handy nur Anzeige. Die
 * Spec legt darum als Einsatzleitung über die API (D3) eine Einheit ohne Fahrzeug an, setzt ihren
 * Status und erteilt ihr zwei Aufträge, einen davon schon quittiert und in Bearbeitung.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder e2e/doku-bilder/geraet-einheit.bilder.ts`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   auftraege.png   frontend/src/geraet/GeraetAuftraegePage.tsx, frontend/src/auftraege/AuftragListe.tsx,
 *                   frontend/src/auftraege/AuftragKarte.tsx, frontend/src/auftraege/EmpfaengerQuittung.tsx,
 *                   frontend/src/geraet/GeraeteLayout.tsx
 *   status.png      frontend/src/geraet/GeraetStatusPage.tsx, frontend/src/geraet/GeraeteLayout.tsx
 */

const KAPITEL = 'geraet-einheit';
const EINHEIT = 'Erkundungstrupp';
const AUFTRAG_NEU = 'Keller Lindenstraße 4 bis 12 erkunden, Wasserstand melden';
const AUFTRAG_IN_ARBEIT = 'Unterführung Bahnhofstraße absperren';

interface Einheit {
  id: number;
  name: string;
}

interface Katalogstatus {
  id: number;
  fms_anker: number | null;
}

/**
 * Die Einheit ohne Fahrzeug, mit Status 2 und zwei Aufträgen; einmal je Lauf (die Tests teilen
 * die Datenbank).
 */
async function einheitVorbereiten(page: Page, einsatz: number): Promise<Einheit> {
  const basis = `/api/incidents/${einsatz}`;
  const vorhanden = (await (await page.request.get(`${basis}/units`)).json()) as Einheit[];
  const alt = vorhanden.find((e) => e.name === EINHEIT);
  if (alt) return alt;

  const einheit = await fuelle<Einheit>(page, 'post', `${basis}/units`, { name: EINHEIT });
  const katalog = (await (
    await page.request.get('/api/vehicle-statuses')
  ).json()) as Katalogstatus[];
  const s2 = katalog.find((k) => k.fms_anker === 2);
  expect(s2, 'Status 2 im Statuskatalog der Organisation').toBeDefined();
  await fuelle(page, 'put', `${basis}/units/${einheit.id}/status`, { status_id: s2!.id });

  const empfaenger = [{ empfaenger_typ: 'einheit', einheit_id: einheit.id }];
  await fuelle(page, 'post', `${basis}/tasks`, {
    auftrag_text: AUFTRAG_NEU,
    prioritaet: 'dringend',
    empfaenger,
  });
  const zweiter = await fuelle<{ id: number; empfaenger: { id: number }[] }>(
    page,
    'post',
    `${basis}/tasks`,
    { auftrag_text: AUFTRAG_IN_ARBEIT, empfaenger },
  );
  await fuelle(
    page,
    'post',
    `${basis}/tasks/${zweiter.id}/recipients/${zweiter.empfaenger[0].id}/acknowledge`,
  );
  await fuelle(page, 'post', `${basis}/tasks/${zweiter.id}/execution`, { status: 'in_arbeit' });
  return einheit;
}

/**
 * Koppelt ein Handy an die Einheit: Kopplung als Einsatzleitung über die API, Einlösen in einem
 * eigenen Browserkontext über den QR-Weg (`/koppeln#CODE`).
 */
async function einheitHandy(page: Page, browser: Browser) {
  await anmelden(page);
  const demo = await demoEinsatz(page);
  const einheit = await einheitVorbereiten(page, demo.id);
  const k = await fuelle<{ code: { code: string } }>(
    page,
    'post',
    `/api/incidents/${demo.id}/devices`,
    { ansicht: 'einheit', stelle_id: einheit.id, bezeichnung: `Handy ${EINHEIT}` },
  );
  const kontext = await browser.newContext({ viewport: KONTEXTE.handy });
  const geraet = await kontext.newPage();
  await uhrAnhalten(geraet);
  await geraet.goto(`/koppeln#${k.code.code}`);
  await geraet.getByRole('button', { name: 'Gerät koppeln' }).click();
  await expect(geraet).toHaveURL(new RegExp(`/geraet/${demo.id}/auftraege$`));
  const nav = geraet.getByRole('navigation', { name: 'Gerätenavigation' });
  await expect(nav.getByRole('link')).toHaveText(['Aufträge', 'Status', 'Melden', 'Kontakte']);
  return { kontext, geraet, nav };
}

test.describe(KAPITEL, () => {
  test('Aufträge der Einheit', async ({ page, browser }) => {
    const { kontext, geraet } = await einheitHandy(page, browser);
    try {
      const karte = geraet.locator('[data-auftrag-id]').filter({ hasText: AUFTRAG_NEU });
      await expect(karte.getByRole('button', { name: /^Empfang für .*quittieren$/ })).toBeVisible();
      await expect(geraet.getByText(AUFTRAG_IN_ARBEIT)).toBeVisible();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'auftraege');

      // Nachgeklickt: quittieren und Bearbeitung beginnen.
      await karte.getByRole('button', { name: /^Empfang für .*quittieren$/ }).click();
      await geraet.getByRole('button', { name: 'Empfang quittieren' }).click();
      await expect(geraet.getByText('Empfang quittiert')).toBeVisible();
      await karte.getByRole('button', { name: 'Bearbeitung beginnen' }).click();
      await expect(geraet.getByText('Auftrag in Bearbeitung')).toBeVisible();
    } finally {
      await kontext.close();
    }
  });

  test('Status der Einheit', async ({ page, browser }) => {
    const { kontext, geraet, nav } = await einheitHandy(page, browser);
    try {
      await nav.getByRole('link', { name: 'Status' }).click();
      await expect(geraet.getByRole('heading', { level: 1, name: 'Status' })).toBeVisible();
      await expect(geraet.locator('[data-lfh="einheit-status-aktuell"]')).toContainText('seit');
      const flaechen = geraet.getByRole('group', { name: 'Status setzen' });
      await expect(flaechen.getByRole('button', { pressed: true })).toHaveCount(1);
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'status');
    } finally {
      await kontext.close();
    }
  });
});
