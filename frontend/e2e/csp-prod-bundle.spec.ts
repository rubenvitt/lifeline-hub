import { expect, test, type ConsoleMessage } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anmeldenPerApi } from './anmelde-kern';
import { drohnenLageSimulieren, drohnenquelleAnlegen } from './drohne-kern';
import { einsatzPerApi } from './einsatz-kern';
import { kartenConfigBeantworten } from './kartenFixture';
import { oeffneEbenenGruppe } from './leisten-kern';
import { pngMitMassen } from './pdf-kern';
import { ADMIN, ADMIN_PW } from './rollen-kern';

/**
 * Die App-CSP gilt scharf (LLH-2234, ADR-0127, Spec D4 in
 * `docs/superpowers/specs/2026-12-01-zkxw12xz-csp-scharf-design.md`): läuft der Prod-Bundle unter
 * `FRONTEND_CSP` aus `crates/lifeline-fachmodule/src/schutzkoepfe.rs`, ohne dass der Browser etwas blockt? Jeder Schritt
 * fährt einen Pfad, der eine eigene Direktive braucht: maplibre-Worker (`worker-src`), HEIC-Decoder
 * (Modul-Worker und WASM, `'wasm-unsafe-eval'`), Kartenbild als `blob:`-Bildquelle in maplibre,
 * Drohnen-Livebild über MSE (`media-src blob:`, Worker von hls.js), direkte Kartenquelle und
 * Webcam (`connect-src`/`img-src https:`).
 *
 * PROD-BUNDLE nötig: Vite schickt keine CSP. Ausgeliefert vom e2e-Backend (`src/static_files.rs`
 * liest `frontend/dist` im Debug-Build vom Dateisystem, mit den echten Köpfen), deshalb läuft die
 * Seite gegen die Backend-Origin wie `lagekarte-offline-precache.spec.ts`. Fehlt der Bundle,
 * scheitert die Spec laut: eine still übersprungene CSP-Prüfung wäre das Anti-Ziel. Schritt 7 des
 * Sammel-Gates baut ihn (`prod_bundle_bereitstellen`).
 *
 * GESAMMELT werden Verstöße auf zwei Wegen: ein `securitypolicyviolation`-Hörer am Dokument (per
 * Init-Skript vor jedem Skript der Seite, über eine Bindung auch über Navigationen hinweg) und die
 * Konsole von Seite und Workern („Content Security Policy“; Verstöße in einem Worker sieht das
 * Dokument nicht). Am Ende jedes Abschnitts müssen beide leer sein.
 *
 * TRAGEND sind die Gegenproben: der Kopf an `/` ist scharf und ohne Report-Only-Kopf, und ein
 * eingefügtes `http:`-Bild löst genau einen `img-src`-Verstoß aus. Gegen den alten Stand (volle
 * Policy nur als Report-Only) wird die erste rot. Damit ein Verstoß nicht erst nach der Prüfung
 * eintrifft, setzt jede Prüfung eine Sperrmarke (ein weiteres geblocktes Bild) und wartet auf
 * deren Verstoß: was der Schritt vorher ausgelöst hat, ist dann schon gemeldet.
 */

const distIndex = fileURLToPath(new URL('../dist/index.html', import.meta.url));

/** Backend-Port aus der Lauf-Entscheidung der playwright.config: der Bundle kommt vom Backend. */
const lauf = process.env.LIFELINE_E2E_LAUF;
const backendUrl = lauf
  ? `http://127.0.0.1:${(JSON.parse(lauf) as { backendPort: number }).backendPort}`
  : '';

/*
 * WebKit ohne Service Worker (LLH-2347): Der Prod-Bundle registriert `sw.js`, und sobald er die
 * Seite steuert, gehen ihre Abrufe in WebKit an `page.route` vorbei. Schritt 5 simuliert die
 * Drohnenquelle per Route (`drohnenLageSimulieren`); ohne Abfangen kam die Quelle ohne Video an,
 * der Knopf „Livebild“ erschien nie, und der Lauf auf alpha blieb im Test-Timeout stehen. Chromium
 * und Firefox behalten den Service Worker, dort bleibt seine Registrierung unter der Policy geprüft.
 */
test.use({
  baseURL: backendUrl || undefined,
  serviceWorkers: async ({ browserName }, setzen) => {
    await setzen(browserName === 'webkit' ? 'block' : 'allow');
  },
});

const HEIC = readFileSync(join(process.cwd(), 'src/heic/__fixtures__/hochkant.heic'));
const ORT = { lat: 50.9571, lon: 10.2525 };
/** Direkte Kartenquelle (`proxy=false`) und Webcam: `.invalid` löst nie auf, das Netz scheitert. */
const DIREKTER_STIL = 'https://kacheln.csp-probe.invalid/style.json';
const WEBCAM_BILD = 'https://webcam.csp-probe.invalid/bild.jpg';
const GEGENPROBE_BILD = 'http://csp-gegenprobe.invalid/x.png';
/** Host der Sperrmarken; jede Marke bekommt einen eigenen Unterhost. */
const SPERRMARKE = 'csp-sperrmarke.invalid';

interface Verstoss {
  directive: string;
  blocked: string;
}

/**
 * Init-Skript: Hörer auf `securitypolicyviolation` (an `document`, Capture) und ein Mitschnitt der
 * `blob:`-Ladungen über `fetch` samt Typ des Blobs (maplibre holt eine Bildquelle per `fetch`).
 */
function sammler() {
  const fenster = window as unknown as {
    __cspVerstoesse: { directive: string; blocked: string }[];
    __cspMelden?: (v: { directive: string; blocked: string }) => void;
    __blobLadungen: { typ: string; ok: boolean }[];
  };
  fenster.__cspVerstoesse = [];
  document.addEventListener(
    'securitypolicyviolation',
    (e) => {
      const v = { directive: e.effectiveDirective, blocked: e.blockedURI };
      fenster.__cspVerstoesse.push(v);
      fenster.__cspMelden?.(v);
    },
    true,
  );
  fenster.__blobLadungen = [];
  const typen = new Map<string, string>();
  const erzeuge = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (objekt: Blob | MediaSource) => {
    const url = erzeuge(objekt);
    typen.set(url, objekt instanceof Blob ? objekt.type : 'MediaSource');
    return url;
  };
  const holen = window.fetch.bind(window);
  window.fetch = (eingabe: RequestInfo | URL, init?: RequestInit) => {
    const url = eingabe instanceof Request ? eingabe.url : String(eingabe);
    const antwort = holen(eingabe, init);
    if (url.startsWith('blob:')) {
      const typ = typen.get(url) ?? 'unbekannt';
      antwort.then(
        (a) => fenster.__blobLadungen.push({ typ, ok: a.ok }),
        () => fenster.__blobLadungen.push({ typ, ok: false }),
      );
    }
    return antwort;
  };
}

test('Prod-Bundle unter scharfer CSP: keine Verstöße in Seiten, Karte, HEIC, Livebild und Quellen', async ({
  page,
  browserName,
}) => {
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');
  if (!existsSync(distIndex)) {
    throw new Error(
      `frontend/dist fehlt (${distIndex}): der CSP-Prüflauf braucht den Prod-Bundle.\n` +
        "  Vorher 'mise exec -- pnpm -C frontend build' (oder ./scripts/check-all.sh --nur e2e).",
    );
  }
  test.setTimeout(240_000);

  const verstoesse: Verstoss[] = [];
  const konsole: string[] = [];
  const worker: string[] = [];
  await page.exposeFunction('__cspMelden', (v: Verstoss) => verstoesse.push(v));
  await page.addInitScript(sammler);
  const merkeKonsole = (m: ConsoleMessage) => {
    if (m.text().includes('Content Security Policy')) konsole.push(m.text());
  };
  page.on('console', merkeKonsole);
  page.on('worker', (w) => {
    worker.push(w.url());
    w.on('console', merkeKonsole);
  });

  let marken = 0;
  /**
   * Keine Verstöße seit der letzten Prüfung: erst eine Sperrmarke setzen und auf ihren Verstoß
   * warten, dann prüfen. Danach beginnt die Sammlung neu.
   */
  async function ohneVerstoss(wo: string, erwartet: Verstoss[] = []) {
    const host = `m${++marken}.${SPERRMARKE}`;
    await page.evaluate((src) => {
      const bild = document.createElement('img');
      bild.hidden = true;
      bild.src = src;
      document.body.append(bild);
    }, `http://${host}/x.png`);
    await expect
      .poll(() => verstoesse.some((v) => v.blocked.includes(host)), {
        message: `${wo}: der Verstoß der Sperrmarke kam nie an (Hörer tot?)`,
      })
      .toBe(true);
    const gemeldet = verstoesse
      .filter((v) => !v.blocked.includes(SPERRMARKE))
      .map((v) => ({ directive: v.directive, blocked: v.blocked }));
    expect(gemeldet, `${wo}: CSP-Verstöße am Dokument`).toEqual(erwartet);
    expect(
      konsole.filter(
        (t) => !t.includes(SPERRMARKE) && !erwartet.some((e) => t.includes(e.blocked)),
      ),
      `${wo}: CSP-Meldungen in der Konsole (auch aus Workern)`,
    ).toEqual([]);
    verstoesse.length = 0;
    konsole.length = 0;
  }

  await anmeldenPerApi(page, ADMIN, ADMIN_PW, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E CSP ${Date.now()}`);
  const ortGesetzt = await page.request.patch(`/api/incidents/${einsatzId}`, {
    data: { einsatzort_lat: ORT.lat, einsatzort_lon: ORT.lon },
  });
  expect(ortGesetzt.ok(), await ortGesetzt.text()).toBe(true);

  await test.step('Gegenprobe: Kopf scharf, Hörer meldet einen img-src-Verstoß', async () => {
    const antwort = await page.goto('/');
    expect(antwort, 'keine Antwort auf /').not.toBeNull();
    const koepfe = await antwort!.allHeaders();
    expect(koepfe['content-security-policy'], 'CSP-Kopf an /').toContain("script-src 'self'");
    expect(
      koepfe['content-security-policy-report-only'],
      'Report-Only-Kopf an / (alter Stand)',
    ).toBeUndefined();
    await expect(page).toHaveURL(/\/einsaetze/);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    await page.evaluate((src) => {
      const bild = document.createElement('img');
      bild.src = src;
      document.body.append(bild);
    }, GEGENPROBE_BILD);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __cspVerstoesse: Verstoss[] }).__cspVerstoesse.filter((v) =>
              v.blocked.includes('csp-gegenprobe.invalid'),
            ).length,
        ),
      )
      .toBe(1);
    await ohneVerstoss('Gegenprobe', [{ directive: 'img-src', blocked: GEGENPROBE_BILD }]);
  });

  await test.step('1 · Hauptseiten', async () => {
    const seiten: [string, () => Promise<void>][] = [
      ['/einsaetze', () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()],
      [
        `/einsaetze/${einsatzId}`,
        () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible(),
      ],
      [
        `/einsaetze/${einsatzId}/etb`,
        () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible(),
      ],
      [
        `/einsaetze/${einsatzId}/einstellungen/allgemein`,
        () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible(),
      ],
      ['/hilfe', () => expect(page.locator('[data-lfh="druck-kapitel"]').first()).toBeVisible()],
      [
        `/einsaetze/${einsatzId}/etb/druck`,
        () =>
          expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled({
            timeout: 30_000,
          }),
      ],
    ];
    for (const [pfad, steht] of seiten) {
      await page.goto(pfad);
      await steht();
      await ohneVerstoss(pfad);
    }
  });

  const lagekarte = async () => {
    await page.goto(`/einsaetze/${einsatzId}/lagekarte`);
    await expect(page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas')).toHaveCount(
      1,
    );
  };

  await test.step('2 · Lagekarte: der maplibre-Worker startet', async (schritt) => {
    schritt.skip(browserName === 'firefox', 'kein WebGL2 im headless Firefox');
    await lagekarte();
    await expect
      .poll(() => worker.some((u) => /\/assets\/maplibre-gl-worker-[^/]+\.js$/.test(u)), {
        message: 'maplibre-Worker nie gestartet',
      })
      .toBe(true);
    await ohneVerstoss('Lagekarte');
  });

  await test.step('3 · HEIC-Vorschau: Modul-Worker und WASM', async () => {
    const anhang = await page.request.post(`/api/incidents/${einsatzId}/etb/attachments`, {
      multipart: { datei: { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: HEIC } },
    });
    expect(anhang.status(), await anhang.text()).toBe(201);
    const aid = ((await anhang.json()) as { id: number }[])[0].id;
    const eintrag = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: { typ: 'meldung', von: 'ELW 1', an: 'Leitstelle', inhalt: 'Foto', anhang_ids: [aid] },
    });
    expect(eintrag.status(), await eintrag.text()).toBe(201);
    // In komfortabler Dichte trägt die ETB-Zeile das Vorschaubild (wie `anhang-vorschau.spec.ts`).
    await page.evaluate(() => localStorage.setItem('lifeline-hub.dichte', 'komfortabel'));
    await page.goto(`/einsaetze/${einsatzId}/etb`);
    const bild = page
      .getByRole('button', { name: /^Vorschau: IMG_0001\.HEIC, Anhang zu Nr\./ })
      .locator('img');
    await expect(bild).toHaveAttribute('src', /^blob:/, { timeout: 30_000 });
    await expect
      .poll(() => bild.evaluate((i: HTMLImageElement) => i.naturalWidth))
      .toBeGreaterThan(0);
    await ohneVerstoss('HEIC-Vorschau');
  });

  await test.step('4 · Kartenbild als blob:-Bildquelle in maplibre', async (schritt) => {
    schritt.skip(browserName === 'firefox', 'kein WebGL2 im headless Firefox');
    const d = 0.002;
    const ecken = [
      [ORT.lon - d, ORT.lat + d],
      [ORT.lon + d, ORT.lat + d],
      [ORT.lon + d, ORT.lat - d],
      [ORT.lon - d, ORT.lat - d],
    ];
    const hoch = await page.request.post(`/api/incidents/${einsatzId}/map/background-images`, {
      multipart: {
        datei: { name: 'lageplan.png', mimeType: 'image/png', buffer: pngMitMassen(64, 48) },
        ecken: JSON.stringify(ecken),
      },
    });
    expect(hoch.ok(), `Kartenbild: ${hoch.status()} ${await hoch.text()}`).toBe(true);
    await lagekarte();
    // Die App holt das Bild als Blob, maplibre lädt dessen `blob:`-URL per `fetch`.
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (window as unknown as { __blobLadungen: { typ: string; ok: boolean }[] }).__blobLadungen
              .filter((l) => l.typ === 'image/png')
              .map((l) => l.ok),
          ),
        { message: 'maplibre hat die blob:-URL des Kartenbilds nie geladen' },
      )
      .toContain(true);
    await ohneVerstoss('Kartenbild');
  });

  await test.step('5 · Drohnen-Livebild über MSE', async (schritt) => {
    // Das Livebild steht nur an der Lagekarte.
    schritt.skip(browserName === 'firefox', 'kein WebGL2 im headless Firefox (Lagekarte)');
    const quelle = await drohnenquelleAnlegen(page, `Drohne CSP ${Date.now()}`);
    const zu = await page.request.put(`/api/incidents/${einsatzId}/drone/sources/${quelle}`, {
      data: { lagemonitor: false },
    });
    expect(zu.ok(), `Zuschalten: ${zu.status()} ${await zu.text()}`).toBe(true);
    await drohnenLageSimulieren(page, Number(einsatzId), [ORT.lon, ORT.lat]);
    // Geprüft wird der Weg über hls.js (MSE unter `blob:`, Worker von hls.js), den Firefox und
    // ältere Chromium nehmen. Neuere Chromium und Safari spielen HLS selbst und brauchen dafür
    // keine Quelle der Policy; deshalb meldet das Video hier, es könne HLS nicht selbst.
    await page.addInitScript(() => {
      const kann = HTMLMediaElement.prototype.canPlayType;
      HTMLMediaElement.prototype.canPlayType = function (typ: string) {
        return typ === 'application/vnd.apple.mpegurl' ? '' : kann.call(this, typ);
      };
    });
    await lagekarte();
    const leiste = page.locator('#lagekarte-leiste');
    if (!(await leiste.isVisible())) await page.getByRole('button', { name: 'Leiste' }).click();
    await oeffneEbenenGruppe(page, 'drohne');
    await page
      .locator('section[data-paneel="drohne"]')
      .getByRole('button', { name: 'Livebild' })
      .click();
    const video = page.locator('[data-lfh="drohnen-video-fenster"] video');
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), {
        message: 'Livebild spielt nicht',
      })
      .toBeGreaterThanOrEqual(2);
    // hls.js spielt über eine MediaSource unter `blob:` (`media-src blob:`).
    await expect(video).toHaveAttribute('src', /^blob:/);
    await ohneVerstoss('Drohnen-Livebild');
  });

  await test.step('6 · Direkte Kartenquelle (https, ohne Proxy)', async (schritt) => {
    schritt.skip(browserName === 'firefox', 'kein WebGL2 im headless Firefox');
    // So liefert `/api/map/config` eine aktive Online-Quelle mit `proxy=false`: die URL steht
    // unverändert drin. Per Route statt per Admin-API, weil eine aktive Quelle die Grundkarte
    // jeder parallel laufenden Lagekarten-Spec umstellte.
    await kartenConfigBeantworten(page, {
      online_styles: [{ name: 'CSP-Probe direkt', typ: 'vektor', url: DIREKTER_STIL }],
    });
    const anfragen: string[] = [];
    const merke = (r: { url(): string }) => {
      if (r.url().startsWith(DIREKTER_STIL)) anfragen.push(r.url());
    };
    page.on('request', merke);
    await lagekarte();
    // Die Anfrage geht ans Netz (und scheitert dort), sie wird nicht von der CSP geblockt.
    await expect
      .poll(() => anfragen.length, { message: 'Style-JSON der direkten Quelle nie angefragt' })
      .toBeGreaterThan(0);
    await ohneVerstoss('Direkte Kartenquelle');
    page.off('request', merke);
    await page.unroute('**/api/map/config');
  });

  await test.step('7 · Webcam-Standbild über https', async () => {
    const ergebnis = await page.evaluate(
      (src) =>
        new Promise<string>((fertig) => {
          const bild = document.createElement('img');
          bild.onload = () => fertig('geladen');
          bild.onerror = () => fertig('Fehler');
          bild.src = src;
          document.body.append(bild);
        }),
      WEBCAM_BILD,
    );
    // Das Netz scheitert (`.invalid`); geblockt hätte die CSP es mit einem Verstoß.
    expect(ergebnis).toBe('Fehler');
    await ohneVerstoss('Webcam');
  });

  await test.step('Bericht-Endpunkt nimmt einen Bericht an', async () => {
    const status = await page.evaluate(async () => {
      const antwort = await fetch('/api/csp-reports', {
        method: 'POST',
        headers: { 'content-type': 'application/csp-report' },
        body: JSON.stringify({
          'csp-report': {
            'document-uri': `${location.origin}/einsaetze`,
            'effective-directive': 'img-src',
            'blocked-uri': 'http://csp-gegenprobe.invalid/x.png',
            disposition: 'enforce',
          },
        }),
      });
      return antwort.status;
    });
    expect(status).toBe(204);
  });

  await test.step('Notausgang: sw.js trägt die Revision von index.html im erwarteten Format', async () => {
    // `static_files::sw_fuer_modus` hängt im Modus `--csp-nur-bericht` eine Marke an genau diese
    // Revision. Ändert ein Workbox-Update das Format, erreichte der Notausgang installierte
    // Service Worker still nicht mehr (LLH-2234, Spec D2).
    const text = await (await page.request.get('/sw.js')).text();
    expect(text).toMatch(/url:"index\.html",revision:"[^"]+"/);
  });

  test.info().annotations.push({ type: 'worker', description: [...new Set(worker)].join(' | ') });
});
