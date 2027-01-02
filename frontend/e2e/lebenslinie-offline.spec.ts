import { expect, request, test, type Locator, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drueckeBis, ladeInUmstaenden, trageEin, type Umstaende } from './lebenslinie-kern';
import { oeffneAbmeldenRueckfrage, oeffneMenue } from './menue-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

// Die Kräfteseite des neuen Rahmens ohne Netz: Kaltstart, lesbar und als alt gekennzeichnet, die
// Rückmeldung vorgemerkt, alles andere vorher gesperrt. Dass der Rahmen selbst ohne Netz startet,
// prüft `neuer-rahmen-offline.spec.ts`; Muster und Vorbedingungen wie in `lagebild-offline.spec.ts`:
// Prod-Bundle, der Stand liegt nachweislich auf der Platte, `/api/health` scheitert.

const bundleFehlt = !existsSync(fileURLToPath(new URL('../dist/sw.js', import.meta.url)));
const lauf = process.env.LIFELINE_E2E_LAUF;
const backendUrl = lauf
  ? `http://127.0.0.1:${(JSON.parse(lauf) as { backendPort: number }).backendPort}`
  : '';

test.use({ baseURL: backendUrl || undefined });
test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

const OHNE_VERBINDUNG = /Ohne Verbindung nicht änderbar/;
/** Jeder Stand ist dann älter als die Zeit, in der die App nicht neu fragt. */
const PAUSE_MS = 5 * 60_000;

let admin: Page;
let konto: Konto;
let einsatz: string;

const post = async (pfad: string, data: object) => {
  const r = await admin.request.post(pfad, { data });
  expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
  return ((await r.json()) as { id: number }).id;
};
const api = (rest: string) => `/api/incidents/${einsatz}/${rest}`;
const kraefte = () => `/einsaetze/${einsatz}/kraefteuebersicht`;

test.beforeAll(async ({ browser }) => {
  admin = await browser.newPage();
  await anmeldenAlsAdmin(admin, { startseite: false });
  konto = await benutzerAnlegen(admin, 'fuehrungskraft');
  const schalter = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
});
test.afterAll(() => admin?.close());

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000);
  einsatz = String(
    await post('/api/incidents', { bezeichnung: 'Übung Funkloch', einsatzart: 'uebung' }),
  );
  await mitgliedEintragen(admin, einsatz, konto.id, 'einsatzleitung');
  const abschnitt_id = await post(api('sectors'), { name: 'Abschnitt Nord' });
  const trupp = await post(api('units'), { name: 'Trupp Logistik', abschnitt_id });
  for (const pfad of [
    `units/${trupp}/vehicles/${await post(api('vehicles'), { adhoc: { funkrufname: 'Musterstadt 83-1' } })}`,
    `units/${trupp}/personnel/${await post(api('personnel'), { adhoc: { name: 'Exempel, Tim' } })}`,
  ]) {
    const r = await admin.request.put(api(pfad));
    expect(r.ok(), await r.text()).toBe(true);
  }
  await benachrichtigungenQuittieren(konto);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});
test.afterEach(({ context }) => context.setOffline(false));

/** Liest aus einer Datenbank der App; `null`, solange es sie oder den Speicher nicht gibt. */
const readDb = (page: Page, db: string, speicher: string) =>
  page.evaluate(
    ([name, store]) =>
      new Promise<string | null>((fertig) => {
        const anfrage = indexedDB.open(name);
        anfrage.onerror = () => fertig(null);
        anfrage.onsuccess = () => {
          const offen = anfrage.result;
          const ende = (wert: string | null) => {
            offen.close();
            fertig(wert);
          };
          if (!offen.objectStoreNames.contains(store)) return ende(null);
          const lesen = offen.transaction(store).objectStore(store).getAll();
          lesen.onerror = () => ende(null);
          lesen.onsuccess = () => ende(JSON.stringify(lesen.result));
        };
      }),
    [db, speicher] as const,
  );
const readStand = async (page: Page) => (await readDb(page, 'lifeline-lagebild', 'stand')) ?? '';
const countVorgemerkt = async (page: Page) =>
  (JSON.parse((await readDb(page, 'lifeline-offline', 'schreibaktionen')) ?? '[]') as unknown[])
    .length;

/**
 * Kräfteseite mit Netz geöffnet, bis ihr Inhalt auf der Platte liegt; dann Netz weg, alte Seite zu,
 * und die App startet nach einer Pause neu.
 */
async function startOhneNetz(page: Page, u: Umstaende): Promise<Page> {
  await ladeInUmstaenden(page, kraefte(), u);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Zuständig wird er erst für eine Seite, die nach seiner Aktivierung lädt.
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
      timeout: 30_000,
    })
    .toBe(true);
  await expect(
    page.locator('.ll-einheit-name').filter({ hasText: 'Trupp Logistik' }),
  ).toBeAttached();
  // Der Inhalt, nicht nur der Schlüssel: Die Liste kann noch von vor dem Säen dort liegen.
  for (const inhalt of ['Trupp Logistik', 'Musterstadt 83-1', 'Exempel, Tim', 'Abschnitt Nord'])
    await expect.poll(() => readStand(page), { timeout: 20_000 }).toContain(inhalt);

  await page.context().setOffline(true);
  expect(
    await page.evaluate(() =>
      fetch('/api/health', { cache: 'no-store' }).then(
        () => 'beantwortet',
        () => 'scheitert',
      ),
    ),
  ).toBe('scheitert');
  const app = await page.context().newPage();
  await app.setViewportSize(page.viewportSize()!);
  await page.close();
  await app.clock.install({ time: new Date(Date.now() + PAUSE_MS) });
  await app.goto(kraefte());
  await expectNeuerRahmen(app);
  return app;
}

const expectNeuerRahmen = async (app: Page) => {
  await expect(app.locator('[data-lfh="ll-rahmen-kopf"]')).toBeVisible();
  await expect(app.locator('[data-lfh="rahmen-kopf"]')).toHaveCount(0);
};
const expectGesperrt = async (ziel: Locator) => {
  await expect(ziel).toHaveAttribute('aria-disabled', 'true');
  await expect(ziel).toHaveAccessibleDescription(OHNE_VERBINDUNG);
};
/** Im Menü steht der Grund unter dem Namen. */
const expectPunktGesperrt = async (punkt: Locator) => {
  await expect(punkt).toHaveAttribute('aria-disabled', 'true');
  await expect(punkt).toContainText(OHNE_VERBINDUNG);
};
const akteVon = (app: Page, name: string) => app.getByRole('complementary', { name });
const nichtAktuell = (app: Page) => app.locator('.ll-kraefte').getByText('nicht aktuell').first();

async function openTrupp(app: Page) {
  const block = app
    .locator('.ll-tafel')
    .getByRole('button', { name: 'Trupp Logistik', exact: true });
  await expect(app.locator('.ll-einheit-name').first()).toBeAttached();
  const zu = app.locator(".ll-tafel-klappe[aria-expanded='false']", { hasText: 'Abschnitt Nord' });
  if (await zu.count()) await zu.click();
  await block.click();
  return akteVon(app, 'Trupp Logistik');
}

async function merkeRueckmeldungVor(app: Page) {
  await (await openTrupp(app)).getByRole('button', { name: 'Rückmeldung eintragen' }).click();
  const akte = akteVon(app, 'Rückmeldung Trupp Logistik');
  await expect(akte.locator('.ll-akte-fuss')).toContainText('wird vorgemerkt und später gesendet');
  await trageEin(akte, 'Rückmeldung eintragen');
  await expect(app.getByRole('status', { name: 'Quittung' })).toHaveText(
    'Offline vorgemerkt: Rückmeldung von Trupp Logistik',
  );
  await expect.poll(() => countVorgemerkt(app)).toBe(1);
}

for (const u of [
  { breite: 1440, hand: 'maus', licht: 'tag' },
  { breite: 390, hand: 'hand', licht: 'tag' },
] satisfies Umstaende[])
  test(`Kaltstart ohne Netz: lesbar und nicht aktuell, die Rückmeldung vorgemerkt, alles andere gesperrt: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    const app = await startOhneNetz(page, u);
    await expect(nichtAktuell(app)).toBeVisible({ timeout: 30_000 });
    const akte = await openTrupp(app);
    await expect(akte).toContainText('Musterstadt 83-1');
    await expect(akte).toContainText('Exempel, Tim');

    // Alles aufgeklappt: Was sich noch drücken lässt, schreibt nicht oder wird vorgemerkt.
    const zu = akte.locator('details:not([open]) > summary');
    while (await zu.count()) await zu.last().click();
    const frei = await akte
      .getByRole('button')
      .and(akte.locator('button:not([aria-disabled="true"])'))
      .allInnerTexts();
    const isHandy = u.breite === 390;
    expect(frei.map((t) => t.replace(/\s+/g, ' '))).toEqual(
      // „Zu den Tasten“ springt nur zum Fuß und schreibt nichts (LLH-2708).
      isHandy
        ? ['Zu den Tasten', '‹ zurück', 'Mehr', 'Rückmeldung eintragen']
        : ['Zu den Tasten', 'Schließen', 'Rückmeldung eintragen'],
    );
    for (const taste of await akte.locator('button[aria-disabled="true"]').all())
      await expectGesperrt(taste);
    if (isHandy) {
      await akte.getByRole('button', { name: 'Mehr' }).click();
      const eintraege = app.getByRole('menuitem');
      await expect(eintraege).not.toHaveCount(0);
      for (const eintrag of await eintraege.all()) await expectPunktGesperrt(eintrag);
      await app.keyboard.press('Escape');
    }
    await akte.getByRole('button', { name: /Schließen|zurück/ }).click();

    // Am Handy steht auch eine gesperrte Haupttaste unter „Mehr“.
    const ort = app.locator('.ll-ort');
    if (!isHandy) await expectGesperrt(ort.getByRole('button', { name: 'Einheit bilden' }));
    await ort.getByRole('button', { name: 'Mehr', exact: true }).click();
    for (const name of [
      ...(isHandy ? ['Einheit bilden'] : []),
      'Personal holen',
      'In Lagebericht übernehmen',
    ])
      await expectPunktGesperrt(app.getByRole('menuitem', { name }));
    await app.keyboard.press('Escape');

    await merkeRueckmeldungVor(app);

    // Inzwischen schreiben andere; mit dem Netz kommt beides von selbst, und der Rahmen bleibt.
    await post(api('units'), { name: 'Trupp von nebenan' });
    await app.context().setOffline(false);
    await expect.poll(() => countVorgemerkt(app), { timeout: 60_000 }).toBe(0);
    await expect(nichtAktuell(app)).toHaveCount(0, { timeout: 60_000 });
    // Der Fokus steht nach dem Formular wieder an der Einheit: Dann rückt die Tafel nicht von selbst.
    // Eine oder zwei: Kommt der Stand nach der eigenen Rückmeldung erst, wenn die Tafel schon hält,
    // wartet auch der Trupp, der damit seinen Platz wechselt (`umgehaengt` in useGehalteneTafel).
    // Unter Last gesehen, alpha-Lauf 52644953282. Ohne Zeichenklasse: `]` beendete den Selektor.
    await app.getByRole('button', { name: /^(1 Änderung|2 Änderungen) übernehmen$/ }).click();
    await expect(
      app.locator('.ll-einheit-name').filter({ hasText: 'Trupp von nebenan' }),
    ).toBeAttached();
    await expectNeuerRahmen(app);
    const meldungen = (await (await admin.request.get(api('reports'))).json()) as {
      inhalt: string;
      einheit_id: number;
    }[];
    expect(meldungen.map((m) => m.inhalt)).toEqual(['Lage unverändert']);
    await expect(await openTrupp(app)).toContainText('Lage unverändert');
  });

for (const u of [
  { breite: 1440, hand: 'maus', licht: 'tag' },
  { breite: 390, hand: 'hand', licht: 'tag' },
] satisfies Umstaende[])
  test(`„Eintragen“ ohne Netz: Beiseitegelegtes ist nach dem Neuladen da, Eintrag und Berichtigung sind vorgemerkt: ${u.breite}`, async ({
    page,
  }) => {
    const teile = (p: Page) => ({
      text: p.getByRole('textbox', { name: 'Text', exact: true }),
      von: p.getByRole('combobox', { name: 'Von', exact: true }),
      quittung: p.getByRole('status', { name: 'Quittung' }),
      senden: p.locator('.ll-rahmen-unten .ll-taste').filter({ hasText: /^Eintragen/ }),
      taste: (name: string) => p.getByRole('button', { name, exact: true }),
    });
    const openFelder = async (p: Page) => {
      const knopf = p.locator('[data-ll-oeffnet="eintragen"]');
      // Kurz nach dem letzten Druck nimmt auch dieser Knopf keinen an.
      await expect(async () => {
        if (u.breite < 1366 && (await knopf.getAttribute('aria-expanded')) === 'false')
          await knopf.click();
        await expect(teile(p).text).toBeVisible({ timeout: 100 });
      }).toPass({ intervals: [150] });
    };
    const layAside = async (p: Page) => {
      const { taste, text } = teile(p);
      if (!(await taste('Neuer Eintrag').isVisible())) await taste('Dazu').click();
      await taste('Neuer Eintrag').click();
      await expect(text).toHaveValue('');
    };
    /** Auf dem Gerät vorgemerkt, für den Server noch nicht da. */
    const readVorgemerkt = async (p: Page) =>
      (
        JSON.parse((await readDb(p, 'lifeline-offline', 'ausstehend')) ?? '[]') as {
          eintrag: { inhalt: string; berichtigt_eintrag_id?: number };
        }[]
      ).map(({ eintrag }) => [eintrag.inhalt, eintrag.berichtigt_eintrag_id ?? null]);
    interface Eintrag {
      id: number;
      inhalt: string;
      typ: string;
      berichtigt_eintrag_id: number | null;
    }
    const readEtb = async () => (await (await admin.request.get(api('etb'))).json()) as Eintrag[];

    // Mit Netz begonnen: ein eigener Eintrag, seine Berichtigung und ein dritter liegen beiseite.
    await ladeInUmstaenden(page, kraefte(), u);
    await openFelder(page);
    const vorher = teile(page);
    await vorher.von.fill('EA Nord');
    await page.getByRole('combobox', { name: 'An', exact: true }).fill('ELW 1');
    await vorher.text.fill('Pegel 3,50 m');
    await vorher.senden.click();
    await drueckeBis(vorher.taste('Berichtigen'), () =>
      expect(vorher.quittung).toHaveText('', { timeout: 1000 }),
    );
    await vorher.text.fill('Pegel 3,60 m');
    await layAside(page);
    await vorher.text.fill('Straße gesperrt');
    await layAside(page);
    const eigener = (await readEtb()).find((e) => e.inhalt === 'Pegel 3,50 m')!.id;

    const app = await startOhneNetz(page, u);
    const { text, von, quittung, senden, taste } = teile(app);
    await openFelder(app);
    await taste('2 beiseite').click();
    await app
      .getByRole('list', { name: 'Beiseite' })
      .getByRole('button', { name: /Pegel 3,60 m.* Zurückholen/ })
      .click();
    await expect(text).toHaveValue('Pegel 3,60 m');
    await senden.click();
    await expect(quittung).toHaveText('Vorgemerkt, noch nicht gesendet');
    // Ohne Nummer gibt es nichts zu berichtigen.
    await expect(taste('Berichtigen')).toHaveCount(0);
    // Am Handy geht das Blatt nach dem Eintragen zu, am Rechner bleiben die Felder stehen.
    if (u.breite < 1366) {
      await expect(text).toHaveCount(0);
      await openFelder(app);
    }
    await von.fill('EA Nord');
    await app.getByRole('combobox', { name: 'An', exact: true }).fill('ELW 1');
    await text.fill('Damm hält');
    // Kurz nach dem ersten Druck nimmt die Taste keinen zweiten an.
    await expect(async () => {
      await senden.click();
      expect(
        await text.evaluateAll((el) => el.map((t) => (t as HTMLTextAreaElement).value)),
      ).not.toContain('Damm hält');
    }).toPass({ intervals: [150] });
    const erwartet = [
      ['Pegel 3,60 m', eigener],
      ['Damm hält', null],
    ];
    await expect.poll(() => readVorgemerkt(app)).toEqual(erwartet);

    // Noch ein Neuladen in der Funkstille: Vorgemerktes und Beiseitegelegtes bleiben.
    await app.reload();
    await openFelder(app);
    await expect(taste('1 beiseite')).toBeVisible();
    expect(await readVorgemerkt(app)).toEqual(erwartet);
    const vomServer = (await readEtb()).map((e) => e.inhalt);
    expect(vomServer).not.toContain('Pegel 3,60 m');

    await app.context().setOffline(false);
    await expect.poll(() => readVorgemerkt(app), { timeout: 60_000 }).toEqual([]);
    const neu = (await readEtb()).filter((e) => e.id !== eigener);
    expect(neu.filter((e) => ['Pegel 3,60 m', 'Damm hält'].includes(e.inhalt))).toHaveLength(2);
    expect(neu.find((e) => e.inhalt === 'Pegel 3,60 m')).toMatchObject({
      typ: 'berichtigung',
      berichtigt_eintrag_id: eigener,
    });
    expect(neu.map((e) => e.inhalt)).not.toContain('Straße gesperrt');
    await taste('1 beiseite').click();
    await expect(text).toHaveValue('Straße gesperrt');
  });

const MAUS = { breite: 1440, hand: 'maus', licht: 'tag' } satisfies Umstaende;

test('Geht das Netz bei offenem Formular weg, bleibt seine Taste über der Zeitlinie', async ({
  page,
}) => {
  await ladeInUmstaenden(page, kraefte(), MAUS);
  await (await openTrupp(page)).getByRole('button', { name: 'Rückmeldung eintragen' }).click();
  const taste = akteVon(page, 'Rückmeldung Trupp Logistik')
    .locator('.ll-akte-fuss')
    .getByRole('button', { name: 'Rückmeldung eintragen' });
  const readLuft = async () => {
    const [t, unten] = await Promise.all([
      taste.boundingBox(),
      page.locator('.ll-rahmen-unten').boundingBox(),
    ]);
    return unten!.y - (t!.y + t!.height);
  };
  expect(await readLuft()).toBeGreaterThanOrEqual(0);

  await page.context().setOffline(true);
  // Die Betriebszeile schiebt den ganzen Rahmen tiefer.
  await expect(page.getByText('Offline — keine Verbindung zum Server.')).toBeVisible();
  await expect.poll(readLuft).toBeGreaterThanOrEqual(0);
});

test('Abmelden ohne Netz: Der Stand ist vom Gerät, die vorgemerkte Rückmeldung bleibt', async ({
  page,
}) => {
  const app = await startOhneNetz(page, MAUS);
  await merkeRueckmeldungVor(app);
  const knopf = app
    .locator('[data-lfh="ll-rahmen-kopf"]')
    .getByRole('button', { name: 'Benutzermenü' });
  const rueckfrage = await oeffneAbmeldenRueckfrage(app, await oeffneMenue(app, knopf));
  await rueckfrage.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(app).toHaveURL(/\/login/);
  await expect.poll(() => readStand(app)).not.toContain('Trupp Logistik');
  expect(await countVorgemerkt(app)).toBe(1);
});

test('Endet die Sitzung in der Funkstille, steht mit dem Netz „Sitzung beendet“ über der Seite, und die Rückmeldung bleibt vorgemerkt', async ({
  page,
}) => {
  const app = await startOhneNetz(page, MAUS);
  const fremd = await request.newContext({
    baseURL: backendUrl,
    storageState: await app.context().storageState(),
  });
  const abmeldung = await fremd.post('/api/auth/logout');
  expect(abmeldung.status(), await abmeldung.text()).toBe(204);
  await fremd.dispose();
  await merkeRueckmeldungVor(app);
  await app.context().setOffline(false);
  await expect(app.getByRole('dialog', { name: 'Sitzung beendet' })).toBeVisible({
    timeout: 60_000,
  });
  await expectNeuerRahmen(app);
  expect(await countVorgemerkt(app)).toBe(1);
});
