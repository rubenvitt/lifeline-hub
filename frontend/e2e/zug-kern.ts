import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Loslassen eines Mauszugs erst nach dem festgehaltenen Zielstand (LLH-2588, LLH-2617).
 *
 * dnd-kit rechnet Ziel (`over`) und Versatz (`delta`) im Render nach der Bewegung aus und hält
 * sie für das Loslassen fest (`sensorContext.current`). Kommt `mouseup` unter Last vor diesem
 * Render an, endet der Zug über keinem Ziel oder mit dem Versatz der vorletzten Bewegung. Eine
 * Person lässt los, wenn sie das Ziel markiert oder die Karte am Ziel sieht; genau darauf wartet
 * der Test auch.
 */

/**
 * Wartet, bis das Ziel unter dem Zeiger markiert ist (`data-darueber="ja"`). `ziel` ist, worauf
 * der Zeiger zeigt: das Ziel selbst, etwas darin (Text der Karte) oder ein Rahmen darum (Paneel).
 * dnd-kit markiert immer nur ein Ziel, eine Markierung darüber oder darin ist es also.
 */
export async function erwarteZielMarkiert(ziel: Locator) {
  await expect(
    ziel.locator(
      'xpath=ancestor-or-self::*[@data-darueber="ja"] | descendant::*[@data-darueber="ja"]',
    ),
    'das Ziel unter dem Zeiger ist markiert',
  ).toHaveCount(1);
}

/** Lässt die Maus los, sobald das Ziel unter dem Zeiger markiert ist. */
export async function lasseLosUeber(page: Page, ziel: Locator) {
  await erwarteZielMarkiert(ziel);
  await page.mouse.up();
}

/** Mitte des Rahmens eines Elements in Seitenkoordinaten. */
export async function mitteVon(el: Locator): Promise<{ x: number; y: number }> {
  const b = await el.boundingBox();
  expect(b, 'das Element steht im Layout').not.toBeNull();
  return { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 };
}

/**
 * Freier Zug (ohne Ziel, nur Versatz): lässt los, sobald das gezogene Element um `versatz`
 * gegenüber `start` (Mitte vor dem Zug, `mitteVon`) verschoben steht. Das Element zeichnet den
 * Versatz in derselben Runde, in der dnd-kit ihn festhält.
 */
export async function lasseLosVersetzt(
  page: Page,
  gezogen: Locator,
  start: { x: number; y: number },
  versatz: { x: number; y: number },
) {
  await expect
    .poll(
      async () => {
        const jetzt = await mitteVon(gezogen);
        return Math.max(
          Math.abs(jetzt.x - start.x - versatz.x),
          Math.abs(jetzt.y - start.y - versatz.y),
        );
      },
      { message: 'das gezogene Element steht am Ziel des Zugs' },
    )
    .toBeLessThanOrEqual(1);
  await page.mouse.up();
}
