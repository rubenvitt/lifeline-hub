import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { waehleIn } from '../auswahl-kern';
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
 * Bilder des Kapitels „Nachforderungen“ (`docs/anwender/kapitel/nachforderung.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep nachforderung`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   nachforderungen-board.png    frontend/src/pages/NachforderungenPage.tsx,
 *                                frontend/src/nachforderungen/NachforderungBoard.tsx,
 *                                frontend/src/nachforderungen/NachforderungKarte.tsx
 *   nachforderungen-verlauf.png  frontend/src/nachforderungen/NachforderungVerlauf.tsx,
 *                                frontend/src/nachforderungen/nachforderungVerlaufKern.ts,
 *                                frontend/src/components/instrument/diagramm/Wasserfall.tsx
 *   nachforderung-absetzen.png   frontend/src/nachforderungen/NachforderungFormular.tsx
 *                                (Zusage mit Wer, Teilzusage, „überfällig“, LLH-1097)
 *   nachforderung-zusage.png     frontend/src/nachforderungen/ZusageFormular.tsx
 *   nachforderung-ablehnen.png   frontend/src/pages/NachforderungenPage.tsx (Ablehnen)
 *   nachforderung-material-uebernehmen.png
 *                                frontend/src/nachforderungen/MaterialUebernahmeModal.tsx
 *   nachforderung-material-posten.png
 *                                frontend/src/nachforderungen/NachforderungKarte.tsx
 *                                (übernommene Posten)
 *   nachforderung-einheit-uebernehmen.png
 *                                frontend/src/nachforderungen/EinheitUebernahmeModal.tsx
 *   nachforderung-einheit-weitere.png
 *                                frontend/src/nachforderungen/NachforderungKarte.tsx
 *                                (übernommene Einheiten, „Weitere Einheit übernehmen“)
 */

const KAPITEL = 'nachforderung';

/** Die Nachforderungen aus `beforeAll`, über die die Aufnahmen ihre Karten finden. */
interface Gesaet {
  lindenstrasse: number;
  rtw: number;
  pumpen: number;
  saecke: number;
}

interface Nachforderung {
  id: number;
  art: string;
  bezeichnung: string | null;
  anzahl: number | null;
  begruendung: string | null;
  status: string;
}

const LINDENSTRASSE = 'Sandsäcke gefüllt für Unterführung Lindenstraße';
const VERPFLEGUNG = 'Abendverpflegung für 80 Personen Gesamtschule';
const SAECKE = 'Sandsäcke für Deich Nord';
/** Begründung der RTW-Nachforderung der Übungslage (`crates/lifeline-fachmodule/src/demo/szenario.rs`, Schlüssel `rtw`). */
const DEMO_RTW = 'Transportkapazität für die UHS Turnhalle, KTW 85-2 ausgefallen';

/** Die Nachforderungen des Demo-Einsatzes. */
async function vorhandene(api: APIRequestContext, einsatzId: number): Promise<Nachforderung[]> {
  const pfad = `/api/incidents/${einsatzId}/resource-requests`;
  const antwort = await api.get(pfad);
  expect(antwort.ok(), `${pfad}: ${antwort.status()}`).toBe(true);
  return (await antwort.json()) as Nachforderung[];
}

/**
 * Die Übungslage bringt drei Nachforderungen mit (LLH-2316): „RTW“ ×2 angefordert,
 * „Betreuungsgruppe“ zugesagt und „Tauchpumpe“ ×3 eingetroffen, noch nicht übernommen. Die
 * Aufnahmen nutzen sie: von den RTW sagt die Leitstelle einen zu, mit Rufname und einem schon
 * verstrichenen Eintreffen (LLH-1097), das Board zeigt „überfällig“ und den Rest; die Tauchpumpen
 * zeigen „Als Material übernehmen“.
 *
 * Demo-Lücke (D3), je Bezeichnung über die API ergänzt: 500 Sandsäcke angefordert (für die
 * Zusage), eine SEG Verpflegung unterwegs (die Lage hat keine Karte in dieser Stufe) und
 * eingetroffene Sandsäcke mit einer Teillieferung, die schon als Posten an der Rettungsstaffel
 * steht (LLH-1226).
 *
 * Je Karte nur, was fehlt (LLH-1983): nach einem roten Fall verwirft Playwright den Worker, und
 * der neue fährt `beforeAll` erneut. Ein zweites Säen stellte jede Karte doppelt aufs Board, und
 * alle Aufnahmen danach scheiterten an der Doppelung statt an ihrem eigenen Befund.
 */
async function nachforderungenFuellen(api: APIRequestContext): Promise<Gesaet> {
  const demo = await demoEinsatz(api);
  const da = await vorhandene(api, demo.id);
  const basis = `/api/incidents/${demo.id}/resource-requests`;
  const anlegen = (daten: Record<string, unknown>) =>
    fuelle<{ id: number }>(api, 'post', basis, daten);
  const mitBezeichnung = (bezeichnung: string) => da.find((n) => n.bezeichnung === bezeichnung);
  const ausDerLage = (art: string) => da.filter((n) => n.art === art && n.bezeichnung == null);

  const pumpen = ausDerLage('Tauchpumpe').find((n) => n.status === 'eingetroffen');
  expect(pumpen, 'eingetroffene „Tauchpumpe“ der Übungslage').toBeTruthy();

  // Die RTW der Lage: einer von zweien zugesagt, der Rest bleibt angefordert.
  const rtwDerLage = ausDerLage('RTW').filter((n) => n.begruendung === DEMO_RTW);
  let rtw = rtwDerLage.find((n) => n.status === 'zugesagt')?.id;
  if (rtw == null) {
    const angefordert = rtwDerLage.find((n) => n.status === 'angefordert' && n.anzahl === 2);
    expect(angefordert, '„RTW“ ×2 der Übungslage, angefordert').toBeTruthy();
    const draht = (vorMinuten: number) =>
      new Date(Date.now() - vorMinuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');
    await fuelle(api, 'post', `${basis}/${angefordert!.id}/commitment`, {
      anzahl: 1,
      rufnamen: ['Rotkreuz Musterstadt 83-1'],
      eintreffen_erwartet_at: draht(10),
    });
    rtw = angefordert!.id;
  }

  const lindenstrasse =
    mitBezeichnung(LINDENSTRASSE)?.id ??
    (
      await anlegen({
        art: 'Sandsäcke',
        anzahl: 500,
        bezeichnung: LINDENSTRASSE,
        ziel_text: 'Unterführung Lindenstraße',
        adressat_kategorie: 'leitstelle',
        adressat_bezeichnung: 'Leitstelle Musterstadt',
        begruendung: 'Wasser steigt, Keller Lindenstraße 4 bis 8 gefährdet.',
        prioritaet: 'dringend',
      })
    ).id;

  if (!mitBezeichnung(VERPFLEGUNG)) {
    const seg = await anlegen({
      art: 'SEG Verpflegung',
      anzahl: 1,
      bezeichnung: VERPFLEGUNG,
      adressat_kategorie: 'uebergeordnet',
      adressat_bezeichnung: 'Kreisbereitschaftsleitung',
      prioritaet: 'normal',
    });
    for (const status of ['zugesagt', 'unterwegs']) {
      await fuelle(api, 'post', `${basis}/${seg.id}/status`, { status });
    }
  }

  // Eingetroffen und zum Teil übernommen: der Posten entsteht mit der Karte.
  let saecke = mitBezeichnung(SAECKE)?.id;
  if (saecke == null) {
    saecke = (
      await anlegen({
        art: 'Sandsäcke',
        anzahl: 2000,
        bezeichnung: SAECKE,
        adressat_kategorie: 'uebergeordnet',
        adressat_bezeichnung: 'Kreisbereitschaftsleitung',
        prioritaet: 'dringend',
      })
    ).id;
    for (const status of ['zugesagt', 'unterwegs', 'eingetroffen']) {
      await fuelle(api, 'post', `${basis}/${saecke}/status`, { status });
    }
    const antwort = await api.get(`/api/incidents/${demo.id}/units`);
    expect(antwort.ok(), `Einheiten: ${antwort.status()}`).toBe(true);
    const staffel = ((await antwort.json()) as { id: number; name: string }[]).find(
      (e) => e.name === 'Rettungsstaffel',
    );
    expect(staffel, 'Demo-Einheit „Rettungsstaffel“ fehlt').toBeTruthy();
    await fuelle(api, 'post', `/api/incidents/${demo.id}/material`, {
      adhoc: { bezeichnung: 'Sandsäcke' },
      menge: 1200,
      art: 'verbrauchsgut',
      einheit_id: staffel!.id,
      nachforderung_id: saecke,
    });
  }
  return { lindenstrasse, rtw, pumpen: pumpen!.id, saecke };
}

/**
 * Eine eingetroffene RTW-/KTW-Nachforderung für „Als Einheit übernehmen“ (LLH-1383) mit dem
 * Bereitstellungsraum des Demo-Einsatzes als Ziel und den Rufnamen der Zusage; mit `uebernommen`
 * sind so viele davon schon als Einheiten übernommen. Erst im Test angelegt, nicht in
 * `beforeAll`: das Board-Bild zeigt den Stand ohne sie. Die Rufnamen sind andere als die der
 * Demo-Fahrzeuge („Musterstadt 83-1“), sonst lehnte der Server die Übernahme ab. Steht sie schon
 * (dieselbe Aufnahme noch einmal in derselben Datenbank, LLH-1983), nimmt sie die vorhandene:
 * eine zweite Übernahme derselben Rufnamen lehnte der Server ab. Mit `bis: 'unterwegs'` bleibt sie
 * vor dem Eintreffen stehen (Dialog „Eintreffen“, LLH-2296).
 */
async function einheitNachforderung(
  art: 'RTW' | 'KTW',
  bezeichnung: string,
  rufnamen: string[],
  uebernommen = 0,
  bis: 'unterwegs' | 'eingetroffen' = 'eingetroffen',
): Promise<number> {
  const api = await apiAlsAdmin();
  const demo = await demoEinsatz(api);
  const basis = `/api/incidents/${demo.id}`;
  const schon = (await vorhandene(api, demo.id)).find((n) => n.bezeichnung === bezeichnung);
  if (schon) {
    await api.dispose();
    return schon.id;
  }
  const lies = async <T>(pfad: string): Promise<T> => {
    const antwort = await api.get(pfad);
    expect(antwort.ok(), `${pfad}: ${antwort.status()}`).toBe(true);
    return (await antwort.json()) as T;
  };
  // Der Typ steht im Katalog: der Dialog belegt ihn aus der Art vor.
  let typ = (await lies<{ id: number; label: string }[]>('/api/unit-types')).find(
    (t) => t.label === art,
  );
  typ ??= await fuelle<{ id: number; label: string }>(api, 'post', '/api/unit-types', {
    label: art,
    sortier: 90,
  });
  const raum = (await lies<{ id: number; bezeichnung: string }[]>(`${basis}/staging-areas`)).find(
    (r) => r.bezeichnung === 'Parkplatz Stadion Nord',
  );
  expect(raum, 'Demo-Bereitstellungsraum „Parkplatz Stadion Nord“ fehlt').toBeTruthy();
  const nf = await fuelle<{ id: number }>(api, 'post', `${basis}/resource-requests`, {
    art,
    anzahl: rufnamen.length,
    bezeichnung,
    ziel_br_id: raum!.id,
    adressat_kategorie: 'uebergeordnet',
    adressat_bezeichnung: 'Kreisbereitschaftsleitung',
    prioritaet: 'dringend',
  });
  await fuelle(api, 'post', `${basis}/resource-requests/${nf.id}/commitment`, { rufnamen });
  for (const status of bis === 'unterwegs' ? ['unterwegs'] : ['unterwegs', 'eingetroffen']) {
    await fuelle(api, 'post', `${basis}/resource-requests/${nf.id}/status`, { status });
  }
  if (uebernommen > 0) {
    await fuelle(api, 'post', `${basis}/units/from-resource-request`, {
      nachforderung_id: nf.id,
      einheiten: rufnamen.slice(0, uebernommen).map((name) => ({ name })),
      typ_id: typ.id,
      br_id: raum!.id,
    });
  }
  await api.dispose();
  return nf.id;
}

/**
 * Öffnet die Nachforderungen des Demo-Einsatzes und wartet, bis das Board fertig gelayoutet ist.
 *
 * Die Materialliste und die Namen der Orte kommen nach den Karten (LLH-1925). Mit ihnen wächst die
 * Karte „Sandsäcke für Deich Nord“ um ihren Posten und schiebt die Karten darunter weg. Lag das
 * zwischen `mousedown` und `mouseup` eines Klicks, traf der `mouseup` den Nachbarknopf („Als
 * Einheit übernehmen“ statt „Als Material übernehmen“), und kein Dialog ging auf. Der Anker
 * belegt beide späten Abrufe: den Posten samt Ortsnamen und die übernommene Menge.
 */
async function nachforderungenOeffnen(page: Page) {
  await anmelden(page);
  const demo = await demoEinsatz(page);
  await uhrAnhalten(page);
  await page.goto(`/einsaetze/${demo.id}/nachforderungen`);
  await expect(
    page.getByRole('button', { name: 'Nachforderung anlegen', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(VERPFLEGUNG).first()).toBeVisible();
  const saeckePosten = page
    .locator('[data-nachforderung-id]', { hasText: 'Sandsäcke für Deich Nord' })
    .locator('[data-lfh="nachforderung-posten"]');
  await expect(saeckePosten).toContainText('Sandsäcke · 1200 · Rettungsstaffel');
  await expect(saeckePosten).toContainText('übernommen 1200 von 2000');
}

/** Die Karte einer Nachforderung, über ihre Kennung statt über den Text (LLH-1983). */
function karteZu(page: Page, id: number): Locator {
  return page.locator(`[data-nachforderung-id="${id}"]`);
}

/**
 * Öffnet einen Dialog über seinen Knopf und wartet, bis er ausgezoomt steht. Bleibt er aus, hängt
 * der Fall den Zustand der Seite an (LLH-1983): im Sammellauf blieb „Als Material übernehmen“
 * dreimal aus, ließ sich aber nicht nachstellen, auch nicht unter Last oder 12-fach gedrosselt.
 * Kein zweiter Klick: er verdeckte einen echten Fehler der Seite.
 */
async function dialogOeffnen(page: Page, knopf: Locator, dialog: Locator) {
  await knopf.click();
  try {
    await expect(dialog).toBeVisible();
  } catch (fehler) {
    const zustand = await page.evaluate(() => ({
      adresse: location.href,
      fokus: document.activeElement?.outerHTML.slice(0, 300) ?? null,
      dialoge: [...document.querySelectorAll('[role="dialog"], .ant-modal-wrap')].map((d) => ({
        rolle: d.getAttribute('role'),
        klasse: d.className,
        titel: d.querySelector('.ant-modal-title')?.textContent ?? null,
        anzeige: getComputedStyle(d).display,
        ariaVersteckt: d.closest('[aria-hidden="true"]') != null,
      })),
      meldungen: [
        ...document.querySelectorAll('.ant-message-notice, .ant-notification-notice'),
      ].map((m) => m.textContent),
    }));
    // Als Dateien im Ausgabeordner: der Reporter `list` nennt nur Anhänge mit Pfad.
    const info = test.info();
    const anzahl = await knopf.count();
    const zustandDatei = info.outputPath('seitenzustand-ohne-dialog.json');
    writeFileSync(
      zustandDatei,
      JSON.stringify(
        { zustand, knopf: { anzahl, gesperrt: anzahl === 1 ? await knopf.isDisabled() : null } },
        null,
        2,
      ),
    );
    await info.attach('seitenzustand-ohne-dialog', {
      path: zustandDatei,
      contentType: 'application/json',
    });
    const bildDatei = info.outputPath('seite-ohne-dialog.png');
    await page.screenshot({ path: bildDatei });
    await info.attach('seite-ohne-dialog', { path: bildDatei, contentType: 'image/png' });
    throw fehler;
  }
  await expect(page.locator('.ant-zoom-appear, .ant-zoom-enter')).toHaveCount(0);
}

/** Leert den Fokus, damit kein Fokusring und kein Cursor im Bild steht. */
async function fokusWeg(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

test.describe(KAPITEL, () => {
  // Einmal je Datenbank, die teilen alle Tests; ein neuer Worker findet die Karten wieder.
  let gesaet: Gesaet;
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    gesaet = await nachforderungenFuellen(api);
    await api.dispose();
  });

  test('Board der Nachforderungen nach Stufe', async ({ page }) => {
    await nachforderungenOeffnen(page);
    await expect(page.getByRole('button', { name: 'Eintreffen melden' }).first()).toBeVisible();
    await expect(page.locator('[data-lfh="board-ueberfaellig"]')).toContainText('1');
    await expect(karteZu(page, gesaet.rtw)).toContainText('überfällig');
    const eingetroffen = page.locator('[data-lfh="board-spalte"][data-stufe="eingetroffen"]');
    for (const id of [gesaet.pumpen, gesaet.saecke]) {
      await expect(eingetroffen.locator(`[data-nachforderung-id="${id}"]`)).toBeVisible();
    }
    await fotografiere(page, KAPITEL, 'nachforderungen-board');
  });

  test('Ansicht „Verlauf“ der Nachforderungen', async ({ page }) => {
    await nachforderungenOeffnen(page);
    await page.getByRole('radio', { name: 'Verlauf' }).click();
    const verlauf = page.locator('[data-lfh="nachforderung-verlauf"]');
    await expect(
      verlauf.getByRole('img', { name: /^Verlauf: \d+ Nachforderungen?, davon \d+ offen$/ }),
    ).toBeVisible();
    await expect(verlauf.getByRole('link', { name: /RTW/ }).first()).toBeVisible();
    await fokusWeg(page);
    await fotografiere(page, KAPITEL, 'nachforderungen-verlauf');
  });

  test('Formular „Neue Nachforderung“', async ({ page }) => {
    await nachforderungenOeffnen(page);
    await page.getByRole('button', { name: 'Nachforderung anlegen', exact: true }).click();
    const paneel = page.getByRole('region', { name: 'Neue Nachforderung' });
    // Schnellwahl und drei Felder (LLH-1089); „Weitere Angaben“ bleibt eingeklappt.
    await expect(paneel.getByRole('group', { name: 'Schnellwahl' })).toBeVisible();
    await paneel.getByRole('combobox', { name: 'Was' }).fill('Tauchpumpe');
    await paneel.getByLabel('Anzahl').fill('3');
    await paneel.getByRole('combobox', { name: 'Wohin' }).fill('Keller Hauptstraße 12');
    await fokusWeg(page);
    await fotografiere(paneel, KAPITEL, 'nachforderung-absetzen');
  });

  test('Formular „Zusage erfassen“ an der Karte', async ({ page }) => {
    await nachforderungenOeffnen(page);
    const karte = karteZu(page, gesaet.lindenstrasse);
    await karte.getByRole('button', { name: 'Zusage erfassen' }).click();
    const formular = karte.getByRole('region', { name: /^Zusage zu / });
    await formular.getByRole('spinbutton', { name: 'Zugesagt' }).fill('300');
    await formular.getByRole('combobox', { name: 'Wer' }).fill('THW OV Musterstadt');
    await formular.getByRole('combobox', { name: 'Wer' }).press('Enter');
    await fokusWeg(page);
    await fotografiere(karte, KAPITEL, 'nachforderung-zusage');
  });

  test('Dialog „Nachforderung ablehnen“', async ({ page }) => {
    await nachforderungenOeffnen(page);
    await karteZu(page, gesaet.lindenstrasse)
      .getByRole('button', { name: /^Aktionen zu Nachforderung / })
      .click();
    await page.getByRole('menuitem', { name: 'Ablehnen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nachforderung ablehnen' });
    await dialog
      .getByRole('textbox')
      .fill('Keine Sandsäcke im Lager, Anforderung über Nachbarkreis.');
    await fokusWeg(page);
    await fotografiere(dialog, KAPITEL, 'nachforderung-ablehnen');
  });

  test('Dialog „Als Material übernehmen“', async ({ page }) => {
    await nachforderungenOeffnen(page);
    const dialog = page.getByRole('dialog', { name: '„Tauchpumpe“ als Material übernehmen' });
    await dialogOeffnen(
      page,
      karteZu(page, gesaet.pumpen).getByRole('button', { name: 'Als Material übernehmen' }),
      dialog,
    );
    await dialog.getByRole('radio', { name: 'Gerät' }).click();
    await expect(dialog.getByRole('spinbutton', { name: 'Menge' })).toHaveValue('1');
    await waehleIn(
      dialog.getByRole('combobox', { name: 'Ort' }),
      'Sanitätszug Musterstadt › Rettungsstaffel',
    );
    await fokusWeg(page);
    await fotografiere(dialog, KAPITEL, 'nachforderung-material-uebernehmen');
  });

  test('Karte mit übernommenem Posten', async ({ page }) => {
    await nachforderungenOeffnen(page);
    const karte = karteZu(page, gesaet.saecke);
    await expect(karte).toContainText('übernommen 1200 von 2000');
    await expect(karte.getByRole('button', { name: 'Weiteren Posten übernehmen' })).toBeVisible();
    await fokusWeg(page);
    await fotografiere(karte, KAPITEL, 'nachforderung-material-posten');
  });

  test('Dialog „Als Einheit übernehmen“', async ({ page }) => {
    const id = await einheitNachforderung('RTW', 'Zwei RTW für Transporte ab Deich Nord', [
      'Nachbarstadt 83-1',
      'Nachbarstadt 83-2',
    ]);
    await nachforderungenOeffnen(page);
    const dialog = page.getByRole('dialog', { name: '„RTW“ als Einheit übernehmen' });
    await dialogOeffnen(
      page,
      karteZu(page, id).getByRole('button', { name: 'Als Einheit übernehmen' }),
      dialog,
    );
    // Vorbelegt: die Rufnamen der Zusage, der Typ aus der Art und der Ziel-Raum als Verbleib.
    await expect(dialog).toContainText('Nachbarstadt 83-1');
    await expect(dialog).toContainText('Nachbarstadt 83-2');
    await expect(dialog.getByText('RTW', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Parkplatz Stadion Nord', { exact: true })).toBeVisible();
    await fokusWeg(page);
    await fotografiere(dialog, KAPITEL, 'nachforderung-einheit-uebernehmen');
  });

  test('Dialog „Eintreffen“ (LLH-2296)', async ({ page }) => {
    const id = await einheitNachforderung(
      'RTW',
      'Zwei RTW für die Patientenablage Süd',
      ['Nachbarstadt 84-1', 'Nachbarstadt 84-2'],
      0,
      'unterwegs',
    );
    await nachforderungenOeffnen(page);
    const dialog = page.getByRole('dialog', { name: 'Eintreffen: 2× RTW' });
    await dialogOeffnen(
      page,
      karteZu(page, id).getByRole('button', { name: 'Eintreffen melden' }),
      dialog,
    );
    // Vorbelegt: „Einheiten“, die Rufnamen der Zusage, der Typ und der Ziel-Raum als Verbleib.
    await expect(dialog.getByRole('radio', { name: 'Einheiten' })).toBeChecked();
    await expect(dialog).toContainText('Nachbarstadt 84-1');
    await expect(dialog.getByText('RTW', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Parkplatz Stadion Nord', { exact: true })).toBeVisible();
    await fokusWeg(page);
    await fotografiere(dialog, KAPITEL, 'nachforderung-eintreffen');
  });

  test('Karte mit übernommenen Einheiten', async ({ page }) => {
    const id = await einheitNachforderung(
      'KTW',
      'Drei KTW für die Verlegung aus der UHS Turnhalle',
      ['Nachbarstadt 85-1', 'Nachbarstadt 85-2', 'Nachbarstadt 85-3'],
      2,
    );
    await nachforderungenOeffnen(page);
    const karte = karteZu(page, id);
    await expect(karte).toContainText(
      'Als Einheit übernommen: Nachbarstadt 85-1 ›, Nachbarstadt 85-2 ›',
    );
    await expect(karte.getByRole('button', { name: 'Weitere Einheit übernehmen' })).toBeVisible();
    await fokusWeg(page);
    await fotografiere(karte, KAPITEL, 'nachforderung-einheit-weitere');
  });
});
