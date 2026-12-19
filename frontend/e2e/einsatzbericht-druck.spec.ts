import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { erwarteHandyBreite, mitHandy } from './druckansicht-mobil-kern';
import {
  benutzerAnlegen,
  mitgliedEintragen,
  wechsleZu,
  wechsleZuAdmin,
  wechsleZuRolle,
} from './rollen-kern';
import { einsatzAnlegen, einsatzPerApi } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Einsatzbericht (LFH-726) gegen einen echten Server: Einstieg über die Einsatzdaten, neun
 * Blöcke in fester Reihenfolge (seit LLH-1575 mit Hilfeleistungen, seit LLH-2546 mit Kräfteverlauf), „In diesem Einsatz nicht genutzt“ für ein ausgeblendetes Modul,
 * kein Name einer betroffenen Person auf dem Blatt, Vorläufig-Vermerk im Kopf und das Druckbild.
 *
 * Der zweite Fall läuft als Beobachter (nicht privilegiert, `e2e/rollen-kern.ts`; ein Admin
 * übergeht Modul-Gates am Server wie im Client): Sind ALLE Module des Berichts im Einsatz
 * ausgeblendet, muss er druckbar sein und überall „nicht genutzt“ sagen. Bildete
 * `druck/einsatzbericht/quellen.ts` eine Quelle auf den falschen Modul-Key ab, riefe der Client sie
 * ab und der Server antwortete 403 — der Fall würde rot. Danach führt eine Rollensperre in die
 * Sackgasse. Die Seitenlogik decken `EinsatzberichtDruckPage.test.tsx` und
 * `druck/einsatzbericht/*.test.ts`.
 *
 * Druckbild mit ausgelöstem `beforeprint` (`window.print` als Stub, `druck/AGENTS.md`), nicht nur
 * `emulateMedia`.
 *
 * Der dritte Fall wählt Blöcke ab und die Personal-Anlage an (LFH-902): ein abgewählter Block fehlt
 * im Blatt, die Auswahl übersteht ein Neuladen, ein unbekannter Schlüssel erscheint nirgends, die
 * Auswahlleiste steht nicht auf dem Papier.
 *
 * Der vierte Fall prüft den Bericht am Handy (LFH-956) im mobilen Kontext, als Admin und als
 * Beobachter (`e2e/druckansicht-mobil-kern.ts`): der Layout-Viewport bleibt bei 390 px, und die
 * Spalte „Freigegeben von“ (Wert „Administrator“) steht ohne Seitenscrollen im Bild.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const NAME = 'Quastenflosser';
const VORNAME = 'Wendelin';

test.setTimeout(120_000);

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

/** Bis zu drei Versuche bei 503 („bitte erneut versuchen", SQLite-Schreibkonflikt). */
async function mitWiederholung(anfrage: () => Promise<APIResponse>): Promise<APIResponse> {
  let antwort = await anfrage();
  for (let versuch = 1; versuch < 4 && antwort.status() === 503; versuch++) {
    await new Promise((fertig) => setTimeout(fertig, 300 * versuch));
    antwort = await anfrage();
  }
  return antwort;
}

async function sende(page: Page, methode: 'POST' | 'PUT', pfad: string, data?: unknown) {
  const antwort = await mitWiederholung(() =>
    methode === 'POST' ? page.request.post(pfad, { data }) : page.request.put(pfad, { data }),
  );
  expect(antwort.ok(), `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
  return antwort.text().then((t) => (t ? JSON.parse(t) : null));
}

/** UTC 'YYYY-MM-DD HH:mm:ss', eine Stunde zurück (die Zeitachse lehnt Zukunft ab). */
function vorEinerStunde(): string {
  return new Date(Date.now() - 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

async function saeen(page: Page, einsatzId: string) {
  const basis = `/api/incidents/${einsatzId}`;
  const bericht = await sende(page, 'POST', `${basis}/situation-reports`, {
    vorlage: 'lagebericht',
    titel: 'Erstlage Halle 3',
    abschnitte: [{ schluessel: 'eigene_lage', text: 'Zwei Züge im Einsatz.' }],
  });
  await sende(page, 'POST', `${basis}/situation-reports/${bericht.id}/release`);
  await sende(page, 'POST', `${basis}/etb`, {
    typ: 'entscheidung',
    von: 'ELW 1',
    an: 'Leitstelle',
    inhalt: 'Bereitstellungsraum Nord einrichten',
  });
  await sende(page, 'POST', `${basis}/persons`, {
    name: NAME,
    vorname: VORNAME,
    status: 'betroffen',
    sichtung: 'sk2',
  });
  const einheit = await sende(page, 'POST', `${basis}/units`, { name: 'Zug Nord' });
  await sende(page, 'POST', `${basis}/units/${einheit.id}/timeline`, {
    art: 'alarmierung',
    zeitpunkt_at: vorEinerStunde(),
  });
  await sende(page, 'PUT', `${basis}/module-overrides/betreuung`, {
    sichtbar: false,
    benoetigte_rolle: null,
  });
}

test('Einsatzbericht: Einstieg, neun Blöcke, nicht genutztes Modul, kein Personenbezug, Druckbild', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Einsatzbericht ${Date.now()}`);
  await saeen(page, einsatzId);

  // ── Einstieg über die Einsatzdaten.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten`);
  await page.getByRole('link', { name: 'Einsatzbericht – Druckansicht' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/einsatzdaten/bericht$`));
  const drucken = page.getByRole('button', { name: 'Drucken / als PDF' });
  await expect(drucken).toBeEnabled({ timeout: 60_000 });

  const wurzel = page.locator('[data-lfh="druckwurzel"]');
  await expect(wurzel).toHaveCount(1);
  await expect(wurzel.getByRole('heading', { level: 3 })).toHaveText([
    'Stammdaten',
    'Zeiten',
    'Führung',
    'Kräfte',
    'Kräfteverlauf',
    'Lage',
    'Bilanz',
    'Hilfeleistungen',
    'ETB-Auszug',
  ]);

  const kopf = page.locator('[data-lfh="druckkopf"]');
  await expect(kopf).toContainText('Einsatzbericht');
  await expect(kopf).toContainText('Vorläufig – Einsatz läuft');

  // Die Quellen kamen wirklich vom Server (sonst stünde „keine Einträge“).
  await expect(page.locator('[data-lfh="einsatzbericht-block-lage"]')).toContainText(
    'Erstlage Halle 3',
  );
  await expect(page.locator('[data-lfh="einsatzbericht-block-lage"]')).toContainText(
    'Zwei Züge im Einsatz.',
  );
  await expect(page.locator('[data-lfh="einsatzbericht-block-etb"]')).toContainText(
    'Bereitstellungsraum Nord einrichten',
  );
  const kraefte = page.locator('[data-lfh="einsatzbericht-block-kraefte"]');
  await expect(kraefte.locator('dt', { hasText: 'Einheiten' }).last()).toBeVisible();
  // Kräfteverlauf (LLH-2546): Bild und das Kommen der Einheit aus der Zeitachse des Servers.
  const verlauf = page.locator('[data-lfh="einsatzbericht-block-kraefteverlauf"]');
  await expect(verlauf.locator('[data-lfh="bericht-kraefteverlauf-bild"]')).toHaveCount(1);
  await expect(
    verlauf.locator('tr').filter({ hasText: 'Zug Nord' }).filter({ hasText: 'Alarmierung' }),
  ).toHaveCount(1);
  const bilanz = page.locator('[data-lfh="einsatzbericht-block-bilanz"]');
  // Die Zahl, nicht das Etikett: jede Sichtungsklasse steht immer da, auch mit 0.
  await expect(
    bilanz.locator('dt', { hasText: /^SK II$/ }).locator('xpath=following-sibling::dd[1]'),
  ).toHaveText('1');
  await expect(bilanz.getByText('In diesem Einsatz nicht genutzt')).toHaveCount(1);
  // Hilfeleistungen zählen dieselbe Person über den Server, auch die Verbleib-Angaben (LLH-1575).
  const hilfe = page.locator('[data-lfh="einsatzbericht-block-hilfeleistungen"]');
  await expect(
    hilfe.locator('dt', { hasText: /^Kontakte gesamt$/ }).locator('xpath=following-sibling::dd[1]'),
  ).toHaveText('1');

  // Kein Personenbezug Betroffener auf dem Blatt.
  const text = await wurzel.innerText();
  expect(text).not.toContain(NAME);
  expect(text).not.toContain(VORNAME);

  // ── Schmaler Schirm (390 px, mobil): nichts ragt seitlich aus der Wurzel.
  await page.setViewportSize({ width: 390, height: 844 });
  const schmal = await wurzel.evaluate((w) => ({
    breite: w.clientWidth,
    inhalt: w.scrollWidth,
    rechts: Math.max(
      ...Array.from(w.querySelectorAll('*')).map((el) => el.getBoundingClientRect().right),
    ),
    wurzelRechts: w.getBoundingClientRect().right,
  }));
  expect(schmal.inhalt, 'kein Überlauf bei 390 px').toBeLessThanOrEqual(schmal.breite + 1);
  expect(schmal.rechts, 'kein Element ragt bei 390 px rechts heraus').toBeLessThanOrEqual(
    schmal.wurzelRechts + 1,
  );
  await page.setViewportSize({ width: 1280, height: 900 });

  // ── Druckbild: `window.print` als Stub, der wie der Browser `beforeprint` feuert.
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
    };
  });
  await drucken.click();
  await page.emulateMedia({ media: 'print' });
  const druck = await page.evaluate(() => {
    const w = document.querySelector('[data-lfh="druckwurzel"]') as HTMLElement;
    const anzeige = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).display : 'fehlt';
    };
    return {
      position: getComputedStyle(w).position,
      oben: w.getBoundingClientRect().top + window.scrollY,
      rechts: Math.max(
        ...Array.from(w.querySelectorAll('*')).map((el) => el.getBoundingClientRect().right),
      ),
      wurzelRechts: w.getBoundingClientRect().right,
      kopfleiste: anzeige('.ant-layout-header'),
      rail: anzeige('nav[aria-label="Kategorien"]'),
      seitenkopf: anzeige('[data-lfh="seitenkopf"]'),
      tabellenkopf: anzeige('[data-lfh="druckwurzel"] thead'),
      // LFH-1098: jeder Titel steht in einer Hülle mit dem ersten Stück seines Inhalts (die
      // Tabellen hier sind kurz). Die Hülle um Listen und Text bricht in jeder Engine nicht.
      titelOhneHuelle: Array.from(w.querySelectorAll('h3, h4, h5')).filter(
        (h) => !h.closest('[data-lfh^="titelblock"]'),
      ).length,
      titelblockUmbruch: [
        ...new Set(
          Array.from(w.querySelectorAll('[data-lfh="titelblock"]')).map(
            (b) => getComputedStyle(b).breakInside,
          ),
        ),
      ].join(','),
      // Die Stammdaten stehen in zwei Listen (erste Zeile im Titelblock, Rest danach); als
      // Subgrids desselben Rasters beginnen alle Werte an derselben Kante. Das zeigt nur ein
      // Browser, jsdom rechnet kein Raster.
      wertKanten: [
        ...new Set(
          Array.from(w.querySelectorAll('[data-lfh="einsatzbericht-block-stammdaten"] dd')).map(
            (d) => Math.round(d.getBoundingClientRect().left),
          ),
        ),
      ].length,
      stammdatenListen: w.querySelectorAll('[data-lfh="einsatzbericht-block-stammdaten"] dl')
        .length,
    };
  });
  expect(druck.position).toBe('static');
  expect(druck.oben).toBeLessThanOrEqual(1);
  expect(druck.kopfleiste).toBe('none');
  expect(druck.rail).toBe('none');
  expect(druck.seitenkopf, 'Bedienung der Druckansicht steht nicht auf dem Papier').toBe('none');
  expect(druck.tabellenkopf, 'Tabellenkopf wiederholt sich je Seite').toBe('table-header-group');
  expect(druck.titelOhneHuelle, 'jeder Titel steht bei seinem Inhalt').toBe(0);
  expect(druck.titelblockUmbruch, 'der Titelblock bricht nicht').toBe('avoid');
  expect(druck.stammdatenListen, 'erste Zeile im Titelblock, Rest danach').toBe(2);
  expect(druck.wertKanten, 'Werte beider Listen an einer Kante').toBe(1);
  expect(druck.rechts, 'nichts ragt rechts aus der Druckwurzel').toBeLessThanOrEqual(
    druck.wurzelRechts + 1,
  );
});

/** Die Module, aus denen der Bericht schöpft (`druck/einsatzbericht/quellen.ts`). */
// Die Führungsfunktionen kommen seit i6k6mzed (D7) aus den Mitgliedern, an keinem Modul.
const BERICHT_MODULE = [
  // Die Lagebesprechungen schöpfen seit LLH-1111 aus dem eigenen Modul, nicht mehr aus dem Stab.
  'lagebesprechung',
  'einheiten',
  'personal',
  'fahrzeuge',
  'lageberichte',
  'personen',
  'schaeden',
  'betreuung',
  'verpflegung',
  'etb',
];

test('Einsatzbericht als Beobachter: alle Module ausgeblendet druckbar, Rollensperre führt in die Sackgasse', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Einsatzbericht Rollen ${Date.now()}`);
  const basis = `/api/incidents/${einsatzId}`;
  for (const modul of BERICHT_MODULE) {
    await sende(page, 'PUT', `${basis}/module-overrides/${modul}`, {
      sichtbar: false,
      benoetigte_rolle: null,
    });
  }
  const beobachter = await wechsleZuRolle(page, 'beobachter', einsatzId);

  // ── Alles ausgeblendet: kein Abruf eines gesperrten Endpunkts, also druckbar.
  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten/bericht`);
  const drucken = page.getByRole('button', { name: 'Drucken / als PDF' });
  await expect(drucken).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByText('Kein Zugriff auf den Einsatzbericht')).toHaveCount(0);
  const wurzel = page.locator('[data-lfh="druckwurzel"]');
  // Lagebesprechungen, Lage, vier Bilanz-Abschnitte, zwei ETB-Abschnitte und die Zeilen der
  // Kräfte tragen den Vermerk; die Führungsfunktionen hängen an keinem Modul.
  expect(await wurzel.getByText('In diesem Einsatz nicht genutzt').count()).toBeGreaterThanOrEqual(
    9,
  );

  // ── Rollensperre auf Personen (zurück zum Admin, dann wieder Beobachter).
  await wechsleZuAdmin(page);
  await sende(page, 'PUT', `${basis}/module-overrides/personen`, {
    sichtbar: true,
    benoetigte_rolle: 'fuehrungskraft',
  });
  await wechsleZu(page, beobachter);
  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten/bericht`);
  await expect(page.getByText('Kein Zugriff: Betroffene', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(drucken).toHaveCount(0);
  await expect(wurzel).toHaveCount(0);
});

test('Einsatzbericht: Blöcke abwählen, Anlage Personal je Kopf, Auswahl in der Adresse (LFH-902)', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Einsatzbericht Auswahl ${Date.now()}`);
  const basis = `/api/incidents/${einsatzId}`;
  // Die Disposition setzt die Alarmierung selbst: die Kraft hat damit eine offene Periode.
  await sende(page, 'POST', `${basis}/personnel`, { adhoc: { name: 'Hanna Helferin' } });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten/bericht`);
  const drucken = page.getByRole('button', { name: 'Drucken / als PDF' });
  await expect(drucken).toBeEnabled({ timeout: 60_000 });
  const wurzel = page.locator('[data-lfh="druckwurzel"]');
  const kopf = page.locator('[data-lfh="druckkopf"]');
  const leiste = page.getByRole('region', { name: 'Blöcke' });
  await expect(kopf).toContainText('Standardumfang');
  // Ohne Anlage steht kein Name einer Einsatzkraft auf dem Blatt.
  expect(await wurzel.innerText()).not.toContain('Hanna Helferin');

  // ── Bilanz und Lage ab, Personal-Anlage an.
  await leiste.getByRole('checkbox', { name: 'Bilanz' }).click();
  await leiste.getByRole('checkbox', { name: 'Lage', exact: true }).click();
  await leiste.getByRole('checkbox', { name: /Anlage Personal je Kopf/ }).click();
  await expect(drucken).toBeEnabled({ timeout: 60_000 });
  const erwartet = [
    'Stammdaten',
    'Zeiten',
    'Führung',
    'Kräfte',
    'Kräfteverlauf',
    'Hilfeleistungen',
    'ETB-Auszug',
    'Anlage Personal je Kopf',
  ];
  await expect(wurzel.getByRole('heading', { level: 3 })).toHaveText(erwartet);
  await expect(page.locator('[data-lfh="einsatzbericht-block-bilanz"]')).toHaveCount(0);
  await expect(kopf).toContainText(`Auswahl: ${erwartet.join(', ')}`);
  await expect(kopf).toContainText('enthält Namen von Einsatzkräften');
  const anlage = page.locator('[data-lfh="einsatzbericht-block-personal-kopf"]');
  await expect(anlage).toContainText('Hanna Helferin');
  // Seit der Disposition im Einsatz.
  await expect(anlage).toContainText('läuft');

  // ── Die Auswahl steht in der Adresse und übersteht ein Neuladen.
  await expect(page).toHaveURL(/bloecke=/);
  await page.reload();
  await expect(drucken).toBeEnabled({ timeout: 60_000 });
  await expect(wurzel.getByRole('heading', { level: 3 })).toHaveText(erwartet);

  // ── Ein unbekannter Schlüssel fällt weg.
  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten/bericht?bloecke=stammdaten,kosten`);
  await expect(drucken).toBeEnabled({ timeout: 60_000 });
  await expect(wurzel.getByRole('heading', { level: 3 })).toHaveText(['Stammdaten']);
  await expect(kopf).toContainText('Auswahl: Stammdaten');
  await expect(kopf).not.toContainText('kosten');

  // ── Kurzbericht für den Auftraggeber (LLH-1575): vier Blöcke, eigener Name im Kopf.
  await leiste.getByRole('button', { name: 'Kurzbericht für den Auftraggeber' }).click();
  await expect(drucken).toBeEnabled({ timeout: 60_000 });
  await expect(wurzel.getByRole('heading', { level: 3 })).toHaveText([
    'Stammdaten',
    'Zeiten',
    'Kräfte',
    'Hilfeleistungen',
  ]);
  await expect(kopf).toContainText('Kurzbericht für den Auftraggeber');
  await expect(page).toHaveURL(/bloecke=stammdaten%2Czeiten%2Ckraefte%2Chilfeleistungen/);

  // ── Druckbild: die Auswahlleiste steht nicht auf dem Papier (keine Box, auch wenn ein Vorfahr
  // statt ihrer selbst ausgeblendet ist).
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
    };
  });
  await drucken.click();
  await page.emulateMedia({ media: 'print' });
  // Im Druck ist die Leiste aus dem Zugänglichkeitsbaum: `includeHidden`.
  const leisteImDruck = page.getByRole('region', { name: 'Blöcke', includeHidden: true });
  expect(
    await leisteImDruck.evaluate((el) => el.getClientRects().length),
    'Auswahlleiste im Druck ohne Box',
  ).toBe(0);
  await expect(wurzel).toBeVisible();
});

test('Einsatzbericht am Handy: Layout-Viewport bleibt 390 px, „Freigegeben von“ im Bild, auch als Beobachter (LFH-956)', async ({
  page,
  browser,
  browserName,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Einsatzbericht Handy ${Date.now()}`);
  await saeen(page, einsatzId);
  const beobachter = await benutzerAnlegen(page, 'beobachter');
  await mitgliedEintragen(page, einsatzId, beobachter.id, 'beobachter');

  for (const [wer, konto] of [
    ['Admin', { benutzername: ADMIN, passwort: PW }],
    ['Beobachter', beobachter],
  ] as const) {
    const { viewport, ergebnis } = await mitHandy(
      browser,
      browserName,
      konto,
      `/einsaetze/${einsatzId}/einsatzdaten/bericht`,
      async (p) => {
        const lage = p.locator('[data-lfh="einsatzbericht-block-lage"]');
        // Vorbedingung: das Verzeichnis trägt den langen, untrennbaren Namen.
        await expect(lage.locator('td', { hasText: /^Administrator$/ })).toHaveCount(1);
        // Die Personenbilanz steht gegliedert (die Zahlen selbst prüft `verdichtung.test.ts`).
        const personen = p
          .locator('[data-lfh="einsatzbericht-block-bilanz"] section')
          .filter({ has: p.getByRole('heading', { level: 4, name: 'Personen', exact: true }) });
        await expect(personen.getByRole('heading', { level: 5 })).toHaveText([
          'Nach Sichtung',
          'Nach Personenstatus',
          'Nach Verbleib',
        ]);
        return lage.evaluate((el) => {
          const kopf = Array.from(el.querySelectorAll('th')).find(
            (th) => th.textContent === 'Freigegeben von',
          )!;
          const wert = Array.from(el.querySelectorAll('td')).find(
            (td) => td.textContent === 'Administrator',
          )!;
          return {
            kopfRechts: kopf.getBoundingClientRect().right,
            wertRechts: wert.getBoundingClientRect().right,
          };
        });
      },
    );
    erwarteHandyBreite(wer, viewport);
    expect
      .soft(ergebnis.kopfRechts, `${wer}: „Freigegeben von“ im Bild`)
      .toBeLessThanOrEqual(viewport.innerWidth);
    expect
      .soft(ergebnis.wertRechts, `${wer}: „Administrator“ im Bild`)
      .toBeLessThanOrEqual(viewport.innerWidth);
  }
});
