import { expect, type Locator, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';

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

/**
 * Bucht das Eintreffen einer Einheit (jetzt) in der Kräfte-Zeitachse. Erst damit erwartet die Lage
 * eine Rückmeldung: eine Einheit ohne Eintreffen steht neutral mit „—“, nicht unter „Keine
 * Rückmeldung“ (LLH-2612).
 */
export async function eintreffenBuchen(page: Page, einsatzId: string | number, einheitId: number) {
  const antwort = await page.request.post(
    `/api/incidents/${einsatzId}/units/${einheitId}/timeline`,
    { data: { art: 'eintreffen', zeitpunkt_at: new Date().toISOString() } },
  );
  expect(antwort.ok(), `Eintreffen ${einheitId}: ${await antwort.text()}`).toBeTruthy();
}

/** Das ⋮ einer Karte selbst, nicht das einer Untereinheit darin. */
export function kartenMenue(karte: Locator): Locator {
  return karte
    .first()
    .locator(':scope > div')
    .first()
    .getByRole('button', { name: /^Aktionen zu / });
}

/** Die Karte einer Einheit auf der Kräfte-Tafel (LLH-2540). */
export function tafelKarte(page: Page, einheitKey: string): Locator {
  return page.locator(
    `[data-lfh="kraefte-tafel"] [data-lfh="tafel-karte"][data-key="${einheitKey}"]`,
  );
}

/** Der Arbeitsplatz einer Einheit (`einheiten/{id}`, LLH-2542). */
export function arbeitsplatz(page: Page): Locator {
  return page.locator('[data-lfh="einheit-arbeitsplatz"]');
}

/**
 * Öffnet den Arbeitsplatz einer Einheit über ihre Karte auf der Tafel (seit LLH-2559 der einzige
 * Weg; den Seitenblick gibt es nicht mehr) und gibt ihn zurück. Geklickt wird der Name, das
 * Tastaturziel der Karte (LLH-2249).
 */
export async function oeffneArbeitsplatz(page: Page, einheitKey: string): Promise<Locator> {
  const karte = tafelKarte(page, einheitKey).first();
  const name = (await karte.getAttribute('aria-label')) ?? '';
  await karte.locator(':scope > div').first().getByRole('button', { name, exact: true }).click();
  const id = einheitKey.replace(/^eh-/, '');
  await expect(page).toHaveURL(new RegExp(`/einheiten/${id}(\\?|$)`));
  const platz = arbeitsplatz(page);
  await expect(platz).toBeVisible();
  return platz;
}

/** Eine Mittelzeile (Fahrzeug, Person, Material) im Arbeitsplatz (`data-mittel`, LLH-2559). */
export function arbeitsplatzMittel(page: Page, key: string): Locator {
  return arbeitsplatz(page).locator(`[data-mittel="${key}"]`);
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
