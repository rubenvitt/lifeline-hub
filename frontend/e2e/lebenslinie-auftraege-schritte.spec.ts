import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { erteile, sende, wireVor } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  drueckeBis,
  ladeInUmstaenden,
  liesKurz,
  sammle,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Die Schritte an Zeile und Akte eines Auftrags im echten Browser: Maße in jedem Zustand, Griffe,
// Doppeltipp. Was ein Schritt schreibt und welche Taste wann steht, prüft Vitest.

/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;

let konto: { benutzername: string; passwort: string };
/** Je Test ein Einsatz: Jeder nimmt sich seine Aufträge vor. */
const einsaetze: string[] = [];

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  await sende(page, `/api/users/${neu.id}`, { neue_oberflaeche: true }, 'PATCH');
  for (let n = 1; n <= 27; n++) {
    const { id } = await sende(page, '/api/incidents', {
      bezeichnung: `Übung Schritte ${n}`,
      einsatzart: 'uebung',
    });
    await mitgliedEintragen(page, String(id), neu.id, 'fuehrungspersonal');
    einsaetze.push(String(id));
  }
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const seite = (id: string, ziel = '') => `/einsaetze/${id}/auftraege${ziel}`;
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const TEXT = 'Zufahrt zur Verletztensammelstelle über die Nordseite freiräumen und offen halten.';

/**
 * Die Quittung liegt am Rechner auf der Schreibzeile, bis jemand weiterschreibt
 * (`lebenslinie/AGENTS.md`, „Der Platz der Quittung“). Nur dieses Paar: Sonst misst niemand die Akte,
 * solange die Quittung steht.
 */
const QUITTUNG_AUF_ZEILE =
  /^Abstand textarea\.ll-feld-eingabe „“ neben button\.ll-taste „Zurücknehmen[^“]*“: -\d+ statt 8$/;

/** Was jeder Test an der Akte braucht, in Hand, Licht und Breite. */
function beginne(page: Page, einsatz: string, umstaende: Umstaende) {
  const { hand, licht, breite } = umstaende;
  const akte = page.getByRole('complementary', { name: /^Auftrag \d+$/ });
  const fuss = akte.locator('.ll-akte-fuss');
  const isHandy = breite === 390 || breite === 844;
  const bildVon = (name: string) => bild(page, `${name}-${breite}-${hand}-${licht}`);
  return {
    akte,
    fuss,
    bildVon,
    anlegen: (mehr: Parameters<typeof erteile>[4]) =>
      erteile(page, einsatz, 12, TEXT, { frist_at: wireVor(-240), ...mehr }),
    lade: () => ladeInUmstaenden(page, seite(einsatz), umstaende),
    pruefe: async (name: string) => {
      await bildVon(name);
      await expect
        .poll(
          async () =>
            (await sammle(page, umstaende)).befunde.filter((b) => !QUITTUNG_AUF_ZEILE.test(b)),
          { message: name },
        )
        .toEqual([]);
      const tasten = await fuss.getByRole('button').count();
      if (isHandy) expect(tasten, `${name}: Tasten im Fuß`).toBeLessThanOrEqual(2);
    },
    oeffne: async (id: number) => {
      await ladeInUmstaenden(page, seite(einsatz, `?auftrag=${id}`), umstaende);
      await expect(akte).toContainText(TEXT);
      await liesKurz(akte);
    },
    waehle: async (name: string) => {
      await (isHandy ? page : fuss).getByRole('button', { name: 'Mehr' }).click();
      const punkt = page.getByRole('menuitem', { name });
      await liesKurz(punkt);
      await punkt.click();
    },
  };
}

for (const [i, umstaende] of (
  [
    { hand: 'hand', licht: 'tag', breite: 390 },
    { hand: 'hand', licht: 'nacht', breite: 390 },
    { hand: 'handschuh', licht: 'tag', breite: 390 },
    { hand: 'handschuh', licht: 'tag', breite: 844 },
    { hand: 'hand', licht: 'tag', breite: 820 },
    { hand: 'maus', licht: 'tag', breite: 1440 },
    { hand: 'maus', licht: 'nacht', breite: 1440 },
  ] satisfies Umstaende[]
).entries()) {
  const { hand, licht, breite } = umstaende;
  const fall = `${breite}, ${hand}, ${licht}`;

  test(`Zeile und Akte ohne Quittung: ${fall}`, async ({ page }) => {
    const { anlegen, lade, oeffne, akte, fuss, pruefe } = beginne(page, einsaetze[i], umstaende);
    const viele = await anlegen({
      an: ['Florian Nord 41-1', 'Florian Nord 41-2', 'Polizei Hafenwache'],
      prioritaet: 'dringend',
      mittel: '2 Kettensägen, Seilwinde',
      ort: 'Hafenstraße 5',
      ort_lat: 53.5436,
      ort_lon: 9.9663,
    });
    await anlegen({ an: ['Bauhof'], quittiert: 1 });
    await anlegen({ an: ['San-Zug 6'] });

    await lade();
    await expect(page.locator('.ll-zeilen-zeile')).toHaveCount(3);
    await pruefe('zeile');

    await oeffne(viele);
    await pruefe('quittung');
    if (breite === 1440) {
      const oben = await fuss
        .getByRole('button')
        .evaluateAll((t) => t.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(oben).size, 'Reihen im Fuß').toBe(1);
    }
    await akte.getByRole('region', { name: 'Empfänger' }).scrollIntoViewIfNeeded();
    await pruefe('quittung-empfaenger');
    await akte.getByRole('region', { name: 'Angaben' }).scrollIntoViewIfNeeded();
    await pruefe('quittung-angaben');
    // Einer scheitert: Was fehlt, steht da, und die Taste trägt nur noch ihn ein.
    let gescheitert = 0;
    await page.route('**/recipients/*/acknowledge', (route) =>
      gescheitert++ === 1
        ? route.fulfill({ status: 422, json: { error: 'Störung am Server' } })
        : route.fallback(),
    );
    await fuss.getByRole('button', { name: 'Alle quittieren' }).click();
    await expect(akte.getByRole('alert')).toContainText('2 von 3 Quittungen eingetragen');
    await pruefe('ablehnung');
    await page.unroute('**/recipients/*/acknowledge');
  });

  test(`Vollzug melden und abnehmen: ${fall}`, async ({ page }) => {
    const { anlegen, oeffne, akte, fuss, pruefe, bildVon } = beginne(
      page,
      einsaetze[13 + i],
      umstaende,
    );
    const einer = await anlegen({ an: ['Bauhof'], quittiert: 1 });

    await oeffne(einer);
    await fuss.getByRole('button', { name: 'Vollzug melden' }).click();
    const text = akte.getByRole('textbox', { name: 'Vollzugsmeldung' });
    await expect(text).toBeFocused();
    await bildVon('vollzug-offen');
    await expect(text).toBeInViewport({ ratio: 1 });
    await text.fill('Zufahrt ist frei, Einweiser steht.');
    await pruefe('vollzug');
    await page.context().setOffline(true);
    const melden = akte.getByRole('button', { name: 'Vollzug melden' });
    await expect(melden).toHaveAccessibleDescription(/ohne Netz/);
    await pruefe('vollzug-ohne-netz');
    await page.context().setOffline(false);
    await expect(melden).not.toHaveAccessibleDescription(/ohne Netz/);
    await melden.click();
    const abnehmen = fuss.getByRole('button', { name: 'Abnehmen' });
    await liesKurz(abnehmen);
    await pruefe('abnahme');
    await page.context().setOffline(true);
    await expect(akte.getByText('Ohne Verbindung nicht änderbar.')).toBeVisible();
    await pruefe('ohne-netz');
    await page.context().setOffline(false);
    await liesKurz(abnehmen);
    await abnehmen.click();
    await expect(abnehmen).toHaveCount(0);
    await expect(akte).toContainText('Abgenommen');
    await pruefe('abgenommen');
  });

  test(`Aufheben und berichtigen: ${fall}`, async ({ page }) => {
    const { anlegen, oeffne, waehle, akte, pruefe } = beginne(page, einsaetze[20 + i], umstaende);
    const weg = await anlegen({ an: ['San-Zug 6'] });
    await oeffne(weg);
    await waehle('Auftrag aufheben');
    const grund = akte.getByRole('textbox', { name: 'Grund' });
    await expect(grund).toBeFocused();
    await grund.fill('Sammelstelle ist verlegt.');
    await expect(akte.getByText(/Lässt sich nicht zurücknehmen/)).toBeVisible();
    await pruefe('aufheben');
    await akte.getByRole('button', { name: 'Auftrag aufheben' }).click();
    await expect(akte.getByRole('region', { name: 'Aufgehoben' })).toContainText(
      'Sammelstelle ist verlegt.',
    );
    await pruefe('aufgehoben');

    const neu = await anlegen({ an: ['Bauhof'] });
    await oeffne(neu);
    await waehle('Text und Empfänger berichtigen');
    await expect(akte.getByRole('textbox', { name: 'Auftrag' })).toBeFocused();
    await pruefe('berichtigen');
  });
}

for (const [i, [breite, hand]] of (
  [
    [390, 'handschuh'],
    [1440, 'maus'],
  ] as const
).entries())
  test(`ein Griff aus der Zeile, ein Doppeltipp trifft nur eine: ${breite}, ${hand}`, async ({
    page,
  }) => {
    const einsatz = einsaetze[7 + i];
    for (const n of [1, 2, 3])
      await erteile(page, einsatz, 60 - n, `Halle ${n} beheizen.`, { an: [`Trupp ${n}`] });
    await ladeInUmstaenden(page, seite(einsatz), { hand, licht: 'tag', breite });
    const offene = page.getByRole('button', { name: /^Quittung eintragen an Auftrag/ });
    await expect(offene).toHaveCount(3);
    await offene.first().dblclick();
    await expect(page.locator('.ll-quittung')).toContainText('Auftrag 1, Trupp 1 quittiert');
    await expect(offene).toHaveCount(2);
    await liesKurz(offene.first());
    await expect(offene).toHaveCount(2);
    await expect(page).toHaveURL(/\/auftraege$/);
    await bild(page, `zeile-quittiert-${breite}-${hand}`);
    // Und mit einem Griff zurück.
    await drueckeBis(
      page.locator('.ll-quittung').getByRole('button', { name: 'Zurücknehmen' }),
      () => expect(offene).toHaveCount(3, { timeout: 1000 }),
    );
  });

/**
 * Ein Doppeltipp, dessen zweiter Tipp in dem Bild kommt, in dem an der Stelle eine andere Taste liegt. So
 * trifft er sie auf jedem Rechner gleich früh. Liefert, was er traf.
 */
async function tippeDoppelt(taste: Locator) {
  await liesKurz(taste);
  await taste.scrollIntoViewIfNeeded();
  return taste.evaluate(
    (erste: HTMLButtonElement) =>
      new Promise<{ name: string; isRuhend: boolean }>((fertig) => {
        const { x, y, width, height } = erste.getBoundingClientRect();
        const schaue = () => {
          const jetzt = document
            .elementFromPoint(x + width / 2, y + height / 2)
            ?.closest<HTMLButtonElement>('button');
          if (!jetzt || jetzt === erste) return void requestAnimationFrame(schaue);
          const isRuhend = jetzt.getAttribute('aria-disabled') === 'true';
          jetzt.click();
          fertig({ name: jetzt.textContent ?? '', isRuhend });
        };
        erste.click();
        requestAnimationFrame(schaue);
      }),
  );
}

for (const [i, [breite, hand]] of (
  [
    [390, 'hand'],
    [820, 'handschuh'],
  ] as const
).entries())
  test(`ein Doppeltipp bei den Empfängern trifft nur einen: ${breite}, ${hand}`, async ({
    page,
  }) => {
    const einsatz = einsaetze[9 + i];
    const id = await erteile(page, einsatz, 30, TEXT, {
      an: [1, 2, 3, 4].map((n) => `Trupp ${n}`),
    });
    await ladeInUmstaenden(page, seite(einsatz, `?auftrag=${id}`), { hand, licht: 'tag', breite });
    const empfaenger = page
      .getByRole('complementary', { name: 'Auftrag 1' })
      .getByRole('region', { name: 'Empfänger' });
    const taste = (n: number) =>
      empfaenger.getByRole('button', { name: `Quittung eintragen für Trupp ${n}` });
    const gesendet: string[] = [];
    page.on('request', (r) => r.method() === 'POST' && gesendet.push(new URL(r.url()).pathname));

    // Über der Liste kommt die Zeile mit „Zurücknehmen“ dazu: Der zweite rückt an die Stelle des dritten.
    expect(await tippeDoppelt(taste(3))).toEqual({
      name: 'Quittung eintragen für Trupp 2',
      isRuhend: true,
    });
    await bild(page, `empfaenger-doppelt-${breite}-${hand}`);
    await expect(empfaenger).toContainText('1 von 4 quittiert');
    await expect(taste(2)).toBeEnabled();
    expect(gesendet.filter((p) => p.endsWith('/acknowledge'))).toHaveLength(1);
    // Ein gewollter Druck auf den nächsten geht nicht verloren.
    await taste(2).click();
    await expect(empfaenger).toContainText('2 von 4 quittiert');
  });

test('eine abgelaufene Erledigungsfrist wird auf der offenen Seite rot', async ({ page }) => {
  const einsatz = einsaetze[11];
  await erteile(page, einsatz, 30, TEXT, {
    an: ['Bauhof'],
    quittiert: 1,
    erledigungsfrist_at: wireVor(-0.25),
  });
  // Was vor dem Live-Strom geschieht, käme nicht an.
  const strom = page.waitForResponse(
    (r) => r.url().endsWith(`/api/incidents/${einsatz}/live`) && r.status() === 200,
  );
  await ladeInUmstaenden(page, seite(einsatz), { hand: 'hand', licht: 'tag', breite: 390 });
  await strom;
  const zeile = page.locator('.ll-zeilen-zeile');
  await expect(zeile).toContainText('erledigen bis');
  await expect(zeile).not.toContainText('überfällig');
  // Der Server sieht alle 30 s nach.
  await expect(zeile).toContainText('Vollzug überfällig', { timeout: 60_000 });
});

test('der Vollzugstext hält einen Wechsel der Frage aus', async ({ page }) => {
  const einsatz = einsaetze[12];
  const id = await erteile(page, einsatz, 30, TEXT, { an: ['Bauhof'], quittiert: 1 });
  await erteile(page, einsatz, 20, 'Halle beheizen.', { an: ['Bauhof'] });
  await ladeInUmstaenden(page, seite(einsatz, `?auftrag=${id}`), {
    hand: 'maus',
    licht: 'tag',
    breite: 1440,
  });
  const akte = page.getByRole('complementary', { name: 'Auftrag 1' });
  await expect(akte).toContainText(TEXT);
  await liesKurz(akte);
  await akte.getByRole('button', { name: 'Vollzug melden' }).click();
  const text = akte.getByRole('textbox', { name: 'Vollzugsmeldung' });
  await text.fill('Zufahrt ist frei');
  await page.getByRole('button', { name: /^Quittung fehlt/ }).click();
  await expect(page).toHaveURL(/frage=quittung/);
  await expect(text).toHaveValue('Zufahrt ist frei');
});
