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
 * Bilder des Kapitels „Bereitstellungsraum“ (`docs/anwender/kapitel/geraet-bereitstellungsraum.md`):
 * ein Tablet am Bereitstellungsraum, Kontext Tablet, eigener Browserkontext wie in
 * `e2e/geraet-kopplung.spec.ts`. Der Demo-Raum ist schon in Betrieb; damit „In Betrieb nehmen“
 * nachgeklickt werden kann, legt die Spec als Einsatzleitung einen geplanten Raum an (D3). Die Uhr
 * steht vor dem Einbuchen der Kräfte, raum.png zeigt deshalb „· 0 min“ (LLH-1095). Zwei Einheiten
 * des Demo-Einsatzes und eine unangemeldete Kraft kommen über „Eintreffen buchen“ (LLH-1075).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep geraet-bereitstellungsraum`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   geplant.png   frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx (Gerätezweig),
 *                 frontend/src/pages/bereitstellungsraum/BrVerlauf.tsx (zugeklappt)
 *   raum.png      frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx,
 *                 frontend/src/pages/bereitstellungsraum/brBelegungKern.ts,
 *                 frontend/src/pages/bereitstellungsraum/BrVerlauf.tsx (zugeklappt),
 *                 frontend/src/pages/bereitstellungsraum/KraefteOhneBrSidebar.tsx,
 *                 frontend/src/kraefte/NichtUebernommenMarke.tsx
 *   abgerufen.png frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx (Abschnitt
 *                 „Abgerufen“, Gerätezweig), frontend/src/pages/bereitstellungsraum/abrufKern.ts
 *   unangemeldet.png frontend/src/pages/bereitstellungsraum/EintreffenDialog.tsx (Schritt 2,
 *                 Gerät vollflächig), frontend/src/kraefte/AdhocFahrzeugFelder.tsx,
 *                 frontend/src/components/Erfassung.tsx
 *   melden.png    frontend/src/geraet/GeraetMeldungenPage.tsx, frontend/src/geraet/GeraetMeldungen.tsx
 *   material.png  frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx (Sektion „Material“,
 *                 Gerätezweig mit „Weitergeben“), frontend/src/kraefte/MaterialAmOrt.tsx
 *   material-weitergeben.png frontend/src/geraet/material/MaterialWeitergebenSeite.tsx,
 *                 frontend/src/geraet/material/weitergebenKern.ts
 *   material-reiter.png frontend/src/geraet/material/GeraetMaterialPage.tsx (Reiter „Material“,
 *                 LLH-2555), frontend/src/geraet/GeraeteLayout.tsx (Navigation)
 *
 * Demo-Lücke (LLH-1252): im Demo-Einsatz liegt kein Material an einem Bereitstellungsraum. Der
 * letzte Test legt als Einsatzleitung zwei Posten an den Raum, einen davon defekt, und gibt von den
 * Feldbetten einen Teil aus; die Bilder davor zeigen den Raum ohne Material.
 */

const KAPITEL = 'geraet-bereitstellungsraum';
const RAUM = 'Sportplatz Süd';
const UNANGEMELDET = 'Florian Nachbarort 1/46-1';

/** Ein geplanter Bereitstellungsraum, einmal je Lauf. */
async function geplanterRaum(page: Page, einsatz: number): Promise<number> {
  const pfad = `/api/incidents/${einsatz}/staging-areas`;
  const liste = (await (await page.request.get(pfad)).json()) as {
    id: number;
    bezeichnung: string;
  }[];
  const da = liste.find((b) => b.bezeichnung === RAUM);
  if (da) return da.id;
  const neu = await fuelle<{ id: number }>(page, 'post', pfad, {
    bezeichnung: RAUM,
    standort: 'Am Sportplatz 2, Zufahrt über Tor 3',
  });
  return neu.id;
}

/** Koppelt ein Tablet an den geplanten Raum, eigener Browserkontext, Uhr angehalten. */
async function raumTablet(page: Page, browser: Browser) {
  await anmelden(page);
  const demo = await demoEinsatz(page);
  const br = await geplanterRaum(page, demo.id);
  const k = await fuelle<{ code: { code: string } }>(
    page,
    'post',
    `/api/incidents/${demo.id}/devices`,
    { ansicht: 'bereitstellungsraum', stelle_id: br, bezeichnung: 'Tablet Einweiser' },
  );
  const kontext = await browser.newContext({ viewport: KONTEXTE.tablet });
  const geraet = await kontext.newPage();
  await uhrAnhalten(geraet);
  await geraet.goto(`/koppeln#${k.code.code}`);
  await geraet.getByRole('button', { name: 'Gerät koppeln' }).click();
  await expect(geraet).toHaveURL(new RegExp(`/geraet/${demo.id}/br/${br}$`));
  const nav = geraet.getByRole('navigation', { name: 'Gerätenavigation' });
  await expect(nav.getByRole('link')).toHaveText(['Raum', 'Material', 'Melden']);
  return { kontext, geraet, nav, einsatzId: demo.id, brId: br };
}

test.describe(KAPITEL, () => {
  test('Raum in Betrieb nehmen und Kräfte anmelden', async ({ page, browser }) => {
    const { kontext, geraet, einsatzId, brId } = await raumTablet(page, browser);
    try {
      await expect(geraet.getByRole('heading', { level: 1, name: RAUM })).toBeVisible();
      const inBetrieb = geraet.getByRole('button', { name: 'In Betrieb nehmen' });
      await expect(inBetrieb).toBeVisible();
      // Im Zustand „geplant“ nimmt der Raum noch keine Kräfte an.
      await expect(geraet.getByRole('button', { name: / zuweisen$/ })).toHaveCount(0);
      // Das Gerät storniert und löst nicht auf.
      await expect(geraet.getByRole('button', { name: 'Stornieren' })).toHaveCount(0);
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'geplant');
      await inBetrieb.click();
      await expect(inBetrieb).toHaveCount(0);
      await expect(geraet.getByRole('button', { name: 'Auflösen' })).toHaveCount(0);

      // Zwei Einheiten über „Eintreffen buchen“ einbuchen (LLH-1075), je ein Tipp.
      const belegung = geraet.getByTestId('br-belegung');
      const eintreffen = geraet.getByRole('button', { name: 'Eintreffen buchen' });
      const dialog = geraet.getByRole('dialog', { name: 'Eintreffen buchen' });
      for (let i = 0; i < 2; i++) {
        await eintreffen.click();
        const treffer = dialog.getByRole('button', { name: /^Eintreffen / }).first();
        await expect(treffer).toBeVisible();
        const name = ((await treffer.getAttribute('aria-label')) ?? '').replace(/^Eintreffen /, '');
        await treffer.click();
        await expect(belegung.getByText(name, { exact: true }).first()).toBeVisible();
        // Die Rückmeldung „… gebucht“ schließt bei angehaltener Uhr nicht und läge über dem Kopf.
        await geraet.reload();
      }

      // Eine unangemeldete Kraft: Schritt 2 des Dialogs.
      await eintreffen.click();
      await dialog.getByRole('searchbox', { name: 'Suche' }).fill(UNANGEMELDET);
      await dialog.getByRole('button', { name: 'Nicht in der Liste' }).click();
      await dialog.getByRole('textbox', { name: 'Trägerorganisation' }).fill('FF Nachbarort');
      await dialog.getByRole('textbox', { name: 'Fahrzeugtyp' }).fill('HLF 20');
      await dialog.getByRole('spinbutton', { name: 'Führer', exact: true }).fill('0');
      await dialog.getByRole('spinbutton', { name: 'Unterführer' }).fill('1');
      await dialog.getByRole('spinbutton', { name: 'Mannschaft' }).fill('8');
      await dialog.getByRole('spinbutton', { name: 'Mannschaft' }).blur();
      await geraet.mouse.move(0, 0);
      // Erst aufnehmen, wenn der Dialog steht: bei angehaltener Uhr hing die Einblendung einmal im
      // Startzustand (Maßstab 0,2), das helle Bild war 257 × 161 px groß (LLH-1401).
      await expect
        .poll(async () => (await dialog.boundingBox())?.width ?? 0)
        .toBe(KONTEXTE.tablet.width);
      await fotografiere(dialog, KAPITEL, 'unangemeldet');
      await dialog.getByRole('button', { name: 'Unangemeldet buchen' }).click();
      await expect(belegung.getByText(UNANGEMELDET, { exact: true }).first()).toBeVisible();
      await expect(belegung.getByText('nicht übernommen')).toBeVisible();

      await geraet.reload();
      const weitere = belegung.getByRole('button', { name: /^Weitere Aktionen zu / });
      await expect(weitere).toHaveCount(3);
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'raum');

      // Die Einsatzleitung ruft eine der Kräfte ab (LLH-1085); das Tablet zeigt sie unter
      // „Abgerufen“ mit „Ausrücken buchen“.
      const raum = (await (
        await page.request.get(`/api/incidents/${einsatzId}/staging-areas/${brId}`)
      ).json()) as { einheiten: { id: number; name: string }[] };
      const kraft = raum.einheiten.find((x) => x.name !== UNANGEMELDET);
      expect(kraft, 'eine eingebuchte Einheit').toBeDefined();
      const abschnitte = (await (
        await page.request.get(`/api/incidents/${einsatzId}/sectors`)
      ).json()) as { id: number; name: string }[];
      const ziel = abschnitte.find((a) => a.name === 'Sanitätsdienst');
      expect(ziel, 'Abschnitt „Sanitätsdienst“').toBeDefined();
      await fuelle(page, 'post', `/api/incidents/${einsatzId}/staging-areas/${brId}/dispatch`, {
        objekt_typ: 'einheit',
        objekt_id: kraft!.id,
        abschnitt_id: ziel!.id,
        auftrag_text: 'Verletztenablage Nord übernehmen',
      });
      const abgerufen = geraet.getByTestId('br-abgerufen');
      const ausruecken = abgerufen.getByRole('button', {
        name: `Ausrücken buchen für ${kraft!.name}`,
      });
      await expect(ausruecken).toBeVisible();
      await expect(weitere).toHaveCount(2);
      await geraet.mouse.move(0, 0);
      await fotografiere(abgerufen, KAPITEL, 'abgerufen');

      // Nachgeklickt: „Ausrücken buchen“ trägt die abgerufene Kraft aus, „Austragen“ im
      // Aktionsmenü eine andere.
      await ausruecken.click();
      await expect(abgerufen.getByText('Keine Kraft abgerufen')).toBeVisible();
      await expect(weitere).toHaveCount(2);
      await weitere.first().click();
      await geraet.getByRole('menuitem', { name: 'Austragen' }).click();
      await expect(weitere).toHaveCount(1);
    } finally {
      await kontext.close();
    }
  });

  test('Meldung an die Einsatzleitung', async ({ page, browser }) => {
    const { kontext, geraet, nav } = await raumTablet(page, browser);
    try {
      await nav.getByRole('link', { name: 'Melden' }).click();
      await expect(geraet.getByRole('heading', { level: 1, name: 'Melden' })).toBeVisible();
      await geraet.getByLabel('Inhalt').fill('Zufahrt Tor 3 blockiert, Anfahrt nur über Tor 1');
      await geraet.getByRole('radio', { name: 'dringend' }).click();
      await geraet.getByLabel('Inhalt').focus();
      await geraet.getByLabel('Inhalt').blur();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'melden');
      await geraet.getByRole('button', { name: 'Erfassen', exact: true }).click();
      await expect(geraet.getByText(/Meldung #\d+ gesendet/)).toBeVisible();
      await expect(geraet.getByText('Zufahrt Tor 3 blockiert', { exact: false })).toBeVisible();
    } finally {
      await kontext.close();
    }
  });

  test('Material des Raums ansehen', async ({ page, browser }) => {
    const { kontext, geraet, einsatzId, brId } = await raumTablet(page, browser);
    try {
      const basis = `/api/incidents/${einsatzId}/material`;
      const betten = await fuelle<{ id: number }>(page, 'post', basis, {
        adhoc: { bezeichnung: 'Feldbetten' },
        menge: 20,
        art: 'verbrauchsgut',
        br_id: brId,
      });
      await fuelle(page, 'patch', `${basis}/${betten.id}`, { ausgegeben: 5 });
      const strahler = await fuelle<{ id: number }>(page, 'post', basis, {
        adhoc: { bezeichnung: 'Flutlichtstrahler' },
        br_id: brId,
      });
      await fuelle(page, 'patch', `${basis}/${strahler.id}`, { status: 'defekt' });
      await geraet.reload();
      const material = geraet.getByTestId('br-material');
      await expect(material.getByText('15 von 20 übrig')).toBeVisible();
      await expect(material.getByText('Flutlichtstrahler')).toBeVisible();
      // Am Gerät nur lesen: kein Zuordnen, kein Lösen, kein Ausgeben (LLH-1252).
      await expect(material.getByRole('combobox')).toHaveCount(0);
      await expect(material.getByRole('button', { name: /lösen|ausgeben/i })).toHaveCount(0);
      await material.scrollIntoViewIfNeeded();
      await geraet.mouse.move(0, 0);
      await fotografiere(material, KAPITEL, 'material');

      // Weitergeben an eine Einheit im Raum (LLH-2537): die Einheiten bucht der erste Test ein.
      await material.getByRole('button', { name: 'Feldbetten weitergeben' }).click();
      await expect(
        geraet.getByRole('heading', { level: 1, name: 'Feldbetten weitergeben' }),
      ).toBeVisible();
      await geraet.getByRole('button', { name: '5', exact: true }).click();
      const ziele = geraet.getByRole('radiogroup', { name: 'Einheit' });
      await ziele.getByRole('radio').first().click();
      await expect(geraet.locator('[data-lfh="weitergeben-danach"]')).toContainText('bei ');
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet.locator('main'), KAPITEL, 'material-weitergeben');
      await geraet.getByRole('button', { name: 'Weitergeben', exact: true }).click();
      await expect(geraet.getByText(/^5 Feldbetten → /)).toBeVisible();
      await expect(material.getByText('10 von 15 übrig')).toBeVisible();
    } finally {
      await kontext.close();
    }
  });

  // Läuft nach „Material des Raums ansehen“: Feldbetten und Flutlichtstrahler liegen schon im Raum.
  test('Material im Reiter entnehmen', async ({ page, browser }) => {
    const { kontext, geraet, nav, einsatzId, brId } = await raumTablet(page, browser);
    try {
      const basis = `/api/incidents/${einsatzId}/material`;
      const liste = (await (await page.request.get(basis)).json()) as {
        bezeichnung: string;
        br_id: number | null;
      }[];
      if (!liste.some((m) => m.bezeichnung === 'Sandsäcke' && m.br_id === brId)) {
        const saecke = await fuelle<{ id: number }>(page, 'post', basis, {
          adhoc: { bezeichnung: 'Sandsäcke', kategorie: 'Hochwasserschutz' },
          menge: 200,
          art: 'verbrauchsgut',
          br_id: brId,
        });
        await fuelle(page, 'post', `${basis}/${saecke.id}/movements`, {
          kind: 'issue',
          quantity: 60,
        });
      }
      await nav.getByRole('link', { name: 'Material' }).click();
      await expect(geraet.getByRole('heading', { level: 1, name: 'Material' })).toBeVisible();
      await expect(geraet.getByRole('button', { name: 'Entnehmen: Sandsäcke' })).toBeVisible();
      await expect(geraet.getByText('140 von 200')).toBeVisible();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'material-reiter');
    } finally {
      await kontext.close();
    }
  });
});
