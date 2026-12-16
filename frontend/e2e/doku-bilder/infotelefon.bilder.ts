import {
  apiAlsAdmin,
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Informationstelefon“ (`docs/anwender/kapitel/infotelefon.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep infotelefon`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   infotelefon.png         frontend/src/pages/InfotelefonPage.tsx,
 *                           frontend/src/infotelefon/AnrufErfassung.tsx
 *   anruf-bearbeiten.png    frontend/src/infotelefon/AnrufBearbeiten.tsx
 *   fruehere-fassungen.png  frontend/src/infotelefon/FruehereFassungen.tsx
 *
 * Füllung (D3): der Demo-Einsatz kennt keine Anrufe. Drei Anrufe kommen über die API, nur wenn
 * noch keiner da ist (ein Lauf aller Kapitel teilt eine Datenbank). Die API liegt weiter unter
 * `…/staff/info-line` (`frontend/src/infotelefon/AGENTS.md`). Alle Namen und Nummern sind
 * erfunden. Das Hilfeangebot kommt mit einem Tippfehler und wird berichtigt (LLH-2311), damit
 * „Frühere Fassungen“ etwas zeigt; nur solange es in erster Fassung steht.
 */

interface Anruf {
  id: number;
  anliegen: string;
  notiz?: string;
  anrufer_name?: string;
  rueckruf?: string;
  eingang_at: string;
  fassung: number;
}

const TIPPFEHLER = 'Bietet Sandsäcke und Transproter an';
const BERICHTIGT = 'Bietet Sandsäcke und Transporter an';

const KAPITEL = 'infotelefon';

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    const { id } = await demoEinsatz(api);
    const pfad = `/api/incidents/${id}/staff/info-line`;

    const anrufe = (await (await api.get(pfad)).json()) as unknown[];
    if (anrufe.length === 0) {
      const minutenZurueck = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
      await fuelle(api, 'post', pfad, {
        anliegen: 'auskunft_lage',
        notiz: 'Fragt nach Sperrung der Mühlbachstraße',
        eingang_at: minutenZurueck(40),
      });
      await fuelle(api, 'post', pfad, {
        anliegen: 'hilfeangebot',
        notiz: TIPPFEHLER,
        anrufer_name: 'Bauhof Kleinstadt',
        eingang_at: minutenZurueck(20),
      });
      await fuelle(api, 'post', pfad, {
        anliegen: 'vermisstensuche',
        notiz: 'Sucht Nachbarin aus der Mühlbachstraße 14',
        anrufer_name: 'E. Muster',
        rueckruf: '0170 555 0400',
        rueckruf_noetig: true,
        eingang_at: minutenZurueck(5),
      });
    }
    const alle = (await (await api.get(pfad)).json()) as Anruf[];
    const angebot = alle.find((a) => a.notiz === TIPPFEHLER && a.fassung === 1);
    if (angebot) {
      await fuelle(api, 'patch', `${pfad}/${angebot.id}`, {
        anliegen: angebot.anliegen,
        notiz: BERICHTIGT,
        anrufer_name: angebot.anrufer_name ?? '',
        rueckruf: angebot.rueckruf ?? '',
        eingang_at: angebot.eingang_at,
        fassung: angebot.fassung,
      });
    }
    await api.dispose();
  });

  test('Seite „Informationstelefon“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/infotelefon`);
    const protokoll = page.getByRole('list', { name: 'Anrufprotokoll' });
    await expect(protokoll.getByText('Sucht Nachbarin aus der Mühlbachstraße 14')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(page, KAPITEL, 'infotelefon');
  });

  test('Dialog „Anruf bearbeiten“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/infotelefon`);
    const protokoll = page.getByRole('list', { name: 'Anrufprotokoll' });
    const anruf = protokoll.locator('li', { hasText: 'Sucht Nachbarin aus der Mühlbachstraße 14' });
    await anruf.getByRole('button', { name: /^Aktionen zu Anruf/ }).click();
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Notiz zum Anruf')).toHaveValue(
      'Sucht Nachbarin aus der Mühlbachstraße 14',
    );
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(dialog, KAPITEL, 'anruf-bearbeiten');
  });

  test('Frühere Fassungen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/infotelefon`);
    const protokoll = page.getByRole('list', { name: 'Anrufprotokoll' });
    const anruf = protokoll.locator('li', { hasText: BERICHTIGT });
    await anruf.getByRole('button', { name: 'bearbeitet, frühere Fassungen' }).click();
    const fassungen = page.getByRole('list', { name: 'Frühere Fassungen' });
    await expect(fassungen.getByText(TIPPFEHLER)).toBeVisible();
    // Nur das Popover: was die Marke „bearbeitet“ öffnet.
    await fotografiere(
      page.locator('.ant-popover').filter({ has: fassungen }),
      KAPITEL,
      'fruehere-fassungen',
    );
  });
});
