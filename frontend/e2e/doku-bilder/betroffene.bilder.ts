import type { Page } from '@playwright/test';
import { waehleIn } from '../auswahl-kern';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Betroffene und Sichtung“ (`docs/anwender/kapitel/betroffene.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep betroffene`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   liste.png        frontend/src/pages/PersonenPage.tsx, frontend/src/personen/BetroffenenSeitenleiste.tsx,
 *                    frontend/src/personen/personenSpalten.tsx, frontend/src/personen/ZeilenSichtung.tsx
 *   erfassen.png     frontend/src/personen/PersonErfassungModal.tsx, frontend/src/personen/AufnahmeFelder.tsx
 *   raster.png       frontend/src/personen/Sichtungsboard.tsx, frontend/src/pages/PersonenPage.tsx
 *   kurzeingabe.png  frontend/src/personen/BetroffeneZeile.tsx
 *   verbleib.png     frontend/src/personen/Patientenkopf.tsx, frontend/src/personen/VerbleibErfassung.tsx,
 *                    frontend/src/personen/RettungsmittelFeld.tsx
 *   personendaten.png frontend/src/personen/Personendaten.tsx, frontend/src/components/InlineAngabe.tsx
 *   koerperschema.png frontend/src/personen/Patientenkopf.tsx, frontend/src/personen/PatKennzeichen.tsx,
 *                    frontend/src/personen/koerperschema/Koerperschema.tsx, frontend/src/personen/koerperschema/KoerperFigur.tsx
 *   transport-pzc.png frontend/src/personen/Patientenkopf.tsx, frontend/src/personen/PatientenkopfPaneele.tsx,
 *                    frontend/src/personen/PzcAnzeige.tsx, frontend/src/personen/pzc.ts
 *   anmeldung.png    frontend/src/personen/AnmeldeAnsicht.tsx, frontend/src/personen/anmeldeliste.ts,
 *                    frontend/src/pages/PersonenPage.tsx
 *
 * Daten: die Betroffenen des Demo-Einsatzes reichen; nur für den vollen PAT-Kern füllt die Spec
 * eine eigene Person (Transport, PAT-Nummer, Kontamination, Maßnahmen, Verletzungen) über die API,
 * für den PZC eine weitere mit Geburtsdatum, Sichtung SK I und Transport mit Code, für die
 * Anmeldung drei mit Transport (eine mit Zielklinik, eine ohne Dringlichkeit) und ein Krankenhaus.
 */

const KAPITEL = 'betroffene';

/** Kennung einer Demo-Person über ihren Nachnamen. */
async function personId(page: Page, einsatzId: number, name: string): Promise<number> {
  const antwort = await page.request.get(`/api/incidents/${einsatzId}/persons`);
  expect(antwort.ok(), `Personen des Demo-Einsatzes: ${antwort.status()}`).toBe(true);
  const personen = (await antwort.json()) as { id: number; name: string | null }[];
  const person = personen.find((p) => p.name === name);
  expect(person, `Demo-Person ${name}`).toBeDefined();
  return person!.id;
}

test.describe(KAPITEL, () => {
  test('Liste der Betroffenen mit Seitenleiste', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen`);
    await expect(page.getByRole('cell', { name: 'Mustermann, Erika' })).toBeVisible();
    await expect(
      page.getByRole('complementary', { name: 'Lagebild der Betroffenen' }),
    ).toBeVisible();
    await fotografiere(page, KAPITEL, 'liste');
  });

  test('Sichtungsraster mit einer Bahn je Kategorie', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen?ansicht=raster`);
    await expect(page.getByTestId('board-karte').first()).toBeVisible();
    await fotografiere(page, KAPITEL, 'raster');
  });

  test('Maske „Betroffene erfassen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen`);
    await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Betroffene erfassen' });
    await dialog.getByRole('radio', { name: /^SK II,/ }).click();
    await expect(dialog.getByRole('radio', { name: /^SK II,/ })).toBeChecked();
    await waehleIn(dialog.getByRole('combobox', { name: 'Geschlecht' }), 'männlich');
    await dialog.getByLabel('Geschätztes Alter (Jahre)').fill('45');
    await dialog.getByLabel('Fundort').fill('Mühlbachweg 12, Keller');
    await dialog.getByLabel('Fundort').blur();
    await fotografiere(dialog, KAPITEL, 'erfassen');
  });

  test('Kurzeingabe „/person“ mit erkannten Angaben', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen`);
    const band = page.locator('[data-lfh="erfassungsband"]');
    const feld = band.getByRole('textbox', { name: 'Kurzeingabe Person' });
    await feld.fill('Kowalski, Anna w 34 sk3 @Turnhalle');
    await expect(band.locator('[data-lfh="erkannt"]')).toContainText('UHS Turnhalle');
    await feld.blur();
    await fotografiere(band, KAPITEL, 'kurzeingabe');
  });

  test('Personendaten mit der Zeile „Ohne Angabe“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const id = await personId(page, demo.id, 'Mustermann');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen/${id}`);
    const daten = page.locator('[data-lfh="personendaten"]');
    await expect(daten.getByRole('button', { name: 'Name bearbeiten', exact: true })).toBeVisible();
    await expect(daten.getByRole('button', { name: 'Geburtsdatum eintragen' })).toBeVisible();
    await fotografiere(daten, KAPITEL, 'personendaten');
  });

  test('Patientenkopf mit Paneel „Verbleib erfassen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const id = await personId(page, demo.id, 'Vorlage');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen/${id}`);
    const kopf = page.getByRole('region', { name: 'Patientenkopf' });
    await kopf.getByRole('button', { name: 'Verbleib erfassen' }).click();
    const paneel = page.getByRole('region', { name: 'Verbleib erfassen' });
    await waehleIn(paneel.getByRole('combobox', { name: 'Art' }), 'Transport');
    await paneel.getByLabel('Ziel').fill('Klinikum Musterstadt');
    // Fremdes Rettungsmittel (LLH-1332): getippt, die Marke zeigt „fremdes Rettungsmittel“.
    await paneel.getByRole('combobox', { name: /Rettungsmittel/ }).fill('KTW 1');
    await paneel.getByRole('combobox', { name: /Rettungsmittel/ }).blur();
    await fotografiere(kopf, KAPITEL, 'verbleib');
  });

  test('Patientenkopf mit vollem PAT-Kern und Paneel „Verletzung markieren“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const basis = `/api/incidents/${demo.id}/persons`;
    const person = await fuelle<{ id: number }>(page, 'post', basis, {
      name: 'Quandt',
      vorname: 'Jonas',
      geschlecht: 'maennlich',
      alter_geschaetzt: 52,
      sichtung: 'sk2',
      zustand: 'Verdacht auf Unterarmfraktur links',
    });
    const pfad = `${basis}/${person.id}`;
    await fuelle(page, 'patch', pfad, { pat_nummer: 'A-4711', kontamination: true });
    await fuelle(page, 'post', `${pfad}/transport`, {
      prioritaet: 'dringlich',
      art: 'liegend',
      fachrichtung: 'unfallchirurgie',
    });
    for (const art of ['blutstillung', 'immobilisation']) {
      await fuelle(page, 'post', `${pfad}/interventions`, { art });
    }
    for (const verletzung of [
      { ansicht: 'vorn', region: 'kopf', art: 'wunde_blutung', schwere: 'leicht' },
      { ansicht: 'hinten', region: 'ruecken', art: 'prellung_schwellung' },
    ]) {
      await fuelle(page, 'post', `${pfad}/injuries`, verletzung);
    }
    // Höher als der Fükw, damit der Patientenkopf samt Körperschema ohne Bildlauf ganz steht:
    // sonst setzt Playwright die Aufnahme beim Scrollen zusammen, und die klebende Kopfleiste mit
    // dem Übungsband läge quer im Bild (wie in `gefahren.bilder.ts`).
    await page.setViewportSize({ width: 1440, height: 1400 });
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen/${person.id}`);
    const kopf = page.getByRole('region', { name: 'Patientenkopf' });
    await expect(kopf.locator('[data-lfh="transport"]')).toContainText('dringlich · liegend');
    await kopf.getByRole('button', { name: 'Verletzung markieren' }).click();
    const paneel = page.getByRole('region', { name: 'Verletzung markieren' });
    await paneel.getByRole('button', { name: 'Unterarm links, vorn' }).click();
    await expect(
      paneel.getByRole('group', { name: 'Verletzung an Unterarm links, vorn' }),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(kopf, KAPITEL, 'koerperschema');

    // Nachgeklickt: der zweite Tipp speichert, Sternchen und Liste tragen die Nummer 3.
    await paneel.getByRole('radio', { name: 'Fraktur-Verdacht' }).click();
    await expect(paneel.getByRole('list', { name: 'Verletzungen' })).toContainText(
      'Unterarm links, vorn · Fraktur-Verdacht',
    );
  });

  test('Patientenkopf mit PZC und Paneel „Transport festlegen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const basis = `/api/incidents/${demo.id}/persons`;
    const person = await fuelle<{ id: number }>(page, 'post', basis, {
      name: 'Kaiser',
      vorname: 'Helga',
      geschlecht: 'weiblich',
      geburtsdatum: '1959-03-14',
      sichtung: 'sk1',
      zustand: 'Brustschmerz seit 30 min, kaltschweißig',
    });
    // Die Liste nennt der Body nicht: es gilt die des Einsatzes (Vorgabe, LLH-2549).
    await fuelle(page, 'post', `${basis}/${person.id}/transport`, {
      prioritaet: 'sofort',
      art: 'liegend',
      fachrichtung: 'innere',
      pzc_indikation: '332',
      pzc_dringlichkeit: 1,
      pzc_dringlichkeit_aus_sk: true,
    });
    await page.setViewportSize({ width: 1440, height: 1200 });
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen/${person.id}`);
    const kopf = page.getByRole('region', { name: 'Patientenkopf' });
    await expect(kopf.locator('[data-lfh="pzc-code"]')).toContainText('332');
    await kopf.getByRole('button', { name: 'Transport bearbeiten' }).click();
    const paneel = page.getByRole('region', { name: 'Transport festlegen' });
    await expect(paneel.locator('[data-lfh="pzc-liste"]')).toBeVisible();
    await expect(paneel.locator('[data-lfh="pzc-aus-sichtung"]')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(kopf, KAPITEL, 'transport-pzc');
  });

  test('Ansicht „Anmeldung“ mit Patienten für die Leitstelle', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const stellen = (await (await page.request.get('/api/external-agencies')).json()) as {
      bezeichnung: string;
    }[];
    if (!stellen.some((s) => s.bezeichnung === 'Unfallklinik Süd')) {
      await fuelle(page, 'post', '/api/external-agencies', {
        bezeichnung: 'Unfallklinik Süd',
        art: 'krankenhaus',
        fachrichtungen: ['unfallchirurgie', 'verbrennung'],
        ort: 'Südstadt',
      });
    }
    const basis = `/api/incidents/${demo.id}/persons`;
    const vorhanden = (await (await page.request.get(basis)).json()) as { name: string | null }[];
    const patienten = [
      {
        person: {
          name: 'Lorenz',
          vorname: 'Erika',
          geschlecht: 'weiblich',
          geburtsdatum: '1956-11-03',
          sichtung: 'sk1',
        },
        transport: {
          prioritaet: 'sofort',
          art: 'liegend',
          fachrichtung: 'neuro',
          pzc_indikation: '421',
          pzc_dringlichkeit: 1,
          pzc_dringlichkeit_aus_sk: true,
        },
      },
      {
        person: {
          name: 'Seidel',
          vorname: 'Jonas',
          geschlecht: 'maennlich',
          geburtsdatum: '1988-07-02',
          sichtung: 'sk2',
        },
        transport: {
          prioritaet: 'dringlich',
          art: 'liegend',
          fachrichtung: 'unfallchirurgie',
          pzc_indikation: '271',
          pzc_dringlichkeit: 2,
          zielklinik: 'Unfallklinik Süd',
        },
      },
      {
        person: {
          name: 'Yilmaz',
          vorname: 'Ela',
          geschlecht: 'weiblich',
          geburtsdatum: '2019-05-20',
          sichtung: 'sk3',
        },
        transport: { prioritaet: 'normal', art: 'sitzend', pzc_indikation: '311' },
      },
    ];
    for (const { person, transport } of patienten) {
      if (vorhanden.some((p) => p.name === person.name)) continue;
      const neu = await fuelle<{ id: number }>(page, 'post', basis, person);
      await fuelle(page, 'post', `${basis}/${neu.id}/transport`, transport);
    }
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen?ansicht=anmeldung`);
    const liste = page.getByRole('region', { name: 'Anmeldung' });
    await expect(liste.locator('[data-lfh="anmeldung-zielklinik"]')).toContainText(
      'Unfallklinik Süd',
    );
    await page.mouse.move(0, 0);
    await fotografiere(liste, KAPITEL, 'anmeldung');
  });
});
