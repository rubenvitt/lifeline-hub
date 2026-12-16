import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { eingeblendet } from './dialog-kern';
import { anmeldenPerApi } from './anmelde-kern';

// Geltende Fassung der Fernmeldepläne ohne Netz (LLH-2606): der Weg des Feldes wie
// `kommunikationsplan-offline.spec.ts` — Plan mit Netz öffnen, Netz weg, NEU LADEN — gegen den
// Prod-Bundle, den das e2e-Backend ausliefert.
//
// DIE VORBEDINGUNGEN SIND TEIL DER AUSSAGE:
//  - Liste und Dokument der geltenden Fassung liegen in der IndexedDB, das der abgelösten nicht
//    (gelesen, nicht erwartet; `offline/fassungenVorhalt.ts`).
//  - `/api/health` scheitert offline.
// Danach: die geltende Fassung lässt sich ansehen, mit dem Telefon der Führungsstelle
// (Entscheidung Ruben 16.12.2026: der Ausdruck ohne Netz ist derselbe wie mit Netz), und drucken;
// die abgelöste trägt in der Liste den Grund statt „Ansehen“.

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const ILS = '0421 112 77';
const FS_TELEFON = '0421 112 10';

const distPfad = fileURLToPath(new URL('../dist', import.meta.url));
const bundleFehlt = !existsSync(`${distPfad}/sw.js`);
const lauf = process.env.LIFELINE_E2E_LAUF;
const backendUrl = lauf
  ? `http://127.0.0.1:${(JSON.parse(lauf) as { backendPort: number }).backendPort}`
  : '';

test.use({ baseURL: backendUrl || undefined });

/** Service Worker aktiv UND zuständig — Muster und Begründung: `lagebild-offline.spec.ts`. */
async function serviceWorkerZustaendig(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          if (!reg) return 'keine Registrierung';
          if (reg.active?.state !== 'activated') return `Zustand ${reg.active?.state ?? 'ohne'}`;
          return navigator.serviceWorker.controller ? 'aktiv und zuständig' : 'nicht zuständig';
        }),
      { timeout: 30_000, message: 'Service Worker wird nie aktiv/zuständig' },
    )
    .toBe('aktiv und zuständig');
}

/** Die Query-Keys im vorgehaltenen Stand, als `/`-verbundene Zeichenketten. */
async function vorgehalteneKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((fertig) => {
        const anfrage = indexedDB.open('lifeline-lagebild');
        anfrage.onerror = () => fertig([]);
        anfrage.onsuccess = () => {
          const db = anfrage.result;
          if (!db.objectStoreNames.contains('stand')) {
            db.close();
            fertig([]);
            return;
          }
          const lesen = db.transaction('stand').objectStore('stand').get('client');
          lesen.onsuccess = () => {
            const satz = lesen.result as
              { clientState: { queries: { queryKey: unknown[] }[] } } | undefined;
            db.close();
            fertig(satz ? satz.clientState.queries.map((q) => q.queryKey.join('/')) : []);
          };
          lesen.onerror = () => {
            db.close();
            fertig([]);
          };
        };
      }),
  );
}

test.describe('Geltende Fassung ohne Netz (LLH-2606)', () => {
  test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

  test('nach dem Neuladen ohne Netz lässt sich die geltende Fassung ansehen und drucken', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await anmeldenPerApi(page, 'admin', PW);
    await serviceWorkerZustaendig(page);
    const einsatz = await page.request.post('/api/incidents', {
      data: { bezeichnung: `E2E Fassung offline ${Date.now()}` },
    });
    expect(einsatz.ok(), await einsatz.text()).toBeTruthy();
    const einsatzId = ((await einsatz.json()) as { id: number }).id;
    const api = `/api/incidents/${einsatzId}`;
    const fs = await page.request.patch(`${api}/command-post`, {
      data: {
        rufname: 'Florian Musterstadt 10/1',
        verbindungen: [{ mittel: 'festnetz', wert: FS_TELEFON }],
      },
    });
    expect(fs.ok(), await fs.text()).toBeTruthy();
    const plan = await page.request.post(`${api}/staff/comms-plan/positions`, {
      data: { stellenart: 'leitstelle', bezeichnung: 'ILS Nord' },
    });
    expect(plan.ok(), await plan.text()).toBeTruthy();
    const ils = ((await plan.json()) as { id: number; bezeichnung?: string }[]).find(
      (s) => s.bezeichnung === 'ILS Nord',
    )!;
    const ausgeben = async (nummer: number) => {
      const r = await page.request.post(`${api}/staff/comms-editions`, {
        data: {
          nummer,
          plaene: ['kommunikationsplan', 'funkplan'],
          aenderungen: [],
          luecken: 0,
        },
      });
      expect(r.ok(), await r.text()).toBeTruthy();
    };
    // Fassung 1 ohne die Nummer der Leitstelle, Fassung 2 mit ihr; 1 ist damit abgelöst.
    await ausgeben(1);
    const v = await page.request.post(`${api}/staff/comms-plan/positions/${ils.id}/connections`, {
      data: { mittel: 'festnetz', wert: ILS },
    });
    expect(v.ok(), await v.text()).toBeTruthy();
    await ausgeben(2);

    const pfad = `/einsaetze/${einsatzId}/fernmeldewesen`;
    await page.goto(pfad);
    const kopf = page.locator('[data-lfh="fassung-kopf"]').first();
    await expect(kopf).toContainText('Fassung');
    await expect(kopf).toContainText('2');

    // (1) Vorbedingung: Liste und Dokument 2 auf der Platte, Dokument 1 nicht.
    const liste = `einsatz-fernmeldewesen/${einsatzId}/fassungen`;
    await expect.poll(() => vorgehalteneKeys(page), { timeout: 20_000 }).toContain(`${liste}/2`);
    const keys = await vorgehalteneKeys(page);
    expect(keys).toContain(liste);
    expect(keys).not.toContain(`${liste}/1`);

    // (2) Netz weg — und nachweislich weg.
    await page.context().setOffline(true);
    expect(
      await page.evaluate(() =>
        fetch('/api/health', { cache: 'no-store' }).then(
          (a) => `beantwortet ${a.status}`,
          () => 'scheitert',
        ),
      ),
    ).toBe('scheitert');

    // (3) Neu laden, „Fassungen“: 1 trägt den Grund, 2 lässt sich ansehen.
    await page.goto(pfad);
    await expect(page).not.toHaveURL(/\/login/);
    await page.locator('[data-lfh="fassungen-knopf"]').click();
    const zeile = (n: number) => page.locator(`[data-lfh="fassung-zeile"][data-nummer="${n}"]`);
    // Erst prüfen und klicken, wenn das Popover steht (`e2e/AGENTS.md`, „Erst klicken, wenn der
    // Dialog steht“).
    await eingeblendet(zeile(1));
    await expect(zeile(1)).toContainText('ohne Netz nicht geladen');
    await expect(zeile(1).getByRole('button', { name: 'Fassung 1 ansehen' })).toHaveCount(0);
    await zeile(2).getByRole('button', { name: 'Fassung 2 ansehen' }).click();
    await expect(page).toHaveURL(/fassung=2/);
    await expect(page.locator('[data-lfh="fassung-kopf"][data-nummer="2"]').first()).toBeVisible();
    const organigramm = page.locator('[data-lfh="organigramm"]');
    await expect(organigramm.getByText(ILS)).toBeVisible();
    // Das Telefon der Führungsstelle liegt in der Fassung vor, nicht „nicht geladen“.
    await expect(
      organigramm.locator('[data-lfh="org-einsatzleitung"]').getByText(FS_TELEFON),
    ).toBeVisible();

    // (4) Drucken wie die Person (`druck/AGENTS.md`): `window.print` als Stub mit `beforeprint`.
    await page.evaluate(() => {
      (window as unknown as { gedruckt: number }).gedruckt = 0;
      window.print = () => {
        (window as unknown as { gedruckt: number }).gedruckt += 1;
        window.dispatchEvent(new Event('beforeprint'));
      };
    });
    const drucken = page.getByRole('button', { name: 'Drucken / als PDF' });
    await expect(drucken).toBeEnabled();
    await drucken.click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { gedruckt: number }).gedruckt))
      .toBe(1);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('[data-lfh="fassung-kopf"][data-nummer="2"]').first()).toBeVisible();
    await expect(organigramm.getByText(ILS)).toBeVisible();
    await page.context().setOffline(false);
  });
});
