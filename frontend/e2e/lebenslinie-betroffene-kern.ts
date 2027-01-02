import { mkdirSync } from 'node:fs';
import { expect, type Browser, type Page } from '@playwright/test';
import { sende } from './lebenslinie-auftraege-kern';
import {
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

// Was die Specs des Seitenblicks der Betroffenen teilen: eine Übung mit Personen und die Griffe darin.

/** `BILDER=<Ordner>` legt Bilder ab. */
const BILDER = process.env.BILDER;

export interface Angelegt {
  id: number;
  registrier_nr: number;
}

/** Legt eine Übung mit einem Konto an, das die neue Oberfläche sieht. */
export async function startUebung(
  browser: Browser,
  rolle: 'beobachter' | 'mitarbeit' | 'fuehrungspersonal' = 'fuehrungspersonal',
): Promise<{ konto: Konto; einsatzId: string }> {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const konto = await benutzerAnlegen(page, 'fuehrungskraft');
  await sende(page, `/api/users/${konto.id}`, { neue_oberflaeche: true }, 'PATCH');
  const { id } = await sende(page, '/api/incidents', {
    bezeichnung: 'Übung Sichten',
    einsatzart: 'uebung',
  });
  const einsatzId = String(id);
  await mitgliedEintragen(page, einsatzId, konto.id, rolle);
  for (const sichtung of ['sk2', 'sk3', 'sk3', 'sk1', 'unverletzt'])
    await addPerson(page, einsatzId, { sichtung, name: 'Beispiel', vorname: 'Kim' });
  await benachrichtigungenQuittieren(konto);
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
  return { konto, einsatzId };
}

export const addPerson = (page: Page, einsatzId: string, person: object = {}) =>
  sende<Angelegt>(page, `/api/incidents/${einsatzId}/persons`, {
    name: 'Muster',
    vorname: 'Ida',
    geschlecht: 'weiblich',
    alter_geschaetzt: 41,
    zustand: 'Kopfplatzwunde, ansprechbar',
    antreff_ort: 'Halle 3, Tor Nord',
    ...person,
  });
export const nr = (p: Angelegt) => `R-${String(p.registrier_nr).padStart(3, '0')}`;

export const zeile = (page: Page, p: Angelegt) => page.locator(`#person-${p.id}`);
export const blick = (page: Page) => page.locator('.ll-akte');
export const flaeche = (page: Page, name: string) =>
  blick(page).getByRole('radio', { name, exact: true });
export const sichten = (page: Page) =>
  blick(page).getByRole('button', { name: /(sichten|vormerken)$/ });
/** Gewählt, sobald die Ruhe nach dem Öffnen um ist. */
export const waehle = async (page: Page, name: string) => {
  await expect(async () => {
    await flaeche(page, name).click();
    await expect(flaeche(page, name)).toBeChecked({ timeout: 100 });
  }).toPass();
};
export const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
