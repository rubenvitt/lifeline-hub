import { request } from '@playwright/test';
import { deflateSync } from 'node:zlib';
import {
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  KONTEXTE,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Dateien von Externen annehmen“
 * (`docs/anwender/kapitel/dateien-von-externen.md`, LLH-2292).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep dateien-von-externen`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   qr-anzeige.png     frontend/src/dokumente/eingang/QrAnzeige.tsx
 *   extern-senden.png  frontend/src/extern/DokumentEingangPage.tsx (Handy)
 *
 * Füllung (D3): die QR-Anzeige wird im Bild geöffnet; damit „Eingegangen“ nicht leer steht,
 * schickt eine externe Stelle über deren Code ein Foto (eigener Kontext ohne Sitzung). Die Seite
 * für Externe wird mit einem eigenen Code am Handy ausgefüllt, nicht gesendet. Beide Anzeigen
 * werden danach gesperrt. Die Uhr steht: die Restzeit bis zum nächsten Code läuft im Bild nicht.
 */

const KAPITEL = 'dateien-von-externen';

/** Kleines PNG (Wasserfläche unter hellem Himmel), ohne Bildbibliothek. */
function fotoPng(breite = 96, hoehe = 72): Buffer {
  const chunk = (typ: string, daten: Buffer) => {
    const laenge = Buffer.alloc(4);
    laenge.writeUInt32BE(daten.length);
    const kopf = Buffer.concat([Buffer.from(typ, 'ascii'), daten]);
    const pruef = Buffer.alloc(4);
    pruef.writeUInt32BE(crc32(kopf));
    return Buffer.concat([laenge, kopf, pruef]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const zeilen: Buffer[] = [];
  for (let y = 0; y < hoehe; y++) {
    const zeile = Buffer.alloc(1 + breite * 3);
    for (let x = 0; x < breite; x++) {
      const wasser = y > hoehe * 0.6;
      zeile[1 + x * 3] = wasser ? 80 : 160;
      zeile[2 + x * 3] = wasser ? 100 : 185;
      zeile[3 + x * 3] = wasser ? 115 : 210;
    }
    zeilen.push(zeile);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(zeilen))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crc32(daten: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of daten) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test.describe(KAPITEL, () => {
  test('QR-Anzeige mit einer eingegangenen Datei', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/dokumente`);
    const knopf = page.getByRole('button', { name: 'QR-Code für Externe' });
    await expect(knopf).toBeEnabled();
    const [antwort] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith('/document-inbox/displays') && r.request().method() === 'POST',
      ),
      knopf.click(),
    ]);
    const anzeige = (await antwort.json()) as { display_id: number; code: string };

    const extern = await request.newContext({ baseURL: test.info().project.use.baseURL });
    const gesendet = await extern.post('/api/external/v1/document-inbox', {
      headers: { Authorization: `Bearer ${anzeige.code}` },
      multipart: {
        sender_name: 'J. Beispiel',
        sender_unit: 'Bauhof Musterstadt',
        file: { name: 'IMG_4021.png', mimeType: 'image/png', buffer: fotoPng() },
      },
    });
    expect(gesendet.ok(), `Eingang von extern: ${gesendet.status()}`).toBe(true);
    await extern.dispose();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Eingegangen (1)')).toBeVisible();
    await expect(dialog.locator('[data-lfh="qr-eingang-code"] svg')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'qr-anzeige');
    await fuelle(
      page,
      'post',
      `/api/incidents/${demo.id}/document-inbox/displays/${anzeige.display_id}/lock`,
    );
  });

  test('Seite für Externe am Handy', async ({ page, browser }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const basis = `/api/incidents/${demo.id}/document-inbox`;
    const anzeige = await fuelle<{ display_id: number; code: string }>(
      page,
      'post',
      `${basis}/displays`,
    );

    // Ohne Sitzung, wie das Handy einer externen Stelle.
    const kontext = await browser.newContext({ viewport: KONTEXTE.handy });
    const handy = await kontext.newPage();
    await uhrAnhalten(handy);
    await handy.goto(`/eingang#${anzeige.code}`);
    await expect(handy.getByText('Fotos und Dateien senden')).toBeVisible();
    await handy.getByLabel('Name').fill('J. Beispiel');
    await handy.getByLabel('Stelle').fill('Polizei Musterstadt');
    await handy.getByLabel('Hinweis').fill('Zufahrt Nordseite überflutet');
    const [auswahl] = await Promise.all([
      handy.waitForEvent('filechooser'),
      handy.getByRole('button', { name: 'Datei wählen' }).click(),
    ]);
    await auswahl.setFiles({ name: 'IMG_4021.png', mimeType: 'image/png', buffer: fotoPng() });
    await expect(handy.getByText('IMG_4021.png')).toBeVisible();
    await handy.getByLabel('Hinweis').blur();
    await handy.mouse.move(0, 0);
    await fotografiere(handy, KAPITEL, 'extern-senden');
    await kontext.close();
    await fuelle(page, 'post', `${basis}/displays/${anzeige.display_id}/lock`);
  });
});
