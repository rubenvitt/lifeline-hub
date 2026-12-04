#!/usr/bin/env node
/**
 * Update-Kanäle der Android-App (LLH-1989, Entwurf D9): welche Kanäle ein frisch veröffentlichtes
 * Release fortschreibt, ob sein Manifest den jeweiligen Kanal ersetzt und ob seine APK die feste
 * Datei im Kanal ersetzt. Dazu das Manifest selbst.
 *
 *   node scripts/release/android-kanal.mjs --kanaele-fuer 1.0.0-beta.2
 *   node scripts/release/android-kanal.mjs --apk-ersetzen android-alpha --neu neu/android.json \
 *     [--alt alt/android.json]
 *   node scripts/release/android-kanal.mjs --kanal android-beta --neu neu/android.json \
 *     [--alt alt/android.json]
 *   node scripts/release/android-kanal.mjs --manifest --version 1.0.0 --version-code 471234 \
 *     --sha256 <hex> --repo <owner/repo>
 *
 * Mit `--app helfer` dieselben vier Formen für die Helfer-App (LLH-2373, ADR-0150, unten
 * „HELFER-APP“): `--kanaele-fuer` und die Kanäle nehmen dann den Release-Tag ohne `v`, das
 * Manifest heißt `helfer.json` und braucht zusätzlich `--release <version>`. Nur dort eine fünfte
 * Form, die den Dateinamen der versionierten APK ausgibt (LLH-2442):
 *
 *   node scripts/release/android-kanal.mjs --app helfer --apk-name --version 1.0.0 --version-code 1242
 *
 * Die erste Form gibt die Kanäle aus, je einer pro Zeile (keine Zeile: kein Kanal). Die zweite
 * gibt `ja` oder `nein` aus (feste APK ersetzen), die dritte `hochladen` oder `behalten`
 * (Manifest), die vierte `android.json`.
 * Aufgerufen von `.github/workflows/android.yml` und `android-helfer.yml`; der Selbsttest (`android-kanal.test.mjs`) läuft
 * in Schritt 8 von `scripts/check-all.sh`.
 *
 * Ein Kanal ist ein Release (`android-alpha`, `android-beta`, `android-stabil`) mit dem Manifest
 * `android.json` und der APK unter festem Namen (`lifeline-hub-android.apk`). Die App liest das
 * Manifest nach ihrem Kanal (`android/kern/…/Kanal.kt`). Die URL im Manifest zeigt auf die APK des
 * versionierten Release, nie auf den Kanal.
 *
 * AUCH STABIL HAT EIN KANAL-RELEASE (Abweichung vom Wortlaut von D9, das
 * `releases/latest/download/` nannte): ein stabiles Release wird „latest“, bevor seine APK gebaut
 * ist. Dort stünde dann 15 bis 45 Minuten lang nichts, bei rotem Bau bis zum Nachbau; stabile Apps
 * bekämen 404, der stabile QR-Code ebenso. `android-stabil` behält dagegen den letzten Stand.
 *
 * MANIFEST WIE `desktop-kanal.mjs`: jeder Vorabkanal nur seine eigenen (eine Beta im Alpha-Kanal
 * höbe jede Alpha-App auf sie, und jede weitere Alpha wäre danach „nicht neuer“), stabile
 * Releases schreiben alle drei fort, und nur vorwärts nach SemVer (überholte Läufe, Handstart
 * eines älteren Tags).
 *
 * FESTE APK NUR AUS DEM EIGENEN KANAL UND NUR VORWÄRTS: Ein QR-Code an der Wand führt über sie
 * immer zu einer Fassung dieses Kanals. Ein stabiles Release schreibt in Alpha und Beta nur das
 * Manifest fort, die feste APK nur in `android-stabil`; wer danach über den Alpha-Code
 * installiert, bekommt die letzte Alpha, legt damit den Kanal `alpha` fest und wird über das
 * Manifest auf das stabile Release gehoben (die App leitet den Kanal beim ersten Start aus ihrer
 * Version ab). Ersetzt wird sie nur, wenn das Release zum Kanal gehört UND sein Manifest den Kanal
 * fortschreibt: ein Handstart eines älteren Tags legt keine ältere APK unter den QR-Code.
 *
 * ALPHA NACH EINEM STABILEN RELEASE (ADR-0019): `alpha` zählt nach `1.0.0` als `1.0.0-alpha.N`
 * weiter. Diese Alphas sind nach SemVer älter als `1.0.0`; Manifest UND feste APK von
 * `android-alpha` bleiben deshalb auf `1.0.0` bzw. der letzten Alpha davor stehen, und Alpha-Apps
 * bekommen bis zur ersten Alpha eines höheren Kerns (`1.1.0-alpha.1`) keine Alpha mehr. Das gilt
 * genauso für die Desktop-Hülle (`desktop-kanal.mjs`) und steht in `docs/betrieb/android-app.md`.
 *
 * HELFER-APP (LLH-2373, ADR-0150): eigene Kanal-Releases `android-helfer-alpha|beta|stabil` mit
 * `helfer.json` und der festen `lifeline-helfer.apk`; die versionierte APK
 * `lifeline-helfer-android-<version>-<code>.apk` hängt am Release-Tag, an dem sie gebaut wurde
 * (`android-helfer.yml`). Die Version der Helfer-App (`HELFER_VERSION`) steigt selten, der Kanal
 * folgt deshalb dem Release-Tag (`release` im Manifest), und vorwärts heißt: Release nicht älter,
 * `version_code` größer und Version nicht kleiner. Das ist die Regel der App
 * (`Updateentscheidung.isNeuerNachCode` im Kern) plus der Release-Tag, damit ein Handstart eines
 * älteren Tags (neue Laufnummer, also größerer Code) den Kanal nicht auf alten Code dreht. Welche
 * Kanäle ein Release fortschreibt und wann die feste APK ersetzt wird, ist wie bei der
 * Lifeline-App, nur nach dem Release-Tag.
 */
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { kanalVon, vergleicheVersion } from './pr-kommentare.mjs';

const VERSION_MUSTER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const SHA256_MUSTER = /^[0-9a-f]{64}$/;
const REPO_MUSTER = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
// `versionCode` ist auf Android ein Int (scripts/android/version.sh).
const VERSION_CODE_GRENZE = 2 ** 31 - 1;

/** Kanal → Release, das ihn trägt. */
export const KANAELE = { alpha: 'android-alpha', beta: 'android-beta', stabil: 'android-stabil' };

function checkVersion(version) {
  if (typeof version !== 'string' || !VERSION_MUSTER.test(version)) {
    throw new Error(`Keine zulässige Version: '${version}'.`);
  }
}

function checkKanal(kanal) {
  if (!Object.values(KANAELE).includes(kanal)) {
    throw new Error(`Unbekannter Kanal: '${kanal}'.`);
  }
}

const isVersionCode = (n) => Number.isInteger(n) && n > 0 && n <= VERSION_CODE_GRENZE;
const apkUrlMuster = (version) =>
  new RegExp(
    `^https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/releases/download/v${version.replaceAll('.', '\\.')}/lifeline-hub-android-${version.replaceAll('.', '\\.')}\\.apk$`,
  );

/** Der Kanal, zu dem ein Tag dieser Version gehört; `null` für eine andere Vorabkennung. */
function kanalDerVersion(version) {
  const vorab = kanalVon(`v${version}`);
  if (vorab === null) return KANAELE.stabil;
  if (vorab === 'alpha' || vorab === 'beta') return KANAELE[vorab];
  return null;
}

/**
 * Die Kanäle, die ein Release dieser Version fortschreibt: eine Alpha den Alpha-, eine Beta den
 * Beta-Kanal, ein stabiles Release alle drei. Eine andere Vorabkennung (etwa `rc`) keinen.
 * @param {string} version  ohne `v`, z. B. `1.0.0-beta.2`
 * @returns {string[]}
 */
export function kanaeleFuer(version) {
  checkVersion(version);
  const eigener = kanalDerVersion(version);
  if (eigener === KANAELE.stabil) return Object.values(KANAELE);
  return eigener === null ? [] : [eigener];
}

/**
 * Ob die APK dieser Version die feste Datei im Kanal ersetzt: nur ein Tag desselben Kanals (im
 * Alpha- und Beta-Kanal also nie ein stabiler).
 * @param {string} kanal  `android-alpha`, `android-beta` oder `android-stabil`
 * @param {string} version  ohne `v`
 */
export function apkErsetzen(kanal, version) {
  checkKanal(kanal);
  checkVersion(version);
  return kanalDerVersion(version) === kanal;
}

/**
 * Ob die APK eines Release die feste Datei im Kanal ersetzt: nur ein Tag desselben Kanals, und nur, wenn sein Manifest den Kanal fortschreibt (`entscheide` → `hochladen`).
 * @param {{ kanal: string, neu: object, alt: object | null }} e  wie bei `entscheide`
 * @returns {{ ersetzen: boolean, grund: string }}
 */
export function apkEntscheidung({ kanal, neu, alt }) {
  const { entscheidung, grund } = entscheide({ kanal, neu, alt });
  if (!apkErsetzen(kanal, neu.version)) {
    return { ersetzen: false, grund: `${neu.version} ist kein Tag von ${kanal}` };
  }
  return { ersetzen: entscheidung === 'hochladen', grund };
}

/**
 * `android.json` eines Release (Entwurf D9); `url` zeigt auf die APK des versionierten Release.
 * @param {{ version: string, versionCode: number, sha256: string, repo: string }} e
 */
export function manifest({ version, versionCode, sha256, repo }) {
  checkVersion(version);
  if (!isVersionCode(versionCode)) throw new Error(`Kein zulässiger version_code: '${versionCode}'.`);
  if (typeof sha256 !== 'string' || !SHA256_MUSTER.test(sha256)) {
    throw new Error(`Keine zulässige sha256 (64 Zeichen 0-9a-f): '${sha256}'.`);
  }
  if (typeof repo !== 'string' || !REPO_MUSTER.test(repo)) {
    throw new Error(`Kein zulässiges Repository (owner/name): '${repo}'.`);
  }
  return {
    version,
    version_code: versionCode,
    url: `https://github.com/${repo}/releases/download/v${version}/lifeline-hub-android-${version}.apk`,
    sha256,
  };
}

function checkManifest(m, wer) {
  if (!m || typeof m.version !== 'string' || !VERSION_MUSTER.test(m.version)) {
    throw new Error(`${wer}: keine zulässige Version im Manifest.`);
  }
  if (!isVersionCode(m.version_code)) throw new Error(`${wer}: version_code ist keine positive Ganzzahl.`);
  if (typeof m.url !== 'string' || !apkUrlMuster(m.version).test(m.url)) {
    throw new Error(`${wer}: url zeigt nicht auf die APK des Release ${m.version}.`);
  }
  if (typeof m.sha256 !== 'string' || !SHA256_MUSTER.test(m.sha256)) {
    throw new Error(`${wer}: sha256 ist keine Prüfsumme.`);
  }
}

/**
 * @param {{ kanal: string, neu: object, alt: object | null }} e  `kanal`: Release des Kanals
 *   (`android-alpha`, `android-beta`, `android-stabil`); `alt`: das Manifest im Kanal, `null` wenn leer.
 * @returns {{ entscheidung: 'hochladen' | 'behalten', grund: string }}
 */
export function entscheide({ kanal, neu, alt }) {
  checkKanal(kanal);
  checkManifest(neu, 'neu');
  if (!kanaeleFuer(neu.version).includes(kanal)) {
    return { entscheidung: 'behalten', grund: `${neu.version} gehört nicht in ${kanal}` };
  }
  if (alt === null) {
    return { entscheidung: 'hochladen', grund: `Kanal leer, ${neu.version} ist der erste Stand` };
  }
  checkManifest(alt, 'Kanal');
  if (vergleicheVersion(`v${neu.version}`, `v${alt.version}`) <= 0) {
    return { entscheidung: 'behalten', grund: `Kanal trägt ${alt.version}, ${neu.version} ist nicht neuer` };
  }
  return { entscheidung: 'hochladen', grund: `${alt.version} → ${neu.version}` };
}

// ── Helfer-App (LLH-2373, ADR-0150) ──────────────────────────────────────────────────────

/** Kanal → Release, das ihn für die Helfer-App trägt. */
export const HELFER_KANAELE = {
  alpha: 'android-helfer-alpha',
  beta: 'android-helfer-beta',
  stabil: 'android-helfer-stabil',
};

const helferKanalVon = (kanal) => HELFER_KANAELE[Object.keys(KANAELE).find((k) => KANAELE[k] === kanal)];
const lifelineKanalVon = (kanal) => KANAELE[Object.keys(HELFER_KANAELE).find((k) => HELFER_KANAELE[k] === kanal)];

function checkHelferKanal(kanal) {
  if (!Object.values(HELFER_KANAELE).includes(kanal)) {
    throw new Error(`Unbekannter Kanal der Helfer-App: '${kanal}'.`);
  }
}

/**
 * Dateiname der versionierten Helfer-APK am Release-Tag. Die eine Stelle für diesen Namen
 * (LLH-2442): die Adresse in `helfer.json` und, über `--apk-name`, die Jobs `ablegen` und `kanal`
 * von `android-helfer.yml`. Als Job-Ausgabe des Signier-Jobs käme er nicht an: GitHub verwirft
 * eine Ausgabe, deren Wert ein Geheimnis des Jobs enthält, und der Key-Alias steht im Namen.
 * @param {string} version  Version der Helfer-App, z. B. `1.0.0`
 * @param {number} versionCode
 */
export function helferApkName(version, versionCode) {
  checkVersion(version);
  if (!isVersionCode(versionCode)) throw new Error(`Kein zulässiger version_code: '${versionCode}'.`);
  return `lifeline-helfer-android-${version}-${versionCode}.apk`;
}
const helferApkUrlMuster = (release, version, versionCode) =>
  new RegExp(
    `^https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/releases/download/v${release.replaceAll('.', '\\.')}/${helferApkName(version, versionCode).replaceAll('.', '\\.')}$`,
  );

/**
 * Die Kanäle der Helfer-App, die ein Release-Tag fortschreibt: wie `kanaeleFuer`.
 * @param {string} release  Release-Tag ohne `v`, z. B. `1.0.0-alpha.211`
 */
export function helferKanaeleFuer(release) {
  return kanaeleFuer(release).map(helferKanalVon);
}

/**
 * `helfer.json`: Version und Code der Helfer-App, der Release-Tag des Baus, `url` auf die APK am
 * Release-Tag.
 * @param {{ version: string, versionCode: number, release: string, sha256: string, repo: string }} e
 */
export function helferManifest({ version, versionCode, release, sha256, repo }) {
  checkVersion(release);
  // `manifest` prüft Version, Code, Prüfsumme und Repository; die Adresse ist hier eine andere.
  return {
    ...manifest({ version, versionCode, sha256, repo }),
    release,
    url: `https://github.com/${repo}/releases/download/v${release}/${helferApkName(version, versionCode)}`,
  };
}

function checkHelferManifest(m, wer) {
  if (!m || typeof m.version !== 'string' || !VERSION_MUSTER.test(m.version)) {
    throw new Error(`${wer}: keine zulässige Version im Manifest.`);
  }
  if (typeof m.release !== 'string' || !VERSION_MUSTER.test(m.release)) {
    throw new Error(`${wer}: kein zulässiger Release-Tag im Manifest.`);
  }
  if (!isVersionCode(m.version_code)) throw new Error(`${wer}: version_code ist keine positive Ganzzahl.`);
  if (typeof m.url !== 'string' || !helferApkUrlMuster(m.release, m.version, m.version_code).test(m.url)) {
    throw new Error(`${wer}: url zeigt nicht auf die APK am Release ${m.release}.`);
  }
  if (typeof m.sha256 !== 'string' || !SHA256_MUSTER.test(m.sha256)) {
    throw new Error(`${wer}: sha256 ist keine Prüfsumme.`);
  }
}

/**
 * Ob `helfer.json` den Kanal ersetzt: Release gehört in den Kanal, und gegenüber dem Kanal ist
 * das Release nicht älter, der Code größer und die Version nicht kleiner.
 * @param {{ kanal: string, neu: object, alt: object | null }} e
 * @returns {{ entscheidung: 'hochladen' | 'behalten', grund: string }}
 */
export function helferEntscheide({ kanal, neu, alt }) {
  checkHelferKanal(kanal);
  checkHelferManifest(neu, 'neu');
  const stand = (m) => `${m.release} (Build ${m.version_code})`;
  if (!helferKanaeleFuer(neu.release).includes(kanal)) {
    return { entscheidung: 'behalten', grund: `${neu.release} gehört nicht in ${kanal}` };
  }
  if (alt === null) {
    return { entscheidung: 'hochladen', grund: `Kanal leer, ${stand(neu)} ist der erste Stand` };
  }
  checkHelferManifest(alt, 'Kanal');
  if (vergleicheVersion(`v${neu.release}`, `v${alt.release}`) < 0) {
    return { entscheidung: 'behalten', grund: `Kanal trägt ${stand(alt)}, ${neu.release} ist älter` };
  }
  if (neu.version_code <= alt.version_code) {
    return { entscheidung: 'behalten', grund: `Kanal trägt ${stand(alt)}, Build ${neu.version_code} ist nicht neuer` };
  }
  if (vergleicheVersion(`v${neu.version}`, `v${alt.version}`) < 0) {
    return { entscheidung: 'behalten', grund: `Kanal trägt Version ${alt.version}, ${neu.version} ist kleiner` };
  }
  return { entscheidung: 'hochladen', grund: `${stand(alt)} → ${stand(neu)}` };
}

/**
 * Ob die APK die feste `lifeline-helfer.apk` im Kanal ersetzt: nur ein Tag desselben Kanals, und
 * nur, wenn `helfer.json` den Kanal fortschreibt.
 * @param {{ kanal: string, neu: object, alt: object | null }} e
 * @returns {{ ersetzen: boolean, grund: string }}
 */
export function helferApkEntscheidung({ kanal, neu, alt }) {
  const { entscheidung, grund } = helferEntscheide({ kanal, neu, alt });
  if (!apkErsetzen(lifelineKanalVon(kanal), neu.release)) {
    return { ersetzen: false, grund: `${neu.release} ist kein Tag von ${kanal}` };
  }
  return { ersetzen: entscheidung === 'hochladen', grund };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const aufruf =
    'Aufruf: android-kanal.mjs [--app helfer] --kanaele-fuer <version>\n' +
    '        android-kanal.mjs [--app helfer] --apk-ersetzen <kanal> --neu <manifest> [--alt <manifest>]\n' +
    '        android-kanal.mjs [--app helfer] --kanal <kanal> --neu <manifest> [--alt <manifest>]\n' +
    '        android-kanal.mjs --manifest --version <v> --version-code <n> --sha256 <hex> --repo <owner/repo>\n' +
    '        android-kanal.mjs --app helfer --manifest --version <v> --version-code <n> --release <v> --sha256 <hex> --repo <owner/repo>\n' +
    '        android-kanal.mjs --app helfer --apk-name --version <v> --version-code <n>';
  const { values } = parseArgs({
    options: {
      app: { type: 'string' },
      'kanaele-fuer': { type: 'string' },
      'apk-ersetzen': { type: 'string' },
      kanal: { type: 'string' },
      neu: { type: 'string' },
      alt: { type: 'string' },
      manifest: { type: 'boolean' },
      'apk-name': { type: 'boolean' },
      version: { type: 'string' },
      'version-code': { type: 'string' },
      release: { type: 'string' },
      sha256: { type: 'string' },
      repo: { type: 'string' },
    },
  });
  if (values.app !== undefined && values.app !== 'helfer') {
    console.error(`Unbekannte App: '${values.app}' (nur helfer).`);
    process.exit(2);
  }
  const helfer = values.app === 'helfer';
  if (values['kanaele-fuer'] !== undefined) {
    const kanaele = helfer ? helferKanaeleFuer(values['kanaele-fuer']) : kanaeleFuer(values['kanaele-fuer']);
    for (const kanal of kanaele) console.log(kanal);
    process.exit(0);
  }
  const readJson = (pfad) => JSON.parse(readFileSync(pfad, 'utf8'));
  const readAlt = () => (values.alt && existsSync(values.alt) ? readJson(values.alt) : null);
  if (values['apk-ersetzen'] !== undefined) {
    if (!values.neu) {
      console.error(aufruf);
      process.exit(2);
    }
    const kanal = values['apk-ersetzen'];
    const { ersetzen, grund } = (helfer ? helferApkEntscheidung : apkEntscheidung)({
      kanal,
      neu: readJson(values.neu),
      alt: readAlt(),
    });
    console.error(`${kanal} (feste APK): ${grund}`);
    console.log(ersetzen ? 'ja' : 'nein');
    process.exit(0);
  }
  // Nur Ziffern: `Number('')` wäre 0, `Number('1e3')` 1000.
  const code = values['version-code'];
  const versionCode = /^\d+$/.test(code ?? '') ? Number(code) : code;
  if (values['apk-name']) {
    if (!helfer) {
      console.error(aufruf);
      process.exit(2);
    }
    console.log(helferApkName(values.version, versionCode));
    process.exit(0);
  }
  if (values.manifest) {
    const e = {
      version: values.version,
      versionCode,
      sha256: values.sha256,
      repo: values.repo,
    };
    const m = helfer ? helferManifest({ ...e, release: values.release }) : manifest(e);
    console.log(JSON.stringify(m, null, 2));
    process.exit(0);
  }
  if (!values.neu || !values.kanal) {
    console.error(aufruf);
    process.exit(2);
  }
  const { entscheidung, grund } = (helfer ? helferEntscheide : entscheide)({
    kanal: values.kanal,
    neu: readJson(values.neu),
    alt: readAlt(),
  });
  console.error(`${values.kanal}: ${grund}`);
  console.log(entscheidung);
}
