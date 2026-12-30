import type { Page } from '@playwright/test';
import { waehlePerTastatur } from '../auswahl-kern';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Übungsregie“ (`docs/anwender/kapitel/uebungsregie.md`, LLH-2725).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep uebungsregie`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   drehbuch.png      frontend/src/stammdaten/DrehbuchEditorPage.tsx
 *   vorbereiten.png   frontend/src/pages/einsatzdaten/regie/RegiePage.tsx, frontend/src/pages/einsatzdaten/UebungDrehbuch.tsx
 *   uebungsuhr.png    frontend/src/pages/einsatzdaten/regie/RegiePage.tsx (UhrPaneel)
 *   einlagen.png      frontend/src/pages/einsatzdaten/regie/RegieEinlagen.tsx
 *   regieplan.png     frontend/src/pages/einsatzdaten/regie/RegieplanDruckPage.tsx
 *   stellen.png       frontend/src/pages/einsatzdaten/UebungDrehbuch.tsx (UebungBesetzungAnzeige)
 *   rueckfrage.png    frontend/src/meldungen/MeldungKarte.tsx, frontend/src/einsatz/GespieltMarke.tsx
 *   auswertung.png    frontend/src/pages/einsatzdaten/regie/AuswertungPage.tsx
 *
 * Füllung (D3): die Übungslage Starkregen bringt das Beispiel-Drehbuch „Starkregen Musterstadt –
 * Abend der Pegelspitze“ mit (Demo-Import). Die Spec bereitet damit eine Übung im Demo-Einsatz
 * vor (über die Oberfläche, die Stellen sind vorgewählt), startet sie über die API, spielt
 * Einlage 1 digital ein, liest Einlage 2 vor und springt auf T+12:00; dann hält sie die
 * Übungsuhr an, damit Uhr und „fällig seit“ in beiden Modi gleich stehen. Die Tests bauen
 * aufeinander auf und laufen der Reihe nach. Die gespielten Stellen handeln im Takt des Servers
 * (2 s), ihre Zeilen unter „Stellen“ hängen also an der echten Laufzeit; die Spec wartet auf
 * Inhaltsanker, nie auf eine feste Zahl.
 */

const KAPITEL = 'uebungsregie';
const DREHBUCH = 'Starkregen Musterstadt – Abend der Pegelspitze';

test.describe.configure({ mode: 'serial' });

interface Einlage {
  nr: number;
  state: string;
}

async function einlagen(page: Page, einsatzId: number): Promise<Einlage[]> {
  const r = await page.request.get(`/api/incidents/${einsatzId}/exercise/injects`);
  expect(r.ok(), `Einlagen: ${r.status()}`).toBe(true);
  return ((await r.json()) as { injects: Einlage[] }).injects;
}

async function drehbuchId(page: Page): Promise<number> {
  const r = await page.request.get('/api/exercise-scripts');
  expect(r.ok(), `Drehbücher: ${r.status()}`).toBe(true);
  const db = ((await r.json()) as { id: number; title: string }[]).find(
    (d) => d.title === DREHBUCH,
  );
  expect(db, `Beispiel-Drehbuch „${DREHBUCH}“ aus dem Demo-Import`).toBeTruthy();
  return db!.id;
}

/**
 * Nimmt das Eingangsband aus dem Bild: die digitale Einlage und die gespielte Leitstelle melden
 * sich dort, und das Band läge unten rechts über den Paneelen. Es kommt zu einem Zeitpunkt, den
 * der Takt des Servers bestimmt; darum per Stil statt per Klick, für die ganze Seite.
 */
async function eingangsbandWeg(page: Page) {
  await page.addStyleTag({ content: '[data-lfh="eingangsband"] { display: none !important; }' });
}

test.describe(KAPITEL, () => {
  test('Drehbuch im Editor', async ({ page }) => {
    await anmelden(page);
    const id = await drehbuchId(page);
    // Hoch genug für alle 13 Einlagen: sonst stünde die Bildlaufleiste der Tabelle mitten im Bild.
    await page.setViewportSize({ width: 1440, height: 1500 });
    await uhrAnhalten(page);
    await page.goto(`/admin/stammdaten/drehbuecher/${id}`);
    await expect(page.getByRole('textbox', { name: 'Titel' })).toHaveValue(DREHBUCH);
    // Ausschnitt: Kopf, Besetzung und Einlagen; das Banner des Laufs (Temp-DB „unverschlüsselt“)
    // und die Navigation gehören nicht ins Bild.
    const besetzung = page.getByRole('region', { name: 'Besetzung' });
    await expect(besetzung.getByRole('textbox').first()).toHaveValue('Sanitätszug');
    await fotografiere(besetzung.locator('xpath=..'), KAPITEL, 'drehbuch');
  });

  test('Übung vorbereiten mit vorgewählten Stellen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten/regie`);
    const paneel = page.getByRole('region', { name: 'Übung' });
    await waehlePerTastatur(paneel.getByRole('combobox', { name: 'Drehbuch' }), DREHBUCH);
    await expect(paneel.getByRole('combobox', { name: 'Stelle für Sanitätszug' })).toBeVisible();
    await expect(paneel.getByText('Sanitätszug Musterstadt')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(paneel, KAPITEL, 'vorbereiten');
    await paneel.getByRole('button', { name: 'Übung vorbereiten' }).click();
    await expect(page.getByRole('region', { name: 'Übungsuhr' })).toBeVisible();
  });

  test('Laufende Übung: Uhr, Einlagen, Stellen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const basis = `/api/incidents/${demo.id}/exercise`;
    await fuelle(page, 'post', `${basis}/start`);
    await fuelle(page, 'put', `${basis}/injects/1/output`, { output: 'digital' });
    await expect.poll(async () => (await einlagen(page, demo.id))[0]?.state).toBe('eingespielt');
    await fuelle(page, 'post', `${basis}/jump`, { exercise_time_ms: 12 * 60_000 });
    // Einlage 2 vorlesen: so steht unter „Gelaufen“ ein Sprechzettel neben der digitalen.
    await fuelle(page, 'post', `${basis}/injects/2/play`);
    // Die gespielten Stellen holen den Sprung im Takt nach (Status, Rückmeldung).
    await expect
      .poll(
        async () => {
          const r = await page.request.get(`${basis}/cast`);
          const cast = (await r.json()) as { cast: { role: string; state?: string }[] };
          return cast.cast.find((c) => c.role === 'Sanitätszug')?.state ?? '';
        },
        { timeout: 30_000 },
      )
      .toContain('Rückmeldung');
    await fuelle(page, 'post', `${basis}/pause`);

    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten/regie`);
    const uhr = page.getByRole('region', { name: 'Übungsuhr' });
    await expect(uhr.getByRole('button', { name: 'Fortsetzen' })).toBeVisible();
    await eingangsbandWeg(page);
    await fotografiere(uhr, KAPITEL, 'uebungsuhr');

    const liste = page.getByRole('region', { name: 'Einlagen' });
    await expect(liste.getByText('Gelaufen', { exact: false }).first()).toBeVisible();
    await fotografiere(liste, KAPITEL, 'einlagen');

    const stellen = page.getByRole('region', { name: 'Stellen' });
    await expect(stellen.getByText('Rückmeldung', { exact: false }).first()).toBeVisible();
    await fotografiere(stellen, KAPITEL, 'stellen');
  });

  test('Regieplan in der Druckansicht', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten/regie`);
    await page.getByRole('link', { name: 'Regieplan – Druckansicht' }).click();
    await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled();
    await eingangsbandWeg(page);
    await fotografiere(page, KAPITEL, 'regieplan');
  });

  test('Antwort einer gespielten Stelle auf eine Rückfrage', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const basis = `/api/incidents/${demo.id}`;
    const frage = await fuelle<{ id: number; nr?: number }>(page, 'post', `${basis}/reports`, {
      absender: 'Einsatzleitung',
      empfaenger: 'Sanitätszug',
      meldeweg: 'funk',
      meldungsart: 'anfrage',
      inhalt: 'Wie viele Kräfte sind noch frei?',
      ereigniszeit: new Date().toISOString(),
    });
    await fuelle(page, 'post', `${basis}/exercise/resume`);
    // Die Übenden halten den vorgelesenen Funkspruch (Einlage 2) im ETB fest; die Auswertung
    // schlägt ihn als „Erfasst“ vor.
    await fuelle(page, 'post', `${basis}/etb`, {
      typ: 'meldung',
      von: 'Sanitätszug',
      an: 'Einsatzleitung',
      inhalt: 'BR Feuerwache erreicht, 18 Kräfte, einsatzbereit.',
    });
    await fuelle(page, 'post', `${basis}/exercise/jump`, { exercise_time_ms: 15 * 60_000 });
    let antwortId = 0;
    await expect
      .poll(
        async () => {
          const r = await page.request.get(`${basis}/reports`);
          const alle = (await r.json()) as { id: number; inhalt: string }[];
          const antwort = alle.find(
            (m) => m.id > frage.id && m.inhalt.includes('Zu Ihrer Anfrage'),
          );
          antwortId = antwort?.id ?? 0;
          return antwortId;
        },
        { timeout: 60_000 },
      )
      .toBeGreaterThan(0);
    await fuelle(page, 'post', `${basis}/exercise/pause`);

    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/meldungen`);
    const karte = page.locator(`[data-meldung-id="${antwortId}"]`);
    await expect(karte.getByText('GESPIELT', { exact: false })).toBeVisible();
    await eingangsbandWeg(page);
    await page.mouse.move(0, 0);
    await fotografiere(karte, KAPITEL, 'rueckfrage');
  });

  test('Auswertung mit Nachweis im ETB', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten/regie/auswertung`);
    await expect(page.getByRole('group', { name: 'Zusammenfassung der Übung' })).toBeVisible();
    const liste = page.getByRole('region', { name: 'Einlagen' });
    await expect(liste.locator('[data-lfh="auswertung-einlage"]').nth(1)).toContainText(
      /ETB \d+ · Vorschlag/,
    );
    await eingangsbandWeg(page);
    // Ausschnitt: Stand, Zusammenfassung, Einlagen und Ereignisse, ohne Navigation.
    await fotografiere(
      page.getByRole('region', { name: 'Zusammenfassung' }).locator('xpath=..'),
      KAPITEL,
      'auswertung',
    );
  });
});
