/**
 * Selbsttest der Update-Kanäle der Android-App (`android-kanal.mjs`, LLH-1989, Entwurf D9) —
 * läuft in Schritt 8 des Gates.
 *
 * Der Kanal entscheidet still, welche Version jede installierte App als nächstes lädt, und die
 * feste APK im Kanal, was ein QR-Code an der Wand installiert. Ein Rückschritt, eine Beta im
 * Alpha-Kanal oder eine stabile APK unter dem Alpha-Code fiele erst am Gerät auf.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  apkEntscheidung,
  apkErsetzen,
  entscheide as entscheideIn,
  helferApkEntscheidung,
  helferApkName,
  helferEntscheide,
  helferKanaeleFuer,
  helferManifest,
  kanaeleFuer,
  manifest as manifestFuer,
} from './android-kanal.mjs';

const SHA = 'a'.repeat(64);
const manifest = (version, version_code = 1000) => ({
  version,
  version_code,
  url: `https://github.com/rubenvitt/lifeline-hub/releases/download/v${version}/lifeline-hub-android-${version}.apk`,
  sha256: SHA,
});
const entscheide = (e) => entscheideIn({ kanal: 'android-alpha', ...e });

test('Kanäle je Version: Alpha nur Alpha, Beta nur Beta, stabil alle drei, fremde Vorabkennung keinen', () => {
  assert.deepEqual(kanaeleFuer('1.0.0-alpha.180'), ['android-alpha']);
  assert.deepEqual(kanaeleFuer('1.0.0-beta.3'), ['android-beta']);
  // Stabil hat ein eigenes Kanal-Release statt `releases/latest/download/`: zwischen Freigabe und
  // fertigem Bau (oder bei rotem Bau) bliebe dort sonst nichts, hier der letzte stabile Stand.
  assert.deepEqual(kanaeleFuer('1.0.0'), ['android-alpha', 'android-beta', 'android-stabil']);
  assert.deepEqual(kanaeleFuer('1.0.0-rc.1'), []);
  assert.throws(() => kanaeleFuer('v1.0.0'), /Keine zulässige Version/);
});

test('die APK im Kanal ersetzt nur ein Tag desselben Kanals', () => {
  assert.equal(apkErsetzen('android-alpha', '1.0.0-alpha.181'), true);
  assert.equal(apkErsetzen('android-beta', '1.0.0-beta.4'), true);
  assert.equal(apkErsetzen('android-alpha', '1.0.0-beta.4'), false);
  assert.equal(apkErsetzen('android-beta', '1.0.0-alpha.181'), false);
  assert.equal(apkErsetzen('android-beta', '1.0.0-rc.1'), false);
  assert.equal(apkErsetzen('android-stabil', '1.0.0'), true);
  assert.equal(apkErsetzen('android-stabil', '1.0.0-alpha.181'), false);
  assert.equal(apkErsetzen('android-stabil', '1.0.0-beta.4'), false);
  assert.equal(apkErsetzen('android-stabil', '1.0.0-rc.1'), false);
});

test('stabil ersetzt die APK im Alpha-Kanal nicht', () => {
  // Wer nach einem stabilen Release über den Alpha-Code installiert, bekommt die letzte Alpha,
  // legt damit den Kanal `alpha` fest und wird danach über das Manifest gehoben (Entwurf D9).
  assert.equal(apkErsetzen('android-alpha', '1.0.0'), false);
  assert.equal(apkErsetzen('android-beta', '1.0.0'), false);
});

test('APK-Entscheidung: unbekannter Kanal und kaputte Version brechen ab', () => {
  assert.throws(() => apkErsetzen('desktop-alpha', '1.0.0-alpha.1'), /Unbekannter Kanal/);
  assert.throws(() => apkErsetzen('android-alpha', 'v1.0.0-alpha.1'), /Keine zulässige Version/);
});

test('feste APK nur vorwärts: ein Tag des Kanals, der den Kanal fortschreibt', () => {
  const apk = (kanal, neu, alt) => apkEntscheidung({ kanal, neu: manifest(neu), alt: alt && manifest(alt) }).ersetzen;
  assert.equal(apk('android-alpha', '1.0.0-alpha.131', '1.0.0-alpha.130'), true);
  assert.equal(apk('android-alpha', '1.0.0-alpha.1', null), true);
  assert.equal(apk('android-beta', '1.0.0-beta.2', '1.0.0-beta.1'), true);
  // Stabil schreibt das Manifest fort, die APK bleibt die des Kanals.
  assert.equal(apk('android-alpha', '1.0.0', '1.0.0-alpha.140'), false);
  assert.equal(apk('android-beta', '1.0.0-alpha.141', null), false);
  // Im stabilen Kanal ersetzt nur ein neueres stabiles Release die APK.
  assert.equal(apk('android-stabil', '1.0.0', null), true);
  assert.equal(apk('android-stabil', '1.0.1', '1.0.0'), true);
  assert.equal(apk('android-stabil', '1.0.1', '1.1.0'), false);
  assert.equal(apk('android-stabil', '1.1.0', '1.1.0'), false);
  assert.equal(apk('android-stabil', '1.1.0-alpha.1', '1.0.0'), false);
});

test('Handstart eines älteren Tags ersetzt die feste APK nicht', () => {
  const e = apkEntscheidung({ kanal: 'android-alpha', neu: manifest('1.0.0-alpha.129', 9000), alt: manifest('1.0.0-alpha.130') });
  assert.equal(e.ersetzen, false);
  assert.match(e.grund, /nicht neuer/);
  // Derselbe Stand noch einmal (Nachbau) ebenso wenig.
  assert.equal(
    apkEntscheidung({ kanal: 'android-alpha', neu: manifest('1.0.0-alpha.130', 9000), alt: manifest('1.0.0-alpha.130') }).ersetzen,
    false,
  );
  // Eine Alpha hinter einem stabilen Stand im Kanal ist nicht neuer: die APK bleibt.
  assert.equal(apkEntscheidung({ kanal: 'android-alpha', neu: manifest('1.0.0-alpha.141'), alt: manifest('1.0.0') }).ersetzen, false);
});

test('leerer Kanal: hochladen', () => {
  assert.equal(entscheide({ neu: manifest('1.0.0-alpha.130'), alt: null }).entscheidung, 'hochladen');
});

test('nächste Alpha: hochladen', () => {
  const e = entscheide({ neu: manifest('1.0.0-alpha.131'), alt: manifest('1.0.0-alpha.130') });
  assert.equal(e.entscheidung, 'hochladen');
  assert.match(e.grund, /alpha\.130 → 1\.0\.0-alpha\.131/);
});

test('Nummern numerisch: alpha.100 ist neuer als alpha.99', () => {
  assert.equal(entscheide({ neu: manifest('1.0.0-alpha.100'), alt: manifest('1.0.0-alpha.99') }).entscheidung, 'hochladen');
});

test('älteres Release dreht den Kanal nicht zurück', () => {
  // Überholter Lauf oder Handstart eines älteren Tags: auch mit dem größeren `version_code` des
  // späteren Baus bleibt der Kanal stehen.
  assert.equal(entscheide({ neu: manifest('1.0.0-alpha.129', 9000), alt: manifest('1.0.0-alpha.130') }).entscheidung, 'behalten');
  assert.equal(entscheide({ neu: manifest('1.0.0-alpha.130', 9000), alt: manifest('1.0.0-alpha.130') }).entscheidung, 'behalten');
});

test('stabiles Release schreibt beide Kanäle fort, ältere Vorabversion danach nicht', () => {
  assert.equal(entscheide({ neu: manifest('1.0.0'), alt: manifest('1.0.0-alpha.140') }).entscheidung, 'hochladen');
  assert.equal(
    entscheideIn({ kanal: 'android-beta', neu: manifest('1.0.0'), alt: manifest('1.0.0-beta.4') }).entscheidung,
    'hochladen',
  );
  assert.equal(entscheide({ neu: manifest('1.0.0-alpha.141'), alt: manifest('1.0.0') }).entscheidung, 'behalten');
  assert.equal(entscheide({ neu: manifest('1.1.0-alpha.1'), alt: manifest('1.0.0') }).entscheidung, 'hochladen');
});

test('stabiler Kanal: nur stabile Releases, nur vorwärts', () => {
  const inStabil = (neu, alt) => entscheideIn({ kanal: 'android-stabil', neu: manifest(neu), alt: alt && manifest(alt) });
  assert.equal(inStabil('1.0.0', null).entscheidung, 'hochladen');
  assert.equal(inStabil('1.1.0', '1.0.0').entscheidung, 'hochladen');
  // Hotfix eines älteren Kerns nach einem neueren Release, Nachbau, Handstart eines älteren Tags.
  assert.equal(inStabil('1.0.1', '1.1.0').entscheidung, 'behalten');
  assert.equal(inStabil('1.1.0', '1.1.0').entscheidung, 'behalten');
  const alpha = inStabil('1.2.0-alpha.1', '1.1.0');
  assert.equal(alpha.entscheidung, 'behalten');
  assert.match(alpha.grund, /gehört nicht in android-stabil/);
  assert.equal(inStabil('1.2.0-beta.1', null).entscheidung, 'behalten');
});

test('Alpha nach stabilem Release desselben Kerns bleibt draußen, bis ein höherer Kern kommt', () => {
  // ADR-0019: alpha zählt nach 1.0.0 als 1.0.0-alpha.N weiter. Diese Alphas sind nach SemVer
  // älter als 1.0.0; Manifest und feste APK im Alpha-Kanal bleiben stehen (wie desktop-kanal).
  assert.equal(entscheide({ neu: manifest('1.0.0-alpha.201'), alt: manifest('1.0.0') }).entscheidung, 'behalten');
  assert.equal(
    apkEntscheidung({ kanal: 'android-alpha', neu: manifest('1.0.0-alpha.201'), alt: manifest('1.0.0') }).ersetzen,
    false,
  );
  assert.equal(entscheide({ neu: manifest('1.1.0-alpha.1'), alt: manifest('1.0.0') }).entscheidung, 'hochladen');
});

test('Fremdkanal: eine Beta schreibt nie in den Alpha-Kanal, eine Alpha nie in den Beta-Kanal', () => {
  const inAlpha = entscheide({ neu: manifest('1.0.0-beta.1'), alt: manifest('1.0.0-alpha.180') });
  assert.equal(inAlpha.entscheidung, 'behalten');
  assert.match(inAlpha.grund, /gehört nicht in android-alpha/);
  const inBeta = entscheideIn({ kanal: 'android-beta', neu: manifest('1.0.0-alpha.181'), alt: null });
  assert.equal(inBeta.entscheidung, 'behalten');
});

test('kaputtes Manifest bricht ab', () => {
  assert.throws(() => entscheide({ neu: manifest('v1.0.0'), alt: null }), /neu: keine zulässige Version/);
  assert.throws(() => entscheide({ neu: manifest('1.0.0', 0), alt: null }), /neu: version_code/);
  assert.throws(() => entscheide({ neu: manifest('1.0.0', '12'), alt: null }), /neu: version_code/);
  assert.throws(() => entscheide({ neu: { ...manifest('1.0.0'), sha256: 'xyz' }, alt: null }), /neu: sha256/);
  assert.throws(
    () => entscheide({ neu: { ...manifest('1.0.0'), url: 'https://example.org/a.apk' }, alt: null }),
    /neu: url/,
  );
  assert.throws(() => entscheide({ neu: manifest('1.0.1'), alt: { version_code: 1 } }), /Kanal: keine zulässige Version/);
});

test('unbekannter Kanal bricht ab', () => {
  assert.throws(() => entscheideIn({ kanal: 'desktop-alpha', neu: manifest('1.0.0'), alt: null }), /Unbekannter Kanal/);
});

test('Manifest zeigt auf die APK des versionierten Release', () => {
  const m = manifestFuer({ version: '1.2.0-beta.3', versionCode: 471234, sha256: SHA, repo: 'rubenvitt/lifeline-hub' });
  assert.deepEqual(m, {
    version: '1.2.0-beta.3',
    version_code: 471234,
    url: 'https://github.com/rubenvitt/lifeline-hub/releases/download/v1.2.0-beta.3/lifeline-hub-android-1.2.0-beta.3.apk',
    sha256: SHA,
  });
  // Was hier entsteht, nimmt die Entscheidung an.
  assert.equal(entscheideIn({ kanal: 'android-beta', neu: m, alt: null }).entscheidung, 'hochladen');
});

test('Manifest: kaputte Eingaben brechen ab', () => {
  const gut = { version: '1.0.0', versionCode: 5, sha256: SHA, repo: 'rubenvitt/lifeline-hub' };
  assert.throws(() => manifestFuer({ ...gut, versionCode: '5' }), /version_code/);
  assert.throws(() => manifestFuer({ ...gut, versionCode: 2 ** 31 }), /version_code/);
  assert.throws(() => manifestFuer({ ...gut, sha256: SHA.toUpperCase() }), /sha256/);
  assert.throws(() => manifestFuer({ ...gut, repo: 'nur-ein-teil' }), /Repository/);
  assert.throws(() => manifestFuer({ ...gut, version: '1.0' }), /Keine zulässige Version/);
});

// ── Helfer-App (LLH-2373, ADR-0150) ──────────────────────────────────────────────────────
// Die Version der Helfer-App steigt selten (`HELFER_VERSION`), der Code mit jedem Lauf von
// android-helfer.yml. Der Kanal folgt dem Release-Tag, an dem gebaut wurde.

const helfer = (release, version_code, version = '0.1.0') => ({
  version,
  version_code,
  release,
  url: `https://github.com/rubenvitt/lifeline-hub/releases/download/v${release}/lifeline-helfer-android-${version}-${version_code}.apk`,
  sha256: SHA,
});
const inHelfer = (kanal, neu, alt) => helferEntscheide({ kanal, neu, alt });

test('Helfer: Kanäle nach dem Release-Tag, wie die Lifeline-App', () => {
  assert.deepEqual(helferKanaeleFuer('1.0.0-alpha.211'), ['android-helfer-alpha']);
  assert.deepEqual(helferKanaeleFuer('1.0.0-beta.3'), ['android-helfer-beta']);
  assert.deepEqual(helferKanaeleFuer('1.0.0'), ['android-helfer-alpha', 'android-helfer-beta', 'android-helfer-stabil']);
  assert.deepEqual(helferKanaeleFuer('1.0.0-rc.1'), []);
  assert.throws(() => helferKanaeleFuer('v1.0.0'), /Keine zulässige Version/);
});

test('Helfer: Manifest zeigt auf die APK am Release-Tag und trägt den Tag', () => {
  const m = helferManifest({
    version: '0.1.0',
    versionCode: 1042,
    release: '1.0.0-alpha.211',
    sha256: SHA,
    repo: 'rubenvitt/lifeline-hub',
  });
  assert.deepEqual(m, helfer('1.0.0-alpha.211', 1042));
  assert.equal(inHelfer('android-helfer-alpha', m, null).entscheidung, 'hochladen');
  assert.throws(() => helferManifest({ ...m, versionCode: 1042, release: 'v1.0.0' }), /Keine zulässige Version/);
  assert.throws(
    () => helferManifest({ version: '0.1.0', versionCode: 0, release: '1.0.0', sha256: SHA, repo: 'a/b' }),
    /version_code/,
  );
});

test('Helfer: nächster Lauf mit derselben Helfer-Version schreibt fort', () => {
  // Die Lifeline-Regel (Version größer) gäbe hier nie ein Update; die Helfer-Regel geht nach dem Code.
  const e = inHelfer('android-helfer-alpha', helfer('1.0.0-alpha.212', 1043), helfer('1.0.0-alpha.211', 1042));
  assert.equal(e.entscheidung, 'hochladen');
  assert.match(e.grund, /alpha\.211 \(Build 1042\) → 1\.0\.0-alpha\.212 \(Build 1043\)/);
});

test('Helfer: Handstart eines älteren Tags dreht den Kanal nicht zurück, trotz größerem Code', () => {
  const e = inHelfer('android-helfer-alpha', helfer('1.0.0-alpha.210', 1050), helfer('1.0.0-alpha.211', 1042));
  assert.equal(e.entscheidung, 'behalten');
  assert.match(e.grund, /ist älter/);
  assert.equal(
    helferApkEntscheidung({ kanal: 'android-helfer-alpha', neu: helfer('1.0.0-alpha.210', 1050), alt: helfer('1.0.0-alpha.211', 1042) }).ersetzen,
    false,
  );
});

test('Helfer: Nachbau desselben Tags mit neuem Lauf schreibt fort, derselbe Code nicht', () => {
  assert.equal(inHelfer('android-helfer-beta', helfer('1.0.0-beta.3', 1060), helfer('1.0.0-beta.3', 1055)).entscheidung, 'hochladen');
  const gleich = inHelfer('android-helfer-beta', helfer('1.0.0-beta.3', 1055), helfer('1.0.0-beta.3', 1055));
  assert.equal(gleich.entscheidung, 'behalten');
  assert.match(gleich.grund, /Build 1055 ist nicht neuer/);
});

test('Helfer: kleinere Helfer-Version bleibt draußen, auch mit größerem Code', () => {
  const e = inHelfer('android-helfer-alpha', helfer('1.0.0-alpha.213', 1070, '0.1.0'), helfer('1.0.0-alpha.212', 1060, '0.2.0'));
  assert.equal(e.entscheidung, 'behalten');
  assert.match(e.grund, /0\.1\.0 ist kleiner/);
  assert.equal(
    inHelfer('android-helfer-alpha', helfer('1.0.0-alpha.213', 1070, '0.2.0'), helfer('1.0.0-alpha.212', 1060, '0.1.0')).entscheidung,
    'hochladen',
  );
});

test('Helfer: stabil schreibt alle drei Manifeste, die feste APK nur im eigenen Kanal', () => {
  const stabil = helfer('1.0.0', 1080);
  assert.equal(inHelfer('android-helfer-alpha', stabil, helfer('1.0.0-alpha.215', 1070)).entscheidung, 'hochladen');
  assert.equal(inHelfer('android-helfer-beta', stabil, helfer('1.0.0-beta.4', 1075)).entscheidung, 'hochladen');
  assert.equal(inHelfer('android-helfer-stabil', stabil, null).entscheidung, 'hochladen');
  assert.equal(helferApkEntscheidung({ kanal: 'android-helfer-alpha', neu: stabil, alt: helfer('1.0.0-alpha.215', 1070) }).ersetzen, false);
  assert.equal(helferApkEntscheidung({ kanal: 'android-helfer-stabil', neu: stabil, alt: null }).ersetzen, true);
  assert.equal(helferApkEntscheidung({ kanal: 'android-helfer-alpha', neu: helfer('1.0.0-alpha.216', 1090), alt: helfer('1.0.0-alpha.215', 1070) }).ersetzen, true);
});

test('Helfer: Fremdkanal, unbekannter Kanal und kaputtes Manifest', () => {
  const inAlpha = inHelfer('android-helfer-alpha', helfer('1.0.0-beta.1', 1100), null);
  assert.equal(inAlpha.entscheidung, 'behalten');
  assert.match(inAlpha.grund, /gehört nicht in android-helfer-alpha/);
  assert.throws(() => inHelfer('android-alpha', helfer('1.0.0-alpha.1', 1100), null), /Unbekannter Kanal der Helfer-App/);
  assert.throws(() => inHelfer('android-helfer-alpha', { ...helfer('1.0.0-alpha.1', 1100), release: undefined }, null), /Release-Tag/);
  // Die Lifeline-APK am Release ist nie die Helfer-APK.
  assert.throws(
    () => inHelfer('android-helfer-alpha', { ...helfer('1.0.0-alpha.1', 1100), url: manifest('1.0.0-alpha.1').url }, null),
    /neu: url/,
  );
  assert.throws(() => inHelfer('android-helfer-alpha', helfer('1.0.0-alpha.2', 1100), { version_code: 1 }), /Kanal: keine zulässige Version/);
  // Ein Lifeline-Manifest im Helfer-Kanal (ohne `release`) bricht ab, statt still zu entscheiden.
  assert.throws(() => inHelfer('android-helfer-alpha', manifest('1.0.0-alpha.2'), null), /neu: kein zulässiger Release-Tag/);
});

test('Helfer: Aufruf über die Kommandozeile (--app helfer)', () => {
  const skript = fileURLToPath(new URL('./android-kanal.mjs', import.meta.url));
  const node = (...args) => execFileSync(process.execPath, [skript, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  assert.equal(node('--app', 'helfer', '--kanaele-fuer', '1.0.0'), 'android-helfer-alpha\nandroid-helfer-beta\nandroid-helfer-stabil');
  const m = JSON.parse(
    node('--app', 'helfer', '--manifest', '--version', '0.1.0', '--version-code', '1042', '--release', '1.0.0-alpha.211', '--sha256', SHA, '--repo', 'rubenvitt/lifeline-hub'),
  );
  assert.deepEqual(m, helfer('1.0.0-alpha.211', 1042));
  const ordner = mkdtempSync(join(tmpdir(), 'helfer-kanal-'));
  writeFileSync(join(ordner, 'neu.json'), JSON.stringify(helfer('1.0.0-alpha.212', 1043)));
  writeFileSync(join(ordner, 'alt.json'), JSON.stringify(m));
  const pfade = ['--neu', join(ordner, 'neu.json'), '--alt', join(ordner, 'alt.json')];
  assert.equal(node('--app', 'helfer', '--kanal', 'android-helfer-alpha', ...pfade), 'hochladen');
  assert.equal(node('--app', 'helfer', '--apk-ersetzen', 'android-helfer-alpha', ...pfade), 'ja');
  assert.equal(node('--app', 'helfer', '--kanal', 'android-helfer-alpha', '--neu', join(ordner, 'neu.json'), '--alt', join(ordner, 'fehlt.json')), 'hochladen');
  assert.throws(() => node('--app', 'lifeline', '--kanaele-fuer', '1.0.0'));
});

// LLH-2442: Die Jobs `ablegen` und `kanal` von android-helfer.yml fragen den Namen hier ab, statt
// ihn als Ausgabe des Signier-Jobs zu bekommen (GitHub verwirft eine Ausgabe, deren Wert ein
// Geheimnis enthält, und der Key-Alias steht im Namen).
test('Helfer: Name der versionierten APK ist der aus der Manifest-Adresse', () => {
  assert.equal(helferApkName('0.1.0', 1042), 'lifeline-helfer-android-0.1.0-1042.apk');
  const m = helferManifest({ version: '1.0.0', versionCode: 1242, release: '1.0.0-alpha.212', sha256: SHA, repo: 'a/b' });
  assert.equal(m.url.split('/').at(-1), helferApkName('1.0.0', 1242));
  assert.throws(() => helferApkName('', 1042), /Keine zulässige Version/);
  assert.throws(() => helferApkName('../1.0.0', 1042), /Keine zulässige Version/);
  assert.throws(() => helferApkName('0.1.0', 0), /Kein zulässiger version_code/);
  assert.throws(() => helferApkName('0.1.0', '1042'), /Kein zulässiger version_code/);
});

test('Helfer: --apk-name über die Kommandozeile, leere Eingaben brechen ab', () => {
  const skript = fileURLToPath(new URL('./android-kanal.mjs', import.meta.url));
  const node = (...args) => execFileSync(process.execPath, [skript, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  assert.equal(
    node('--app', 'helfer', '--apk-name', '--version', '1.0.0', '--version-code', '1242'),
    'lifeline-helfer-android-1.0.0-1242.apk',
  );
  // Eine verworfene Ausgabe kommt als leerer Text an: rot, nie ein halber Name.
  assert.throws(() => node('--app', 'helfer', '--apk-name', '--version', '', '--version-code', '1242'));
  assert.throws(() => node('--app', 'helfer', '--apk-name', '--version', '1.0.0', '--version-code', ''));
  assert.throws(() => node('--app', 'helfer', '--apk-name', '--version', '1.0.0', '--version-code', '1e3'));
  // Nur die Helfer-App: der Name der Lifeline-APK kommt aus dem Tag (apk-ablegen.sh).
  assert.throws(() => node('--apk-name', '--version', '1.0.0', '--version-code', '1242'));
});
