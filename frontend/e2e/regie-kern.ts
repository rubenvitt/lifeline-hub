import { expect, type Page } from '@playwright/test';

/**
 * Bereitet im Einsatz eine Übung mit Drehbuch vor (LLH-2717): zwei Einlagen eines freien
 * Absenders, digital sofort und Funk nach einer Minute.
 */
export async function bereiteUebungVor(page: Page, einsatzId: string, name: string) {
  const drehbuch = await page.request.post('/api/exercise-scripts', {
    data: {
      format: 'lifeline-hub/drehbuch',
      version: 1,
      title: `${name} – Drehbuch`,
      cast: [{ role: 'Leitstelle', kind: 'leitstelle' }],
      injects: [
        {
          at_ms: 0,
          channel: 'digital',
          from: { name: 'Polizei' },
          text: 'Polizei: Brücke Bahnhofstraße gesperrt.',
          expect: ['meldung'],
        },
        {
          at_ms: 60_000,
          channel: 'funk',
          from: { name: 'Rettungsstaffel' },
          to: 'Abschnitt Nord',
          text: 'Rettungsstaffel: Kellerweg erreicht.',
          note: 'Bei Rückfrage: Treppenhaus überflutet.',
        },
      ],
    },
  });
  expect(drehbuch.ok(), await drehbuch.text()).toBe(true);
  const scriptId = ((await drehbuch.json()) as { id: number }).id;
  const uebung = await page.request.post(`/api/incidents/${einsatzId}/exercise`, {
    data: { script_id: scriptId, cast: [{ role: 'Leitstelle' }] },
  });
  expect(uebung.ok(), await uebung.text()).toBe(true);
}

/** Ein Einsatz der Art Übung mit {@link bereiteUebungVor}. Liefert die Einsatz-id. */
export async function uebungMitDrehbuch(page: Page, name: string): Promise<string> {
  const einsatz = await page.request.post('/api/incidents', {
    data: { bezeichnung: name, einsatzart: 'uebung' },
  });
  expect(einsatz.ok(), await einsatz.text()).toBe(true);
  const id = String(((await einsatz.json()) as { id: number }).id);
  await bereiteUebungVor(page, id, name);
  return id;
}
