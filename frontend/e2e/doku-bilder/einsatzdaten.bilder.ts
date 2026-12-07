import type { APIRequestContext, Page } from '@playwright/test';
import {
  kachelnBeantworten,
  kartenConfigBeantworten,
  vektorStilBeantworten,
} from '../kartenFixture';
import {
  apiAlsAdmin,
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuehrungsstelleOrtFuellen,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Einsatzdaten und Führungsstelle“ (`docs/anwender/kapitel/einsatzdaten.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep einsatzdaten`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   einsatzdaten.png          frontend/src/pages/EinsatzdatenPage.tsx, frontend/src/anzeige/Kartenausschnitt.tsx
 *   einsatzort.png            frontend/src/pages/EinsatzdatenPage.tsx (EinsatzortPaneel), frontend/src/anzeige/Ortsfeld.tsx
 *   fuehrungsstelle.png       frontend/src/pages/EinsatzdatenPage.tsx (FuehrungsstellePaneel)
 *
 * Den Dialog „Führungsstelle für …“ eines Mitglieds zeigt seit LFH-1170 das Kapitel „Rechte im
 * Einsatz“ (`rechte-im-einsatz.bilder.ts`): der Zugriff liegt in den Einstellungen.
 *
 * Füllung (D3): der Demo-Einsatz trägt Bezeichnung, Stichwort, Art, Alarmzeit und den Einsatzort
 * samt Koordinate (LLH-2316, „Mühlbachweg“); das Bild zeigt diesen Ort. Die Erstmeldung
 * (meldende Stelle, Sachverhalt, Betroffene) und die eigene Führungsstelle samt Bezeichnung,
 * Standort (LFH-1181), Einsatzleiter (LFH-1199) und zwei einsatzlokalen Sprechgruppen kommen über
 * die API, je Feld nur, wenn es noch fehlt (ein Lauf aller Kapitel teilt eine Datenbank). Die
 * Treffer der Ortssuche liegen am Mühlbachweg der Lage. Kartengrundlage und
 * Ortssuche ohne Netz: Kacheln aus `e2e/kartenFixture.ts`, die Treffer der Ortssuche per
 * `page.route`. Einen Ortsnamen der Koordinate gibt es nicht: der Geocoder zeigt im Bildlauf auf
 * Loopback (`e2e/geocoder-kern.ts`, LLH-2063).
 */

const KAPITEL = 'einsatzdaten';
const STIL_PFAD = '/api/map/proxy/9/style.json';
const KACHEL_PRAEFIX = '/api/map/proxy/9/tile/';

/** Kartengrundlage des Kartenausschnitts aus der Fixture (docs/anwender/AGENTS.md, „Bilder“). */
async function kartengrundlage(page: Page) {
  await kartenConfigBeantworten(page, {
    online_styles: [{ name: 'Kachel-Fixture', typ: 'vektor', url: STIL_PFAD }],
  });
  await vektorStilBeantworten(page, STIL_PFAD, {
    id: 'fixture',
    kachelVorlage: `${KACHEL_PRAEFIX}{z}/{x}/{y}.pbf`,
    layer: 'strassen',
  });
  await kachelnBeantworten(page, KACHEL_PRAEFIX, 'strassen');
}

/** Treffer der Ortssuche, ohne Geocoder. */
async function ortssuche(page: Page) {
  await page.route(/\/api\/incidents\/\d+\/place-search\?/, (route) =>
    route.fulfill({
      json: {
        zustand: 'ok',
        treffer: [
          {
            lat: 50.9542,
            lon: 10.2458,
            name: 'Mühlbachweg 12, Unterstadt, Musterstadt, Landkreis Muster, 99999, Deutschland',
            kurz: 'Mühlbachweg 12, 99999 Musterstadt',
          },
          {
            lat: 50.954,
            lon: 10.246,
            name: 'Mühlbachweg, Unterstadt, Musterstadt, Landkreis Muster, 99999, Deutschland',
            kurz: 'Mühlbachweg, 99999 Musterstadt',
          },
        ],
      },
    }),
  );
}

interface Sprechgruppe {
  id: number;
  bezeichnung: string;
  betriebsart: 'TMO' | 'DMO';
}

/** Einsatzlokale Sprechgruppe, angelegt nur, wenn es sie im Einsatz noch nicht gibt. */
async function sprechgruppe(
  api: APIRequestContext,
  einsatzId: number,
  bezeichnung: string,
  betriebsart: 'TMO' | 'DMO',
): Promise<Sprechgruppe> {
  const liste = await api.get(`/api/incidents/${einsatzId}/talk-groups`);
  expect(liste.ok(), `Sprechgruppen: ${liste.status()}`).toBe(true);
  const vorhanden = ((await liste.json()) as Sprechgruppe[]).find(
    (s) => s.bezeichnung === bezeichnung,
  );
  return (
    vorhanden ??
    fuelle<Sprechgruppe>(api, 'post', `/api/incidents/${einsatzId}/talk-groups`, {
      bezeichnung,
      betriebsart,
    })
  );
}

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    const demo = await demoEinsatz(api);
    const id = demo.id;
    // Je Feld nur, was fehlt: den Einsatzort bringt die Lage selbst mit (LLH-2316).
    const einsatz = (await (await api.get(`/api/incidents/${id}`)).json()) as {
      einsatzort?: string | null;
      meldende_stelle?: string | null;
      sachverhalt?: string | null;
      anzahl_betroffene_initial?: number | null;
    };
    const fehlt: Record<string, unknown> = {};
    if (!einsatz.einsatzort) {
      fehlt.einsatzort = 'Mühlbachweg, 99999 Musterstadt';
      fehlt.einsatzort_lat = 50.954;
      fehlt.einsatzort_lon = 10.246;
    }
    if (!einsatz.meldende_stelle) fehlt.meldende_stelle = 'Integrierte Leitstelle Musterstadt';
    if (!einsatz.sachverhalt) {
      fehlt.sachverhalt =
        'Starkregen seit dem Morgen, Mühlbach in der Unterstadt über die Ufer getreten. Keller ' +
        'und Straßen überflutet, Evakuierung einzelner Straßenzüge.';
    }
    if (einsatz.anzahl_betroffene_initial == null) fehlt.anzahl_betroffene_initial = 40;
    if (Object.keys(fehlt).length > 0) {
      await fuelle(api, 'patch', `/api/incidents/${id}`, fehlt);
    }
    const sg1 = await sprechgruppe(api, id, 'TMO 311_F_EL', 'TMO');
    const sg2 = await sprechgruppe(api, id, 'DMO 505', 'DMO');
    const fs = await (await api.get(`/api/incidents/${id}/command-post`)).json();
    if (!fs.rufname) {
      const fahrzeuge = (await (await api.get(`/api/incidents/${id}/vehicles`)).json()) as {
        id: number;
        funkrufname: string;
      }[];
      const elw = fahrzeuge.find((f) => f.funkrufname === 'Musterstadt 11-1') ?? fahrzeuge[0];
      await fuelle(api, 'patch', `/api/incidents/${id}/command-post`, {
        rufname: 'Florian Musterstadt 11-1',
        verbindungen: [{ mittel: 'festnetz', wert: '0561 123 4567' }],
        sprechgruppe_ids: [sg1.id, sg2.id],
        fahrzeug_ids: elw ? [elw.id] : [],
      });
    }
    await fuehrungsstelleOrtFuellen(api, id);
    await api.dispose();
  });

  test('Einsatzdaten mit Kennungen, Kopfleiste und Paneelen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await kartengrundlage(page);
    // Die Ort-Vorschau trägt keinen Ortsnamen: der Geocoder zeigt im Bildlauf auf Loopback
    // (`e2e/geocoder-kern.ts`, LLH-2063), die Peilung rechnet der Server selbst.
    const ortVorschau = page.waitForResponse((r) => r.url().includes('/place-preview'));
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten`);
    await expect(page.getByRole('region', { name: 'Erstmeldung' })).toBeVisible();
    await ortVorschau;
    await expect(page.getByText('Integrierte Leitstelle Musterstadt')).toBeVisible();
    await expect(page.getByText('Ort wird ermittelt …')).toHaveCount(0);
    await fotografiere(page, KAPITEL, 'einsatzdaten');
  });

  test('Paneel „Einsatzort“ mit Treffern der Ortssuche', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await kartengrundlage(page);
    await ortssuche(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten`);
    const paneel = page.getByRole('region', { name: 'Einsatzort' });
    await expect(paneel.getByRole('img', { name: 'Karte: Einsatzort' })).toBeVisible();
    await paneel.getByRole('button', { name: 'Adresse bearbeiten' }).click();
    const feld = paneel.getByRole('textbox', { name: 'Adresse' });
    await feld.fill('Mühlbachweg');
    await feld.press('Enter');
    await expect(paneel.getByRole('list', { name: 'Treffer' })).toBeVisible();
    await fotografiere(paneel, KAPITEL, 'einsatzort');
  });

  test('Paneel „Eigene Führungsstelle“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten`);
    const paneel = page.getByRole('region', { name: 'Eigene Führungsstelle' });
    await expect(paneel.getByText('Florian Musterstadt 11-1')).toBeVisible();
    await expect(paneel.getByText('ELW 2 Musterstadt')).toBeVisible();
    await expect(paneel.getByText('Max Mustermann')).toBeVisible();
    await expect(paneel.getByText('Musterstadt 11-1', { exact: false }).last()).toBeVisible();
    await fotografiere(paneel, KAPITEL, 'fuehrungsstelle');
  });
});
