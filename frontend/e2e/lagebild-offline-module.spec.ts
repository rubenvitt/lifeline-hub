import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { anmeldenPerApi } from './anmelde-kern';

// Module im vorgehaltenen Lagebild (LLH-2491, Paket A von LLH-2315): Verpflegung und Ablösung
// stehen nach einem Neuladen ohne Netz da. Der Weg des Feldes wie `kommunikationsplan-offline`:
// Seite mit Netz öffnen, Netz weg, NEU LADEN — gegen den Prod-Bundle, den das e2e-Backend
// ausliefert (die Shell kommt offline nur aus dem Precache).
//
// DIE VORBEDINGUNGEN SIND TEIL DER AUSSAGE:
//  - Der Key liegt in der IndexedDB, BEVOR das Netz weggeht (gelesen, nicht erwartet).
//  - `/api/health` scheitert offline; sonst zeigte die Seite schlicht frisch geladene Daten.
//
// Mutationsprobe: ohne `EINSATZ_KEYS.verpflegung` bzw. `EINSATZ_KEYS.abloesungen` in
// `LAGEBILD_OFFLINE.einsatz` (`src/api/queryKeys.ts`) wird die Vorbedingung rot.

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const ZEITFENSTER = 'Mittag Deich';
const EINHEIT = 'Zug Nord';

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

async function anlegen(page: Page, pfad: string, data: unknown): Promise<{ id: number }> {
  const antwort = await page.request.post(pfad, { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return (await antwort.json()) as { id: number };
}

/** Netz weg — und nachweislich weg; dann dieselbe Adresse neu laden. */
async function ohneNetzNeuLaden(page: Page, pfad: string) {
  await page.context().setOffline(true);
  expect(
    await page.evaluate(() =>
      fetch('/api/health', { cache: 'no-store' }).then(
        (a) => `beantwortet ${a.status}`,
        () => 'scheitert',
      ),
    ),
  ).toBe('scheitert');
  await page.goto(pfad);
  await expect(page).not.toHaveURL(/\/login/);
}

test.describe('Module im vorgehaltenen Lagebild ohne Netz (LLH-2491)', () => {
  test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

  test.afterEach(async ({ page }) => {
    await page.context().setOffline(false);
  });

  test('Verpflegung: Zeitfenster stehen nach einem Neuladen ohne Netz da', async ({ page }) => {
    test.setTimeout(180_000);
    await anmeldenPerApi(page, 'admin', PW);
    await serviceWorkerZustaendig(page);
    const e = (
      await anlegen(page, '/api/incidents', {
        bezeichnung: `E2E Verpflegung offline ${Date.now()}`,
      })
    ).id;
    const jetzt = Date.now();
    const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
    await anlegen(page, `/api/incidents/${e}/catering/time-slots`, {
      bezeichnung: ZEITFENSTER,
      von_at: zeit(-10),
      bis_at: zeit(110),
      bedarf_kraefte: 30,
      bedarf_betreute: 10,
      sonderkost: {},
    });

    const pfad = `/einsaetze/${e}/verpflegung`;
    await page.goto(pfad);
    await expect(page.getByText(ZEITFENSTER).first()).toBeVisible();

    // (1) Vorbedingung: die Verpflegung liegt auf der Platte.
    await expect
      .poll(() => vorgehalteneKeys(page), { timeout: 20_000 })
      .toContain(`einsatz-verpflegung/${e}`);

    // (2) + (3) Netz weg, neu laden: das Zeitfenster steht, keine Fehlermeldung statt der Liste.
    await ohneNetzNeuLaden(page, pfad);
    await expect(page.getByText(ZEITFENSTER).first()).toBeVisible();
    await expect(page.getByText(/konnte nicht geladen werden/)).toHaveCount(0);
  });

  test('Ablösung: laufende Schichten stehen nach einem Neuladen ohne Netz da', async ({ page }) => {
    test.setTimeout(180_000);
    await anmeldenPerApi(page, 'admin', PW);
    await serviceWorkerZustaendig(page);
    const e = (
      await anlegen(page, '/api/incidents', { bezeichnung: `E2E Ablösung offline ${Date.now()}` })
    ).id;
    const basis = `/api/incidents/${e}`;
    const zug = await anlegen(page, `${basis}/units`, { name: EINHEIT });
    const vorher = new Date(Date.now() - 60 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
    await anlegen(page, `${basis}/units/${zug.id}/timeline`, {
      art: 'eintreffen',
      zeitpunkt_at: vorher,
    });
    await anlegen(page, `${basis}/reliefs`, { einheit_id: zug.id, rhythmus_minuten: 360 });

    const pfad = `/einsaetze/${e}/abloesung`;
    const karte = page.getByRole('article', { name: `Schicht ${EINHEIT}` });
    await page.goto(pfad);
    await expect(karte).toBeVisible();

    // (1) Vorbedingung: die laufenden Ablösungen liegen auf der Platte.
    await expect
      .poll(() => vorgehalteneKeys(page), { timeout: 20_000 })
      .toContain(`einsatz-abloesungen/${e}/liste/laufend`);

    // (2) + (3) Netz weg, neu laden: die Schicht steht, keine Fehlermeldung statt der Liste.
    await ohneNetzNeuLaden(page, pfad);
    await expect(karte).toBeVisible();
    await expect(page.getByText(/konnte nicht geladen werden/)).toHaveCount(0);
  });
});
