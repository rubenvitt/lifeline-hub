import { expect, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Hilfen der Funkplan-Specs (LFH-548), geteilt von `funkplan.spec.ts` und `funkplan-druck.spec.ts`
 * (LFH-915) — Muster `rollen-kern.ts`: wer einen Helfer braucht, nimmt ihn von hier statt einer
 * Kopie. Seit LLH-2602 ist der Funkplan eine Tabelle je Sprechgruppe (`<table aria-label=
 * "Funkplan">`, ein `tbody[data-block]` je Block, Zeilen `tr[data-stelle]`), kein Baum mehr.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
export const FUEKW = { width: 1366, height: 768 };
/** A4 hoch, nutzbar (wie `meldebild-druck.spec.ts`, `druck-fluss.spec.ts`). */
export const A4_DRUCKBREITE = 680;
export const SUBPIXEL = 0.5;

/** Absichtlich lange, aber reale Werte (dieselben wie in der Messung vor dem Bau). */
export const ABSCHNITT = 'Deichverteidigung Nordwest II';
export const KURZ = 'EA-NORD-2';
export const EINHEIT = 'Fachgruppe Wasserschaden Musterstadt-Nordwest';
export const EINHEIT_RUF = 'Florian Musterstadt 1/10';
/** Mobilnummer der Einheit (LLH-1134: typisierte Verbindung statt Freitext-Erreichbarkeit). */
export const TELEFON = '+49 171 1234567';
export const LOKAL = 'DMO 999 Reserve';

export async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

export { einsatzAnlegen } from './einsatz-kern';

/** Die Kennungen, die ein Spec für Blöcke (`sg-<id>`) und Zeilen (`ab-<id>`, `eh-<id>`) braucht. */
export interface Gesaet {
  abschnitt: number;
  einheit: number;
  tmo: number;
  dmo: number;
  lokal: number;
}

/**
 * Ein Abschnitt mit zwei Sprechgruppen, eine Einheit darunter mit Telefon (LLH-1134) und ohne
 * Sprechgruppe und eine nicht zugeordnete einsatzlokale Sprechgruppe: jede Lücke hat einen
 * Treffer. Fahrzeuge und Personal stehen seit LLH-2602 nicht mehr im Funkplan und werden nicht
 * mehr gesät.
 */
export async function seede(page: Page, einsatzId: string): Promise<Gesaet> {
  const basis = `/api/incidents/${einsatzId}`;
  const post = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const tmo = await post('talk-groups', { bezeichnung: 'TMO 412_F_DRK', betriebsart: 'TMO' });
  const dmo = await post('talk-groups', { bezeichnung: 'DMO 505', betriebsart: 'DMO' });
  const lokal = await post('talk-groups', { bezeichnung: LOKAL, betriebsart: 'DMO' });
  const abschnitt = await post('sectors', {
    name: ABSCHNITT,
    kurzbezeichnung: KURZ,
    sprechgruppe_ids: [tmo, dmo],
  });
  const einheit = await post('units', {
    name: EINHEIT,
    funkrufname: EINHEIT_RUF,
    abschnitt_id: abschnitt,
    verbindungen: [{ mittel: 'mobil', wert: TELEFON }],
  });
  return { abschnitt, einheit, tmo, dmo, lokal };
}

/** Die Funkplan-Tabelle (LLH-2602): eine `<table>` mit einem `tbody` je Sprechgruppe. */
export const tabelle = (page: Page) => page.getByRole('table', { name: 'Funkplan' });
/** Ein Block der Tabelle: `sg-<id>` oder `ohne` („ohne Sprechgruppe“). */
export const block = (page: Page, key: string) =>
  tabelle(page).locator(`tbody[data-block="${key}"]`);
/** Die Zeile einer Stelle (`fs`, `ab-<id>`, `eh-<id>` …) in einem Block. */
export const stelleIn = (page: Page, blockKey: string, stelle: string) =>
  block(page, blockKey).locator(`tr[data-stelle="${stelle}"]`);
/** Die Schlüssel der Blöcke in ihrer Folge. */
export const blockFolge = (page: Page) =>
  tabelle(page)
    .locator('tbody[data-block]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-block')));
/** Die Stellen eines Blocks in ihrer Folge. */
export const stellenFolge = (page: Page, blockKey: string) =>
  block(page, blockKey)
    .locator('tr[data-stelle]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-stelle')));

export async function oeffne(page: Page, einsatzId: string) {
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen/funkplan`);
  // Datenanker (bis LLH-2602 das Fahrzeug): die Einheit steht erst mit Abschnitten und Einheiten,
  // die Lücke der einsatzlokalen Sprechgruppe erst mit Sprechgruppen und Führungsstelle.
  await expect(tabelle(page).getByRole('link', { name: EINHEIT, exact: true })).toBeVisible();
  await expect(tabelle(page).locator('[data-luecke$=":lokal-ohne-zuordnung"]')).toHaveCount(1);
}

/**
 * Was in der Funkplan-Tabelle unter `wurzel` (CSS-Selektor) über seinen Rand ragt (LLH-2602):
 * Text oder Element über die Innenkante seiner Zelle, eine Zelle über die Tabelle, die Tabelle
 * über die Wurzel. Leer heißt: alles bricht in seiner Zelle um. Gemessen am Text
 * (`Range.getClientRects`) und an den Boxen der Elemente, das Langsechseck als ganzes `svg`.
 */
export function ueberstaende(page: Page, wurzel: string): Promise<string[]> {
  return page.evaluate(async (selektor) => {
    await document.fonts.ready;
    const toleranz = 0.5;
    const w = document.querySelector(selektor);
    if (!w) throw new Error(`Wurzel fehlt: ${selektor}`);
    const tab = w.querySelector('[data-lfh="funkplan-tabelle"]');
    if (!tab) throw new Error(`Funkplan-Tabelle fehlt unter ${selektor}`);
    const befund: string[] = [];
    const t = tab.getBoundingClientRect();
    const wr = w.getBoundingClientRect();
    if (t.right > wr.right + toleranz) {
      befund.push(`Tabelle bis ${t.right}px über die Wurzel (${wr.right}px)`);
    }
    for (const zelle of Array.from(tab.querySelectorAll('tbody > tr > td, tbody > tr > th'))) {
      const z = zelle.getBoundingClientRect();
      if (z.width === 0) continue;
      const innen = z.right - parseFloat(getComputedStyle(zelle).paddingRight);
      const tr = zelle.closest('tr');
      const wo =
        tr?.getAttribute('data-stelle') ?? tr?.closest('tbody')?.getAttribute('data-block') ?? '?';
      if (z.right > t.right + toleranz) {
        befund.push(`${wo}: Zelle bis ${z.right}px über die Tabelle (${t.right}px)`);
      }
      const rechts: number[] = [];
      const gang = document.createTreeWalker(zelle, NodeFilter.SHOW_TEXT);
      for (let knoten = gang.nextNode(); knoten; knoten = gang.nextNode()) {
        if (!knoten.textContent?.trim() || knoten.parentElement?.closest('svg')) continue;
        const r = document.createRange();
        r.selectNodeContents(knoten);
        for (const k of Array.from(r.getClientRects())) if (k.width > 0) rechts.push(k.right);
      }
      for (const e of Array.from(zelle.querySelectorAll('*'))) {
        if (e.tagName.toLowerCase() !== 'svg' && e.closest('svg')) continue;
        for (const k of Array.from(e.getClientRects())) if (k.width > 0) rechts.push(k.right);
      }
      const weitest = Math.max(...rechts);
      if (weitest > innen + toleranz) {
        const text = (zelle.textContent ?? '').trim().slice(0, 40);
        befund.push(`${wo}: „${text}“ bis ${weitest}px über die Zelle (${innen}px)`);
      }
    }
    return befund;
  }, wurzel);
}

/** Eine absichtlich lange, aber reale Bezeichnung (≥ 24 Zeichen). */
export const SG_LANG = 'TMO 412_F_DRK Nordwest-Reserve';

/** Ein Zweck von 60 Zeichen, wie ihn der S6 in den Hinweis schreibt. */
export const SG_HINWEIS = 'Führungskanal EA Nordwest, Ausweich bei Störung auf DMO 505';
export const EINHEIT_ZWEI = 'Technischer Zug Musterstadt-Südost';
/** Netz und Sicherheit der langen TMO-Gruppe (LFH-1030), je an der Grenze von 40 Zeichen. */
export const SG_NETZ = 'BOS-Digitalfunk Gateway Hof Nordwest 412';
export const SG_SICHERHEIT = 'Ende-zu-Ende-Verschlüsselung BSI-Karte';

/**
 * Lange Werte an der Sprechgruppe: die TMO-Gruppe mit Zweck, Netz und Sicherheit trägt Abschnitt
 * und beide Einheiten, „DMO 505“ den Abschnitt und die zweite Einheit, die einsatzlokale niemand.
 */
export async function seedeSprechgruppen(
  page: Page,
  einsatzId: string,
): Promise<Gesaet & { einheitZwei: number }> {
  const basis = `/api/incidents/${einsatzId}`;
  const post = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const tmo = await post('talk-groups', {
    bezeichnung: SG_LANG,
    betriebsart: 'TMO',
    hinweis: SG_HINWEIS,
    netz: SG_NETZ,
    sicherheit: SG_SICHERHEIT,
  });
  const dmo = await post('talk-groups', { bezeichnung: 'DMO 505', betriebsart: 'DMO' });
  const lokal = await post('talk-groups', { bezeichnung: LOKAL, betriebsart: 'DMO' });
  const abschnitt = await post('sectors', {
    name: ABSCHNITT,
    kurzbezeichnung: KURZ,
    sprechgruppe_ids: [tmo, dmo],
  });
  const einheit = await post('units', {
    name: EINHEIT,
    funkrufname: EINHEIT_RUF,
    abschnitt_id: abschnitt,
    sprechgruppe_ids: [tmo],
  });
  const einheitZwei = await post('units', {
    name: EINHEIT_ZWEI,
    funkrufname: 'Florian Musterstadt 2/10',
    abschnitt_id: abschnitt,
    sprechgruppe_ids: [tmo, dmo],
  });
  return { abschnitt, einheit, einheitZwei, tmo, dmo, lokal };
}
