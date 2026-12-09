import type { Page } from '@playwright/test';

/**
 * Spaltenwahl der Ansicht „Personen“ wie auf der früheren Seite Personal: Einheit, Fahrzeug und
 * Position im Bild (LLH-2543). Die Ansicht blendet Einheit, Abschnitt, Position, Ruhe, Träger und
 * Bemerkung vorab aus; Specs, die die Einteilung in der Zeile bedienen oder messen, stellen sie
 * hiermit her, wie ein Gerät, an dem jemand die beiden Spalten eingeblendet hat.
 *
 * Nur, solange das Gerät nichts gemerkt hat: eine Wahl im Test (Spaltenschalter) überlebt das
 * Neuladen.
 */
export async function personenMitEinteilung(page: Page) {
  await page.addInitScript(() => {
    const schluessel = 'lfh:spalten:kraefte-personen';
    if (localStorage.getItem(schluessel) == null) {
      localStorage.setItem(
        schluessel,
        JSON.stringify({ aus: ['abschnitt', 'traeger', 'ruhe', 'bemerkung'], an: [] }),
      );
    }
  });
}
