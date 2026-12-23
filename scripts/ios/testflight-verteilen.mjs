#!/usr/bin/env node
/**
 * Verteilt einen hochgeladenen Build der iOS-App an die TestFlight-Gruppen seines Kanals
 * (LLH-1988, ADR-0080). Übernommen aus Vault Cockpit (`ios/scripts/testflight-distribute.js`).
 *
 *   TAG=v1.0.0-alpha.196 BUILD_NUMMER=202611221005 ASC_KEY_PATH=… node scripts/ios/testflight-verteilen.mjs
 *   TAG=v1.0.0-beta.3 BUILD_NUMMER=1042 ASC_KEY_PATH=… node scripts/ios/testflight-verteilen.mjs --app helfer
 *
 * Ablauf: App suchen → Gruppen des Kanals prüfen, fehlende anlegen (vor dem Warten, damit ein
 * Fehler nicht erst nach einer halben Stunde auffällt) → warten, bis Apple den Build verarbeitet
 * hat → „Was testen“ setzen → an die Gruppen hängen → bei einer externen Gruppe zur
 * Beta-Prüfung einreichen, sofern noch keine läuft.
 *
 * Kanäle und Gruppen stehen fest hier (Entscheidung 22.11.2026): `alpha` → Intern, `beta` und
 * `main` → Intern und Extern. Ein Alpha-Build erreicht nie eine externe Gruppe.
 *
 * HELFER-APP (`--app helfer`, LLH-2373, ADR-0150): Bundle `dev.rubeen.lifeline.helfer`. „Intern“
 * verteilt App Store Connect dort selbst an jeden Stand, das Skript fasst sie nicht an. `beta` und
 * `main` gehen zusätzlich an „Extern“ mit öffentlichem Link (Helfende ohne Konto bei Apple oder
 * GitHub); `alpha` hat nichts zu verteilen. Den Link schaltet das Skript nach dem Einreichen ein
 * und schreibt ihn ins Protokoll und in die Zusammenfassung des Laufs (`GITHUB_STEP_SUMMARY`).
 * Lehnt Apple das Einschalten ab (vor der ersten bestandenen Beta-Prüfung), bleibt der Lauf grün
 * und meldet es; der nächste Lauf versucht es wieder.
 *
 * Umgebung:
 *   APP_STORE_CONNECT_KEY_ID, APP_STORE_CONNECT_ISSUER_ID   Pflicht (Secrets wie testflight.sh)
 *   ASC_KEY_PATH     Pflicht, Pfad der .p8-Datei (ios.yml legt sie mit Rechten 600 ab)
 *   TAG              Pflicht, freigegebener Release-Tag
 *   BUILD_NUMMER     Pflicht, CFBundleVersion des Builds (Ausgabe `build` von testflight.sh)
 *   NOTIZEN_DATEI    optional, Release-Notizen (Markdown) für „Was testen“
 *   WARTE_MINUTEN    optional, so lange auf die Verarbeitung warten; Vorgabe 45
 *   GITHUB_STEP_SUMMARY  optional, dorthin schreibt `--app helfer` den öffentlichen Link
 * Selbsttest: testflight-verteilen.test.mjs daneben.
 */
import { sign } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const API = 'https://api.appstoreconnect.apple.com';
const BUNDLE_ID = 'dev.rubeen.lifeline.ios';
const WAS_TESTEN_MAX = 4000;

/** Feste Gruppen: Name → intern? */
const GRUPPEN = { Intern: true, Extern: false };
const KANAL_GRUPPEN = { alpha: ['Intern'], beta: ['Intern', 'Extern'], main: ['Intern', 'Extern'] };
/** Helfer-App: „Intern“ verteilt App Store Connect selbst, „Extern“ nur Beta und stabil. */
const HELFER_KANAL_GRUPPEN = { alpha: [], beta: ['Extern'], main: ['Extern'] };

/** Je App: Bundle, Name in „Was testen“, Gruppen je Kanal, öffentlicher Link für „Extern“. */
export const APPS = {
  lifeline: { bundleId: BUNDLE_ID, name: 'Lifeline', kanalGruppen: KANAL_GRUPPEN, oeffentlich: false },
  helfer: {
    bundleId: 'dev.rubeen.lifeline.helfer',
    name: 'Lifeline Helfer',
    kanalGruppen: HELFER_KANAL_GRUPPEN,
    oeffentlich: true,
  },
};

const b64url = (wert) => Buffer.from(typeof wert === 'string' ? wert : JSON.stringify(wert)).toString('base64url');

/** JWT für die API (ES256), 15 Minuten gültig (Apple erlaubt höchstens 20). */
export function token({ keyId, issuerId, privateKey, now = Date.now() }) {
  const iat = Math.floor(now / 1000);
  const ohne = `${b64url({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${b64url({ iss: issuerId, iat, exp: iat + 15 * 60, aud: 'appstoreconnect-v1' })}`;
  const signatur = sign('sha256', Buffer.from(ohne), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${ohne}.${signatur.toString('base64url')}`;
}

/** `request(method, path, body)` gegen die API; wirft bei Fehlern mit Status und Apples Begründung. */
export function client({ keyId, issuerId, privateKey, fetch = globalThis.fetch }) {
  return async (method, path, body) => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token({ keyId, issuerId, privateKey })}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (err) {
      // Eine HTML-Fehlerseite (502 vom Proxy) soll Status und Pfad nennen, nicht nur „SyntaxError“.
      if (res.ok) throw new Error(`${method} ${path}: Antwort ist kein JSON (${err.message})`);
    }
    if (!res.ok) {
      const grund = json?.errors?.map((e) => e.detail || e.title).join('; ') || text.slice(0, 200);
      throw Object.assign(new Error(`${method} ${path}: ${res.status} ${grund}`), { status: res.status });
    }
    return json;
  };
}

/** Kanal eines Release-Tags; ein anderer Vorabkanal (`-rc.1`) gehört in keinen. */
export function kanal(tag) {
  const m = /^v\d+\.\d+\.\d+(?:-(alpha|beta)\.\d+)?$/.exec(tag ?? '');
  if (!m) throw new Error(`'${tag}' gehört in keinen TestFlight-Kanal: erwartet vX.Y.Z, vX.Y.Z-beta.N oder vX.Y.Z-alpha.N`);
  return m[1] ?? 'main';
}

export function gruppenFuer(k, app = 'lifeline') {
  const eintrag = APPS[app];
  if (!eintrag) throw new Error(`Unbekannte App '${app}': erwartet ${Object.keys(APPS).join(' oder ')}`);
  return [...eintrag.kanalGruppen[k]];
}

/**
 * Markdown der Release-Notizen als Klartext: TestFlight zeigt „Was testen“ ohne Formatierung.
 *
 * Ohne Bildzeichen (Emoji und Symbole wie „⚠“, samt Variantenwähler und Verbinder): App Store
 * Connect lehnt sie mit 409 „whatsNew contains invalid characters“ ab, und jedes Release mit
 * Breaking Change trägt „### ⚠ BREAKING CHANGES“ (LLH-2642). Ohne HTML-Kommentare (die Marken des
 * Beta-Vorspanns, `scripts/release/beta-vorspann.mjs`).
 */
function klartext(markdown) {
  return markdown
    .replace(/<!--[\s\S]*?-->\n?/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}][ \t]?/gu, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** „Was testen“: oben die volle Version (TestFlight zeigt nur „1.0.0 (Build)“), dann die Notizen. */
export function wasTesten({ version, notizen = '', name = 'Lifeline' }) {
  const text = [`${name} ${version}`, klartext(notizen)].filter(Boolean).join('\n\n');
  return text.length > WAS_TESTEN_MAX ? `${text.slice(0, WAS_TESTEN_MAX - 1)}…` : text;
}

const q = (params) => new URLSearchParams(params).toString();

async function gruppeSichern({ request, appId, vorhanden, name, log }) {
  const intern = GRUPPEN[name];
  const da = vorhanden.find((g) => g.attributes.name === name);
  if (da) {
    if (Boolean(da.attributes.isInternalGroup) !== intern) {
      throw new Error(`Gruppe „${name}“ ist ${da.attributes.isInternalGroup ? 'intern' : 'extern'}, erwartet ${intern ? 'intern' : 'extern'}`);
    }
    return da;
  }
  // Intern ohne Zugriff auf alle Builds: dort landet nur, was dieses Skript zuweist.
  const attributes = intern
    ? { name, isInternalGroup: true, hasAccessToAllBuilds: false }
    : { name, isInternalGroup: false, publicLinkEnabled: false };
  const { data } = await request('POST', '/v1/betaGroups', {
    data: { type: 'betaGroups', attributes, relationships: { app: { data: { type: 'apps', id: appId } } } },
  });
  log(`Gruppe „${name}“ angelegt (${intern ? 'intern' : 'extern'}); Tester trägt man in App Store Connect ein`);
  return data;
}

/**
 * Schaltet den öffentlichen Link der externen Gruppe ein und liefert ihn. Vor der ersten
 * bestandenen Beta-Prüfung lehnt Apple das ab (4xx außer Schlüssel und Rechte): dann `null` mit
 * Meldung, der Lauf bleibt grün.
 */
async function oeffentlicherLink({ request, gruppe, log }) {
  const da = gruppe.attributes;
  if (da.publicLinkEnabled && da.publicLink) return da.publicLink;
  try {
    const antwort = await request('PATCH', `/v1/betaGroups/${gruppe.id}`, {
      data: { type: 'betaGroups', id: gruppe.id, attributes: { publicLinkEnabled: true } },
    });
    const link = antwort?.data?.attributes?.publicLink
      ?? (await request('GET', `/v1/betaGroups/${gruppe.id}`))?.data?.attributes?.publicLink;
    if (!link) throw new Error(`Gruppe „${da.name}“: öffentlicher Link eingeschaltet, aber Apple nennt keinen`);
    log(`Öffentlicher Link der Gruppe „${da.name}“ eingeschaltet`);
    return link;
  } catch (err) {
    if (![400, 409, 422].includes(err.status)) throw err;
    log(`Öffentlicher Link noch aus (${err.message}); der nächste Lauf versucht es wieder`);
    return null;
  }
}

export async function verteilen({
  request, bundleId = BUNDLE_ID, buildNummer, gruppen, wasTesten: text = '', sprache = 'de-DE',
  oeffentlich = false, meldeLink = () => {},
  warteMs = 45 * 60_000, pruefMs = 30_000, schlafe = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log,
}) {
  const apps = await request('GET', `/v1/apps?${q({ 'filter[bundleId]': bundleId })}`);
  const app = apps.data.find((a) => a.attributes.bundleId === bundleId);
  if (!app) throw new Error(`App ${bundleId} fehlt in App Store Connect`);

  const vorhanden = (await request('GET', `/v1/apps/${app.id}/betaGroups?limit=200`)).data;
  const ziele = [];
  for (const name of gruppen) ziele.push(await gruppeSichern({ request, appId: app.id, vorhanden, name, log }));

  const build = await aufBuildWarten({ request, appId: app.id, buildNummer, warteMs, pruefMs, schlafe, log });

  const was = text.trim().slice(0, WAS_TESTEN_MAX);
  if (was) {
    const sprachen = (await request('GET', `/v1/builds/${build.id}/betaBuildLocalizations`)).data;
    for (const s of sprachen) {
      await request('PATCH', `/v1/betaBuildLocalizations/${s.id}`, {
        data: { type: 'betaBuildLocalizations', id: s.id, attributes: { whatsNew: was } },
      });
    }
    if (!sprachen.length) {
      await request('POST', '/v1/betaBuildLocalizations', {
        data: {
          type: 'betaBuildLocalizations',
          attributes: { locale: sprache, whatsNew: was },
          relationships: { build: { data: { type: 'builds', id: build.id } } },
        },
      });
    }
    log('„Was testen“ gesetzt');
  }

  for (const g of ziele) {
    await request('POST', `/v1/betaGroups/${g.id}/relationships/builds`, { data: [{ type: 'builds', id: build.id }] });
    log(`An Gruppe „${g.attributes.name}“ gehängt`);
  }

  // Externe Tester sehen den Build erst nach der Beta-Prüfung; weitere Builds derselben Version
  // gibt Apple meist sofort frei. Fehlen die Testinformationen, nennt Apples Antwort sie.
  if (ziele.some((g) => !g.attributes.isInternalGroup)) {
    const laufend = await request('GET', `/v1/builds/${build.id}/betaAppReviewSubmission`).then(
      (res) => res?.data,
      (err) => { if (err.status === 404) return null; throw err; },
    );
    if (laufend?.attributes.betaReviewState === 'REJECTED') {
      // Apple nimmt denselben Build nicht erneut an; erst ein neuer Tag kommt wieder durch.
      throw new Error(`Beta-Prüfung abgelehnt (REJECTED): Grund in App Store Connect → TestFlight; extern geht erst ein neuer Build`);
    }
    if (laufend) {
      log(`Beta-Prüfung läuft schon (${laufend.attributes.betaReviewState})`);
    } else {
      await request('POST', '/v1/betaAppReviewSubmissions', {
        data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: build.id } } } },
      });
      log('Zur Beta-Prüfung eingereicht');
    }
  }

  if (oeffentlich) {
    for (const g of ziele.filter((z) => !z.attributes.isInternalGroup)) {
      const link = await oeffentlicherLink({ request, gruppe: g, log });
      if (link) log(`Öffentlicher Link „${g.attributes.name}“: ${link}`);
      meldeLink({ gruppe: g.attributes.name, link });
    }
  }
  return build;
}

/** Der Build taucht erst einige Minuten nach dem Upload auf und ist dann eine Weile PROCESSING. */
export async function aufBuildWarten({ request, appId, buildNummer, warteMs, pruefMs, schlafe, log }) {
  const pfad = `/v1/builds?${q({ 'filter[app]': appId, 'filter[version]': buildNummer, 'filter[preReleaseVersion.platform]': 'IOS', limit: '1' })}`;
  for (let gewartet = 0; ; gewartet += pruefMs) {
    let antwort;
    try {
      antwort = await request('GET', pfad);
    } catch (err) {
      // Über bis zu 45 Minuten Abfragen soll ein einzelner 5xx, ein 429 oder ein Netzfehler den
      // Lauf nicht beenden; ein 4xx (Schlüssel, Rechte, Anfrage) ist dagegen endgültig.
      const voruebergehend = err.status === undefined || err.status === 429 || err.status >= 500;
      if (!voruebergehend || gewartet >= warteMs) throw err;
      log(`Abfrage gescheitert (${err.message}), versuche es weiter …`);
      await schlafe(pruefMs);
      continue;
    }
    const [build] = antwort.data;
    const zustand = build?.attributes.processingState;
    if (zustand === 'VALID') {
      log(`Build ${buildNummer} verarbeitet`);
      return build;
    }
    if (zustand === 'FAILED' || zustand === 'INVALID') throw new Error(`Build ${buildNummer}: ${zustand}`);
    if (gewartet >= warteMs) {
      throw new Error(`Build ${buildNummer} nach ${Math.round(warteMs / 60_000)} Minuten nicht verarbeitet (${zustand ?? 'nicht gefunden'})`);
    }
    log(`Build ${buildNummer}: ${zustand ?? 'noch nicht da'}, warte …`);
    await schlafe(pruefMs);
  }
}

/** `--app <name>` aus den Argumenten; Vorgabe `lifeline`. */
export function appAusArgumenten(argv) {
  const i = argv.indexOf('--app');
  if (i === -1) return 'lifeline';
  const app = argv[i + 1];
  if (!APPS[app]) throw new Error(`--app erwartet ${Object.keys(APPS).join(' oder ')}, nicht '${app ?? ''}'`);
  return app;
}

/** Zeile für die Zusammenfassung des Laufs (Markdown). */
export function linkZeile({ gruppe, link }) {
  return link
    ? `Öffentlicher TestFlight-Link (Gruppe „${gruppe}“): ${link}\n`
    : `Öffentlicher TestFlight-Link (Gruppe „${gruppe}“): noch aus, Apple schaltet ihn erst nach der ersten bestandenen Beta-Prüfung frei.\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  try {
    for (const name of ['APP_STORE_CONNECT_KEY_ID', 'APP_STORE_CONNECT_ISSUER_ID', 'ASC_KEY_PATH', 'TAG', 'BUILD_NUMMER']) {
      if (!env[name]) throw new Error(`${name} fehlt`);
    }
    const app = appAusArgumenten(process.argv.slice(2));
    const eintrag = APPS[app];
    const k = kanal(env.TAG);
    const gruppen = gruppenFuer(k, app);
    if (!gruppen.length) {
      console.log(`Kanal ${k}: ${eintrag.name} hat keine Gruppe zu verteilen („Intern“ verteilt App Store Connect selbst)`);
      process.exit(0);
    }
    // Die Notizen des Tags beschreiben den Hub; die Helfer-App nennt nur den Stand.
    const notizen = app === 'lifeline' && env.NOTIZEN_DATEI ? readFileSync(env.NOTIZEN_DATEI, 'utf8') : '';
    const name = app === 'lifeline' ? eintrag.name : `${eintrag.name}, Stand von Lifeline Hub`;
    const request = client({
      keyId: env.APP_STORE_CONNECT_KEY_ID,
      issuerId: env.APP_STORE_CONNECT_ISSUER_ID,
      privateKey: readFileSync(env.ASC_KEY_PATH, 'utf8'),
    });
    console.log(`${eintrag.name}, Kanal ${k} → ${gruppen.join(', ')}`);
    await verteilen({
      request,
      bundleId: eintrag.bundleId,
      buildNummer: env.BUILD_NUMMER,
      gruppen,
      wasTesten: wasTesten({ version: env.TAG.slice(1), notizen, name }),
      oeffentlich: eintrag.oeffentlich,
      meldeLink: (meldung) => {
        if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, linkZeile(meldung));
      },
      warteMs: Number(env.WARTE_MINUTEN || 45) * 60_000,
    });
  } catch (err) {
    console.error(`FEHLER: ${err.message}`);
    process.exit(1);
  }
}
