import { expect, test, type Page } from '@playwright/test';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * LLH-2511: am Handy (390 px) kürzt ein langer Stellenname im Gerätekopf mit Auslassungszeichen und
 * läuft nicht in die Nachbarzelle „Kopplung noch …“. Gefunden am „Erkundungstrupp Mühlbach“ der
 * Übungslage (Bilder `docs/anwender/bilder/geraet-einheit/`). Geometrie, deshalb e2e: jsdom misst
 * keine Breiten.
 *
 * Gemessen wird der Name gegen seine eigene Zelle `kopf-stelle`, in `kompakt` und `komfortabel`
 * (`handschuh` bricht die rechte Gruppe ohnehin in eine eigene Zeile, `GeraeteKopf.tsx`). Die
 * Vorbedingung „der Name ist gekürzt“ hält fest, dass der Fall wirklich zu lang ist.
 *
 * Mutationsprobe: in `GeraeteKopf.tsx` am `<strong>` des Namens `overflow: 'hidden'` entfernt → der
 * Kasten bleibt nicht in der Zelle, der Text malt über „Kopplung noch …“, beide Dichten rot. Der
 * Stand vor LLH-2511 (nur `whiteSpace: 'nowrap'`) ist ebenso rot.
 */

const NAME = 'Erkundungstrupp Mühlbach-Oberdorf';

async function anlegen<T = { id: number }>(page: Page, pfad: string, data?: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, data === undefined ? {} : { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return (await antwort.json()) as T;
}

test('Gerätekopf am Handy: langer Stellenname kürzt in seiner Zelle (kompakt, komfortabel)', async ({
  page,
  browser,
}) => {
  await anmeldenAlsAdmin(page);
  const { id: e } = await anlegen(page, '/api/incidents', {
    bezeichnung: `E2E 2511 Kopf ${Date.now()}`,
  });
  const einheit = await anlegen(page, `/api/incidents/${e}/units`, { name: NAME });
  const kopplung = await anlegen<{ code: { code: string } }>(page, `/api/incidents/${e}/devices`, {
    ansicht: 'einheit',
    stelle_id: einheit.id,
    bezeichnung: `Handy ${NAME}`,
  });

  const kontext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const handy = await kontext.newPage();
  try {
    // Die erste Ladung startet kompakt; nur ein leerer Speicher wird belegt, damit die Wahl
    // „komfortabel“ unten den Reload überlebt.
    await handy.addInitScript((schluessel) => {
      if (localStorage.getItem(schluessel) === null) localStorage.setItem(schluessel, 'kompakt');
    }, 'lifeline-hub.dichte');
    await handy.goto(`/koppeln#${kopplung.code.code}`);
    await handy.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(handy).toHaveURL(new RegExp(`/geraet/${e}/auftraege$`));

    const kopf = handy.locator('[data-lfh="geraet-kopf"]');
    const name = kopf.locator('[data-lfh="kopf-stelle"] > strong');
    for (const dichte of ['kompakt', 'komfortabel']) {
      if (dichte !== 'kompakt') {
        await handy.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
        await handy.reload();
      }
      await expect(handy.locator('html')).toHaveAttribute('data-dichte', dichte);
      await expect(name).toHaveText(NAME);
      await expect(kopf.locator('[data-lfh="kopf-kopplungsende"]')).toBeVisible();
      const stand = await name.evaluate((n) => {
        const zelle = n.closest('[data-lfh="kopf-stelle"]')!.getBoundingClientRect();
        const ende = document
          .querySelector('[data-lfh="kopf-kopplungsende"]')!
          .getBoundingClientRect();
        const kasten = n.getBoundingClientRect();
        // Gemalt wird bis zum Ende des Textes, solange der Name nicht abschneidet: ein Kasten in
        // der Zelle allein belegt nichts, wenn der Text über ihn hinaus läuft.
        const bis =
          getComputedStyle(n).overflowX === 'visible' ? kasten.left + n.scrollWidth : kasten.right;
        return {
          gekuerzt: n.scrollWidth > n.clientWidth,
          // Rechte Kante des Namens innerhalb der Zelle; steht die Kopplung in derselben Zeile,
          // beginnt sie rechts davon.
          inZelle: bis <= zelle.right + 0.5,
          vorKopplung: ende.top >= kasten.bottom || bis <= ende.left + 0.5,
        };
      });
      expect(stand, `390 px, ${dichte}`).toEqual({
        gekuerzt: true,
        inZelle: true,
        vorKopplung: true,
      });
    }
  } finally {
    await kontext.close();
  }
});
