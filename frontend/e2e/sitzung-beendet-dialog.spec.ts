import { expect, request, test, type Page } from '@playwright/test';
import { anmeldenOhneStartseite } from './lageplan-kern';
import { ADMIN, ADMIN_PW } from './rollen-kern';

/*
 * LLH-1770 — Sitzung beendet: Anmeldung als Dialog über der Seite, das offene Formular bleibt.
 *
 * Eine halb erfasste Meldung, dann endet die Sitzung an der App vorbei (Logout aus einem eigenen
 * Anfragekontext mit demselben Cookie, wie ein serverseitiger Ablauf). Die Seite bemerkt es bei
 * der nächsten Prüfung (Tab wieder sichtbar) und legt „Sitzung beendet“ darüber. Nach der
 * Anmeldung derselben Person steht der Text noch im Formular und lässt sich senden.
 */

/** Bis zum Dialog „Sitzung beendet“ über der halb erfassten Meldung (Ablauf oben). */
async function sitzungEndetUeberMeldung(page: Page, baseURL: string | undefined) {
  await anmeldenOhneStartseite(page, ADMIN, ADMIN_PW);
  const angelegt = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Sitzung beendet ${Date.now()}` },
  });
  expect(angelegt.ok(), `Einsatz anlegen: ${angelegt.status()}`).toBe(true);
  const einsatzId = String(((await angelegt.json()) as { id: number }).id);

  await page.goto(`/einsaetze/${einsatzId}/meldungen`);
  await page.getByRole('button', { name: 'Meldung erfassen', exact: true }).click();
  const formular = page.getByRole('region', { name: 'Neue Meldung erfassen' });
  await expect(formular).toBeVisible();
  const inhalt = `Deich Nord durchfeuchtet ${Date.now()}`;
  await formular.getByLabel('Absender').fill('Florian Nord 1');
  await formular.getByLabel('Inhalt / Wortlaut').fill(inhalt);

  const dialog = await sitzungEndetAnDerAppVorbei(page, baseURL);
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/meldungen`));
  await expect(dialog.getByLabel('Benutzername')).toHaveValue(ADMIN);
  return { dialog, formular, inhalt, einsatzId };
}

/** Die Sitzung endet an der App vorbei; die offene Seite legt „Sitzung beendet“ darüber. */
async function sitzungEndetAnDerAppVorbei(page: Page, baseURL: string | undefined) {
  const fremd = await request.newContext({
    baseURL,
    storageState: await page.context().storageState(),
  });
  const aus = await fremd.post('/api/auth/logout');
  expect(aus.status(), await aus.text()).toBe(204);
  await fremd.dispose();

  // Der Tab wird wieder sichtbar: der AuthProvider prüft die Sitzung und findet keine.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const dialog = page.getByRole('dialog', { name: 'Sitzung beendet' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Eingaben auf dieser Seite bleiben erhalten.');
  return dialog;
}

test('die halb erfasste Meldung übersteht das Sitzungsende', async ({ page, baseURL }) => {
  const { dialog, formular, inhalt, einsatzId } = await sitzungEndetUeberMeldung(page, baseURL);
  await dialog.getByLabel('Passwort').fill(ADMIN_PW);
  await dialog.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(formular.getByLabel('Inhalt / Wortlaut')).toHaveValue(inhalt);
  await expect(formular.getByLabel('Absender')).toHaveValue('Florian Nord 1');

  await formular.getByRole('button', { name: 'Erfassen', exact: true }).click();
  await expect
    .poll(
      async () => {
        const r = await page.request.get(`/api/incidents/${einsatzId}/reports`);
        const liste = (await r.json()) as { inhalt: string }[];
        return liste.some((m) => m.inhalt === inhalt);
      },
      { timeout: 15_000 },
    )
    .toBe(true);
});

/*
 * LLH-2012 — Der Fokus bleibt im Dialog: Tab und Umschalt+Tab erreichen kein Element der
 * verdeckten Seite, auch nicht das offene Formular. Nur ein echter Browser belegt das; in jsdom
 * hält die Fokussperre von antd ohne Layout nichts für fokussierbar. Beim Umlauf darf der Fokus
 * kurz auf dem Dokument selbst stehen (`body`), wie in jedem Dialog vor der Browserleiste.
 */
test('Tab hält den Fokus im Dialog „Sitzung beendet“', async ({ page, baseURL }) => {
  const { dialog } = await sitzungEndetUeberMeldung(page, baseURL);
  await expect(dialog.getByLabel('Passwort')).toBeFocused();

  /** Wo der Fokus steht: im Dialog, auf dem Dokument oder auf einem Element der Seite. */
  const fokusOrt = () =>
    page.evaluate(() => {
      const aktiv = document.activeElement;
      if (!aktiv || aktiv === document.body) return 'dokument';
      const imDialog = [...document.querySelectorAll('[role="dialog"]')].some(
        (d) => d.textContent?.includes('Sitzung beendet') && d.contains(aktiv),
      );
      if (imDialog) return 'dialog';
      const name = aktiv.getAttribute('aria-label') ?? aktiv.textContent?.trim().slice(0, 40);
      return `seite: ${aktiv.tagName} ${name ?? ''}`;
    });

  // Zweimal durch den Dialog (Benutzername, Passwort, Anzeigen, Anmelden, Abmelden …) und zurück.
  for (const taste of ['Tab', 'Shift+Tab']) {
    const orte: string[] = [];
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press(taste);
      orte.push(await fokusOrt());
    }
    expect(
      orte.filter((o) => o.startsWith('seite')),
      taste,
    ).toEqual([]);
    expect(orte.filter((o) => o === 'dialog').length, taste).toBeGreaterThan(8);
  }
});

/*
 * LLH-2206 — Auch im Druck verdeckt: die undurchsichtige Maske ist ein Hintergrund und fehlt
 * ohne „Hintergrundgrafiken“. Unter „Sitzung beendet“ druckt deshalb nichts von der Seite, weder
 * die App ohne Druckwurzel noch ein Blatt mit Wurzel; der Dialog steht als Hinweis auf dem Blatt.
 * Die Form der Regeln pinnt `druck/druck.test.ts`.
 */
test('unter „Sitzung beendet“ druckt die Seite nicht mit', async ({ page, baseURL }) => {
  const { dialog, formular } = await sitzungEndetUeberMeldung(page, baseURL);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#root')).toBeHidden();
  await expect(formular).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Sitzung beendet');
});

test('unter „Sitzung beendet“ druckt auch eine Druckwurzel nicht', async ({ page, baseURL }) => {
  await anmeldenOhneStartseite(page, ADMIN, ADMIN_PW);
  const angelegt = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Sitzung beendet Druck ${Date.now()}` },
  });
  expect(angelegt.ok(), `Einsatz anlegen: ${angelegt.status()}`).toBe(true);
  const einsatzId = String(((await angelegt.json()) as { id: number }).id);

  await page.goto(`/einsaetze/${einsatzId}/etb/druck`);
  const wurzel = page.locator("[data-lfh='druckwurzel']");
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled({
    timeout: 30_000,
  });
  // Vorbedingung: ohne Abdeckung druckt die Wurzel.
  await page.emulateMedia({ media: 'print' });
  await expect(wurzel).toBeVisible();
  await page.emulateMedia({ media: 'screen' });

  const dialog = await sitzungEndetAnDerAppVorbei(page, baseURL);
  await page.emulateMedia({ media: 'print' });
  await expect(wurzel).toBeHidden();
  await expect(page.locator('#root')).toBeHidden();
  await expect(dialog).toBeVisible();
});
