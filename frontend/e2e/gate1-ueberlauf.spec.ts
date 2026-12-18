import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  wechsleZu,
  wechsleZuRolle,
  type Konto,
} from './rollen-kern';
import { rechteHinweis as rechteHinweisZeile } from './trefflaeche-kern';
import { einsatzAnlegen, einsatzPerApi } from './einsatz-kern';
import { oeffneObjektGruppe } from './leisten-kern';
import { benutzermenueAusloeser, oeffneSucheUeberOberflaeche } from './menue-kern';
import { FOTO_JPEG } from './bildFixture';
import { seedeVorlage, type GesaeteVorlage } from './vorlage-kern';
import { personenMitEinteilung } from './personen-kern';

// Beide Kopfzeilen teilen Auslöser, aber nicht ihren Layout-Rahmen. Die gespeicherte Wahl
// muss auch bei Touch gelten; Pixel prüft nur der Browser.
test.describe('LFH-460 Kopfzeilen und Bediendichte', () => {
  test.use({ hasTouch: true });

  test('kurzer Einsatzname hält den Handschuh-Boden', async ({ page }) => {
    await anmelden(page, { startseite: false });
    const einsatzId = await einsatzPerApi(page, 'A');
    await page.addInitScript(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
    for (const breite of [390, 1024]) {
      await page.setViewportSize({ width: breite, height: 900 });
      await page.goto(`/einsaetze/${einsatzId}/etb`);
      await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');
      // Name = Einsatzname. Bis LFH-595 hängte antds DownOutlined sein `aria-label` („down“) an;
      // die Icons des Satzes sind `aria-hidden`.
      const wechsler = page.locator('header').getByRole('button', { name: 'A', exact: true });
      await expect(wechsler).toBeVisible();
      expect
        .soft((await wechsler.boundingBox())!.width, `${breite}px: kurzer Name`)
        .toBeGreaterThanOrEqual(72);
    }
  });

  for (const mitVerwaltung of [true, false]) {
    for (const stufe of ['kompakt', 'komfortabel', 'handschuh'] as const) {
      for (const breite of [390, 1024]) {
        test(`${breite}px ${stufe} ${mitVerwaltung ? 'Admin' : 'ohne Verwaltungsrecht'}: kein Querlauf und erreichbare Kopfziele`, async ({
          page,
        }) => {
          await anmelden(page);
          const einsatzId = await einsatzAnlegen(
            page,
            `LFH-460 Hochwasser Abschnitt Nordwest ${Date.now()}`,
          );
          await page.addInitScript(
            (dichte) => localStorage.setItem('lifeline-hub.dichte', dichte),
            stufe,
          );
          await page.setViewportSize({ width: breite, height: 900 });

          if (!mitVerwaltung) {
            // Ohne `org_rolle` 'keiner'/'keine', kein Einsatzmitglied: nur `/einsaetze`.
            // Langer Anzeigename als Überlaufstoff für das Benutzermenü.
            await wechsleZu(
              page,
              await benutzerAnlegen(page, 'beobachter', 'Maximiliane Kirchgassner-Wohlfahrt'),
            );
          }
          const routen = mitVerwaltung
            ? ['/einsaetze', `/einsaetze/${einsatzId}/etb`]
            : ['/einsaetze'];
          for (const route of routen) {
            await page.goto(route);
            await expect(page.locator('html')).toHaveAttribute('data-dichte', stufe);
            if (route !== '/einsaetze') {
              await expect(page.getByPlaceholder('Inhalt …')).toBeVisible();
            } else if (mitVerwaltung) {
              await expect(page.locator('[data-testid="einsaetze-raster"]')).toBeVisible();
            } else {
              // Der neue Benutzer hat keine Einsatzmitgliedschaft, das Raster bleibt leer.
              await expect(page.getByText('Keine Einsätze', { exact: true })).toBeVisible();
            }
            // Konkrete Inhaltsanker statt networkidle: die Einsatzroute hält SSE offen.
            const kopf = page.locator('header');
            await expect(kopf).toHaveCount(1);
            if (!mitVerwaltung) {
              await expect(kopf.getByRole('link', { name: 'Verwaltung' })).toHaveCount(0);
              await expect(kopf.getByText(/^Verwaltung/)).toBeVisible();
              await expect(kopf.getByText('Keine Berechtigung')).toHaveCount(
                breite === 1024 ? 1 : 0,
              );
            }
            const messung = await kopf.evaluate((el) => {
              const k = el.getBoundingClientRect();
              const ziele = Array.from(el.querySelectorAll('button, a[href]')).map((ziel) => {
                const r = ziel.getBoundingClientRect();
                return {
                  name: ziel.getAttribute('aria-label') ?? ziel.textContent,
                  x: r.x,
                  y: r.y,
                  rechts: r.right,
                  unten: r.bottom,
                  breite: r.width,
                  hoehe: r.height,
                };
              });
              return {
                dokument: document.documentElement.scrollWidth,
                viewport: window.innerWidth,
                kopfUnten: k.bottom,
                kopfOben: k.top,
                kopfBreite: el.clientWidth,
                kopfInhalt: el.scrollWidth,
                kopfHoehe: el.clientHeight,
                kopfInhaltHoehe: el.scrollHeight,
                ziele,
              };
            });
            const kontext = `${route} ${breite}px ${stufe}`;
            console.log(kontext, JSON.stringify(messung));
            expect.soft(messung.dokument, kontext).toBeLessThanOrEqual(messung.viewport);
            expect.soft(messung.kopfInhalt, kontext).toBeLessThanOrEqual(messung.kopfBreite);
            expect.soft(messung.kopfInhaltHoehe, kontext).toBeLessThanOrEqual(messung.kopfHoehe);
            // Im Einsatz seit LLH-1726 ohne Wortmarke (erst ab `xxl`): Name, Suchen, Alarmzentrale
            // (bei Finger mit den Eingängen gebündelt), Benutzer — wie die Einsatzliste vier.
            expect(
              messung.ziele.length,
              `${kontext}: tatsächlich Bedienziele messen`,
            ).toBeGreaterThanOrEqual(
              // Am Handy trägt der Einsatzkopf Suche und Benutzermenü nicht (LLH-1728, D3).
              mitVerwaltung ? (route !== '/einsaetze' && breite < 768 ? 3 : 4) : 3,
            );
            for (const ziel of messung.ziele) {
              const name = `${kontext}: ${ziel.name}`;
              expect.soft(ziel.x, name).toBeGreaterThanOrEqual(0);
              expect.soft(ziel.rechts, name).toBeLessThanOrEqual(breite);
              expect.soft(ziel.y, name).toBeGreaterThanOrEqual(messung.kopfOben);
              expect.soft(ziel.unten, name).toBeLessThanOrEqual(messung.kopfUnten);
              const boden = stufe === 'handschuh' ? 72 : stufe === 'komfortabel' ? 48 : 24;
              expect.soft(ziel.hoehe, name).toBeGreaterThanOrEqual(boden);
              expect.soft(ziel.breite, name).toBeGreaterThanOrEqual(boden);
              for (const nachbar of messung.ziele) {
                if (nachbar === ziel) continue;
                const ueberlappt =
                  Math.min(ziel.rechts, nachbar.rechts) > Math.max(ziel.x, nachbar.x) &&
                  Math.min(ziel.unten, nachbar.unten) > Math.max(ziel.y, nachbar.y);
                expect.soft(ueberlappt, `${name}: überdeckt ${nachbar.name}`).toBe(false);
              }
            }
            expect(messung.kopfHoehe, `${kontext}: höchstens zwei Zeilen`).toBeLessThanOrEqual(
              stufe === 'handschuh' ? 288 : stufe === 'komfortabel' ? 192 : 120,
            );
            /*
             * Einzeilig auf dem Führungs-Tablet: bei 1024 px stehen Ruhezustände nur als Icon.
             * Geprüft nur in `kompakt`, dem einzigen deterministischen Fall: headless meldet der
             * Browser „Benachrichtigung blockiert" und der Strom oft „VERBINDE" — Störungen, die ihr
             * Wort behalten und den Kopf in größeren Stufen umbrechen dürfen. Den Ruhezustand
             * in `handschuh` belegt `kopfzeile-schmal.spec.ts`.
             */
            if (breite === 1024 && stufe === 'kompakt') {
              expect(messung.kopfHoehe, `${kontext}: einzeilig (52 px)`).toBeLessThanOrEqual(52);
              const oberste = Math.max(...messung.ziele.map((z) => z.y));
              const unterste = Math.min(...messung.ziele.map((z) => z.unten));
              expect(oberste, `${kontext}: alle Kopfziele in EINER Zeile`).toBeLessThan(unterste);
            }
            if (stufe === 'handschuh') {
              await test.info().attach(`${route} Kopfzeile`, {
                body: await page.screenshot(),
                contentType: 'image/png',
              });
            }
            // In Seitenkoordinaten, nicht im Fenster: das ETB öffnet am Ende
            // (`useFunkprotokollLauf`, LLH-1149), und ob der Startlauf rollt, hängt am Zeitpunkt.
            // Gerollt steht der klebende Kopf über gerolltem Inhalt, ohne ihn zu verdecken; im
            // Fenster gemessen hieß das „Inhalt bei 33 px, Kopf bis 145 px“ (CI alpha 8115b5ae,
            // 1024 px handschuh, 112 px gerollt). Gefragt ist, wo der Inhalt ungerollt beginnt.
            const lage = await page.evaluate(() => {
              const kopf = document.querySelector('header')!;
              const inhalt = document.querySelector('.ant-layout-content')!;
              return {
                kopfRollt: getComputedStyle(kopf).position === 'static',
                inhaltOben: inhalt.getBoundingClientRect().top + window.scrollY,
                gerollt: window.scrollY,
              };
            });
            // Der Kopf klebt (`sticky`/`fixed`): seine Unterkante im Fenster ist die ungerollte.
            expect(lage.kopfRollt, `${kontext}: Kopf klebt`).toBe(false);
            expect(
              lage.inhaltOben,
              `${kontext}: Kopf verdeckt keinen Seiteninhalt (${lage.gerollt} px gerollt)`,
            ).toBeGreaterThanOrEqual(messung.kopfUnten);
            // Bedienbar: im Kopf, am Handy im Einsatz aus der Navigation (LLH-1728, D3).
            await oeffneSucheUeberOberflaeche(page);
            await expect(page.getByRole('combobox', { name: /Suchen: Module/ })).toBeFocused();
            await page.keyboard.press('Escape');
            await (await benutzermenueAusloeser(page)).click();
            await expect(page.getByRole('menuitem', { name: /Profil/ })).toBeVisible();
            await page.keyboard.press('Escape');
          }
        });
      }
    }
  }
});

/**
 * Gate 1 der Bedien-Leitlinie: kein waagerechter Überlauf auf den Arbeitsbreiten, gemessen
 * über die ganze Seite (die Einzel-Specs sehen nur ihren Ausschnitt).
 *
 * DIE 1-PX-TOLERANZ ist kein Aufweichen: Chromium rundet `scrollWidth` auf ganze Pixel,
 * Layoutbreiten dürfen gebrochen sein.
 *
 * BEI EINEM BRUCH nennt die Diagnose das schuldige Element mit Tag, Klassen und Breite.
 *
 * SEEDING, WEIL EINE LEERE LISTE NICHT ÜBERLAUFEN KANN: `seedeUeberlaufstoff` sät je Modul
 * einen Datensatz mit ABSICHTLICH LANGEN Werten per `page.request` (teilt den Cookie-Jar des
 * Kontexts), und der Anker jeder Zeile ist der gesäte Datensatz, nicht der Seitenrahmen.
 *
 * DER EINSATZNAME `E2E Gate1 <ts>` trägt bewusst keinen Modulnamen: die Kommandopalette
 * durchsucht Module und Einsätze gemeinsam, sonst flakte `command-palette.spec.ts`.
 *
 * Bei 390 px wird nicht durchgehend eine Tabelle gemessen: `Datensicht` mit `form="auto"`
 * rendert unter `md` Karten. Die Anker sind deshalb form-agnostisch (gesäter Text, kein
 * `tr.ant-table-row`).
 */

/**
 * Führungswagen · Führungs-Tablet quer · Führungs-Tablet hoch · mobil (A1, Gate 1).
 *
 * 768 px ist genau antds `md`-Grenze: dort wechselt `Datensicht` (`form="auto"`) auf Tabelle,
 * und die Tabelle hat die wenigsten Pixel, die sie je bekommt.
 */
const PRUEFBREITEN = [
  { name: 'Fükw', breite: 1366, hoehe: 768 },
  { name: 'Führungs-Tablet', breite: 1024, hoehe: 768 },
  { name: 'Führungs-Tablet hoch', breite: 768, hoehe: 1024 },
  { name: 'mobil', breite: 390, hoehe: 844 },
] as const;

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenAlsAdmin(page, optionen);
}

/**
 * Namentliche Freistellungen bekannter Bestands-Verstöße — derzeit LEER. Die Mechanik
 * bleibt als Weg, einen künftigen Befund zu benennen statt zu dulden (ein rot geborenes Gate
 * wird abgeschaltet statt befolgt):
 *  - Ein Verstoß auf einer NICHT gelisteten Route × Breite ist rot.
 *  - Wächst ein gelisteter Verstoß über seinen `deckel`, ist er rot.
 *  - Ist ein gelisteter Eintrag behoben (≤ 1 px) oder wird er nicht mehr gemessen, meldet
 *    das Gate ihn als TOT und erzwingt seine Streichung.
 * Wer einen Eintrag braucht, misst ihn und schreibt den Verursacher dazu — und legt ein Ticket an.
 */
type Freistellung = {
  /** Modulroute wie in {@link ROUTEN}. */
  modul: string;
  /**
   * Rolle des Durchgangs (LFH-435): eine Freistellung für den Beobachter lässt den
   * Admin-Durchgang derselben Route × Breite unberührt — und umgekehrt.
   */
  rolle: Gate1Rolle;
  /** Sichtbreite in px, auf der der Verstoß auftritt. */
  breite: number;
  /** Obergrenze: darüber ist der Eintrag rot statt freigestellt. */
  deckel: number;
  /** Der Messwert bei Aufnahme — als Beleg, nicht als Schwelle. */
  gemessen: number;
};

// Expliziter Typ: `[] as const` hätte den Elementtyp `never`, und der Zugriff auf
// `modul`/`breite`/`deckel` unten fiele um.
const BESTAND_OFFEN: readonly Freistellung[] = [];

/**
 * Ein Datensatz je Modul, mit absichtlich langen Werten. Die Ad-hoc-Kraft erscheint auf der
 * Personalseite und im Meldebild (Sammelzeile „Ohne Einheit"). Jede Antwort wird
 * zugesichert: ein still fehlgeschlagenes Seeding führt zurück in den Leerzustand.
 */
/** Lange Bezeichnung einer externen Stelle im Kommunikationsplan (LFH-848). */
const KOMMUNIKATION_STELLE = 'Polizeiinspektion Musterstadt-Nordwest, Führungsgruppe';

async function seedeUeberlaufstoff(page: Page, einsatzId: string, { vorlage = false } = {}) {
  const anlegen = async (pfad: string, data: unknown, was: string) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
  };

  await anlegen(
    'personnel',
    {
      adhoc: {
        name: 'Kirchgassner-Wohlfahrt, Maximiliane',
        funktion: 'Abschnittsleitung Technische Hilfeleistung',
        traegerorganisation: 'Freiwillige Feuerwehr Musterstadt-Nordwest',
      },
    },
    'Personal (Personalseite + Meldebild)',
  );
  await anlegen(
    'orders',
    { vorlage: 'befehl_lad', titel: 'Befehl an den 2. Zug zur Menschenrettung im Abschnitt Nord' },
    'Befehl',
  );
  // Ohne Status setzt das Backend `erfasst`, genau der Standardreiter der Personenseite;
  // mit anderem Status fiele die Person aus der Standardsicht.
  await anlegen(
    'persons',
    {
      name: 'Oberacher-Dreiszigmark',
      vorname: 'Wolfgang-Sebastian',
      antreff_ort: 'Bahnübergang Nordwestring, Höhe Kilometer 4,7',
      notiz: 'Über die Drehleiter aus dem zweiten Obergeschoss gerettet',
    },
    'Person',
  );
  // Informationstelefon (LFH-554): lange Notiz als Stoff für seine Zeitachse.
  await anlegen(
    'staff/info-line',
    {
      anliegen: 'vermisstensuche',
      notiz: ANRUF_NOTIZ,
      anrufer_name: 'Oberacher-Dreiszigmark, Wolfgang-Sebastian',
      rueckruf: '+49 5141 123456789',
      rueckruf_noetig: true,
    },
    'Anruf',
  );
  // Der Status-Default `aktiv` deckt sich mit dem Standardreiter der Tierseite.
  await anlegen(
    'animals',
    {
      spezies: 'grosstier',
      rufname: 'Donnerhall-vom-Wiesengrund',
      rasse_beschreibung: 'Süddeutsches Kaltblut, Stockmaß 163 cm',
      antreff_ort: 'Weidekoppel südlich der Bundesstraße',
    },
    'Tier',
  );
  // Kommunikationsplan S6 (LFH-848): eine Behörde mit langer Bezeichnung, langer Nummer und
  // langem Hinweis. Die Antwort ist der ganze Plan; die id der Stelle steht darin.
  const plan = await page.request.post(`/api/incidents/${einsatzId}/staff/comms-plan/positions`, {
    data: { stellenart: 'behoerde', bezeichnung: KOMMUNIKATION_STELLE },
  });
  expect(plan.ok(), `Seeding Kommunikationsplan: ${await plan.text()}`).toBeTruthy();
  const stelle = ((await plan.json()) as { id: number; bezeichnung?: string }[]).find(
    (s) => s.bezeichnung === KOMMUNIKATION_STELLE,
  )!;
  await anlegen(
    `staff/comms-plan/positions/${stelle.id}/connections`,
    {
      mittel: 'festnetz',
      wert: '+49 421 361-1234567',
      hinweis: 'Lagedienst rund um die Uhr, außerhalb Bürozeit über Zentrale',
    },
    'Verbindung',
  );
  // Einheit aus Vorlage bilden (LLH-1049): Zug mit Staffel, Fahrzeugen und Besatzung. Org-weit,
  // deshalb nur, wo ein Durchgang sie zeigt (LLH-1363).
  if (vorlage) VORLAGE.set(einsatzId, await seedeVorlage(page, 'Gate1 '));
}

/**
 * Misst das Wurzelelement und benennt bei Überschreitung die Verursacher.
 *
 * GRENZE: jedes `overflow-x: hidden` an einem Vorfahren nimmt überlaufende Kinder aus der
 * Wurzelmetrik — der Inhalt ist abgeschnitten, das Gate trotzdem grün. Wer eine Rotmeldung
 * mit `overflow-x: hidden` „behebt", hat sie versteckt.
 *
 * Elemente in einem eigenen Bildlaufbereich sind KEIN Verstoß (dafür trägt die
 * Katalogtabelle ihren Bildlauf). `hidden` wird von `auto`/`scroll` getrennt ausgewiesen:
 * nur Letztere geben den Inhalt zurück, ein `[GEKLIPPT]` ist ein Fund, kein Freispruch.
 */
async function ueberlauf(page: Page): Promise<{ ueber: number; schuldige: string[] }> {
  return page.evaluate(() => {
    const wurzel = document.documentElement;
    const ueber = wurzel.scrollWidth - wurzel.clientWidth;
    if (ueber <= 1) return { ueber, schuldige: [] };

    const grenze = wurzel.clientWidth;
    const schuldige: string[] = [];
    const bildlaufArt = (el: Element) => {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return ' [eigener Bildlauf]';
      // Klippen ist kein Bildlauf: der Inhalt ist weg, nicht erreichbar.
      if (ox === 'hidden') return ' [GEKLIPPT — Inhalt ohne Bildlauf unerreichbar]';
      return '';
    };

    // FLACH über alle Elemente statt Baumabstieg: ein absolut positioniertes oder aus einem
    // Bildlaufbereich ragendes Element hat brave Vorfahren, ein Abstieg fände es nie.
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const rechteck = el.getBoundingClientRect();
      if (rechteck.right <= grenze + 1) continue;
      if (rechteck.width === 0 || rechteck.height === 0) continue;
      const klassen = el.className?.toString().slice(0, 50) ?? '';
      const stil = getComputedStyle(el);
      schuldige.push(
        `${el.tagName.toLowerCase()}.${klassen} → rechts ${Math.round(rechteck.right)}px, ` +
          `breit ${Math.round(rechteck.width)}px, position ${stil.position}, overflow-x ${stil.overflowX}` +
          bildlaufArt(el),
      );
      if (schuldige.length >= 12) break;
    }
    return { ueber, schuldige };
  });
}

/**
 * Legt den Einsatz an und sät den Überlaufstoff aller Routen; die Sitzung muss der Admin sein.
 * Die org-weite Einheiten-Vorlage nur mit `vorlage` (siehe {@link Gate1Durchgang}). Läuft einmal
 * je Worker und Einsatzart ({@link gate1Vorbereiten}), der Einsatz über die API: den Dialog
 * prüfen `einsatz-kern.ts` und seine Specs.
 */
async function gate1Saeen(page: Page, { vorlage = false } = {}): Promise<string> {
  const einsatzId = await einsatzPerApi(page, `E2E Gate1 ${Date.now()}`);
  await seedeUeberlaufstoff(page, einsatzId, { vorlage });
  // Eine Schicht mit absichtlich langem Einheits- und Abschnittsnamen.
  {
    const post = async (pfad: string, data: unknown, was: string) => {
      const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
      expect(
        antwort.ok(),
        `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
      ).toBeTruthy();
      return (await antwort.json()) as { id: number };
    };
    const abschnitt = await post(
      'sectors',
      { name: 'Deichverteidigung Nordwestring zwischen Kilometer 4,7 und 6,2' },
      'Abschnitt (Ablösung)',
    );
    const einheit = await post(
      'units',
      {
        name: 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest',
        abschnitt_id: abschnitt.id,
      },
      'Einheit (Ablösung)',
    );
    await post('reliefs', { einheit_id: einheit.id, rhythmus_minuten: 390 }, 'Schicht');

    // Ein Bezirk mit allen Sekundärfeldern (Modul Evakuierung, LLH-1034) und eine Stelle, deren
    // Belegung „fast voll" neben die Zahl setzt — die breiteste Tabellenzelle. Namen ohne
    // „Betreuung".
    const bezirk = await post(
      'evacuation/districts',
      {
        bezeichnung: 'Uferstraße 12–40 und Deichweg 1–9 zwischen Schleuse und Pumpwerk Nordwest',
        plan_personen: 1210,
        plan_erhebung: 'geschaetzt',
        abschnitt_id: abschnitt.id,
      },
      'Bezirk',
    );
    await post(
      `evacuation/districts/${bezirk.id}/progress`,
      { evakuiert: 1180, erhebung: 'geschaetzt' },
      'Stand',
    );
    const antwort = await page.request.patch(
      `/api/incidents/${einsatzId}/evacuation/districts/${bezirk.id}`,
      { data: { raeumung: 'laeuft' } },
    );
    expect(antwort.ok(), `Seeding Räumung: ${antwort.status()}`).toBeTruthy();
    const stelle = await post(
      'care/positions',
      {
        bezeichnung: 'Notunterkunft Mehrzweckhalle Gesamtschule Musterstadt-Nordwest',
        art: 'notunterkunft',
        kapazitaet_personen: 1500,
        abschnitt_id: abschnitt.id,
      },
      'Stelle',
    );
    await post(`care/positions/${stelle.id}/occupancies`, { belegt: 1420 }, 'Belegung');
    BETREUUNGSSTELLE.set(einsatzId, stelle.id);

    // Ein LAUFENDES Zeitfenster (sonst stünde die Karte unter „vergangen") mit Sonderkost und
    // einer Ausgabe mit langem Ort — die breiteste Zeile der Karte.
    const jetzt = Date.now();
    const zeitfenster = await post(
      'catering/time-slots',
      {
        bezeichnung: 'Mittagessen Deichverteidigung Nordwestring Kilometer 4,7 bis 6,2',
        von_at: new Date(jetzt - 3_600_000).toISOString(),
        bis_at: new Date(jetzt + 3 * 3_600_000).toISOString(),
        bedarf_kraefte: 180,
        bedarf_betreute: 240,
        bedarf_weitere: 35,
        sonderkost: { vegetarisch: 40, vegan: 12, diaet_allergenarm: 6, saeugling_kleinkind: 4 },
      },
      'Zeitfenster',
    );
    await post(
      `catering/time-slots/${zeitfenster.id}/distributions`,
      {
        menge: 120,
        ort: 'Ausgabestelle Mehrzweckhalle Gesamtschule Musterstadt-Nordwest, Eingang Deichweg',
        sonderkost: { vegetarisch: 20, vegan: 4 },
        bemerkung: 'Anlieferung durch Feldküche Ortsverband Musterstadt-Nordwest, Rest folgt',
      },
      'Ausgabe',
    );
  }
  // Ein ETB-Eintrag mit langem Inhalt: der Lese-Anker des Beobachters, der keine
  // Erfassungsleiste hat — und für den Admin zusätzlicher Überlaufstoff.
  {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: ETB_STOFF,
        von: 'Abschnittsleitung Deichverteidigung Nordwestring',
        an: 'Einsatzleitung Technische Einsatzleitung Musterstadt',
      },
    });
    expect(antwort.ok(), `Seeding ETB: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  }
  return einsatzId;
}

/**
 * Saat je Worker (LLH-1665, design.md D4 der Change `teqsdpas-e2e-testpyramide`): Die Messung
 * von Gate 1 liest nur — Anker, Vorbedingungen und `vorbereiten` öffnen Reiter, Verläufe und
 * Paletten, schreiben aber nichts. Deshalb sät der erste Test eines Workers den Einsatz seiner
 * Art (mit und ohne Vorlage) und den Beobachter, die übrigen Tests desselben Workers messen
 * dieselben Daten. Vorher säte jeder der 48 Tests neu (rund 13 Anfragen und der Einsatzdialog).
 * Startet ein Worker nach einem Fehler neu, ist der Speicher leer und er sät erneut.
 */
const GATE1_SAAT = new Map<boolean, Promise<string>>();
let gate1Beobachter: Promise<Konto> | undefined;

/**
 * Meldet als `rolle` an und liefert den gesäten Einsatz. Gesät wird als Admin, nur wenn der
 * Worker diesen Einsatz noch nicht hat; der Beobachter ist Mitglied jedes gesäten Einsatzes.
 */
async function gate1Vorbereiten(
  page: Page,
  rolle: 'admin' | 'beobachter',
  { vorlage = false } = {},
): Promise<string> {
  if (rolle === 'admin' || !GATE1_SAAT.has(vorlage)) await anmelden(page, { startseite: false });
  let saat = GATE1_SAAT.get(vorlage);
  if (!saat) {
    saat = (async () => {
      const einsatzId = await gate1Saeen(page, { vorlage });
      gate1Beobachter ??= benutzerAnlegen(page, 'beobachter');
      const beobachter = await gate1Beobachter;
      await mitgliedEintragen(page, einsatzId, beobachter.id, 'beobachter');
      await benachrichtigungenQuittieren(beobachter);
      return einsatzId;
    })();
    GATE1_SAAT.set(vorlage, saat);
  }
  const einsatzId = await saat;
  if (rolle === 'beobachter') {
    const beobachter = await gate1Beobachter!;
    await anmeldenAls(page, beobachter.benutzername, beobachter.passwort, { startseite: false });
  }
  await wetterStub(page, einsatzId);
  return einsatzId;
}

/**
 * Wetter per Stub: Warnung, langer Gemeindename und breite Vorhersage als Stoff. Das Doppel des
 * e2e-Servers liefert nur ruhiges Wetter ohne Warnung (LLH-2523).
 */
async function wetterStub(page: Page, einsatzId: string) {
  await page.route(`**/api/incidents/${einsatzId}/weather`, (route) =>
    route.fulfill({
      json: {
        ort: { name: 'Samtgemeinde Sottrum-Hellwege-Horstedt-Reeßum', kreis: 'Rotenburg (Wümme)' },
        warnungen: {
          zustand: 'ok',
          abgerufen_at: new Date().toISOString(),
          daten: [
            {
              stufe: 'schwer',
              ereignis: 'ORKANARTIGE BÖEN',
              ueberschrift: 'Amtliche UNWETTERWARNUNG vor ORKANARTIGEN BÖEN im Kreisgebiet',
              beginn: new Date(Date.now() - 3_600_000).toISOString(),
              ende: new Date(Date.now() + 3_600_000).toISOString(),
            },
          ],
        },
        // LLH-2421: die Tabelle mit drei langen Marken je Block, der breiteste Fall der Seite.
        vorhersage: {
          zustand: 'ok',
          abgerufen_at: new Date().toISOString(),
          daten: {
            station: 'Rotenburg (Wümme)',
            stunden: Array.from({ length: 28 }, (_, i) => ({
              zeitpunkt: new Date(
                Math.floor(Date.now() / 3_600_000) * 3_600_000 + i * 3_600_000,
              ).toISOString(),
              temperatur_c: -12.4,
              niederschlag_mm: 42.6,
              niederschlag_wahrscheinlichkeit: 100,
              wind_kmh: 96,
              boeen_kmh: 118,
              windrichtung_grad: 292,
            })),
          },
        },
      },
    }),
  );
}

type Gate1Rolle = 'admin' | 'beobachter' | 'fuehrungskraft';

const ETB_STOFF =
  'Pegel Musterstadt-Nordwest steigt weiter, Deichverteidigung zwischen Kilometer 4,7 und 6,2 ' +
  'verstärken, Sandsackbefüllung am Bauhof Nordwestring anlaufen lassen';

const ANRUF_NOTIZ =
  'Sucht den Vater, zuletzt gesehen am Bahnübergang Nordwestring Höhe Kilometer 4,7, Rückruf erbeten';
/** Einheiten-Vorlage je Einsatz für „Einheit aus Vorlage bilden“ (LLH-1049). */
const VORLAGE = new Map<string, GesaeteVorlage>();
/** Kennung der gesäten Betreuungsstelle je Einsatz (Detailseite, LLH-1044). */
const BETREUUNGSSTELLE = new Map<string, number>();

type Gate1Route = {
  pfad: string;
  anker: (p: Page) => Locator;
  /** Läuft nach `goto` und VOR der Ankerprüfung, je Breite erneut. */
  vorbereiten?: (p: Page) => Promise<void>;
  /**
   * Nur-Lese-Zweig (LFH-435): Anker und Vorbedingung des Beobachters, wo sie vom Admin
   * abweichen. Die VORBEDINGUNG belegt, dass der Rollenzweig steht — ohne sie mäße der
   * Durchgang still den Admin-Zustand oder weniger Ziele.
   */
  lesend?: { anker?: (p: Page) => Locator; vorbedingung?: (p: Page) => Promise<void> };
  /** Für Nicht-Admins leitet die Route um — zugesichert statt gemessen. */
  umleitungOhneAdmin?: boolean;
};

/** Der Rechtehinweis des Nur-Lese-Zweigs (`RechteHinweis`: „Nur Ansicht · Grund“, LFH-1078). */
function rechteHinweis(p: Page, text: RegExp) {
  return expect(
    rechteHinweisZeile(p, text),
    'Vorbedingung: der Rechtehinweis des Nur-Lese-Zweigs steht',
  ).toBeVisible();
}

const NUR_SCHREIBENDE = /ohne Schreibrecht( in .+)?$/;

/*
 * DIE ROUTEN VON GATE 1 in sechs Durchgängen (LLH-1363). Alle in einem Test passten mit Trace bei
 * einer Wiederholung auf einem 2-vCPU-Runner nicht mehr ins Budget: ein echter Fund kam als
 * Zeitüberschreitung an. Gemessen mit Trace auf zwei Kernen kostet jede Route rund 13 s (`goto`
 * allein rund 10 s), Anmeldung und Saat rund 18 s (die Saat nur im ersten Test eines Workers,
 * {@link gate1Vorbereiten}); sechs Routen je Durchgang bleiben damit unter der Hälfte des Budgets.
 * Jeder Durchgang ist ein eigener Test. Eine neue
 * Route kommt in den Durchgang ihrer Familie, solange er höchstens sieben trägt, sonst in einen
 * neuen; zusammen messen die Durchgänge jede Route genau einmal je Breite und Rolle.
 */
type Gate1Durchgang = {
  name: string;
  routen: (einsatzId: string) => Gate1Route[];
  /**
   * Sät die Einheiten-Vorlage (org-weit: Fahrzeuge, Stammpersonal, Vorlagen). Nur der Durchgang,
   * der sie zeigt: Stammdaten-Listen und „Einheit aus Vorlage bilden“. Jede weitere Saat füllte
   * die Personal- und Fahrzeuglisten der Organisation für alle Specs des Shards (LLH-1362).
   */
  vorlage?: boolean;
};

const GATE1_DURCHGAENGE: readonly Gate1Durchgang[] = [
  { name: 'Lage und ETB', routen: gate1RoutenLage },
  { name: 'Verwaltung und Vorlagen', routen: gate1RoutenVerwaltung, vorlage: true },
  { name: 'Kräfte und Fernmeldewesen', routen: gate1RoutenKraefte },
  { name: 'Führung', routen: gate1RoutenFuehrung },
  { name: 'Betroffene und Evakuierung', routen: gate1RoutenBetroffene },
  { name: 'Betreuung, Verpflegung und Lagekarte', routen: gate1RoutenVersorgung },
];

/** Alle Routen aller Durchgänge: Grundlage der Prüfung auf tote Freistellungen. */
function gate1AlleRouten(einsatzId: string): Gate1Route[] {
  return GATE1_DURCHGAENGE.flatMap((d) => d.routen(einsatzId));
}

/**
 * Durchgang „Lage und ETB“: Einsatzliste, Überblick, Lagebild, ETB und die Schichtvorgabe des
 * Einsatzes.
 */
function gate1RoutenLage(einsatzId: string): Gate1Route[] {
  // Eine Route je Layoutfamilie (Ebene-1-Shell, Lagebild, Einsatz-Workspace, Admin-Layout)
  // plus die Datensicht- und Fachmodule, verteilt auf die Durchgänge.
  //
  // JE ROUTE EIN INHALTSANKER, den NUR diese Seite hat — `.ant-layout-content` steht auf
  // jeder Route, und ein Redirect auf eine leere Seite mäße sich überlauffrei. Die Anker
  // müssen auf allen Breiten stehen, also nie ein `tr.ant-table-row` auf Datensicht-Routen
  // (unter `md` Karten). „Neuer Einsatz" liegt auf 390 px hinter dem Kopfgriff.
  return [
    {
      pfad: '/einsaetze',
      anker: (p: Page) => p.locator('[data-testid="einsaetze-raster"]'),
      lesend: {
        vorbedingung: async (p: Page) => {
          await expect(
            p.getByRole('link', { name: 'Verwaltung' }),
            'Vorbedingung: kein freier Verwaltungs-Link',
          ).toHaveCount(0);
          await expect(
            p.getByRole('button', { name: 'Neuer Einsatz' }),
            'Vorbedingung: ohne Recht kein „Neuer Einsatz"',
          ).toHaveCount(0);
        },
      },
    },
    {
      // Die Startseite des Einsatzes (`redirectZiel()`); der Beobachter sieht dort den Hinweis.
      pfad: `/einsaetze/${einsatzId}/ueberblick`,
      anker: (p: Page) => p.getByRole('heading', { name: 'Überblick', level: 1 }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
    {
      pfad: `/einsaetze/${einsatzId}/lage-dashboard`,
      anker: (p: Page) =>
        p.getByRole('group', { name: 'Lage in Zahlen' }).locator('[data-lfh="kennzahl"]').first(),
    },
    {
      pfad: `/einsaetze/${einsatzId}/etb`,
      anker: (p: Page) => p.getByPlaceholder('Inhalt …'),
      lesend: {
        anker: (p: Page) => p.getByText(ETB_STOFF),
        vorbedingung: (p: Page) =>
          expect(
            p.getByPlaceholder('Inhalt …'),
            'Vorbedingung: ohne Schreibrecht keine Erfassungsleiste',
          ).toHaveCount(0),
      },
    },
    {
      // LLH-1122: Vorgabe des Einsatzes; der Beobachter sieht sie mit dem Rechtehinweis.
      pfad: `/einsaetze/${einsatzId}/einstellungen/abloesung`,
      anker: (p: Page) => p.getByRole('region', { name: 'Schichtmodell des Einsatzes' }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
  ];
}

/**
 * Durchgang „Verwaltung und Vorlagen“: Verwaltung (Benutzer, Stammdaten) und „Einheit aus Vorlage
 * bilden“: die Flächen mit der org-weiten Einheiten-Vorlage.
 */
function gate1RoutenVerwaltung(einsatzId: string): Gate1Route[] {
  return [
    {
      pfad: '/admin/benutzer',
      anker: (p: Page) => p.locator('tr.ant-table-row').first(),
      umleitungOhneAdmin: true,
    },
    {
      // Anker ist der Seitentitel, nicht eine Tabellenzeile: die Fahrzeugliste kann leer sein.
      pfad: '/admin/stammdaten/fahrzeuge',
      anker: (p: Page) => p.getByRole('heading', { name: 'Fahrzeuge', level: 1 }),
      umleitungOhneAdmin: true,
    },
    {
      // LLH-1042: Anker ist der Seitentitel, die Vorlagenliste kann leer sein.
      pfad: '/admin/stammdaten/einheiten',
      anker: (p: Page) => p.getByRole('heading', { name: 'Einheiten-Vorlagen', level: 1 }),
      umleitungOhneAdmin: true,
    },
    {
      // LLH-1122: Anker ist der Seitentitel, die Liste der Schichtmodelle kann leer sein.
      pfad: '/admin/stammdaten/schichtmodelle',
      anker: (p: Page) => p.getByRole('heading', { name: 'Schichtmodelle', level: 1 }),
      umleitungOhneAdmin: true,
    },
    {
      // LLH-1375: die Startliste bringt jede Organisation mit, „MANV“ ist ein Datenanker.
      pfad: '/admin/stammdaten/einsatz-vorlagen',
      anker: (p: Page) => p.getByRole('cell', { name: 'MANV', exact: true }),
      umleitungOhneAdmin: true,
    },
    {
      // Einheit aus Vorlage bilden (LLH-1049): Kopf, Baum der Vorlage mit Zustandswort je Zeile
      // und die Zusammenfassung am Knopf. Datenanker ist das Kästchen eines Fahrzeugs der Staffel.
      pfad: `/einsaetze/${einsatzId}/einheiten/aus-vorlage/${VORLAGE.get(einsatzId)?.vorlageId}`,
      anker: (p: Page) =>
        p.getByRole('checkbox', { name: VORLAGE.get(einsatzId)?.fahrzeuge.rtw2 ?? '' }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
  ];
}

/**
 * Durchgang „Kräfte und Fernmeldewesen“: Personal, Kräfte, Lagebesprechung, Funk- und
 * Kommunikationsplan, Fernmeldeskizze.
 */
function gate1RoutenKraefte(einsatzId: string): Gate1Route[] {
  return [
    {
      pfad: `/einsaetze/${einsatzId}/personal`,
      anker: (p: Page) => p.getByText('Kirchgassner-Wohlfahrt, Maximiliane'),
    },
    {
      // Datenanker statt Kennzahlenkopf (der steht auch über leerer Tabelle): die
      // „Nicht eingeteilt“ gibt es nur, wenn eine Kraft disponiert ist. Auf der Tafel: das
      // Meldeblatt trägt sie auch, steht aber nur auf Papier (LLH-2241, LLH-2540).
      pfad: `/einsaetze/${einsatzId}/kraefteuebersicht`,
      anker: (p: Page) =>
        p.locator('[data-lfh="kraefte-tafel"]').getByText('Nicht eingeteilt', { exact: true }),
    },
    {
      // Lagebesprechung (LLH-1111) mit Termin, Vorbereitung (LFH-550) und Verlauf. Anker ist die
      // Sichtungszeile der Vorbereitung, sobald ihre Quelle feststeht — ihr Wert ist die längste
      // Zeile und muss auf 390 px umbrechen.
      pfad: `/einsaetze/${einsatzId}/lagebesprechung`,
      anker: (p: Page) =>
        p.locator(
          '[data-lfh="vorbereitung-zeile"][data-schluessel="sichtung"]:not([data-zustand="laden"])',
        ),
      lesend: {
        anker: (p: Page) =>
          p.locator(
            '[data-lfh="vorbereitung-zeile"][data-schluessel="sichtung"]:not([data-zustand="laden"])',
          ),
        vorbedingung: (p: Page) =>
          expect(
            p.getByRole('button', { name: 'Lagevortrag anlegen' }),
            'Vorbedingung: ohne Schreibrecht kein „Lagevortrag anlegen“',
          ).toHaveCount(0),
      },
    },
    {
      // Funkplan S6 (LFH-548, seit LLH-2602 Tabelle je Sprechgruppe). Datenanker ist die gesäte
      // Einheit mit langem Namen IN der Tabelle (Block „ohne Sprechgruppe“; sie steht auch in den
      // Lücken, deshalb auf die Tabelle verengt).
      pfad: `/einsaetze/${einsatzId}/fernmeldewesen/funkplan`,
      anker: (p: Page) =>
        p.getByRole('table', { name: 'Funkplan' }).getByRole('link', {
          name: 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest',
        }),
      lesend: {
        anker: (p: Page) =>
          p.getByRole('table', { name: 'Funkplan' }).getByRole('link', {
            name: 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest',
          }),
        vorbedingung: (p: Page) =>
          expect(
            p.getByRole('button', { name: 'In Lagebericht übernehmen' }),
            'Vorbedingung: ohne Schreibrecht keine Übernahme',
          ).toHaveCount(0),
      },
    },
    {
      // Kommunikationsplan S6 (LFH-848). Datenanker ist die gesäte Behörde IM Organigramm.
      pfad: `/einsaetze/${einsatzId}/fernmeldewesen`,
      anker: (p: Page) => p.locator('[data-lfh="organigramm"]').getByText(KOMMUNIKATION_STELLE),
      lesend: {
        vorbedingung: (p: Page) =>
          expect(
            p.getByRole('button', { name: 'Stelle hinzufügen' }),
            'Vorbedingung: ohne Schreibrecht kein „Stelle hinzufügen“',
          ).toHaveCount(0),
      },
    },
    {
      // Fernmeldeskizze (LFH-893): Darstellung „Skizze“ des Funkplans, über die Sichtvorgabe
      // geöffnet — gemessen im breitesten Zustand: Palette auf (wo es sie gibt: Schreibrecht,
      // nicht mobil; ab `xxl` ohnehin offen) und die gesäte Einheit mit langem Namen gewählt,
      // also Werkzeugleiste, Palette, Fläche und Eigenschaftspaneel nebeneinander bzw. darunter.
      // Datenanker ist der Titel des Paneels mit ihrem Namen.
      pfad: `/einsaetze/${einsatzId}/fernmeldewesen/funkplan?ansicht=skizze`,
      vorbereiten: async (p: Page) => {
        const einheit = p
          .getByRole('group', { name: 'Fernmeldeskizze', exact: true })
          .getByRole('button', { name: /^Einheit Fachgruppe Wasserschaden\/Pumpen / });
        await expect(einheit).toBeVisible();
        const palette = p.locator('[data-lfh="skizze-palette-knopf"]');
        if ((await palette.count()) > 0 && (await palette.getAttribute('aria-expanded')) !== 'true')
          await palette.click();
        await einheit.click();
      },
      anker: (p: Page) =>
        p.locator('[data-lfh="skizze-paneel-titel"]').filter({
          hasText: 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest',
        }),
      lesend: {
        vorbedingung: async (p: Page) => {
          await expect(
            p.locator('[data-lfh="skizze-rechte-grund"]'),
            'Vorbedingung: ohne Schreibrecht nennt das Paneel den Grund',
          ).toContainText('Kein Schreibrecht im Einsatz');
          await expect(
            p.locator('[data-lfh="skizze-palette-knopf"]'),
            'Vorbedingung: ohne Schreibrecht keine Palette',
          ).toHaveCount(0);
        },
      },
    },
  ];
}

/** Durchgang „Führung“: Organigramm, Informationstelefon und Aufträge. */
function gate1RoutenFuehrung(einsatzId: string): Gate1Route[] {
  return [
    {
      // Organigramm der Führungsorganisation (LFH-626): Ansicht der Seite Einsatzabschnitte, über
      // die Sichtvorgabe geöffnet. Datenanker ist die gesäte Einheit mit langem Namen IM
      // Organigramm (die Gliederung zeigt sie nicht).
      pfad: `/einsaetze/${einsatzId}/einsatzabschnitte?ansicht=organigramm`,
      anker: (p: Page) =>
        p.getByRole('region', { name: 'Organigramm' }).getByRole('link', {
          name: 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest',
        }),
      lesend: {
        vorbedingung: (p: Page) =>
          expect(
            p.getByRole('button', { name: 'In Lagebericht übernehmen' }),
            'Vorbedingung: ohne Schreibrecht keine Übernahme',
          ).toHaveCount(0),
      },
    },
    {
      // Informationstelefon (LFH-554, eigenes Modul seit i6k6mzed): der gesäte Anruf.
      pfad: `/einsaetze/${einsatzId}/infotelefon`,
      anker: (p: Page) => p.getByText(ANRUF_NOTIZ),
      lesend: {
        vorbedingung: async (p: Page) => {
          await rechteHinweis(p, NUR_SCHREIBENDE);
          await expect(
            p.getByRole('button', { name: 'Erfassen' }),
            'Vorbedingung: ohne Schreibrecht keine Erfassungsleiste',
          ).toHaveCount(0);
        },
      },
    },
    {
      pfad: `/einsaetze/${einsatzId}/auftraege`,
      // Ohne `forceRender` ist die Befehlsliste nach `goto` nicht im Baum (Standardreiter
      // „Einzelaufträge"); der Reiterwechsel läuft deshalb je Breite erneut.
      vorbereiten: async (p: Page) => {
        const reiter = p.getByRole('tab', { name: 'Einsatzbefehle' });
        // antd klappt Reiter bei Enge in ein Mehr-Menü; ohne Zählung wäre der Klick ein
        // irreführender Timeout.
        await expect(reiter).toHaveCount(1);
        await reiter.click();
        // Gemessen mit offenem Detail (Muster „Liste + Detailpaneel“, oxgob5gk): ab lg ist der
        // Befehl vorgewählt und bleibt es beim Klick, darunter klappt der Klick das Detail unter
        // der Karte auf.
        await p.getByRole('button', { name: /^Befehl v1: Befehl an den 2\. Zug/ }).click();
        await expect(p.locator('[data-lfh="liste-detail-detail"]')).toContainText('Befehlstext');
      },
      anker: (p: Page) => p.getByRole('button', { name: /^Befehl v1: Befehl an den 2\. Zug/ }),
    },
  ];
}

/** Durchgang „Betroffene und Evakuierung“: Personen, Tiere, Wetter, Ablösung und Evakuierung. */
function gate1RoutenBetroffene(einsatzId: string): Gate1Route[] {
  return [
    {
      pfad: `/einsaetze/${einsatzId}/personen`,
      anker: (p: Page) => p.getByText('Oberacher-Dreiszigmark'),
    },
    {
      pfad: `/einsaetze/${einsatzId}/tiere`,
      anker: (p: Page) => p.getByText('Donnerhall-vom-Wiesengrund'),
    },
    {
      // Datenanker ist die gestubte Vorhersage, nicht der Seitenkopf.
      pfad: `/einsaetze/${einsatzId}/wetter-pegel`,
      // Die letzte Marke der Tabelle (bei 390 px in der Folgezeile): steht sie, ist die Tabelle
      // gemalt.
      anker: (p: Page) =>
        p.locator('[data-lfh="wetter-vorhersage"]').getByText('Orkanartige Böen').last(),
    },
    {
      // Datenanker ist die Karte der gesäten Schicht, nicht der Seitenkopf.
      pfad: `/einsaetze/${einsatzId}/abloesung`,
      anker: (p: Page) =>
        p.getByRole('article', {
          name: 'Schicht Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest',
        }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
    {
      // Evakuierung (LLH-1034): Kennzahlenband und Bezirkstabelle; die Tabelle trägt auf 390 px
      // ihren eigenen Bildlauf, der kein Verstoß ist.
      pfad: `/einsaetze/${einsatzId}/evakuierung`,
      anker: (p: Page) =>
        p.getByText('Uferstraße 12–40 und Deichweg 1–9 zwischen Schleuse und Pumpwerk Nordwest'),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
    {
      // Dieselbe Seite mit AUFGEKLAPPTEM Verlauf am Bezirk; der Anker steht erst, wenn er geladen
      // ist.
      pfad: `/einsaetze/${einsatzId}/evakuierung`,
      vorbereiten: async (p: Page) => {
        await p.getByRole('button', { name: /^Verlauf zu Bezirk / }).click();
      },
      anker: (p: Page) => p.locator('[data-lfh="verlauf-eintrag"]').getByText(/1.180 evakuiert/),
    },
  ];
}

/** Durchgang „Betreuung, Verpflegung und Lagekarte“: Betreuung, Verpflegung und die Lagekarte. */
function gate1RoutenVersorgung(einsatzId: string): Gate1Route[] {
  return [
    {
      // Betreuung: nur noch die Stellen-Tabelle, mit ihrem eigenen Bildlauf auf 390 px.
      pfad: `/einsaetze/${einsatzId}/betreuung`,
      anker: (p: Page) =>
        p.getByText('Notunterkunft Mehrzweckhalle Gesamtschule Musterstadt-Nordwest'),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
    {
      // Dieselbe Seite mit AUFGEKLAPPTEM Verlauf an der Zeile. Der Anker steht erst, wenn der
      // Bereich offen und geladen ist.
      pfad: `/einsaetze/${einsatzId}/betreuung`,
      vorbereiten: async (p: Page) => {
        await p.getByRole('button', { name: /^Verlauf zu Stelle / }).click();
      },
      // Auf den Verlaufseintrag eingegrenzt: dieselbe Zahl steht auch im Band über der Tabelle.
      anker: (p: Page) =>
        p.locator('[data-lfh="verlauf-eintrag"]').getByText(/1.420 untergebracht/),
    },
    {
      // Detailseite der Stelle (LLH-1044): langer Name im Seitenkopf, Datenraster und Band.
      pfad: `/einsaetze/${einsatzId}/betreuung/${BETREUUNGSSTELLE.get(einsatzId)}`,
      anker: (p: Page) => p.getByRole('group', { name: 'Belegung in Zahlen' }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
    {
      // Der zugängliche Name trägt hinter der Bezeichnung den Zeitraum — Präfix statt Wortlaut.
      pfad: `/einsaetze/${einsatzId}/verpflegung`,
      anker: (p: Page) =>
        p.getByRole('article', {
          name: /^Zeitfenster Mittagessen Deichverteidigung Nordwestring Kilometer 4,7 bis 6,2 /,
        }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
    {
      // Ausgabeansicht desselben Zeitfensters (LLH-1032): vier belegte Kostformen als Tasten,
      // bei 390 px das Tastenfeld in zwei Reihen. Die Adresse trägt die Kennung des Zeitfensters,
      // die erst nach dem Seeding feststeht; deshalb führt `vorbereiten` von der Modulseite hin.
      pfad: `/einsaetze/${einsatzId}/verpflegung`,
      vorbereiten: async (p: Page) => {
        const r = await p.request.get(`/api/incidents/${einsatzId}/catering`);
        const [zf] = ((await r.json()) as { zeitfenster: { id: number }[] }).zeitfenster;
        await p.goto(`/einsaetze/${einsatzId}/verpflegung/${zf.id}/ausgabe`);
        await expect(p.locator('[data-lfh="zaehltasten"]')).toBeVisible();
      },
      anker: (p: Page) =>
        p.getByRole('heading', {
          level: 1,
          name: 'Mittagessen Deichverteidigung Nordwestring Kilometer 4,7 bis 6,2',
        }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SCHREIBENDE) },
    },
    {
      // Gemessen mit OFFENER Leiste (unter `lg` unter der Karte, auf dem Handschirm per
      // Vorgabe zu), weil das der breitere Rahmen ist. Die Zeile misst den RAHMEN: die Leiste
      // trägt `overflowY: 'auto'` (damit auch `overflow-x: auto`), ein zu breiter Eintrag
      // liefe in ihrem eigenen Bildlauf über. Der Datenanker belegt, dass sie offen steht UND
      // die Ansicht „Objekte“ vorn ist: nur sie trägt den gesäten langen Einheitsnamen; per
      // Vorgabe steht „Ebenen“ vorn, die Objekte sind dann montiert, aber verborgen. Die Gruppe
      // „Einheiten“ der Objektliste ist ohne Suchbegriff zu (LLH-1033) und wird geöffnet.
      pfad: `/einsaetze/${einsatzId}/lagekarte`,
      vorbereiten: async (p: Page) => {
        await expect(
          p.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas'),
        ).toHaveCount(1);
        const einblenden = p.getByRole('button', { name: 'Leiste einblenden' });
        if ((await einblenden.count()) > 0) await einblenden.click();
        await oeffneObjektGruppe(p, 'einheit');
      },
      anker: (p: Page) =>
        p
          .getByRole('complementary', { name: 'Kartenleiste' })
          .getByText('Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest')
          .first(),
    },
  ];
}

/** Nur Systemrolle „Admin" ändert Stammdaten und Org-Vorgaben — der Rest liest nach. */
const NUR_SYSTEM_ADMIN = /nur System-Admin|Systemrolle „Admin“ dürfen/;

const FAHRZEUG_STOFF = 'Florian Musterstadt-Nordwest 46/11-1 Wechsellader Abrollbehälter';

/**
 * Verwaltungsrouten der Org-Führungskraft (LFH-435): sie kommt in die Verwaltung, ist aber kein
 * System-Admin — Rechtehinweis und gesperrte Aktionen stehen, die Benutzerverwaltung leitet um.
 */
function gate1VerwaltungRouten(): Gate1Route[] {
  return [
    {
      pfad: '/admin/stammdaten/fahrzeuge',
      anker: (p: Page) => p.getByText(FAHRZEUG_STOFF).first(),
      lesend: {
        vorbedingung: async (p: Page) => {
          await rechteHinweis(p, NUR_SYSTEM_ADMIN);
          await expect(
            p.getByRole('button', { name: 'Fahrzeug anlegen' }),
            'Vorbedingung: die Primäraktion steht gesperrt, nicht versteckt',
          ).toBeDisabled();
        },
      },
    },
    {
      // LLH-1042: Liste der Einheiten-Vorlagen, gelesen ohne Admin-Recht.
      pfad: '/admin/stammdaten/einheiten',
      anker: (p: Page) => p.getByRole('heading', { name: 'Einheiten-Vorlagen', level: 1 }),
      lesend: {
        vorbedingung: async (p: Page) => {
          await rechteHinweis(p, NUR_SYSTEM_ADMIN);
          await expect(
            p.getByRole('button', { name: 'Vorlage anlegen' }),
            'Vorbedingung: die Primäraktion steht gesperrt, nicht versteckt',
          ).toBeDisabled();
        },
      },
    },
    {
      // LLH-1122: Schichtmodelle, gelesen ohne Admin-Recht.
      pfad: '/admin/stammdaten/schichtmodelle',
      anker: (p: Page) => p.getByRole('heading', { name: 'Schichtmodelle', level: 1 }),
      lesend: {
        vorbedingung: async (p: Page) => {
          await rechteHinweis(p, NUR_SYSTEM_ADMIN);
          await expect(
            p.getByRole('button', { name: 'Schichtmodell anlegen' }),
            'Vorbedingung: die Primäraktion steht gesperrt, nicht versteckt',
          ).toBeDisabled();
        },
      },
    },
    {
      // LLH-1375: Einsatz-Vorlagen, gelesen ohne Admin-Recht.
      pfad: '/admin/stammdaten/einsatz-vorlagen',
      anker: (p: Page) => p.getByRole('cell', { name: 'MANV', exact: true }),
      lesend: {
        vorbedingung: async (p: Page) => {
          await rechteHinweis(p, NUR_SYSTEM_ADMIN);
          await expect(
            p.getByRole('button', { name: 'Einsatz-Vorlage anlegen' }),
            'Vorbedingung: die Primäraktion steht gesperrt, nicht versteckt',
          ).toBeDisabled();
        },
      },
    },
    {
      pfad: '/admin/einstellungen/einsatz',
      anker: (p: Page) => p.getByRole('heading', { name: 'Einsatz-Vorgaben', level: 1 }),
      lesend: { vorbedingung: (p: Page) => rechteHinweis(p, NUR_SYSTEM_ADMIN) },
    },
    {
      pfad: '/admin/benutzer',
      anker: (p: Page) => p.locator('tr.ant-table-row').first(),
      umleitungOhneAdmin: true,
    },
  ];
}

/**
 * Misst alle Routen einer Rolle auf einer Breite und meldet gesammelt. Für Nicht-Admins
 * gelten Lese-Anker und Vorbedingungen des Nur-Lese-Zweigs (`lesend`). `alleRouten` ist die
 * Gesamtheit, aus der `routen` ein Durchgang ist: eine Freistellung, deren Modul in einem
 * ANDEREN Durchgang liegt, prüft dieser Test nicht auf Tod.
 */
async function gate1Messen(
  page: Page,
  routen: Gate1Route[],
  rolle: Gate1Rolle,
  { name, breite, hoehe }: (typeof PRUEFBREITEN)[number],
  alleRouten: Gate1Route[] = routen,
) {
  // ALLE Routen messen und gesammelt melden: sonst verdeckt der erste Fund die übrigen.
  const verstoesse: string[] = [];
  const messwerte: string[] = [];
  const tot: string[] = [];
  const genutzteFreistellungen = new Set<string>();
  const lesend = rolle !== 'admin';
  await page.setViewportSize({ width: breite, height: hoehe });
  for (const { pfad, anker, vorbereiten, lesend: zweig, umleitungOhneAdmin } of routen) {
    await page.goto(pfad);
    if (lesend && umleitungOhneAdmin) {
      // Ohne Admin-Recht gibt es diese Fläche nicht — die Umleitung ist die Zusicherung.
      await expect(page, `${pfad}: leitet für ${rolle} um`).toHaveURL(/\/einsaetze$/);
      messwerte.push(`${pfad} @${breite}: umgeleitet`);
      continue;
    }
    // Erst wenn der Rahmen steht, ist die Messung aussagekräftig. `first()`, weil der
    // Verwaltungsbereich zwei Rahmen schachtelt.
    await expect(page.locator('.ant-layout-content').first()).toBeVisible();
    // Reiter-Umschaltungen o. Ä. VOR dem Anker, sonst prüft er eine Fläche außerhalb des Baums.
    if (vorbereiten) await vorbereiten(page);
    // Erst der Anker belegt, dass die GEMEINTE Seite steht; er ersetzt das Warten auf ein
    // ruhiges Netz, das der SSE-Strom nie hergibt (LFH-385).
    await expect(
      ((lesend && zweig?.anker) || anker)(page),
      `${pfad} bei ${breite}px (${rolle}): die gemeinte Seite ist nicht gerendert`,
    ).toBeVisible();
    // Der Rollenzweig muss stehen, BEVOR gemessen wird — sonst misst der Durchgang still den
    // Admin-Zustand.
    if (lesend && zweig?.vorbedingung) await zweig.vorbedingung(page);

    const { ueber, schuldige } = await ueberlauf(page);
    messwerte.push(`${pfad} @${breite}: ${ueber}px`);

    // Freistellung über das Modul-Segment (der ganze Pfad enthält die laufende Einsatz-ID),
    // die Breite UND die Rolle.
    const frei = BESTAND_OFFEN.find(
      (b) => pfad.endsWith(`/${b.modul}`) && b.breite === breite && b.rolle === rolle,
    );
    if (frei) {
      genutzteFreistellungen.add(`${frei.modul}@${frei.breite}`);
      if (ueber <= 1) {
        tot.push(
          `${pfad} bei ${breite}px (${rolle}) ist BEHOBEN (${ueber}px) — der Eintrag in ` +
            `BESTAND_OFFEN ist tot und muss samt seiner Zeile im Kopfkommentar weg.`,
        );
      } else if (ueber > frei.deckel) {
        verstoesse.push(
          `${pfad} bei ${breite}px (${name}, ${rolle}): ${ueber}px über — das ist mehr als der ` +
            `freigestellte Deckel ${frei.deckel}px (gemessen war ${frei.gemessen}px), also eine ` +
            `VERSCHLECHTERUNG, kein Bestand\n  ${schuldige.slice(0, 4).join('\n  ')}`,
        );
      }
      continue;
    }

    if (ueber > 1) {
      verstoesse.push(
        `${pfad} bei ${breite}px (${name}, ${rolle}): ${ueber}px über\n  ${schuldige.slice(0, 4).join('\n  ')}`,
      );
    }
  }

  // Ein Eintrag, den keine Route dieser Breite und Rolle getroffen hat, ist ebenso tot. Einträge
  // auf einer Breite, die keine Prüfbreite ist, meldet JEDER Test seiner Rolle; ebenso Einträge,
  // deren Modul in KEINEM Durchgang liegt. Liegt es in einem anderen Durchgang, ist der zuständig.
  const pruefbreiten: readonly number[] = PRUEFBREITEN.map((pb) => pb.breite);
  const trifft = (b: Freistellung, r: Gate1Route[]) =>
    r.some(({ pfad }) => pfad.endsWith(`/${b.modul}`));
  for (const b of BESTAND_OFFEN) {
    if (b.rolle !== rolle) continue;
    const hierZustaendig =
      (b.breite === breite || !pruefbreiten.includes(b.breite)) &&
      (trifft(b, routen) || !trifft(b, alleRouten));
    if (hierZustaendig && !genutzteFreistellungen.has(`${b.modul}@${b.breite}`)) {
      tot.push(
        `BESTAND_OFFEN nennt ${b.modul}@${b.breite}px (${b.rolle}), aber diese Route × Breite ` +
          `wird für die Rolle gar nicht gemessen — tote Freistellung.`,
      );
    }
  }
  expect(tot, `Tote Freistellungen:\n${tot.join('\n')}`).toEqual([]);
  // Messwerte protokollieren: ein grüner Lauf ohne Zahlen lässt offen, ob gemessen wurde.
  test.info().annotations.push({ type: 'messwert', description: messwerte.join(' · ') });
  expect(verstoesse, `Gate 1 verletzt:\n${verstoesse.join('\n')}`).toEqual([]);
}

/*
 * JE PRÜFBREITE, ROLLE UND DURCHGANG EIN TEST: jeder hat sein eigenes Zeitbudget, und ein Bruch
 * nennt Breite, Rolle und Durchgang im Testnamen. Innerhalb eines Tests wird ALLES gemessen und
 * gesammelt gemeldet.
 *
 * ROLLEN (LFH-435): der Admin läuft nur durch die freien Zweige. Der Beobachter (weder
 * Verwaltungs- noch Schreibrecht) sieht Rechtehinweise, gesperrte Aktionen und den
 * Nur-Lese-ETB; die Org-Führungskraft die Verwaltung ohne Admin-Recht.
 *
 * `mode: 'parallel'` verteilt die Tests auf Worker (die Konfiguration fährt kein
 * `fullyParallel`). Sie messen unabhängig voneinander; die Einsätze sät der erste Test eines
 * Workers je Einsatzart, die übrigen lesen nur (LLH-1665, {@link gate1Vorbereiten}).
 */
test.describe('Gate 1', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const pruefbreite of PRUEFBREITEN) {
    const { name, breite } = pruefbreite;
    for (const durchgang of GATE1_DURCHGAENGE) {
      test(`Gate 1 · ${name} (${breite} px) · ${durchgang.name}: keine tragende Route läuft waagerecht über`, async ({
        page,
      }) => {
        // Fünf bis sechs Routen je Durchgang, jede mit `goto` und Inhaltsanker. Das Budget blieb
        // beim Teilen gleich (LLH-1363): vorher trug es alle 35 Routen, mit Trace bei einer
        // Wiederholung reichte es auf einem 2-vCPU-Runner nicht mehr.
        test.setTimeout(240_000);
        const einsatzId = await gate1Vorbereiten(page, 'admin', { vorlage: durchgang.vorlage });
        await gate1Messen(
          page,
          durchgang.routen(einsatzId),
          'admin',
          pruefbreite,
          gate1AlleRouten(einsatzId),
        );
      });

      test(`Gate 1 · ${name} (${breite} px) · Beobachter · ${durchgang.name}: auch ohne Schreibrecht läuft keine Route über`, async ({
        page,
      }) => {
        test.setTimeout(240_000);
        // Gesät wird als Admin, einmal je Worker; gemessen als Beobachter mit Wetter-Stub.
        const einsatzId = await gate1Vorbereiten(page, 'beobachter', {
          vorlage: durchgang.vorlage,
        });
        await gate1Messen(
          page,
          durchgang.routen(einsatzId),
          'beobachter',
          pruefbreite,
          gate1AlleRouten(einsatzId),
        );
      });
    }

    test(`Gate 1 · ${name} (${breite} px) · Führungskraft: die Verwaltung ohne Admin-Recht läuft nicht über`, async ({
      page,
    }) => {
      test.slow();
      await anmelden(page);
      const antwort = await page.request.post('/api/vehicles', {
        data: {
          // Funkrufnamen sind je Org eindeutig: Breite und Zeitstempel trennen parallele Tests
          // und den CI-Retry, der auf derselben DB läuft.
          funkrufname: `${FAHRZEUG_STOFF} ${breite} ${Date.now()}`,
          fahrzeugtyp: 'WLF mit AB-Hochwasser',
          kennzeichen: 'MU-NW 4611',
        },
      });
      expect(
        antwort.ok(),
        `Seeding Fahrzeug: ${antwort.status()} ${await antwort.text()}`,
      ).toBeTruthy();
      await wechsleZuRolle(page, 'fuehrungskraft');
      await gate1Messen(page, gate1VerwaltungRouten(), 'fuehrungskraft', pruefbreite);
    });
  }

  /*
   * STEHENDES SAMMELBANNER AUF DEM HANDSCHIRM (LFH-694, Spec `einsatztauglichkeit-layout`): die
   * Routen oben laufen ohne Banner — es erscheint nur auf ein Live-Ereignis. Ablösung und
   * Verpflegung stellen es in die Werkzeugzeile neben die Segmentleiste; bei 390 px trug das
   * nicht (0 px Text, im Handschuh-Betrieb 59 px Überlauf). Gesät werden 12 gezeigte Einträge,
   * damit die Segmentleiste ihre zweistellige Zahl trägt. Die Verpflegung trägt seit LLH-1040 DREI
   * Segmente; gemessen wird zusätzlich, dass jedes Segment ungekürzt im Fenster steht — auch im
   * Handschuh-Betrieb. Mit „vergangen (3)“ und „Stellen (12)“ wurde dort „1 neu“ gekürzt (5 px
   * Überlauf); schmal heißen beide deshalb ohne Zahl (design.md LLH-1040, Risiken). Gesät werden
   * trotzdem 12 Stellen: fiele die Kürzung weg, liefe die Zeile wieder über. Die Ablösung trägt
   * seit LLH-1128 ebenfalls DREI Segmente („Laufend“, „Ohne Schicht“, „Vergangen“), schmal alle
   * ohne Zahl; vier (abgelöst und beendet getrennt) trügen den Knopf im Handschuh-Betrieb nicht.
   *
   * ROLLEN (LFH-435): nur Admin. Die Werkzeugzeile hat keinen Rollenzweig; der Beobachter sieht
   * dieselbe Segmentleiste und dasselbe Banner, ein zweiter Lauf bewiese nichts Neues.
   */
  for (const modul of ['abloesung', 'verpflegung'] as const) {
    for (const dichte of ['kompakt', 'komfortabel', 'handschuh'] as const) {
      test(`Gate 1 · mobil (390 px) · ${modul} · ${dichte}: stehendes Sammelbanner läuft nicht über und verschiebt nichts`, async ({
        page,
      }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 390, height: 844 });
        await anmelden(page);
        const neu = await page.request.post('/api/incidents', {
          data: { bezeichnung: `E2E Banner ${modul} ${dichte} ${Date.now()}` },
        });
        expect(neu.ok(), `Seeding Einsatz: ${neu.status()}`).toBeTruthy();
        const einsatzId = ((await neu.json()) as { id: number }).id;
        const post = async (pfad: string, data: unknown, was: string) => {
          const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
          expect(
            antwort.ok(),
            `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
          ).toBeTruthy();
          return (await antwort.json()) as { id: number };
        };
        const jetzt = Date.now();
        const zeitfenster = (bezeichnung: string, vonMin: number, bisMin: number) =>
          post(
            'catering/time-slots',
            {
              bezeichnung,
              von_at: new Date(jetzt + vonMin * 60_000).toISOString(),
              bis_at: new Date(jetzt + bisMin * 60_000).toISOString(),
              bedarf_kraefte: 10,
              bedarf_betreute: 0,
              bedarf_weitere: 0,
              sonderkost: {},
            },
            bezeichnung,
          );
        const schicht = async (abschnittId: number, name: string, rhythmus: number) => {
          const einheit = await post('units', { name, abschnitt_id: abschnittId }, name);
          await post('reliefs', { einheit_id: einheit.id, rhythmus_minuten: rhythmus }, name);
        };
        let abschnittId = 0;
        if (modul === 'abloesung') {
          abschnittId = (await post('sectors', { name: 'Deichwache Nord' }, 'Abschnitt')).id;
          for (let i = 1; i <= 12; i += 1) await schicht(abschnittId, `Florian Nord ${i}`, 360);
        } else {
          for (let i = 1; i <= 12; i += 1) await zeitfenster(`Mittag ${i}`, -60, 180);
          for (let i = 1; i <= 3; i += 1) await zeitfenster(`Frühstück ${i}`, -300, -240);
          for (let i = 1; i <= 12; i += 1)
            await post(
              'catering/positions',
              { bezeichnung: `Ausgabe Deich ${i}`, art: 'ausgabestelle' },
              `Stelle ${i}`,
            );
        }

        // Das Banner kommt nur über den Live-Strom, und der Server abonniert erst mit der Antwort
        // auf `/live`: eine Fremdanlage davor ginge verloren, das Banner bliebe aus (LLH-1317).
        // Gewartet wird je Seitenaufbau, sonst löste die Antwort der ersten Seite das Warten
        // nach dem Neuladen aus.
        const mitStrom = async (schritt: () => Promise<unknown>) => {
          const strom = page.waitForResponse(
            (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
          );
          await schritt();
          await strom;
        };
        await mitStrom(() => page.goto(`/einsaetze/${einsatzId}/${modul}`));
        await page.evaluate((d) => window.localStorage.setItem('lifeline-hub.dichte', d), dichte);
        await mitStrom(() => page.reload());
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        const karten = page.locator(`[data-lfh="${modul}-karte"]`);
        const zeile = page.locator(`[data-lfh="${modul}-werkzeugzeile"]`);
        const banner = zeile.locator('[data-lfh="sammelbanner"]');
        await expect(karten).toHaveCount(12);
        await expect(banner).toHaveCount(0);
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        const vorher = {
          zeile: (await zeile.boundingBox())!.height,
          oben: (await karten.first().boundingBox())!.y,
        };

        // Fremd angelegt (am Frontend vorbei), vor den gezeigten einsortiert.
        if (modul === 'abloesung') await schicht(abschnittId, 'Florian Süd 9', 30);
        else await zeitfenster('Imbiss', -120, 60);

        await expect(banner).toBeVisible();
        const knopf = banner.getByRole('button', { name: '1 neu anzeigen' });
        await expect(knopf).toHaveText('1 neu');
        const mass = await page.evaluate(() => {
          const kurz = document.querySelector<HTMLElement>('[data-lfh="sammelbanner-kurz"]')!;
          const knopf = kurz.closest('button')!;
          const k = knopf.getBoundingClientRect();
          const segmente = [
            ...document.querySelectorAll<HTMLElement>(
              '[data-lfh$="-werkzeugzeile"] [data-lfh="segmentleiste"] button',
            ),
          ];
          return {
            // Der Text selbst kürzt nicht; zu eng wird es, wenn Icon und Text über die
            // Polsterung des Knopfes hinausragen.
            gekuerzt: kurz.scrollWidth > kurz.clientWidth || knopf.scrollWidth > knopf.clientWidth,
            segmente: segmente.map((b) => b.textContent),
            segmentRechts: Math.max(...segmente.map((b) => b.getBoundingClientRect().right)),
            segmentGekuerzt: segmente
              .filter((b) => b.scrollWidth > b.clientWidth)
              .map((b) => b.textContent),
            knopfLinks: k.left,
            knopfRechts: k.right,
            dokument: document.documentElement.scrollWidth,
          };
        });
        const nachher = {
          zeile: (await zeile.boundingBox())!.height,
          oben: (await karten.first().boundingBox())!.y,
        };
        expect(mass.gekuerzt, '„1 neu“ steht ungekürzt').toBe(false);
        expect(mass.knopfLinks, 'Knopf links im Fenster').toBeGreaterThanOrEqual(0);
        expect(mass.knopfRechts, 'Knopf rechts im Fenster').toBeLessThanOrEqual(390);
        expect(mass.dokument, 'kein waagerechter Überlauf').toBeLessThanOrEqual(390);
        if (modul === 'verpflegung') {
          expect(mass.segmente, 'Segmente der Ansichtsleiste').toEqual([
            'aktuell (13)',
            'vergangen',
            'Stellen',
          ]);
        } else {
          // Drei Segmente seit LLH-1128; schmal ohne Zahl, die nennt der Kopf.
          expect(mass.segmente, 'Segmente der Ansichtsleiste').toEqual([
            'Laufend',
            dichte === 'handschuh' ? 'Ohne\nSchicht' : 'Ohne Schicht',
            'Vergangen',
          ]);
        }
        expect(mass.segmentRechts, 'letztes Segment rechts im Fenster').toBeLessThanOrEqual(390);
        expect(mass.segmentGekuerzt, 'kein Segment gekürzt').toEqual([]);
        expect(
          Math.abs(nachher.zeile - vorher.zeile),
          `Werkzeugzeile ${vorher.zeile} → ${nachher.zeile} px`,
        ).toBeLessThanOrEqual(0.5);
        expect(
          Math.abs(nachher.oben - vorher.oben),
          `oberste Karte y ${vorher.oben} → ${nachher.oben}`,
        ).toBeLessThanOrEqual(0.5);

        await knopf.click();
        await expect(karten).toHaveCount(13);
        await expect(banner).toHaveCount(0);
        test.info().annotations.push({
          type: 'messwert',
          description: `${modul}/${dichte}: Knopf ${mass.knopfLinks.toFixed(1)}–${mass.knopfRechts.toFixed(1)} px, Segmente bis ${mass.segmentRechts.toFixed(1)} px, Zeile ${vorher.zeile} → ${nachher.zeile} px`,
        });
      });
    }
  }
});

/*
 * KRÄFTE-LISTEN AM DESKTOP UND AM TABLET QUER (LFH-975, LLH-1060): Personal läuft bei 1440 und
 * 1180 nicht über, „Einheit“, „Fahrzeug“ und „Einsatzdauer“ stehen ohne Spaltenschalter und ohne
 * Querscrollen im Bild — auch mit offener Einheitsangabe —, und eine gewöhnliche Zeile bleibt
 * höchstens 48 px hoch. Die Personalliste trägt keine Zeilenaktion mehr („Entlassen“ steht in der
 * Personenansicht); der Aufklapp-Auslöser „Details“ der Fahrzeuge verdoppelt die Zeilenhöhe
 * nicht.
 *
 * GEMESSEN WIRD DIE BILDLAUFFLÄCHE DER TABELLE, nicht `document.body.scrollWidth`: die
 * Katalogtabelle trägt ihren eigenen Bildlauf, das Wurzelmaß oben sieht ihren Überlauf nicht.
 *
 * NICHT-PRIVILEGIERT (LFH-435): ohne Schreibrecht fehlen die Auslöser der Einteilung —
 * Vorbedingung vor der Messung —, die Messung von Überlauf, Spalten und Zeilenhöhe greift
 * trotzdem.
 */
const KRAFT = 'Kirchgassner-Wohlfahrt, Maximiliane';
/** Ein gewöhnlicher Name für die Zeilenhöhe: der lange oben darf umbrechen, dieser nicht. */
const KRAFT_KURZ = 'Meyer, Jan';
/**
 * Ein gewöhnlicher Funkrufname für die Zeilenhöhe der Fahrzeugseite. Seit LFH-1149 hält die
 * Besatzung bei 1440 px eine Zeile, den Rest nimmt der Funkrufname; ein Name wie
 * „Florian Musterstadt-Nordwest 46/11-1“ samt „ad-hoc“ und Auslöser bricht dort um
 * (Entscheidung Ruben, 10.10.2026, `pages/FahrzeugePage.tsx`).
 */
const KRAFT_FAHRZEUG = 'Florian Musterstadt 46/11-1';

async function seedeKraefte(page: Page): Promise<string> {
  const neu = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Kräfte ${Date.now()}` },
  });
  expect(neu.ok(), `Seeding Einsatz: ${neu.status()}`).toBeTruthy();
  const einsatzId = ((await neu.json()) as { id: number }).id;
  const post = async (pfad: string, data: unknown, was: string) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const put = async (pfad: string, was: string) => {
    const antwort = await page.request.put(`/api/incidents/${einsatzId}/${pfad}`);
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
  };
  const fahrzeug = await post(
    'vehicles',
    { adhoc: { funkrufname: KRAFT_FAHRZEUG, kennzeichen: 'MU-NW 4611' } },
    'Fahrzeug',
  );
  const einheit = await post(
    'units',
    { name: 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest' },
    'Einheit',
  );
  // Lange Werte in jeder Spalte: Funktion, Träger, Fahrzeug mit Kennzeichen, Einheit.
  const kraft = await post(
    'personnel',
    {
      adhoc: {
        name: KRAFT,
        funktion: 'Abschnittsleitung Technische Hilfeleistung',
        traegerorganisation: 'Freiwillige Feuerwehr Musterstadt-Nordwest',
      },
    },
    'Personal',
  );
  await put(`vehicles/${fahrzeug.id}/crew/${kraft.id}`, 'Besatzung');
  await put(`units/${einheit.id}/personnel/${kraft.id}`, 'Einheit');
  // Führer seiner Einheit: die Marke „Einheitsführer“ steht neben dem langen Einheitsnamen und
  // ist die breiteste Einteilung der Liste (LLH-1060 D3).
  const fuehrer = await page.request.patch(`/api/incidents/${einsatzId}/units/${einheit.id}`, {
    data: { fuehrer_id: kraft.id },
  });
  expect(fuehrer.ok(), `Seeding Einheitsführer: ${await fuehrer.text()}`).toBeTruthy();
  await post('personnel', { adhoc: { name: KRAFT_KURZ } }, 'Personal (kurz)');
  return String(einsatzId);
}

/** Überlauf der Bildlauffläche der Tabelle in px (0 = passt). */
async function tabellenUeberlauf(region: Locator): Promise<number> {
  return region.evaluate((el) => {
    const flaechen = Array.from(
      el.querySelectorAll<HTMLElement>('.ant-table-content, .ant-table-body'),
    );
    if (flaechen.length === 0) throw new Error('keine Bildlauffläche der Tabelle gefunden');
    return Math.max(...flaechen.map((f) => f.scrollWidth - f.clientWidth));
  });
}

/**
 * Bearbeiten in der Zelle ohne Sprung (LLH-1795, Spec `einsatztauglichkeit-layout`, „Bearbeiten in
 * einer Tabellenzelle verschiebt die Tabelle nicht“): der Stift der Einheit öffnet ein Popover an
 * der Zelle; keine Spalte ändert ihre Breite um mehr als 1 px, die Zeile behält ihre Höhe. Vorher
 * wuchs die Zeile von 45 auf rund 71 px, und alle Spalten verteilten sich neu.
 *
 * Mutationsprobe: `AngabeFormProvider form="schwebend"` in `KatalogTabelle.tsx` auf `fluss` →
 * das Formular steht wieder in der Zelle, der Test wird rot.
 */
test.describe('Gate 1 · Bearbeiten ohne Sprung (LLH-1795)', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const { breite, hoehe, dichte } of [
    { breite: 1440, hoehe: 900, dichte: 'kompakt' },
    { breite: 1024, hoehe: 768, dichte: 'handschuh' },
  ] as const) {
    test(`Fahrzeuge ${breite} px, ${dichte}: der Stift der Einheit verschiebt keine Spalte`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1366, height: 768 });
      await anmelden(page, { startseite: false });
      const einsatzId = await seedeKraefte(page);
      await page.addInitScript((d) => localStorage.setItem('lifeline-hub.dichte', d), dichte);
      await page.setViewportSize({ width: breite, height: hoehe });
      await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
      await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
      const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });
      const zeile = region.locator('tr.ant-table-row').filter({ hasText: KRAFT_FAHRZEUG });
      await expect(zeile).toHaveCount(1);
      const masse = () =>
        region.evaluate((el) => {
          const z = [...el.querySelectorAll<HTMLElement>('.ant-table-tbody tr.ant-table-row')];
          return {
            spalten: [...el.querySelectorAll<HTMLElement>('.ant-table-sticky-holder thead th')].map(
              (th) => Math.round(th.getBoundingClientRect().width * 10) / 10,
            ),
            hoehen: z.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10),
          };
        });
      const vorher = await masse();
      await zeile.getByRole('button', { name: `Einheit zu ${KRAFT_FAHRZEUG} eintragen` }).click();
      const speichern = page.getByRole('button', {
        name: `Einheit zu ${KRAFT_FAHRZEUG} speichern`,
      });
      await expect(speichern).toBeVisible();
      await expect(speichern, '„Speichern“ steht vollständig im Fenster').toBeInViewport({
        ratio: 1,
      });
      // Die Bearbeitung steht nicht in der Zeile.
      await expect(zeile.getByRole('button', { name: /speichern$/ })).toHaveCount(0);
      const nachher = await masse();
      vorher.spalten.forEach((b, i) =>
        expect(Math.abs(nachher.spalten[i] - b), `Spalte ${i}`).toBeLessThanOrEqual(1),
      );
      vorher.hoehen.forEach((h, i) =>
        expect(Math.abs(nachher.hoehen[i] - h), `Zeile ${i}`).toBeLessThanOrEqual(1),
      );
      // Escape: zuerst die Auswahlliste, dann die Bearbeitung; der Fokus kehrt zur Zelle zurück.
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(speichern).toHaveCount(0);
      await expect(
        zeile.getByRole('button', { name: `Einheit zu ${KRAFT_FAHRZEUG} eintragen` }),
      ).toBeFocused();
    });
  }

  test('Fahrzeuge 390 px: in der Karte bearbeitet die Einheit im Fluss', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await anmelden(page, { startseite: false });
    const einsatzId = await seedeKraefte(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
    const karte = page.locator('[data-lfh="datensicht-karte"]').filter({ hasText: KRAFT_FAHRZEUG });
    await expect(karte).toHaveCount(1);
    await karte.getByRole('button', { name: `Einheit zu ${KRAFT_FAHRZEUG} eintragen` }).click();
    await expect(
      karte.getByRole('button', { name: `Einheit zu ${KRAFT_FAHRZEUG} speichern` }),
    ).toBeVisible();
  });
});

/**
 * Die Hauptaktion einer Zeile liegt ohne Querscrollen im Bild (LLH-1789, Spec
 * `einsatztauglichkeit-layout`, „Die Hauptaktion einer Tabellenzeile bleibt im Bild“): ab `md` steht
 * die Aktionsspalte rechts fixiert, unter `md` stehen Primäraktion und ⋮ in der fixierten Kennung.
 * Gemessen war die Evakuierung bei 1440 px mit „Stand melden“ bei x 1332–1448 hinter dem Rand.
 *
 * Mutationsprobe: `amEnde` aus `aktionsSpalte()` entfernen → ab `md` liegt das ⋮ am Ende des
 * Querscrolls, die Fälle mit überlaufender Tabelle werden rot.
 */
test.describe('Gate 1 · Aktion im Bild (LLH-1789)', () => {
  test.describe.configure({ mode: 'parallel' });
  // Spec-Szenario „Waagerecht gerollt“: am Anfang und am Ende des Querscrolls steht das ⋮ am
  // rechten Rand, und die rollenden Spalten behalten ihre Breite.
  test('Fahrzeuge 1024 px, handschuh: gerollt bleibt das ⋮ am Rand, die Spalten bleiben breit', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await anmelden(page, { startseite: false });
    const einsatzId = await seedeKraefte(page);
    await page.addInitScript(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
    const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });
    const zeile = region.locator('tr.ant-table-row').filter({ hasText: KRAFT_FAHRZEUG });
    const menue = zeile.getByRole('button', { name: /^Weitere Aktionen zu / });
    await expect(menue).toBeVisible();
    const koerper = region.locator('.ant-table-body').first();
    const ueber = await koerper.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(ueber, 'Vorbedingung: die Tabelle läuft waagerecht über').toBeGreaterThan(0);
    const breiten = () =>
      region.evaluate((el) =>
        [...el.querySelectorAll<HTMLElement>('.ant-table-sticky-holder thead th')].map((th) =>
          Math.round(th.getBoundingClientRect().width),
        ),
      );
    const vorher = await breiten();
    for (const ziel of [ueber, 0]) {
      await koerper.evaluate((el, x) => el.scrollTo({ left: x }), ziel);
      const rahmen = (await koerper.boundingBox())!;
      const b = (await menue.boundingBox())!;
      expect(b.x + b.width, `⋮ im Rahmen bei scrollLeft ${ziel}`).toBeLessThanOrEqual(
        rahmen.x + rahmen.width + 1,
      );
      expect(b.x, `⋮ im Rahmen bei scrollLeft ${ziel}`).toBeGreaterThanOrEqual(rahmen.x - 1);
      expect(await breiten()).toEqual(vorher);
    }
  });

  for (const { breite, hoehe, dichte } of [
    { breite: 1440, hoehe: 900, dichte: 'kompakt' },
    { breite: 1024, hoehe: 768, dichte: 'handschuh' },
    { breite: 390, hoehe: 844, dichte: 'komfortabel' },
  ] as const) {
    test(`${breite} px, ${dichte}: „Stand melden“, „Belegung melden“ und ⋮ ohne Querscrollen`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1366, height: 768 });
      await anmelden(page, { startseite: false });
      const einsatzId = await gate1Saeen(page);
      await page.addInitScript((d) => localStorage.setItem('lifeline-hub.dichte', d), dichte);
      await page.setViewportSize({ width: breite, height: hoehe });
      for (const [pfad, region, primaer, menue] of [
        ['evakuierung', 'Evakuierungsbezirke', /^Stand melden für Bezirk /, /^Aktionen zu Bezirk /],
        ['betreuung', 'Betreuungsstellen', /^Belegung melden für /, /^Aktionen zu Stelle /],
      ] as const) {
        await page.goto(`/einsaetze/${einsatzId}/${pfad}`);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        const flaeche = page.getByRole('region', { name: region, exact: true });
        const zeile = flaeche.locator('tr.ant-table-row').first();
        await expect(zeile).toBeVisible();
        const koerper = flaeche.locator('.ant-table-body, .ant-table-content').first();
        if (breite === 1440 && pfad === 'evakuierung') {
          // Spec-Szenario „Evakuierung am Fükw“: mit offenem Modulpanel (ab `xl` Vorgabe) und
          // einer Tabelle, die breiter ist als ihr Rahmen; sonst hielte der Test auch ohne
          // Fixierung (Fix-Review LLH-1721).
          await expect(page.locator('[data-lfh="modul-panel"]')).toBeVisible();
          const ueber = await koerper.evaluate((el) => el.scrollWidth - el.clientWidth);
          expect(ueber, 'Vorbedingung: die Bezirkstabelle läuft waagerecht über').toBeGreaterThan(
            0,
          );
        }
        const rahmen = (await koerper.boundingBox())!;
        for (const ziel of [
          zeile.getByRole('button', { name: primaer }),
          zeile.getByRole('button', { name: menue }),
        ]) {
          await expect(ziel).toHaveCount(1);
          const b = (await ziel.boundingBox())!;
          expect(b.x, `${pfad}: Aktion links im Rahmen`).toBeGreaterThanOrEqual(rahmen.x - 1);
          expect(b.x + b.width, `${pfad}: Aktion rechts im Rahmen`).toBeLessThanOrEqual(
            rahmen.x + rahmen.width + 1,
          );
        }
      }
    });
  }
});

test.describe('Gate 1 · Kräfte-Listen (LFH-975)', () => {
  test.describe.configure({ mode: 'parallel' });

  // Der Fükw-Desktop hat eine Maus (`kompakt`), das Tablet quer einen Finger (`komfortabel`,
  // `theme/dichte.ts:startDichte`); dort sind Knöpfe und Polster größer.
  for (const { name, breite, hoehe, dichte } of [
    { name: 'Fükw-Desktop', breite: 1440, hoehe: 900, dichte: 'kompakt' },
    { name: 'Tablet quer', breite: 1180, hoehe: 820, dichte: 'kompakt' },
    { name: 'Tablet quer', breite: 1180, hoehe: 820, dichte: 'komfortabel' },
  ] as const) {
    for (const rolle of ['admin', 'beobachter'] as const) {
      test(`${name} (${breite} px, ${dichte}) · ${rolle}: Personal ohne Tabellenüberlauf, Einteilung und Einsatzdauer im Bild`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1366, height: 768 });
        await anmelden(page, { startseite: false });
        const einsatzId = await seedeKraefte(page);
        if (rolle === 'beobachter') await wechsleZuRolle(page, 'beobachter', einsatzId);
        await page.addInitScript((d) => localStorage.setItem('lifeline-hub.dichte', d), dichte);
        // Die Einteilung im Bild wie auf der früheren Seite Personal (LLH-2543).
        await personenMitEinteilung(page);
        await page.setViewportSize({ width: breite, height: hoehe });
        await page.goto(`/einsaetze/${einsatzId}/personal`);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        const region = page.getByRole('region', { name: 'Personen im Einsatz', exact: true });
        // Inhaltsanker, nie `networkidle` (LFH-385): die Einheit steht aufgelöst in der Zeile.
        await expect(region.getByText(KRAFT)).toBeVisible();
        await expect(
          region.getByText('Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest', {
            exact: true,
          }),
        ).toBeVisible();
        // Die Marke „Einheitsführer“ steht am Einheitswert, auch ohne Schreibrecht.
        await expect(
          region.locator('tr.ant-table-row').filter({ hasText: KRAFT }).getByText('Einheitsführer'),
        ).toBeVisible();
        // Vorbedingung: der Rollenzweig steht, bevor gemessen wird.
        const einheitAngabe = region.getByRole('button', {
          name: `Einheit zu ${KRAFT_KURZ} eintragen`,
        });
        await expect(einheitAngabe).toHaveCount(rolle === 'admin' ? 1 : 0);
        // Keine Zeilenaktion (LLH-1060 D8).
        await expect(
          region.getByRole('button', { name: / entlassen$|^Zeitachse zu / }),
        ).toHaveCount(0);

        // Abschnitt, Träger, Ruhe und Bemerkung sind ausgeblendet (gemerkte Wahl, LLH-2543); dazu
        // weichen unter `xxl` die Einsatzfunktion und unter `xl` die Qualifikation.
        const ausgeblendet = breite >= 1200 ? 5 : 6;
        await expect(
          region.getByRole('button', {
            name: new RegExp(`^Spalten · ${ausgeblendet} ausgeblendet`),
          }),
        ).toBeVisible();
        const ueber = await tabellenUeberlauf(region);
        expect(ueber, 'Personaltabelle läuft nicht über').toBeLessThanOrEqual(1);
        for (const kopf of ['Einheit', 'Fahrzeug', 'Position', 'Im Einsatz']) {
          await expect(
            region.getByRole('columnheader', { name: kopf, exact: true }),
            `„${kopf}“ ohne Querscrollen`,
          ).toBeInViewport({ ratio: 1 });
        }
        let offen = ueber;
        if (rolle === 'admin') {
          // Die offene Einheitsangabe (Auswahl, „Speichern“, „Abbrechen“) schwebt an der Zelle
          // (LLH-1795, Popover außerhalb der Region) und lässt die Tabelle stehen.
          await einheitAngabe.click();
          const speichern = page.getByRole('button', {
            name: `Einheit zu ${KRAFT_KURZ} speichern`,
          });
          await expect(speichern).toBeVisible();
          offen = await tabellenUeberlauf(region);
          expect(offen, 'offene Einheitsangabe: Tabelle läuft nicht über').toBeLessThanOrEqual(1);
          await expect(speichern, '„Speichern“ ohne Querscrollen').toBeInViewport({ ratio: 1 });
        }
        test.info().annotations.push({
          type: 'messwert',
          description: `Personal @${breite} ${dichte} (${rolle}): ${ueber}px Tabellenüberlauf, offen ${offen}px`,
        });
      });
    }
  }

  /**
   * Kopf und Körper bündig (LLH-1788): die stehende Kopfzeile ist eine eigene Tabelle. Jeder
   * Spaltenkopf steht über seiner Spalte, Abweichung je Kante höchstens 1 px, in jeder Stufe.
   * Gemessen waren in der Personalliste 51 px in `komfortabel` („Position“ über dem Fahrzeug).
   *
   * Mutationsprobe: die Regel `table-layout: fixed` an `.ant-table-sticky-holder > table`
   * (`theme/sprache.css`) entfernen → `komfortabel` und `handschuh` werden rot.
   */
  for (const { breite, hoehe, dichte } of [
    { breite: 1440, hoehe: 900, dichte: 'kompakt' },
    { breite: 1024, hoehe: 768, dichte: 'komfortabel' },
    { breite: 1280, hoehe: 800, dichte: 'handschuh' },
  ] as const) {
    test(`${breite} px, ${dichte}: Spaltenköpfe von Personal und Fahrzeugen stehen über ihren Spalten`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1366, height: 768 });
      await anmelden(page, { startseite: false });
      const einsatzId = await seedeKraefte(page);
      await page.addInitScript((d) => localStorage.setItem('lifeline-hub.dichte', d), dichte);
      await page.setViewportSize({ width: breite, height: hoehe });
      for (const [pfad, region, anker] of [
        ['personal', 'Personen im Einsatz', KRAFT],
        ['fahrzeuge', 'Fahrzeuge im Einsatz', KRAFT_FAHRZEUG],
      ] as const) {
        await page.goto(`/einsaetze/${einsatzId}/${pfad}`);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        const flaeche = page.getByRole('region', { name: region, exact: true });
        await expect(flaeche.getByText(anker).first()).toBeVisible();
        const abweichung = await flaeche.evaluate((el) => {
          const koepfe = [
            ...el.querySelectorAll<HTMLElement>('.ant-table-sticky-holder thead th'),
          ].filter((th) => !th.classList.contains('ant-table-cell-scrollbar'));
          // Die erste Datenzeile; vor ihr steht rc-tables Messzeile.
          const zeile = el.querySelector<HTMLElement>('.ant-table-tbody tr.ant-table-row');
          const zellen = zeile ? [...zeile.querySelectorAll<HTMLElement>(':scope > td')] : [];
          if (koepfe.length === 0 || koepfe.length !== zellen.length) {
            return { max: Infinity, wo: `${koepfe.length} Köpfe, ${zellen.length} Zellen` };
          }
          let max = 0;
          let wo = '';
          koepfe.forEach((th, i) => {
            const a = th.getBoundingClientRect();
            const b = zellen[i].getBoundingClientRect();
            const d = Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right));
            if (d > max) {
              max = d;
              wo = (th.textContent ?? '').trim();
            }
          });
          return { max, wo };
        });
        expect(
          abweichung.max,
          `${pfad}: Kopf „${abweichung.wo}“ gegen seine Spalte`,
        ).toBeLessThanOrEqual(1);
      }
    });
  }

  for (const rolle of ['admin', 'beobachter'] as const) {
    test(`Fükw-Desktop (1440 px) · ${rolle}: Kennung, Marke und Einteilung ohne eigene Zeile für Auslöser`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1366, height: 768 });
      await anmelden(page, { startseite: false });
      const einsatzId = await seedeKraefte(page);
      if (rolle === 'beobachter') await wechsleZuRolle(page, 'beobachter', einsatzId);
      await page.setViewportSize({ width: 1440, height: 900 });
      const messwerte: string[] = [];

      // ── Personal: Name mit Marke „ad-hoc“ und, mit Schreibrecht, die Auslöser der Einteilung in
      //    EINER Zeile — „Fahrzeug eintragen“ ist die längste Aufforderung (LLH-1060 D7).
      await personenMitEinteilung(page);
      await page.goto(`/einsaetze/${einsatzId}/personal`);
      const personal = page.getByRole('region', { name: 'Personen im Einsatz', exact: true });
      const pZeile = personal.locator('tr.ant-table-row').filter({ hasText: KRAFT_KURZ });
      await expect(pZeile).toHaveCount(1);
      const pName = pZeile.getByRole('link', { name: KRAFT_KURZ });
      const marke = pZeile.getByText('ad-hoc', { exact: true });
      const ausloeserP = ['Einheit', 'Fahrzeug', 'Position'].map((a) =>
        pZeile.getByRole('button', { name: `${a} zu ${KRAFT_KURZ} eintragen` }),
      );
      for (const a of ausloeserP) await expect(a).toHaveCount(rolle === 'admin' ? 1 : 0);
      const [zp, np, mp] = await Promise.all([
        pZeile.boundingBox(),
        pName.boundingBox(),
        marke.boundingBox(),
      ]);
      messwerte.push(`personal: Zeile ${zp!.height}px`);
      expect(zp!.height, 'personal: Zeilenhöhe').toBeLessThanOrEqual(48);
      const mitte = (k: { y: number; height: number }) => k.y + k.height / 2;
      expect(
        Math.abs(mitte(mp!) - mitte(np!)),
        'personal: Marke und Kennung in einer Zeile',
      ).toBeLessThanOrEqual(4);
      if (rolle === 'admin') {
        for (const a of ausloeserP) {
          const k = (await a.boundingBox())!;
          expect(
            Math.abs(mitte(k) - mitte(np!)),
            'personal: Auslöser der Einteilung in derselben Zeile',
          ).toBeLessThanOrEqual(4);
          // Die Aufforderung bricht nicht um: eine Textzeile hoch, nicht zwei.
          expect(k.height, 'personal: Aufforderung einzeilig').toBeLessThanOrEqual(np!.height + 4);
        }
      }

      // ── Fahrzeuge: der Aufklapp-Auslöser „Details“ neben dem Funkrufnamen (LLH-1255). Seit die
      //    Rail 90 px breit ist (LLH-2279), fehlen dem Funkrufnamen bei 1440 px 26 px für Name,
      //    „ad-hoc“ und „Details“ in einer Zeile. „ad-hoc“ darf unter den Namen rutschen
      //    (Entscheidung Ruben, 03.12.2026); „Details“ bleibt neben der Kennung, der Name selbst
      //    bricht nicht um. Gemessen 62 px, zwei Textzeilen wie neben dem Typ (LLH-1790).
      await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
      const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });
      const zeile = region.locator('tr.ant-table-row').filter({ hasText: KRAFT_FAHRZEUG });
      await expect(zeile).toHaveCount(1);
      const ausloeser = zeile.getByRole('button', { name: /^Details zu / });
      await expect(ausloeser).toHaveCount(1);
      const name = zeile.getByText(KRAFT_FAHRZEUG, { exact: true }).first();
      const [z, a, n] = await Promise.all([
        zeile.boundingBox(),
        ausloeser.boundingBox(),
        name.boundingBox(),
      ]);
      messwerte.push(`fahrzeuge: Zeile ${z!.height}px`);
      expect(z!.height, 'fahrzeuge: Zeilenhöhe, höchstens zwei Textzeilen').toBeLessThanOrEqual(64);
      expect(n!.height, 'fahrzeuge: Funkrufname einzeilig').toBeLessThanOrEqual(24);
      // Neben der Kennung, nicht in einer eigenen Zeile darunter: Der Auslöser beginnt, bevor die
      // Namenszeile endet, und steht rechts von ihr.
      expect(a!.y, 'fahrzeuge: Auslöser neben der Kennung, nicht darunter').toBeLessThan(
        n!.y + n!.height,
      );
      expect(a!.x, 'fahrzeuge: Auslöser rechts der Kennung').toBeGreaterThan(n!.x + n!.width);
      // Bedienbar per Tastatur: Enter klappt auf.
      await ausloeser.focus();
      await page.keyboard.press('Enter');
      await expect(ausloeser).toHaveAttribute('aria-expanded', 'true');
      test.info().annotations.push({ type: 'messwert', description: messwerte.join(' · ') });
    });
  }
});

/*
 * TABELLEN AM FÜHRUNGSARBEITSPLATZ (LFH-1149): Fahrzeuge mit Besatzung, Dokumente und die
 * Aufbewahrung laufen bei 1440 × 900 nicht über, und die Aktionen stehen ohne Querscrollen im
 * Bild. Gemessen wie oben an der Bildlauffläche der Tabelle. Träger der Spaltenbreiten ist die
 * Regel „Fließende Spalte“ (`frontend/AGENTS.md`).
 *
 * NICHT-PRIVILEGIERT (LFH-435): ohne Schreibrecht fehlt die Aktionsspalte — Vorbedingung vor der
 * Messung —, die Messung greift trotzdem. Die Aufbewahrung sieht nur der System-Admin.
 */
const FUEKW_TABELLE = { width: 1440, height: 900 } as const;
/** Stammfahrzeug: der Funkrufname ist je Lauf eindeutig, mit kurzem Zusatz. */
// Mit Suffix 25 Zeichen: so viel trägt die Funkrufnamen-Spalte bei 1440 neben der 90-px-Rail in
// einer Zeile (`FahrzeugePage.tsx`, „Gemessen gegen 1440“).
const FAHRZEUG_SOLL = 'Florian Muster 46/12';
const DOKUMENT_FOTO = 'Mühlbach an der Brücke';
const DOKUMENT_PLAN = 'Lageplan Ortsteil Nord';

async function neuerEinsatz(page: Page, bezeichnung: string): Promise<number> {
  const neu = await page.request.post('/api/incidents', { data: { bezeichnung } });
  expect(neu.ok(), `Seeding Einsatz: ${neu.status()}`).toBeTruthy();
  return ((await neu.json()) as { id: number }).id;
}

async function seedeJson(
  page: Page,
  methode: 'post' | 'put',
  pfad: string,
  data?: unknown,
): Promise<{ id: number }> {
  const antwort = await page.request[methode](pfad, data === undefined ? undefined : { data });
  expect(antwort.ok(), `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  const text = await antwort.text();
  return (text ? JSON.parse(text) : {}) as { id: number };
}

/** Ein Stammfahrzeug mit Soll-Stärke und drei Kräften: die Besatzungszelle zeigt Ist UND Soll. */
async function seedeFahrzeugMitBesatzung(page: Page): Promise<string> {
  const einsatzId = await neuerEinsatz(page, `E2E Fükw-Fahrzeuge ${Date.now()}`);
  const stamm = await seedeJson(page, 'post', '/api/vehicles', {
    funkrufname: `${FAHRZEUG_SOLL}-${Math.random().toString(36).slice(2, 6)}`,
    fahrzeugtyp: 'HLF 20',
    traegerorganisation: 'Freiwillige Feuerwehr Musterstadt-Nordwest',
    kennzeichen: 'MU-NW 4711',
    staerke_fuehrer: 0,
    staerke_unterfuehrer: 1,
    staerke_mannschaft: 8,
  });
  const ef = await seedeJson(page, 'post', `/api/incidents/${einsatzId}/vehicles`, {
    fahrzeug_id: stamm.id,
  });
  for (const name of ['Kirchgassner-Wohlfahrt, Maximiliane', 'Meyer, Jan', 'Probe, Anna']) {
    const kraft = await seedeJson(page, 'post', `/api/incidents/${einsatzId}/personnel`, {
      adhoc: { name },
    });
    await seedeJson(page, 'put', `/api/incidents/${einsatzId}/vehicles/${ef.id}/crew/${kraft.id}`);
  }
  return String(einsatzId);
}

/**
 * Der Bestand der Doku-Bilder (`e2e/doku-bilder/dokumente.bilder.ts`): ein Foto mit Vorschau und
 * „Original (mit Standort)“, ein Befehl mit langem Dateinamen, ein Plan mit Abschnittsbezug.
 */
async function seedeDokumente(page: Page): Promise<string> {
  const einsatzId = await neuerEinsatz(page, `E2E Fükw-Dokumente ${Date.now()}`);
  const abschnitt = await seedeJson(page, 'post', `/api/incidents/${einsatzId}/sectors`, {
    name: 'Sanitätsdienst',
  });
  for (const [titel, kategorie, dateiname, mimeType, buffer, bezug] of [
    [DOKUMENT_FOTO, 'foto', `${DOKUMENT_FOTO}.jpg`, 'image/jpeg', FOTO_JPEG, false],
    [
      DOKUMENT_PLAN,
      'lagekarte_plan',
      `${DOKUMENT_PLAN}.pdf`,
      'application/pdf',
      Buffer.from('%PDF-1.4 e2e'),
      true,
    ],
    [
      'Einsatzbefehl Deichverteidigung',
      'befehl',
      'Einsatzbefehl Deichverteidigung.pdf',
      'application/pdf',
      Buffer.from('%PDF-1.4 e2e'),
      false,
    ],
  ] as const) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/documents`, {
      multipart: {
        datei: { name: dateiname, mimeType, buffer },
        titel,
        kategorie,
        ...(bezug ? { bezug_typ: 'abschnitt', bezug_id: String(abschnitt.id) } : {}),
      },
    });
    expect(
      antwort.ok(),
      `Seeding ${titel}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
  }
  return String(einsatzId);
}

test.describe('Gate 1 · Tabellen am Führungsarbeitsplatz (LFH-1149)', () => {
  test.describe.configure({ mode: 'parallel' });

  for (const rolle of ['admin', 'beobachter'] as const) {
    test(`Fükw (1440 px) · ${rolle}: Fahrzeuge mit Besatzung ohne Tabellenüberlauf`, async ({
      page,
    }) => {
      await anmelden(page, { startseite: false });
      const einsatzId = await seedeFahrzeugMitBesatzung(page);
      if (rolle === 'beobachter') await wechsleZuRolle(page, 'beobachter', einsatzId);
      await page.setViewportSize(FUEKW_TABELLE);
      await page.goto(`/einsaetze/${einsatzId}/fahrzeuge?ansicht=liste`);
      const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });
      const zeile = region.locator('tr.ant-table-row').filter({ hasText: FAHRZEUG_SOLL });
      // Inhaltsanker: Ist UND Soll stehen in der Besatzungszelle.
      await expect(zeile.getByText(/Ist .* · Soll /)).toBeVisible();
      // Der Funkrufname trägt ein Zufallssuffix. Die Aktionsspalte trägt nur den Menüauslöser
      // „Weitere Aktionen zu <Funkrufname>“; „Entlassen“ ist sein erster Eintrag (LLH-1073,
      // Entscheidung 14.10.2026).
      const menue = zeile.getByRole('button', { name: /^Weitere Aktionen zu / });
      // Vorbedingung: der Rollenzweig steht, bevor gemessen wird.
      await expect(menue).toHaveCount(rolle === 'admin' ? 1 : 0);

      const ueber = await tabellenUeberlauf(region);
      test.info().annotations.push({
        type: 'messwert',
        description: `Fahrzeuge @1440 (${rolle}): ${ueber}px Tabellenüberlauf`,
      });
      expect(ueber, 'Fahrzeugtabelle läuft nicht über').toBeLessThanOrEqual(1);
      const besatzung = zeile.locator('[data-lfh="besatzung-urteil"]');
      await expect(besatzung, 'Besatzung ohne Querscrollen').toBeInViewport({ ratio: 1 });
      // Urteil, Ist und Soll in EINER Zeile. Unter dem Funkrufnamen steht unter `xxl` der Typ
      // (LLH-1790, Spec `fahrzeug-bearbeitung`, „Typ eines Fahrzeugs in der Liste“): zwei
      // Textzeilen in der Kennung, gemessen 56 px; mehr hieße, Ist und Soll brächen um.
      expect(
        (await zeile.boundingBox())!.height,
        'Zeilenhöhe mit Ist und Soll',
      ).toBeLessThanOrEqual(60);
      if (rolle === 'admin') {
        await expect(menue, 'Menüauslöser ohne Querscrollen').toBeInViewport({ ratio: 1 });
        // Geklickt, nicht nur sichtbar (`e2e/AGENTS.md`): Entlassen fragt nicht nach, der
        // Rückgängig-Toast steht (LLH-1079 Teil II). `exact`: der Block „Entlassen“ trägt
        // daneben „Rückgängig: <Funkrufname>“ (LLH-2325).
        await menue.click();
        await page.getByRole('menuitem', { name: 'Entlassen', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Rückgängig', exact: true })).toBeVisible();
      }
    });

    test(`Fükw (1440 px) · ${rolle}: Dokumente ohne Tabellenüberlauf`, async ({ page }) => {
      await anmelden(page, { startseite: false });
      const einsatzId = await seedeDokumente(page);
      if (rolle === 'beobachter') await wechsleZuRolle(page, 'beobachter', einsatzId);
      await page.setViewportSize(FUEKW_TABELLE);
      await page.goto(`/einsaetze/${einsatzId}/dokumente`);
      const region = page.getByRole('region', { name: 'Dokumente', exact: true });
      await expect(region.getByText(DOKUMENT_PLAN, { exact: true })).toBeVisible();
      const entfernen = region.getByRole('button', { name: `Dokument ${DOKUMENT_FOTO} entfernen` });
      await expect(entfernen).toHaveCount(rolle === 'admin' ? 1 : 0);
      if (rolle === 'admin') {
        await expect(region.getByText('Original (mit Standort)')).toBeVisible();
      }

      const ueber = await tabellenUeberlauf(region);
      test.info().annotations.push({
        type: 'messwert',
        description: `Dokumente @1440 (${rolle}): ${ueber}px Tabellenüberlauf`,
      });
      expect(ueber, 'Dokumententabelle läuft nicht über').toBeLessThanOrEqual(1);
      if (rolle === 'admin') {
        await expect(entfernen, 'Papierkorb ohne Querscrollen').toBeInViewport({ ratio: 1 });
        await entfernen.click();
        await expect(page.getByText('Dokument entfernen?')).toBeVisible();
      }
    });
  }

  /**
   * Kein Umbruch mitten im Wort (Entscheidung 14.10.2026, LLH-1073): ein Einheitsname bricht nur
   * an Wortgrenzen oder an einer Silbengrenze (deutsche Silbentrennung, `hyphens: auto`). Gemessen
   * über eine Range je Wort: ein Rechteck heißt ungetrennt; bei zwei liegt die Trennstelle auf
   * einer der Silbengrenzen. Beide Namen passen nicht neben dem Stift in die 150 px der Spalte:
   * ein Umbruch überall (`overflow-wrap: anywhere`) zerreißt sie („Betreuungsgru|ppe“), mit der
   * Wortgrenzen-Regel verbreitert das Wort die Spalte.
   */
  for (const breite of [1440, 1366] as const) {
    test(`Fükw (${breite} px): Einheitsnamen brechen nicht mitten im Wort`, async ({ page }) => {
      await anmelden(page, { startseite: false });
      const einsatzId = await neuerEinsatz(page, `E2E Fükw-Einheit ${Date.now()}`);
      const silben: Record<string, number[]> = {
        Betreuungsgruppe: [2, 6, 10, 14],
        Verpflegungsgruppe: [3, 7, 12, 16],
      };
      for (const [i, name] of Object.keys(silben).entries()) {
        const einheit = await seedeJson(page, 'post', `/api/incidents/${einsatzId}/units`, {
          name,
        });
        const ef = await seedeJson(page, 'post', `/api/incidents/${einsatzId}/vehicles`, {
          adhoc: { funkrufname: `Musterstadt 83-${i + 1}` },
        });
        await seedeJson(
          page,
          'put',
          `/api/incidents/${einsatzId}/units/${einheit.id}/vehicles/${ef.id}`,
        );
      }
      await page.setViewportSize({ width: breite, height: 900 });
      await page.goto(`/einsaetze/${einsatzId}/fahrzeuge?ansicht=liste`);
      await expect(page.locator('html')).toHaveAttribute('data-dichte', 'kompakt');
      const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });
      for (const [name, grenzen] of Object.entries(silben)) {
        // Der Name ist der Rückverweis neben dem Stift (LLH-2275), nicht mehr der Knopf.
        const knopf = region.getByRole('link', { name, exact: true });
        await expect(knopf).toHaveCount(1);
        const trennung = await knopf.evaluate((el, wort) => {
          const text = Array.from(el.querySelectorAll('span'))
            .flatMap((s) => Array.from(s.childNodes))
            .find((n) => n.nodeType === Node.TEXT_NODE && n.textContent === wort)!;
          const zeilen = (bis: number) => {
            const r = document.createRange();
            r.setStart(text, 0);
            r.setEnd(text, bis);
            return new Set(Array.from(r.getClientRects()).map((q) => Math.round(q.top))).size;
          };
          if (zeilen(wort.length) === 1) return null;
          // Erste Stelle, ab der das Wort auf zwei Zeilen steht.
          for (let k = 1; k <= wort.length; k++) if (zeilen(k) > 1) return k - 1;
          return -1;
        }, name);
        test.info().annotations.push({
          type: 'messwert',
          description: `Einheit „${name}“ @${breite}: ${trennung == null ? 'ungetrennt' : `getrennt nach ${trennung} Zeichen`}`,
        });
        if (trennung != null) {
          expect(grenzen, `„${name}“ nur an einer Silbengrenze getrennt`).toContain(trennung);
        }
      }
      // Ein ungetrenntes langes Wort darf die Tabelle nicht verbreitern.
      expect(
        await tabellenUeberlauf(region),
        'Fahrzeugtabelle läuft nicht über',
      ).toBeLessThanOrEqual(1);
    });
  }

  test('Fükw (1440 px) · admin: Aufbewahrung ohne Tabellenüberlauf', async ({ page }) => {
    await anmelden(page, { startseite: false });
    // Einer mit laufender Frist (Datum in „Frist“), einer ohne.
    for (const [bezeichnung, mitFrist] of [
      [`E2E Brandsicherheitswache Stadtfest ${Date.now()}`, true],
      [`E2E Sanitätsdienst Stadtlauf ${Date.now()}`, false],
    ] as const) {
      const id = await neuerEinsatz(page, bezeichnung);
      await seedeJson(page, 'post', `/api/incidents/${id}/close`);
      if (mitFrist) {
        await seedeJson(page, 'put', `/api/incidents/${id}/retention-period`, {
          retention_bis: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString(),
          bestaetigt: true,
        });
      }
    }
    await page.setViewportSize(FUEKW_TABELLE);
    await page.goto('/admin/aufbewahrung');
    const region = page.getByRole('region', { name: 'Aufbewahrung', exact: true });
    await expect(region.getByText(/E2E Sanitätsdienst Stadtlauf/).first()).toBeVisible();
    // Vorbedingung: unter `xxl` weichen die drei Zustandsdaten in den Spaltenschalter; nach Breite
    // verborgen ist Vorgabe, der Schalter heißt ohne Zähler „Spalten“ (LLH-1790).
    await expect(region.getByRole('columnheader')).not.toHaveCount(0);
    await expect(region.getByRole('button', { name: /^Spalten — / })).toBeVisible();

    const ueber = await tabellenUeberlauf(region);
    test.info().annotations.push({
      type: 'messwert',
      description: `Aufbewahrung @1440: ${ueber}px Tabellenüberlauf`,
    });
    expect(ueber, 'Aufbewahrungstabelle läuft nicht über').toBeLessThanOrEqual(1);
  });
});

/*
 * FAHRZEUG ALS EIGENE EINHEIT, PERSONAL DER EINHEIT ÜBERNEHMEN (LLH-1073 Teil II): beide Dialoge
 * öffnen nur Schreibende, deshalb misst die Achse Admin und Führungspersonal (`e2e/AGENTS.md`,
 * LFH-435), je Prüfbreite. Lange Funkrufnamen, Personennamen und Funktionen; weder Seite noch
 * Dialogkörper laufen quer, der Absendeknopf wird geklickt (LFH-355).
 */
const EIGENE_EINHEIT_FAHRZEUG = 'Florian Musterstadt-Nordwest Wasserschaden 46/11-1';
const UEBERNAHME_FAHRZEUG = 'Florian Musterstadt-Nordwest Wasserschaden 46/11-2';

async function seedEigeneEinheit(page: Page): Promise<string> {
  const neu = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Eigene Einheit ${Date.now()}` },
  });
  expect(neu.ok(), `Seeding Einsatz: ${neu.status()}`).toBeTruthy();
  const einsatzId = ((await neu.json()) as { id: number }).id;
  const post = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const put = async (pfad: string) => {
    const antwort = await page.request.put(`/api/incidents/${einsatzId}/${pfad}`);
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
  };
  await post('sectors', {
    name: 'Deichverteidigung Nordwestring zwischen Kilometer 4,7 und 6,2',
  });
  const ohneEinheit = await post('vehicles', { adhoc: { funkrufname: EIGENE_EINHEIT_FAHRZEUG } });
  const mitEinheit = await post('vehicles', { adhoc: { funkrufname: UEBERNAHME_FAHRZEUG } });
  const einheit = await post('units', {
    name: 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest',
  });
  await put(`units/${einheit}/vehicles/${mitEinheit}`);
  for (const name of [
    'Kirchgassner-Wohlfahrt, Maximiliane',
    'Oberhauser-Brandstätter, Friedemann',
  ]) {
    const kraft = await post('personnel', { adhoc: { name } });
    await put(`vehicles/${ohneEinheit}/crew/${kraft}`);
  }
  for (const name of ['Wohlgemuth-Kirchhoff, Annemarie', 'Brandstätter-Oberhauser, Konstantin']) {
    const kraft = await post('personnel', {
      adhoc: {
        name,
        funktion: 'Abschnittsleitung Technische Hilfeleistung',
        staerke_position: 'unterfuehrer',
      },
    });
    await put(`units/${einheit}/personnel/${kraft}`);
  }
  return String(einsatzId);
}

/** Querlauf im Körper des offenen Dialogs in px (0 = passt). */
async function dialogUeberlauf(dialog: Locator): Promise<number> {
  return dialog.evaluate((el) => {
    const koerper = el.querySelector<HTMLElement>('.ant-modal-body') ?? (el as HTMLElement);
    return koerper.scrollWidth - koerper.clientWidth;
  });
}

test.describe('Gate 1 · Fahrzeug als eigene Einheit (LLH-1073)', () => {
  test.describe.configure({ mode: 'parallel' });

  for (const pruefbreite of PRUEFBREITEN) {
    for (const rolle of ['admin', 'fuehrungspersonal'] as const) {
      test(`${pruefbreite.name} (${pruefbreite.breite} px) · ${rolle}: beide Dialoge ohne Querlauf`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1366, height: 768 });
        await anmelden(page);
        const einsatzId = await seedEigeneEinheit(page);
        if (rolle === 'fuehrungspersonal') await wechsleZuRolle(page, rolle, einsatzId);
        await page.setViewportSize({ width: pruefbreite.breite, height: pruefbreite.hoehe });
        const messwerte: string[] = [];
        const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });

        // Dialog 1: Als eigene Einheit führen.
        await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
        await expect(region.getByText(EIGENE_EINHEIT_FAHRZEUG, { exact: true })).toBeVisible();
        await region
          .getByRole('button', { name: `Weitere Aktionen zu ${EIGENE_EINHEIT_FAHRZEUG}` })
          .click();
        await page.getByRole('menuitem', { name: 'Als eigene Einheit führen …' }).click();
        const eigene = page.getByRole('dialog');
        // Vorbedingung: der Dialog steht mit allen drei Feldern und der mitkommenden Besatzung.
        await expect(eigene.getByRole('combobox', { name: 'Abschnitt' })).toBeVisible();
        await expect(eigene.getByText(/^Besatzung: Kirchgassner-Wohlfahrt/)).toBeVisible();
        {
          const seite = await ueberlauf(page);
          const koerper = await dialogUeberlauf(eigene);
          messwerte.push(`eigene Einheit: Seite ${seite.ueber}px, Dialog ${koerper}px`);
          expect(
            seite.ueber,
            `Seite läuft quer:\n${seite.schuldige.join('\n')}`,
          ).toBeLessThanOrEqual(1);
          expect(koerper, 'Dialogkörper läuft quer').toBeLessThanOrEqual(1);
        }
        await eigene.getByRole('button', { name: 'Einheit bilden' }).click();
        await expect(page.getByText(`Einheit «${EIGENE_EINHEIT_FAHRZEUG}» gebildet`)).toBeVisible();
        await expect(eigene).toBeHidden();

        // Dialog 2: Personal der Einheit übernehmen.
        await region.getByRole('button', { name: `Details zu ${UEBERNAHME_FAHRZEUG}` }).click();
        await page.getByRole('button', { name: 'Personal der Einheit übernehmen' }).click();
        const uebernahme = page.getByRole('dialog');
        await expect(uebernahme.getByRole('checkbox')).toHaveCount(2);
        {
          const seite = await ueberlauf(page);
          const koerper = await dialogUeberlauf(uebernahme);
          messwerte.push(`übernehmen: Seite ${seite.ueber}px, Dialog ${koerper}px`);
          expect(
            seite.ueber,
            `Seite läuft quer:\n${seite.schuldige.join('\n')}`,
          ).toBeLessThanOrEqual(1);
          expect(koerper, 'Dialogkörper läuft quer').toBeLessThanOrEqual(1);
        }
        await uebernahme.getByRole('button', { name: 'Übernehmen' }).click();
        await expect(
          page.getByText('2 Kräfte als Besatzung zugeordnet', { exact: true }),
        ).toBeVisible();
        test.info().annotations.push({ type: 'messwert', description: messwerte.join(' · ') });
      });
    }
  }
});

/*
 * LANGER STATUSNAME (LLH-2465): Ein Fahrzeug auf „S0 · Priorisierter Sprechwunsch“ verbreitert die
 * Statusspalte nicht mehr. Der Statusknopf bricht ab der Breite des längsten Standardstatus im
 * Knopf um (`STATUSKNOPF_INHALT_EM`, `instrument/StatusKnopf.tsx`), und die Aktionsspalte hält
 * ihre Breite im Körper (`Datensicht`, `amEnde`). Vorher wuchs die Statusspalte von 224 auf
 * 272 px: Bei 1280 px drückte der Browser die Aktionsspalte auf 87 px, ihr Kopf brach zu
 * „AKTIONE / N“; bei 1440 px rutschte die Marke unter den Funkrufnamen, die Zeile wurde 80 px hoch.
 *
 * Mutationsprobe: `maxWidth` in `StatusKnopf` entfernen → die Statusspalte wächst um 48 px, alle
 * drei Fälle rot. Die Mindestbreite der Aktionsspalte allein hielt in den Demo-Daten (acht
 * Fahrzeuge, Einheiten) den Kopf bei 1280 px auf 90 px, auch ohne die Grenze am Knopf; mit diesem
 * kleineren Bestand reicht der Platz auch ohne sie.
 */
const LANGER_STATUS = 'Priorisierter Sprechwunsch';

/** Zeilen des Kopftexts: verschiedene Oberkanten der Textrechtecke (wie `aktionen-kopf.spec.ts`). */
async function kopfZeilen(region: Locator, kopf: string): Promise<number> {
  return region.evaluate((el, name) => {
    const th = [...el.querySelectorAll('thead th')].find(
      (t) => (t.textContent ?? '').trim().toLowerCase() === name.toLowerCase(),
    );
    if (!th) return -1;
    const bereich = document.createRange();
    bereich.selectNodeContents(th);
    return new Set([...bereich.getClientRects()].map((r) => Math.round(r.top))).size;
  }, kopf);
}

/** Setzt alle Fahrzeuge des Einsatzes auf den Status mit diesem Namen. */
async function alleFahrzeugeAuf(page: Page, einsatzId: string, name: string): Promise<void> {
  const statuse = (await (await page.request.get('/api/vehicle-statuses')).json()) as {
    id: number;
    label: string;
  }[];
  const ziel = statuse.find((s) => s.label.includes(name));
  expect(ziel, `Status „${name}“ im Katalog`).toBeTruthy();
  const fahrzeuge = (await (
    await page.request.get(`/api/incidents/${einsatzId}/vehicles`)
  ).json()) as { id: number }[];
  for (const ef of fahrzeuge) {
    const r = await page.request.patch(`/api/incidents/${einsatzId}/vehicles/${ef.id}`, {
      data: { status_id: ziel!.id },
    });
    expect(r.ok(), `Status setzen: ${r.status()} ${await r.text()}`).toBeTruthy();
  }
}

test.describe('Gate 1 · Langer Statusname (LLH-2465)', () => {
  test.describe.configure({ mode: 'parallel' });

  for (const { breite, hoehe, dichte } of [
    { breite: 1280, hoehe: 800, dichte: 'kompakt' },
    { breite: 1280, hoehe: 800, dichte: 'komfortabel' },
    { breite: 1440, hoehe: 900, dichte: 'kompakt' },
  ] as const) {
    test(`${breite} px, ${dichte}: „Aktionen“ einzeilig, die Statusspalte wächst nicht über den längsten Standardstatus`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1366, height: 768 });
      await anmelden(page, { startseite: false });
      const einsatzId = await seedeKraefte(page);
      await page.addInitScript((d) => localStorage.setItem('lifeline-hub.dichte', d), dichte);
      await page.setViewportSize({ width: breite, height: hoehe });
      const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });
      const zeile = region.locator('tr.ant-table-row').filter({ hasText: KRAFT_FAHRZEUG });
      const knopf = zeile.locator('[data-lfh="status-knopf"]');

      /** Misst die Liste mit allen Fahrzeugen auf dem Status dieses Namens. */
      const miss = async (status: string) => {
        await alleFahrzeugeAuf(page, einsatzId, status);
        await page.goto(`/einsaetze/${einsatzId}/fahrzeuge?ansicht=liste`);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        // Vorbedingung: der Name steht im Knopf.
        await expect(knopf).toContainText(status);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const spalte = await region.evaluate((el) => {
          const th = [...el.querySelectorAll<HTMLElement>('thead th')].find(
            (t) => (t.textContent ?? '').trim().toLowerCase() === 'status',
          );
          return th?.getBoundingClientRect().width ?? -1;
        });
        return {
          spalte,
          zeile: (await zeile.boundingBox())!.height,
          kopf: await kopfZeilen(region, 'Aktionen'),
          ueber: await tabellenUeberlauf(region),
        };
      };
      // Bezug: der längste Standardstatus, einzeilig im Knopf.
      const standard = await miss('Gebunden (Transport)');
      const lang = await miss(LANGER_STATUS);
      test.info().annotations.push({
        type: 'messwert',
        description: `${breite}/${dichte}: Statusspalte ${standard.spalte.toFixed(0)} → ${lang.spalte.toFixed(0)} px, Zeile ${standard.zeile.toFixed(0)} → ${lang.zeile.toFixed(0)} px, Kopf „Aktionen“ ${lang.kopf} Zeile(n)`,
      });
      expect(lang.kopf, 'Kopf „Aktionen“ in einer Zeile').toBe(1);
      expect(lang.ueber, 'Fahrzeugtabelle läuft nicht über').toBeLessThanOrEqual(1);
      // Die Grenze lässt dem längsten Standardstatus rund 4 px Luft (`STATUSKNOPF_INHALT_EM`), damit
      // er auch im Schriftsatz der CI einzeilig bleibt; ohne Grenze wuchs die Spalte um 48 px.
      expect(
        lang.spalte,
        'Statusspalte nicht breiter als mit dem längsten Standardstatus',
      ).toBeLessThanOrEqual(standard.spalte + 8);
      // Der Knopf bricht um; die Zeile wächst dadurch nicht, die übrigen Zellen sind höher.
      expect(
        lang.zeile,
        'Zeile nicht höher als mit dem längsten Standardstatus',
      ).toBeLessThanOrEqual(standard.zeile + 1);
    });
  }
});
