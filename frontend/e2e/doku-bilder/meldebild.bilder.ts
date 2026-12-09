import type { APIRequestContext, Page } from '@playwright/test';
import { waehleIn } from '../auswahl-kern';
import { kartenMenue } from '../meldebild-kern';
import { waehleImMenue } from '../menue-kern';
import {
  anmelden,
  apiAlsAdmin,
  demoEinsatz,
  eintreffenVor,
  expect,
  fotografiere,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';
import { KONTEXTE } from './kontexte';

/**
 * Bilder des Kapitels „Kräfte und Kräfte-Zeitachse“ (`docs/anwender/kapitel/meldebild.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep meldebild`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   meldebild.png             frontend/src/pages/KraefteuebersichtPage.tsx,
 *                             frontend/src/kraefte/tafel/ (Fragezeile, Tafel)
 *   meldebild-frage.png       frontend/src/kraefte/tafel/ (Frage „Wer ist frei“ gewählt)
 *   meldebild-tablet.png      frontend/src/kraefte/tafel/Fragezeile.tsx (Tablet-Form: drei Felder),
 *                             frontend/src/kraefte/tafel/Seitenmarke.tsx, tafel.css (Scroll-Snap),
 *                             frontend/src/kraefte/useTabletForm.ts (Tablet, Dichte „Handschuh“)
 *   meldebild-erwartet.png    frontend/src/kraefte/tafel/KraefteTafel.tsx (zugesagte
 *                             Betreuungsgruppe der Demo-Daten in „Ohne Abschnitt“, LLH-2295)
 *   kraefteverlauf.png        frontend/src/kraefte/verlauf/Kraefteverlauf.tsx (Diagramm)
 *   meldebild-seitenblick.png frontend/src/kraefte/meldebild/EinheitSeitenblick.tsx,
 *                             frontend/src/kraefte/KraeftebaumZelle.tsx
 *   zeitachse.png             frontend/src/kraefte/KraftZeitachse.tsx (Reiter „Zeitachse“ in EinheitDetailPage.tsx)
 *   zeitachse-nachtragen.png  frontend/src/kraefte/KraftZeitachse.tsx (Dialog „Nachtragen“)
 *   zeitachse-berichtigen.png frontend/src/kraefte/KraftZeitachse.tsx (Dialog „Zeit berichtigen“)
 *
 * Demo-Lücke (D3): die Demo-Daten tragen keine Ereignisse der Kräfte-Zeitachse. Die Spec trägt
 * für zwei Einheiten Alarmierung und Eintreffen nach und berichtigt ein falsches Eintreffen, damit
 * „Im Einsatz“ im Seitenblick, die Zeitachse und der Kräfteverlauf etwas zeigen.
 *
 * Untereinheiten unter dem Sanitätszug, Besatzung, „Ohne Fahrzeug“ und Material mit Ausfall tragen
 * die Demo-Daten selbst (LLH-1230).
 */

const KAPITEL = 'meldebild';

interface Einheit {
  id: number;
  name: string;
}
interface Zeitachse {
  ereignisse: { id: number; art: string; zeitpunkt_at: string }[];
}

/** Drahtformat des Servers: UTC ohne Zonenkennung. */
function draht(zeit: Date): string {
  return zeit.toISOString().slice(0, 19).replace('T', ' ');
}

function vor(basis: Date, minuten: number): Date {
  return new Date(basis.getTime() - minuten * 60_000);
}

async function einheitNamens(api: APIRequestContext, einsatzId: number, name: string) {
  const antwort = await api.get(`/api/incidents/${einsatzId}/units`);
  expect(antwort.ok(), `Einheiten: ${antwort.status()}`).toBe(true);
  const einheit = ((await antwort.json()) as Einheit[]).find((e) => e.name === name);
  expect(einheit, `Einheit „${name}“ im Demo-Einsatz`).toBeDefined();
  return einheit!;
}

/**
 * Tablet in der Bediendichte „Handschuh“ (LLH-2544): Viewport des Tablets und die gespeicherte Wahl
 * des Geräts, gesetzt vor jedem Laden. Vor dem ersten `goto` aufrufen.
 */
async function alsTabletMitHandschuh(page: Page) {
  await page.setViewportSize(KONTEXTE.tablet);
  await page.addInitScript(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
}

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    try {
      const demo = await demoEinsatz(api);
      const jetzt = new Date();
      const nachtrag = (eid: number, art: string, zeit: Date, notiz?: string) =>
        fuelle<Zeitachse>(api, 'post', `/api/incidents/${demo.id}/units/${eid}/timeline`, {
          art,
          zeitpunkt_at: draht(zeit),
          notiz,
        });

      const rettung = await einheitNamens(api, demo.id, 'Rettungsstaffel');
      await nachtrag(rettung.id, 'alarmierung', vor(jetzt, 287), 'Alarmierung über ILS');
      // Eintreffen höchstens 3 h zurück, auch das berichtigte: sonst ist die Ablösung je nach
      // Tageszeit des Laufs fällig (LLH-1913). Die Dauer zählt ab der Alarmierung.
      const falsch = await nachtrag(
        rettung.id,
        'eintreffen',
        eintreffenVor(jetzt, 170),
        'per Funk gemeldet',
      );
      const irrtum = falsch.ereignisse.find((e) => e.art === 'eintreffen');
      expect(irrtum, 'nachgetragenes Eintreffen').toBeDefined();
      await fuelle(
        api,
        'post',
        `/api/incidents/${demo.id}/units/${rettung.id}/timeline/${irrtum!.id}/correct`,
        { zeitpunkt_at: draht(eintreffenVor(jetzt, 179)), grund: 'Zeit verwechselt' },
      );

      const zug = await einheitNamens(api, demo.id, 'Sanitätszug Musterstadt');
      await nachtrag(zug.id, 'alarmierung', vor(jetzt, 288));
      await nachtrag(zug.id, 'eintreffen', eintreffenVor(jetzt, 178));

      const uhs = await einheitNamens(api, demo.id, 'Sanitätsgruppe UHS');
      await nachtrag(uhs.id, 'eintreffen', eintreffenVor(jetzt, 175));
    } finally {
      await api.dispose();
    }
  });

  test('Seite „Kräfte“ mit Fragezeile und Tafel', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
    const tafel = page.locator('[data-lfh="kraefte-tafel"]');
    // Die Staffel steckt in der Karte des Zugs.
    await expect(tafel.getByText('Rettungsstaffel').first()).toBeVisible();
    await expect(page.getByRole('group', { name: 'Fragen zur Lage der Kräfte' })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'meldebild');

    // „Ansehen“ im ⋮ des Zugs öffnet den Seitenblick mit Fahrzeug und Besatzung (LLH-2542).
    await waehleImMenue(
      page,
      kartenMenue(
        tafel.locator('[data-lfh="tafel-karte"]', { hasText: 'Sanitätszug Musterstadt' }),
      ),
      'Ansehen',
    );
    const blick = page.locator('.ant-drawer-open [data-lfh="einheit-seitenblick"]');
    await expect(blick.locator('[data-lfh="seitenblick-mittel"]').first()).toBeVisible();
    await expect(blick.locator('[data-lfh="im-einsatz"]')).toBeVisible();
    await page.mouse.move(0, 0);
    // Ausschnitt: der Seitenblick allein, nicht die Tafel dahinter.
    const fenster = page
      .getByRole('dialog')
      .filter({ has: page.locator('[data-lfh="einheit-seitenblick"]') });
    await fotografiere(fenster, KAPITEL, 'meldebild-seitenblick');
  });

  test('Tafel am Tablet in der Bediendichte „Handschuh“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await alsTabletMitHandschuh(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
    const tafel = page.locator('[data-lfh="kraefte-tafel"]');
    await expect(tafel.getByText('Rettungsstaffel').first()).toBeVisible();
    // Tablet-Form: drei Felder in der Fragezeile, je Spalte ein Strich unter der Tafel.
    await expect(page.locator('[data-lfh="frage-weitere"]')).toBeVisible();
    const striche = page.locator('[data-lfh="tafel-seitenmarke-strich"]');
    await expect(striche.first()).toBeVisible();
    await expect(striche).toHaveCount(await tafel.locator('[data-lfh="tafel-spalte"]').count());
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'meldebild-tablet');
  });

  test('„Erwartet“ in der Spalte „Ohne Abschnitt“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
    const spalte = page.locator('[data-lfh="tafel-spalte"][data-key="sp-ohne"]');
    await expect(spalte.getByText('1× Betreuungsgruppe')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(spalte, KAPITEL, 'meldebild-erwartet');
  });

  test('Frage „Wer ist frei“ hebt die Treffer hervor', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
    const tafel = page.locator('[data-lfh="kraefte-tafel"]');
    await expect(tafel.getByText('Rettungsstaffel').first()).toBeVisible();
    const frei = page.locator('[data-lfh="frage"][data-frage="frei"]');
    await frei.click();
    await expect(frei).toHaveAttribute('aria-pressed', 'true');
    await expect(tafel.locator('[data-lfh="tafel-karte"][data-gedaempft]').first()).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'meldebild-frage');
  });

  test('Kräfteverlauf', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht?ansicht=verlauf`);
    const verlauf = page.getByRole('region', { name: 'Kräfteverlauf' });
    await expect(verlauf.locator('[data-lfh="kraefteverlauf-zeile"]').first()).toBeVisible();
    await page.mouse.move(0, 0);
    // Ausschnitt: das Diagramm, ohne Kennzahlen darüber und Ereignisse darunter.
    await fotografiere(verlauf, KAPITEL, 'kraefteverlauf');
  });

  test('Zeitachse einer Einheit', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const rettung = await einheitNamens(page.request, demo.id, 'Rettungsstaffel');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${rettung.id}?reiter=zeitachse`);
    const paneel = page.getByRole('region', { name: 'Zeitachse' });
    await expect(paneel.locator('[data-lfh="zeitachse-ereignis"]')).toHaveCount(3);
    await fotografiere(paneel, KAPITEL, 'zeitachse');
  });

  test('Dialog „Zeitachse nachtragen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const betreuung = await einheitNamens(page.request, demo.id, 'Betreuungsgruppe');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${betreuung.id}?reiter=zeitachse`);
    const paneel = page.getByRole('region', { name: 'Zeitachse' });
    await paneel.getByRole('button', { name: 'Nachtragen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Zeitachse nachtragen: Betreuungsgruppe' });
    await waehleIn(dialog.getByRole('combobox', { name: 'Ereignis' }), 'Eintreffen');
    await dialog.getByLabel('Notiz (optional)').fill('per Funk gemeldet');
    await dialog.getByLabel('Notiz (optional)').blur();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'zeitachse-nachtragen');
  });

  test('Dialog „Zeit berichtigen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const rettung = await einheitNamens(page.request, demo.id, 'Rettungsstaffel');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${rettung.id}?reiter=zeitachse`);
    const paneel = page.getByRole('region', { name: 'Zeitachse' });
    await paneel.getByRole('button', { name: /^Eintreffen .* Zeit berichtigen$/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Zeit berichtigen: Rettungsstaffel' });
    await dialog.getByLabel('Grund').fill('Uhrzeit vom Funkprotokoll');
    await dialog.getByLabel('Grund').blur();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'zeitachse-berichtigen');
  });
});
