import { expect, test, type Page } from '@playwright/test';
import { anmeldenAlsAdmin } from './rollen-kern';
import { durchreichen } from './netz-kern';

/**
 * Zeitfelder nehmen eine getippte taktische Uhrzeit mit Enter an (LLH-1077, Spec `zeiteingabe`,
 * „Eingabe als Text“ und „Richtung nach Feldart“), gegen den echten Server: das ETB-Feld
 * „Zeit“, die Auftragsfrist und „Im Einsatz seit“ beim Schichtbeginn der Ablösung.
 *
 * Getippt wird eine Uhrzeit ohne Tag („HHMM“) relativ zu jetzt, damit der Test zu jeder Tageszeit
 * dasselbe prüft: eine Ereigniszeit vor jetzt fällt kurz nach Mitternacht auf gestern, eine Frist
 * nach jetzt kurz vor Mitternacht auf morgen; erwartet wird in beiden Fällen genau der Zeitpunkt,
 * aus dem die Uhrzeit stammt. Browser in Europe/Berlin, wie die Anzeigezone ohne Org-Zone.
 *
 * In der Nacht, in der die Sommerzeit endet, gibt es 02:00–02:59 zweimal. Eine getippte Uhrzeit
 * daraus gilt im Ereignisfeld beim letzten Mal, das nicht nach jetzt liegt, im Fristfeld beim
 * ersten Mal, das nicht vor jetzt liegt (Spec `zeiteingabe`, „Richtung nach Feldart“, LLH-1471,
 * LLH-1474). Die Abstände zu jetzt bleiben deshalb unter einer Stunde abzüglich der Toleranz von
 * 5 min: Dann ist das andere Mal derselben Uhrzeit nie das gewählte, und der Test erwartet in jeder
 * Stunde des Jahres genau den Zeitpunkt, aus dem er die Uhrzeit gebildet hat. Den Fall selbst prüft
 * der letzte Test mit gestellter Uhr.
 */

test.use({ timezoneId: 'Europe/Berlin' });

const ZONE = 'Europe/Berlin';

/** Ein Zeitpunkt `minuten` von jetzt, auf die Minute abgeschnitten. */
function umJetzt(minuten: number): Date {
  const d = new Date(Date.now() + minuten * 60_000);
  d.setUTCSeconds(0, 0);
  return d;
}

/** Die Uhrzeit als „HHMM“ in der Anzeigezone, so wie sie diktiert würde. */
function hhmm(d: Date): string {
  const teile = new Intl.DateTimeFormat('de-DE', {
    timeZone: ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const teil = (typ: string) => teile.find((t) => t.type === typ)!.value;
  return `${teil('hour')}${teil('minute')}`;
}

/** Drahtformat des Servers: UTC ohne Zonenkennung. */
function draht(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

async function neuerEinsatz(page: Page, name: string): Promise<number> {
  const r = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E ${name} ${Date.now()}` },
  });
  expect(r.ok(), `POST /api/incidents: ${r.status()} ${await r.text()}`).toBeTruthy();
  return ((await r.json()) as { id: number }).id;
}

test('ETB-Feld „Zeit“: HHMM + Enter übernimmt ohne Maus, der Eintrag trägt die Zeit', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await neuerEinsatz(page, 'Zeit-Feld');
  await page.goto(`/einsaetze/${einsatzId}/etb`);
  // Lage: Von und An tragen die Vorgabe (Change `kwc2yszv-etb-neuentwurf`).
  await page
    .getByRole('radiogroup', { name: 'Typ des Eintrags' })
    .getByRole('radio', { name: 'Lage' })
    .click();
  const inhalt = `Lage ruhig ${Date.now()}`;
  const feld = page.getByPlaceholder('Inhalt …');
  await feld.fill(inhalt);

  const zeit = umJetzt(-20);
  const zeitFeld = page.getByRole('textbox', { name: 'Zeit' });
  await zeitFeld.fill(hhmm(zeit));
  await zeitFeld.press('Enter');
  // Übernommen: Enter springt in den Inhalt, das Feld zeigt die Zeit (vor Mitternacht als DTG),
  // der Knopf nennt den Nachtrag.
  await expect(feld).toBeFocused();
  await expect(zeitFeld).toHaveValue(
    new RegExp(`^(${hhmm(zeit)}|\\d{2}${hhmm(zeit)}[a-zä]{3}\\d{2})$`),
  );

  await page.getByRole('button', { name: /^Erfassen als / }).click();
  await expect(feld).toHaveValue('');
  const r = await page.request.get(`/api/incidents/${einsatzId}/etb`);
  const eintrag = ((await r.json()) as { inhalt: string; ereigniszeit: string }[]).find(
    (e) => e.inhalt === inhalt,
  );
  expect(eintrag, 'Eintrag gespeichert').toBeTruthy();
  expect(eintrag!.ereigniszeit).toBe(draht(zeit));
});

test('Auftragsfrist: HHMM + Enter übernimmt die Frist und erteilt den Auftrag', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await neuerEinsatz(page, 'Auftragsfrist');
  await page.goto(`/einsaetze/${einsatzId}/auftraege`);
  await page.getByRole('button', { name: 'Auftrag erteilen' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Auftrag erteilen' });
  await expect(dialog).toBeVisible();
  const empfaenger = dialog.getByRole('combobox', { name: 'Empfänger' });
  await empfaenger.fill('EA Nord');
  await empfaenger.press('Enter');
  const text = `Hydrant freilegen ${Date.now()}`;
  await dialog.getByLabel('Auftrag / Was').fill(text);

  const frist = umJetzt(40);
  const feld = dialog.getByRole('textbox', { name: 'Frist (Quittung/Vollzug)' });
  await feld.fill(hhmm(frist));
  // Enter übernimmt die Frist und sendet ab (Erfassungs-Norm).
  await feld.press('Enter');
  await expect(dialog).toBeHidden();

  const r = await page.request.get(`/api/incidents/${einsatzId}/tasks`);
  const auftrag = ((await r.json()) as { auftrag_text: string; frist_at: string | null }[]).find(
    (a) => a.auftrag_text === text,
  );
  expect(auftrag, 'Auftrag gespeichert').toBeTruthy();
  expect(auftrag!.frist_at).toBe(draht(frist));
});

test('Ablösung: „Im Einsatz seit“ HHMM + Enter beginnt die Schicht zu dieser Zeit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await neuerEinsatz(page, 'Ablösung Zeit');
  const basis = `/api/incidents/${einsatzId}`;
  const sende = async (methode: 'post' | 'put', pfad: string, data: unknown, was: string) => {
    const antwort = await page.request[methode](`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  // Ohne Vorgabe beginnt mit dem Eintreffen keine Schicht (Spec `kraefte-abloesung`).
  await sende('put', 'reliefs/shift-model', { schichtmodell: null }, 'keine Vorgabe');
  const einheit = await sende('post', 'units', { name: 'Florian Süd' }, 'Einheit');
  const beginn = umJetzt(-30);
  await sende(
    'post',
    `units/${einheit.id}/timeline`,
    { art: 'eintreffen', zeitpunkt_at: draht(new Date(beginn.getTime() - 30 * 60_000)) },
    'Eintreffen',
  );

  await page.goto(`/einsaetze/${einsatzId}/abloesung`);
  await page.getByRole('radio', { name: /^Ohne Schicht/ }).click();
  await page
    .getByRole('region', { name: 'Einheiten ohne Schicht' })
    .getByRole('button', { name: 'Schicht beginnen für Florian Süd' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Schicht beginnen' });
  await expect(dialog.getByTitle('Florian Süd', { exact: true })).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Schichtlänge' }).fill('6');

  const feld = dialog.getByRole('textbox', { name: 'Im Einsatz seit' });
  await feld.fill(hhmm(beginn));
  await feld.press('Enter');
  await expect(dialog).toBeHidden();

  const r = await page.request.get(`${basis}/reliefs`);
  const schicht = ((await r.json()) as { einheit_name: string; beginn_at: string }[]).find(
    (s) => s.einheit_name === 'Florian Süd',
  );
  expect(schicht, 'Schicht angelegt').toBeTruthy();
  expect(schicht!.beginn_at).toBe(draht(beginn));
});

test('doppelte Stunde: „0247“ um 02:50 Winterzeit ist im Ereignisfeld drei Minuten her', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await neuerEinsatz(page, 'Doppelte Stunde');

  // Gestellte Uhr: 25.10.2026, 02:50 Winterzeit. 02:47 gab es eine Stunde vorher schon einmal.
  const gestellt = Date.parse('2026-10-25T01:50:00Z');
  const echtAb = Date.now();
  await page.clock.install({ time: gestellt });
  // `serverJetzt` misst die Serveruhr am `Date`-Header; stünde dort die echte Zeit, rechnete die
  // Seite die gestellte Uhr zurück. Die Antworten tragen deshalb die gestellte Zeit. Der Live-Strom
  // (`EventSource`) misst nicht und bleibt offen, er geht unverändert durch. Nur der Pfad `/api/`:
  // `**/api/**` träfe auch die Module unter `src/api/`, die der Dev-Server ausliefert.
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      if (route.request().headers()['accept']?.includes('text/event-stream')) {
        await route.continue();
        return;
      }
      // Der Umweg über `route.fetch` ist Netz, nicht Prüfgegenstand: reißt der Dev-Server die
      // Verbindung ab, bekommt die Seite den Abriss wie im echten Netz (Abfragen wiederholen sich,
      // `queryClient.ts`), statt dass der Handler den Test beendet. In der CI (alpha 8115b5ae)
      // endeten sieben gleichzeitige Startabfragen nach einem Neuladen mit `read ECONNRESET`.
      let antwort;
      try {
        antwort = await durchreichen(route);
      } catch {
        await route.abort('connectionreset').catch(() => {});
        return;
      }
      const jetzt = new Date(gestellt + (Date.now() - echtAb));
      await route.fulfill({
        response: antwort,
        headers: { ...antwort.headers(), date: jetzt.toUTCString() },
      });
    },
  );

  await page.goto(`/einsaetze/${einsatzId}/etb`);
  await page
    .getByRole('radiogroup', { name: 'Typ des Eintrags' })
    .getByRole('radio', { name: 'Lage' })
    .click();
  const inhalt = `Doppelte Stunde ${Date.now()}`;
  const feld = page.getByPlaceholder('Inhalt …');
  await feld.fill(inhalt);
  const zeitFeld = page.getByRole('textbox', { name: 'Zeit' });
  await zeitFeld.fill('0247');
  await zeitFeld.press('Enter');
  // Derselbe Tag, also ohne Tag im Feld.
  await expect(zeitFeld).toHaveValue('0247');

  await page.getByRole('button', { name: /^Erfassen/ }).click();
  await expect(feld).toHaveValue('');
  const r = await page.request.get(`/api/incidents/${einsatzId}/etb`);
  const eintrag = ((await r.json()) as { inhalt: string; ereigniszeit: string }[]).find(
    (e) => e.inhalt === inhalt,
  );
  expect(eintrag, 'Eintrag gespeichert').toBeTruthy();
  // Die zweite 02:47 (Winterzeit), nicht die erste eine Stunde früher (00:47 UTC).
  expect(eintrag!.ereigniszeit).toBe('2026-10-25 01:47:00');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
