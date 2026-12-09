import { expect, test, type Locator, type Page } from '@playwright/test';
import { wechsleZuRolle } from './rollen-kern';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';
import { personenMitEinteilung } from './personen-kern';
import { NUR_BETREIBER } from '../src/einsatz/rollenVokabular';

/**
 * Trefflächen-Nachweis am Führungs-Tablet: Modulzeilen im INLINE-Rahmen, Kategorie-Ziele der
 * IconRail und die Aktionsknöpfe einer Bestätigungsblase (eine Route), dazu der Kippschalter
 * (`Switch`) auf einer eigenen Route.
 *
 * `hasTouch` ist eine Kontext-Option und geht nur über `test.use`, deshalb eine eigene Datei
 * (in `dichte.spec.ts` kippte es dessen Vorgabe-Test). `setViewportSize` allein liefert kein
 * Touch: erst mit `hasTouch` meldet die Seite `(pointer: coarse)`, und `zeigerIstGrob()`
 * belegt die Stufe ohne gespeicherte Wahl auf `komfortabel` vor. Die `data-dichte`-Wache
 * steht deshalb vorn: sie trennt „Knopf zu klein" von „Stufe nicht angekommen".
 *
 * SCHWELLE IST DIE STAFFEL (48 bzw. 72), nicht die 44 aus WCAG 2.5.5 — ein Test auf 44 ließe
 * eine Regression auf 44–47 px durch. Der Handschuh-Durchgang belegt, dass die Zeile der
 * STUFE folgt und kein festes `minHeight: 48` trägt.
 *
 * DER NAVIGATIONSRAHMEN FOLGT DER STAFFEL AUF BEIDEN ACHSEN (LFH-384). Die vier Stellen, die
 * bis dahin ausgenommen waren — IconRail, Hamburger, Drawer-Schließer, Akkordeon-Kopf —
 * rechnen `Math.max(48, controlHeight)`; die Rail-Spalte wächst in `handschuh` auf 73 px
 * (72 Ziel + Haarlinie), statt ihre Breite als Dauerausnahme zu behalten (Entscheidung vom
 * 29.09.2026, Nachtrag Z2 in `docs/superpowers/specs/2026-07-28-rahmen-pruefliste.md`).
 * Rail und Modul-Panel misst der Durchgang am Tablet QUER (1024, inline-Rahmen), Hamburger,
 * Akkordeon und Schließer der Durchgang HOCHKANT (768, unter antds `lg` — der Drawer-Zweig).
 *
 * DIE BREITE der Blasenknöpfe trägt einen Boden am Kontext (`antdKnopf()`, `minWidth` =
 * kleine Steuerhöhe). Eine bloße Breitenmessung pinnte den Wortlaut — mit langem `okText`
 * wäre der Knopf auch ohne Boden breit genug. Geprüft werden deshalb die URSACHE (berechnetes
 * `minWidth` ist genau die Stufe; `transform` ändert keinen berechneten Stil) und die WIRKUNG
 * (gemessene Breite).
 */
test.use({ hasTouch: true });

/** Führungs-Tablet nach A1: 1024 × 768, über antds `lg` (992) — der inline-Rahmen steht. */
const TABLET = { width: 1024, height: 768 };

/** Dasselbe Tablet hochkant: 768 liegt unter antds `lg`, der Rahmen wird zum Drawer. */
const TABLET_HOCHKANT = { width: 768, height: 1024 };

/**
 * Subpixel-Spielraum für JEDEN Maßvergleich: `boundingBox()` liefert Fließkomma
 * (`47.99999809` gegen 48), und ein zufällig rotes Gate wird abgeschaltet statt befolgt.
 */
const SUBPIXEL = 0.5;

/** Gate 3: die Dichte-Staffel. Handgeschriebene Literale — aus dem Token zurückgelesen
 *  prüfte die Zusicherung sich selbst. */
const STAFFEL = [
  { dichte: 'komfortabel', soll: 48 },
  { dichte: 'handschuh', soll: 72 },
] as const;

const DICHTE_SCHLUESSEL = 'lifeline-hub.dichte';
const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const EINHEIT = 'Technischer Zug Musterstadt-Nordwest 46';

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

/**
 * Eine Einheit trägt die Bestätigungsblase: Personal, Fahrzeug und Material entlassen seit
 * LLH-1079 ohne Rückfrage (Rückgängig-Toast); „Einheit auflösen" im letzten Paneel der
 * Einheit-Ansicht (LLH-1036) fragt per `Popconfirm` nach. Seeding per `page.request`: die Session ist Cookie-basiert und der Jar wird
 * geteilt. Liefert den Pfad der Detailseite.
 */
async function seedeEinheit(page: Page, einsatzId: string): Promise<string> {
  const antwort = await page.request.post(`/api/incidents/${einsatzId}/units`, {
    data: { name: EINHEIT },
  });
  expect(antwort.ok(), `Seeding Einheit: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  const { id } = (await antwort.json()) as { id: number };
  // Auflösen und Stornieren stehen im Reiter „Angaben“ (LLH-2542).
  return `/einsaetze/${einsatzId}/einheiten/${id}?reiter=angaben`;
}

/**
 * Eine Modulzeile im Panel. Mit der geseedeten Einheit trägt „Einheiten" ihre Zahl im Namen
 * („Einheiten, 1 Einheit"); der Anfang bleibt exakt, sonst träfe „Einheiten" auch eine andere Zeile.
 */
function modulZeile(panel: Locator, modul: string): Locator {
  return panel.getByRole('link', { name: new RegExp(`^${modul}(, .+)?$`) });
}

/**
 * Höhe genau eines Knotens, subpixel-tolerant gegen die Sollstufe. `expect.poll`, weil antd
 * die Blase mit `zoom-big-fast` ab `scale(0.8)` einblendet und `boundingBox()` die
 * transformierte Box liefert — sonst prüfte der Test die Animationskurve.
 */
async function haeltTreffflaeche(ziel: Locator, soll: number, name: string): Promise<number> {
  await expect(ziel, `${name}: genau ein Knoten muss gemessen werden`).toHaveCount(1);
  await expect
    .poll(async () => (await ziel.boundingBox())?.height ?? 0, {
      message: `${name}: Soll ≥ ${soll} px hoch (subpixel-tolerant, nach der Einblendung)`,
    })
    .toBeGreaterThanOrEqual(soll - SUBPIXEL);
  const kasten = await ziel.boundingBox();
  expect(kasten, `${name}: kein Kasten messbar`).not.toBeNull();
  return kasten!.width;
}

/**
 * Der Drawer darf bei 1024 GAR NICHT im Baum sein — sonst wäre der Test auch grün, wenn er
 * versehentlich den Drawer misst (dort übergibt `ModulAkkordeon` bereits 48). Steht vor jedem
 * Öffnen einer Blase.
 */
async function drawerIstNichtImBaum(page: Page) {
  await expect(page.getByRole('navigation', { name: 'Kategorien' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Navigation öffnen' })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/**
 * Am Tablet quer ist das Modulmenü ohne Wahl zu (LFH-952); der Griff „Menü“ öffnet es. Er ist
 * selbst ein Rail-Ziel und hält die Stufe wie die Kategorien.
 */
async function modulmenueOeffnen(page: Page, soll: number, wer: string) {
  const griff = page.getByRole('button', { name: 'Menü ausklappen' });
  await expect(griff, 'Vorbedingung: das Menü ist ohne Wahl zu').toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await haeltTreffflaeche(griff, soll, `Griff „Menü"${wer}`);
  await griff.click();
  await expect(page.getByRole('button', { name: 'Menü einklappen' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
}

for (const { dichte, soll } of STAFFEL) {
  test(`Führungs-Tablet, Stufe ${dichte}: Modulzeilen und Bestätigungsknöpfe halten ${soll} px`, async ({
    page,
  }) => {
    // Anmelden und Anlegen am Projekt-Vorgabemaß, erst danach umstellen.
    await anmelden(page, { startseite: false });
    const einsatzId = await einsatzPerApi(page, `Trefflaeche ${dichte} ${Date.now()}`);
    const einheitPfad = await seedeEinheit(page, einsatzId);

    await page.setViewportSize(TABLET);

    if (dichte === 'handschuh') {
      // Eine GESPEICHERTE Wahl gewinnt gegen die Zeigerart — nur so ist die Handschuh-Stufe am
      // Tablet erreichbar. `ThemeModeProvider` liest den Speicher beim Montieren.
      await page.goto(einheitPfad);
      await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
        DICHTE_SCHLUESSEL,
        dichte,
      ] as const);
      await page.reload();
    } else {
      await page.goto(einheitPfad);
    }

    /**
     * Kein `networkidle`: auf Einsatzrouten bleibt ein SSE-Strom offen, die Bedingung tritt
     * nie sauber ein. Die Zusicherungen warten inhaltlich von selbst.
     *
     * Die Wache belegt im Tablet-Durchgang die Vorbelegung durch den groben Zeiger, im
     * Handschuh-Durchgang die gespeicherte Wahl — sonst hätte jedes „zu klein" zwei Ursachen.
     */
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    await drawerIstNichtImBaum(page);

    // ── (a) Modulzeilen im INLINE-Rahmen ──────────────────────────────────────────────
    await modulmenueOeffnen(page, soll, '');
    const panel = page.locator('[data-lfh="modul-panel"]');
    await expect(panel, 'der inline-Rahmen steht bei 1024 px').toHaveCount(1);
    for (const modul of ['Einheiten', 'Personal', 'Fahrzeuge', 'Material']) {
      await haeltTreffflaeche(modulZeile(panel, modul), soll, `Modulzeile „${modul}"`);
    }

    // ── (b) die Kategorie-Ziele der IconRail ──────────────────────────────────────────
    // Auf die Landmarke gescopt: „Lage" steht auch als Panel-Überschrift im Baum.
    // BEIDE Achsen: die Spalte ist fest, ein Ziel kann nur so breit sein wie sie (LFH-384).
    const rail = page.getByRole('navigation', { name: 'Kategorien' });
    for (const kategorie of ['Führung', 'Lage']) {
      const breite = await haeltTreffflaeche(
        rail.getByRole('link', { name: kategorie, exact: true }),
        soll,
        `Kategorie-Ziel „${kategorie}"`,
      );
      expect(
        breite,
        `Kategorie-Ziel „${kategorie}" (gemessen ${breite}px breit, Soll ≥ ${soll})`,
      ).toBeGreaterThanOrEqual(soll - SUBPIXEL);
    }

    // ── (c) die AKTIONSKNÖPFE einer Bestätigungsblase, nicht ihr Auslöser ─────────────
    // Inhaltsanker: die geseedete Einheit steht im Seitentitel.
    await expect(page.getByRole('heading', { name: EINHEIT, exact: true })).toBeVisible();

    // Die Auslöser stehen im Paneel „Einheit auflösen oder stornieren“; gescopt, weil die Blase
    // einen gleichnamigen Bestätigungsknopf trägt.
    const paneelEnde = page.getByRole('region', { name: 'Einheit auflösen oder stornieren' });
    const ausloeser = paneelEnde.getByRole('button', { name: 'Einheit auflösen', exact: true });
    // Der Auslöser hängt an `controlHeight`, die Blasenknöpfe an `controlHeightSM` — zwei Token.
    await haeltTreffflaeche(ausloeser, soll, 'Auslöser „Einheit auflösen"');
    await haeltTreffflaeche(
      paneelEnde.getByRole('button', { name: 'Einheit stornieren', exact: true }),
      soll,
      'Auslöser „Einheit stornieren"',
    );
    await ausloeser.click();

    /**
     * Die Blase scopen: Popconfirm rendert über Popover, die Ausblendklasse trägt das
     * POPOVER-Präfix. Ohne den Filter träfe man ein geschlossenes Portal eines früheren Klicks.
     */
    const blase = page.locator('.ant-popconfirm:not(.ant-popover-hidden)');
    await expect(blase, 'genau eine offene Bestätigungsblase').toHaveCount(1);

    // Per `getByRole(..., { name })`: `getByText` träfe auch `sr-only`/`aria-hidden`. Der
    // Bestätigungsknopf nennt die Handlung (LFH-1090), „Abbrechen" liefert antds `de_DE`.
    for (const etikett of ['Einheit auflösen', 'Abbrechen']) {
      const knopf = blase.getByRole('button', { name: etikett, exact: true });
      const breite = await haeltTreffflaeche(knopf, soll, `Bestätigungsknopf „${etikett}"`);

      // Die URSACHE: der Breitenboden ist genau die Stufe. Ohne diese Zeile bestünde ein
      // langes Etikett den Test auch ohne jeden Boden.
      expect(
        await knopf.evaluate((el) => getComputedStyle(el).minWidth),
        `Bestätigungsknopf „${etikett}": Breitenboden der Stufe`,
      ).toBe(`${soll}px`);
      // Die WIRKUNG: die gemessene Breite erreicht die Stufe.
      expect(
        breite,
        `Bestätigungsknopf „${etikett}" (gemessen ${breite}px breit, Soll ≥ ${soll})`,
      ).toBeGreaterThanOrEqual(soll - SUBPIXEL);
      test.info().annotations.push({
        type: 'messwert',
        description: `Knopf „${etikett}" in ${dichte}: ${breite}px breit`,
      });
    }

    // Über „Abbrechen" schließen (Bestätigen löste die geseedete Einheit auf); der Klick belegt
    // nebenbei die Bedienbarkeit.
    await blase.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    await expect(blase).toHaveCount(0);
  });
}

/**
 * Die Einteilung in der Personalliste (LLH-1060): Einheit, Fahrzeug und Position sind
 * Inline-Angaben in der Tabellenzeile. Gemessen am Führungs-Tablet quer (1024, Tabellenzweig) der
 * Auslöser der Einheitsangabe und, geöffnet, Auswahlfeld, „Speichern“ und „Abbrechen“: alle
 * halten die Stufe. Der Auslöser der leeren Angabe ist ein Linkknopf mit Text — wüchse er nicht
 * mit, träfe man ihn im Handschuh nicht.
 */
const KRAFT = 'Tablet, Tanja';
for (const { dichte, soll } of STAFFEL) {
  test(`Führungs-Tablet, Stufe ${dichte}: die Einheitsangabe der Personalliste hält ${soll} px`, async ({
    page,
  }) => {
    await anmelden(page, { startseite: false });
    const einsatzId = await einsatzPerApi(page, `Trefflaeche Personal ${dichte} ${Date.now()}`);
    await seedeEinheit(page, einsatzId);
    const kraft = await page.request.post(`/api/incidents/${einsatzId}/personnel`, {
      data: { adhoc: { name: KRAFT } },
    });
    expect(kraft.ok(), `Seeding Personal: ${await kraft.text()}`).toBeTruthy();

    await page.setViewportSize(TABLET);
    await personenMitEinteilung(page);
    await page.goto(`/einsaetze/${einsatzId}/personal`);
    if (dichte === 'handschuh') {
      await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
        DICHTE_SCHLUESSEL,
        dichte,
      ] as const);
      await page.reload();
    }
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
    const region = page.getByRole('region', { name: 'Personen im Einsatz', exact: true });
    // Wache: der Tabellenzweig steht, nicht die Karte.
    const zeile = region.locator('tr.ant-table-row').filter({ hasText: KRAFT });
    await expect(zeile).toHaveCount(1);

    const messwerte: string[] = [];
    for (const angabe of ['Einheit', 'Fahrzeug', 'Position']) {
      const breite = await haeltTreffflaeche(
        zeile.getByRole('button', { name: `${angabe} zu ${KRAFT} eintragen` }),
        soll,
        `Auslöser „${angabe} eintragen“`,
      );
      messwerte.push(`${angabe} ${breite.toFixed(0)}px breit`);
    }

    await zeile.getByRole('button', { name: `Einheit zu ${KRAFT} eintragen` }).click();
    // Die Bearbeitung schwebt an der Zelle, außerhalb der Zeile (LLH-1795).
    const feld = page.getByRole('combobox', { name: `Einheit zu ${KRAFT}` });
    await expect(feld).toBeFocused();
    // Gemessen wird der sichtbare Rahmen des Auswahlfelds, nicht das innere `input`. Der
    // `has`-Locator gilt relativ zum Rahmen, deshalb ohne den Zeilen-Präfix.
    await haeltTreffflaeche(
      page
        .locator('.ant-select')
        .filter({ has: page.getByRole('combobox', { name: `Einheit zu ${KRAFT}` }) }),
      soll,
      'Auswahlfeld „Einheit“',
    );
    for (const knopf of [
      `Einheit zu ${KRAFT} speichern`,
      `Bearbeitung von Einheit zu ${KRAFT} abbrechen`,
    ]) {
      await haeltTreffflaeche(page.getByRole('button', { name: knopf }), soll, `Knopf „${knopf}“`);
    }
    test
      .info()
      .annotations.push({ type: 'messwert', description: `${dichte}: ${messwerte.join(', ')}` });
  });
}

/**
 * Der Drawer-Zweig am Tablet HOCHKANT: Hamburger, Akkordeon-Köpfe, Modulzeilen im Drawer und
 * der Drawer-Schließer. Bis LFH-384 nahm diese Datei die Stellen im Handschuh-Durchgang aus —
 * Schließer und Kopf standen fest auf 48 und wären per Konstruktion rot gewesen.
 *
 * Die icon-only-Griffe (Hamburger, Schließer) auf BEIDEN Achsen: sie setzen Breite und Höhe
 * aus derselben Zahl, und ein Griff, der nur in der Höhe wächst, trifft man mit dem Handschuh
 * trotzdem nicht. Die Köpfe und Modulzeilen sind drawerbreit, dort zählt die Höhe.
 */
for (const { dichte, soll } of STAFFEL) {
  test(`Führungs-Tablet hochkant, Stufe ${dichte}: Hamburger, Akkordeon und Drawer-Schließer halten ${soll} px`, async ({
    page,
  }) => {
    await anmelden(page, { startseite: false });
    const einsatzId = await einsatzPerApi(page, `Trefflaeche Drawer ${dichte} ${Date.now()}`);

    await page.setViewportSize(TABLET_HOCHKANT);
    // `…/personal` klappt „Kräfte & Mittel" auf — die Modulzeilen stehen ohne Klick im Drawer.
    await page.goto(`/einsaetze/${einsatzId}/personal`);
    if (dichte === 'handschuh') {
      await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
        DICHTE_SCHLUESSEL,
        dichte,
      ] as const);
      await page.reload();
    }
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    // Wache: hier gilt der Drawer-Zweig — sonst mäße der Test den inline-Rahmen ein zweites Mal.
    await expect(page.getByRole('navigation', { name: 'Kategorien' })).toHaveCount(0);

    const hamburger = page.getByRole('button', { name: 'Navigation öffnen' });
    const griffBreite = await haeltTreffflaeche(hamburger, soll, 'Hamburger');
    expect(
      griffBreite,
      `Hamburger (gemessen ${griffBreite}px breit, Soll ≥ ${soll})`,
    ).toBeGreaterThanOrEqual(soll - SUBPIXEL);

    await hamburger.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    const nav = drawer.getByRole('navigation', { name: 'Einsatz-Navigation' });
    await expect(nav).toBeVisible();

    // Kategorie-Köpfe tragen `aria-expanded`, Modulknöpfe nicht — das trennt beide ohne
    // Strukturselektor. Mindestmengen: sechs Kategorien, fünf Module in „Kräfte & Mittel".
    const koepfe = nav.locator('button[aria-expanded]');
    const module = nav.locator('a, button:not([aria-expanded])');
    expect(await koepfe.count(), 'mindestens sechs Akkordeon-Köpfe').toBeGreaterThanOrEqual(6);
    expect(await module.count(), 'mindestens fünf Modulzeilen').toBeGreaterThanOrEqual(5);
    for (const [menge, name] of [
      [koepfe, 'Akkordeon-Kopf'],
      [module, 'Drawer-Modulzeile'],
    ] as const) {
      const anzahl = await menge.count();
      for (let i = 0; i < anzahl; i += 1) {
        await haeltTreffflaeche(menge.nth(i), soll, `${name} #${i + 1}`);
      }
    }

    const schliesser = drawer.locator('.ant-drawer-close');
    const schliesserBreite = await haeltTreffflaeche(schliesser, soll, 'Drawer-Schließer');
    expect(
      schliesserBreite,
      `Drawer-Schließer (gemessen ${schliesserBreite}px breit, Soll ≥ ${soll})`,
    ).toBeGreaterThanOrEqual(soll - SUBPIXEL);
    test.info().annotations.push({
      type: 'messwert',
      description: `${dichte}: Hamburger ${griffBreite}px, Schließer ${schliesserBreite}px breit`,
    });

    // Der Schließer bedient: der Klick schließt den Drawer.
    await schliesser.click();
    await expect(drawer).toBeHidden();
  });
}

/**
 * Der Kippschalter selbst: antd rechnet seine Höhe aus der Schrift statt aus `controlHeight`
 * (Ableitung `switchMasse` in `theme/tokens.ts`). Gemessen am Schalter der Anmeldeverfahren,
 * der ohne Seeding immer im Baum steht (gesperrt ändert an der Geometrie nichts).
 *
 * Zwei Achsen: Höhe gegen die Staffel, Breite gegen das Doppelte — eine Spur, die nur in der
 * Höhe wächst, kippte nicht mehr sichtbar. Kein `drawerIstNichtImBaum`: die Admin-Route hat
 * keine IconRail.
 */
for (const { dichte, soll } of STAFFEL) {
  test(`Führungs-Tablet, Stufe ${dichte}: der Kippschalter selbst hält ${soll} px`, async ({
    page,
  }) => {
    await anmelden(page, { startseite: false });
    await page.setViewportSize(TABLET);
    await page.goto('/admin/einstellungen/anmeldung');
    if (dichte === 'handschuh') {
      // Gespeicherte Wahl schlägt die Zeigerart, wirksam erst nach dem Neuladen.
      await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
        DICHTE_SCHLUESSEL,
        dichte,
      ] as const);
      await page.reload();
    }
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    const schalter = page.getByRole('switch', { name: 'Anmeldeverfahren: Passwort', exact: true });
    const breite = await haeltTreffflaeche(schalter, soll, 'Kippschalter „Passwort"');
    expect(
      breite,
      `Kippschalter „Passwort" (gemessen ${breite}px breit, Soll ≥ ${2 * soll})`,
    ).toBeGreaterThanOrEqual(2 * soll - SUBPIXEL);
    test.info().annotations.push({
      type: 'messwert',
      description: `Kippschalter in ${dichte}: ${breite}px breit`,
    });
  });
}

/**
 * LFH-435 · Zweig „Beobachter" (weder Verwaltungs- noch Schreibrecht) auf derselben
 * Einheit-Detailseite wie (c).
 *
 * Rollenabhängig ist hier nur (c): ohne Schreibrecht entfallen die Zeilenauslöser der Angaben
 * und das Paneel „Einheit auflösen oder stornieren“ samt Bestätigungsblase (LLH-1036, `EinheitDetailPage.tsx`,
 * `buildEinheitRechte`). Diese Ziele sind VERSTECKT, also als abwesend zugesichert statt still aus
 * der Messmenge gefallen. Was dem Beobachter bleibt, sind Modulzeilen und Kategorie-Ziele —
 * sie werden in der Stufe gemessen, damit die Messmenge nie leer ist.
 *
 * Nicht gespiegelt: der Hochkant-Durchgang (Hamburger, Akkordeon, Drawer-Schließer). Der
 * Navigationsrahmen kennt ohne Modul-Override keine Rolle (`istModulGesperrt` greift nur mit
 * `benoetigte_rolle`), sein Zustand ist für den Beobachter derselbe wie für den Admin.
 */
for (const { dichte, soll } of STAFFEL) {
  test(`Führungs-Tablet, Stufe ${dichte}: Modulzeilen halten ${soll} px, versteckte Zeilenaktionen fehlen (Beobachter)`, async ({
    page,
  }) => {
    // Gesät wird als Admin, erst dann wechselt die Sitzung im selben Kontext.
    await anmelden(page, { startseite: false });
    const einsatzId = await einsatzPerApi(page, `Trefflaeche Beobachter ${dichte} ${Date.now()}`);
    const einheitPfad = await seedeEinheit(page, einsatzId);
    await wechsleZuRolle(page, 'beobachter', einsatzId);

    await page.setViewportSize(TABLET);
    await page.goto(einheitPfad);
    if (dichte === 'handschuh') {
      await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
        DICHTE_SCHLUESSEL,
        dichte,
      ] as const);
      await page.reload();
    }
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    await drawerIstNichtImBaum(page);

    // ── VORBEDINGUNG: der Nur-Lese-Zweig steht. Erst der Inhaltsanker, sonst wäre „fehlt"
    //    auch im Ladezustand wahr.
    await expect(page.getByRole('heading', { name: EINHEIT, exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Einheit auflösen', exact: true }),
      'Vorbedingung: ohne Schreibrecht kein Auslöser „Einheit auflösen" — sonst misst der Test den Admin-Zweig',
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Einheit stornieren', exact: true }),
      'Vorbedingung: ohne Schreibrecht kein Auslöser „Einheit stornieren"',
    ).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'Einheit auflösen oder stornieren' }),
      'Vorbedingung: ohne Schreibrecht kein Paneel „Einheit auflösen oder stornieren"',
    ).toHaveCount(0);
    await expect(
      page.getByRole('main').getByRole('button', { name: /(bearbeiten|eintragen)$/ }),
      'Vorbedingung: ohne Schreibrecht kein Zeilenauslöser',
    ).toHaveCount(0);
    await expect(page.locator('.ant-popconfirm'), 'keine Bestätigungsblase im Baum').toHaveCount(0);

    // ── Was bleibt, hält die Stufe: Modulzeilen und Kategorie-Ziele.
    await modulmenueOeffnen(page, soll, ' (Beobachter)');
    const panel = page.locator('[data-lfh="modul-panel"]');
    await expect(panel, 'der inline-Rahmen steht bei 1024 px').toHaveCount(1);
    for (const modul of ['Einheiten', 'Personal', 'Fahrzeuge', 'Material']) {
      const knopf = modulZeile(panel, modul);
      // Ohne Override ist kein Modul für den Beobachter gesperrt; ein gesperrtes Ziel wäre ein
      // anderer Zweig als der gemessene.
      await expect(knopf, `Modulzeile „${modul}" ist bedienbar`).toBeEnabled();
      await haeltTreffflaeche(knopf, soll, `Modulzeile „${modul}" (Beobachter)`);
    }
    const rail = page.getByRole('navigation', { name: 'Kategorien' });
    for (const kategorie of ['Führung', 'Lage']) {
      const breite = await haeltTreffflaeche(
        rail.getByRole('link', { name: kategorie, exact: true }),
        soll,
        `Kategorie-Ziel „${kategorie}" (Beobachter)`,
      );
      expect(
        breite,
        `Kategorie-Ziel „${kategorie}" (gemessen ${breite}px breit, Soll ≥ ${soll})`,
      ).toBeGreaterThanOrEqual(soll - SUBPIXEL);
    }
  });
}

/**
 * LFH-435 · Zweig „Org-Führungskraft" auf den Anmeldeverfahren: sie kommt in die Verwaltung,
 * ist aber kein Betreiber (LLH-2222). Jede Zeile trägt dann den Sperrgrund „nur Betreiber" neben
 * dem gesperrten Kippschalter (`Anmeldeverfahren.tsx`) — der Zweig ist breiter als der des
 * Betreibers, der nur an „Passwort" einen Grund trägt.
 *
 * Gemessen je Zeile: kein waagerechter Überlauf (`scrollWidth` ≤ `clientWidth`), der
 * Kippschalter hält die Stufe auf beiden Achsen. Die Liste lädt über
 * `GET /api/auth/providers/admin`; steht statt der Zeilen „Anmeldeverfahren nicht ladbar", ist
 * der Zweig gar nicht erreicht — das meldet die Vorbedingung, nicht die Messung.
 */
for (const { dichte, soll } of STAFFEL) {
  test(`Führungs-Tablet, Stufe ${dichte}: jede Anmeldeverfahren-Zeile trägt ihren Sperrgrund und hält ${soll} px (Führungskraft)`, async ({
    page,
  }) => {
    await anmelden(page, { startseite: false });
    await wechsleZuRolle(page, 'fuehrungskraft');

    await page.setViewportSize(TABLET);
    await page.goto('/admin/einstellungen/anmeldung');
    if (dichte === 'handschuh') {
      await page.evaluate(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
        DICHTE_SCHLUESSEL,
        dichte,
      ] as const);
      await page.reload();
    }
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    // ── VORBEDINGUNGEN: der gesperrte Zweig steht.
    await expect(
      page.locator('[data-lfh="rechte-hinweis"]').filter({ hasText: NUR_BETREIBER }),
      'Vorbedingung: der Rechtehinweis des Nur-Lese-Zweigs steht',
    ).toBeVisible();
    const zeilen = page.locator('[data-provider-zeile]');
    const ladefehler = page.getByText('Anmeldeverfahren nicht ladbar');
    // Erst warten, bis die Liste ODER ihr Fehler steht — „kein Fehler" allein wäre im
    // Ladezustand wahr.
    await expect(zeilen.first().or(ladefehler)).toBeVisible();
    await expect(
      ladefehler,
      'Vorbedingung: die Provider-Liste lädt für die Führungskraft — ohne Zeilen gibt es keinen Sperrgrund zu messen',
    ).toHaveCount(0);
    const anzahl = await zeilen.count();
    expect(anzahl, 'mindestens eine Anmeldeverfahren-Zeile').toBeGreaterThanOrEqual(1);

    for (let i = 0; i < anzahl; i += 1) {
      const zeile = zeilen.nth(i);
      const kennung = await zeile.getAttribute('data-provider-zeile');
      await expect(
        zeile.getByText(NUR_BETREIBER, { exact: true }),
        `Vorbedingung: Zeile „${kennung}" nennt ihren Sperrgrund sichtbar`,
      ).toBeVisible();
      const schalter = zeile.getByRole('switch');
      await expect(
        schalter,
        `Kippschalter „${kennung}" ist gesperrt, nicht versteckt`,
      ).toBeDisabled();

      const masse = await zeile.evaluate((el) => ({
        scroll: el.scrollWidth,
        klient: el.clientWidth,
      }));
      expect(
        masse.scroll,
        `Zeile „${kennung}" läuft waagerecht über (scrollWidth ${masse.scroll}, clientWidth ${masse.klient})`,
      ).toBeLessThanOrEqual(masse.klient);

      // Gesperrt ändert an der Geometrie nichts: auch hier hält der Schalter die Stufe.
      const breite = await haeltTreffflaeche(
        schalter,
        soll,
        `Kippschalter „${kennung}" (gesperrt)`,
      );
      expect(
        breite,
        `Kippschalter „${kennung}" (gemessen ${breite}px breit, Soll ≥ ${2 * soll})`,
      ).toBeGreaterThanOrEqual(2 * soll - SUBPIXEL);
    }
    test.info().annotations.push({
      type: 'messwert',
      description: `Führungskraft in ${dichte}: ${anzahl} Zeilen mit Sperrgrund gemessen`,
    });
  });
}
