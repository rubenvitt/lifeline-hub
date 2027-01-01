import { expect, test, type Locator, type Page } from '@playwright/test';
import { dialogSteht, eingeblendet } from './dialog-kern';
import { etbMitSystem } from './etb-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
  trageEin,
  type Umstaende,
} from './lebenslinie-kern';
import { eintreffenBuchen } from './meldebild-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';
import { seedeVorlage, seedeVorlagenMaterial } from './vorlage-kern';

// Die Abläufe der alten Kräfteseite im neuen Rahmen, jeder ganz über die Oberfläche bis zu dem, was
// der Server danach nennt: nach dem Neuladen und im Einsatztagebuch. Eine Quittung allein genügt
// nicht. Maße, Konflikte und verlorene Antworten prüfen `lebenslinie-kraefte`, `-verschieben` und
// `-handy`; hier geht es nur darum, dass jemand ans Ziel kommt.
//
// Mutationsproben, je einmal rot gesehen:
//  • „Zurücknehmen“ einer Person nur an der Anzeige, ohne Aufruf → sie fehlt nach dem Neuladen
//  • ebenso an der entlassenen Einheit → sie steht nicht wieder auf der Tafel
//  • Rückmeldung ohne Einheit gesendet → über der Tafel bleibt sie offen
//  • Meldung der alten Seite unter der neuen Seite (`z-index`) → „Nichts liegt darauf“

let admin: Page;
let konto: Konto;
let einsatz: string;

const RECHNER = { breite: 1440, hand: 'maus', licht: 'tag' } satisfies Umstaende;
const HANDY = { breite: 390, hand: 'hand', licht: 'tag' } satisfies Umstaende;
const PERSON = 'Exempel, Tim';

test.beforeAll(async ({ browser }) => {
  admin = await browser.newPage();
  await anmeldenAlsAdmin(admin, { startseite: false });
  konto = await benutzerAnlegen(admin, 'fuehrungskraft');
  const schalter = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
});

test.afterAll(() => admin.close());

test.beforeEach(async ({ page }) => {
  einsatz = String(
    await post('/api/incidents', { bezeichnung: 'Übung Abläufe', einsatzart: 'uebung' }),
  );
  await mitgliedEintragen(admin, einsatz, konto.id, 'einsatzleitung');
  await benachrichtigungenQuittieren(konto);
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const post = async (pfad: string, data: object) => {
  const r = await admin.request.post(pfad, { data });
  expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
  return ((await r.json()) as { id: number }).id;
};
const put = async (pfad: string, data?: object) => {
  const r = await admin.request.put(pfad, { data });
  expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
};
const api = (rest: string) => `/api/incidents/${einsatz}/${rest}`;
const seite = (rest: string) => `/einsaetze/${einsatz}/${rest}`;

/** Zwei Einheiten in zwei Abschnitten, in der zweiten eine Person und ein Fahrzeug. */
async function seedKraefte() {
  const nord = await post(api('sectors'), { name: 'Abschnitt Nord' });
  const sued = await post(api('sectors'), { name: 'Abschnitt Süd' });
  await post(api('units'), { name: '1. Zug', abschnitt_id: nord });
  const trupp = await post(api('units'), { name: 'Trupp Logistik', abschnitt_id: sued });
  const person = await post(api('personnel'), { adhoc: { name: PERSON } });
  await put(api(`personnel/${person}/placement`), { unit_id: trupp, vehicle_id: null });
  const wagen = await post(api('vehicles'), { adhoc: { funkrufname: 'Musterstadt 83-1' } });
  await put(api(`units/${trupp}/vehicles/${wagen}`));
  return { trupp };
}

const akteVon = (page: Page, name: string | RegExp) => page.getByRole('complementary', { name });
const quittung = (page: Page) => page.getByRole('status', { name: 'Quittung' });
const block = (page: Page, name: string) =>
  page.locator('.ll-tafel').getByRole('button', { name, exact: true });

/** Die Tafel nach dem Laden der Seite; am Handy mit dem Abschnitt offen, in dem `name` steht. */
async function showEinheit(page: Page, name: string) {
  const zeile = page.locator('.ll-einheit-name').filter({ hasText: name });
  await expect(zeile.first()).toBeAttached();
  const zu = page
    .locator('.ll-tafel-spalte')
    .filter({ has: zeile })
    .locator(".ll-tafel-klappe[aria-expanded='false']");
  if (await zu.count()) await zu.click();
  await expect(block(page, name)).toBeVisible();
}

async function openEinheit(page: Page, name: string) {
  await showEinheit(page, name);
  await block(page, name).click();
  const akte = akteVon(page, name);
  await expect(akte).toBeVisible();
  return akte;
}

/** Frisch vom Server: Tafel neu geladen, Akte der Einheit offen. */
async function reloadEinheit(page: Page, name: string) {
  await page.goto(seite('kraefteuebersicht'));
  return openEinheit(page, name);
}

/**
 * Jeder Eintrag des Einsatztagebuchs als Text, gelesen auf seiner Seite. Gebündelte Systemeinträge
 * stehen erst aufgeklappt im Dokument, und es steht immer nur eine Zeile offen.
 */
async function readTagebuch(page: Page): Promise<string[]> {
  await page.goto(etbMitSystem(einsatz));
  const zeilen = page.locator('.ll-strom-zeile');
  await expect(zeilen.first()).toBeVisible();
  const buendel = zeilen.filter({ hasText: /\d+ Systemeinträge, Nr\./ });
  const texte = await zeilen.filter({ hasNotText: /\d+ Systemeinträge, Nr\./ }).allTextContents();
  for (let i = 0; i < (await buendel.count()); i++) {
    await buendel.nth(i).click();
    await expect(buendel.nth(i)).toHaveAttribute('aria-expanded', 'true');
    texte.push(...(await page.locator('.ll-etb-folge > li > button').allTextContents()));
  }
  return texte;
}

/** Ganz im Bild, und weder Kopf noch Zeitlinie noch Schreibzeile liegen darauf. */
async function expectFrei(ziel: Locator) {
  await expectGanzImBild(ziel);
  const darueber = await ziel.evaluate((z) => {
    const { left, right, top, bottom } = z.getBoundingClientRect();
    return [top + 3, (top + bottom) / 2, bottom - 3].flatMap((y) => {
      const oben = document.elementFromPoint((left + right) / 2, y);
      return oben && (z.contains(oben) || oben.contains(z)) ? [] : [oben?.className ?? 'nichts'];
    });
  });
  expect(darueber, 'Nichts liegt darauf').toEqual([]);
}

/**
 * Was eben erst dasteht, nimmt 400 ms nichts an, damit der zweite Klick eines Doppelklicks nichts
 * auslöst (`ungewoehnlichRiegel.ts`): Gedrückt wird, bis es gilt.
 */
const drueckeBis = (taste: Locator, gilt: () => Promise<void>) =>
  expect(async () => {
    if (await taste.count()) await taste.click({ timeout: 1000 });
    await gilt();
  }).toPass();

for (const u of [RECHNER, HANDY])
  test.describe(`${u.breite}, ${u.hand}`, () => {
    test('Umgliedern: eine Person in eine andere Einheit, zurück, wieder hin; die Einheit in einen anderen Abschnitt', async ({
      page,
    }) => {
      await seedKraefte();
      await ladeInUmstaenden(page, seite('kraefteuebersicht'), u);

      const holeInZug = async () => {
        const zug = akteVon(page, '1. Zug');
        await zug.getByRole('button', { name: 'Zuordnen' }).click();
        await zug.getByRole('textbox', { name: /suchen$/ }).fill('Exempel');
        await zug.getByRole('button', { name: `${PERSON} Trupp Logistik` }).click();
        await expect(zug).toContainText('Kommt von Trupp Logistik');
        await zug.getByRole('button', { name: `${PERSON} zuordnen` }).click();
        await expect(quittung(page)).toContainText(`${PERSON} → 1. Zug`);
        return zug;
      };
      await openEinheit(page, '1. Zug');
      const zug = await holeInZug();
      await zug.getByRole('button', { name: 'Zurücknehmen' }).click();
      await expect(quittung(page)).toContainText('Zurückgenommen');

      await expect(await reloadEinheit(page, 'Trupp Logistik')).toContainText(PERSON);
      await expect(await reloadEinheit(page, '1. Zug')).not.toContainText(PERSON);

      await holeInZug();
      await expect(await reloadEinheit(page, '1. Zug')).toContainText(PERSON);
      const trupp = await reloadEinheit(page, 'Trupp Logistik');
      await expect(trupp).toContainText('Musterstadt 83-1');
      await expect(trupp).not.toContainText(PERSON);

      await trupp.getByRole('button', { name: 'Verschieben' }).click();
      await page.getByRole('radio', { name: 'Abschnitt Nord' }).click();
      await expect(quittung(page)).toContainText('Trupp Logistik → Abschnitt Nord');
      await page.goto(seite('kraefteuebersicht'));
      await showEinheit(page, 'Trupp Logistik');
      await expect(page.locator('.ll-tafel').getByLabel('Abschnitt Nord')).toContainText(
        'Trupp Logistik',
      );
    });

    test('Rückmeldung: aus der Zeile über der Tafel, danach ist nichts mehr offen', async ({
      page,
    }) => {
      const { trupp } = await seedKraefte();
      await eintreffenBuchen(admin, einsatz, trupp);
      await ladeInUmstaenden(page, seite('kraefteuebersicht'), u);
      const zuerst = page.locator('.ll-zuerst');
      await expect(zuerst).toContainText('Trupp Logistik');
      await zuerst.getByRole('button', { name: 'Rückmeldung eintragen' }).click();
      const akte = akteVon(page, 'Rückmeldung Trupp Logistik');
      await trageEin(akte, 'Rückmeldung eintragen');
      await expect(quittung(page)).toContainText('Rückmeldung Trupp Logistik eingetragen, Meldung');

      await page.goto(seite('kraefteuebersicht'));
      await showEinheit(page, 'Trupp Logistik');
      await expect(zuerst.getByRole('button', { name: 'Rückmeldung eintragen' })).toHaveCount(0);
      await expect(await openEinheit(page, 'Trupp Logistik')).toContainText('Lage unverändert');
      expect((await readTagebuch(page)).join('\n')).toContain('Lage unverändert');
    });

    test('Entlassen: die Einheit geht mit ihren Kräften und kommt mit ihnen zurück', async ({
      page,
    }) => {
      await seedKraefte();
      await ladeInUmstaenden(page, seite('kraefteuebersicht'), u);
      const entlasse = async (akte: Locator) => {
        const taste = akte.getByRole('button', { name: 'Trupp Logistik entlassen' });
        await taste.click();
        await expect(akte.getByRole('alert')).toContainText(
          '1 Person und 83-1 verlassen den Einsatz',
        );
        await drueckeBis(taste, () =>
          expect(quittung(page)).toContainText('Trupp Logistik entlassen', { timeout: 1000 }),
        );
      };
      await entlasse(await openEinheit(page, 'Trupp Logistik'));
      await drueckeBis(
        page.locator('.ll-quittung').getByRole('button', { name: 'Zurücknehmen' }),
        () => expect(quittung(page)).toContainText('Zurückgenommen', { timeout: 1000 }),
      );
      const wieder = await reloadEinheit(page, 'Trupp Logistik');
      await expect(wieder).toContainText(PERSON);
      await expect(wieder).toContainText('Musterstadt 83-1');

      await entlasse(wieder);
      await page.goto(seite('kraefteuebersicht'));
      await showEinheit(page, '1. Zug');
      // Am Handy ist ihr Abschnitt zugeklappt, sein Inhalt aber im Dokument: So zählt auch, was nur
      // verborgen ist.
      await expect(
        page.locator('.ll-einheit-name').filter({ hasText: 'Trupp Logistik' }),
      ).toHaveCount(0);
      // Der erste Eintrag gehört zur zurückgenommenen Entlassung.
      const entlassen = (await readTagebuch(page)).filter((t) =>
        /Trupp Logistik[^.]* entlassen/.test(t),
      );
      expect(entlassen).toHaveLength(2);
    });

    test('Einheit aus Vorlage: Personen anhaken, Material kommt mit, ein Eintrag im Tagebuch', async ({
      page,
    }) => {
      const v = await seedeVorlage(admin, 'ablauf-');
      const m = await seedeVorlagenMaterial(admin, v);
      await ladeInUmstaenden(page, seite('kraefteuebersicht'), u);
      await page.locator('.ll-ort').getByRole('button', { name: 'Einheit bilden' }).click();
      const akte = akteVon(page, 'Einheit bilden');
      await akte.locator('summary', { hasText: /^Vorlage/ }).click();
      await akte.getByRole('radio', { name: v.zug, exact: true }).click();
      await expect(akte.getByRole('textbox', { name: 'Name' })).toHaveValue(v.zug);
      for (const f of Object.values(v.fahrzeuge))
        await expect(akte.getByRole('checkbox', { name: f })).toBeChecked();
      await expect(akte.getByRole('checkbox', { name: v.personen.anna })).not.toBeChecked();
      await akte.getByRole('checkbox', { name: v.personen.anna }).click();
      await akte.getByRole('checkbox', { name: v.personen.dirk }).click();
      await akte
        .getByRole('button', {
          name: /^Zug mit 1 Untereinheit, 3 Fahrzeugen.* 2 Kräften.* bilden$/,
        })
        .click();
      await expect(akteVon(page, v.zug)).toBeVisible();

      const zug = await reloadEinheit(page, v.zug);
      await expect(zug.getByRole('group', { name: v.fahrzeuge.elw })).toBeVisible();
      await zug.getByRole('button', { name: v.staffel }).click();
      const staffel = akteVon(page, v.staffel);
      await expect(staffel.getByRole('group', { name: v.fahrzeuge.rtw1 })).toContainText(
        v.personen.anna,
      );
      await expect(staffel.getByRole('group', { name: v.fahrzeuge.rtw2 })).toBeVisible();
      await expect(staffel).toContainText(v.personen.dirk);
      await expect(staffel).not.toContainText(v.personen.bert);
      await staffel.locator('summary', { hasText: /^Material/ }).click();
      await expect(staffel).toContainText(m.decken);
      await expect(staffel).toContainText(m.rucksack);

      const tagebuch = await readTagebuch(page);
      for (const text of [m.decken, m.rucksack]) expect(tagebuch.join('\n')).toContain(text);
      expect(tagebuch.filter((t) => t.includes('aus Vorlage'))).toHaveLength(1);
    });
  });

/** Sechs Abschnitte: Der letzte steht am Rechner neben der Tafel, am Handy ist er zugeklappt. */
async function seedAbschnitte() {
  let letzter = 0;
  for (const n of [1, 2, 3, 4, 5, 6]) letzter = await post(api('sectors'), { name: `Ort ${n}` });
  return letzter;
}
/** Was andere tun, steht gleich auf der Tafel, ohne dass jemand es übernimmt. */
async function expectNichtAngehalten(page: Page) {
  await post(api('units'), { name: 'Fremder Trupp' });
  await expect(page.locator('.ll-einheit-name', { hasText: 'Fremder Trupp' })).toBeAttached();
  await expect(page.getByRole('button', { name: /übernehmen$/ })).toHaveCount(0);
}

for (const u of [RECHNER, { ...HANDY, breite: 820 }, HANDY] satisfies Umstaende[]) {
  test(`Eintreffen auf der Tafel: Die Einheit steht sofort im Bild und hält danach nichts fest: ${u.breite}`, async ({
    page,
  }) => {
    await post(api('units'), { name: '1. Zug' });
    await seedNachforderung(await seedAbschnitte());
    await ladeInUmstaenden(page, seite('kraefteuebersicht'), u);
    await showEinheit(page, '1. Zug');
    await page
      .locator('.ll-erwartet')
      .getByRole('button', { name: 'Eintreffen eintragen' })
      .click();
    const akte = akteVon(page, /^Eintreffen/);
    await trageEin(akte, 'Eintreffen eintragen');
    await expect(quittung(page)).toContainText('Eintreffen eingetragen');

    await expectGanzImBild(block(page, '83-1'));
    await expect(page.locator('.ll-erwartet')).toHaveCount(0);
    await expect(page.locator('.ll-einheit-zeilen').filter({ hasText: '83-1' })).toBeFocused();
    await expectNichtAngehalten(page);
  });

  test(`Bilden: Die neue Einheit steht im Bild: ${u.breite}`, async ({ page }) => {
    await post(api('units'), { name: '1. Zug' });
    await seedAbschnitte();
    await ladeInUmstaenden(page, seite('kraefteuebersicht'), u);
    await showEinheit(page, '1. Zug');
    await page.locator('.ll-ort').getByRole('button', { name: 'Einheit bilden' }).click();
    const formular = akteVon(page, 'Einheit bilden');
    await formular.getByRole('textbox', { name: 'Name' }).fill('Trupp Neu');
    await formular.locator('summary', { hasText: /^Abschnitt/ }).click();
    await formular.getByRole('radio', { name: 'Ort 6' }).click();
    const vorher = await page.evaluate(() => window.scrollY);
    await formular.getByRole('button', { name: 'Einheit bilden' }).click();
    const akte = akteVon(page, 'Trupp Neu');
    await expect(akte).toBeVisible();
    if (u.breite === 1440) {
      await expectGanzImBild(block(page, 'Trupp Neu'));
      expect(await page.evaluate(() => window.scrollY), 'Die Seite rückt nicht').toBe(vorher);
      return;
    }
    await akte.getByRole('button', { name: 'zurück', exact: true }).click();
    await expectGanzImBild(block(page, 'Trupp Neu'));
  });
}

test('Fahrzeugstatus: in der Akte gesetzt und zurückgenommen, nach dem Neuladen steht der alte', async ({
  page,
}) => {
  await seedKraefte();
  await ladeInUmstaenden(page, seite('kraefteuebersicht'), RECHNER);
  const akte = await openEinheit(page, 'Trupp Logistik');
  const stand = akte.getByRole('button', { name: /^Musterstadt 83-1/ });
  await expect(stand).toContainText('S3');
  const waehle = async (name: RegExp, neu: string) => {
    await stand.click();
    await drueckeBis(akte.getByRole('radio', { name }), () =>
      expect(stand).toContainText(neu, { timeout: 1000 }),
    );
  };
  await waehle(/Am Einsatzort/, 'S4');
  const status = async () =>
    (await reloadEinheit(page, 'Trupp Logistik')).getByRole('button', {
      name: /^Musterstadt 83-1/,
    });
  await expect(await status()).toContainText('S4');

  // Nach dem Neuladen gibt es den Rückweg nicht mehr; er gehört zum Schritt davor.
  await waehle(/Auf Anfahrt/, 'S3');
  await akte.getByRole('button', { name: 'Zurücknehmen' }).click();
  await expect(stand).toContainText('S4');
  await expect(await status()).toContainText('S4');
});

test('Bemerkung: Wer inzwischen Geändertes überschreibt, sieht es vorher', async ({ page }) => {
  const { trupp } = await seedKraefte();
  await ladeInUmstaenden(page, seite(`einheiten/${trupp}?reiter=angaben`), RECHNER);
  const akte = akteVon(page, 'Trupp Logistik');
  await akte.getByRole('button', { name: /^Bemerkung/ }).click();
  const feld = akte.getByRole('textbox', { name: 'Bemerkung' });
  await feld.fill('Halle 2');
  const fremd = await admin.request.patch(api(`units/${trupp}`), { data: { bemerkung: 'Tor 3' } });
  expect(fremd.ok(), await fremd.text()).toBe(true);

  await akte.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(akte.getByRole('alert')).toContainText(/^Von \S.* geändert: Tor 3$/);
  await expect(feld).toHaveValue('Halle 2');
  await drueckeBis(akte.getByRole('button', { name: 'Trotzdem übernehmen' }), () =>
    expect(feld).toHaveCount(0, { timeout: 1000 }),
  );
  await page.goto(seite(`einheiten/${trupp}?reiter=angaben`));
  await expect(akte.getByRole('button', { name: /^Bemerkung/ })).toContainText('Halle 2');
});

test('Scheitert das Nachladen, bleibt die Tafel lesbar und nicht aktuell; mit dem Server kommt das Neue von selbst', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await seedKraefte();
  await ladeInUmstaenden(page, seite('kraefteuebersicht'), RECHNER);
  await showEinheit(page, 'Trupp Logistik');
  const einheiten = `**${api('units')}`;
  await page.route(einheiten, (route) =>
    route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }),
  );
  // Das Live-Ereignis stößt den Abruf an, der am Gateway scheitert.
  await post(api('units'), { name: 'Trupp von nebenan' });
  const nichtAktuell = page.locator('.ll-kraefte').getByText('nicht aktuell');
  await expect(nichtAktuell).toBeVisible({ timeout: 30_000 });
  await expect(block(page, 'Trupp Logistik')).toBeVisible();
  await page.unroute(einheiten);
  await expect(block(page, 'Trupp von nebenan')).toBeVisible({ timeout: 60_000 });
  await expect(nichtAktuell).toHaveCount(0);
});

test.describe('Alte Seiten im neuen Rahmen', () => {
  for (const u of [RECHNER, HANDY])
    test(`Personalliste: entlassen, zurückgenommen, wieder entlassen: ${u.breite}, ${u.hand}`, async ({
      page,
    }) => {
      const person = await post(api('personnel'), { adhoc: { name: PERSON } });
      await post(api(`personnel/${person}/timeline`), {
        art: 'eintreffen',
        zeitpunkt_at: new Date().toISOString(),
      });
      await ladeInUmstaenden(page, seite('personal'), u);
      await expect(page.locator('[data-lfh="ll-rahmen-kopf"]')).toBeVisible();
      const liste = page.getByRole('region', { name: 'Personen im Einsatz', exact: true });
      await liste.getByRole('link', { name: PERSON }).click();
      const main = page.getByRole('main');
      const titel = main.getByRole('heading', { level: 1 });
      const entlassen = main.getByRole('button', { name: `${PERSON} entlassen` });
      await entlassen.scrollIntoViewIfNeeded();
      await expectFrei(entlassen);
      await entlassen.click();
      const hinweis = page.locator('.ant-message-notice').filter({ hasText: 'entlassen' });
      await expectFrei(hinweis.getByRole('button', { name: 'Rückgängig' }));
      await hinweis.getByRole('button', { name: 'Rückgängig' }).click();
      await expect(entlassen).toBeVisible();
      await page.reload();
      const entlassung = main
        .locator('[data-lfh="zeitachse-ereignis"]')
        .filter({ hasText: 'Entlassung' });
      await expect(entlassung).toHaveAttribute('data-gestrichen', 'true');

      await entlassen.click();
      await expect(titel).toContainText('entlassen');
      await page.goto(seite('personal'));
      await expect(page.locator('[data-lfh="entlassen-block"]')).toBeVisible();
      await expect(liste.getByRole('link', { name: PERSON })).toHaveCount(0);
      expect((await readTagebuch(page)).join('\n')).toMatch(/Exempel, Tim[^.]* entlassen/);
    });

  for (const { width, height, hand } of [
    { width: 1024, height: 768, hand: 'hand' },
    { width: 1366, height: 520, hand: 'handschuh' },
  ] as const)
    test(`Statusmenü der Fahrzeuge: jeder Status zu treffen, zurückgenommen: ${width}×${height}, ${hand}`, async ({
      page,
    }) => {
      const name = 'Florian Menü 1';
      await post(api('vehicles'), { adhoc: { funkrufname: name, fahrzeugtyp: 'RTW' } });
      // Andere Specs legen im selben Katalog Status an; gemessen werden die zehn mit FMS-Anker.
      await page.route('**/api/vehicle-statuses', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const antwort = await route.fetch();
        const katalog = (await antwort.json()) as { fms_anker: number | null }[];
        await route.fulfill({
          response: antwort,
          json: katalog.filter((s) => s.fms_anker !== null),
        });
      });
      await ladeInUmstaenden(page, seite('fahrzeuge'), { breite: 1280, hand, licht: 'tag' });
      await page.setViewportSize({ width, height });
      const knopf = page.getByRole('button', { name: `Status von ${name} ändern` });
      await expect(knopf).toContainText('S3');
      await knopf.click();
      const menue = page.getByRole('menu', { name: `Status von ${name}` });
      await eingeblendet(menue);
      const eintraege = menue.getByRole('menuitem');
      await expect(eintraege).toHaveCount(10);
      await expect(eintraege.first()).toContainText('S1');
      await expectFrei(eintraege.first());
      for (const eintrag of await eintraege.all()) {
        // Am Tablet rollt das Menü, mit Handschuh stehen alle ohne Rollen da.
        if (hand === 'hand') await eintrag.scrollIntoViewIfNeeded();
        await expectFrei(eintrag);
      }

      await eintraege.filter({ hasText: 'Am Einsatzort' }).click();
      await expect(knopf).toContainText('S4');
      await expect(page.getByText(`${name}: S3 → S4`)).toBeVisible();
      const zurueck = page.getByRole('button', { name: 'Rückgängig' });
      await expectFrei(zurueck);
      await zurueck.click();
      await expect(knopf).toContainText('S3');
      await page.reload();
      await expect(knopf).toContainText('S3');
    });

  test('Personalstatus: gesetzt und zurückgenommen, nach dem Neuladen steht der alte', async ({
    page,
  }) => {
    await post(api('personnel'), { adhoc: { name: PERSON } });
    await ladeInUmstaenden(page, seite('personal'), RECHNER);
    const knopf = page.getByRole('button', { name: `Status von ${PERSON} ändern` });
    await expect(knopf).toContainText('alarmiert');
    await knopf.click();
    await page.getByRole('menuitem', { name: 'im Einsatz' }).click();
    await expect(page.getByText(`${PERSON}: alarmiert → im Einsatz`)).toBeVisible();
    const zurueck = page.getByRole('button', { name: 'Rückgängig' });
    await expectFrei(zurueck);
    await zurueck.click();
    await expect(knopf).toContainText('alarmiert');
    await page.reload();
    await expect(knopf).toContainText('alarmiert');
  });

  for (const u of [RECHNER, HANDY])
    test(`Nachforderung: Eintreffen melden, von der Karte in die Akte und zurück: ${u.breite}, ${u.hand}`, async ({
      page,
    }) => {
      const nf = await seedNachforderung();
      await ladeInUmstaenden(page, seite('nachforderungen'), u);
      const karte = page.locator(`[data-nachforderung-id="${nf}"]`);
      const melden = karte.getByRole('button', { name: 'Eintreffen melden' });
      await melden.scrollIntoViewIfNeeded();
      await expectFrei(melden);
      await melden.click();
      const dialog = await dialogSteht(page, 'Eintreffen: 2× RTW');
      await expect(dialog).toContainText('83-1');
      await expect(dialog).toContainText('83-2');
      await expect(dialog.getByText('Nord', { exact: true })).toBeVisible();
      const ja = dialog.getByRole('button', { name: 'Eintreffen melden' });
      await ja.scrollIntoViewIfNeeded();
      await expectFrei(ja);
      await ja.click();
      await expect(dialog).toHaveCount(0);
      // Am Handy steht eine Stufe zur Zeit da, die Wahl hinter „Filter“.
      if (u.breite === 390) {
        await page.locator('main').getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('radio', { name: 'Eingetroffen 1' }).click();
      }
      await expect(karte).toContainText('Als Einheit übernommen: 83-1 ›, 83-2 ›');

      await karte.getByRole('link', { name: '83-1' }).click();
      const akte = akteVon(page, '83-1');
      await akte.locator('summary', { hasText: /^Angaben/ }).click();
      await akte.getByRole('link', { name: `Nachforderung Nr. ${nf}` }).click();
      await expect(page).toHaveURL(/\/nachforderungen$/);
      await expect(karte).toHaveAttribute('data-hervorgehoben', 'true');
      await expectFrei(karte.getByRole('link', { name: '83-1' }));
      await reloadEinheit(page, '83-2');
    });

  for (const hand of ['hand', 'handschuh'] as const)
    test(`Ohne Netz sagt der Seitenkopf am Handy „offline“, ohne zu wachsen: ${hand}`, async ({
      page,
      context,
    }) => {
      for (const pfad of ['nachforderungen', 'personen?liste=bisher']) {
        await ladeInUmstaenden(page, seite(pfad), { ...HANDY, hand });
        const kopf = page.locator('[data-lfh="seitenkopf"]').first();
        const stand = kopf.getByText(/^Stand \d{4}/);
        await expect(stand).toHaveText(/^Stand \d{4}$/);
        const vorher = (await kopf.boundingBox())!;
        await context.setOffline(true);
        await expect(stand).toHaveText(/, offline$/);
        await expectFrei(stand);
        expect((await kopf.boundingBox())!.height, pfad).toBe(vorher.height);
        await context.setOffline(false);
        await expect(stand).toHaveText(/^Stand \d{4}$/);
      }
    });

  test('Einsatzdaten: Wer inzwischen Geändertes überschriebe, wird gefragt; die Adresse lässt die fremde Koordinate stehen', async ({
    page,
  }) => {
    const change = async (data: object) => {
      const r = await admin.request.patch(`/api/incidents/${einsatz}`, { data });
      expect(r.ok(), await r.text()).toBe(true);
    };
    await change({ einsatzort: 'Hinter der Halle', einsatzort_lat: 52.5, einsatzort_lon: 13.4 });
    await ladeInUmstaenden(page, seite('einsatzdaten'), RECHNER);
    await page.getByRole('button', { name: 'Leitstellen-Nr. eintragen' }).click();
    const feld = page.getByRole('textbox', { name: 'Leitstellen-Nr.' });
    await feld.fill('ILS-4712');
    await change({ leitstellen_nr: 'ILS-4711' });
    await expect(page.getByRole('status').filter({ hasText: 'Inzwischen geändert' })).toContainText(
      /Inzwischen geändert von \S.*: ILS-4711/,
    );
    await expect(feld).toHaveValue('ILS-4712');
    const speichern = page.getByRole('button', { name: 'Leitstellen-Nr. speichern' });
    await expectFrei(speichern);
    await speichern.click();
    await expect(page.getByRole('dialog')).toContainText('„ILS-4711“');
    await page.getByRole('button', { name: 'Verwerfen und neu laden' }).click();
    const nummer = page.getByRole('button', { name: 'Leitstellen-Nr. bearbeiten' });
    await expect(nummer).toHaveAccessibleDescription('ILS-4711');

    const ort = page.getByRole('region', { name: 'Einsatzort' });
    await ort.getByRole('button', { name: 'Adresse bearbeiten' }).click();
    await change({ einsatzort_lat: 52.6, einsatzort_lon: 13.5 });
    await expect(ort.getByRole('status').filter({ hasText: 'Inzwischen geändert' })).toBeVisible();
    await ort.getByRole('textbox', { name: 'Adresse' }).fill('Vor der Halle');
    await ort.getByRole('button', { name: 'Adresse speichern' }).click();
    await expect(ort.getByRole('button', { name: 'Adresse bearbeiten' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.reload();
    await expect(nummer).toHaveAccessibleDescription('ILS-4711');
    await expect(ort).toContainText('Vor der Halle');
    const kopf = (await (await admin.request.get(`/api/incidents/${einsatz}`)).json()) as {
      einsatzort_lat: number;
    };
    expect(kopf.einsatzort_lat, 'die fremde Koordinate bleibt').toBe(52.6);
  });
});

/**
 * „2× RTW“ mit den Rufnamen 83-1 und 83-2, unterwegs in den Bereitstellungsraum Nord oder in den
 * genannten Abschnitt.
 */
async function seedNachforderung(abschnitt?: number) {
  const typen = (await (await admin.request.get('/api/unit-types')).json()) as { label: string }[];
  if (!typen.some((t) => t.label === 'RTW'))
    await post('/api/unit-types', { label: 'RTW', sortier: 90 });
  const raum = await post(api('staging-areas'), { bezeichnung: 'Nord' });
  await post(api(`staging-areas/${raum}/status`), { status: 'aktiv' });
  const nf = await post(api('resource-requests'), {
    art: 'RTW',
    anzahl: 2,
    adressat_kategorie: 'leitstelle',
    ...(abschnitt ? { ziel_abschnitt_id: abschnitt } : { ziel_br_id: raum }),
  });
  await post(api(`resource-requests/${nf}/commitment`), { rufnamen: ['83-1', '83-2'] });
  await post(api(`resource-requests/${nf}/status`), { status: 'unterwegs' });
  return nf;
}
