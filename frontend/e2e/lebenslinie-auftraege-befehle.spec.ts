import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { erteile, sende, wireVor } from './lebenslinie-auftraege-kern';
import { bereiteMessungVor, ladeInUmstaenden, sammle, type Umstaende } from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Befehle zwischen den Aufträgen im echten Browser: Maße der Akte in jedem Zustand, Griffe und der Weg zur
// Vollseite und zurück. Was in welcher Gruppe steht und was ein Schritt schreibt, prüft Vitest.

/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;

const LAGE = [
  'Pegel bei **7,20 m**, steigend. Deichfuß an zwei Stellen durchweicht.',
  '',
  '| Stelle | Zustand | Kräfte |',
  '| --- | --- | --- |',
  '| Deichkilometer 4,2 | Sickerwasser, Kuverdeich im Bau | 2 Gruppen |',
  '| Deichkilometer 5,8 | Rutschung am Böschungsfuß | keine |',
].join('\n');
const AUFTRAG = ['- Kuverdeich bis 2200 schließen', '- Deichwache alle 200 m'].join('\n');

let konto: { benutzername: string; passwort: string };
interface Lage {
  einsatz: string;
  /** Zwei von dreien haben noch nicht quittiert. */
  offen: number;
  /** Nur einer fehlt. */
  einer: number;
  alt: number;
  neu: number;
  entwurf: number;
}
let lesen: Lage;
/** An ihr schreiben die Tests. */
let schreiben: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  await sende(page, `/api/users/${neu.id}`, { neue_oberflaeche: true }, 'PATCH');

  const fuelle = async (bezeichnung: string): Promise<Lage> => {
    const { id } = await sende(page, '/api/incidents', { bezeichnung, einsatzart: 'uebung' });
    const einsatz = String(id);
    await mitgliedEintragen(page, einsatz, neu.id, 'fuehrungspersonal');
    const pfad = `/api/incidents/${einsatz}`;
    await erteile(page, einsatz, 9, 'Zufahrt zur Verletztensammelstelle freiräumen.', {
      an: ['Bauhof', 'Polizei Hafenwache'],
      quittiert: 1,
      frist_at: wireVor(-240),
    });
    await erteile(page, einsatz, 40, 'Sandsäcke an der Brückenstraße auffüllen.', {
      an: ['Bauhof'],
      quittiert: 1,
    });
    const vollzogen = await erteile(page, einsatz, 70, 'Notstrom für die Turnhalle stellen.', {
      an: ['Logistiktrupp'],
      quittiert: 1,
    });
    await sende(page, `${pfad}/tasks/${vollzogen}/execution`, {
      status: 'vollzogen',
      vollzugsmeldung: 'Aggregat läuft.',
    });
    const legeAn = async (titel: string, an: string[], quittiert = 0) => {
      const { id } = await sende(page, `${pfad}/orders`, {
        vorlage: 'befehl_lad',
        titel,
        abschnitte: [
          { schluessel: 'lage', text: LAGE },
          { schluessel: 'auftrag', text: AUFTRAG },
        ],
      });
      if (an.length === 0) return id;
      const { verteiler } = await sende<{ id: number; verteiler: { id: number }[] }>(
        page,
        `${pfad}/orders/${id}`,
        {
          verteiler: an.map((extern_bezeichnung) => ({
            empfaenger_typ: 'extern',
            extern_kategorie: 'andere_bos',
            extern_bezeichnung,
          })),
        },
        'PATCH',
      );
      await sende(page, `${pfad}/orders/${id}/release`);
      for (const v of verteiler.slice(0, quittiert))
        await sende(page, `${pfad}/orders/${id}/distribution/${v.id}/acknowledge`);
      return id;
    };
    const offen = await legeAn(
      'Deichverteidigung Abschnitt Nord bis zum Scheitel der Welle',
      ['Florian Nord 41-1', 'Polizei Hafenwache', 'Wasserverband Unterelbe'],
      1,
    );
    const einer = await legeAn('Räumung Unterstadt', ['Ordnungsamt']);
    const alt = await legeAn('Nachtbetrieb Sammelstelle', ['San-Zug 6']);
    const { id: fassung } = await sende(page, `${pfad}/orders/${alt}/revise`);
    await sende(page, `${pfad}/orders/${fassung}/release`);
    const entwurf = await legeAn('Ablösung morgen früh', []);
    return { einsatz, offen, einer, alt, neu: fassung, entwurf };
  };
  lesen = await fuelle('Übung Befehle lesen');
  schreiben = await fuelle('Übung Befehle quittieren');
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const seite = ({ einsatz }: Lage, ziel = '') => `/einsaetze/${einsatz}/auftraege${ziel}`;
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const akteVon = (page: Page, fassung = 1) =>
  page.getByRole('complementary', { name: `Befehl, Fassung ${fassung}` });
/** Gleich nach dem Öffnen nimmt der Fuß noch keinen Druck an: So lange braucht der erste Blick. */
// oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
const liesKurz = (page: Page) => page.waitForTimeout(600);
const MAUS = { hand: 'maus', licht: 'tag', breite: 1440 } as const;
const HAND = { hand: 'hand', licht: 'tag', breite: 390 } as const;

for (const umstaende of [
  HAND,
  { hand: 'hand', licht: 'nacht', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  MAUS,
  { hand: 'maus', licht: 'nacht', breite: 1440 },
] satisfies Umstaende[])
  test(`Befehl in jedem Zustand: ${umstaende.breite}, ${umstaende.hand}, ${umstaende.licht}`, async ({
    page,
  }) => {
    const { hand, licht, breite } = umstaende;
    const isHandy = breite === 390 || breite === 844;
    const pruefe = async (name: string) => {
      await bild(page, `${name}-${breite}-${hand}-${licht}`);
      await expect
        .poll(async () => (await sammle(page, umstaende)).befunde, { message: name })
        .toEqual([]);
      if (isHandy)
        expect(
          await page.locator('.ll-akte-fuss button').count(),
          `${name}: Tasten im Fuß`,
        ).toBeLessThanOrEqual(2);
    };
    await ladeInUmstaenden(page, seite(lesen), umstaende);
    await expect(page.locator('.ll-zeilen-zeile')).toHaveCount(7);
    await pruefe('liste');

    for (const [name, id, fassung] of [
      ['befehl-offen', lesen.offen, 1],
      ['befehl-ersetzt', lesen.alt, 1],
      ['befehl-entwurf', lesen.entwurf, 1],
    ] as const) {
      await ladeInUmstaenden(page, seite(lesen, `?befehl=${id}`), umstaende);
      const akte = akteVon(page, fassung);
      await expect(akte.getByRole('table')).toBeAttached();
      await liesKurz(page);
      await pruefe(name);
      if (name !== 'befehl-offen') continue;
      await akte.getByRole('region', { name: 'Auftrag' }).scrollIntoViewIfNeeded();
      await pruefe('befehl-text');
    }

    await ladeInUmstaenden(page, seite(lesen, '?entwerfen=1'), umstaende);
    await expect(page.getByRole('complementary', { name: 'Neuer Befehl' })).toBeVisible();
    await liesKurz(page);
    await pruefe('entwerfen');

    await ladeInUmstaenden(page, seite(lesen), umstaende);
    const zeile = page.locator(`#befehl-${lesen.offen}`);
    await expect(zeile).toBeVisible();
    await page.context().setOffline(true);
    await expect(page.getByText(/ohne Netz/).first()).toBeVisible();
    await pruefe('liste-ohne-netz');
    await zeile.click();
    await expect(akteVon(page)).toContainText('Der Text fehlt ohne Netz.');
    await liesKurz(page);
    await pruefe('befehl-ohne-netz');
    await page.context().setOffline(false);
  });

test('lesen ist ein Griff, quittieren sind zwei, an der Zeile einer', async ({ page }) => {
  await ladeInUmstaenden(page, seite(schreiben), HAND);
  const an = page.locator('li', { has: page.locator(`#befehl-${schreiben.einer}`) });
  await an.getByRole('button', { name: /^Quittung eintragen/ }).click();
  await expect(page.getByText('Befehl „Räumung Unterstadt“, Ordnungsamt quittiert')).toBeVisible();

  await liesKurz(page);
  await page.locator(`#befehl-${schreiben.offen}`).click();
  await expect(akteVon(page)).toContainText('Kuverdeich bis 2200 schließen');
  await liesKurz(page);
  await akteVon(page).getByRole('button', { name: 'Alle quittieren' }).click();
  await expect(akteVon(page)).toContainText('3 von 3 quittiert');
});

test('von der alten Fassung zur neuen, zur Vollseite und zurück in die Akte', async ({ page }) => {
  await ladeInUmstaenden(page, seite(lesen, `?befehl=${lesen.alt}`), MAUS);
  const zurNeuen = akteVon(page).getByRole('button', { name: 'Fassung 2 öffnen' });
  await expect(zurNeuen).toBeVisible();
  await liesKurz(page);
  await zurNeuen.click();
  await expect(akteVon(page, 2)).toContainText('ohne Quittung');
  await expect(page).toHaveURL(new RegExp(`befehl=${lesen.neu}$`));
  await akteVon(page, 2).getByRole('button', { name: 'Mehr' }).click();
  await liesKurz(page);
  await page.getByRole('menuitem', { name: 'Fortschreiben, senden, drucken' }).click();
  await expect(page).toHaveURL(new RegExp(`/auftraege/befehle/${lesen.neu}$`));
  await expect(page.getByText('Kuverdeich bis 2200 schließen').first()).toBeVisible();
  await page
    .getByRole('main')
    .getByRole('link', { name: /Aufträge/ })
    .first()
    .click();
  await expect(akteVon(page, 2)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/auftraege\\?befehl=${lesen.neu}$`));
});

test('entwerfen: über „Mehr“, Titel, und die Vollseite steht da', async ({ page }) => {
  await ladeInUmstaenden(page, seite(schreiben), HAND);
  await page.getByRole('button', { name: 'Mehr' }).click();
  await liesKurz(page);
  await page.getByRole('menuitem', { name: 'Befehl entwerfen' }).click();
  const akte = page.getByRole('complementary', { name: 'Neuer Befehl' });
  await liesKurz(page);
  await akte.getByRole('textbox', { name: 'Titel' }).fill('Lage zur Nacht');
  await akte.getByRole('button', { name: 'Entwurf anlegen' }).click();
  await expect(page).toHaveURL(/\/auftraege\/befehle\/\d+$/);
  await expect(page.getByRole('textbox', { name: /Titel/ })).toHaveValue('Lage zur Nacht');
});
