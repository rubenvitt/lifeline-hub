import type { APIRequestContext } from '@playwright/test';
import {
  anmelden,
  apiAlsAdmin,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Bereitstellungsräume“ (`docs/anwender/kapitel/bereitstellungsraeume.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep bereitstellungsraeume`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   liste.png      frontend/src/pages/bereitstellungsraum/BereitstellungsraeumePage.tsx,
 *                  frontend/src/bereitstellungsraum/brZahlen.ts
 *   anlegen.png    frontend/src/pages/bereitstellungsraum/BrAnlegenModal.tsx,
 *                  frontend/src/components/AnlegenModal.tsx
 *   raum.png       frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx,
 *                  frontend/src/pages/bereitstellungsraum/brBelegungKern.ts,
 *                  frontend/src/pages/bereitstellungsraum/abrufKern.ts,
 *                  frontend/src/pages/bereitstellungsraum/KraefteOhneBrSidebar.tsx,
 *                  frontend/src/pages/bereitstellungsraum/freieKraefte.ts,
 *                  frontend/src/pages/bereitstellungsraum/BrSwitcher.tsx
 *   verlauf.png    frontend/src/pages/bereitstellungsraum/BrVerlauf.tsx,
 *                  frontend/src/pages/bereitstellungsraum/brBelegungKern.ts
 *   bearbeiten.png frontend/src/pages/bereitstellungsraum/BrRaumdaten.tsx,
 *                  frontend/src/components/instrument/BearbeitbaresPaneel.tsx
 *   eintreffen.png frontend/src/pages/bereitstellungsraum/EintreffenDialog.tsx,
 *                  frontend/src/pages/bereitstellungsraum/eintreffenKern.ts
 *   abrufen.png    frontend/src/pages/bereitstellungsraum/AbrufDialog.tsx,
 *                  frontend/src/pages/bereitstellungsraum/abrufKern.ts,
 *                  frontend/src/components/Erfassung.tsx
 *
 * Abruf (LLH-1085): die Betreuungsgruppe ist nach „Betreuung“ abgerufen und noch nicht
 * ausgerückt; raum.png zeigt sie unter „Abgerufen“, verlauf.png den Abruf.
 *
 * Daten (LLH-2316): der BR der Übungslage „Parkplatz Stadion Nord“ ist aktiv, aber leer. Die Spec
 * lässt dort den Sanitätszug ein- und wieder austreten (für den Verlauf), bucht das Eintreffen
 * zweier Einheiten (`zeitpunkt_at` vor `WARTEN`) und legt einen zweiten, geplanten BR an. Beide
 * Einheiten tragen in der Lage Fahrzeuge (Rettungsstaffel RTW 1 und RTW 2, Betreuungsgruppe MTW),
 * „Fahrzeuge“ in raum.png zählt sie mit (LLH-1095). Gebucht wird je Einheit nur, was der Verlauf
 * des Raums noch nicht trägt, der BR „BR Ost“ nur, wenn es ihn nicht gibt: der Lauf teilt eine
 * Datenbank, und nach einem roten Test läuft `beforeAll` erneut.
 *
 * Wartezeit (LLH-2503): das Eintreffen liegt {@link WARTEN} vor dem Buchen, die Uhr der Bilder
 * steht eine halbe Minute nach {@link WARTEN} ab dem Eintreffen, das der Verlauf trägt
 * ({@link uhrDerBilder}). So zeigen die Bilder „48 min“, auch wenn ein Test erst später läuft oder
 * `beforeAll` nach einem roten Test erneut läuft und nichts mehr bucht. `uhrAnhalten` lässt die
 * Seite dabei auch als Serveruhr die angehaltene Uhr lesen.
 */

const KAPITEL = 'bereitstellungsraeume';
const DEMO_BR = 'Parkplatz Stadion Nord';
const ZUG = 'Sanitätszug Musterstadt';
/** Ziel-Abschnitt des Abrufs der Betreuungsgruppe (Demo-Abschnitt „EA 2“). */
const ZIEL_ABRUF = 'Betreuung';
/** Wartezeit der eingetroffenen Einheiten in den Bildern; die Anzeige rundet auf ganze Minuten ab. */
const WARTEN = 48 * 60_000;
/** Die Uhr der Bilder steht so lange nach {@link WARTEN}: mitten in der Minute „48 min“. */
const UHR_NACH_WARTEN = 30_000;

/** Drahtformat des Servers: UTC ohne Zonenkennung. */
function draht(zeit: Date): string {
  return zeit.toISOString().slice(0, 19).replace('T', ' ');
}

interface Verlaufseintrag {
  art: string;
  objekt_id: number;
  objekt_name: string;
  zeitpunkt_at: string;
}

interface Benannt {
  id: number;
  name?: string;
  bezeichnung?: string;
}

async function liste(api: APIRequestContext, pfad: string): Promise<Benannt[]> {
  const antwort = await api.get(pfad);
  expect(antwort.ok(), `${pfad}: ${antwort.status()}`).toBe(true);
  return (await antwort.json()) as Benannt[];
}

async function demoBr(api: APIRequestContext, einsatzId: number): Promise<Benannt> {
  const raeume = await liste(api, `/api/incidents/${einsatzId}/staging-areas`);
  const br = raeume.find((r) => r.bezeichnung === DEMO_BR);
  expect(br, `BR „${DEMO_BR}“ im Demo-Einsatz`).toBeDefined();
  return br!;
}

/** Drahtformat (UTC ohne Zonenkennung) als Zeitpunkt. */
function ausDraht(zeit: string): Date {
  return new Date(`${zeit.replace(' ', 'T')}Z`);
}

/**
 * Zeitpunkt, auf dem die Uhr der Bilder steht: {@link WARTEN} und {@link UHR_NACH_WARTEN} nach dem
 * Eintreffen der Rettungsstaffel, wie es der Verlauf des Raums trägt.
 */
async function uhrDerBilder(
  api: APIRequestContext,
  einsatzId: number,
  brId: number,
): Promise<Date> {
  const antwort = await api.get(`/api/incidents/${einsatzId}/staging-areas/${brId}/history`);
  expect(antwort.ok(), `Verlauf: ${antwort.status()}`).toBe(true);
  const verlauf = (await antwort.json()) as Verlaufseintrag[];
  const eintreffen = verlauf.find(
    (e) => e.art === 'eintritt' && e.objekt_name === 'Rettungsstaffel',
  );
  expect(eintreffen, 'Eintreffen der Rettungsstaffel im Verlauf').toBeDefined();
  return new Date(ausDraht(eintreffen!.zeitpunkt_at).getTime() + WARTEN + UHR_NACH_WARTEN);
}

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    try {
      const demo = await demoEinsatz(api);
      const br = await demoBr(api, demo.id);
      const einheiten = await liste(api, `/api/incidents/${demo.id}/units`);
      const raum = `/api/incidents/${demo.id}/staging-areas/${br.id}`;
      const id = (name: string) => {
        const einheit = einheiten.find((e) => e.name === name);
        expect(einheit, `Einheit „${name}“`).toBeDefined();
        return einheit!.id;
      };
      const verlaufAntwort = await api.get(`${raum}/history`);
      expect(verlaufAntwort.ok(), `Verlauf: ${verlaufAntwort.status()}`).toBe(true);
      const verlauf = (await verlaufAntwort.json()) as Verlaufseintrag[];
      const gebucht = (objektId: number, art: string) =>
        verlauf.some((e) => e.objekt_id === objektId && e.art === art);
      // Erst das Eintreffen (in der Vergangenheit), dann der Zug: der Verlauf ordnet nach der
      // Buchung und stünde sonst nicht in zeitlicher Folge.
      const eingetroffen = draht(new Date(Date.now() - WARTEN));
      for (const name of ['Betreuungsgruppe', 'Rettungsstaffel']) {
        if (gebucht(id(name), 'eintritt')) continue;
        await fuelle(api, 'post', `${raum}/arrival`, {
          kraft: { objekt_typ: 'einheit', objekt_id: id(name) },
          zeitpunkt_at: eingetroffen,
        });
      }
      // Der Zug tritt ein und wieder aus: verlauf.png zeigt einen Austritt, raum.png den Zug
      // wieder frei in „Kräfte ohne BR“.
      const zug = id(ZUG);
      for (const art of ['eintritt', 'austritt']) {
        if (gebucht(zug, art)) continue;
        await fuelle(api, 'post', `${raum}/occupancy`, {
          objekt_typ: 'einheit',
          objekt_id: zug,
          art,
        });
      }
      // Die Betreuungsgruppe ist abgerufen, aber noch nicht ausgerückt (LLH-1085): raum.png zeigt
      // sie unter „Abgerufen“, verlauf.png den Abruf.
      const abschnitte = await liste(api, `/api/incidents/${demo.id}/sectors`);
      const betreuung = abschnitte.find((a) => a.name === ZIEL_ABRUF);
      expect(betreuung, `Abschnitt „${ZIEL_ABRUF}“`).toBeDefined();
      if (!gebucht(id('Betreuungsgruppe'), 'abruf')) {
        await fuelle(api, 'post', `${raum}/dispatch`, {
          objekt_typ: 'einheit',
          objekt_id: id('Betreuungsgruppe'),
          abschnitt_id: betreuung!.id,
          auftrag_text: 'Notunterkunft Turnhalle Süd einrichten',
        });
      }
      const raeume = await liste(api, `/api/incidents/${demo.id}/staging-areas`);
      if (!raeume.some((r) => r.bezeichnung === 'BR Ost')) {
        await fuelle(api, 'post', `/api/incidents/${demo.id}/staging-areas`, {
          bezeichnung: 'BR Ost',
          standort: 'Sportplatz Ost, Zufahrt Parkstraße',
        });
      }
    } finally {
      await api.dispose();
    }
  });

  test('Liste der Bereitstellungsräume', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const br = await demoBr(page.request, demo.id);
    await uhrAnhalten(page, await uhrDerBilder(page.request, demo.id, br.id));
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/liste`);
    await expect(page.getByRole('link', { name: 'BR Ost' })).toBeVisible();
    await expect(page.getByRole('link', { name: DEMO_BR })).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(DEMO_BR) })).toContainText('48 min');
    await fotografiere(page.locator('.ant-table-wrapper').first(), KAPITEL, 'liste');
  });

  test('Dialog „Bereitstellungsraum anlegen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const br = await demoBr(page.request, demo.id);
    await uhrAnhalten(page, await uhrDerBilder(page.request, demo.id, br.id));
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/liste`);
    await page.getByRole('button', { name: 'Neu', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Bereitstellungsraum anlegen' });
    await dialog.getByLabel('Bezeichnung').fill('BR Süd');
    await dialog.getByLabel('Standort (optional)').fill('Festplatz, Einfahrt Mühlenweg');
    await dialog.getByLabel('Notiz (optional)').fill('Platz für 10 Fahrzeuge');
    await dialog.getByLabel('Notiz (optional)').blur();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'anlegen');
  });

  test('Bereitstellungsraum mit Kräften', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const br = await demoBr(page.request, demo.id);
    await uhrAnhalten(page, await uhrDerBilder(page.request, demo.id, br.id));
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/${br.id}`);
    await expect(page.getByText('Rettungsstaffel').first()).toBeVisible();
    await expect(page.getByTestId('br-summe')).toContainText(/Fahrzeuge\s*3/);
    await expect(page.getByTestId('br-summe')).toContainText(/Längste Wartezeit\s*48 min/);
    await expect(page.getByTestId('br-abgerufen')).toContainText('Betreuungsgruppe');
    await expect(page.getByTestId('br-abgerufen')).toContainText(`→ ${ZIEL_ABRUF}`);
    // Der Zug steht im Demo-Einsatz in einem Abschnitt: „Im Einsatz“ (LLH-1075), zugeklappt.
    await page.getByRole('button', { name: /^Im Einsatz/ }).click();
    await expect(page.getByRole('button', { name: `${ZUG} zuweisen` })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'raum');
  });

  test('Dialog „Eintreffen buchen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const br = await demoBr(page.request, demo.id);
    await uhrAnhalten(page, await uhrDerBilder(page.request, demo.id, br.id));
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/${br.id}`);
    await page.getByRole('button', { name: 'Eintreffen buchen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Eintreffen buchen' });
    // Nur geöffnet, nichts gebucht: raum.png zeigt den Raum wie im Demo-Einsatz.
    await expect(dialog.getByRole('region', { name: 'Im Einsatz' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: `Eintreffen ${ZUG}` })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'eintreffen');
  });

  test('Dialog „Abrufen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const br = await demoBr(page.request, demo.id);
    await uhrAnhalten(page, await uhrDerBilder(page.request, demo.id, br.id));
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/${br.id}`);
    await page.getByRole('button', { name: 'Rettungsstaffel abrufen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Rettungsstaffel abrufen' });
    // Nur im Dialog, nicht abgerufen: raum.png zeigt die Rettungsstaffel bereitgestellt.
    await dialog.getByRole('combobox', { name: 'Ziel-Abschnitt' }).click();
    await page.locator('.ant-select-item-option[title="Sanitätsdienst"]').click();
    await dialog.getByRole('textbox', { name: 'Auftrag' }).fill('Verletztenablage Nord übernehmen');
    await dialog.getByRole('textbox', { name: 'Auftrag' }).blur();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'abrufen');
  });

  test('Verlauf eines Bereitstellungsraums', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const br = await demoBr(page.request, demo.id);
    await uhrAnhalten(page, await uhrDerBilder(page.request, demo.id, br.id));
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/${br.id}`);
    await page.getByRole('button', { name: `Verlauf des Bereitstellungsraums ${DEMO_BR}` }).click();
    const verlauf = page.getByRole('list', { name: 'Verlauf' });
    await expect(verlauf.getByRole('listitem').first()).toContainText(`Abruf nach ${ZIEL_ABRUF}`);
    await expect(verlauf.getByRole('listitem').filter({ hasText: `Austritt${ZUG}` })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page.locator('[data-lfh="br-verlauf"]'), KAPITEL, 'verlauf');
  });

  test('Paneel „Raumdaten“ beim Bearbeiten', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const br = await demoBr(page.request, demo.id);
    await uhrAnhalten(page, await uhrDerBilder(page.request, demo.id, br.id));
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/${br.id}`);
    await page.getByRole('button', { name: 'Raumdaten bearbeiten' }).click();
    const paneel = page.getByRole('region', { name: 'Raumdaten' });
    await expect(paneel.getByLabel('Bezeichnung')).toHaveValue(DEMO_BR);
    // Nur eingetippt, nicht gespeichert: das Bild „raum.png“ zeigt den Raum wie im Demo-Einsatz.
    await paneel.getByLabel('Notiz').fill('Zufahrt über Tor 3, Platz für 15 Fahrzeuge');
    await paneel.getByLabel('Notiz').blur();
    await page.mouse.move(0, 0);
    await fotografiere(paneel, KAPITEL, 'bearbeiten');
  });
});
