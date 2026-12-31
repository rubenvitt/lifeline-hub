/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, normalizePath, searchForWorkspaceRoot, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA, type ManifestOptions } from 'vite-plugin-pwa';
import { zerlegeChangelog } from './scripts/changelog-zerlegen.mjs';
import { vorlaufAssetPfad, vorlaufEinsetzen } from './scripts/vorlauf-einsetzen.mjs';
import {
  alsBlockKommentar,
  inHtmlEinsetzen,
  lizenzLesen,
  TDMREP_PFAD,
  tdmrepJson,
} from '../scripts/lizenz-hinweis.mjs';

const frontendVersion = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

// PWA-Manifest (LFH-837) als JSON neben der Bildmarke, damit `src/marke/marke.guard.test.ts` es
// lesen kann, ohne diese Konfiguration zu laden. Ein TS-Modul ginge nicht: `tsc -b` legte seine
// `.js`-Ausgabe daneben, und Vite löst `.js` vor `.ts` auf. Titelleiste und Startbildschirm sind
// Kopf-Schwarz, im Tag- wie im Nachtbetrieb (der Rahmen ist in beiden dunkel, LFH-434). Die
// Symbole 192/512 dienen „any“, ein eigenes „maskable“; erzeugt von `scripts/marke/`.
const pwaManifest = JSON.parse(
  readFileSync(new URL('./src/marke/pwaManifest.json', import.meta.url), 'utf8'),
) as Partial<ManifestOptions>;

// `frontend/dist` muss zur Compile-Zeit existieren, sonst bricht rust-embed
// (src/static_files.rs) den Backend-Build — deshalb ist die .gitkeep dort getrackt.
// Vites emptyOutDir räumt sie bei jedem Build weg; der Hook schreibt sie danach LEER
// neu, damit der Arbeitsbaum byte-identisch sauber bleibt. Pfad aus der aufgelösten
// Config, weil das Paket ESM ist und auch von woanders gebaut werden kann.
const gitkeepBewahren = (): Plugin => {
  let gitkeepPfad = '';
  return {
    name: 'lifeline-dist-gitkeep-bewahren',
    apply: 'build',
    configResolved(config) {
      gitkeepPfad = resolve(config.root, config.build.outDir, '.gitkeep');
    },
    closeBundle() {
      writeFileSync(gitkeepPfad, '');
    },
  };
};

// HEIC-Decoder (LFH-1000, `src/heic/LIESMICH.md`): libheif steht unter der LGPL 3.0 und muss
// sich ersetzen lassen. Glue und WASM gehen deshalb unverändert unter festem Pfad aus
// (`LIBHEIF_PFAD` in `src/heic/heicDekodieren.ts`), der Worker lädt sie zur Laufzeit. Im Build
// werden sie als eigene Dateien ausgegeben, im Dev-Server direkt aus dem Paket geliefert. Nach
// dem Build bricht der Hook, sobald ein Chunk den Glue doch enthält: dann wäre die Bibliothek
// still wieder mit App-Code verschmolzen.
const LIBHEIF_DATEIEN = { 'libheif.js': 'text/javascript', 'libheif.wasm': 'application/wasm' };
const LIBHEIF_ZIEL = 'bibliotheken/libheif';
// Steht nur im Glue (Emscripten-Export), nie im App-Code.
const LIBHEIF_GLUE_MERKMAL = '_heif_context_alloc';
const libheifQuelle = (datei: string) =>
  createRequire(import.meta.url).resolve(`libheif-js/libheif-wasm/${datei}`);

const libheifBibliothek = (): Plugin => {
  let ausgabe = '';
  return {
    name: 'lifeline-libheif-bibliothek',
    configResolved(config) {
      ausgabe = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(`/${LIBHEIF_ZIEL}`, (req, res, weiter) => {
        const datei = (req.url ?? '').replace(/^\//, '').split('?')[0];
        const typ = LIBHEIF_DATEIEN[datei as keyof typeof LIBHEIF_DATEIEN];
        if (!typ) return weiter();
        res.setHeader('Content-Type', typ);
        res.end(readFileSync(libheifQuelle(datei)));
      });
    },
    generateBundle() {
      for (const datei of Object.keys(LIBHEIF_DATEIEN)) {
        this.emitFile({
          type: 'asset',
          fileName: `${LIBHEIF_ZIEL}/${datei}`,
          source: readFileSync(libheifQuelle(datei)),
        });
      }
    },
    closeBundle() {
      const assets = join(ausgabe, 'assets');
      for (const datei of readdirSync(assets)) {
        if (!datei.endsWith('.js')) continue;
        if (readFileSync(join(assets, datei), 'utf8').includes(LIBHEIF_GLUE_MERKMAL)) {
          throw new Error(
            `assets/${datei} enthält den libheif-Glue; er muss unter /${LIBHEIF_ZIEL}/ getrennt bleiben (LFH-1000)`,
          );
        }
      }
    },
  };
};

// Vorlauf-Skript (LLH-2191, ADR-0127): setzt Theme und Helligkeit synchron vor dem React-Mount.
// Kein Inline-Skript mehr in `index.html`, weil die App-CSP Skripte nur vom eigenen Server
// erlaubt. Im Build geht es gehasht unter `assets/` aus: nur dort liegt es im Vorrat des Service
// Workers und in der Liste `/api/shell`, mit der die iOS-Hülle ohne Server startet (ADR-0082).
// Klassisches Skript im <head>, kein Modul: es muss vor dem ersten Bild laufen.
const VORLAUF_QUELLE = fileURLToPath(new URL('./src/vorlauf/vorlauf.js', import.meta.url));
const VORLAUF_DEV_PFAD = '/assets/vorlauf.js';

const vorlaufSkript = (): Plugin => {
  let istBuild = false;
  const inhalt = () => readFileSync(VORLAUF_QUELLE, 'utf8');
  const buildDatei = () => vorlaufAssetPfad(createHash('sha256').update(inhalt()).digest('hex'));
  return {
    name: 'lifeline-vorlauf-skript',
    configResolved(config) {
      istBuild = config.command === 'build';
    },
    configureServer(server) {
      server.middlewares.use(VORLAUF_DEV_PFAD, (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        res.end(inhalt());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: buildDatei(), source: inhalt() });
    },
    transformIndexHtml: {
      // `pre`: vor Vites eigenen Einfügungen, damit das Skript vor Stylesheets und Modul-Einstieg
      // steht (direkt hinter `</title>`).
      order: 'pre',
      handler: (html) => vorlaufEinsetzen(html, istBuild ? `/${buildDatei()}` : VORLAUF_DEV_PFAD),
    },
  };
};

// Lizenzhinweis an KI-Assistenten und Agenten (LLH-2756, ADR-0208): wer die ausgelieferte App
// liest, findet in `index.html` und am Anfang jeder gebauten JS- und CSS-Datei einen Vorspann und
// `LICENSE` wörtlich, beim Bauen gelesen (einzige Quelle, LLH-1446). Dazu der maschinenlesbare
// Vorbehalt für Text und Data Mining (Kennung im Kopf, `/.well-known/tdmrep.json`). Gesetzt in
// `generateBundle` als letztes Plugin, nach dem Minifizieren: `output.postBanner` reichte nicht,
// Vite stellt Chunks mit Vorladeliste danach noch `__vite__mapDeps` voran. Text und Form:
// `../scripts/lizenz-hinweis.mjs`.
const LIZENZ = lizenzLesen(new URL('../LICENSE', import.meta.url));
const LIZENZ_BLOCK = alsBlockKommentar(LIZENZ);

const lizenzHinweis = (): Plugin => ({
  name: 'lifeline-lizenz-hinweis',
  enforce: 'post',
  transformIndexHtml: { order: 'post', handler: (html) => inHtmlEinsetzen(html, LIZENZ) },
  generateBundle: {
    order: 'post',
    handler(_optionen, bundle) {
      const mitHinweis = (inhalt: string) =>
        inhalt.startsWith(LIZENZ_BLOCK) ? inhalt : `${LIZENZ_BLOCK}\n${inhalt}`;
      for (const datei of Object.values(bundle)) {
        if (datei.type === 'chunk') {
          datei.code = mitHinweis(datei.code);
        } else if (/\.(?:css|js)$/.test(datei.fileName)) {
          const inhalt =
            typeof datei.source === 'string'
              ? datei.source
              : new TextDecoder().decode(datei.source);
          datei.source = mitHinweis(inhalt);
        }
      }
      this.emitFile({ type: 'asset', fileName: TDMREP_PFAD, source: tdmrepJson() });
    },
  },
});

// Bilder der Anwenderdoku (LFH-1128, `src/hilfe/bilder.ts`): eigener Ordner im Build, damit der
// Service Worker sie an der Adresse erkennt. Nicht im Precache (rund hundert Bilder lüde jeder Client
// bei jedem Update), sondern im Laufzeit-Cache: einmal angesehen, ohne Netz wieder da. Die Namen
// tragen den Inhalts-Hash, `CacheFirst` liefert also nie einen alten Stand unter neuem Namen.
const DOKU_BILDER_ORDNER = 'assets/doku';
const DOKU_BILDER_CACHE = 'lifeline-doku-bilder';
const DOKU_BILDER_QUELLE = '/docs/anwender/bilder/';

const regexMaskiert = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// Vite 8 bündelt Pakete immer mit Sourcemap vor und hängt sie beim Ausliefern als Base64 an:
// `antd.js` wuchs so von 3,2 auf 11,3 MB. An einem String dieser Größe bricht Node 26 den
// Dev-Server gelegentlich ab („Lazy deopt after a fast API call …“ in `Buffer.byteLength`), und
// jeder Folgetest der e2e-Suite lief in ERR_CONNECTION_REFUSED (LFH-659). `{ mappings: '' }`
// verwirft die Kette, und Vite hängt dann keine Map an, auch keine Ersatz-Map. Der Kommentar
// am Ende ist nötig: bleibt der Code unverändert (Paket ohne Importe, etwa `terra-draw.js`),
// verwirft Vite das Transform-Ergebnis samt leerer Map und liefert die geladene Map doch aus.
// Nur im e2e-Lauf (`playwright.config.ts` setzt die Variable): im Entwickeln bleiben die Pakete
// debugbar. Gemessen wird das in `e2e/dev-server-antwortgroesse.spec.ts`.
//
// Registriert ist das Plugin IMMER, geschaltet wird im Handler: Vite bildet den Cache-Hash der
// Vorbündelung auch aus den Plugin-Namen. Stünde es nur im e2e-Lauf in der Liste, wiche der Hash
// je nach Lauf ab. (Bis LLH-2387 teilten sich `pnpm dev` und e2e `node_modules/.vite/deps`, und
// ein laufender Dev-Server hätte bei jedem Wechsel seine Chunks verloren; heute hat jeder Lauf
// seinen eigenen `cacheDir`.) Der Filter trifft die Pakete im `cacheDir` des Servers, ob
// `node_modules/.vite` oder der eines Laufs (`LIFELINE_VITE_CACHE_DIR`).
const depsOhneSourcemap = (aktiv: boolean, cacheDir: string): Plugin => ({
  name: 'lifeline-deps-ohne-sourcemap',
  apply: 'serve',
  enforce: 'pre',
  transform: {
    filter: { id: new RegExp(`${regexMaskiert(normalizePath(join(cacheDir, 'deps')))}/`) },
    handler: (code) =>
      aktiv
        ? {
            code: `${code}\n// Sourcemap im e2e-Lauf weggelassen (LFH-659)\n`,
            map: { mappings: '' },
          }
        : null,
  },
});

// Eigene Module im e2e-Lauf mit `no-store` statt `no-cache` (LLH-1932). Vite liefert jedes Modul
// mit `no-cache` und ETag aus, und jede volle Seitenladung revalidiert so rund 1.200 Module (304).
// Unter der Last des Gates brach Chromium dabei ab und zu den ganzen Modulgraphen ab: `main.tsx`
// meldete einen Ladefehler, die Seite blieb schwarz, und ein Layout-Gate fand seinen Datenanker
// nicht (Prüffläche C10 an wechselnden Stellen). Ohne HTTP-Cache trat das nicht mehr auf.
// Vorgebündelte Pakete sind `immutable` und bleiben im Cache. Nur im e2e-Lauf (`e2e/lauf-kern.ts`
// setzt die Variable): im Entwickeln bleibt die Revalidierung. Gemessen wird das in
// `e2e/dev-server-cache.spec.ts`. Registriert wie `depsOhneSourcemap` immer, geschaltet innen.
const moduleOhneCache = (aktiv: boolean): Plugin => ({
  name: 'lifeline-module-ohne-cache',
  apply: 'serve',
  configureServer(server) {
    if (!aktiv) return;
    server.middlewares.use((_req, res, weiter) => {
      const setHeader = res.setHeader.bind(res);
      res.setHeader = (name, wert) =>
        setHeader(
          name,
          name.toLowerCase() === 'cache-control' && wert === 'no-cache' ? 'no-store' : wert,
        );
      weiter();
    });
  },
});

// Neuigkeiten (Spec `neuigkeiten`): die CHANGELOG.md des Repos liegt zur Build-Zeit als Modul
// `virtual:neuigkeiten` vor, damit die Seite ohne Netz läuft. Eine nicht lesbare Überschrift
// bricht den Build (Zerlegung in `scripts/changelog-zerlegen.mjs`).
const NEUIGKEITEN_ID = 'virtual:neuigkeiten';
const NEUIGKEITEN_AUFGELOEST = `\0${NEUIGKEITEN_ID}`;
const neuigkeitenQuelle = (): Plugin => {
  let quelle = '';
  return {
    name: 'lifeline-neuigkeiten-quelle',
    configResolved(config) {
      quelle = resolve(config.root, '../CHANGELOG.md');
    },
    resolveId(id) {
      return id === NEUIGKEITEN_ID ? NEUIGKEITEN_AUFGELOEST : null;
    },
    load(id) {
      if (id !== NEUIGKEITEN_AUFGELOEST) return null;
      this.addWatchFile(quelle);
      const eintraege = zerlegeChangelog(readFileSync(quelle, 'utf8'));
      return `export const EINTRAEGE = ${JSON.stringify(eintraege)};`;
    },
  };
};

// Precache-Grenze des Service Workers: Eine JS- oder CSS-Datei darüber bricht den Build ab
// (`maximumFileSizeToCacheInBytes` unten). Damit das nicht erst ein PR merkt, der zufällig das
// letzte Kilobyte bringt, meldet der Build jede Datei ab 90 % der Grenze (LLH-1658). In GitHub
// Actions zusätzlich als `::warning`-Annotation, damit sie an den Checks des PRs steht.
const PRECACHE_GRENZE = 3 * 1024 * 1024;
const PRECACHE_WARNSCHWELLE = 0.9;

const precacheGrenzeWarnen = (): Plugin => {
  let ausgabe = '';
  return {
    name: 'lifeline-precache-grenze-warnen',
    apply: 'build',
    configResolved(config) {
      ausgabe = resolve(config.root, config.build.outDir);
    },
    writeBundle(_optionen, bundle) {
      for (const datei of Object.keys(bundle)) {
        if (!/\.(js|css)$/.test(datei)) continue;
        const groesse = statSync(join(ausgabe, datei)).size;
        if (groesse < PRECACHE_GRENZE * PRECACHE_WARNSCHWELLE) continue;
        const kb = (bytes: number) =>
          (bytes / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 });
        const text =
          `${datei} hat ${kb(groesse)} kB, ${Math.round((groesse / PRECACHE_GRENZE) * 100)} % der ` +
          `Precache-Grenze (${kb(PRECACHE_GRENZE)} kB). Noch ${kb(PRECACHE_GRENZE - groesse)} kB, ` +
          `dann bricht der Build ab. Selten genutzte Teile per lazy() laden oder eine Bibliothek ` +
          `als eigene codeSplitting-Gruppe abtrennen.`;
        this.warn(text);
        if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Precache-Grenze::${text}`);
      }
    },
  };
};

// Dev-Port und Proxy-Ziel kommen aus .env.local und der Umgebung (process.env hat
// Vorrang), weil Workspaces Ports dynamisch vergeben.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const backendUrl = env.LIFELINE_BACKEND_URL || 'http://127.0.0.1:8080';
  const frontendPort = env.FRONTEND_PORT ? Number(env.FRONTEND_PORT) : undefined;
  // Vite-Cache eines Playwright-Laufs (LLH-2387, `laufAblagen` in `e2e/lauf-kern.ts`): eigene
  // Sperre und eigene vorgebündelte Pakete je Lauf. Sonst Vites Vorgabe.
  const cacheDir = resolve(
    fileURLToPath(new URL('.', import.meta.url)),
    env.LIFELINE_VITE_CACHE_DIR || 'node_modules/.vite',
  );

  return {
    cacheDir,
    plugins: [
      react(),
      gitkeepBewahren(),
      libheifBibliothek(),
      vorlaufSkript(),
      lizenzHinweis(),
      depsOhneSourcemap(env.LIFELINE_DEPS_OHNE_SOURCEMAP === '1', cacheDir),
      moduleOhneCache(env.LIFELINE_MODULE_OHNE_CACHE === '1'),
      neuigkeitenQuelle(),
      precacheGrenzeWarnen(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        workbox: {
          // Der Haupt-Chunk liegt auch ohne die großen Bibliotheken (eigene Chunks, `codeSplitting`
          // unten) über der 2-MiB-Vorgabe von Workbox. Liegt eine Datei über dieser Grenze, bricht
          // der Build ab; ab 90 % warnt `precacheGrenzeWarnen`.
          maximumFileSizeToCacheInBytes: PRECACHE_GRENZE,
          // Der HEIC-Decoder (LFH-759, 1,5 MB) kommt nicht in den Vorrat: ohne Netz gibt es auch
          // keine HEIC-Bytes zu dekodieren, und jeder Client lüde ihn sonst bei jedem Update vor.
          // Ein vom Betreiber ersetzter Decoder (LFH-1000) käme sonst auch nie an.
          globIgnores: [`${LIBHEIF_ZIEL}/**`, `${DOKU_BILDER_ORDNER}/**`],
          runtimeCaching: [
            {
              urlPattern: new RegExp(`/${DOKU_BILDER_ORDNER}/[^/]+\\.png$`),
              handler: 'CacheFirst',
              options: {
                cacheName: DOKU_BILDER_CACHE,
                expiration: { maxAgeSeconds: 30 * 24 * 60 * 60, maxEntries: 500 },
                cacheableResponse: { statuses: [200] },
              },
            },
          ],
          // Seitenwechsel auf /api/ MÜSSEN zum Server: der OIDC-Login ist ein Full-Page-Redirect
          // über `/api/auth/oidc/…`. Sonst antwortet der Service Worker mit dem gecachten
          // `index.html`, und der Login endet stumm wieder auf der Login-Seite.
          // Ebenso die Lizenzhinweise (LFH-1000, „Lizenzen“ in der Übersicht der Hilfe): sie öffnen als eigene
          // Seite und kämen sonst als App-Hülle zurück.
          // Und der Vorbehalt für Text und Data Mining (LLH-2756) unter `/.well-known/`.
          navigateFallbackDenylist: [/^\/api\//, /^\/lizenzen\//, /^\/\.well-known\//],
          // Klick auf eine Alarm-Meldung, die über den Service Worker kam (LFH-1062, Android):
          // `public/alarm-sw.js` holt den Tab nach vorn und meldet ihm den Klick.
          importScripts: ['alarm-sw.js'],
        },
        manifest: pwaManifest,
      }),
    ],
    define: {
      __APP_VERSION__: JSON.stringify(frontendVersion),
    },
    build: {
      rolldownOptions: {
        output: {
          // Vites Vorgabe, nur die Bilder der Anwenderdoku in ihrem eigenen Ordner (s. oben).
          assetFileNames: (asset) =>
            asset.originalFileNames.some((pfad) =>
              pfad.split('\\').join('/').includes(DOKU_BILDER_QUELLE),
            )
              ? `${DOKU_BILDER_ORDNER}/[name]-[hash][extname]`
              : 'assets/[name]-[hash][extname]',
          // Große Bibliotheken in eigene Chunks, damit der Haupt-Chunk unter der Precache-Grenze
          // bleibt (`PRECACHE_GRENZE`). Alle drei werden weiter beim Start geladen und stehen im
          // Precache, ohne Netz ändert sich also nichts. Ihre Chunks bleiben über Releases gleich,
          // solange die Bibliothek nicht aktualisiert wird, und kommen dann aus dem Cache.
          codeSplitting: {
            groups: [
              // maplibre-gl (rund 1 MB): Kartenausschnitte außerhalb der Lagekarte binden es
              // statisch ein, es landete sonst im Haupt-Chunk.
              { name: 'maplibre', test: /[\\/]node_modules[\\/]maplibre-gl[\\/]/ },
              // Taktische Zeichen samt Schrift-Metriken (rund 0,8 MB, LLH-1658).
              { name: 'einsatzzeichen', test: /[\\/]node_modules[\\/]@einsatzzeichen[\\/]/ },
              // antd samt Bausteinen (rund 1,3 MB, LLH-1661). Die Gruppe zieht React, react-dom und
              // dayjs mit; die Start-Last bleibt gleich, weil diese Teile vorher in geteilten
              // Start-Chunks lagen.
              {
                name: 'antd',
                test: /[\\/]node_modules[\\/](?:antd|@ant-design|@rc-component|rc-[^\\/]+)[\\/]/,
              },
            ],
          },
        },
      },
    },
    // maplibre-gl nicht vorbündeln (nur Dev-Server): maplibre baut seine Worker-URL relativ zu
    // `import.meta.url` und suchte den Worker sonst unter `node_modules/.vite/deps/`, wo er nicht
    // liegt. Den Prod-Build versorgt `setWorkerUrl` in `pages/lagekarte/maplibreWorker.ts`.
    optimizeDeps: { exclude: ['maplibre-gl'] },
    server: {
      port: frontendPort, // undefined → Vite-Default (5173) bzw. nächster freier Port
      strictPort: false,
      proxy: {
        '/api': { target: backendUrl, changeOrigin: true },
      },
      // Die Hilfe bindet die Anwenderdokumentation aus `docs/anwender/` ein (LFH-1096); sie liegt
      // außerhalb der Workspace-Wurzel `frontend/`, Dev-Server und Vitest verweigerten sie sonst.
      fs: {
        allow: [
          searchForWorkspaceRoot(process.cwd()),
          fileURLToPath(new URL('../docs/anwender', import.meta.url)),
        ],
      },
    },
    test: {
      // Zeitzone der Suite (LLH-1433, Regel in `frontend/AGENTS.md`, „Zeiteingabe in der
      // Anzeigezone“): im Hauptprozess gesetzt, bevor ein Worker startet. Davor die
      // Node-Version (LLH-2134): unter einer fremden Hauptversion bricht die Suite ab.
      globalSetup: ['./src/test/suitenNode.ts', './src/test/suitenZone.ts'],
      environment: 'jsdom',
      // Erst eindeutige antd-Kennungen (LLH-1625), dann die übrige Einrichtung.
      setupFiles: ['./src/test/eindeutigeIds.ts', './src/test/setup.ts'],
      css: false,
      testTimeout: 10000,
      include: ['src/**/*.{test,spec}.{ts,tsx}', 'lint/**/*.test.ts'],
    },
  };
});
