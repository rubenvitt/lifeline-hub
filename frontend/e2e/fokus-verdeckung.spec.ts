import { expect, request, test, type Locator, type Page } from '@playwright/test';
import { dialogSteht } from './dialog-kern';
import { waehleIn } from './auswahl-kern';
import {
  detailBereit,
  seedEinheitPersonalGesperrt,
  einheitMitZuordnungen,
  checkGesperrtReady,
  zuordnungTargetsGesperrt,
  kopfFelder,
  zeilenAusloeser,
  zuordnungsKarte,
  zuordnungsZiele,
  zeigeReiter,
  type EinheitReiter,
} from './einheit-fixture';
import { pruefeFokusVerdeckung, type Verdeckungsbefund } from './fokus-kern';
import { SPERR_SZENARIEN, seedKraefteGesperrt, sperrzweigSteht } from './kraefte-sperre-fixture';
import { einsatzAnlegen, einsatzPerApi as einsatzOhneDialog } from './einsatz-kern';
import { seedeVorlage } from './vorlage-kern';
import { seedPlanung, waitForPlanung, waitForRaster } from './planung-kern';
import { oeffneBaukasten, waehleWerkzeug } from './leisten-kern';
import { anmeldenPerApi } from './anmelde-kern';
import { waehleAnhaenge } from './etb-kern';
import { benutzerAnlegen, mitgliedEintragen } from './rollen-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Prüflisten-Zeile Z13 der Bedien-Leitlinie — WCAG 2.4.11 „Focus Not Obscured (Minimum)":
 * ein fokussiertes Ziel darf nicht VOLLSTÄNDIG von autoreneigenem Inhalt verdeckt sein.
 * Gemessen an stehenden Kopfzeilen, fixierten Spalten, angepinnten Leisten und
 * Kartenaufbauten; jsdom rechnet kein Layout, deshalb im Browser.
 *
 * Der Messkern liegt in `./fokus-kern`; sein Selbstbeweis (erster Test) ist die Gegenprobe,
 * ohne die „grün" nichts belegt.
 *
 * Seeding per `page.request` (teilt den Cookie-Jar des Kontexts).
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

test('Selbstbeweis: der Messkern meldet eine erfundene Verdeckung', async ({ page }) => {
  // Der Messkern braucht einen Fall, der rot ist, solange er falsch rechnet — unabhängig von
  // jeder Produktfläche.
  await anmelden(page, { startseite: false });
  await page.setViewportSize({ width: 390, height: 400 });
  await page.goto('/admin/benutzer');
  await expect(page.locator('tr.ant-table-row').first()).toBeVisible();

  await page.addStyleTag({
    content: `.e2e-verdecker { position: fixed; inset-block-start: 0; inset-inline: 0;
                                block-size: 100vh; background: #000; z-index: 2000; }`,
  });
  await page.evaluate(() =>
    document.body.append(
      Object.assign(document.createElement('div'), { className: 'e2e-verdecker' }),
    ),
  );

  const probe = await pruefeFokusVerdeckung(page, 10);
  expect(
    probe.stoppsGesamt,
    'Vorbedingung: der Durchlauf muss überhaupt irgendwo landen',
  ).toBeGreaterThan(0);
  expect(
    probe.verdeckt.length,
    `der Messkern muss eine echte Verdeckung finden (${probe.stoppsGesamt} Stopps, ` +
      `${probe.fixierteKandidaten} fixierte Kandidaten)`,
  ).toBeGreaterThan(0);
});

test('Selbstbeweis (LFH-373): Zusatzkandidaten machen einen ABSOLUTEN Verdecker sichtbar — ohne sie nicht', async ({
  page,
}) => {
  // Kartenaufbauten sind `position: absolute`, die Vorgabe des Kerns wertet nur
  // `sticky|fixed`. Belegt beide Hälften des Opt-ins: MIT `zusatzKandidaten` findet der Kern
  // die Verdeckung, OHNE nicht — die Vorgabe enthält die Option also nicht still mit.
  await anmelden(page, { startseite: false });
  await page.setViewportSize({ width: 390, height: 400 });
  // Der Devtools-Knopf (nur DEV-Build) liegt bei 390 × 400 im Tab-Umlauf und wäre ein Befund,
  // den es im Betrieb nicht gibt; die Aussage „ohne Zusatzkandidat leer“ hinge sonst an ihm.
  await ohneDevtoolsKnopf(page);

  const laufMitAttrappe = async (optionen?: { zusatzKandidaten: string[] }) => {
    await page.goto('/admin/benutzer');
    await expect(page.locator('tr.ant-table-row').first()).toBeVisible();
    // Der Lauf beginnt hinter dem Sprunglink zum Inhalt (nufmon70): er liegt mit Fokus über dem
    // Kopf und darum ganz in dessen Rechteck; unter der Attrappe (z-index 2000) wäre er ein
    // Befund der Attrappe, nicht der Vorgabe. Seine Verdeckung misst `e2e/sprung-zum-inhalt.spec.ts`.
    await page.locator('[data-lfh="sprung-zum-inhalt"]').focus();
    // Über das GANZE Dokument, sonst hinge der Befund an der Scrollposition.
    await page.evaluate(() => {
      const hoehe = document.scrollingElement!.scrollHeight;
      document.body.append(
        Object.assign(document.createElement('div'), {
          className: 'e2e-absolut-verdecker',
          style: `position:absolute;top:0;left:0;width:100%;height:${hoehe}px;background:#000;z-index:2000`,
        }),
      );
    });
    return pruefeFokusVerdeckung(page, 10, 'Tab', optionen);
  };

  const ohne = await laufMitAttrappe();
  const mit = await laufMitAttrappe({ zusatzKandidaten: ['.e2e-absolut-verdecker'] });
  expect(mit.stoppsGesamt, 'Vorbedingung: der Durchlauf muss irgendwo landen').toBeGreaterThan(0);
  expect(
    mit.verdeckt.length,
    `mit Zusatzkandidat muss der Kern die absolute Attrappe finden (${mit.stoppsGesamt} Stopps)`,
  ).toBeGreaterThan(0);
  expect(
    ohne.verdeckt,
    'ohne Zusatzkandidat bleibt der absolute Verdecker unsichtbar — die Vorgabe ist unverändert',
  ).toEqual([]);
});

test('Selbstbeweis (LFH-811): `beschnitt` meldet ein ganz abgeschnittenes Ziel — ohne die Option nicht', async ({
  page,
}) => {
  // Ein Band, das Höhe abgibt und in sich rollt, verdeckt nicht, es SCHNEIDET AB. Die Attrappe
  // ist ein Knopf in einer Hülle ohne Höhe mit `overflow: hidden`, als erstes Tabulaturziel.
  await anmelden(page, { startseite: false });
  await page.setViewportSize({ width: 390, height: 400 });

  const laufMitAttrappe = async (optionen?: { beschnitt: boolean }) => {
    await page.goto('/admin/benutzer');
    await expect(page.locator('tr.ant-table-row').first()).toBeVisible();
    await page.evaluate(() => {
      // Am unteren Fensterrand: oben klebt seit LLH-1728 auch am Handy der Kopf, und eine Attrappe
      // bei (0,0) läge hinter ihm, statt nur abgeschnitten zu sein.
      const huelle = Object.assign(document.createElement('div'), {
        style: 'position:fixed;left:0;bottom:0;overflow:hidden;height:0',
      });
      const knopf = Object.assign(document.createElement('button'), { textContent: 'Attrappe' });
      knopf.setAttribute('data-e2e-fokus', 'attrappe');
      huelle.append(knopf);
      document.body.prepend(huelle);
      (document.activeElement as HTMLElement | null)?.blur();
    });
    return pruefeFokusVerdeckung(page, 1, 'Tab', optionen);
  };

  const ohne = await laufMitAttrappe();
  const mit = await laufMitAttrappe({ beschnitt: true });
  // Vorbedingung für BEIDE Hälften: der eine Tab landet auf der Attrappe.
  expect(ohne.besuchteZiele, 'ohne: der Tab landet auf der Attrappe').toEqual(['attrappe']);
  expect(mit.besuchteZiele, 'mit: der Tab landet auf der Attrappe').toEqual(['attrappe']);
  expect(mit.verdeckt.join('\n'), 'mit `beschnitt` findet der Kern die Attrappe').toMatch(
    /Attrappe.*abgeschnitten/,
  );
  expect(ohne.verdeckt, 'ohne `beschnitt` bleibt die Vorgabe unverändert').toEqual([]);
});

test('Katalogtabelle: Tabulaturdurchlauf hinter stehender Kopfzeile und fixierter erster Spalte', async ({
  page,
}) => {
  await anmelden(page);

  // `/admin/benutzer` statt einer kleinen Stammdatenliste: erst sechs Spalten geben der
  // fixierten Spalte einen waagerechten Bildlaufweg.
  //
  // Lange Anzeigenamen (≥ 35 Zeichen) sind der scharfe Fall (LFH-819): ohne gedeckelte
  // Namensspalte wächst die fixierte Spalte mit dem längsten Namen, und auf 390 px landet
  // „Bearbeiten" beim Tabben vollständig darunter. Kurze Namen machten den Lauf trivial grün.
  const LAUF = Date.now();
  const LANGER_NAME = 'Maximiliane Kirchgassner-Wohlfahrt';
  for (let i = 0; i < 8; i += 1) {
    const antwort = await page.request.post('/api/users', {
      data: {
        anzeigename: `${LANGER_NAME} ${i}`,
        benutzername: `e2e-fokus-${LAUF}-${i}`,
        passwort: 'e2e-fokus-pw-123',
      },
    });
    expect(
      antwort.ok(),
      `Seeding Benutzer ${i}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
  }

  // Höhe bewusst verkürzt: die Bildlaufreserve ist die Vorbedingung dieses Nachweises.
  await page.setViewportSize({ width: 390, height: 400 });
  // Ohne den Devtools-Knopf (nur DEV-Build): der Umlauf erreicht ihn am Ende der Seite.
  await ohneDevtoolsKnopf(page);
  await page.goto('/admin/benutzer');

  /**
   * MINDESTENS 9 Zeilen (8 gesät + Harness-Admin), nicht genau 9: die Benutzerliste ist
   * global und die Temp-DB lebt über den ganzen Lauf, jede Wiederholung sät acht weitere.
   * Gebraucht wird nur die Untergrenze, sie trägt die Bildlaufreserve.
   */
  // `expect.poll` statt `count()`: die Liste steht erst nach ihrem Abruf (in CI mit
  // „Received: 0" gesehen).
  await expect
    .poll(() => page.locator('tr.ant-table-row').count(), {
      message: 'Vorbedingung: mindestens 8 gesäte Zeilen + Harness-Admin',
    })
    .toBeGreaterThanOrEqual(9);

  // Auf die langen Namen verengen: die Liste blättert ab 50 Zeilen nach `id`, und in der vollen
  // Suite stünden die gesäten Zeilen sonst womöglich erst auf Seite 2. Der Fokus bleibt im
  // Suchfeld, der Durchlauf beginnt also unmittelbar vor der Tabelle.
  await page.getByPlaceholder('Name oder Benutzername').fill('Kirchgassner');

  // ── VORBEDINGUNGEN. Ohne sie ist „0 verdeckte Ziele" trivial wahr.
  // Jede Zeile trägt einen langen Namen in der fixierten Spalte (LFH-819); mindestens acht, weil
  // die Liste über Wiederholungen nur wächst.
  const zeilen = page.locator('tr.ant-table-row');
  const langeNamen = zeilen.locator('td.ant-table-cell-fix').filter({ hasText: LANGER_NAME });
  await expect
    .poll(() => langeNamen.count(), {
      message: 'Vorbedingung: die fixierte Spalte trägt die langen Anzeigenamen',
    })
    .toBeGreaterThanOrEqual(8);
  await expect(zeilen, 'Vorbedingung: die Suche lässt nur die langen Namen stehen').toHaveCount(
    await langeNamen.count(),
  );
  const kopf = page.locator('.ant-table-sticky-holder');
  await expect(kopf).toHaveCount(1);
  await expect(kopf, 'Vorbedingung: die Kopfzeile muss überhaupt stehen').toHaveCSS(
    'position',
    'sticky',
  );
  const kopfHoehe = (await kopf.boundingBox())!.height;
  const reserve = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(
    reserve,
    `Vorbedingung: die Bildlaufreserve (${reserve}px) muss die Kopfzeile (${kopfHoehe}px) überschreiten — ` +
      'sonst kann keine Zeile unter den Kopf wandern und die Aussage ist leer',
  ).toBeGreaterThan(kopfHoehe);

  // Wirklich unter den Kopf scrollen; am Dokumentanfang trifft der Lauf die Fixierung nicht.
  await page.evaluate((z) => window.scrollTo(0, z), Math.round(reserve / 2));

  const ergebnis = await pruefeFokusVerdeckung(page, 60);
  expect(
    ergebnis.fixierteKandidaten,
    'Vorbedingung: es muss mindestens einen fixierten Knoten geben, hinter dem etwas liegen KÖNNTE',
  ).toBeGreaterThan(0);
  expect(
    ergebnis.stoppsInTabelle,
    `Vorbedingung: der Durchlauf muss überhaupt in der Tabelle landen (${ergebnis.stoppsGesamt} Stopps gesamt) — ` +
      'eine Tabelle ohne fokussierbare Zellen wäre grün, indem der Durchlauf an ihr vorbeiläuft',
  ).toBeGreaterThanOrEqual(4);

  expect(
    ergebnis.verdeckt,
    `Fokusziele vollständig verdeckt:\n${ergebnis.verdeckt.join('\n')}`,
  ).toEqual([]);

  test.info().annotations.push({
    type: 'messwert',
    description:
      `Katalogtabelle 390×400: ${ergebnis.stoppsGesamt} Stopps, davon ${ergebnis.stoppsInTabelle} ` +
      `in der Tabelle, ${ergebnis.fixierteKandidaten} fixierte Knoten, Reserve ${reserve}px, ` +
      `Kopf ${kopfHoehe}px`,
  });
});

test('Datensicht-Tabellenzweig: Tabulaturdurchlauf hinter Werkzeugzeile, Kopfzeile und fixierter Spalte', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Fokus B2 ${Date.now()}`);
  for (let i = 0; i < 12; i += 1) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/personnel`, {
      data: {
        adhoc: {
          name: `Kirchgassner-Wohlfahrt, Maximiliane ${i}`,
          funktion: 'Abschnittsleitung Technische Hilfeleistung',
          traegerorganisation: 'Freiwillige Feuerwehr Musterstadt-Nordwest',
        },
      },
    });
    expect(
      antwort.ok(),
      `Seeding Kraft ${i}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
  }

  // 1366 px, damit der TABELLENZWEIG läuft (`form="auto"` schaltet unter `md` auf Karten);
  // Höhe verkürzt für die Bildlaufreserve.
  await page.setViewportSize({ width: 1366, height: 520 });
  await page.goto(`/einsaetze/${einsatzId}/personal`);

  // Belegt, dass hier wirklich der Tabellenzweig gemessen wird und nicht der Kartenzweig.
  await expect(page.locator('.ant-table')).toHaveCount(1);
  await expect(page.locator('[data-lfh="datensicht-karte"]')).toHaveCount(0);
  await expect(page.locator('tr.ant-table-row')).toHaveCount(12);

  const kopf = page.locator('.ant-table-sticky-holder');
  await expect(kopf).toHaveCSS('position', 'sticky');
  const kopfHoehe = (await kopf.boundingBox())!.height;
  const reserve = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(
    reserve,
    `Vorbedingung: Bildlaufreserve (${reserve}px) über Kopfhöhe (${kopfHoehe}px)`,
  ).toBeGreaterThan(kopfHoehe);
  await page.evaluate((z) => window.scrollTo(0, z), Math.round(reserve / 2));

  const ergebnis = await pruefeFokusVerdeckung(page, 60);
  expect(ergebnis.fixierteKandidaten, 'Vorbedingung: fixierte Knoten vorhanden').toBeGreaterThan(0);
  // Höher als in der Katalogtabelle: Spaltenschalter, Suchfeld, Filter und Sortierauslöser
  // kommen als Fokusziele dazu. Eine zu niedrige Schwelle ließe einen streifenden Lauf durch.
  expect(
    ergebnis.stoppsInTabelle,
    `Vorbedingung: Durchlauf muss in der Tabelle landen (${ergebnis.stoppsGesamt} Stopps gesamt)`,
  ).toBeGreaterThanOrEqual(8);

  expect(
    ergebnis.verdeckt,
    `Fokusziele vollständig verdeckt:\n${ergebnis.verdeckt.join('\n')}`,
  ).toEqual([]);

  test.info().annotations.push({
    type: 'messwert',
    description:
      `Datensicht 1366×520: ${ergebnis.stoppsGesamt} Stopps, davon ${ergebnis.stoppsInTabelle} ` +
      `in der Tabelle, ${ergebnis.fixierteKandidaten} fixierte Knoten, Reserve ${reserve}px, ` +
      `Kopf ${kopfHoehe}px`,
  });
});

/**
 * Rechts fixierte Aktionsspalte (LLH-1789, Spec `einsatztauglichkeit-layout`, „Kein Fokusziel
 * vollständig verdeckt“): vorwärts durch die Zeilen der Fahrzeugliste getabbt, liegt kein Ziel
 * einer rollenden Spalte ganz hinter dem fixierten ⋮. Tablet quer im Handschuh-Betrieb: dort läuft
 * die Tabelle waagerecht über.
 */
test('Datensicht: kein Fokusziel verschwindet hinter der rechts fixierten Aktionsspalte (1024 × 600, handschuh)', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Fokus Aktion ${Date.now()}`);
  for (let i = 0; i < 8; i += 1) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/vehicles`, {
      data: {
        adhoc: {
          funkrufname: `Florian Musterstadt-Nordwest 44/${i}`,
          kennzeichen: `MU-NW 46${i}`,
        },
      },
    });
    expect(antwort.ok(), `Seeding Fahrzeug ${i}: ${antwort.status()}`).toBeTruthy();
  }
  await page.addInitScript(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
  await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');
  await expect(page.locator('tr.ant-table-row')).toHaveCount(8);
  const ueber = await page
    .locator('.ant-table-body, .ant-table-content')
    .first()
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(ueber, 'Vorbedingung: die Tabelle läuft waagerecht über').toBeGreaterThan(0);
  await expect(page.locator('th.ant-table-cell-fix-end, th.ant-table-cell-fix-right')).toHaveCount(
    1,
  );

  const ergebnis = await pruefeFokusVerdeckung(page, 70);
  expect(
    ergebnis.stoppsInTabelle,
    `Vorbedingung: Durchlauf muss in der Tabelle landen (${ergebnis.stoppsGesamt} Stopps)`,
  ).toBeGreaterThanOrEqual(8);
  expect(
    ergebnis.verdeckt,
    `Fokusziele vollständig verdeckt:\n${ergebnis.verdeckt.join('\n')}`,
  ).toEqual([]);
});

/**
 * Die sticky Speicherleiste der Einstellungs-Sektionen: eine am unteren Rand verankerte
 * Leiste über einem langen Formular. „Verhalten" ist der scharfe Fall — das letzte von neun
 * Feldern steht unmittelbar über der Leiste.
 */
test('Einstellungen: Tabulaturdurchlauf unter der sticky Speicherleiste', async ({ page }) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzOhneDialog(page, `Fokus Einstellungen ${Date.now()}`);

  // Ohne Bildlaufreserve klebt die Leiste am Seitenende statt über dem Inhalt.
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto(`/einsaetze/${einsatzId}/einstellungen/verhalten`);
  await expect(page.getByLabel('Präfix ETB')).toBeVisible();

  const reserve = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(reserve, 'Vorbedingung: die Seite muss überhaupt scrollen').toBeGreaterThan(0);

  const ergebnis = await pruefeFokusVerdeckung(page, 40);

  expect(
    ergebnis.fixierteKandidaten,
    'Vorbedingung: die sticky Speicherleiste muss im Baum stehen',
  ).toBeGreaterThanOrEqual(1);

  expect(
    ergebnis.stoppsGesamt,
    'Vorbedingung: der Durchlauf muss die Formularfelder erreichen',
  ).toBeGreaterThanOrEqual(8);

  expect(
    ergebnis.verdeckt,
    `Fokusziele vollständig verdeckt:\n${ergebnis.verdeckt.join('\n')}`,
  ).toEqual([]);

  test.info().annotations.push({
    type: 'messwert',
    description:
      `Einstellungen/verhalten 390×420: ${ergebnis.stoppsGesamt} Stopps, ` +
      `${ergebnis.fixierteKandidaten} fixierte Knoten, Reserve ${reserve}px`,
  });
});

/**
 * LFH-952 (D3): ab `md` klebt der Kopf. Rückwärts getabbt rollt der Browser ein Ziel an den
 * oberen Rand — ohne Fokusabstand genau HINTER den Kopf, und ein Ziel, das schon ganz hinter ihm
 * im Fenster liegt, rollt Chromium gar nicht (gemessen, D3 in
 * `openspec/changes/archive/2026-10-06-lfh-952-app-rahmen-stehen-bleiben/design.md`). Den Abstand trägt
 * `scroll-padding-block-start` am Dokument (`index.css`).
 *
 * Eigene Messung statt `pruefeFokusVerdeckung`: dessen `stoppsBeruehrt` zählt jede klebende
 * Fläche (Speicherleiste unten, Rail-Gruppe), die Vorbedingung hier ist aber genau der Kopf.
 *
 * Mutationsproben (06.10.2026, Chromium): `scroll-padding-block-start: 0px` statt der Rahmenhöhe
 * → der erste Test rot (vier Ziele hinter dem Kopf); die `:has`-Ausnahme auf einen leeren
 * Selektor → der zweite rot (der Fokus auf den Einsatzwechsler rollt die Seite von 158 auf 0).
 */
async function kopfStopp(page: Page) {
  return page.evaluate(() => {
    const kopf = document.querySelector('[data-lfh="rahmen-kopf"]')!;
    const fokus = document.activeElement as HTMLElement | null;
    const kr = kopf.getBoundingClientRect();
    if (!fokus || fokus === document.body) return null;
    const r = fokus.getBoundingClientRect();
    return {
      ziel: `${fokus.tagName.toLowerCase()}[${(fokus.getAttribute('aria-label') ?? fokus.textContent ?? '').trim().slice(0, 30)}]`,
      oben: r.top,
      unten: r.bottom,
      hoehe: r.height,
      kopfUnten: kr.bottom,
      // Der Sprunglink zum Inhalt liegt mit Fokus `fixed` ÜBER dem Kopf (nufmon70 D4) und zählt
      // wie ein Ziel im Kopf; dass er nicht verdeckt ist, misst `e2e/sprung-zum-inhalt.spec.ts`.
      imKopf: kopf.contains(fokus) || fokus.closest('[data-lfh="sprung-zum-inhalt"]') != null,
      scrollY: window.scrollY,
    };
  });
}

test('Kopf (LFH-952): rückwärts getabbt verschwindet kein Ziel hinter dem klebenden Kopf', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzOhneDialog(page, `Fokus Kopf ${Date.now()}`);
  await page.setViewportSize({ width: 1366, height: 520 });
  await page.goto(`/einsaetze/${einsatzId}/einstellungen/verhalten`);
  await expect(page.getByLabel('Präfix ETB')).toBeVisible();

  const kopf = page.locator('[data-lfh="rahmen-kopf"]');
  await expect(kopf, 'Vorbedingung: der Kopf klebt').toHaveCSS('position', 'sticky');
  const kopfHoehe = (await kopf.boundingBox())!.height;
  const reserve = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(
    reserve,
    `Vorbedingung: die Bildlaufreserve (${reserve}px) übersteigt den Kopf (${kopfHoehe}px)`,
  ).toBeGreaterThan(kopfHoehe);

  // Ans Seitenende und von dort rückwärts: jedes Ziel kommt von oben ins Bild.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.getByRole('button', { name: 'Speichern', exact: true }).focus();

  const verdeckt: string[] = [];
  let buendig = 0;
  let stopps = 0;
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const s = await kopfStopp(page);
    if (!s || s.hoehe === 0 || s.imKopf) continue;
    stopps += 1;
    // Vollständig hinter dem Kopf: die Unterkante liegt nicht unter ihm.
    if (s.unten <= s.kopfUnten) verdeckt.push(`${s.ziel} bei ${Math.round(s.oben)}`);
    if (Math.abs(s.oben - s.kopfUnten) <= 2) buendig += 1;
  }

  expect(stopps, 'Vorbedingung: der Lauf erreicht die Formularziele').toBeGreaterThanOrEqual(8);
  expect(
    buendig,
    'Vorbedingung: mindestens ein Ziel wurde bis an den Kopf gerollt — sonst kam keins in seine Nähe',
  ).toBeGreaterThan(0);
  expect(verdeckt, `Ziele hinter dem Kopf:\n${verdeckt.join('\n')}`).toEqual([]);

  test.info().annotations.push({
    type: 'messwert',
    description: `Kopf 1366×520: ${stopps} Stopps, ${buendig} bündig unter dem Kopf (${kopfHoehe}px), Reserve ${reserve}px`,
  });
});

test('Kopf (LFH-952): Tab durch den klebenden Kopf rollt die Seite nicht', async ({ page }) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzOhneDialog(page, `Fokus Kopf Tab ${Date.now()}`);
  await page.setViewportSize({ width: 1366, height: 520 });
  await page.goto(`/einsaetze/${einsatzId}/einstellungen/verhalten`);
  await expect(page.getByLabel('Präfix ETB')).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 200));
  const vorher = await page.evaluate(() => window.scrollY);
  expect(vorher, 'Vorbedingung: die Seite ist gerollt').toBeGreaterThan(0);

  // Erstes Ziel im Kopf: der Einsatzwechsler.
  await page.locator('[data-lfh="rahmen-kopf"] button').first().focus();
  let imKopf = 0;
  for (let i = 0; i < 6; i += 1) {
    const s = await kopfStopp(page);
    if (s?.imKopf) {
      imKopf += 1;
      expect(s.scrollY, `Fokus auf ${s.ziel} rollt die Seite`).toBe(vorher);
    }
    await page.keyboard.press('Tab');
  }
  expect(imKopf, 'Vorbedingung: der Lauf bleibt mehrere Stopps im Kopf').toBeGreaterThanOrEqual(3);
});

/**
 * LFH-475 (Nachzug N2 aus LFH-346 · C11): die zwei sticky Speicherleisten, die C11 gebaut hat;
 * dazu die Leisten im Bearbeiten-Modus von Schaden- und Tier-Detail (LLH-1101).
 * Dieselbe Stilfunktion wie oben (`speicherLeisteStil`) belegt nur die GEOMETRIE der Leiste,
 * nicht die Tabulaturordnung über DIESEN Formularen — deshalb je Route ein eigener Lauf.
 *
 * Drei Vorbedingungen, ohne die „0 verdeckte Ziele" trivial wahr ist, und jede bricht den Test:
 * Bildlaufreserve > 0 (sonst klebt die Leiste am Seitenende statt über dem Inhalt), die Leiste
 * steht `sticky` im Baum, ≥ 8 Tabulator-Stopps IM Formular (Stopps der Navigation zählen nicht).
 * Zusätzlich muss jedes Bedienziel des Formulars besucht werden, auch das Speichern selbst.
 *
 * Bei 390 px war der Lauf auf BEIDEN Routen rot (ein Feld ganz hinter der Leiste), bis
 * `useSpeicherLeiste` den Fokusabstand mitbrachte (`components/speicherLeiste.ts`).
 */
async function speicherleisteFokusBereit(page: Page, ersteFeld: string) {
  const leiste = page
    .locator('form [data-lfh="speicherleiste"]')
    .filter({ has: page.getByRole('button', { name: 'Speichern', exact: true }) });
  await expect(leiste, 'Vorbedingung: die Speicherleiste steht im Formular').toHaveCount(1);
  await expect(leiste, 'Vorbedingung: die Speicherleiste muss stehen').toHaveCSS(
    'position',
    'sticky',
  );
  await leiste.evaluate((el) => el.classList.add('e2e-speicherleiste'));

  // Jedes Bedienziel des Formulars trägt eine Kennung; `besuchteZiele` belegt den Besuch.
  const formular = leiste.locator('xpath=ancestor::form[1]');
  await expect(formular).toHaveCount(1);
  const ziele = await formular.evaluate((form) => {
    form.classList.add('e2e-formular');
    const kennungen: string[] = [];
    const kandidaten = form.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"]), textarea, button, [tabindex]',
    );
    for (const el of Array.from(kandidaten)) {
      const r = el.getBoundingClientRect();
      if (el.tabIndex < 0 || (el as HTMLInputElement).disabled) continue;
      if (r.width === 0 && r.height === 0) continue;
      const kennung = `${kennungen.length}:${(el.getAttribute('aria-label') ?? el.id) || el.tagName}`;
      el.setAttribute('data-e2e-fokus', kennung);
      kennungen.push(kennung);
    }
    return kennungen;
  });

  const reserve = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(
    reserve,
    'Vorbedingung: die Seite muss scrollen, sonst klebt die Leiste am Seitenende',
  ).toBeGreaterThan(0);

  // Start unmittelbar VOR dem ersten Feld: `Tab` führt dann in das Formular hinein, statt die
  // Schritte in der Navigation zu verbrauchen.
  await page.getByLabel(ersteFeld, { exact: true }).focus();
  // Die Leiste steht während der Eingabe tatsächlich über dem Inhalt, nicht erst am Seitenende.
  await expect(leiste, 'Vorbedingung: die Leiste steht beim ersten Feld im Bild').toBeInViewport();
  await page.keyboard.press('Shift+Tab');
  return { ziele, reserve };
}

/**
 * Eine Route mit Speicherleiste: `seite` sät und liefert den Pfad, `vorbereiten` öffnet nach dem
 * Laden den Zustand mit Leiste (Bearbeiten-Modus der Detailseiten, LLH-1101).
 */
interface LeistenRoute {
  name: string;
  feld: string;
  seite: (page: Page) => Promise<string>;
  vorbereiten?: (page: Page) => Promise<void>;
}

/** Ein frischer Einsatz über die API (die Oberfläche prüft hier niemand, `e2e/AGENTS.md`). */
async function einsatzPerApi(page: Page): Promise<number> {
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E-FOKUS Einsatz ${Date.now()}` },
  });
  expect(antwort.ok(), `Seeding Einsatz: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return ((await antwort.json()) as { id: number }).id;
}

async function bearbeitenOeffnen(page: Page) {
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
}

const LEISTEN_ROUTEN: LeistenRoute[] = [
  {
    name: 'Fahrzeug-Detailseite',
    feld: 'Funkrufname',
    seite: async (page: Page) => {
      const antwort = await page.request.post('/api/vehicles', {
        data: { funkrufname: `E2E-FOKUS ${Date.now()}`, fahrzeugtyp: 'LF 20' },
      });
      expect(
        antwort.ok(),
        `Seeding Fahrzeug: ${antwort.status()} ${await antwort.text()}`,
      ).toBeTruthy();
      const { id } = (await antwort.json()) as { id: number };
      return `/admin/stammdaten/fahrzeuge/${id}`;
    },
  },
  {
    // LLH-1042: unter dem Formular stehen Untereinheiten, Fahrzeuge und Stammbesetzung; die
    // Seite scrollt also auch ohne lange Felder.
    name: 'Einheiten-Vorlage-Detailseite',
    feld: 'Name',
    seite: async (page: Page) => {
      const typen = (await (await page.request.get('/api/unit-types')).json()) as {
        id: number;
      }[];
      const antwort = await page.request.post('/api/unit-templates', {
        data: { name: `E2E-FOKUS Vorlage ${Date.now()}`, typ_id: typen[0].id },
      });
      expect(
        antwort.ok(),
        `Seeding Einheiten-Vorlage: ${antwort.status()} ${await antwort.text()}`,
      ).toBeTruthy();
      const { id } = (await antwort.json()) as { id: number };
      return `/admin/stammdaten/einheiten/${id}`;
    },
  },
  {
    name: 'Einsatz-Vorgaben',
    feld: 'Aufbewahrungs-Dauer (Tage)',
    seite: async () => '/admin/einstellungen/einsatz',
  },
  {
    // LLH-1101: der Bearbeiten-Modus trägt „Speichern“ und „Abbrechen“ in der Leiste. Ohne
    // Koordinate, damit „Auf Karte verorten“ im Formular steht: mit den fünf Feldern und beiden
    // Knöpfen sind das genau die acht Stopps der Vorbedingung.
    name: 'Schaden-Detailseite',
    feld: 'Typ',
    seite: async (page: Page) => {
      const einsatzId = await einsatzPerApi(page);
      const antwort = await page.request.post(`/api/incidents/${einsatzId}/damages`, {
        data: { typ: 'sachschaden', ausmass: 'gering', ort: 'Fokusprobe Keller' },
      });
      expect(
        antwort.ok(),
        `Seeding Schaden: ${antwort.status()} ${await antwort.text()}`,
      ).toBeTruthy();
      const { id } = (await antwort.json()) as { id: number };
      return `/einsaetze/${einsatzId}/schaeden/${id}`;
    },
    vorbereiten: bearbeitenOeffnen,
  },
  {
    name: 'Tier-Detailseite',
    feld: 'Rufname',
    seite: async (page: Page) => {
      const einsatzId = await einsatzPerApi(page);
      const antwort = await page.request.post(`/api/incidents/${einsatzId}/animals`, {
        data: { spezies: 'hund', rufname: 'Rex' },
      });
      expect(
        antwort.ok(),
        `Seeding Tier: ${antwort.status()} ${await antwort.text()}`,
      ).toBeTruthy();
      const { id } = (await antwort.json()) as { id: number };
      return `/einsaetze/${einsatzId}/tiere/${id}`;
    },
    vorbereiten: bearbeitenOeffnen,
  },
];

for (const { name, feld, seite, vorbereiten } of LEISTEN_ROUTEN) {
  for (const viewport of [
    { width: 390, height: 420 },
    { width: 1366, height: 520 },
  ]) {
    test(`${name} (LFH-475): Tabulaturdurchlauf unter der sticky Speicherleiste bei ${viewport.width}px`, async ({
      page,
    }) => {
      await anmelden(page, { startseite: false });
      const pfad = await seite(page);
      await page.setViewportSize(viewport);
      await page.goto(pfad);
      await vorbereiten?.(page);
      await expect(page.getByLabel(feld, { exact: true })).toBeVisible();

      const { ziele, reserve } = await speicherleisteFokusBereit(page, feld);
      const befund = await pruefeFokusVerdeckung(page, ziele.length + 4, 'Tab', {
        region: '.e2e-formular',
      });

      expect(
        befund.fixierteKandidaten,
        'Vorbedingung: mindestens ein sticky Knoten im Baum',
      ).toBeGreaterThanOrEqual(1);
      expect(
        befund.stoppsInRegion,
        `Vorbedingung: ≥ 8 Tabulator-Stopps im Formular (${befund.stoppsGesamt} gesamt)`,
      ).toBeGreaterThanOrEqual(8);
      expect(
        befund.besuchteZiele.sort(),
        'jedes Bedienziel des Formulars, das Speichern eingeschlossen, muss per Tab besucht werden',
      ).toEqual([...ziele].sort());

      expect(
        befund.verdeckt,
        `Fokusziele vollständig verdeckt:\n${befund.verdeckt.join('\n')}`,
      ).toEqual([]);

      test.info().annotations.push({
        type: 'messwert',
        description:
          `${name} ${viewport.width}×${viewport.height}: ${befund.stoppsInRegion} Stopps im ` +
          `Formular (${ziele.length} Ziele), ${befund.stoppsBeruehrt} an einem sticky Knoten, ` +
          `${befund.fixierteKandidaten} fixierte Knoten, Reserve ${reserve}px`,
      });
    });
  }
}

/**
 * Besuchsnachweise gehören zur Route, allgemeine Stopps zählen auch die Navigation. Seit LLH-1036
 * hat die Einheit-Ansicht keine sticky Speicherleiste mehr: jede Angabe ist ein Zeilenauslöser,
 * und verdecken können nur noch die festen Knoten des Rahmens.
 */
async function einheitFokusBereit(page: Page, dichte: string) {
  await anmelden(page);
  const { pfad, namen } = await einheitMitZuordnungen(page);
  await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
  await page.goto(pfad);
  await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
  await detailBereit(page);
  // Je Reiter (LLH-2542): nur der gezeigte Reiter hat Tabulatorstopps.
  const gruppen = new Map<EinheitReiter, { name: string; fokus: Locator }[]>([
    ['Angaben', kopfFelder(page).map(({ name, fokus }) => ({ name, fokus }))],
    ['Besatzung', []],
    ['Material', []],
  ]);
  for (const knopf of ['Einheit auflösen', 'Einheit stornieren']) {
    gruppen.get('Angaben')!.push({
      name: knopf,
      fokus: zuordnungsKarte(page, 'Einheit auflösen oder stornieren').getByRole('button', {
        name: knopf,
        exact: true,
      }),
    });
  }
  for (const { name, fokus, reiter } of zuordnungsZiele(page, namen).ziele) {
    gruppen.get(reiter)!.push({ name, fokus });
  }
  await markiereJeReiter(page, gruppen);
  return {
    gruppen: [...gruppen].map(([reiter, ziele]) => ({
      reiter,
      ziele: ziele.map(({ name }) => name),
    })),
    ziele: gruppen.get('Angaben')!.map(({ name }) => name),
  };
}

/** Markiert die Ziele je Reiter, solange er gezeigt ist; endet auf „Angaben“. */
async function markiereJeReiter(
  page: Page,
  gruppen: Map<EinheitReiter, { name: string; fokus: Locator }[]>,
) {
  for (const [reiter, ziele] of gruppen) {
    await zeigeReiter(page, reiter);
    for (const { name, fokus } of ziele) {
      await expect(fokus, name).toHaveCount(1);
      await fokus.evaluate((el, kennung) => el.setAttribute('data-e2e-fokus', kennung), name);
    }
  }
  await zeigeReiter(page, 'Angaben');
}

/** Startpunkt des Umlaufs: der Brotkrumen „Kräfte“ (LLH-2542, vorher „Einheiten“). */
function brotkrumenKraefte(page: Page): Locator {
  return page.getByRole('main').getByRole('link', { name: 'Kräfte', exact: true });
}

/**
 * Tabulatorstopps eines ganzen Umlaufs durch das Dokument: vom Brotkrumen „Einheiten“ über das
 * Inhaltsende hinaus durch Kopf, Rail und Modulpanel zurück in den Seitenkopf. Der Rahmen gehört
 * mit in den Lauf, seit kein Ziel der Rail mehr unter ihrem Fuß liegt (LLH-1241, LLH-1273).
 * Zu knapp gezählt fehlt ein Ziel in `besuchteZiele`, der Test wird also nicht still grün.
 */
async function stoppsEinUmlauf(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          'a[href], button, input, textarea, select, [tabindex]',
        ),
      ].filter(
        (el) =>
          el.tabIndex >= 0 &&
          !(el as HTMLButtonElement).disabled &&
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== 'hidden',
      ).length,
  );
}

for (const viewport of [
  { width: 1366, height: 520 },
  { width: 390, height: 420 },
]) {
  for (const dichte of ['kompakt', 'handschuh']) {
    test(`Einheit: alle Zeilen- und Zuordnungsziele frei bei ${viewport.width}px, ${dichte}`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      // Mit „Personal der Einheit übernehmen“ in der Fahrzeugzeile (LLH-1267) rollt das Menü der
      // Person bei 390 px an den unteren Rand, unter den Knopf der Devtools, den es nur im
      // DEV-Build gibt.
      await ohneDevtoolsKnopf(page);
      const { gruppen } = await einheitFokusBereit(page, dichte);
      // Keine Speicherleiste mehr, die während der Eingabe im Bild klebt (LLH-1036).
      await expect(
        page.getByRole('main').getByRole('button', { name: 'Speichern', exact: true }),
      ).toHaveCount(0);
      const messwerte: string[] = [];
      // Ein Umlauf je Reiter (LLH-2542).
      for (const { reiter, ziele } of gruppen) {
        await zeigeReiter(page, reiter);
        const stopps = await stoppsEinUmlauf(page);
        await brotkrumenKraefte(page).focus();
        const befund = await pruefeFokusVerdeckung(page, stopps, 'Tab', {
          region: 'nav[aria-label="Kategorien"]',
        });
        expect(
          befund.besuchteZiele.sort(),
          `${reiter}: jeder Zeilenauslöser und jede Zuordnungsaktion muss per Tab besucht werden`,
        ).toEqual([...ziele].sort());
        // Ab `lg` steht die Rail im Rahmen; der Umlauf muss sie erreicht haben (LLH-1241).
        if (viewport.width >= 992) {
          expect(befund.stoppsInRegion, 'der Lauf erreicht die Rail').toBeGreaterThan(0);
        }
        // Unter `md` rollt der Rahmen mit (LFH-952): ohne den Devtools-Knopf klebt dort nichts,
        // die Prüfung läuft gegen keinen Verdecker. Ab `md` klebt der Kopf, und er muss gezählt
        // sein.
        if (viewport.width >= 768) expect(befund.fixierteKandidaten).toBeGreaterThan(0);
        expect(befund.verdeckt, befund.verdeckt.join('\n')).toEqual([]);
        messwerte.push(
          `${reiter}: ${befund.besuchteZiele.length} Routenziele, ${befund.stoppsGesamt} Stopps, davon ${befund.stoppsInRegion} in der Rail, ${befund.verdeckt.length} Verdeckungen`,
        );
      }
      test.info().annotations.push({
        type: 'messwert',
        description: `${viewport.width}px ${dichte}: ${messwerte.join(' | ')}`,
      });
    });
  }
}

/**
 * Modulsperre per Override als eigene Achse (`e2e/AGENTS.md`, LFH-820; LLH-1270): ohne Freigabe
 * Personal stehen Fahrzeug und Person flach unter „Ohne Besatzung · Modul Personal gesperrt“. Der
 * Admin sät und sieht den Zweig nie; Beobachter und Führungspersonal tabben. Gezählt werden die
 * Ziele, die der Rolle bleiben; das gesperrte „Person zuordnen …“ ist kein Tabulatorstopp.
 */
for (const rolle of ['beobachter', 'fuehrungspersonal'] as const) {
  for (const viewport of [
    { width: 1366, height: 520 },
    { width: 390, height: 420 },
  ]) {
    test(`Einheit (${rolle === 'beobachter' ? 'Beobachter' : 'Führungspersonal'}, Modulsperre Personal): verbleibende Ziele frei bei ${viewport.width}px, kompakt und handschuh`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.setViewportSize(viewport);
      // Seit LLH-1722 trägt jedes Fahrzeug ein ⋮; bei 390 px landet ein Personen-⋮ dann unten
      // rechts unter dem Devtools-Knopf, den es nur im DEV-Build gibt. Ohne ihn hat die Seite bei
      // 390 px keinen angepinnten Verdecker; geprüft wird dort nur, dass jedes Ziel per Tab kommt.
      await ohneDevtoolsKnopf(page);
      await anmelden(page);
      const { pfad, namen } = await seedEinheitPersonalGesperrt(page, rolle);
      const messwerte: string[] = [];
      for (const dichte of ['kompakt', 'handschuh']) {
        await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
        await page.goto(pfad);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        await checkGesperrtReady(page, rolle);
        const gruppen = new Map<EinheitReiter, { name: string; fokus: Locator }[]>([
          [
            'Angaben',
            rolle === 'fuehrungspersonal'
              ? [
                  ...kopfFelder(page, { ohneNamen: true }).map(({ name, fokus }) => ({
                    name,
                    fokus,
                  })),
                  ...['Einheit auflösen', 'Einheit stornieren'].map((knopf) => ({
                    name: knopf,
                    fokus: zuordnungsKarte(page, 'Einheit auflösen oder stornieren').getByRole(
                      'button',
                      { name: knopf, exact: true },
                    ),
                  })),
                ]
              : [],
          ],
          ['Besatzung', []],
          ['Material', []],
        ]);
        for (const { name, fokus, reiter } of zuordnungTargetsGesperrt(page, namen, rolle).ziele) {
          gruppen.get(reiter)!.push({ name, fokus });
        }
        // Material: „Ausgeben“ und ⋮ statt „Lösen“ (LLH-1924); ohne Freigabe Personal weder
        // Menü der Person noch Wahl des Einheitsführers (LLH-2694), daher 19.
        expect([...gruppen.values()].flat()).toHaveLength(rolle === 'beobachter' ? 1 : 19);
        await markiereJeReiter(page, gruppen);
        const teile: string[] = [];
        for (const [reiter, ziele] of gruppen) {
          await zeigeReiter(page, reiter);
          const stopps = await stoppsEinUmlauf(page);
          await brotkrumenKraefte(page).focus();
          const befund = await pruefeFokusVerdeckung(page, stopps, 'Tab', {
            region: 'nav[aria-label="Kategorien"]',
          });
          expect(
            befund.besuchteZiele.sort(),
            `${dichte} ${reiter}: jedes verbleibende Ziel muss per Tab besucht werden`,
          ).toEqual(ziele.map(({ name }) => name).sort());
          if (viewport.width >= 992) {
            expect(befund.stoppsInRegion, 'der Lauf erreicht die Rail').toBeGreaterThan(0);
            expect(befund.fixierteKandidaten).toBeGreaterThan(0);
          }
          expect(befund.verdeckt, befund.verdeckt.join('\n')).toEqual([]);
          teile.push(
            `${reiter} ${befund.besuchteZiele.length} Routenziele, ${befund.stoppsGesamt} Stopps, ${befund.verdeckt.length} Verdeckungen`,
          );
        }
        messwerte.push(`${dichte}: ${teile.join(', ')}`);
      }
      test.info().annotations.push({
        type: 'messwert',
        description: `${viewport.width}px ${rolle}: ${messwerte.join(' | ')}`,
      });
    });
  }
}

/**
 * Sperrzweig der Kräfte-Seiten (LLH-1462), dieselbe Achse wie die Einheit-Ansicht darüber: ein
 * Nachbarmodul per Override gesperrt, Grund sichtbar, kein 403 (`kraefte-sperre-fixture.ts`). Ein
 * ganzer Umlauf je Seite; jedes freie Ziel der Rolle muss besucht werden, keins verschwindet. Ein
 * gesperrtes Ziel ist kein Tabulatorstopp und zählt nicht mit.
 */
for (const szenario of SPERR_SZENARIEN) {
  for (const seite of szenario.seiten) {
    for (const rolle of ['beobachter', 'fuehrungspersonal'] as const) {
      test(`${seite.name} (${rolle === 'beobachter' ? 'Beobachter' : 'Führungspersonal'}, Modulsperre ${szenario.name}): verbleibende Ziele frei bei 1366px, kompakt und handschuh`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1366, height: 520 });
        await anmelden(page);
        const sperre = await seedKraefteGesperrt(page, szenario.module, rolle);
        const messwerte: string[] = [];
        for (const dichte of ['kompakt', 'handschuh']) {
          await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
          await page.goto(seite.pfad(sperre));
          await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
          await sperrzweigSteht(page, seite, sperre);
          const namen: string[] = [];
          for (const { name, fokus, mindestens, fokusMindestens, nurIn } of seite.ziele(
            page,
            rolle,
          )) {
            if (!fokus || (nurIn && !nurIn.includes(dichte))) continue;
            const anzahl = await fokus.count();
            expect(anzahl, `${seite.name}: ${name}`).toBeGreaterThanOrEqual(
              fokusMindestens ?? mindestens ?? 1,
            );
            for (let i = 0; i < anzahl; i += 1) {
              const kennung = anzahl > 1 ? `${name} #${i + 1}` : name;
              await fokus.nth(i).evaluate((el, k) => el.setAttribute('data-e2e-fokus', k), kennung);
              namen.push(kennung);
            }
          }
          const stopps = await stoppsEinUmlauf(page);
          await page.getByRole('main').getByRole('link', { name: 'Einsätze', exact: true }).focus();
          const befund = await pruefeFokusVerdeckung(page, stopps, 'Tab', {
            region: 'nav[aria-label="Kategorien"]',
          });
          expect(
            befund.besuchteZiele.sort(),
            `${seite.name} ${dichte}: jedes freie Ziel muss per Tab besucht werden`,
          ).toEqual(namen.sort());
          expect(befund.stoppsInRegion, 'der Lauf erreicht die Rail').toBeGreaterThan(0);
          expect(befund.fixierteKandidaten).toBeGreaterThan(0);
          expect(befund.verdeckt, befund.verdeckt.join('\n')).toEqual([]);
          messwerte.push(
            `${seite.name} ${dichte}: ${befund.besuchteZiele.length} Ziele, ${befund.stoppsGesamt} Stopps, ${befund.verdeckt.length} Verdeckungen`,
          );
        }
        // Auch der Tab-Umlauf über alle Ziele fragt keine gesperrte Liste ab.
        expect(sperre.verboten, `${seite.name}: keine gesperrte Liste abgefragt`).toEqual([]);
        test.info().annotations.push({
          type: 'messwert',
          description: `${rolle}: ${messwerte.join(' | ')}`,
        });
      });
    }
  }
}

for (const { dichte, boden, abstand } of [
  { dichte: 'komfortabel', boden: 48, abstand: 8 },
  { dichte: 'handschuh', boden: 72, abstand: 16 },
]) {
  test(`Einheit: geöffnete Sprechgruppenfelder bei 390px, ${dichte}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 420 });
    const { ziele } = await einheitFokusBereit(page, dichte);
    // Die Zeile „Sprechgruppen“ öffnet den Picker; ihr Auslöser weicht der Eingabe.
    await zeilenAusloeser(page, 'Sprechgruppen').click();
    await page.getByRole('button', { name: /neue Sprechgruppe anlegen$/ }).click();
    const bezeichnung = page.getByRole('textbox', { name: 'Neue Bezeichnung', exact: true });
    const betriebsart = page.getByRole('combobox', { name: 'Neue Betriebsart', exact: true });
    await bezeichnung.fill('Messgruppe');
    await waehleIn(betriebsart, 'TMO');
    const ergaenzt = [
      { name: 'Neue Bezeichnung', fokus: bezeichnung, huelle: bezeichnung },
      {
        name: 'Neue Betriebsart',
        fokus: betriebsart,
        huelle: page.locator('.ant-select').filter({ has: betriebsart }),
      },
      ...['Anlegen', 'Abbrechen'].map((name) => ({
        name,
        fokus: page.getByRole('button', { name, exact: true }),
        huelle: page.getByRole('button', { name, exact: true }),
      })),
    ];
    await expect(ergaenzt[2].fokus).toBeEnabled();
    const kaesten = [];
    for (const { name, fokus, huelle } of ergaenzt) {
      await fokus.evaluate((el, wert) => el.setAttribute('data-e2e-fokus', wert), name);
      const kasten = (await huelle.boundingBox())!;
      expect(Math.min(kasten.width, kasten.height), `${name}, ${dichte}`).toBeGreaterThanOrEqual(
        boden - 0.5,
      );
      kaesten.push(kasten);
    }
    for (let i = 1; i < kaesten.length; i++) {
      const a = kaesten[i - 1];
      const b = kaesten[i];
      expect(
        Math.max(b.x - a.x - a.width, b.y - a.y - a.height),
        `Feldabstand ${dichte}, Paar ${i}`,
      ).toBeGreaterThanOrEqual(abstand - 0.5);
    }
    const breite = await page.evaluate(() => ({
      inhalt: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(
      breite.inhalt,
      `Kein horizontaler Überlauf bei geöffneter Schnellerfassung ${dichte}`,
    ).toBeLessThanOrEqual(breite.viewport);
    await brotkrumenKraefte(page).focus();
    const befund = await pruefeFokusVerdeckung(page, 60);
    expect(befund.besuchteZiele.sort()).toEqual(
      [
        ...ziele.filter((name) => name !== 'Sprechgruppen'),
        ...ergaenzt.map(({ name }) => name),
      ].sort(),
    );
    expect(befund.fixierteKandidaten).toBeGreaterThan(0);
    expect(befund.verdeckt, befund.verdeckt.join('\n')).toEqual([]);
    test.info().annotations.push({
      type: 'messwert',
      description: `390px ${dichte}, Sprechgruppen offen: ${befund.besuchteZiele.length} Routenziele, ${befund.verdeckt.length} Verdeckungen, 4 Ziele ≥${boden}px, Abstände ≥${abstand}px, kein horizontaler Überlauf`,
    });
  });
}

/**
 * Selbstbeweis an einem echten klebenden Knoten der Route: seit LLH-1036 gibt es die
 * Speicherleiste nicht mehr, also steht die Probe hinter der klebenden Spalte des Modulpanels
 * (`[data-lfh="modul-panel-spalte"]`, `sticky` unter dem Kopf, zjt7c073 D4), auf Höhe ihres Fußes.
 */
test('Einheit Selbstbeweis: ein Fokusziel hinter einem echten sticky Knoten wird erkannt', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 520 });
  await einheitFokusBereit(page, 'handschuh');
  const spalte = page.locator('[data-lfh="modul-panel-spalte"]');
  await expect(spalte).toHaveCSS('position', 'sticky');
  await expect(page.locator('[data-lfh="modul-panel-fuss"]')).toBeInViewport();
  await spalte.evaluate((el) => {
    el.classList.add('e2e-einheit-verdecker');
    const r = el.querySelector('[data-lfh="modul-panel-fuss"]')!.getBoundingClientRect();
    const probe = document.createElement('button');
    probe.id = 'e2e-fussprobe';
    probe.textContent = 'Fußprobe';
    probe.setAttribute('data-e2e-fokus', 'Fußprobe');
    Object.assign(probe.style, {
      position: 'fixed',
      left: `${r.left + 10}px`,
      top: `${r.top + 10}px`,
      width: '40px',
      height: '20px',
      zIndex: '0',
    });
    // Geschwister, kein Kind der Spalte: Vorfahren des Fokusziels sind keine Verdecker.
    el.before(probe);
    const start = document.createElement('button');
    start.id = 'e2e-probenstart';
    start.style.position = 'fixed';
    probe.before(start);
    start.focus({ preventScroll: true });
  });
  const verdeckt = await pruefeFokusVerdeckung(page, 1);
  expect(verdeckt.besuchteZiele).toEqual(['Fußprobe']);
  expect(verdeckt.verdeckt).toHaveLength(1);
  expect(verdeckt.verdeckt[0]).toContain('e2e-einheit-verdecker');
  // Gegenprobe am selben Ziel: in der Mitte des Inhalts, ab der Rahmenkante gemessen
  // (`--lfh-rahmen-oben`), verdeckt nichts.
  await page.locator('#e2e-fussprobe').evaluate((el) => {
    const rahmenOben = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--lfh-rahmen-oben'),
    );
    const inhalt = document.querySelector('main')!.getBoundingClientRect();
    el.style.top = `${rahmenOben + 28}px`;
    el.style.left = `${inhalt.left + inhalt.width / 2}px`;
  });
  await page.locator('#e2e-probenstart').focus();
  expect((await pruefeFokusVerdeckung(page, 1)).verdeckt).toEqual([]);
});

/**
 * Der Fuß des Modulpanels (Einsatzdauer) verdeckt kein Ziel der Liste darüber. Seit zjt7c073 D4
 * steht er fest am Ende der klebenden Spalte, und nur die Liste rollt in sich: ein Eintrag unter
 * ihm ist abgeschnitten, der Fokus muss die Liste rollen, bis er ganz über dem Fuß steht.
 * Deterministisch statt per Tabulatordurchlauf, der die Lage nur zufällig trifft: Seite und
 * Liste werden je Schritt zurückgesetzt und das Ziel frisch fokussiert.
 */
test('Modulpanel: der Einsatzdauer-Fuß verdeckt kein fokussiertes Modul (1366 × 520, handschuh)', async ({
  page,
}) => {
  await anmelden(page);
  await page.setViewportSize({ width: 1366, height: 520 });
  const { pfad } = await einheitMitZuordnungen(page);
  await page.evaluate(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
  await page.goto(pfad);
  await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');
  await detailBereit(page);
  const panel = page.locator('[data-lfh="modul-panel"]');
  const fuss = panel.locator('[data-lfh="modul-panel-fuss"]');
  await expect(panel.locator('[data-lfh="modul-panel-spalte"]')).toHaveCSS('position', 'sticky');
  const ziel = panel.getByRole('link', { name: /^Bereitstellungsräume/ });
  await expect(ziel).toHaveCount(1);
  const befunde: string[] = [];
  let unterDemFussGestartet = 0;
  for (let y = 0; y <= 200; y += 20) {
    await page.evaluate((wert) => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, wert);
      document.querySelector('[data-lfh="modul-panel-liste"]')?.scrollTo(0, 0);
    }, y);
    // Nur Lagen, in denen das Ziel VOR dem Fokus den Fuß berührt, prüfen überhaupt etwas.
    const vorher = await ziel.evaluate(
      (el, f) => el.getBoundingClientRect().bottom > f!.getBoundingClientRect().top,
      await fuss.elementHandle(),
    );
    if (vorher) unterDemFussGestartet += 1;
    await ziel.focus();
    const m = await ziel.evaluate(
      (el, f) => ({
        unten: el.getBoundingClientRect().bottom,
        fussOben: f!.getBoundingClientRect().top,
      }),
      await fuss.elementHandle(),
    );
    if (m.unten > m.fussOben + 1) befunde.push(`Ausgangslage ${y}px: ${JSON.stringify(m)}`);
  }
  expect(unterDemFussGestartet, 'mindestens eine Lage beginnt unter dem Fuß').toBeGreaterThan(0);
  expect(befunde, befunde.join('\n')).toEqual([]);
});

/**
 * Rail (LLH-1241, LLH-1273): bei 1366 × 520 in `handschuh` passen Kategorien und Fuß (Griff „Menü“,
 * Einstellungen) nicht unter den Kopf, und die Spalte rollt in sich. Getabbt lag „Kommunikation“
 * ganz unter dem klebenden Fuß (LLH-1241, damals mit `scroll-padding` an der Spalte behoben);
 * ungetabbt blieb es dort, unsichtbar und nicht antippbar (LLH-1273). Seitdem klebt der Fuß nicht
 * und folgt den Kategorien. Gemessen wird vorwärts vom Benutzermenü in die Rail und rückwärts
 * wieder hinaus, strenger als der Kern: kein Kategorie-Ziel darf den Fuß auch nur überlappen, und
 * die Ziele im Fuß kommen beim Tabben ins Bild.
 *
 * Gegenprobe im selben Test: mit der alten Bauform (Fuß `sticky; bottom: 0`) liegt die letzte
 * Kategorie unter dem Fuß. Ohne sie bewiese ein grüner Lauf nur, dass die Spalte gerade passte.
 */
test('Rail (LLH-1241, LLH-1273): kein Kategorie-Ziel liegt unter dem Fuß, auch nicht beim Tabben (1366 × 520, handschuh)', async ({
  page,
}) => {
  await anmelden(page);
  await page.setViewportSize({ width: 1366, height: 520 });
  const { pfad } = await einheitMitZuordnungen(page);
  await page.evaluate(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
  await page.goto(pfad);
  await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');
  await detailBereit(page);

  const rail = page.getByRole('navigation', { name: 'Kategorien' });
  const spalte = rail.locator('[data-lfh="rail-spalte"]');
  const fuss = rail.locator('[data-lfh="rail-fuss"]');
  // Vorbedingung: die Spalte rollt, sonst wäre die Aussage leer.
  expect(await spalte.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  await expect(fuss).not.toHaveCSS('position', 'sticky');

  const kategorien = await rail.locator('[data-lfh="rail-haupt"] :is(a, button)').all();
  const namen: string[] = [];
  for (const k of kategorien) {
    const name = (await k.getAttribute('aria-label'))!;
    namen.push(name);
    await k.evaluate((el, kennung) => el.setAttribute('data-e2e-fokus', kennung), name);
  }
  const fussZiele = fuss.locator('a, button');
  const zieleImFuss = await fussZiele.count();
  for (let i = 0; i < zieleImFuss; i += 1) {
    await fussZiele.nth(i).evaluate((el) => el.setAttribute('data-e2e-fuss', 'ja'));
  }
  const schritte = namen.length + zieleImFuss;
  const startpunkt = page.getByRole('button', { name: 'Benutzermenü' });

  /** Überlappung jeder Kategorie mit dem Fuß in px (0 = frei), gemessen ohne Fokus. */
  const ueberlappungJetzt = () =>
    rail.evaluate((nav) => {
      const fussOben = nav.querySelector('[data-lfh="rail-fuss"]')!.getBoundingClientRect().top;
      return [...nav.querySelectorAll<HTMLElement>('[data-lfh="rail-haupt"] :is(a, button)')]
        .map((b) => ({
          name: b.getAttribute('aria-label'),
          ueber: b.getBoundingClientRect().bottom - fussOben,
        }))
        .filter((m) => m.ueber > 0.5)
        .map((m) => `${m.name}: ${Math.round(m.ueber)} px unter dem Fuß`);
    });
  expect(await ueberlappungJetzt(), 'vor dem Fokus liegt keine Kategorie unter dem Fuß').toEqual(
    [],
  );

  /** Überlappung jedes Kategorie-Stopps mit dem Fuß, und ob die Ziele im Fuß im Bild standen. */
  async function laufe(taste: 'Tab' | 'Shift+Tab') {
    const ueberlappung: string[] = [];
    const besucht = new Set<string>();
    let fussImBild = 0;
    for (let i = 0; i < schritte; i += 1) {
      await page.keyboard.press(taste);
      const m = await page.evaluate(() => {
        const f = document.activeElement;
        if (!f) return null;
        const r = f.getBoundingClientRect();
        const s = document.querySelector('[data-lfh="rail-spalte"]')!.getBoundingClientRect();
        if (f.getAttribute('data-e2e-fuss')) {
          return {
            fuss: r.top >= s.top - 0.5 && r.bottom <= Math.min(s.bottom, innerHeight) + 0.5,
          };
        }
        const kennung = f.getAttribute('data-e2e-fokus');
        if (!kennung) return null;
        const fussOben = document
          .querySelector('[data-lfh="rail-fuss"]')!
          .getBoundingClientRect().top;
        return { kennung, ueber: r.bottom - fussOben };
      });
      if (m == null) continue;
      if ('fuss' in m) {
        if (m.fuss) fussImBild += 1;
        continue;
      }
      besucht.add(m.kennung);
      if (m.ueber > 0.5) ueberlappung.push(`${m.kennung}: ${Math.round(m.ueber)} px unter dem Fuß`);
    }
    return { ueberlappung, besucht: [...besucht].sort(), fussImBild };
  }

  await startpunkt.focus();
  const vorwaerts = await laufe('Tab');
  expect(vorwaerts.besucht, 'vorwärts jede Kategorie besucht').toEqual([...namen].sort());
  expect(vorwaerts.ueberlappung, vorwaerts.ueberlappung.join('\n')).toEqual([]);
  expect(vorwaerts.fussImBild, 'vorwärts steht jedes Ziel im Fuß beim Fokus im Bild').toBe(
    zieleImFuss,
  );
  // Rückwärts vom letzten Ziel im Fuß.
  await fussZiele.last().focus();
  const rueckwaerts = await laufe('Shift+Tab');
  expect(rueckwaerts.besucht, 'rückwärts jede Kategorie besucht').toEqual([...namen].sort());
  expect(rueckwaerts.ueberlappung, rueckwaerts.ueberlappung.join('\n')).toEqual([]);

  // Gegenprobe: mit klebendem Fuß liegt die letzte Kategorie wieder unter ihm.
  await fuss.evaluate((el) => {
    el.style.position = 'sticky';
    el.style.bottom = '0px';
  });
  await spalte.evaluate((el) => (el.scrollTop = 0));
  expect(
    (await ueberlappungJetzt()).join('\n'),
    'mit klebendem Fuß liegt die letzte Kategorie unter ihm',
  ).toContain(namen[namen.length - 1]);
});

// ── ETB, Gefahrenmatrix, Lagekarte, Personenkarte und -liste ─────────────────────────────

/** Stellt die Dichte über localStorage + Neuladen und hält die Wache am `<html>`. */
async function stelleDichte(page: Page, dichte: string) {
  await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
}

/**
 * Blendet den Knopf der TanStack-Query-Devtools aus: er steht nur im DEV-Build, gegen den die
 * Suite fährt, als `position: fixed` unten rechts — ein Verdecker, den es im Betrieb nicht
 * gibt. Per Init-Skript, weil `stelleDichte` neu lädt.
 */
async function ohneDevtoolsKnopf(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const stil = document.createElement('style');
      stil.textContent = '[class*="tsqd-open-btn"] { display: none !important; }';
      document.head.append(stil);
    });
  });
}

/**
 * Kleinster freier Streifen zwischen der Unterkante eines angesteuerten Ziels (mit
 * `data-e2e-fokus`) und der Oberkante einer angepinnten Fußleiste. Der Kern meldet nur
 * VOLLSTÄNDIGE Verdeckung; ein halb verdecktes Ziel ist für die Bedienung aber nicht frei.
 */
async function kleinsterStreifen(page: Page, schritte: number, leiste: string): Promise<number> {
  let kleinster = Number.POSITIVE_INFINITY;
  for (let i = 0; i < schritte; i += 1) {
    await page.keyboard.press('Tab');
    const wert = await page.evaluate((sel) => {
      const fokus = document.activeElement;
      const l = document.querySelector(sel);
      if (fokus == null || l == null || !fokus.hasAttribute('data-e2e-fokus')) return null;
      return l.getBoundingClientRect().top - fokus.getBoundingClientRect().bottom;
    }, leiste);
    if (wert != null) kleinster = Math.min(kleinster, wert);
  }
  return kleinster;
}

/**
 * ETB: die angepinnte Erfassungsleiste am Seitenfuß. Vorwärts getabbt rollt der Browser jedes
 * Ziel an den unteren Rand — genau dorthin, wo die Leiste klebt.
 *
 * Start am ersten Auslöser: die Erfassung fokussiert beim Einhängen ihr Textfeld, ein nacktes
 * Tab liefe an der Zeitachse vorbei. Kleine Höhen und 16 Einträge, damit die Leiste über der
 * Zeitachse klebt statt am Seitenende.
 */
test('ETB (LFH-373): kein Zeilenauslöser verschwindet beim Tabben hinter der Erfassungsleiste', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Fokus 373 Nord ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  const ANZAHL = 16;
  const ids: number[] = [];
  for (let n = 1; n <= ANZAHL; n += 1) {
    const eintrag = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: `Probe ${n}: Lage unverändert`,
        von: 'ELW 1',
        an: 'Leitstelle',
      },
    });
    expect(eintrag.ok(), await eintrag.text()).toBeTruthy();
    ids.push(((await eintrag.json()) as { id: number }).id);
  }
  // Zwei Berichtigungen: ihre Zeilen tragen einen Rückverweis als weiteres Fokusziel.
  for (const ziel of ids.slice(0, 2)) {
    const b = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'berichtigung',
        von: 'ELW 1',
        an: 'Leitstelle',
        inhalt: 'Berichtigung: Uhrzeit korrigiert',
        berichtigt_eintrag_id: ziel,
      },
    });
    expect(b.ok(), await b.text()).toBeTruthy();
  }
  const ZEILEN = ANZAHL + 2;

  const gemessen: string[] = [];
  const LEISTE = '.etb-erfassung-sticky';
  for (const flaeche of [
    { width: 390, height: 600 },
    { width: 1366, height: 520 },
  ]) {
    await page.setViewportSize(flaeche);
    for (const dichte of ['kompakt', 'handschuh']) {
      const lauf = `${flaeche.width}×${flaeche.height}/${dichte}`;
      await ladeInDichte(page, `/einsaetze/${einsatzId}/etb`, dichte);
      const zeitachse = page.getByRole('region', { name: 'Einsatztagebuch' });
      await expect(zeitachse.getByTestId('etb-ereigniszeile')).toHaveCount(ZEILEN);
      await expect(page.locator(LEISTE)).toHaveCSS('position', 'sticky');

      const ausloeser = zeitachse.getByRole('button', { name: /^Aktionen zu Eintrag \d+$/ });
      expect(await ausloeser.count()).toBeGreaterThanOrEqual(ANZAHL);
      await ausloeser.evaluateAll((els) =>
        els.forEach((el) => el.setAttribute('data-e2e-fokus', el.getAttribute('aria-label')!)),
      );
      const SCHRITTE = ZEILEN * 2 + 16;
      const { reserve, leiste } = await page.evaluate((sel) => {
        const l = document.querySelector(sel)!.getBoundingClientRect();
        return {
          reserve: document.documentElement.scrollHeight - document.documentElement.clientHeight,
          leiste: Math.round(l.height),
        };
      }, LEISTE);
      expect(
        reserve,
        `${lauf}: Vorbedingung — die Bildlaufreserve (${reserve}px) muss die Leiste (${leiste}px) übersteigen`,
      ).toBeGreaterThan(leiste);

      await page.evaluate(() => window.scrollTo(0, 0));
      await ausloeser.first().focus();
      const kern = await pruefeFokusVerdeckung(page, SCHRITTE);
      expect(
        kern.besuchteZiele.length,
        `${lauf}: Vorbedingung — der Durchlauf muss die Zeitachse ablaufen`,
      ).toBeGreaterThanOrEqual(ANZAHL - 1);

      await page.evaluate(() => window.scrollTo(0, 0));
      await ausloeser.first().focus();
      const streifen = await kleinsterStreifen(page, SCHRITTE, LEISTE);

      expect(kern.verdeckt, `${lauf}: vollständig verdeckt:\n${kern.verdeckt.join('\n')}`).toEqual(
        [],
      );
      expect(
        streifen,
        `${lauf}: kleinster freier Streifen Ziel ↔ Leiste ${streifen}px, Soll > 0`,
      ).toBeGreaterThan(0);
      gemessen.push(
        `${lauf}: Leiste ${leiste}px, ${kern.besuchteZiele.length} Ziele, Streifen ≥ ${Math.round(streifen)}px`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * ETB (LLH-1386): „Nach oben“ steht in der Überlagerung der Zeitachse über der angepinnten
 * Erfassung und stapelt nach oben. Macht eine Anhangliste die Leiste hoch, rutschte er bei
 * 1366 × 520 im Handschuh-Betrieb hinter den klebenden Kopf und blieb dort ein unsichtbarer
 * Tab-Stopp. Jetzt steht er nur, wenn er ganz zwischen Kopf und Leiste passt.
 *
 * Vorbedingung, damit der Fall nicht leer besteht: ohne Anhänge steht der Knopf frei, mit ihnen
 * läge er (gemessen, auch unsichtbar) mindestens teilweise unter dem Kopf. Die Zeitachse behält
 * dabei ihre Höhe: die Überlagerung nimmt keinen Platz im Fluss, nichts springt.
 */
test('ETB (LLH-1386): „Nach oben“ verschwindet nie hinter dem klebenden Kopf (1366 × 520, handschuh)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Nach oben 1386 ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  for (let n = 1; n <= 24; n += 1) {
    const eintrag = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: `Probe ${n}: Lage unverändert`,
        von: 'ELW 1',
        an: 'Leitstelle',
      },
    });
    expect(eintrag.ok(), await eintrag.text()).toBeTruthy();
  }

  await page.setViewportSize({ width: 1366, height: 520 });
  await ladeInDichte(page, `/einsaetze/${einsatzId}/etb`, 'handschuh');
  const zeitachse = page.getByRole('region', { name: 'Einsatztagebuch' });
  await expect(zeitachse.getByTestId('etb-ereigniszeile')).toHaveCount(24);
  const LEISTE = '.etb-erfassung-sticky';
  const ANHAENGE = ['a', 'b', 'c', 'd', 'e'];
  await expect(page.locator(LEISTE)).toHaveCSS('position', 'sticky');
  const knopf = page.locator('[data-lfh="etb-nach-oben"]');

  /** Lage des Knopfs gegen den Kopf; gemessen auch, wenn er unsichtbar steht. */
  const lage = () =>
    knopf.evaluate((el, leiste) => {
      const r = el.getBoundingClientRect();
      const kopf = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--lfh-rahmen-oben'),
      );
      const oben = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        top: r.top,
        bottom: r.bottom,
        kopf,
        sichtbar: getComputedStyle(el).visibility !== 'hidden',
        // Was am Mittelpunkt zuoberst liegt: der Knopf selbst, nicht der Kopf.
        frei: oben != null && el.contains(oben),
        leiste: Math.round(document.querySelector(leiste)!.getBoundingClientRect().height),
        achse: Math.round(
          document.querySelector('[data-lfh="etb-zeitachse"]')!.getBoundingClientRect().height,
        ),
      };
    }, LEISTE);

  // Die Seite öffnet am Ende, mehr als eine Fensterhöhe unter dem Anfang: der Knopf steht.
  await expect(knopf).toBeVisible();
  await expect.poll(async () => (await lage()).frei, { message: 'ohne Anhänge frei' }).toBe(true);
  const ohne = await lage();
  expect(ohne.top, `ohne Anhänge unter dem Kopf (${ohne.kopf}px)`).toBeGreaterThanOrEqual(
    ohne.kopf - 1,
  );

  // Fünf Anhänge: die Liste „Gewählte Anhänge“ hebt die Leiste. Seit der Feldzeile und dem stets
  // freien Platz unter der jüngsten Zeile (kwc2yszv, Review S11) reichen drei nicht mehr, um den
  // Knopf unter den Kopf zu schieben (gemessen: Leiste 259 px, Knopf oben 173 px, Kopf 145 px).
  await waehleAnhaenge(
    page,
    ANHAENGE.map((n) => ({
      name: `Fax Leitstelle ${n}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
    })),
  );
  await expect(
    page.getByRole('list', { name: 'Gewählte Anhänge' }).getByRole('listitem'),
  ).toHaveCount(ANHAENGE.length);
  await expect
    .poll(async () => (await lage()).top, { message: 'die Leiste wächst, der Knopf rückt hoch' })
    .toBeLessThan(ohne.top - 40);
  const mit = await lage();
  expect(
    mit.top,
    `Vorbedingung: mit Anhängen (Leiste ${mit.leiste}px) läge der Knopf unter dem Kopf (${mit.kopf}px)`,
  ).toBeLessThan(mit.kopf);
  await expect(knopf, 'hinter dem Kopf steht er nicht, auch nicht als Tab-Stopp').toBeHidden();
  expect(mit.achse, 'die Zeitachse behält ihre Höhe').toBe(ohne.achse);

  // Anhänge wieder weg: der Knopf kommt zurück, frei unter dem Kopf.
  for (const n of ANHAENGE) {
    await page.getByRole('button', { name: `Anhang Fax Leitstelle ${n}.pdf entfernen` }).click();
  }
  await expect(knopf).toBeVisible();
  await expect.poll(async () => (await lage()).frei).toBe(true);
  const danach = await lage();
  expect(danach.achse, 'die Zeitachse behält ihre Höhe').toBe(ohne.achse);
  test.info().annotations.push({
    type: 'messwert',
    description: `Kopf ${ohne.kopf}px; Leiste ${ohne.leiste}px → Knopf oben ${Math.round(ohne.top)}px; mit Anhängen Leiste ${mit.leiste}px → ${Math.round(mit.top)}px (unsichtbar)`,
  });
});

/**
 * Ausgabeansicht der Verpflegung (LLH-1032, design.md D10): das klebende Tastenfeld am unteren
 * Rand verdeckt keinen fokussierten Eintrag der Liste „Letzte Buchungen“. Fokusziele sind die
 * „Zurücknehmen“-Knöpfe der zehn gezeigten Ausgaben. Den Abstand trägt
 * `--lfh-zaehltasten-fokusabstand` (`index.css`, `scroll-padding` am Scrollport).
 *
 * Mutationsprobe: die Regel `:root:has([data-lfh='zaehltasten'])` in `index.css` entfernt →
 * der Streifen wird ≤ 0, bei 390 px liegt ein Ziel ganz unter dem Feld.
 */
test('Ausgabeansicht (LLH-1032): kein „Zurücknehmen“ verschwindet beim Tabben hinter dem Tastenfeld', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Fokus 1032 ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  const jetzt = Date.now();
  const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
  const basis = `/api/incidents/${einsatzId}/catering`;
  const zfAntwort = await page.request.post(`${basis}/time-slots`, {
    data: {
      bezeichnung: 'Mittag Fokus',
      von_at: zeit(-60),
      bis_at: zeit(60),
      bedarf_kraefte: 200,
      bedarf_betreute: 0,
      sonderkost: { vegetarisch: 10, vegan: 5, ohne_schwein: 5 },
    },
  });
  expect(zfAntwort.ok(), await zfAntwort.text()).toBeTruthy();
  const { id: zfId } = (await zfAntwort.json()) as { id: number };
  const ANZAHL = 10;
  for (let n = 1; n <= ANZAHL; n += 1) {
    const a = await page.request.post(`${basis}/time-slots/${zfId}/distributions`, {
      data: { menge: n, zeitpunkt_at: zeit(-55 + n) },
    });
    expect(a.ok(), await a.text()).toBeTruthy();
  }

  const LEISTE = '[data-lfh="zaehltasten"]';
  const gemessen: string[] = [];
  for (const flaeche of [
    { width: 390, height: 700 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(flaeche);
    for (const dichte of ['kompakt', 'handschuh']) {
      const lauf = `${flaeche.width}×${flaeche.height}/${dichte}`;
      await ladeInDichte(page, `/einsaetze/${einsatzId}/verpflegung/${zfId}/ausgabe`, dichte);
      const zuruecknehmen = page.getByRole('button', { name: /^Zurücknehmen: Ausgabe \d+ EP/ });
      await expect(zuruecknehmen).toHaveCount(ANZAHL);
      await expect(page.locator(LEISTE)).toHaveCSS('position', 'sticky');
      await zuruecknehmen.evaluateAll((els) =>
        els.forEach((el) => el.setAttribute('data-e2e-fokus', el.getAttribute('aria-label')!)),
      );
      const SCHRITTE = ANZAHL + 4;
      const leiste = await page
        .locator(LEISTE)
        .evaluate((l) => Math.round(l.getBoundingClientRect().height));

      await page.evaluate(() => window.scrollTo(0, 0));
      await zuruecknehmen.first().focus();
      const kern = await pruefeFokusVerdeckung(page, SCHRITTE);
      expect(
        kern.besuchteZiele.length,
        `${lauf}: Vorbedingung — der Durchlauf muss die Liste ablaufen`,
      ).toBeGreaterThanOrEqual(ANZAHL - 1);

      await page.evaluate(() => window.scrollTo(0, 0));
      await zuruecknehmen.first().focus();
      const streifen = await kleinsterStreifen(page, SCHRITTE, LEISTE);
      expect(kern.verdeckt, `${lauf}: vollständig verdeckt:\n${kern.verdeckt.join('\n')}`).toEqual(
        [],
      );
      expect(
        streifen,
        `${lauf}: kleinster freier Streifen Ziel ↔ Tastenfeld ${streifen}px, Soll > 0`,
      ).toBeGreaterThan(0);
      gemessen.push(
        `${lauf}: Tastenfeld ${leiste}px, ${kern.besuchteZiele.length} Ziele, Streifen ≥ ${Math.round(streifen)}px`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * Informationstelefon (LFH-554): dieselbe angepinnte Erfassung wie im ETB
 * (`.etb-erfassung-sticky`), dieselbe Regel. Fokusziele der Zeitachse sind die Statusauslöser
 * offener Rückrufe; ohne den gemessenen Abstand rollte Tab sie hinter die Leiste.
 */
test('Informationstelefon (LFH-554): kein Statusauslöser verschwindet beim Tabben hinter der Erfassung', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Fokus 554 Telefon ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  const ANZAHL = 16;
  for (let n = 1; n <= ANZAHL; n += 1) {
    const anruf = await page.request.post(`/api/incidents/${einsatzId}/staff/info-line`, {
      data: {
        anliegen: 'hinweis',
        notiz: `Probe ${n}: Wasser im Keller`,
        rueckruf: `0171 ${String(n).padStart(3, '0')}`,
        rueckruf_noetig: true,
      },
    });
    expect(anruf.ok(), await anruf.text()).toBeTruthy();
  }

  const gemessen: string[] = [];
  const LEISTE = '.etb-erfassung-sticky';
  for (const flaeche of [
    { width: 390, height: 600 },
    { width: 1366, height: 520 },
  ]) {
    await page.setViewportSize(flaeche);
    for (const dichte of ['kompakt', 'handschuh']) {
      const lauf = `${flaeche.width}×${flaeche.height}/${dichte}`;
      await ladeInDichte(page, `/einsaetze/${einsatzId}/infotelefon`, dichte);
      await expect(page.getByText(/^Probe \d+: Wasser im Keller$/)).toHaveCount(ANZAHL);
      await expect(page.locator(LEISTE)).toHaveCSS('position', 'sticky');

      const ausloeser = page.getByRole('button', { name: /^Status von Anruf Hinweis .* ändern$/ });
      await expect(ausloeser).toHaveCount(ANZAHL);
      await ausloeser.evaluateAll((els) =>
        els.forEach((el, i) => el.setAttribute('data-e2e-fokus', `anruf ${i}`)),
      );
      const SCHRITTE = ANZAHL * 2 + 16;
      const { reserve, leiste } = await page.evaluate((sel) => {
        const l = document.querySelector(sel)!.getBoundingClientRect();
        return {
          reserve: document.documentElement.scrollHeight - document.documentElement.clientHeight,
          leiste: Math.round(l.height),
        };
      }, LEISTE);
      expect(
        reserve,
        `${lauf}: Vorbedingung — die Bildlaufreserve (${reserve}px) muss die Leiste (${leiste}px) übersteigen`,
      ).toBeGreaterThan(leiste);

      await page.evaluate(() => window.scrollTo(0, 0));
      await ausloeser.first().focus();
      const kern = await pruefeFokusVerdeckung(page, SCHRITTE);
      expect(
        kern.besuchteZiele.length,
        `${lauf}: Vorbedingung — der Durchlauf muss die Zeitachse ablaufen`,
      ).toBeGreaterThanOrEqual(ANZAHL - 1);

      await page.evaluate(() => window.scrollTo(0, 0));
      await ausloeser.first().focus();
      const streifen = await kleinsterStreifen(page, SCHRITTE, LEISTE);

      expect(kern.verdeckt, `${lauf}: vollständig verdeckt:\n${kern.verdeckt.join('\n')}`).toEqual(
        [],
      );
      expect(
        streifen,
        `${lauf}: kleinster freier Streifen Ziel ↔ Leiste ${streifen}px, Soll > 0`,
      ).toBeGreaterThan(0);
      gemessen.push(
        `${lauf}: Leiste ${leiste}px, ${kern.besuchteZiele.length} Ziele, Streifen ≥ ${Math.round(streifen)}px`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/** Einsatz mit zwei Gefahrengebieten per API (Karte braucht WebGL, `POST …/zones` nicht). */
async function matrixEinsatz(page: Page): Promise<number> {
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Fokus 373 Sued ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id } = (await antwort.json()) as { id: number };
  for (const [i, label] of ['Sektor Sued 1', 'Sektor Sued 2'].entries()) {
    const x = 10 + i / 20;
    const zone = await page.request.post(`/api/incidents/${id}/zones`, {
      data: {
        typ: 'gefahrengebiet',
        geometrie_typ: 'Polygon',
        geometrie: JSON.stringify({
          type: 'Polygon',
          coordinates: [
            [
              [x, 50],
              [x + 0.01, 50],
              [x + 0.01, 50.01],
              [x, 50.01],
              [x, 50],
            ],
          ],
        }),
        label,
      },
    });
    expect(zone.ok(), await zone.text()).toBeTruthy();
  }
  return id;
}

/**
 * Gefahrenmatrix: stehende Kopfzeile und fixierte Spalte „Gefahr" gegenüber 58 Zell-Auslösern.
 * Hier trägt JEDE Spalte ein Fokusziel: beim Sprung zur ersten Zelle der nächsten Zeile rollt
 * der Container nach links, und der Browser richtet das Ziel unter der fixierten Spalte aus.
 *
 * Vorbedingung „die Tabelle läuft waagerecht über", sonst ist „0 verdeckt" trivial wahr.
 * Rückwärts eigens, weil nur `Shift+Tab` Ziele unter die oben stehende Kopfzeile rollt;
 * `stoppsAnTabellenkopf` belegt, dass der Lauf sie erreicht hat.
 */
test('Gefahrenmatrix (LFH-373): keine Zelle verschwindet beim Tabben unter der fixierten Spalte oder der Kopfzeile', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const einsatzId = await matrixEinsatz(page);
  const gemessen: string[] = [];

  for (const flaeche of [
    { width: 390, height: 400 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(flaeche);
    for (const dichte of ['kompakt', 'handschuh']) {
      const lauf = `${flaeche.width}×${flaeche.height}/${dichte}`;
      await page.goto(`/einsaetze/${einsatzId}/gefahren`);
      if (flaeche.width === 1024 && dichte === 'kompakt') {
        // Bei 1024 ist das Modulmenü ohne Wahl zu (LFH-952), und die Matrix passt ganz hinein.
        // Offen läuft sie über; die Wahl gilt danach auch für `handschuh`.
        await page.getByRole('button', { name: 'Menü ausklappen' }).click();
      }
      if (flaeche.width === 1024) {
        await expect(page.getByRole('button', { name: 'Menü einklappen' })).toBeVisible();
      }
      await stelleDichte(page, dichte);
      const zellen = page.getByRole('button', { name: /^Bewertung / });
      await expect(zellen).toHaveCount(58);
      await zellen.evaluateAll((els) =>
        els.forEach((el) => el.setAttribute('data-e2e-fokus', el.getAttribute('aria-label')!)),
      );
      await expect(page.locator('.ant-table-sticky-holder')).toHaveCSS('position', 'sticky');
      const huelle = await page
        .locator('.ant-table-body')
        .evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
      expect(
        huelle.sw,
        `${lauf}: Vorbedingung — die Matrix muss waagerecht überlaufen (${huelle.sw} ≤ ${huelle.cw})`,
      ).toBeGreaterThan(huelle.cw);

      await page.evaluate(() => window.scrollTo(0, 0));
      await zellen.first().focus();
      const vor = await pruefeFokusVerdeckung(page, 62);
      // 57: der Kern zählt nach jedem Tab, die Startzelle selbst ist also nie dabei.
      expect(vor.besuchteZiele.length, `${lauf}: vorwärts alle übrigen 57 Zellen besucht`).toBe(57);
      expect(vor.verdeckt, `${lauf} vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

      await zellen.last().focus();
      const rueck = await pruefeFokusVerdeckung(page, 62, 'Shift+Tab');
      expect(rueck.besuchteZiele.length, `${lauf}: rückwärts alle übrigen 57 Zellen besucht`).toBe(
        57,
      );
      expect(rueck.verdeckt, `${lauf} rückwärts:\n${rueck.verdeckt.join('\n')}`).toEqual([]);
      // Vorbedingung: auf dem Handschirm rollt die Matrix senkrecht, der Rückwärtslauf MUSS an
      // der Kopfzeile vorbeikommen. Bei 1024 × 768 passt die Matrix in `kompakt` ins Fenster.
      if (flaeche.width < 768) {
        expect(
          rueck.stoppsAnTabellenkopf,
          `${lauf}: Vorbedingung — rückwärts an der Kopfzeile`,
        ).toBeGreaterThan(0);
      }

      gemessen.push(
        `${lauf}: Überlauf ${huelle.sw}/${huelle.cw}, rückwärts an der Kopfzeile ${rueck.stoppsAnTabellenkopf}`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/** Kandidaten der Kartenaufbauten für den Kern (`position: absolute`, Opt-in). */
const KARTEN_AUFBAUTEN = [
  '[data-lfh="karten-fuss"] > *',
  '[data-lfh="karten-knoepfe"]',
  '[data-lfh="karten-ueberlagerung-links"]',
];

const KARTENKNOEPFE = [
  'Hineinzoomen',
  'Herauszoomen',
  'Nach Norden ausrichten',
  'Messen',
  'Zeichenwerkzeuge',
];

/** Ab `lg` (992) sitzt der Leisten-Umschalter unten im Knopfblock. */
const LG = 992;

/**
 * Knopfblock gegen jedes Fußband, als Rechteckschnitt. Liefert die Überschneidungen als Text;
 * leer heißt: keine.
 */
async function knopfblockUeberFuss(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const block = document.querySelector('[data-lfh="karten-knoepfe"]');
    if (!block) return ['kein Knopfblock im Baum'];
    const b = block.getBoundingClientRect();
    return Array.from(document.querySelectorAll('[data-lfh="karten-fuss"] > *'))
      .map((band) => {
        const r = band.getBoundingClientRect();
        const x = Math.min(b.right, r.right) - Math.max(b.left, r.left);
        const y = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top);
        return x > 0.5 && y > 0.5
          ? `${band.getAttribute('data-lfh') ?? band.className}: ${Math.round(x)}×${Math.round(y)}px`
          : null;
      })
      .filter((t): t is string => t != null);
  });
}

/**
 * Lagekarte: Knopfblock oben rechts, Überlagerung links, Fußbänder unten — alle
 * `position: absolute` über der Karte, der Fuß später im DOM. Drei Belege, weil jeder allein
 * zu wenig sagt: der Kern (mit den Aufbauten als Zusatzkandidaten), der Rechteckschnitt
 * Knopfblock ↔ Fußband (auch Teilüberdeckung) und die Trefferprobe je Knopf
 * (`click({ trial: true })` — `toBeVisible()` belegt keine Klickbarkeit).
 */
test('Lagekarte (LFH-373): Kartenknöpfe liegen nie unter den Fußbändern', async ({ page }) => {
  test.setTimeout(300_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Fokus 373 Ost ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  for (const bezeichnung of ['Stand A', 'Stand B']) {
    const stand = await page.request.post(`/api/incidents/${einsatzId}/situation-snapshots`, {
      data: { bezeichnung },
    });
    expect(stand.ok(), await stand.text()).toBeTruthy();
  }

  const gemessen: string[] = [];
  for (const lage of [
    { width: 390, height: 844, leiste: false, dichte: 'kompakt' },
    { width: 390, height: 844, leiste: false, dichte: 'handschuh' },
    { width: 390, height: 844, leiste: true, dichte: 'handschuh' },
    { width: 1024, height: 768, leiste: false, dichte: 'handschuh' },
  ]) {
    const lauf = `${lage.width}×${lage.height}${lage.leiste ? ' mit Leiste' : ''}/${lage.dichte}`;
    await page.setViewportSize({ width: lage.width, height: lage.height });
    await page.goto(`/einsaetze/${einsatzId}/lagekarte`);
    // Die Leisten-Wahl ist gemerkt: gesetzt statt geklickt, sonst erbte eine Lage die der vorigen.
    await page.evaluate((offen) => {
      localStorage.setItem('lfh:lagekarte:zeitachse-eingeklappt', '0');
      localStorage.removeItem('lfh:lagekarte:leiste-offen:ab-lg');
      if (offen) localStorage.setItem('lfh:lagekarte:leiste-offen:unter-lg', '1');
      else localStorage.removeItem('lfh:lagekarte:leiste-offen:unter-lg');
    }, lage.leiste);
    await stelleDichte(page, lage.dichte);
    await expect(page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas')).toHaveCount(
      1,
      { timeout: 60_000 },
    );
    if (lage.leiste) {
      await expect(page.getByRole('complementary', { name: 'Kartenleiste' })).toBeVisible();
    }
    // Vorbedingung: die Zeitachse steht ausgeklappt — sonst wäre der Test still wertlos statt rot.
    await expect(page.getByRole('button', { name: 'Zeitachse ausblenden' })).toBeVisible();

    const knoepfe = page.locator('[data-lfh="karten-knoepfe"]');
    const ueberschnitt = await knopfblockUeberFuss(page);
    expect(ueberschnitt, `${lauf}: Knopfblock überschneidet Fußband`).toEqual([]);

    // Der Umschalter ist ab `lg` der unterste Knopf, also der dem Fuß nächste.
    for (const name of lage.width >= LG ? [...KARTENKNOEPFE, 'Leiste ausblenden'] : KARTENKNOEPFE) {
      await knoepfe
        .getByRole('button', { name, exact: true })
        .click({ trial: true, timeout: 5_000 });
    }

    await knoepfe.getByRole('button', { name: 'Hineinzoomen', exact: true }).focus();
    const kern = await pruefeFokusVerdeckung(page, 14, 'Tab', {
      zusatzKandidaten: KARTEN_AUFBAUTEN,
      region: '[data-lfh="kartenspalte"]',
    });
    expect(
      kern.stoppsInRegion,
      `${lauf}: Vorbedingung — der Lauf muss durch die Kartenspalte gehen`,
    ).toBeGreaterThanOrEqual(5);
    expect(kern.verdeckt, `${lauf}:\n${kern.verdeckt.join('\n')}`).toEqual([]);
    gemessen.push(`${lauf}: ${kern.stoppsInRegion} Stopps in der Kartenspalte, frei`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * Personenkarte: dieselbe `KartenUeberlagerung` wie die Lagekarte, aber ohne Kartenfuß. Die
 * Aufbauten gehen als Zusatzkandidaten in den Kern.
 */
test('Personenkarte (LFH-373): kein Fokusziel liegt unter den Kartenaufbauten', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Fokus 373 West ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  for (const [i, name] of ['Einzeln West', 'Fern West'].entries()) {
    const person = await page.request.post(`/api/incidents/${einsatzId}/persons`, {
      data: { name, antreff_lat: 53 + i * 0.3, antreff_lon: 8.8 + i * 0.5 },
    });
    expect(person.ok(), await person.text()).toBeTruthy();
  }

  // Dichte ZUERST, dann die Ansicht (LFH-770): `?ansicht=karte` ist ein Auftrag, den die
  // Personenseite anwendet und aus der URL räumt (apply-then-clean, `PersonenPage`). Das
  // Neuladen in `stelleDichte` lüde sonst die GERÄUMTE Adresse — je nachdem, ob der Effekt vor
  // dem `reload` lief, die Zeilenansicht ohne Karte, und das Canvas käme nie.
  await stelleDichte(page, 'handschuh');
  const gemessen: string[] = [];
  for (const flaeche of [
    { width: 390, height: 844 },
    { width: 1366, height: 768 },
  ]) {
    const lauf = `${flaeche.width}×${flaeche.height}/handschuh`;
    await page.setViewportSize(flaeche);
    await page.goto(`/einsaetze/${einsatzId}/personen?ansicht=karte`);
    await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');
    const karte = page.locator('[data-lfh="betroffene-karte"]');
    await expect(karte.locator('canvas.maplibregl-canvas')).toHaveCount(1, { timeout: 60_000 });
    const knoepfe = karte.locator('[data-lfh="karten-knoepfe"]');
    await expect(knoepfe.getByRole('button', { name: 'Hineinzoomen', exact: true })).toBeVisible();
    for (const name of ['Hineinzoomen', 'Herauszoomen', 'Nach Norden ausrichten']) {
      await knoepfe
        .getByRole('button', { name, exact: true })
        .click({ trial: true, timeout: 5_000 });
    }

    await knoepfe.getByRole('button', { name: 'Hineinzoomen', exact: true }).focus();
    const kern = await pruefeFokusVerdeckung(page, 10, 'Tab', {
      zusatzKandidaten: KARTEN_AUFBAUTEN,
      region: '[data-lfh="betroffene-karte"]',
    });
    expect(
      kern.stoppsInRegion,
      `${lauf}: Vorbedingung — der Lauf muss durch die Karte gehen`,
    ).toBeGreaterThanOrEqual(2);
    expect(kern.verdeckt, `${lauf}:\n${kern.verdeckt.join('\n')}`).toEqual([]);
    gemessen.push(`${lauf}: ${kern.stoppsInRegion} Stopps in der Karte, frei`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * Rückwärts getabbte Ziele, deren MITTELPUNKT unter einer stehenden Tabellenkopfzeile liegt.
 * Strenger als der Kern mit Absicht: ein halb verdecktes Ziel ließe den Kern (nur
 * VOLLSTÄNDIGE Verdeckung) grün, auch ohne den Kopf-Freiraum der Katalogtabellen.
 */
async function mittelpunktUnterKopf(page: Page, schritte: number): Promise<string[]> {
  const befunde: string[] = [];
  for (let i = 0; i < schritte; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const befund = await page.evaluate(() => {
      const f = document.activeElement as HTMLElement | null;
      const kopf = document.querySelector('.ant-table-sticky-holder');
      if (!f || !kopf || kopf.contains(f) || !f.closest('.ant-table-tbody')) return null;
      const r = f.getBoundingClientRect();
      const am = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return am && kopf.contains(am)
        ? `${(f.getAttribute('aria-label') ?? f.textContent ?? '').trim().slice(0, 24)} bei y ${Math.round(r.top)}`
        : null;
    });
    if (befund) befunde.push(befund);
  }
  return befunde;
}

/**
 * Personenliste: Tabellenzweig der `Datensicht` mit stehender Kopfzeile. Vorwärts UND
 * rückwärts, weil nur rückwärts ein Ziel unter die Kopfzeile rollt. Unter `md` stehen Karten,
 * deshalb 1024 und 1366 px.
 */
test('Personenliste (LFH-373): kein Fokusziel verschwindet hinter der stehenden Kopfzeile', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Fokus 373 Liste ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  const ANZAHL = 14;
  for (let n = 1; n <= ANZAHL; n += 1) {
    const person = await page.request.post(`/api/incidents/${einsatzId}/persons`, {
      data: { name: `Person ${String(n).padStart(2, '0')}` },
    });
    expect(person.ok(), await person.text()).toBeTruthy();
  }

  const gemessen: string[] = [];
  for (const flaeche of [
    { width: 1024, height: 600 },
    { width: 1366, height: 520 },
  ]) {
    await page.setViewportSize(flaeche);
    for (const dichte of ['kompakt', 'handschuh']) {
      const lauf = `${flaeche.width}×${flaeche.height}/${dichte}`;
      await ladeInDichte(page, `/einsaetze/${einsatzId}/personen`, dichte);
      const zeilen = page.locator('tr.ant-table-row');
      await expect(zeilen).toHaveCount(ANZAHL);
      await expect(page.locator('.ant-table-sticky-holder')).toHaveCSS('position', 'sticky');
      const reserve = await page.evaluate(
        () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
      );
      expect(reserve, `${lauf}: Vorbedingung — die Seite muss scrollen`).toBeGreaterThan(0);

      await zeilen.first().locator('a, button, [tabindex="0"]').first().focus();
      const vor = await pruefeFokusVerdeckung(page, ANZAHL * 3);
      expect(vor.stoppsInTabelle, `${lauf}: vorwärts durch die Tabelle`).toBeGreaterThanOrEqual(
        ANZAHL - 1,
      );
      expect(vor.verdeckt, `${lauf} vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

      await zeilen.last().locator('a, button, [tabindex="0"]').last().focus();
      const rueck = await pruefeFokusVerdeckung(page, ANZAHL * 3, 'Shift+Tab');
      expect(
        rueck.stoppsAnTabellenkopf,
        `${lauf}: Vorbedingung — rückwärts muss der Lauf die Kopfzeile erreichen`,
      ).toBeGreaterThan(0);
      expect(rueck.verdeckt, `${lauf} rückwärts:\n${rueck.verdeckt.join('\n')}`).toEqual([]);

      await zeilen.last().locator('a, button, [tabindex="0"]').last().focus();
      const mittelpunkt = await mittelpunktUnterKopf(page, ANZAHL * 3);
      expect(mittelpunkt, `${lauf}: Mittelpunkt unter der Kopfzeile`).toEqual([]);
      gemessen.push(
        `${lauf}: ${vor.stoppsInTabelle} Tabellenstopps vorwärts, ${rueck.stoppsAnTabellenkopf} an der Kopfzeile rückwärts`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── LLH-1358: erste Zeile rückwärts unter der stehenden Kopfzeile ─────────────────────────────
//
// Nachzug aus LLH-1102 (Gefahrenmatrix): Chromium beschneidet den Fokusrand
// (`scroll-margin-top`) an der Oberkante des Scrollcontainers `.ant-table-body`, den jede Tabelle
// mit waagerechtem Scrollen (`scroll.x`) trägt. Die erste Zeile beginnt genau dort; rückwärts in
// sie getabbt, rollt der Browser die Seite nur bis an den Rahmen, und ein Ziel außerhalb der
// fixierten Kennung bleibt unter der Kopfzeile (vor der Korrektur gemessen, Handschuh: Aktionsmenü
// der Benutzerliste in der rechts fixierten Spalte 57 von 72 px bei 390 px, Ziele der
// Personenliste 38 von 72 px bei 1024 px, beide mit dem Mittelpunkt). Die Kennung links rollt der
// Browser richtig (Einheiten: bündig unter der Kopfzeile).
//
// Gemessen wird schärfer als der Kern: das Ziel muss GANZ unter der Kopfzeile stehen
// (`useFokusUnterKopf`, `components/fokusUnterKopf.ts`, rollt genau so weit).

interface ErsteZeileBefund {
  /** Wie weit die erste Zeile beim letzten Stopp davor unter der Kopfzeile lag (px). */
  vorher: number | null;
  /** Je Stopp in der ersten Zeile: Name, ob in der fixierten Kennung, Überdeckung in px. */
  stopps: { name: string; kennung: boolean; ueberdeckt: number }[];
}

/**
 * Läuft rückwärts, bis der Fokus die erste Zeile wieder verlässt, und misst jeden Stopp in ihr
 * gegen die stehende Kopfzeile. Start: das letzte Ziel der letzten Zeile (vom Aufrufer gesetzt).
 */
async function ersteZeileRueckwaerts(page: Page, schritte: number): Promise<ErsteZeileBefund> {
  const befund: ErsteZeileBefund = { vorher: null, stopps: [] };
  for (let i = 0; i < schritte; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const s = await page.evaluate(() => {
      const f = document.activeElement as HTMLElement | null;
      const kopf = document.querySelector('.ant-table-sticky-holder');
      const erste = document.querySelector('.ant-table-tbody tr.ant-table-row');
      if (!f || !kopf || !erste) return null;
      const k = kopf.getBoundingClientRect();
      const r = f.getBoundingClientRect();
      return {
        inErster: erste.contains(f),
        inKoerper: f.closest('.ant-table-tbody') != null,
        kennung: f.closest('.ant-table-cell-fix-start') != null,
        name: (f.getAttribute('aria-label') ?? f.textContent ?? '').trim().slice(0, 30),
        ueberdeckt: Math.max(0, Math.min(r.bottom, k.bottom) - Math.max(r.top, k.top)),
        ersteUnterKopf: k.bottom - erste.getBoundingClientRect().top,
      };
    });
    if (s == null) continue;
    if (s.inErster) {
      befund.stopps.push({ name: s.name, kennung: s.kennung, ueberdeckt: s.ueberdeckt });
    } else if (befund.stopps.length > 0) {
      break;
    } else if (s.inKoerper) {
      befund.vorher = s.ersteUnterKopf;
    }
  }
  return befund;
}

/** Vorbedingungen und Urteil für einen Lauf; liefert die Messzeile. */
async function pruefeErsteZeile(page: Page, lauf: string, schritte: number): Promise<string> {
  const kopf = page.locator('.ant-table-sticky-holder');
  await expect(kopf, `${lauf}: Vorbedingung — die Kopfzeile steht`).toHaveCSS('position', 'sticky');
  // Der Fall entsteht am Scrollcontainer des waagerechten Scrollens, nicht erst beim Überlauf.
  await expect(
    page.locator('.ant-table-body'),
    `${lauf}: Vorbedingung — waagerechtes Scrollen (Scrollcontainer)`,
  ).toHaveCSS('overflow-x', /auto|scroll/);
  const befund = await ersteZeileRueckwaerts(page, schritte);
  expect(
    befund.vorher ?? 0,
    `${lauf}: Vorbedingung — die erste Zeile lag vor dem Sprung unter der Kopfzeile`,
  ).toBeGreaterThan(0);
  expect(
    befund.stopps.length,
    `${lauf}: Vorbedingung — Stopps in der ersten Zeile`,
  ).toBeGreaterThan(0);
  // 1 px Spiel: der Browser rollt auf ganze Pixel, die Kopfzeile endet gebrochen.
  const unterKopf = befund.stopps
    .filter((s) => s.ueberdeckt > 1)
    .map((s) => `${s.name}${s.kennung ? ' (Kennung)' : ''}: ${s.ueberdeckt.toFixed(1)} px`);
  expect(unterKopf, `${lauf}: Ziele der ersten Zeile unter der Kopfzeile`).toEqual([]);
  return (
    `${lauf}: erste Zeile vorher ${Math.round(befund.vorher!)} px unter dem Kopf, ` +
    `${befund.stopps.length} Stopps (${befund.stopps.filter((s) => s.kennung).length} in der Kennung)`
  );
}

const ERSTE_ZEILE_FLAECHEN = [
  { width: 390, height: 400 },
  { width: 1024, height: 600 },
];

/** Katalogtabelle direkt: Aktionsmenü in der rechts fixierten Spalte. */
test('Erste Zeile (LLH-1358): Benutzerliste — rückwärts steht kein Ziel unter der Kopfzeile', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const LAUF = Date.now();
  const ANZAHL = 12;
  for (let i = 0; i < ANZAHL; i += 1) {
    const antwort = await page.request.post('/api/users', {
      data: {
        anzeigename: `Erste Zeile ${LAUF} ${String(i).padStart(2, '0')}`,
        benutzername: `e2e-erste-${LAUF}-${i}`,
        passwort: 'e2e-fokus-pw-123',
      },
    });
    expect(antwort.ok(), `Seeding Benutzer ${i}: ${await antwort.text()}`).toBeTruthy();
  }
  const gemessen: string[] = [];
  for (const flaeche of ERSTE_ZEILE_FLAECHEN) {
    const lauf = `${flaeche.width}×${flaeche.height}/handschuh`;
    await page.setViewportSize(flaeche);
    await ladeInDichte(page, '/admin/benutzer', 'handschuh');
    // Die Liste ist global und blättert ab 50 Zeilen: auf die gesäten Zeilen verengen.
    await page.getByPlaceholder('Name oder Benutzername').fill(`Erste Zeile ${LAUF}`);
    const zeilen = page.locator('tr.ant-table-row');
    await expect(zeilen).toHaveCount(ANZAHL);
    await zeilen.last().locator('a, button, [tabindex="0"]').last().focus();
    gemessen.push(await pruefeErsteZeile(page, lauf, ANZAHL * 4));
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/** Tabellenzweig der `Datensicht` (ab `md`; darunter stehen Karten). */
test('Erste Zeile (LLH-1358): Personenliste — rückwärts steht kein Ziel unter der Kopfzeile', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Erste Zeile Personen ${Date.now()}` },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const { id: einsatzId } = (await antwort.json()) as { id: number };
  const ANZAHL = 14;
  for (let n = 1; n <= ANZAHL; n += 1) {
    const person = await page.request.post(`/api/incidents/${einsatzId}/persons`, {
      data: { name: `Person ${String(n).padStart(2, '0')}` },
    });
    expect(person.ok(), await person.text()).toBeTruthy();
  }
  const gemessen: string[] = [];
  for (const flaeche of ERSTE_ZEILE_FLAECHEN) {
    const lauf = `${flaeche.width}×${flaeche.height}/handschuh`;
    await page.setViewportSize(flaeche);
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personen`, 'handschuh');
    if (flaeche.width < 768) {
      // Unter `md` Karten statt Tabelle: keine stehende Kopfzeile, kein Fall.
      await expect(page.locator('[data-lfh="datensicht-karte"]').first()).toBeVisible();
      await expect(page.locator('.ant-table')).toHaveCount(0);
      gemessen.push(`${lauf}: Karten, keine Tabelle`);
      continue;
    }
    const zeilen = page.locator('tr.ant-table-row');
    await expect(zeilen).toHaveCount(ANZAHL);
    await zeilen.last().locator('a, button, [tabindex="0"]').last().focus();
    gemessen.push(await pruefeErsteZeile(page, lauf, ANZAHL * 6));
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// Die Einheiten-Gliederung als Baumtabelle ging mit LLH-2542 in der Tafel der Seite „Kräfte“
// auf (keine Tabelle mit stehender Kopfzeile mehr); ihr Fall „Erste Zeile“ entfällt mit ihr.

// ── LFH-811: Fokus in jedem Kartenmodus unter `lg` ────────────────────────────────────────────
//
// Unter `lg` trägt während eines Kartenmodus ein Band im Kartenfuß die Bedienung
// (`ZeichnenSteuerung`, `PlatzierSteuerung`, `MessSteuerung`), gestapelt mit der ausgeklappten
// Zeitachse. Zwei Wege, ein Fokusziel zu verlieren, und der Kern sieht beide nur per Opt-in:
//  - Überdeckung durch Knopfblock, linke Überlagerung oder ein anderes Band. Die Bänder sind
//    Flow-Geschwister im absolut positionierten Fuß (nie selbst absolut, LFH-355), weder
//    `sticky` noch `fixed` — deshalb über `zusatzKandidaten` (`KARTEN_AUFBAUTEN`).
//  - Abschneiden: die Zeitachse gibt Höhe ab und rollt in sich (`bandStil(…, nachgiebig)`), der
//    Fuß endet an der Karte — also `beschnitt`.
// Dichte `handschuh`: die höchsten Bänder, die meiste Stauchung.

const MODUS_BILD = 'Lageplan Fokusprobe';
/** 1 × 1-PNG, wie in `lagekarte-touch.spec.ts`. */
const MODUS_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
/** Tabulaturziel: aktiv und nicht per `tabindex="-1"` ausgenommen (Segmentleiste: roving). */
const TABSTOPP =
  'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), [tabindex="0"]';
/** Kleinster sichtbarer Anteil über beide Richtungen, als „sichtbar/Zielhöhe px“. */
function rest(...laeufe: Verdeckungsbefund[]): string {
  const reste = laeufe.flatMap((l) => (l.kleinsterRestInRegion ? [l.kleinsterRestInRegion] : []));
  if (reste.length === 0) return '—';
  const r = reste.reduce((a, b) => (b.sichtbar / b.ziel < a.sichtbar / a.ziel ? b : a));
  return `${Math.round(r.sichtbar)}/${Math.round(r.ziel)} px`;
}

/** Das Modusband: jedes Kind des Fußes außer Zeitachse und Maßstab. */
const MODUSBAND =
  '[data-lfh="karten-fuss"] > :not([data-lfh="zeitachse"]):not([data-lfh="massstab"])';

interface Kartenmodus {
  name: string;
  /** Adresszusatz, mit dem die Karte geöffnet wird. */
  query?: (saat: { schadenId: number }) => string;
  /** Vor dem Öffnen gesetzte `localStorage`-Einträge. */
  speicher?: Record<string, string>;
  betreten?: (page: Page, breit768: boolean) => Promise<void>;
}

const KARTENMODI: Kartenmodus[] = [
  {
    name: 'Zone',
    betreten: async (page) => {
      await waehleWerkzeug(page, 'Gefahrengebiet');
    },
  },
  {
    name: 'Platzieren',
    query: ({ schadenId }) => `?platzieren=schaden:${schadenId}`,
  },
  {
    name: 'Taktisches Zeichen',
    betreten: async (page) => {
      const wahl = await oeffneBaukasten(page);
      await wahl
        .getByRole('radiogroup', { name: 'Was ist es?' })
        .getByRole('radio', { name: 'Einheit', exact: true })
        .click();
      await wahl.getByRole('button', { name: 'Stempeln', exact: true }).click();
      await expect(wahl).toBeHidden();
    },
  },
  {
    name: 'Bild einpassen',
    speicher: {
      'lfh:lagekarte:ebenen-gruppen': JSON.stringify({ hintergrund: true, bilder: true }),
    },
    betreten: async (page, breit768) => {
      // Bei 768 px ist die Leiste per Vorgabe offen, bei 390 px zu.
      if (!breit768) await page.getByRole('button', { name: 'Leiste einblenden' }).click();
      await page.getByRole('button', { name: `Aktionen zu ${MODUS_BILD}` }).click();
      await page.getByRole('menuitem', { name: 'Auf der Karte platzieren' }).click();
    },
  },
  {
    name: 'Messen',
    betreten: async (page) => {
      await page
        .locator('[data-lfh="karten-knoepfe"]')
        .getByRole('button', { name: 'Messen', exact: true })
        .click();
    },
  },
];

for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  test.describe(`Lagekarte bei ${viewport.width} px (LFH-811): kein Fokusziel im Kartenmodus verdeckt`, () => {
    test.use({ viewport });

    for (const modus of KARTENMODI) {
      test(`${modus.name}: Tab und Shift+Tab durch Knöpfe, Modusband und Zeitachse`, async ({
        page,
      }) => {
        test.setTimeout(180_000);
        await ohneDevtoolsKnopf(page);
        await anmelden(page);

        const einsatz = await page.request.post('/api/incidents', {
          data: { bezeichnung: `Fokus 811 ${Date.now()}` },
        });
        expect(einsatz.ok(), await einsatz.text()).toBeTruthy();
        const { id: einsatzId } = (await einsatz.json()) as { id: number };
        // Zwei Stände: erst dann trägt die Zeitachse ihre volle Bedienung (Leiste, Stand-Knöpfe).
        for (const bezeichnung of ['Stand A', 'Stand B']) {
          const stand = await page.request.post(`/api/incidents/${einsatzId}/situation-snapshots`, {
            data: { bezeichnung },
          });
          expect(stand.ok(), await stand.text()).toBeTruthy();
        }
        const schaden = await page.request.post(`/api/incidents/${einsatzId}/damages`, {
          data: { typ: 'sachschaden', ausmass: 'gering', ort: 'Fokusprobe Keller' },
        });
        expect(schaden.ok(), await schaden.text()).toBeTruthy();
        const { id: schadenId } = (await schaden.json()) as { id: number };
        const bild = await page.request.post(`/api/incidents/${einsatzId}/map/background-images`, {
          multipart: {
            datei: { name: 'plan.png', mimeType: 'image/png', buffer: MODUS_PNG },
            ecken: JSON.stringify([
              [8.796, 53.08],
              [8.804, 53.08],
              [8.804, 53.075],
              [8.796, 53.075],
            ]),
            name: MODUS_BILD,
          },
        });
        expect(bild.ok(), await bild.text()).toBeTruthy();

        // Dichte ZUERST: `stelleDichte` lädt neu, und `?platzieren=` ist ein Auftrag, den die Karte
        // anwendet und aus der Adresse räumt — ein Neuladen danach liefe ohne Modus.
        await stelleDichte(page, 'handschuh');
        await page.evaluate((speicher) => {
          localStorage.setItem('lfh:lagekarte:zeitachse-eingeklappt', '0');
          localStorage.removeItem('lfh:lagekarte:leiste-offen:unter-lg');
          localStorage.removeItem('lfh:lagekarte:leiste-offen:ab-lg');
          for (const [schluessel, wert] of Object.entries(speicher)) {
            localStorage.setItem(schluessel, wert);
          }
        }, modus.speicher ?? {});
        await page.goto(`/einsaetze/${einsatzId}/lagekarte${modus.query?.({ schadenId }) ?? ''}`);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');
        await expect(
          page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas'),
        ).toHaveCount(1, { timeout: 60_000 });
        await modus.betreten?.(page, viewport.width >= 768);

        // Vorbedingungen: der Modus läuft, die Leiste ist zu, die Zeitachse steht ausgeklappt
        // daneben, und das Modusband ist ein direktes Kind des Fußes — nur dann sieht es der Kern.
        await expect(page.locator(MODUSBAND)).toHaveCount(1);
        await expect(page.locator('#lagekarte-leiste')).toBeHidden();
        await expect(page.getByRole('button', { name: 'Zeitachse ausblenden' })).toBeVisible();
        const bandStopps = await page.locator(MODUSBAND).evaluate((band, sel) => {
          const stopps = Array.from(band.querySelectorAll<HTMLElement>(sel));
          stopps.forEach((el, i) => el.setAttribute('data-e2e-fokus', `band-${i}`));
          return stopps.length;
        }, TABSTOPP);
        expect(bandStopps, 'Vorbedingung: das Modusband trägt Tabulaturziele').toBeGreaterThan(0);
        const hoehen = await page.evaluate((bandSel) => {
          const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
          const karte = r('[data-testid="kartenflaeche"]');
          return {
            karte: Math.round(karte.height),
            zeitachse: Math.round(r('[data-lfh="zeitachse"]').height),
            bandOben: Math.round(r(bandSel).top - karte.top),
          };
        }, MODUSBAND);

        const optionen = {
          zusatzKandidaten: KARTEN_AUFBAUTEN,
          region: '[data-lfh="zeitachse"]',
          beschnitt: true,
        };
        const alleBandStopps = Array.from({ length: bandStopps }, (_, i) => `band-${i}`).sort();

        // Vorwärts ab dem Knopfblock: der Fuß steht im DOM dahinter.
        await page
          .locator('[data-lfh="karten-knoepfe"]')
          .getByRole('button', { name: 'Hineinzoomen', exact: true })
          .focus();
        const vor = await pruefeFokusVerdeckung(page, 30, 'Tab', optionen);
        expect([...vor.besuchteZiele].sort(), 'vorwärts: jedes Ziel im Modusband besucht').toEqual(
          alleBandStopps,
        );
        expect(vor.stoppsInRegion, 'vorwärts: durch die Zeitachse').toBeGreaterThan(0);
        expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

        // Rückwärts ab dem letzten Ziel im Fuß.
        await page.locator('[data-lfh="karten-fuss"]').evaluate((fuss, sel) => {
          const stopps = fuss.querySelectorAll<HTMLElement>(sel);
          stopps[stopps.length - 1].focus();
        }, TABSTOPP);
        const rueck = await pruefeFokusVerdeckung(page, 30, 'Shift+Tab', optionen);
        expect(
          [...rueck.besuchteZiele].sort(),
          'rückwärts: jedes Ziel im Modusband besucht',
        ).toEqual(alleBandStopps);
        expect(rueck.stoppsInRegion, 'rückwärts: durch die Zeitachse').toBeGreaterThan(0);
        expect(rueck.verdeckt, `rückwärts:\n${rueck.verdeckt.join('\n')}`).toEqual([]);

        test.info().annotations.push({
          type: 'messwert',
          description:
            `${viewport.width}×${viewport.height}/handschuh ${modus.name}: Karte ${hoehen.karte} px, ` +
            `Zeitachse ${hoehen.zeitachse} px, Band ${hoehen.bandOben} px unter der Kartenoberkante, ` +
            `${bandStopps} Bandziele, ${vor.stoppsInRegion}/${rueck.stoppsInRegion} Zeitachsenstopps vor/rück, ` +
            `kleinster sichtbarer Rest eines Zeitachsenziels ${rest(vor, rueck)}, keines ganz verdeckt`,
        });
      });
    }
  });
}

/**
 * Einheit aus Vorlage bilden (LLH-1049): Kopf, je Fahrzeug und Person ein Kästchen, die Aktion
 * mit Zusammenfassung — eine lange Seite ohne eigene Leiste. Vorwärts darf kein Ziel unter einer
 * stehenden Fläche am unteren Rand verschwinden, rückwärts keins hinter dem klebenden Kopf (ab
 * `md`). Jedes Ziel muss besucht werden; Vorbedingung ist eine Bildlaufreserve, sonst käme kein
 * Ziel in die Nähe eines Rands.
 */
for (const viewport of [
  { width: 1366, height: 520 },
  { width: 390, height: 420 },
]) {
  for (const dichte of ['kompakt', 'handschuh']) {
    test(`Einheit aus Vorlage (LLH-1049): kein Ziel verdeckt bei ${viewport.width}px, ${dichte}`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await ohneDevtoolsKnopf(page);
      await page.setViewportSize(viewport);
      await anmelden(page);
      const einsatzId = await einsatzAnlegenPerApi(page, `Fokus Vorlage ${Date.now()}`);
      const v = await seedeVorlage(page, 'Fokus ');
      await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
      await page.goto(`/einsaetze/${einsatzId}/einheiten/aus-vorlage/${v.vorlageId}`);
      await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
      const main = page.getByRole('main');
      await expect(main.getByRole('checkbox', { name: v.fahrzeuge.rtw2 })).toHaveCount(1);

      const ziele = [
        { name: 'Name', fokus: main.getByLabel('Name', { exact: true }) },
        {
          name: 'Abschnitt',
          fokus: main.getByRole('combobox', { name: 'Abschnitt', exact: true }),
        },
        ...[...Object.values(v.fahrzeuge), ...Object.values(v.personen)].map((name) => ({
          name,
          fokus: main.getByRole('checkbox', { name }),
        })),
        ...['Einheit bilden', 'Abbrechen'].map((name) => ({
          name,
          fokus: main.getByRole('button', { name, exact: true }),
        })),
      ];
      for (const { name, fokus } of ziele) {
        await expect(fokus, name).toHaveCount(1);
        await fokus.evaluate((el, kennung) => el.setAttribute('data-e2e-fokus', kennung), name);
      }
      const reserve = await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      );
      expect(reserve, 'Vorbedingung: die Seite rollt').toBeGreaterThan(0);

      await ziele[0].fokus.focus();
      await page.keyboard.press('Shift+Tab');
      const vor = await pruefeFokusVerdeckung(page, ziele.length + 2);
      expect(vor.besuchteZiele.sort(), 'jedes Ziel der Seite muss per Tab besucht werden').toEqual(
        ziele.map(({ name }) => name).sort(),
      );
      expect(vor.verdeckt, vor.verdeckt.join('\n')).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await ziele[ziele.length - 1].fokus.focus();
      const zurueck = await pruefeFokusVerdeckung(page, ziele.length + 2, 'Shift+Tab');
      if (viewport.width >= 768) {
        expect(zurueck.fixierteKandidaten, 'Vorbedingung: der Kopf klebt').toBeGreaterThan(0);
      }
      expect(zurueck.verdeckt, zurueck.verdeckt.join('\n')).toEqual([]);
      test.info().annotations.push({
        type: 'messwert',
        description:
          `${viewport.width}px ${dichte}: ${vor.besuchteZiele.length} Ziele, Reserve ${reserve}px, ` +
          `${vor.stoppsBeruehrt + zurueck.stoppsBeruehrt} Stopps an einer stehenden Fläche`,
      });
    });
  }
}

async function einsatzAnlegenPerApi(page: Page, bezeichnung: string): Promise<number> {
  const antwort = await page.request.post('/api/incidents', { data: { bezeichnung } });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  return ((await antwort.json()) as { id: number }).id;
}

/**
 * Unterkunft planen (LLH-1525, Prüfliste LLH-1520 Kriterium 13): eine lange Seite ohne eigene
 * Leiste, deren Eingaben nur auf der Seite leben. Gemessen im vollsten Stand der Grundlage
 * (Trennung an, zwei Räume, ein Abzug), vorwärts gegen stehende Flächen am unteren Rand und
 * rückwärts gegen den klebenden Kopf. Die Ziele werden GENERISCH markiert (alles, was der Browser
 * per Tab anläuft, in `main`), und der Lauf muss jedes besuchen — sonst wäre „0 verdeckt" trivial
 * wahr. Danach derselbe Nachweis im Dialog „Nachforderungen anlegen“ bei 390 px im Handschuh.
 */
const UNTERKUNFT_STELLE = 'Sporthalle Fokusweg';

async function unterkunftSeite(page: Page, dichte: string) {
  const einsatzId = await einsatzAnlegenPerApi(page, `Fokus Unterkunft ${Date.now()}`);
  const stelle = await page.request.post(`/api/incidents/${einsatzId}/care/positions`, {
    data: { bezeichnung: UNTERKUNFT_STELLE, art: 'notunterkunft', kapazitaet_personen: 30 },
  });
  expect(stelle.ok(), await stelle.text()).toBeTruthy();
  const { id: stelleId } = (await stelle.json()) as { id: number };
  await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
  await page.goto(`/einsaetze/${einsatzId}/betreuung/${stelleId}/unterkunft`);
  await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

  const grundlage = page.getByRole('region', { name: 'Grundlage', exact: true });
  await grundlage.getByRole('switch', { name: 'Nach Männern und Frauen trennen' }).click();
  const raum1 = grundlage.getByRole('group', { name: 'Raum 1' });
  await raum1.getByLabel('Länge Raum 1 (m)').fill('20');
  await raum1.getByLabel('Breite Raum 1 (m)').fill('10');
  await raum1.getByRole('button', { name: 'Abzug hinzufügen', exact: true }).click();
  await grundlage.getByRole('button', { name: 'Raum hinzufügen', exact: true }).click();
  await expect(grundlage.getByRole('group', { name: 'Raum 2' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Kapazität übernehmen · 50 Plätze', exact: true }),
  ).toBeEnabled();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return einsatzId;
}

/**
 * Lässt die Leiste „Alarme und Eingänge“ am Handschirm erscheinen (LLH-2521): ein zweites Konto
 * meldet in seinem eigenen API-Kontext eine Lagemeldung (eigene Aktionen melden nichts, Muster
 * `eingangsband-ausweichen.spec.ts`). Gezielt statt dem Zufall überlassen: vorher stand sie nur,
 * wenn ein anderer Test einen Org-Hinweis hinterlassen hatte.
 */
async function handyLeisteMitEingang(page: Page, einsatzId: number) {
  const konto = await benutzerAnlegen(page, 'fuehrungspersonal', 'E2E Leiste Fokusweg');
  await mitgliedEintragen(page, String(einsatzId), konto.id, 'fuehrungspersonal');
  const zweiter = await request.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const login = await zweiter.post('/api/auth/login', {
      data: { benutzername: konto.benutzername, passwort: konto.passwort },
    });
    expect(login.ok(), `Anmelden zweites Konto: ${login.status()}`).toBe(true);
    const meldung = await zweiter.post(`/api/incidents/${einsatzId}/reports`, {
      data: {
        absender: 'Abschnitt Halle',
        meldeweg: 'funk',
        inhalt: 'Feldbetten für Raum 2 eingetroffen.',
        meldungsart: 'lagemeldung',
        ereigniszeit: '2026-10-01 09:30:00',
      },
    });
    expect(meldung.ok(), `Lagemeldung: ${meldung.status()} ${await meldung.text()}`).toBe(true);
  } finally {
    await zweiter.dispose();
  }
  const leiste = page.locator('[data-lfh="handy-leiste"]');
  await expect(leiste).toContainText('1 Eingang', { timeout: 20_000 });
  return leiste;
}

/**
 * Rollt jeden markierten Knopf ganz in den Streifen der Leiste (Unterkante 4 px über dem
 * Fensterrand), fokussiert das Ziel davor ohne Rollen und drückt Tab. Gemeldet wird jeder Knopf,
 * der danach ganz hinter der Leiste liegt. Knöpfe, die sich nicht so weit rollen lassen
 * (Seitenanfang oder -ende), zählen nicht.
 */
async function knoepfeAmUnterenRand(page: Page, markiert: Locator, leiste: Locator) {
  const verdeckt: string[] = [];
  let geprueft = 0;
  const anzahl = await markiert.count();
  for (let i = 1; i < anzahl; i += 1) {
    const ziel = markiert.nth(i);
    if ((await ziel.evaluate((el) => el.tagName)) !== 'BUTTON') continue;
    const gerollt = await page.evaluate(
      ({ davor, ziel }) => {
        const z = document.querySelector<HTMLElement>(`[data-e2e-fokus="${CSS.escape(ziel)}"]`)!;
        const soll = scrollY + z.getBoundingClientRect().bottom - (innerHeight - 4);
        window.scrollTo(0, soll);
        if (Math.abs(scrollY - soll) > 1) return false;
        document
          .querySelector<HTMLElement>(`[data-e2e-fokus="${CSS.escape(davor)}"]`)!
          .focus({ preventScroll: true });
        return true;
      },
      {
        davor: (await markiert.nth(i - 1).getAttribute('data-e2e-fokus'))!,
        ziel: (await ziel.getAttribute('data-e2e-fokus'))!,
      },
    );
    if (!gerollt) continue;
    await page.keyboard.press('Tab');
    await expect(ziel).toBeFocused();
    await expect(leiste).toBeVisible();
    geprueft += 1;
    const befund = await ziel.evaluate((el) => {
      const z = el.getBoundingClientRect();
      const k = document.querySelector('[data-lfh="handy-leiste"]')!.getBoundingClientRect();
      return z.top >= k.top - 0.5 && z.bottom <= k.bottom + 0.5
        ? `${el.getAttribute('data-e2e-fokus')} bei ${Math.round(z.top)}–${Math.round(z.bottom)} ganz hinter der Leiste ${Math.round(k.top)}–${Math.round(k.bottom)}`
        : null;
    });
    if (befund) verdeckt.push(befund);
  }
  return { verdeckt, geprueft };
}

/** Markiert jedes Ziel unter `wurzel`, das der Browser per Tab anläuft, und liefert die Namen. */
async function markiereTabZiele(wurzel: Locator): Promise<string[]> {
  return wurzel.evaluate((w) => {
    for (const alt of document.querySelectorAll('[data-e2e-fokus]'))
      alt.removeAttribute('data-e2e-fokus');
    const namen: string[] = [];
    const kandidaten = w.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, [tabindex]',
    );
    for (const el of kandidaten) {
      if (el.tabIndex < 0) continue;
      if ((el as HTMLButtonElement).disabled) continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      if (el instanceof HTMLInputElement && el.type === 'hidden') continue;
      if (el instanceof HTMLInputElement && el.type === 'radio' && !el.checked) continue;
      // `visibility: hidden` läuft der Browser nicht an (antds verborgenes Löschkreuz einer Suche).
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const name = `ziel-${namen.length}:${(el.getAttribute('aria-label') ?? el.textContent ?? el.getAttribute('type') ?? el.tagName).trim().slice(0, 32)}`;
      el.setAttribute('data-e2e-fokus', name);
      namen.push(name);
    }
    return namen;
  });
}

for (const viewport of [
  { width: 1366, height: 520 },
  { width: 390, height: 600 },
]) {
  for (const dichte of ['kompakt', 'handschuh']) {
    test(`Unterkunft planen (LLH-1525): kein Ziel verdeckt bei ${viewport.width}px, ${dichte}, vorwärts und rückwärts`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await ohneDevtoolsKnopf(page);
      await page.setViewportSize(viewport);
      await anmelden(page);
      await unterkunftSeite(page, dichte);

      const ziele = await markiereTabZiele(page.getByRole('main'));
      // Mindestens: Ansicht, Grundlage, Schalter, je Raum Bezeichnung/Länge/Breite/Belegung,
      // Abzug (2 Felder, entfernen), 2× Abzug hinzufügen, 2× Raum entfernen, Raum hinzufügen.
      expect(ziele.length, ziele.join(' | ')).toBeGreaterThanOrEqual(17);
      const reserve = await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      );
      expect(reserve, 'Vorbedingung: die Seite rollt').toBeGreaterThan(200);

      const markiert = page.getByRole('main').locator('[data-e2e-fokus]');
      await page.evaluate(() => window.scrollTo(0, 0));
      await markiert.first().focus();
      await page.keyboard.press('Shift+Tab');
      const vor = await pruefeFokusVerdeckung(page, ziele.length + 2);
      expect([...vor.besuchteZiele].sort(), 'vorwärts: jedes Ziel besucht').toEqual(
        [...ziele].sort(),
      );
      expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await markiert.last().focus();
      await page.keyboard.press('Tab');
      const zurueck = await pruefeFokusVerdeckung(page, ziele.length + 2, 'Shift+Tab');
      expect([...zurueck.besuchteZiele].sort(), 'rückwärts: jedes Ziel besucht').toEqual(
        [...ziele].sort(),
      );
      if (viewport.width >= 768) {
        expect(zurueck.fixierteKandidaten, 'Vorbedingung: der Kopf klebt').toBeGreaterThan(0);
      }
      expect(zurueck.verdeckt, `rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual([]);
      test.info().annotations.push({
        type: 'messwert',
        description:
          `${viewport.width}×${viewport.height} ${dichte}: ${ziele.length} Ziele, Reserve ${reserve}px, ` +
          `${vor.stoppsBeruehrt}/${zurueck.stoppsBeruehrt} Stopps an einer stehenden Fläche vor/rück, ` +
          `${vor.fixierteKandidaten}/${zurueck.fixierteKandidaten} fixierte Kandidaten, 0 verdeckt`,
      });
    });
  }
}

/**
 * Dasselbe mit der Leiste „Alarme und Eingänge“ am Handschirm (LLH-2521). Sie steht fest über dem
 * unteren Rand; vorher rollte der Browser ein getabbtes Ziel nur bis an den Fensterrand, ganz
 * hinter sie („Abzug hinzufügen“ und „Raum 1 entfernen“ bei 390 × 600, kompakt). Die Leiste
 * klappt bei Fokus in einem Feld ein und kommt auf dem nächsten Knopf wieder: der Lauf prüft
 * damit auch den Wechsel, in dem der Browser den Knopf rollt, bevor sie wieder steht.
 *
 * Mutationsprobe (gefahren 17.12.2026): die Grundregel `:root { scroll-padding-block-end }` in
 * `index.css` entfernt und die Leiste in `pages/befehlAktionsleiste.css` auf `0px` gesetzt → rot
 * in kompakt am unteren Rand, sechs Knöpfe bei 566–596 ganz hinter der Leiste 552–600, wie im
 * CI-Lauf. Im Handschuh sind die Knöpfe so hoch wie die Leiste und liegen nie ganz dahinter.
 */
for (const dichte of ['kompakt', 'handschuh']) {
  test(`Unterkunft planen (LLH-2521): kein Ziel hinter der Leiste „Alarme und Eingänge“ bei 390px, ${dichte}, vorwärts und rückwärts`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await ohneDevtoolsKnopf(page);
    await page.setViewportSize({ width: 390, height: 600 });
    await anmelden(page);
    const einsatzId = await unterkunftSeite(page, dichte);
    const leiste = await handyLeisteMitEingang(page, einsatzId);

    const ziele = await markiereTabZiele(page.getByRole('main'));
    expect(ziele.length, ziele.join(' | ')).toBeGreaterThanOrEqual(17);
    const markiert = page.getByRole('main').locator('[data-e2e-fokus]');

    await page.evaluate(() => window.scrollTo(0, 0));
    await markiert.first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(leiste, 'Vorbedingung: die Leiste steht').toBeVisible();
    const vor = await pruefeFokusVerdeckung(page, ziele.length + 2);
    expect([...vor.besuchteZiele].sort(), 'vorwärts: jedes Ziel besucht').toEqual(
      [...ziele].sort(),
    );
    expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await markiert.last().focus();
    await page.keyboard.press('Tab');
    const zurueck = await pruefeFokusVerdeckung(page, ziele.length + 2, 'Shift+Tab');
    expect([...zurueck.besuchteZiele].sort(), 'rückwärts: jedes Ziel besucht').toEqual(
      [...ziele].sort(),
    );
    expect(zurueck.verdeckt, `rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual([]);
    // Gezielt die Lage aus dem roten CI-Lauf: Ob der Lauf oben ein Ziel unter die Leiste bringt,
    // hängt an Schrift und Zeilenhöhen. Deshalb jeden Knopf vorher so rollen, dass er ganz im
    // Streifen der Leiste liegt, und ihn per Tab vom Ziel davor anlaufen. Ohne Abstand rollt der
    // Browser nicht (das Ziel liegt ja im Fenster), und es bleibt ganz verdeckt.
    const amRand = await knoepfeAmUnterenRand(page, markiert, leiste);
    expect(amRand.verdeckt, `am unteren Rand:\n${amRand.verdeckt.join('\n')}`).toEqual([]);
    expect(amRand.geprueft, 'Vorbedingung: Knöpfe am unteren Rand geprüft').toBeGreaterThanOrEqual(
      3,
    );
    // Die Leiste stand während des Laufs: auf einem Knopf ist sie wieder da.
    await markiert.last().focus();
    await expect(leiste).toBeVisible();
    test.info().annotations.push({
      type: 'messwert',
      description:
        `390×600 ${dichte} mit Leiste: ${ziele.length} Ziele, ` +
        `${vor.stoppsBeruehrt}/${zurueck.stoppsBeruehrt} Stopps an einer stehenden Fläche vor/rück, 0 verdeckt`,
    });
  });
}

/**
 * Gegenprobe zur Ausnahme in `index.css` (LLH-2521): Steht die Leiste über der ETB-Erfassung, hält
 * das Dokument ihren Abstand frei. Ein Fokus IN der Erfassung lag dann im freigehaltenen Streifen,
 * und der Browser rollte die Seite (gemessen 0 → 361 px, dieselbe Falle wie LFH-373). Mit Fokus in
 * der Erfassung gilt deshalb kein Abstand der Leiste.
 *
 * Mutationsprobe (gefahren 17.12.2026): die Regel `:root:has(.etb-erfassung-sticky :focus)`
 * entfernt → rot (die Seite rollt von 0 auf 385 px).
 */
test('ETB mit Leiste „Alarme und Eingänge“ (LLH-2521): Fokus in der Erfassung rollt die Seite nicht', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await ohneDevtoolsKnopf(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegenPerApi(page, `Fokus ETB Leiste ${Date.now()}`);
  for (let i = 0; i < 25; i += 1) {
    const eintrag = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: `Fokusprobe ${i}: Pegel steigt.`,
        von: 'ELW 1',
        an: 'Leitstelle',
      },
    });
    expect(eintrag.ok(), `ETB ${i}: ${eintrag.status()}`).toBe(true);
  }
  await page.goto(`/einsaetze/${einsatzId}/etb`);
  await expect(page.getByText('Fokusprobe 24:', { exact: false })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await handyLeisteMitEingang(page, einsatzId);

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
    'Vorbedingung: die Seite rollt',
  ).toBeGreaterThan(300);
  await page
    .locator('.etb-erfassung-sticky')
    .getByPlaceholder(/Inhalt/)
    .focus();
  // Zwei Bilder Zeit: ein Rollen des Browsers wäre dann geschehen.
  await page.evaluate(
    () => new Promise((fertig) => requestAnimationFrame(() => requestAnimationFrame(fertig))),
  );
  expect(await page.evaluate(() => scrollY), 'Fokus in der Erfassung rollt nicht').toBe(0);
});

/**
 * Zwei Restlagen aus LLH-2521 (LLH-2614), gemessen bei 390 × 844 mit der Leiste „Alarme und
 * Eingänge“: Der Lauf geht vorwärts und rückwärts über alle Ziele der Seite und meldet jedes,
 * das ganz hinter einer stehenden Fläche liegt.
 *
 * Befehlsentwurf: Die Leiste steht über der klebenden Aktionsleiste. Am Seitenende ließ sich
 * nicht weiter rollen; „Fernmeldeskizze anfügen“ und „Schreibweise der Skizze“ blieben hinter ihr.
 */
for (const dichte of ['kompakt', 'handschuh']) {
  test(`Befehlsentwurf (LLH-2614): kein Ziel hinter der Leiste „Alarme und Eingänge“ am Seitenende bei 390px, ${dichte}, vorwärts und rückwärts`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await ohneDevtoolsKnopf(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const einsatzId = await einsatzAnlegenPerApi(page, `Fokus Befehl Leiste ${Date.now()}`);
    const befehl = await page.request.post(`/api/incidents/${einsatzId}/orders`, {
      data: { vorlage: 'befehl_ladef', titel: 'Einsatzbefehl Übung' },
    });
    expect(befehl.ok(), await befehl.text()).toBe(true);
    const befehlId = ((await befehl.json()) as { id: number }).id;
    await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
    await page.goto(`/einsaetze/${einsatzId}/auftraege/befehle/${befehlId}`);
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
    await expect(page.locator('.befehl-print-root').getByLabel('Titel')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const leiste = await handyLeisteMitEingang(page, einsatzId);

    const ziele = await markiereTabZiele(page.getByRole('main'));
    expect(
      ziele.some((z) => z.includes('Fernmeldeskizze')),
      `Vorbedingung: Skizze am Seitenende unter den Zielen\n${ziele.join(' | ')}`,
    ).toBe(true);
    const markiert = page.getByRole('main').locator('[data-e2e-fokus]');

    await page.evaluate(() => window.scrollTo(0, 0));
    await markiert.first().focus();
    await page.keyboard.press('Shift+Tab');
    const vor = await pruefeFokusVerdeckung(page, ziele.length + 2);
    expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await markiert.last().focus();
    await page.keyboard.press('Tab');
    const zurueck = await pruefeFokusVerdeckung(page, ziele.length + 2, 'Shift+Tab');
    expect(zurueck.verdeckt, `rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual([]);

    // Gezielt das Seitenende: ganz unten gerollt liegt der letzte Knopf vor der Aktionsleiste
    // ganz über der Leiste, nicht in ihrem Streifen.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const skizze = page
      .getByRole('main')
      .getByRole('button', { name: /Fernmeldeskizze/ })
      .first();
    await skizze.focus();
    await expect(leiste).toBeVisible();
    const lage = await skizze.evaluate((el) => {
      const z = el.getBoundingClientRect();
      const k = document.querySelector('[data-lfh="handy-leiste"]')!.getBoundingClientRect();
      return { unten: z.bottom, leisteOben: k.top };
    });
    expect(lage.unten, JSON.stringify(lage)).toBeLessThanOrEqual(lage.leisteOben + 0.5);
  });
}

/**
 * Dieselbe Regel an den übrigen klebenden Fußleisten einer Seite (LLH-2614, Ruben 18.12.2026:
 * alle Seitenleisten am Dokumentende): Erfassung auf einer Seite (Aufnahme) und Speicherleiste
 * (Einsatz-Einstellungen „Allgemein“). Vorwärts und rückwärts kein Ziel ganz hinter einer
 * stehenden Fläche, und ganz unten liegt das letzte Ziel vor der Fußleiste über der Leiste.
 */
for (const seite of [
  { name: 'Aufnahme', pfad: 'personen/aufnahme', fuss: 'erfassung-fuss-seite' },
  { name: 'Einstellungen „Allgemein“', pfad: 'einstellungen/allgemein', fuss: 'speicherleiste' },
]) {
  for (const dichte of ['kompakt', 'handschuh']) {
    test(`${seite.name} (LLH-2614): kein Ziel hinter der Leiste „Alarme und Eingänge“ am Seitenende bei 390px, ${dichte}, vorwärts und rückwärts`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await ohneDevtoolsKnopf(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await anmelden(page);
      const einsatzId = await einsatzAnlegenPerApi(page, `Fokus Fuß Leiste ${Date.now()}`);
      await ladeInDichte(page, `/einsaetze/${einsatzId}/${seite.pfad}`, dichte);
      const fuss = page.locator(`[data-lfh="${seite.fuss}"]`);
      await expect(fuss).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const leiste = await handyLeisteMitEingang(page, einsatzId);

      const ziele = await markiereTabZiele(page.getByRole('main'));
      const markiert = page.getByRole('main').locator('[data-e2e-fokus]');
      await page.evaluate(() => window.scrollTo(0, 0));
      await markiert.first().focus();
      await page.keyboard.press('Shift+Tab');
      const vor = await pruefeFokusVerdeckung(page, ziele.length + 2);
      expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await markiert.last().focus();
      await page.keyboard.press('Tab');
      const zurueck = await pruefeFokusVerdeckung(page, ziele.length + 2, 'Shift+Tab');
      expect(zurueck.verdeckt, `rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual([]);

      // Ganz unten: das letzte Ziel vor der Fußleiste liegt über der Leiste, nicht in ihrem
      // Streifen, und die Fußleiste klebt weiter am unteren Rand.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(leiste).toBeVisible();
      const lage = await page.evaluate((sel) => {
        const f = document.querySelector(sel)!;
        const davor = [...document.querySelectorAll<HTMLElement>('main [data-e2e-fokus]')].filter(
          (z) => !f.contains(z) && f.compareDocumentPosition(z) & Node.DOCUMENT_POSITION_PRECEDING,
        );
        const z = davor[davor.length - 1];
        const k = document.querySelector('[data-lfh="handy-leiste"]')!.getBoundingClientRect();
        return {
          ziel: z?.getAttribute('data-e2e-fokus') ?? null,
          unten: z?.getBoundingClientRect().bottom ?? 0,
          leisteOben: k.top,
          fussUnten: f.getBoundingClientRect().bottom,
          fenster: innerHeight,
        };
      }, `[data-lfh="${seite.fuss}"]`);
      expect(lage.ziel, 'Vorbedingung: ein Ziel vor der Fußleiste').not.toBeNull();
      expect(lage.unten, JSON.stringify(lage)).toBeLessThanOrEqual(lage.leisteOben + 0.5);
      expect(lage.fussUnten, JSON.stringify(lage)).toBeGreaterThan(lage.fenster - 40);
    });
  }
}

/**
 * ETB (LLH-2614): „Nach oben“ erscheint erst nach dem Rollen. Rückte die Leiste über den Knopf,
 * galt beim Tab, der ihn einblendet, noch der alte Abstand, und ein Ziel lag einmal hinter ihr
 * (gemessen „Aktionen zu Eintrag 21“ bei 661).
 */
test('ETB (LLH-2614): kein Ziel hinter der Leiste „Alarme und Eingänge“, wenn „Nach oben“ erscheint, 390px, vorwärts und rückwärts', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ohneDevtoolsKnopf(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegenPerApi(page, `Fokus ETB Nach oben ${Date.now()}`);
  for (let i = 0; i < 25; i += 1) {
    const eintrag = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: `Fokusprobe ${i}: Lagemeldung aus dem Abschnitt.`,
        von: 'ELW 1',
        an: 'Leitstelle',
      },
    });
    expect(eintrag.ok(), `ETB ${i}: ${eintrag.status()}`).toBe(true);
  }
  await page.goto(`/einsaetze/${einsatzId}/etb`);
  await expect(page.getByText('Fokusprobe 24:', { exact: false })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const leiste = await handyLeisteMitEingang(page, einsatzId);

  // Die Lagemeldung des Eingangs steht selbst im ETB und kommt live als 26. Eintrag dazu. Mit 25
  // hing die Zählung davon ab, ob die Liste schon nachgeladen hatte.
  const zeitachse = page.getByRole('button', { name: /^Aktionen zu Eintrag/ });
  await expect(zeitachse).toHaveCount(26);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator('[data-lfh="etb-nach-oben"]')).toHaveCount(0);
  await zeitachse.first().focus();
  await expect(leiste).toBeVisible();
  // „Nach oben“ und das Sammelbanner schweben absolut in einer klebenden Schale ohne Höhe; der Kern
  // zählt sie nur als benannte Zusatzverdecker. Sie rücken über die Leiste und dürfen dort ebenso
  // kein Ziel ganz verdecken.
  const schwebend = {
    zusatzKandidaten: ['[data-lfh="etb-nach-oben"]', '[data-lfh="etb-schwebend"] > div > *'],
  };
  const vor = await pruefeFokusVerdeckung(page, 30, 'Tab', schwebend);
  expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);
  await expect(
    page.locator('[data-lfh="etb-nach-oben"]'),
    'Vorbedingung: „Nach oben“ erschien',
  ).toHaveCount(1);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await zeitachse.last().focus();
  const zurueck = await pruefeFokusVerdeckung(page, 30, 'Shift+Tab', schwebend);
  expect(zurueck.verdeckt, `rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual([]);
});

/** „Nach oben“ und das Sammelbanner: absolut in einer klebenden Schale ohne Höhe, für den Kern nur als benannte Zusatzverdecker sichtbar. */
const ETB_SCHWEBEND = {
  zusatzKandidaten: ['[data-lfh="etb-nach-oben"]', '[data-lfh="etb-schwebend"] > div > *'],
};

/**
 * Strenger als der Kern (LLH-2615): ohne Leiste hält der Fokusabstand „Nach oben“ und ein stehendes
 * Banner ganz frei, ein Ziel überlappt sie also gar nicht. Der Kern meldet nur, was EIN Verdecker
 * ganz umschließt; Knopf und Banner übereinander ließen ein Ziel aber bis auf einen Spalt zu
 * (gemessen 4 px, ohne die Bannerhöhe im Abstand). Und er misst gleich nach dem Tab, „Nach oben“
 * erscheint erst einen Rahmen nach dem Rollen; hier zählt, was zwei Rahmen später steht.
 */
async function ueberlappungMitSchwebenden(
  page: Page,
  schritte: number,
  taste: 'Tab' | 'Shift+Tab',
) {
  const befunde: string[] = [];
  for (let i = 0; i < schritte; i += 1) {
    await page.keyboard.press(taste);
    const befund = await page.evaluate(async (sel) => {
      for (let r = 0; r < 2; r += 1) await new Promise((f) => requestAnimationFrame(f));
      const ziel = document.activeElement as HTMLElement | null;
      if (!ziel?.hasAttribute('data-e2e-fokus')) return null;
      const z = ziel.getBoundingClientRect();
      const treffer: string[] = [];
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel.join(',')))) {
        const k = el.getBoundingClientRect();
        if (k.width === 0 || k.height === 0 || getComputedStyle(el).visibility === 'hidden')
          continue;
        const ueber =
          z.left < k.right - 0.5 &&
          z.right > k.left + 0.5 &&
          z.top < k.bottom - 0.5 &&
          z.bottom > k.top + 0.5;
        if (ueber) {
          treffer.push(
            `${ziel.getAttribute('data-e2e-fokus')} ${Math.round(z.top)}–${Math.round(z.bottom)} überlappt ` +
              `${el.getAttribute('data-lfh') ?? el.tagName.toLowerCase()} ${Math.round(k.top)}–${Math.round(k.bottom)}`,
          );
        }
      }
      return treffer;
    }, ETB_SCHWEBEND.zusatzKandidaten);
    if (befund) befunde.push(...befund);
  }
  return [...new Set(befunde)];
}

/** 25 Einträge, ETB in `dichte` geladen, Fokus aus der Erfassung genommen; liefert die ⋮-Knöpfe. */
async function etbMitFokusproben(page: Page, name: string, dichte: string) {
  const einsatzId = await einsatzAnlegenPerApi(page, `${name} ${Date.now()}`);
  for (let i = 0; i < 25; i += 1) {
    const eintrag = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: `Fokusprobe ${i}: Lagemeldung aus dem Abschnitt.`,
        von: 'ELW 1',
        an: 'Leitstelle',
      },
    });
    expect(eintrag.ok(), `ETB ${i}: ${eintrag.status()}`).toBe(true);
  }
  await ladeInDichte(page, `/einsaetze/${einsatzId}/etb`, dichte);
  await expect(page.getByText('Fokusprobe 24:', { exact: false })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const ziele = page.getByRole('button', { name: /^Aktionen zu Eintrag/ });
  await expect(ziele).toHaveCount(25);
  await ziele.evaluateAll((els) =>
    els.forEach((el) => el.setAttribute('data-e2e-fokus', el.getAttribute('aria-label')!)),
  );
  return { einsatzId, ziele };
}

/**
 * ETB (LLH-2615): ohne Leiste „Alarme und Eingänge“ rollte der Browser ein vorwärts getabbtes Ziel
 * bis knapp über die Erfassung, genau unter „Nach oben“, rechts in der Spalte der ⋮-Knöpfe
 * (gemessen „Aktionen zu Eintrag 22“ bis „25“ ganz dahinter, 390 × 844, kompakt). Der Knopf
 * erscheint erst mitten im Lauf; der Abstand muss schon vorher stehen.
 */
for (const dichte of ['kompakt', 'handschuh']) {
  test(`ETB (LLH-2615): kein Ziel ganz hinter „Nach oben“ ohne Leiste, 390px, ${dichte}, vorwärts und rückwärts`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await ohneDevtoolsKnopf(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const { ziele } = await etbMitFokusproben(page, 'Fokus ETB ohne Leiste', dichte);
    await expect(page.locator('[data-lfh="handy-leiste"]')).toHaveCount(0);

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(page.locator('[data-lfh="etb-nach-oben"]')).toHaveCount(0);
    await ziele.first().focus();
    // Der erste Knopf hat den Fokus schon; der Lauf besucht die übrigen 24.
    const vor = await pruefeFokusVerdeckung(page, 30, 'Tab', ETB_SCHWEBEND);
    expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);
    expect(vor.besuchteZiele.length, 'Vorbedingung: der Lauf geht die Zeitachse ab').toBe(24);
    await expect(
      page.locator('[data-lfh="etb-nach-oben"]'),
      'Vorbedingung: „Nach oben“ erschien',
    ).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await ziele.first().focus();
    expect(await ueberlappungMitSchwebenden(page, 24, 'Tab'), 'vorwärts, gar nicht').toEqual([]);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await ziele.last().focus();
    const zurueck = await pruefeFokusVerdeckung(page, 30, 'Shift+Tab', ETB_SCHWEBEND);
    expect(zurueck.verdeckt, `rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual([]);
    expect(zurueck.besuchteZiele.length, 'Vorbedingung: der Lauf geht die Zeitachse ab').toBe(24);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await ziele.last().focus();
    expect(await ueberlappungMitSchwebenden(page, 24, 'Shift+Tab'), 'rückwärts, gar nicht').toEqual(
      [],
    );
  });
}

/**
 * ETB (LLH-2615): ein stehendes Sammelbanner schwebt unter „Nach oben“ über der Erfassung, quer
 * über die ganze Breite. Der Fokusabstand rechnet seine gemessene Höhe dazu; kein Ziel liegt ganz
 * dahinter, vorwärts wie rückwärts (am Seitenende über den Platzhalter der Zeitachse).
 */
test('ETB (LLH-2615): kein Ziel ganz hinter dem stehenden Sammelbanner, 390px, vorwärts und rückwärts', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ohneDevtoolsKnopf(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await anmelden(page);
  const { einsatzId, ziele } = await etbMitFokusproben(page, 'Fokus ETB Banner', 'kompakt');

  // Hochgerollt und mit Fokus in der Zeitachse wartet ein fremder Eintrag im Sammelbanner.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await ziele.first().focus();
  const konto = await benutzerAnlegen(page, 'fuehrungspersonal', 'E2E Banner Fokusweg');
  await mitgliedEintragen(page, String(einsatzId), konto.id, 'fuehrungspersonal');
  const zweiter = await request.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const login = await zweiter.post('/api/auth/login', {
      data: { benutzername: konto.benutzername, passwort: konto.passwort },
    });
    expect(login.ok(), `Anmelden zweites Konto: ${login.status()}`).toBe(true);
    const r = await zweiter.post(`/api/incidents/${einsatzId}/etb`, {
      data: { typ: 'meldung', inhalt: 'Fremder Eintrag', von: 'ELW 2', an: 'Leitstelle' },
    });
    expect(r.ok(), `ETB zweites Konto: ${r.status()}`).toBe(true);
  } finally {
    await zweiter.dispose();
  }
  const banner = page.locator('[data-lfh="etb-schwebend"] [data-lfh="sammelbanner"]');
  await expect(banner).toBeVisible();
  await expect(page.locator('[data-lfh="handy-leiste"]')).toHaveCount(0);

  // Genau 24 Schritte: der Lauf bleibt in der Zeitachse. Verlässt der Fokus sie am Ende, taut sie
  // auf, und das Banner verschwände mitten in der Messung.
  const vor = await pruefeFokusVerdeckung(page, 24, 'Tab', ETB_SCHWEBEND);
  expect(vor.verdeckt, `vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);
  expect(vor.besuchteZiele.length, 'Vorbedingung: der Lauf geht die Zeitachse ab').toBe(24);
  await expect(banner, 'Vorbedingung: das Banner stand den ganzen Lauf').toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await ziele.first().focus();
  expect(await ueberlappungMitSchwebenden(page, 24, 'Tab'), 'vorwärts, gar nicht').toEqual([]);
  await expect(banner, 'Vorbedingung: das Banner stand den ganzen Lauf').toBeVisible();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await ziele.last().focus();
  await expect(banner, 'Vorbedingung: das Banner steht auch am Ende').toBeVisible();
  const zurueck = await pruefeFokusVerdeckung(page, 24, 'Shift+Tab', ETB_SCHWEBEND);
  expect(zurueck.verdeckt, `rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual([]);
  expect(zurueck.besuchteZiele.length, 'Vorbedingung: der Lauf geht die Zeitachse ab').toBe(24);
  await expect(banner, 'Vorbedingung: das Banner stand den ganzen Lauf').toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await ziele.last().focus();
  expect(await ueberlappungMitSchwebenden(page, 24, 'Shift+Tab'), 'rückwärts, gar nicht').toEqual(
    [],
  );
  await expect(banner, 'Vorbedingung: das Banner stand den ganzen Lauf').toBeVisible();
});

test('Unterkunft planen (LLH-1525): kein Ziel verdeckt im Dialog „Nachforderungen anlegen“ bei 390 px, handschuh', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await ohneDevtoolsKnopf(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await anmelden(page);
  await unterkunftSeite(page, 'handschuh');

  await page.getByRole('button', { name: 'Nachforderungen anlegen', exact: true }).click();
  const dialog = await dialogSteht(page, `Nachforderungen für ${UNTERKUNFT_STELLE}`);

  const ziele = await markiereTabZiele(dialog);
  await expect(dialog.locator('.ant-modal-close[data-e2e-fokus]')).toHaveCount(1);
  await expect(dialog.locator('button.ant-btn-primary[data-e2e-fokus]')).toHaveCount(1);
  // Je Posten Kästchen und Anzahl, dazu Adressat, Priorität, Kreuz und zwei Fußknöpfe.
  expect(ziele.length, ziele.join(' | ')).toBeGreaterThanOrEqual(3 * 2 + 5);

  await dialog.locator('[data-e2e-fokus]').first().focus();
  const befund = await pruefeFokusVerdeckung(page, ziele.length * 2 + 4);
  const scrollt = await page
    .locator('.ant-modal-wrap')
    .filter({ has: dialog })
    .evaluate((w) => w.scrollHeight > w.clientHeight);
  expect([...befund.besuchteZiele].sort(), 'jedes Dialogziel muss per Tab besucht werden').toEqual(
    [...ziele].sort(),
  );
  expect(befund.fixierteKandidaten, 'Vorbedingung: es gibt fixierte Flächen').toBeGreaterThan(0);
  expect(scrollt, 'Vorbedingung: der Dialog ist höher als der Schirm').toBe(true);
  expect(befund.verdeckt, befund.verdeckt.join('\n')).toEqual([]);
  test.info().annotations.push({
    type: 'messwert',
    description: `Dialog 390×844 handschuh: ${ziele.length} Ziele, ${befund.stoppsGesamt} Stopps, ${befund.fixierteKandidaten} fixierte Kandidaten, Dialog scrollt: ${scrollt}, 0 verdeckt`,
  });
});

/**
 * Vorplanung (LLH-1595, Prüfliste LLH-1586 Kriterium 13): Liste `/planungen` und die
 * Planungsseite mit den Reitern Plan, Posten und Helfer und dem Kopf im Bearbeiten, im vollsten
 * Stand aus `planung-kern.ts` (drei Posten, alle vier Ampelstufen, zwei Helfer). Je Fläche
 * vorwärts gegen stehende Flächen am unteren Rand und rückwärts gegen den klebenden Kopf; die
 * Ziele werden generisch markiert wie beim Unterkunftsrechner, und der Lauf muss jedes besuchen.
 * Auf dem Handy steht statt des Rasters die Liste je Posten. Danach die beiden Dialoge
 * „Posten anlegen“ und „Blöcke erzeugen“ bei 390 px im Handschuh.
 */
type PlanungFlaeche = 'liste' | 'plan' | 'posten' | 'helfer' | 'kopf';

async function openPlanungFlaeche(
  page: Page,
  flaeche: PlanungFlaeche,
  planung: { id: number; bezeichnung: string },
) {
  if (flaeche === 'liste') {
    await page.goto('/planungen');
    await expect(page.getByRole('link', { name: planung.bezeichnung, exact: true })).toBeVisible();
    return;
  }
  const reiter = flaeche === 'posten' || flaeche === 'helfer' ? `?reiter=${flaeche}` : '';
  await page.goto(`/planungen/${planung.id}${reiter}`);
  await waitForPlanung(page, planung.bezeichnung);
  if (flaeche === 'plan') {
    if ((page.viewportSize()?.width ?? 0) >= 768) await waitForRaster(page);
    else await expect(page.locator('[data-lfh="schichtplan-listen-block"]')).toHaveCount(5);
  } else if (flaeche === 'posten') {
    await expect(page.locator('[data-lfh="planung-posten"]').getByText('Fußtrupp')).toBeVisible();
  } else if (flaeche === 'helfer') {
    await expect(
      page.locator('[data-lfh="planung-helfer"]').getByText('Hanna Messweg'),
    ).toBeVisible();
  } else {
    await page.getByRole('button', { name: 'Planung bearbeiten', exact: true }).click();
    await expect(page.getByLabel('Höchstens im Dienst')).toBeVisible();
  }
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/** Mindestzahl der Tab-Ziele je Fläche: was sicher dasteht, ohne Rahmen und Seitenleiste. */
const PLANUNG_ZIELE_MINDESTENS: Record<PlanungFlaeche, number> = {
  // Planung anlegen, Suche, Spaltenschalter, je Zeile die Bezeichnung.
  liste: 4,
  // ⋮, Planung bearbeiten, Reiter, Block anlegen, Mehr, fünf Blöcke.
  plan: 10,
  // ⋮, Bearbeiten, Reiter, Posten anlegen, drei Zeilenmenüs.
  posten: 7,
  // ⋮, Bearbeiten, Reiter, Helfer anlegen, Suche, je Helfer Bearbeiten und Löschen.
  helfer: 9,
  // Sechs Felder, Speichern, Abbrechen.
  kopf: 8,
};

for (const viewport of [
  { width: 1366, height: 520 },
  { width: 390, height: 600 },
]) {
  for (const dichte of ['kompakt', 'handschuh']) {
    test(`Vorplanung (LLH-1595): kein Ziel verdeckt bei ${viewport.width}px, ${dichte}, vorwärts und rückwärts`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await ohneDevtoolsKnopf(page);
      await page.setViewportSize(viewport);
      await anmelden(page);
      const planung = await seedPlanung(page, `Fokusplanung ${Date.now()}`);
      await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);

      const gemessen: string[] = [];
      let groessteReserve = 0;
      for (const flaeche of ['liste', 'plan', 'posten', 'helfer', 'kopf'] as const) {
        await openPlanungFlaeche(page, flaeche, planung);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        const ziele = await markiereTabZiele(page.getByRole('main'));
        expect(ziele.length, `${flaeche}: ${ziele.join(' | ')}`).toBeGreaterThanOrEqual(
          PLANUNG_ZIELE_MINDESTENS[flaeche],
        );
        const reserve = await page.evaluate(
          () => document.documentElement.scrollHeight - innerHeight,
        );
        groessteReserve = Math.max(groessteReserve, reserve);

        const markiert = page.getByRole('main').locator('[data-e2e-fokus]');
        await page.evaluate(() => window.scrollTo(0, 0));
        await markiert.first().focus();
        await page.keyboard.press('Shift+Tab');
        const vor = await pruefeFokusVerdeckung(page, ziele.length + 2);
        expect([...vor.besuchteZiele].sort(), `${flaeche} vorwärts: jedes Ziel besucht`).toEqual(
          [...ziele].sort(),
        );
        expect(vor.verdeckt, `${flaeche} vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);

        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await markiert.last().focus();
        await page.keyboard.press('Tab');
        const zurueck = await pruefeFokusVerdeckung(page, ziele.length + 2, 'Shift+Tab');
        expect(
          [...zurueck.besuchteZiele].sort(),
          `${flaeche} rückwärts: jedes Ziel besucht`,
        ).toEqual([...ziele].sort());
        if (viewport.width >= 768 && reserve > 0) {
          expect(
            zurueck.fixierteKandidaten,
            `${flaeche}: Vorbedingung: der Kopf klebt`,
          ).toBeGreaterThan(0);
        }
        expect(zurueck.verdeckt, `${flaeche} rückwärts:\n${zurueck.verdeckt.join('\n')}`).toEqual(
          [],
        );
        gemessen.push(
          `${flaeche}: ${ziele.length} Ziele, Reserve ${reserve}px, ` +
            `${vor.stoppsBeruehrt}/${zurueck.stoppsBeruehrt} Stopps an einer stehenden Fläche vor/rück, ` +
            `${vor.fixierteKandidaten}/${zurueck.fixierteKandidaten} fixierte Kandidaten`,
        );
      }
      // Mindestens eine Fläche rollt, sonst prüfte der Lauf den klebenden Kopf nirgends.
      expect(groessteReserve, 'Vorbedingung: eine Fläche rollt').toBeGreaterThan(200);
      test.info().annotations.push({
        type: 'messwert',
        description: `${viewport.width}×${viewport.height} ${dichte}: ${gemessen.join(' | ')}, 0 verdeckt`,
      });
    });
  }
}

for (const dialog of ['Posten anlegen', 'Blöcke erzeugen'] as const) {
  test(`Vorplanung (LLH-1595): kein Ziel verdeckt im Dialog „${dialog}“ bei 390 px, handschuh`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await ohneDevtoolsKnopf(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const planung = await seedPlanung(page, `Fokusdialog ${Date.now()}`);
    await page.evaluate(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
    await openPlanungFlaeche(page, dialog === 'Posten anlegen' ? 'posten' : 'plan', planung);
    await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');

    if (dialog === 'Blöcke erzeugen') {
      // Seit LLH-2418 (A2) unter „Mehr“ der Werkzeugzeile.
      await page.getByRole('button', { name: /^Mehr zum / }).click();
      await page.getByRole('menuitem', { name: dialog }).click();
    } else {
      await page.getByRole('button', { name: dialog, exact: true }).click();
    }
    const modal = await dialogSteht(page, dialog);

    const ziele = await markiereTabZiele(modal);
    await expect(modal.locator('.ant-modal-close[data-e2e-fokus]')).toHaveCount(1);
    await expect(modal.locator('button.ant-btn-primary[data-e2e-fokus]')).toHaveCount(1);
    // Posten: Herkunft, Bezeichnung, Abschnitt, Schichtlänge, Soll, Qualifikation hinzufügen,
    // „Abbrechen“ im Kopf, Werte behalten, „Speichern und nächste“ und der Primärknopf. Erzeugen:
    // Posten, Beginn, Ende, Länge, „Abbrechen“ im Kopf und der Primärknopf. Am Handy steht
    // „Abbrechen“ nur im Kopf, nicht noch einmal im Fuß (LLH-1763).
    expect(ziele.length, ziele.join(' | ')).toBeGreaterThanOrEqual(
      dialog === 'Posten anlegen' ? 10 : 6,
    );

    await modal.locator('[data-e2e-fokus]').first().focus();
    const befund = await pruefeFokusVerdeckung(page, ziele.length * 2 + 4);
    const scrollt = await page
      .locator('.ant-modal-wrap')
      .filter({ has: modal })
      .evaluate((w) => w.scrollHeight > w.clientHeight);
    expect(
      [...befund.besuchteZiele].sort(),
      'jedes Dialogziel muss per Tab besucht werden',
    ).toEqual([...ziele].sort());
    expect(befund.fixierteKandidaten, 'Vorbedingung: es gibt fixierte Flächen').toBeGreaterThan(0);
    expect(befund.verdeckt, befund.verdeckt.join('\n')).toEqual([]);
    test.info().annotations.push({
      type: 'messwert',
      description: `Dialog „${dialog}“ 390×844 handschuh: ${ziele.length} Ziele, ${befund.stoppsGesamt} Stopps, ${befund.fixierteKandidaten} fixierte Kandidaten, Dialog scrollt: ${scrollt}, 0 verdeckt`,
    });
  });
}
