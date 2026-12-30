import { expect, test } from '@playwright/test';
import { waehleIn, waehlePerTastatur, zeigtWahl } from './auswahl-kern';
import { einsatzPerApi } from './einsatz-kern';
import {
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  wechsleZu,
} from './rollen-kern';

/**
 * Eigene Einsatzrolle von der Anlage bis zur Wirkung (LLH-2282): der Admin legt unter Verwaltung ›
 * Stammdaten › Einsatzrollen „S2 Lage“ an (nur „Lagekarte · Schreiben“), weist sie im Reiter
 * „Zugriff“ einer Person zu, und die Person schreibt in der Lagekarte, sieht die Einheiten
 * (Kräfte & Mittel) nur an. Ein Ablauf über drei Seiten und zwei Konten: das trägt nur der
 * Browser. Matrix, Baum und Rollenauswahl im Einzelnen prüfen die Vitest-Fälle
 * (`src/admin/einsatzrollen/`, `src/pages/MitgliederAbschnitt.test.tsx`).
 */
test('eine eigene Rolle „S2 Lage“ schreibt nur in der Lagekarte', async ({ page }) => {
  test.setTimeout(90_000);
  // Die Datenbank lebt über den ganzen Lauf: der Name trägt eine Kennung des Laufs.
  const kennung = Date.now();
  const rolle = `S2 Lage ${kennung}`;
  // Auch die Person trägt die Kennung: eine Wiederholung legt sie neu an, und zwei gleich
  // benannte Personen in der Auswahl ließen den Klick mehrdeutig werden.
  const name = `Sina Zwei ${kennung}`;
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Einsatzrollen ${Date.now()}`);
  const person = await benutzerAnlegen(page, 'beobachter', name);

  // ── Rolle anlegen ──────────────────────────────────────────────────────────────
  await page.goto('/admin/stammdaten/einsatzrollen');
  await page.getByRole('button', { name: 'Neue Rolle' }).click();
  await page.getByRole('textbox', { name: /Name/ }).fill(rolle);
  // Die Matrix liest die Menge über `Form.useWatch`, das nach dem Klick in einer Mikroaufgabe
  // meldet: `check()` prüft den Zustand sofort und scheitert unter Last. Klicken, dann warten.
  const schreiben = page.getByRole('checkbox', { name: 'Lagekarte · Schreiben' });
  await schreiben.click();
  await expect(schreiben).toBeChecked();
  await expect(page.getByText('Darf: schreibt in 1 Modul')).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: rolle, exact: true })).toBeVisible();

  // ── Rolle zuweisen ─────────────────────────────────────────────────────────────
  await page.goto(`/einsaetze/${einsatzId}/einstellungen/zugriff`);
  const zugriff = page.getByRole('region', { name: 'Zugriff' });
  // Die Liste hält nur sichtbare Zeilen im DOM: Mit vielen Konten stünde die Person außerhalb.
  await waehlePerTastatur(zugriff.getByRole('combobox', { name: 'Person zum Aufnehmen' }), name);
  await waehleIn(zugriff.getByRole('combobox', { name: 'Rolle im Einsatz' }), rolle);
  await zugriff.getByRole('button', { name: 'Hinzufügen' }).click();
  // Geschlossen steht der Name der eigenen Rolle, nicht ihre Grundstufe.
  await zeigtWahl(zugriff.getByRole('combobox', { name: `Rolle von ${name}` }), rolle);
  await benachrichtigungenQuittieren(person);

  // ── Wirkung bei der Person ─────────────────────────────────────────────────────
  await wechsleZu(page, person);
  await page.goto(`/einsaetze/${einsatzId}/lagekarte`);
  await expect(
    page.getByRole('button', { name: 'Zeichenwerkzeuge', exact: true }),
    'mit „Lagekarte · Schreiben“ steht der Knopf „Zeichenwerkzeuge“',
  ).toBeVisible();

  // „Einheit bilden“ steht seit LLH-2542 im Kopf der Seite „Kräfte“; ohne Schreibrecht in
  // Einheiten fehlt er, der Umschalter der Ansicht daneben bleibt.
  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
  await expect(page.getByRole('main').getByRole('radio', { name: 'Tafel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Einheit bilden' })).toHaveCount(0);
});
