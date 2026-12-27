import type { APIRequestContext, Page } from '@playwright/test';
import { waehlePerTastatur } from '../auswahl-kern';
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

/**
 * Bilder des Kapitels „Verpflegung“ (`docs/anwender/kapitel/verpflegung.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep verpflegung`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   zeitfenster.png        frontend/src/pages/VerpflegungPage.tsx,
 *                          frontend/src/verpflegung/ZeitfensterKarte.tsx (samt Ist je Stelle und
 *                          Klappe „Einheiten“, LLH-1055)
 *   zeitfenster-anlegen.png frontend/src/verpflegung/VerpflegungDialoge.tsx (`ZeitfensterDialog`)
 *   ausgabe-nachtragen.png frontend/src/verpflegung/VerpflegungDialoge.tsx (`AusgabeDialog`, Felder
 *                          „Empfänger“ und „Stelle“), frontend/src/verpflegung/ZeitfensterKarte.tsx
 *                          (Menü der Karte)
 *   stellen.png            frontend/src/verpflegung/StellenListe.tsx (Ansicht „Stellen“),
 *                          frontend/src/verpflegung/stellenKern.ts
 *   tag-aus-vorlage.png    frontend/src/verpflegung/TagAusVorlage.tsx,
 *                          frontend/src/verpflegung/tagAusVorlageKern.ts (übermorgen, vier Mahlzeiten)
 *   ausgabe-zaehlen.png    frontend/src/verpflegung/AusgabeAnsicht.tsx (Stellen- und
 *                          Empfängerwahl), frontend/src/verpflegung/EmpfaengerStand.tsx,
 *                          frontend/src/verpflegung/zaehltasteStil.ts (Fükw, offene Sammlung)
 *
 * Daten: der Demo-Einsatz bringt Verpflegung mit (LLH-2316): die „Feldküche Gesamtschule“ in
 * Betrieb, das vergangene „Frühstück“ und das laufende „Mittagessen“ an der Feldküche mit einer
 * Ausgabe von dort. Die Bilder zeigen diese; die Spec ergänzt über die API nur, was fehlt, je Name
 * bzw. Feld geprüft (der Lauf teilt eine Datenbank, `beforeAll` läuft nach einem Fehlschlag
 * erneut): zwei Stellen (LLH-1040: „Ausgabe Turnhalle Nord“ aktiv, „Zuführung Deich“ geplant),
 * am Mittagessen die Art „warm“, vegetarische Kost im Bedarf, die Turnhalle als zweite Stelle mit
 * einer Ausgabe samt Sonderkost und eine zurückgenommene Ausgabe (so steht es in Unterdeckung mit
 * dem Ist je Stelle), dazu „Getränke“ laufend und gedeckt, einsatzweit, und „Abendessen“
 * anstehend und offen. Den Einheiten des Demo-Einsatzes ohne Eintreffen trägt sie eines nach
 * (LLH-1055), damit sie unter „Ohne Ausgabe“ stehen statt unter „ohne Eintreffen“. Den
 * Verpflegungsplan (LLH-1058) bringen die Demo-Daten nicht mit: die Spec legt vier Mahlzeiten an,
 * je Name, wo sie fehlen; das Bild zeigt übermorgen, damit kein Zeitfenster von heute als „schon
 * angelegt“ hineinragt, gleich zu welcher Stunde der Lauf fährt. Gezählt wird nie gegen eine
 * Gesamtzahl: die Prüfungen nennen Zeitfenster und Stellen beim Namen, das Ist an der Feldküche
 * liest die Spec aus der API. Das Zählbild steht zuletzt: seine Sammlung bucht sich nach der Ruhe
 * womöglich und änderte sonst die Zahlen der übrigen Bilder.
 */

const KAPITEL = 'verpflegung';

interface Zeitfenster {
  id: number;
}
interface AusgabeErgebnis {
  ausgabe_id: number;
}
interface Stelle {
  id: number;
}
interface Stand {
  zeitfenster: {
    id: number;
    bezeichnung: string;
    verpflegungsart?: string;
    bedarf: { sonderkost: { vegetarisch: number } };
    stelle_ids: number[];
    je_stelle: { stelle_id?: number; ausgegeben: { gesamt: number } }[];
    ausgaben: { verpflegungsstelle_id?: number; zurueckgenommen_at?: string }[];
  }[];
  stellen: { id: number; bezeichnung: string; status: string }[];
  empfaenger: { einheiten: { id: number; eintreffen_at?: string | null }[] };
}

/** Stelle und Zeitfenster des Demo-Einsatzes (`crates/lifeline-fachmodule/src/demo/szenario.rs`, LLH-2316). */
const FELDKUECHE = 'Feldküche Gesamtschule';
const MITTAG = 'Mittagessen';
/** Untereinheit des Demo-Einsatzes (`crates/lifeline-fachmodule/src/demo/szenario.rs`, `EINHEITEN_VORLAGEN`). */
const STAFFEL = 'Rettungsstaffel';
const TURNHALLE = 'Ausgabe Turnhalle Nord';
const DEICH = 'Zuführung Deich';

async function stand(quelle: Page | APIRequestContext, einsatz: number): Promise<Stand> {
  const api = 'goto' in quelle ? quelle.request : quelle;
  const antwort = await api.get(`/api/incidents/${einsatz}/catering`);
  expect(antwort.ok(), `Verpflegung: ${antwort.status()}`).toBe(true);
  return (await antwort.json()) as Stand;
}

/** Was am Mittagessen bisher an der Feldküche ausgegeben ist, laut Server. */
async function istAnFeldkueche(page: Page, einsatz: number): Promise<number> {
  const s = await stand(page, einsatz);
  const stelle = s.stellen.find((x) => x.bezeichnung === FELDKUECHE)!;
  const mittag = s.zeitfenster.find((z) => z.bezeichnung === MITTAG)!;
  return mittag.je_stelle.find((j) => j.stelle_id === stelle.id)?.ausgegeben.gesamt ?? 0;
}

/** Drahtformat des Servers: UTC ohne Zonenkennung. */
function draht(zeit: Date): string {
  return zeit.toISOString().slice(0, 19).replace('T', ' ');
}

function um(basis: Date, minuten: number): string {
  return draht(new Date(basis.getTime() + minuten * 60_000));
}

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    try {
      const demo = await demoEinsatz(api);
      const basis = `/api/incidents/${demo.id}/catering`;
      const jetzt = new Date();
      const vorher = await stand(api, demo.id);

      // Eintreffen der Demo-Einheiten (LLH-1055), nur wo es fehlt.
      for (const e of vorher.empfaenger.einheiten.filter((x) => !x.eintreffen_at)) {
        await fuelle(api, 'post', `/api/incidents/${demo.id}/units/${e.id}/timeline`, {
          art: 'eintreffen',
          zeitpunkt_at: eintreffenVor(jetzt, 120).toISOString(),
        });
      }

      /** Die Stelle dieses Namens; fehlt sie, wird sie angelegt (und bei Bedarf aktiv). */
      const stelle = async (
        bezeichnung: string,
        art: string,
        standort: string,
        aktiv: boolean,
      ): Promise<number> => {
        const da = vorher.stellen.find((x) => x.bezeichnung === bezeichnung);
        const id =
          da?.id ??
          (
            await fuelle<Stelle>(api, 'post', `${basis}/positions`, {
              bezeichnung,
              art,
              standort,
            })
          ).id;
        if (aktiv && da?.status !== 'aktiv')
          await fuelle(api, 'post', `${basis}/positions/${id}/status`, { status: 'aktiv' });
        return id;
      };
      const feldkueche = await stelle(FELDKUECHE, 'feldkueche', 'Gesamtschule, Schulhof', true);
      const turnhalle = await stelle(TURNHALLE, 'ausgabestelle', 'Turnhalle Nord', true);
      await stelle(DEICH, 'zufuehrung', 'Deichweg, Höhe Schöpfwerk', false);

      /** Das Zeitfenster dieses Namens; fehlt es, wird es angelegt. */
      const zeitfenster = async (bezeichnung: string, anlegen: object): Promise<number> =>
        vorher.zeitfenster.find((z) => z.bezeichnung === bezeichnung)?.id ??
        (
          await fuelle<Zeitfenster>(api, 'post', `${basis}/time-slots`, {
            bezeichnung,
            ...anlegen,
          })
        ).id;

      const getraenke = await zeitfenster('Getränke', {
        von_at: um(jetzt, -90),
        bis_at: um(jetzt, 90),
        bedarf_kraefte: 20,
        bedarf_betreute: 0,
      });
      const ohneAusgabe = (id: number) =>
        !vorher.zeitfenster.find((z) => z.id === id)?.ausgaben.some((a) => !a.zurueckgenommen_at);
      if (ohneAusgabe(getraenke)) {
        await fuelle(api, 'post', `${basis}/time-slots/${getraenke}/distributions`, {
          menge: 20,
          ort: 'Einsatzleitung, Feuerwehrhaus',
          zeitpunkt_at: um(jetzt, -80),
        });
      }

      // Das laufende Mittagessen der Lage, ergänzt je Feld.
      const mittag = await zeitfenster(MITTAG, {
        von_at: um(jetzt, -30),
        bis_at: um(jetzt, 90),
        bedarf_kraefte: 26,
        bedarf_betreute: 55,
      });
      const mittagStand = vorher.zeitfenster.find((z) => z.id === mittag);
      const stellen = mittagStand?.stelle_ids ?? [];
      const aenderung: Record<string, unknown> = {};
      if (!stellen.includes(feldkueche) || !stellen.includes(turnhalle))
        aenderung.stelle_ids = [...new Set([...stellen, feldkueche, turnhalle])];
      if (!mittagStand?.verpflegungsart) aenderung.verpflegungsart = 'warm';
      if (!mittagStand?.bedarf.sonderkost.vegetarisch) aenderung.sonderkost = { vegetarisch: 14 };
      if (Object.keys(aenderung).length > 0)
        await fuelle(api, 'patch', `${basis}/time-slots/${mittag}`, aenderung);
      const ausgaben = mittagStand?.ausgaben ?? [];
      if (!ausgaben.some((a) => !a.zurueckgenommen_at && a.verpflegungsstelle_id === feldkueche)) {
        await fuelle(api, 'post', `${basis}/time-slots/${mittag}/distributions`, {
          menge: 30,
          verpflegungsstelle_id: feldkueche,
          zeitpunkt_at: um(jetzt, -25),
        });
      }
      if (!ausgaben.some((a) => !a.zurueckgenommen_at && a.verpflegungsstelle_id === turnhalle)) {
        await fuelle(api, 'post', `${basis}/time-slots/${mittag}/distributions`, {
          menge: 40,
          verpflegungsstelle_id: turnhalle,
          zeitpunkt_at: um(jetzt, -20),
          sonderkost: { vegetarisch: 10 },
        });
      }
      if (!ausgaben.some((a) => a.zurueckgenommen_at)) {
        const falsch = await fuelle<AusgabeErgebnis>(
          api,
          'post',
          `${basis}/time-slots/${mittag}/distributions`,
          { menge: 5, verpflegungsstelle_id: turnhalle, zeitpunkt_at: um(jetzt, -15) },
        );
        await fuelle(api, 'post', `${basis}/distributions/${falsch.ausgabe_id}/undo`);
      }

      await zeitfenster('Abendessen', {
        von_at: um(jetzt, 300),
        bis_at: um(jetzt, 360),
        bedarf_kraefte: 26,
        bedarf_betreute: 55,
      });

      const plan = (await (await api.get('/api/catering-templates')).json()) as {
        bezeichnung: string;
      }[];
      for (const [bezeichnung, beginn, ende, verpflegungsart] of [
        ['Frühstück', '0630', '0800', 'kalt'],
        ['Mittag', '1200', '1330', 'warm'],
        ['Abendessen', '1800', '1930', 'warm'],
        ['Nachtverpflegung', '2300', '0100', 'kalt'],
      ]) {
        if (plan.some((v) => v.bezeichnung === bezeichnung)) continue;
        await fuelle(api, 'post', '/api/catering-templates', {
          bezeichnung,
          beginn,
          ende,
          verpflegungsart,
        });
      }
    } finally {
      await api.dispose();
    }
  });

  test('Laufende und anstehende Zeitfenster', async ({ page }) => {
    // Höher als der Fükw: mit dem Ist je Stelle passt „Abendessen“ sonst nicht mehr ins Bild
    // (die Liste scrollt im Inhalt, das Elementbild schneidet dort ab).
    await page.setViewportSize({ width: 1440, height: 1200 });
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/verpflegung`);
    const liste = page.getByRole('region', { name: 'Laufende und anstehende Zeitfenster' });
    for (const name of ['Getränke', MITTAG, 'Abendessen']) {
      await expect(
        liste.getByRole('article', { name: new RegExp(`^Zeitfenster ${name}`) }),
      ).toBeVisible();
    }
    const mittag = liste.getByRole('article', { name: new RegExp(`^Zeitfenster ${MITTAG}`) });
    // Die Buchungen liegen eingeklappt (LLH-2419 V1); der Klappkopf nennt die Rücknahme.
    await expect(mittag.getByText(/^Ausgaben · \d+ gebucht · 1 zurückgenommen/)).toBeVisible();
    const jeStelle = mittag.locator('[data-lfh="je-stelle-text"]');
    await expect(jeStelle.filter({ hasText: FELDKUECHE })).toBeVisible();
    await expect(jeStelle.filter({ hasText: TURNHALLE })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(liste, KAPITEL, 'zeitfenster');
  });

  test('Dialog „Zeitfenster anlegen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/verpflegung`);
    await page.getByRole('button', { name: 'Zeitfenster anlegen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Zeitfenster anlegen' });
    await dialog.getByLabel('Bezeichnung').fill('Nachtverpflegung');
    await expect(
      dialog.getByText('Vorschlag: Personal im Einsatz', { exact: false }),
    ).toBeVisible();
    await dialog.getByLabel('Bezeichnung').blur();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'zeitfenster-anlegen');
  });

  test('Dialog „Ausgabe nachtragen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/verpflegung`);
    await page
      .getByRole('button', { name: new RegExp(`^Aktionen zu Zeitfenster ${MITTAG}`) })
      .click();
    await page.getByRole('menuitem', { name: 'Ausgabe nachtragen' }).click();
    const dialog = page.getByRole('dialog', { name: `Ausgabe nachtragen: ${MITTAG}` });
    await dialog.getByLabel('Menge (EP)').fill('10');
    // Per Tastatur (LLH-2002): unter angehaltener Uhr blenden Dialog und Liste verspätet ein und
    // nehmen dabei keine Klicks an (`waehlePerTastatur` in `e2e/auswahl-kern.ts`).
    await waehlePerTastatur(dialog.getByRole('combobox', { name: 'Stelle' }), TURNHALLE);
    await expect(dialog.getByLabel('Zuführungsziel')).toHaveCount(0);
    // Empfänger (LLH-1055): die eingetragene Menge bleibt, die Stärke belegt nur eine leere vor.
    await waehlePerTastatur(dialog.getByRole('combobox', { name: 'Empfänger' }), STAFFEL, {
      beginntMit: true,
    });
    await expect(dialog.getByLabel('Menge (EP)')).toHaveValue('10');
    await dialog.getByLabel('Menge (EP)').focus();
    await dialog.getByLabel('Menge (EP)').blur();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'ausgabe-nachtragen');
  });

  test('Ansicht „Stellen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/verpflegung`);
    const ist = await istAnFeldkueche(page, demo.id);
    await page.getByRole('radio', { name: /^Stellen \(\d+\)$/ }).click();
    const stellen = page.getByRole('region', { name: 'Verpflegungsstellen' });
    const stelle = (name: string) =>
      stellen.locator('[data-lfh="verpflegungsstelle"]').filter({ hasText: name });
    for (const name of [TURNHALLE, DEICH]) await expect(stelle(name)).toBeVisible();
    await expect(stelle(FELDKUECHE).getByText(`${ist} EP ausgegeben`)).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(stellen, KAPITEL, 'stellen');
  });

  test('Tag aus Vorlage anlegen', async ({ page }) => {
    // Höher als der Fükw: vier Fenster mit je zwei Bedarfsfeldern.
    await page.setViewportSize({ width: 1440, height: 1400 });
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const jetzt = await uhrAnhalten(page);
    const uebermorgen = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(
      new Date(jetzt.getTime() + 2 * 86_400_000),
    );
    await page.goto(`/einsaetze/${demo.id}/verpflegung/aus-vorlage?tag=${uebermorgen}`);
    const seite = page.locator('[data-lfh="tag-aus-vorlage"]');
    for (const name of ['Frühstück', 'Mittag', 'Abendessen', 'Nachtverpflegung']) {
      await expect(seite.getByRole('region', { name, exact: true })).toBeVisible();
    }
    await expect(
      seite.getByText('Vorschlag: Personal im Einsatz', { exact: false }).first(),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    // Die Hülle setzt den Fokus in die erste Wahl; das Bild zeigt die Ruhe.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(seite, KAPITEL, 'tag-aus-vorlage');
  });

  test('Portionen an der Ausgabe zählen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/verpflegung`);
    // Ein Sprung je Karte (LLH-2419 V1); die Stelle wählt die Ausgabeansicht.
    const ist = await istAnFeldkueche(page, demo.id);
    await page.getByRole('link', { name: new RegExp(`^Ausgabe öffnen zu ${MITTAG}`) }).click();
    await expect(page.getByRole('heading', { level: 1, name: MITTAG })).toBeVisible();
    // Das nachgetragene Eintreffen (vor 120 min, `beforeAll`) macht die Einheiten ohne Rückmeldung
    // „Rückmeldung überfällig“ (LLH-2512); das Eingangsband läge im Bild der ganzen Seite über den
    // Buchungen. Ausgeblendet wird vor dem Zählen, denn die Sammlung bucht sich nach der Ruhe.
    const band = page.locator('[data-lfh="eingangsband"]');
    await expect(band.getByText('Rückmeldung überfällig').first()).toBeVisible();
    await band.getByRole('button', { name: 'Ausblenden, ohne zu quittieren' }).click();
    await expect(band).toHaveCount(0);
    await waehlePerTastatur(page.getByRole('combobox', { name: 'Stelle' }), FELDKUECHE);
    await expect(page.locator('[data-lfh="ausgabe-stelle-ist"]')).toHaveText(
      `an der Stelle ${ist} EP`,
    );
    // Die Rettungsstaffel holt ab: Wahl oben (Gruppe „ohne Ausgabe“), ihre Stärke mit einem Tipp.
    await waehlePerTastatur(page.getByRole('combobox', { name: 'Empfänger' }), STAFFEL, {
      beginntMit: true,
    });
    await page
      .getByRole('button', { name: new RegExp(`^Stärke zählen: \\d+ EP an ${STAFFEL}$`) })
      .click();
    await page.getByRole('button', { name: /^vegetarisch/ }).click();
    await expect(page.locator('[data-lfh="sammlung-menge"]')).toBeVisible();
    // Die ganze Seite: Kopf oben, Zähltasten am unteren Rand; das Element allein ist ein Fenster
    // hoch und läge zum Teil unter der Kopfleiste.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'ausgabe-zaehlen');
  });
});
