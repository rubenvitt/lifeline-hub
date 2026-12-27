import { expect, test, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  ladeInUmstaenden,
  STAFFEL_LL,
  type HandLL,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

// Die Kräfteseite am Handy und mit Handschuh: was von Akte und Formular ohne Rollen dasteht, wie hoch
// Kopf und Fuß werden, und was mit offener Bildschirmtastatur zu sehen bleibt. Maße, Abstände und
// Kontraste misst `messeStand`; was gesendet wird, prüft Vitest.
//
// Mutationsproben, je einmal rot gesehen:
//  • ohne `margin-inline` an `.ll-tafel-flaeche` → „Linke Kanten … 17 statt 12“ (390)

let einsatz: string;
let konto: Konto;

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newPage();
  await anmeldenAlsAdmin(admin, { startseite: false });
  konto = await benutzerAnlegen(admin, 'fuehrungskraft');
  const post = async (pfad: string, data: object) => {
    const r = await admin.request.post(pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return ((await r.json()) as { id: number }).id;
  };
  einsatz = String(
    await post('/api/incidents', { bezeichnung: 'Übung Handy', einsatzart: 'uebung' }),
  );
  await mitgliedEintragen(admin, einsatz, konto.id, 'fuehrungspersonal');
  const basis = `/api/incidents/${einsatz}`;
  for (const [i, name] of ['Sanitätsdienst', 'Betreuung', 'Logistik'].entries()) {
    const abschnitt_id = await post(`${basis}/sectors`, { name });
    await post(`${basis}/units`, { name: `Rettungsstaffel 83-${i + 1}`, abschnitt_id });
  }
  const schalter = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  await benachrichtigungenQuittieren(konto);
  await admin.close();
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

interface Schirm extends Umstaende {
  hoehe: number;
}
const schirm = (breite: number, hoehe: number, hand: HandLL, licht: Umstaende['licht'] = 'tag') =>
  ({ breite, hoehe, hand, licht }) satisfies Schirm;
const nameVon = (s: Schirm) => `${s.breite}×${s.hoehe}, ${s.hand}`;

const open = async (page: Page, s: Schirm, rest = '') => {
  await ladeInUmstaenden(page, `/einsaetze/${einsatz}/kraefteuebersicht${rest}`, s);
  await page.setViewportSize({ width: s.breite, height: s.hoehe });
};
for (const s of [schirm(390, 844, 'hand'), schirm(844, 390, 'hand')])
  test(`Kopf, Suche und Abschnitte beginnen an einer Kante, ohne Lücke darüber: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s);
    await expect(page.locator('.ll-tafel-kopf').first()).toBeVisible();
    await expect(page.getByText('3 Einheiten').first()).toBeAttached();
    const zeilen = await page.evaluate(() => {
      const text = (e: Element) => {
        const bereich = document.createRange();
        bereich.selectNodeContents(e);
        return bereich.getBoundingClientRect();
      };
      const kopf = document.querySelector('.ll-kraefte-kopf')!;
      return {
        kanten: [
          ...document.querySelectorAll(
            '.ll-kraefte-kopf, .ll-kraefte .ll-tafel-spalte:first-child .ll-tafel-kopf',
          ),
        ].map((e) => e.getBoundingClientRect().left),
        darueber:
          text(kopf).top - document.querySelector('.ll-ort')!.getBoundingClientRect().bottom,
        hoehe: text(kopf).height,
      };
    });
    expect(zeilen.kanten).toHaveLength(2);
    for (const kante of zeilen.kanten)
      expect(kante, 'Linke Kanten').toBeCloseTo(zeilen.kanten[0], 0);
    // Die Zeile ist so hoch wie ein Ziel, darüber steht der Abstand der Hand wie zwischen allen Zeilen.
    const { ziel, abstand } = STAFFEL_LL[s.hand];
    expect(zeilen.darueber).toBeLessThanOrEqual((ziel - zeilen.hoehe) / 2 + abstand + 1);
  });
