import { expect, type Locator, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { waehleImMenue } from './menue-kern';

/**
 * Hilfen der Meldebild-Specs, geteilt von `meldebild-tabelle.spec.ts` und
 * `meldebild-druck.spec.ts` (LFH-915) — Muster `rollen-kern.ts`: wer einen Helfer braucht, nimmt
 * ihn von hier statt einer Kopie.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

/** Subpixel-Spielraum für JEDEN Maßvergleich. */
export const SUBPIXEL = 0.5;

export async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

export { einsatzAnlegen } from './einsatz-kern';

/** Das ⋮ einer Karte selbst, nicht das einer Untereinheit darin. */
export function kartenMenue(karte: Locator): Locator {
  return karte
    .first()
    .locator(':scope > div')
    .first()
    .getByRole('button', { name: /^Aktionen zu / });
}

/** Der offene Seitenblick der Seite „Kräfte“ (LLH-2241 D6). */
export function seitenblick(page: Page): Locator {
  return page.locator('.ant-drawer-open [data-lfh="einheit-seitenblick"]');
}

/** Die Karte einer Einheit auf der Kräfte-Tafel (LLH-2540). */
export function tafelKarte(page: Page, einheitKey: string): Locator {
  return page.locator(
    `[data-lfh="kraefte-tafel"] [data-lfh="tafel-karte"][data-key="${einheitKey}"]`,
  );
}

/**
 * Öffnet den Seitenblick einer Einheit über ihre Karte auf der Tafel und gibt ihn zurück.
 * Geklickt wird der Name (das Tastaturziel der Karte, LLH-2249). „Ohne Einheit“ öffnet sich über
 * die erste nicht eingeteilte Person.
 */
export async function oeffneSeitenblick(page: Page, einheitKey: string): Promise<Locator> {
  if (einheitKey === 'eh-ohne') {
    await page.locator('[data-lfh="tafel-person-frei"]').first().click();
  } else {
    // Der Name öffnet seit LLH-2542 den Arbeitsplatz; der Seitenblick steht im ⋮ unter „Ansehen“.
    await waehleImMenue(page, kartenMenue(tafelKarte(page, einheitKey)), 'Ansehen');
  }
  const blick = seitenblick(page);
  await expect(blick).toBeVisible();
  return blick;
}

/** Eine Mittelzeile (Fahrzeug, Person, Material) im offenen Seitenblick. */
export function blickMittel(page: Page, key: string): Locator {
  return seitenblick(page).locator(`[data-lfh="seitenblick-mittel"][data-key="${key}"]`);
}

/**
 * Ad-hoc-Kräfte ohne Einheit erzeugen die Sammelzeile „Ohne Einheit" mit n Kindern — eine
 * Aufklapp-Ebene aus einem einzigen Endpunkt. ABSICHTLICH LANGE WERTE: die
 * Bezeichnungsspalte wächst mit dem Inhalt, sonst hätte die fixierte Spalte keinen
 * Bildlaufweg zu halten.
 */
export async function seedeKraefte(page: Page, einsatzId: string, anzahl: number) {
  for (let i = 0; i < anzahl; i += 1) {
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
}

/** Die Kennungen eines gesäten Kräftebaums. */
export interface GesaeterBaum {
  zug: number;
  gruppe: number;
  fahrzeug: number;
  fuehrer: number;
  helfer: number;
}

/**
 * Ein kleiner Kräftebaum über die API (LLH-1025): Zug mit Untergruppe, am Zug ein HLF mit dem
 * Zugführer als Besatzung, in der Gruppe eine Kraft ohne Fahrzeug. Ohne Unterstellung und
 * Besatzung zeigte das Meldebild nur flache Zeilen — jede Baum-Messung wäre grün durch Nichtstun.
 */
export async function seedKraeftebaum(page: Page, einsatzId: string): Promise<GesaeterBaum> {
  const basis = `/api/incidents/${einsatzId}`;
  const neu = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const setze = async (pfad: string) => {
    const antwort = await page.request.put(`${basis}${pfad}`);
    expect(
      antwort.ok(),
      `Zuordnung ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
  };
  const zug = await neu('/units', { name: '1. Zug Musterstadt-Nordwest' });
  const gruppe = await neu('/units', {
    name: '1. Gruppe Musterstadt-Nordwest',
    ueber_einheit_id: zug,
  });
  const fahrzeug = await neu('/vehicles', {
    adhoc: { funkrufname: 'Florian Musterstadt 1/46-1', fahrzeugtyp: 'HLF 20' },
  });
  const fuehrer = await neu('/personnel', {
    adhoc: { name: 'Zugführerin Berger', funktion: 'Zugführerin', staerke_position: 'fuehrer' },
  });
  const helfer = await neu('/personnel', {
    adhoc: { name: 'Helfer Okafor', staerke_position: 'mannschaft' },
  });
  await setze(`/units/${zug}/vehicles/${fahrzeug}`);
  await setze(`/units/${zug}/personnel/${fuehrer}`);
  await setze(`/vehicles/${fahrzeug}/crew/${fuehrer}`);
  await setze(`/units/${gruppe}/personnel/${helfer}`);
  return { zug, gruppe, fahrzeug, fuehrer, helfer };
}
