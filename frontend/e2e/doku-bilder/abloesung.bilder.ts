import type { APIRequestContext } from '@playwright/test';
import { waehleIn, waehleStehend, zeigtWahl } from '../auswahl-kern';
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
 * Bilder des Kapitels „Ablösung“ (`docs/anwender/kapitel/abloesung.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep abloesung`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   schichten.png        frontend/src/pages/AbloesungPage.tsx, frontend/src/abloesung/AbloesungKarte.tsx,
 *                        frontend/src/abloesung/abloeserStand.ts (Stand des Ablösers, LLH-1131),
 *                        frontend/src/abloesung/planungWarnung.ts (Warnung an der Karte)
 *   dienstzeit.png       frontend/src/abloesung/DienstzeitPaneel.tsx, frontend/src/abloesung/dienstzeitKern.ts
 *                        (Paneel „Dienstzeit“ unter „Laufend“, LLH-2362)
 *   ohne-schicht.png     frontend/src/pages/AbloesungPage.tsx (Ansicht „Ohne Schicht“),
 *                        frontend/src/abloesung/OhneSchichtKarte.tsx, frontend/src/abloesung/ohneSchicht.ts
 *   schicht-beginnen.png frontend/src/abloesung/AbloesungDialoge.tsx (`SchichtBeginnenDialog`)
 *   vollziehen.png       frontend/src/abloesung/AbloesungDialoge.tsx (Vollzugsdialog mit Ablöser-Liste und
 *                        „Abschnitt übergeben“, LLH-1132), frontend/src/abloesung/abloeser.ts
 *   besatzungswechsel.png frontend/src/abloesung/AbloesungDialoge.tsx (Vollzugsdialog mit Art
 *                        „Besatzungswechsel“, LLH-1150, Klappteil „Verteilen“, LLH-1319),
 *                        frontend/src/abloesung/besatzung.ts
 *   vorgaben.png         frontend/src/pages/einstellungen/EinsatzSchichtlaengen.tsx (Paneel „Schichtlänge je
 *                        Abschnitt“ in Einstellungen › Ablösung, LLH-2418)
 *   helfer.png           frontend/src/abloesung/schichtplan/HelferListe.tsx, Knopf „Helfer“ in
 *                        frontend/src/abloesung/schichtplan/SchichtplanAnsicht.tsx
 *
 * Daten (LLH-2316): die Übungslage bringt die Vorgabe des Einsatzes mit („12-h-Schicht
 * Hochwasser“, LLH-1122) und zwei laufende Schichten: die Rettungsstaffel (4 h eigen, fällig etwa
 * 90 min nach dem Import, geplante Ablösung die nachgeforderte „Sanitätsgruppe 2“, LLH-2512) und
 * die Folgeschicht des „Erkundungstrupp Mühlbach“ (8 h eigen) nach der vollzogenen Ablösung des
 * Logistiktrupps
 * (`crates/lifeline-fachmodule/src/demo/szenario.rs`). Die Spec nutzt beide und ergänzt je Name nur, was fehlt: am Abschnitt
 * „Sanitätsdienst“ die Vorgabe 6 h, eine überfällige Schicht des Sanitätszugs mit der neu
 * gebildeten „2. Rettungsstaffel“ als Ablöser und eine Schicht der Sanitätsgruppe UHS in der
 * Vorwarnzeit.
 *
 * „Ohne Schicht“ (LLH-1128): die Übungslage trägt keine Kräfte-Zeitachse. Die Spec lässt den
 * geplanten Ablöser per Nachtrag alarmieren und eintreffen (mit der Vorgabe des Einsatzes begänne
 * jede andere Einheit beim Eintreffen ihre Schicht von selbst, er nicht) und bucht ihn danach im
 * Bereitstellungsraum der Lage („Parkplatz Stadion Nord“) ein (die Zeitachse lässt das zweite
 * Eintreffen aus); die Betreuungsgruppe wird alarmiert, noch ohne Eintreffen.
 *
 * Besatzungswechsel (LLH-1150): die Spec disponiert zwei Kräfte ohne Einheit („Lena Brandt“,
 * „Tom Weber“), aus denen der Dialog die neue Besatzung wählt.
 * Helfer des Schichtplans (Change `y106s29r-blockplan-kern`, D7): die Spec legt zwei Helfer anderer
 * Organisationen an; Qualifikationen bleiben leer (keine festen Kennungen im Stamm).
 * Jede Füllung prüft vorher am Namen bzw. an der Einheit, ob es sie schon gibt: der Lauf teilt
 * eine Datenbank, und nach einem roten Test läuft `beforeAll` erneut.
 */

const KAPITEL = 'abloesung';

interface Einheit {
  id: number;
  name: string;
}
interface Vorgabe {
  abschnitt_id: number;
  abschnitt_name: string;
}
interface Schicht {
  id: number;
  einheit_id: number;
}
interface Perioden {
  einheit_id: number;
  perioden: unknown[];
}
interface Raum {
  id: number;
  bezeichnung: string;
  einheit_ids: number[];
}

/** Bereitstellungsraum der Übungslage (`crates/lifeline-fachmodule/src/demo/szenario.rs`, `BrVorlage`), aktiv ab Import. */
const DEMO_BR = 'Parkplatz Stadion Nord';

/** Drahtformat des Servers: UTC ohne Zonenkennung. */
function draht(zeit: Date): string {
  return zeit.toISOString().slice(0, 19).replace('T', ' ');
}

function vor(basis: Date, minuten: number): Date {
  return new Date(basis.getTime() - minuten * 60_000);
}

/**
 * Eine kurze Zeit im Bild: `1340`, oder `151340`, wenn sie in der Anzeigezone auf einen anderen
 * Tag fällt als der Lauf (`zeitKurz`, LLH-1926). Die Füllungen liegen bis zu 4 h vor dem Lauf,
 * zwischen Mitternacht und etwa 04:00 also auf dem Vortag. Die Uhr fest auf eine Tageszeit zu
 * stellen trägt nicht: Fälligkeit und Vorwarnung rechnet der Server mit seiner Uhr (LLH-1913).
 * Die genaue Schreibweise hält `src/abloesung/abloeserStand.test.ts` fest.
 */
const ZEIT = String.raw`(?:\d{4}|\d{6})`;

async function liste<T>(api: APIRequestContext, pfad: string): Promise<T[]> {
  const antwort = await api.get(pfad);
  expect(antwort.ok(), `${pfad}: ${antwort.status()}`).toBe(true);
  return (await antwort.json()) as T[];
}

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    try {
      const demo = await demoEinsatz(api);
      const basis = `/api/incidents/${demo.id}`;
      const jetzt = new Date();
      const einheiten = await liste<Einheit>(api, `${basis}/units`);
      const einheit = (name: string) => {
        const e = einheiten.find((x) => x.name === name);
        expect(e, `Einheit „${name}“`).toBeDefined();
        return e!.id;
      };
      const vorgaben = await liste<Vorgabe>(api, `${basis}/reliefs/defaults`);
      const sanitaetsdienst = vorgaben.find((v) => v.abschnitt_name === 'Sanitätsdienst');
      expect(sanitaetsdienst, 'Abschnitt „Sanitätsdienst“').toBeDefined();
      await fuelle(api, 'put', `${basis}/reliefs/defaults/${sanitaetsdienst!.abschnitt_id}`, {
        rhythmus_minuten: 360,
      });
      const abloeser =
        einheiten.find((e) => e.name === '2. Rettungsstaffel') ??
        (await fuelle<Einheit>(api, 'post', `${basis}/units`, { name: '2. Rettungsstaffel' }));

      // Schichten nur für Einheiten ohne laufende: die der Lage (Rettungsstaffel, Erkundungstrupp
      // Mühlbach) bleiben, wie sie sind.
      const laufende = await liste<Schicht>(api, `${basis}/reliefs?status=laufend`);
      const schicht = async (name: string, beginnVor: number, rhythmus?: number) => {
        const id = einheit(name);
        const da = laufende.find((x) => x.einheit_id === id);
        if (da) return da;
        return fuelle<Schicht>(api, 'post', `${basis}/reliefs`, {
          einheit_id: id,
          beginn_at: draht(vor(jetzt, beginnVor)),
          ...(rhythmus ? { rhythmus_minuten: rhythmus } : {}),
        });
      };
      // Erst die UHS, dann der Zug: sonst erbte die UHS die Schicht des Zugs.
      await schicht('Sanitätsgruppe UHS', 220, 240);
      const sanitaetszug = await schicht('Sanitätszug Musterstadt', 380);
      await fuelle(api, 'patch', `${basis}/reliefs/${sanitaetszug.id}`, {
        abloesende_einheit_id: abloeser.id,
      });

      const zeitachse = await liste<Perioden>(api, `${basis}/units/timeline`);
      const ohneZeitachse = (id: number) =>
        !zeitachse.some((z) => z.einheit_id === id && z.perioden.length > 0);
      if (ohneZeitachse(abloeser.id)) {
        await fuelle(api, 'post', `${basis}/units/${abloeser.id}/timeline`, {
          art: 'alarmierung',
          zeitpunkt_at: draht(vor(jetzt, 55)),
        });
        await fuelle(api, 'post', `${basis}/units/${abloeser.id}/timeline`, {
          art: 'eintreffen',
          zeitpunkt_at: draht(vor(jetzt, 25)),
        });
      }
      const raeume = await liste<Raum>(api, `${basis}/staging-areas`);
      const raum = raeume.find((r) => r.bezeichnung === DEMO_BR);
      expect(raum, `Bereitstellungsraum „${DEMO_BR}“`).toBeDefined();
      if (!raeume.some((r) => r.einheit_ids.includes(abloeser.id))) {
        await fuelle(api, 'post', `${basis}/staging-areas/${raum!.id}/arrival`, {
          kraft: { objekt_typ: 'einheit', objekt_id: abloeser.id },
        });
      }
      const betreuung = einheit('Betreuungsgruppe');
      if (ohneZeitachse(betreuung)) {
        await fuelle(api, 'post', `${basis}/units/${betreuung}/timeline`, {
          art: 'alarmierung',
          zeitpunkt_at: draht(vor(jetzt, 40)),
        });
      }

      // Dienstzeit (LLH-2362): eine Einheit über dem Höchstdienst (12 h), eine darunter. Nur
      // Alarmierungen: ein Eintreffen begänne bei Einheiten ohne Schicht eine.
      for (const [name, minuten] of [
        ['Sanitätszug Musterstadt', 13 * 60 + 10],
        ['Erkundungstrupp Mühlbach', 7 * 60],
      ] as const) {
        const id = einheit(name);
        if (ohneZeitachse(id)) {
          await fuelle(api, 'post', `${basis}/units/${id}/timeline`, {
            art: 'alarmierung',
            zeitpunkt_at: draht(vor(jetzt, minuten)),
          });
        }
      }

      const personal = await liste<{ name: string }>(api, `${basis}/personnel`);
      for (const name of ['Lena Brandt', 'Tom Weber']) {
        if (personal.some((p) => p.name === name)) continue;
        await fuelle(api, 'post', `${basis}/personnel`, { adhoc: { name } });
      }
      const plan = await api.get(`${basis}/reliefs/shift-plan`);
      expect(plan.ok(), `Schichtplan: ${plan.status()}`).toBe(true);
      const { helfer: vorhanden } = (await plan.json()) as { helfer: { name: string }[] };
      for (const helfer of [
        { name: 'Mia Beispiel', organisation: 'DRK OV Nord', telefon: '0151 2345678' },
        { name: 'Jonas Keller', organisation: 'DLRG Musterstadt' },
      ]) {
        if (vorhanden.some((h) => h.name === helfer.name)) continue;
        await fuelle(api, 'post', `${basis}/reliefs/shift-plan/helpers`, helfer);
      }
    } finally {
      await api.dispose();
    }
  });

  test('Laufende Schichten', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/abloesung?ansicht=laufend`);
    const schichten = page.getByRole('region', { name: 'Laufende Schichten' });
    const karte = (name: string) => schichten.getByRole('article', { name: `Schicht ${name}` });
    await expect(
      karte('Sanitätszug Musterstadt').locator('[data-lfh="abloesung-abloeser"]'),
    ).toHaveText(
      new RegExp(
        String.raw`^Ablösung: 2\. Rettungsstaffel · alarmiert ${ZEIT} · eingetroffen ${ZEIT} \(${DEMO_BR}\)$`,
      ),
    );
    await expect(karte('Sanitätsgruppe UHS')).toContainText('Ablösung bald fällig');
    // Geplant ist die nachgeforderte, noch nicht eingetroffene Sanitätsgruppe 2 (LLH-2512):
    // keine Warnung.
    await expect(karte('Rettungsstaffel').locator('[data-lfh="abloesung-abloeser"]')).toContainText(
      'Sanitätsgruppe 2',
    );
    await expect(
      karte('Rettungsstaffel').locator('[data-lfh="abloesung-planung-warnung"]'),
    ).toHaveCount(0);
    await expect(karte('Erkundungstrupp Mühlbach')).toContainText('Schichtlänge 8 h (eigen)');
    await fotografiere(schichten, KAPITEL, 'schichten');
  });

  test('Dienstzeit gegen den Höchstdienst', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/abloesung?ansicht=laufend`);
    const paneel = page.getByRole('region', { name: 'Dienstzeit' });
    await expect(paneel.locator('[data-lfh="dienstzeit-wort"]').first()).toHaveText('zu lang');
    await expect(paneel.locator('[data-lfh="dienstzeit-name"]').first()).toHaveText(
      'Sanitätszug Musterstadt',
    );
    await fotografiere(paneel, KAPITEL, 'dienstzeit');
  });

  test('Einheiten ohne Schicht', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/abloesung?ansicht=laufend`);
    const segment = page.getByRole('radio', { name: /^Ohne Schicht/ });
    await expect(segment).toHaveText(/^Ohne Schicht \(\d+\)$/);
    await segment.click();
    const liste = page.getByRole('region', { name: 'Einheiten ohne Schicht' });
    await expect(
      liste.getByRole('button', { name: 'Schicht beginnen für Betreuungsgruppe' }),
    ).toBeVisible();
    await expect(
      liste
        .getByLabel('2. Rettungsstaffel ohne Schicht')
        .locator('[data-lfh="abloesung-abloeser-fuer"]'),
    ).toHaveText('als Ablöser geplant für Sanitätszug Musterstadt');
    await fotografiere(liste, KAPITEL, 'ohne-schicht');
  });

  test('Paneel „Schichtlänge je Abschnitt“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/abloesung`);
    const paneel = page.getByRole('region', { name: 'Schichtlänge je Abschnitt' });
    await expect(paneel.getByText(/^6 h · \d+ laufend$/)).toBeVisible();
    await fotografiere(paneel, KAPITEL, 'vorgaben');
  });

  test('Helfer im Schichtplan', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/abloesung?ansicht=plan`);
    await page
      .locator('[data-lfh="schichtplan-werkzeugzeile"]')
      .getByRole('button', { name: 'Helfer' })
      .click();
    const liste = page.locator('[data-lfh="schichtplan-helfer"]');
    await expect(liste.getByText('Mia Beispiel')).toBeVisible();
    await expect(liste.getByText('Jonas Keller')).toBeVisible();
    await fotografiere(liste, KAPITEL, 'helfer');
  });

  test('Dialog „Schicht beginnen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/abloesung?ansicht=laufend`);
    await page.getByRole('button', { name: 'Schicht beginnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Schicht beginnen' });
    await waehleIn(dialog.getByRole('combobox', { name: 'Einheit' }), 'Betreuungsgruppe');
    await dialog.getByRole('textbox', { name: 'Schichtlänge' }).fill('8 h');
    await dialog.getByRole('textbox', { name: 'Schichtlänge' }).blur();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'schicht-beginnen');
  });

  test('Dialog „Ablösung vollziehen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/abloesung?ansicht=laufend`);
    const karte = page.getByRole('article', { name: 'Schicht Sanitätszug Musterstadt' });
    await karte.getByRole('button', { name: 'Ablösung vollziehen' }).click();
    const dialog = page.getByRole('dialog', {
      name: 'Ablösung Sanitätszug Musterstadt vollziehen',
    });
    await expect(dialog.getByTitle('2. Rettungsstaffel', { exact: true })).toBeVisible();
    // Der Dialog setzt den Fokus ins erste Feld; das Bild soll keinen Fokusrahmen zeigen.
    await expect(dialog.getByRole('checkbox', { name: /^Abschnitt übergeben/ })).toBeChecked();
    // „Danach“ (LLH-1308): der abgelöste Zug geht in den Bereitstellungsraum der Übungslage.
    const danach = dialog.getByRole('combobox', { name: 'Danach' });
    await waehleIn(danach, `Bereitstellungsraum «${DEMO_BR}»`);
    await danach.blur();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'vollziehen');
  });

  test('Dialog „Ablösung vollziehen“ als Besatzungswechsel', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/abloesung?ansicht=laufend`);
    const karte = page.getByRole('article', { name: 'Schicht Sanitätszug Musterstadt' });
    await karte.getByRole('button', { name: 'Ablösung vollziehen' }).click();
    const dialog = page.getByRole('dialog', {
      name: 'Ablösung Sanitätszug Musterstadt vollziehen',
    });
    await dialog.getByText('Besatzungswechsel', { exact: true }).click();
    await expect(dialog.locator('[data-lfh="vollzug-bisherige-besatzung"]')).not.toContainText('…');
    // Die Liste ist virtuell und lang (alle Kräfte des Demo-Einsatzes): erst suchen, dann wählen.
    const feld = dialog.getByRole('combobox', { name: 'Neue Besatzung' });
    for (const name of ['Lena Brandt', 'Tom Weber']) {
      await feld.click();
      await feld.pressSequentially(name);
      await waehleStehend(page, name);
      await zeigtWahl(feld, name);
    }
    await feld.blur();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'besatzungswechsel');
  });
});
