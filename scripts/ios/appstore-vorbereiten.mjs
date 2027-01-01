#!/usr/bin/env node
/**
 * Bereitet die App-Store-Version der Helfer-App vor (LLH-2384, ADR-0154). Eingereicht wird von
 * Hand. Den Zugang für die App-Review trägt das Skript aus `HELFER_REVIEW_ZUGANG` in leere
 * Review-Notizen ein (LLH-2405, ADR-0158: stehender Review-Zugang eines Testservers); ohne die
 * Variable bleibt der Platzhalter stehen, und Ruben ersetzt ihn von Hand.
 *
 *   TAG=v1.0.0 BUILD_NUMMER=1042 ASC_KEY_PATH=… node scripts/ios/appstore-vorbereiten.mjs
 *   TAG=v1.0.0-beta.3 STORE=true BUILD_NUMMER=1042 ASC_KEY_PATH=… node scripts/ios/appstore-vorbereiten.mjs
 *
 * Welche Stände: ein stabiler Tag immer; ein Beta-Tag nur mit `STORE=true` (Schalter `store` beim
 * Handstart von ios-helfer.yml, für die Erstprüfung vor dem ersten stabilen Release); ein
 * Alpha-Tag nie (Apple nimmt für „nicht gelistet“ keine Vorabstände). Sonst endet das Skript grün
 * ohne Netz.
 *
 * Ablauf: App suchen → Version `HELFER_VERSION` (scripts/ios/helfer-version.sh) finden, eine
 * offene andere Version darauf umbenennen oder neu anlegen (Freigabe nach bestandener Prüfung
 * automatisch) → warten, bis Apple den Build verarbeitet hat → Build anhängen → Texte aus
 * `ios/Helfer/Store/de-DE/` setzen (Beschreibung, Schlüsselwörter, Werbetext, Support-URL, ab der
 * zweiten Version „Neuerungen“; Name, Untertitel und Datenschutz-URL an den App-Infos) → leere
 * Review-Notizen mit der Vorlage füllen. Liegt die Version schon bei Apple oder ist sie
 * freigegeben, ändert das Skript nichts und sagt, was zu tun ist („HELFER_VERSION anheben“); der
 * Lauf bleibt grün.
 *
 * Umgebung:
 *   APP_STORE_CONNECT_KEY_ID, APP_STORE_CONNECT_ISSUER_ID   Pflicht (Secrets wie testflight.sh)
 *   ASC_KEY_PATH     Pflicht, Pfad der .p8-Datei
 *   TAG              Pflicht, freigegebener Release-Tag
 *   BUILD_NUMMER     Pflicht, CFBundleVersion des Builds (Ausgabe `build` von testflight.sh)
 *   STORE            optional, `true` nimmt auch einen Beta-Tag
 *   HELFER_REVIEW_ZUGANG   optional, eine Zeile (Serveradresse und Code des Review-Zugangs); steht
 *                    in keiner Ausgabe
 *   WARTE_MINUTEN    optional, so lange auf die Verarbeitung warten; Vorgabe 45
 *   GITHUB_STEP_SUMMARY  optional, dorthin kommen Ergebnis und die Schritte von Hand
 * Selbsttest: appstore-vorbereiten.test.mjs daneben.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { APPS, aufBuildWarten, client, kanal } from './testflight-verteilen.mjs';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STORE_ORDNER = join(WURZEL, 'ios', 'Helfer', 'Store');
export const SPRACHE = 'de-DE';
const APP_NAME = 'Lageline Helfer';
const ASC_APP_ID = '6838950939';
export const ASC_VERSION_LINK = `https://appstoreconnect.apple.com/apps/${ASC_APP_ID}/distribution/ios/version/inflight`;
export const STORE_LINK = `https://apps.apple.com/app/id${ASC_APP_ID}`;

/** Zustände einer App-Store-Version (`appVersionState`, älter `appStoreState`). */
const EDITIERBAR = new Set(['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY']);
const BEI_APPLE = new Set([
  'READY_FOR_REVIEW', 'WAITING_FOR_REVIEW', 'IN_REVIEW', 'WAITING_FOR_EXPORT_COMPLIANCE', 'ACCEPTED',
  'PENDING_APPLE_RELEASE', 'PENDING_DEVELOPER_RELEASE', 'PROCESSING_FOR_DISTRIBUTION', 'PROCESSING_FOR_APP_STORE',
]);
/** Eine Version mit diesem Zustand war schon im Store: ab dann gibt es „Neuerungen“. */
const WAR_IM_STORE = new Set([
  'READY_FOR_DISTRIBUTION', 'READY_FOR_SALE', 'REPLACED_WITH_NEW_VERSION', 'REMOVED_FROM_SALE',
  'DEVELOPER_REMOVED_FROM_SALE',
]);

/** Texte mit Apples Höchstlängen (Zeichen; Schlüsselwörter in Bytes). Pflicht außer Neuerungen. */
const TEXTE = {
  beschreibung: { datei: 'beschreibung.txt', max: 4000 },
  untertitel: { datei: 'untertitel.txt', max: 30 },
  schluesselwoerter: { datei: 'schluesselwoerter.txt', max: 100, bytes: true },
  werbetext: { datei: 'werbetext.txt', max: 170 },
  neuerungen: { datei: 'neuerungen.txt', max: 4000, optional: true },
  supportUrl: { datei: 'support-url.txt', url: true },
  datenschutzUrl: { datei: 'datenschutz-url.txt', url: true },
  reviewNotizen: { datei: 'review-notizen.txt', max: 4000 },
};

/** Platzhalterzeile der Vorlage `review-notizen.txt`, die den Zugang trägt. */
const ZUGANG_ZEILE = /^Zugang: <[^\n]*$/m;

/**
 * Setzt den Review-Zugang (eine Zeile, etwa „https://<testserver> · Code XXXX-XXXX“) in die
 * Vorlage der Review-Notizen. Ohne Zugang bleibt die Vorlage, wie sie ist. Die Fehler nennen den
 * Wert nicht: er ist ein Geheimnis.
 */
export function notizenMitZugang(vorlage, zugang) {
  const wert = (zugang ?? '').trim();
  if (!wert) return vorlage;
  if (/[\r\n]/.test(wert)) throw new Error('HELFER_REVIEW_ZUGANG: erwartet genau eine Zeile');
  if (!ZUGANG_ZEILE.test(vorlage)) throw new Error('review-notizen.txt: die Platzhalterzeile „Zugang: <…>“ fehlt');
  const notizen = vorlage.replace(ZUGANG_ZEILE, () => `Zugang: ${wert}`);
  const laenge = [...notizen].length;
  if (laenge > TEXTE.reviewNotizen.max) {
    throw new Error(`Review-Notizen mit Zugang: ${laenge} Zeichen, Apple erlaubt höchstens ${TEXTE.reviewNotizen.max}`);
  }
  return notizen;
}

export const zustandVon = (version) => version.attributes.appVersionState ?? version.attributes.appStoreState;

/** Ein Stand geht in den Store: stabil immer, Beta nur mit Schalter, Alpha nie. */
export function storeErlaubt(k, store = false) {
  if (k === 'main') return true;
  return k === 'beta' && store === true;
}

/** `HELFER_VERSION="…"` aus scripts/ios/helfer-version.sh (einzige Stelle der Version). */
export function helferVersion(skript) {
  const m = /^HELFER_VERSION="(\d+(?:\.\d+){0,2})"$/m.exec(skript);
  if (!m) throw new Error('HELFER_VERSION="X.Y.Z" fehlt in scripts/ios/helfer-version.sh');
  return m[1];
}

/** Store-Texte aus `<ordner>/de-DE/` und `<ordner>/`, geprüft gegen Apples Grenzen. */
export function storeTexte(ordner = STORE_ORDNER) {
  const texte = {};
  for (const [schluessel, regel] of Object.entries(TEXTE)) {
    const pfad = regel.url ? join(ordner, regel.datei) : join(ordner, SPRACHE, regel.datei);
    if (!existsSync(pfad)) {
      if (regel.optional) continue;
      throw new Error(`Store-Text fehlt: ${pfad}`);
    }
    const wert = readFileSync(pfad, 'utf8').trim();
    if (!wert) {
      if (regel.optional) continue;
      throw new Error(`Store-Text leer: ${pfad}`);
    }
    if (regel.url && !/^https:\/\/[^\s]+$/.test(wert)) throw new Error(`${regel.datei}: erwartet eine https-Adresse, nicht '${wert}'`);
    const laenge = regel.bytes ? Buffer.byteLength(wert) : [...wert].length;
    if (regel.max && laenge > regel.max) {
      throw new Error(`${regel.datei}: ${laenge} ${regel.bytes ? 'Bytes' : 'Zeichen'}, Apple erlaubt höchstens ${regel.max}`);
    }
    texte[schluessel] = wert;
  }
  return texte;
}

const q = (params) => new URLSearchParams(params).toString();

/** Lokalisierung `SPRACHE` an `<pfad>` setzen oder anlegen. */
async function sprachSichern({ request, liste, typ, beziehung, elternTyp, elternId, attribute }) {
  const da = (await request('GET', liste)).data.find((s) => s.attributes.locale === SPRACHE);
  if (da) {
    await request('PATCH', `/v1/${typ}/${da.id}`, { data: { type: typ, id: da.id, attributes: attribute } });
    return;
  }
  await request('POST', `/v1/${typ}`, {
    data: {
      type: typ,
      attributes: { locale: SPRACHE, ...attribute },
      relationships: { [beziehung]: { data: { type: elternTyp, id: elternId } } },
    },
  });
}

/**
 * Version, Build und Texte vorbereiten. Ergebnis `bereit` (Ruben reicht ein), `bei-apple` (Version
 * liegt schon in der Prüfung oder wartet auf Freigabe) oder `anheben` (Version schon im Store).
 */
export async function vorbereiten({
  request, bundleId, version, buildNummer, texte,
  warteMs = 45 * 60_000, pruefMs = 30_000, schlafe = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log,
}) {
  const apps = await request('GET', `/v1/apps?${q({ 'filter[bundleId]': bundleId })}`);
  const app = apps.data.find((a) => a.attributes.bundleId === bundleId);
  if (!app) throw new Error(`App ${bundleId} fehlt in App Store Connect`);

  const versionen = (await request('GET', `/v1/apps/${app.id}/appStoreVersions?${q({ 'filter[platform]': 'IOS', limit: '200' })}`)).data;
  const gleich = versionen.find((v) => v.attributes.versionString === version);
  if (gleich && BEI_APPLE.has(zustandVon(gleich))) {
    log(`Version ${version} liegt schon bei Apple (${zustandVon(gleich)}); nichts geändert`);
    return { ergebnis: 'bei-apple', zustand: zustandVon(gleich) };
  }
  if (gleich && !EDITIERBAR.has(zustandVon(gleich))) {
    log(`Version ${version} war schon im Store (${zustandVon(gleich)}); HELFER_VERSION anheben`);
    return { ergebnis: 'anheben', zustand: zustandVon(gleich) };
  }
  const erste = !versionen.some((v) => WAR_IM_STORE.has(zustandVon(v)));

  let ziel = gleich ?? versionen.find((v) => EDITIERBAR.has(zustandVon(v)));
  if (ziel) {
    const umbenennen = ziel.attributes.versionString !== version;
    await request('PATCH', `/v1/appStoreVersions/${ziel.id}`, {
      data: {
        type: 'appStoreVersions',
        id: ziel.id,
        attributes: { ...(umbenennen && { versionString: version }), releaseType: 'AFTER_APPROVAL' },
      },
    });
    log(umbenennen
      ? `Offene Version ${ziel.attributes.versionString} heißt jetzt ${version}`
      : `Version ${version} ist offen (${zustandVon(ziel)}), wird aktualisiert`);
  } else {
    ({ data: ziel } = await request('POST', '/v1/appStoreVersions', {
      data: {
        type: 'appStoreVersions',
        attributes: { platform: 'IOS', versionString: version, releaseType: 'AFTER_APPROVAL' },
        relationships: { app: { data: { type: 'apps', id: app.id } } },
      },
    }));
    log(`Version ${version} angelegt`);
  }

  const build = await aufBuildWarten({ request, appId: app.id, buildNummer, warteMs, pruefMs, schlafe, log });
  await request('PATCH', `/v1/appStoreVersions/${ziel.id}/relationships/build`, { data: { type: 'builds', id: build.id } });
  log(`Build ${buildNummer} angehängt`);

  // „Neuerungen“ lehnt Apple an der ersten Version ab.
  await sprachSichern({
    request,
    liste: `/v1/appStoreVersions/${ziel.id}/appStoreVersionLocalizations`,
    typ: 'appStoreVersionLocalizations',
    beziehung: 'appStoreVersion',
    elternTyp: 'appStoreVersions',
    elternId: ziel.id,
    attribute: {
      description: texte.beschreibung,
      keywords: texte.schluesselwoerter,
      promotionalText: texte.werbetext,
      supportUrl: texte.supportUrl,
      ...(!erste && texte.neuerungen && { whatsNew: texte.neuerungen }),
    },
  });
  log(`Texte der Version gesetzt (${SPRACHE}${erste ? ', erste Version ohne „Neuerungen“' : ''})`);

  // Name, Untertitel und Datenschutz-URL hängen an den App-Infos; die freigegebenen sind gesperrt.
  // Der Name steht hier, damit eine Umbenennung mit der nächsten Version zu Apple geht.
  const infos = (await request('GET', `/v1/apps/${app.id}/appInfos`)).data;
  const info = infos.find((i) => !['READY_FOR_DISTRIBUTION', 'READY_FOR_SALE', 'REPLACED_WITH_NEW_INFO'].includes(i.attributes.state ?? i.attributes.appStoreState));
  if (info) {
    await sprachSichern({
      request,
      liste: `/v1/appInfos/${info.id}/appInfoLocalizations`,
      typ: 'appInfoLocalizations',
      beziehung: 'appInfo',
      elternTyp: 'appInfos',
      elternId: info.id,
      attribute: { name: APP_NAME, subtitle: texte.untertitel, privacyPolicyUrl: texte.datenschutzUrl },
    });
    log('Name, Untertitel und Datenschutz-URL gesetzt');
  } else {
    log('App-Infos sind gesperrt (keine offene Fassung); Name, Untertitel und Datenschutz-URL unverändert');
  }

  // Review-Notizen nur vorbelegen, nie überschreiben: dort steht Rubens Zugang.
  const detail = await request('GET', `/v1/appStoreVersions/${ziel.id}/appStoreReviewDetail`).then(
    (res) => res?.data ?? null,
    (err) => { if (err.status === 404) return null; throw err; },
  );
  if (!detail) {
    await request('POST', '/v1/appStoreReviewDetails', {
      data: {
        type: 'appStoreReviewDetails',
        attributes: { notes: texte.reviewNotizen, demoAccountRequired: false },
        relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: ziel.id } } },
      },
    });
    log('Review-Notizen mit der Vorlage angelegt');
  } else if (!detail.attributes.notes?.trim()) {
    await request('PATCH', `/v1/appStoreReviewDetails/${detail.id}`, {
      data: { type: 'appStoreReviewDetails', id: detail.id, attributes: { notes: texte.reviewNotizen } },
    });
    log('Review-Notizen mit der Vorlage gefüllt');
  } else {
    log('Review-Notizen stehen schon, unverändert');
  }

  return { ergebnis: 'bereit', versionId: ziel.id, buildId: build.id, erste };
}

/** Zusammenfassung des Laufs (Markdown): Ergebnis und was Ruben von Hand tut. */
export function zusammenfassung({ ergebnis, zustand, version, buildNummer, erste, zugang = false }) {
  if (ergebnis === 'bei-apple') {
    return `### App Store: ${APP_NAME} ${version}\n\nDie Version liegt schon bei Apple (${zustand}); dieser Build ist nur in TestFlight. Einen neuen Build bekommt der Store erst nach dieser Prüfung mit höherer \`HELFER_VERSION\` (\`scripts/ios/helfer-version.sh\`).\n`;
  }
  if (ergebnis === 'anheben') {
    return `### App Store: ${APP_NAME} ${version}\n\nVersion ${version} war schon im Store (${zustand}); Apple nimmt je Version nur eine Freigabe. \`HELFER_VERSION\` in \`scripts/ios/helfer-version.sh\` anheben und neu taggen.\n`;
  }
  return [
    `### App Store: ${APP_NAME} ${version} (Build ${buildNummer}) vorbereitet`,
    '',
    `Version, Build und Texte stehen in App Store Connect (${ASC_VERSION_LINK}). Einreichen von Hand (docs/betrieb/helfer-app.md, „App Store“):`,
    '',
    ...[
      // Mit dem Geheimnis steht der stehende Review-Zugang schon in neu gefüllten Notizen;
      // vorhandene Notizen überschreibt das Skript nie (ADR-0154).
      ...(zugang
        ? ['Review-Notizen prüfen: neu gefüllte tragen den Zugang aus dem Geheimnis HELFER_REVIEW_ZUGANG, vorhandene bleiben unverändert; Kontakt prüfen.']
        : [
          'Auf einem Testserver eine Helfer-Einladung erzeugen (höchstens 72 Stunden gültig).',
          'In den Review-Notizen „Zugang“ durch Serveradresse und Code ersetzen; Kontakt prüfen.',
        ]),
      ...(erste ? ['Erste Version: Bildschirmbilder (6,9″) und App-Datenschutz prüfen.'] : []),
      '„Zur Prüfung einreichen“. Nach bestandener Prüfung gibt Apple die Version selbst frei.',
      ...(erste ? ['Danach als Kontoinhaber „nicht gelistet“ beantragen (Formular Unlisted App Distribution).'] : []),
    ].map((schritt, i) => `${i + 1}. ${schritt}`),
    '',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  try {
    for (const name of ['APP_STORE_CONNECT_KEY_ID', 'APP_STORE_CONNECT_ISSUER_ID', 'ASC_KEY_PATH', 'TAG', 'BUILD_NUMMER']) {
      if (!env[name]) throw new Error(`${name} fehlt`);
    }
    const k = kanal(env.TAG);
    const store = env.STORE === 'true';
    if (!storeErlaubt(k, store)) {
      const grund = k === 'beta' ? 'Beta nur mit dem Schalter store beim Handstart' : 'Alpha geht nie in den Store';
      console.log(`Kanal ${k}: ${APP_NAME} geht nicht in den App Store (${grund})`);
      process.exit(0);
    }
    const version = helferVersion(readFileSync(join(WURZEL, 'scripts', 'ios', 'helfer-version.sh'), 'utf8'));
    const texte = storeTexte();
    const zugang = Boolean(env.HELFER_REVIEW_ZUGANG?.trim());
    texte.reviewNotizen = notizenMitZugang(texte.reviewNotizen, env.HELFER_REVIEW_ZUGANG);
    const request = client({
      keyId: env.APP_STORE_CONNECT_KEY_ID,
      issuerId: env.APP_STORE_CONNECT_ISSUER_ID,
      privateKey: readFileSync(env.ASC_KEY_PATH, 'utf8'),
    });
    console.log(`${APP_NAME} ${version}, Kanal ${k}${store ? ' (Schalter store)' : ''} → App Store (vorbereiten)`);
    const ergebnis = await vorbereiten({
      request,
      bundleId: APPS.helfer.bundleId,
      version,
      buildNummer: env.BUILD_NUMMER,
      texte,
      warteMs: Number(env.WARTE_MINUTEN || 45) * 60_000,
    });
    const text = zusammenfassung({ ...ergebnis, version, buildNummer: env.BUILD_NUMMER, zugang });
    console.log(text);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text);
  } catch (err) {
    console.error(`FEHLER: ${err.message}`);
    process.exit(1);
  }
}
