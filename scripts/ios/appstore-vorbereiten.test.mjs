/**
 * Selbsttest der App-Store-Vorbereitung der Helfer-App (`appstore-vorbereiten.mjs`, LLH-2384,
 * ADR-0154) — läuft in Schritt 8 des Gates neben `testflight-verteilen.test.mjs`. Gegen eine
 * nachgebaute App-Store-Connect-API, ohne Netz. Ein Alpha-Stand im Store, überschriebene
 * Review-Notizen mit Rubens Zugang oder „Neuerungen“ an der ersten Version (lehnt Apple ab) fielen
 * sonst erst am ersten stabilen Release auf.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STORE_ORDNER, helferVersion, notizenMitZugang, storeErlaubt, storeTexte, vorbereiten, zusammenfassung,
} from './appstore-vorbereiten.mjs';

const TEXTE = storeTexte();

/** Nachgebaute API: antwortet je Pfad und schreibt jeden Aufruf mit. */
function api({
  versionen = [], sprachen = [], infos = [{ id: 'i1', attributes: { state: 'PREPARE_FOR_SUBMISSION' } }],
  infoSprachen = [], detail = null, buildZustand = 'VALID',
} = {}) {
  const aufrufe = [];
  const request = async (method, path, body) => {
    aufrufe.push({ method, path, body });
    if (path.startsWith('/v1/apps?')) return { data: [{ id: 'app1', attributes: { bundleId: 'dev.rubeen.lifeline.helfer' } }] };
    if (path.startsWith('/v1/apps/app1/appStoreVersions?')) return { data: versionen };
    if (method === 'POST' && path === '/v1/appStoreVersions') return { data: { id: 'neu', attributes: { ...body.data.attributes } } };
    if (path.startsWith('/v1/builds?')) return { data: [{ id: 'b1', attributes: { processingState: buildZustand } }] };
    if (path.endsWith('/appStoreVersionLocalizations') && method === 'GET') return { data: sprachen };
    if (path === '/v1/apps/app1/appInfos') return { data: infos };
    if (path.endsWith('/appInfoLocalizations') && method === 'GET') return { data: infoSprachen };
    if (path.endsWith('/appStoreReviewDetail')) {
      if (detail === 404) throw Object.assign(new Error('404'), { status: 404 });
      return { data: detail };
    }
    return null;
  };
  return { request, aufrufe };
}

const version = (id, versionString, zustand) => ({ id, attributes: { versionString, appVersionState: zustand } });
const lauf = (a, extra = {}) => vorbereiten({
  request: a.request, bundleId: 'dev.rubeen.lifeline.helfer', version: '1.0.0', buildNummer: '1042',
  texte: TEXTE, pruefMs: 1, warteMs: 5, schlafe: async () => {}, log: () => {}, ...extra,
});
const schreibend = (a) => a.aufrufe.filter((c) => c.method !== 'GET');

test('storeErlaubt: stabil immer, Beta nur mit Schalter, Alpha nie', () => {
  assert.equal(storeErlaubt('main'), true);
  assert.equal(storeErlaubt('main', false), true);
  assert.equal(storeErlaubt('beta'), false);
  assert.equal(storeErlaubt('beta', true), true);
  assert.equal(storeErlaubt('alpha', true), false);
});

test('helferVersion: liest HELFER_VERSION aus dem Skript, sonst Abbruch', () => {
  const skript = readFileSync(fileURLToPath(new URL('./helfer-version.sh', import.meta.url)), 'utf8');
  assert.match(helferVersion(skript), /^\d+\.\d+\.\d+$/);
  assert.equal(helferVersion('x\nHELFER_VERSION="1.2.3"\n'), '1.2.3');
  assert.throws(() => helferVersion('HELFER_VERSION=1.2.3'), /HELFER_VERSION="X.Y.Z" fehlt/);
});

test('storeTexte: die Texte im Repo halten Apples Grenzen', () => {
  assert.ok(TEXTE.beschreibung.length > 100);
  assert.ok([...TEXTE.untertitel].length <= 30);
  assert.ok(Buffer.byteLength(TEXTE.schluesselwoerter) <= 100);
  assert.match(TEXTE.supportUrl, /^https:\/\/lifeline-hub\.de\//);
  assert.match(TEXTE.datenschutzUrl, /^https:\/\/lifeline-hub\.de\/datenschutz\/helfer-app\/$/);
  assert.match(TEXTE.reviewNotizen, /unlisted distribution/i);
  assert.match(TEXTE.reviewNotizen, /^Zugang: </m);
});

test('storeTexte: zu langer Untertitel, Adresse ohne https und fehlender Pflichttext brechen ab', () => {
  const kopie = () => {
    const d = mkdtempSync(join(tmpdir(), 'store-'));
    cpSync(STORE_ORDNER, d, { recursive: true });
    return d;
  };
  let d = kopie();
  writeFileSync(join(d, 'de-DE', 'untertitel.txt'), 'x'.repeat(31));
  assert.throws(() => storeTexte(d), /untertitel\.txt: 31 Zeichen, Apple erlaubt höchstens 30/);
  d = kopie();
  writeFileSync(join(d, 'datenschutz-url.txt'), 'http://lifeline-hub.de/');
  assert.throws(() => storeTexte(d), /datenschutz-url\.txt: erwartet eine https-Adresse/);
  d = kopie();
  writeFileSync(join(d, 'de-DE', 'beschreibung.txt'), '  \n');
  assert.throws(() => storeTexte(d), /Store-Text leer/);
  d = kopie();
  writeFileSync(join(d, 'de-DE', 'neuerungen.txt'), '');
  assert.equal(storeTexte(d).neuerungen, undefined);
  d = mkdtempSync(join(tmpdir(), 'store-'));
  mkdirSync(join(d, 'de-DE'));
  assert.throws(() => storeTexte(d), /Store-Text fehlt/);
});

test('erste Version: anlegen mit Freigabe nach Prüfung, Build anhängen, Texte ohne „Neuerungen“, Notizen vorbelegen', async () => {
  const a = api({ detail: 404 });
  const e = await lauf(a);
  assert.deepEqual(e, { ergebnis: 'bereit', versionId: 'neu', buildId: 'b1', erste: true });
  const s = schreibend(a);
  assert.deepEqual(s.map((c) => `${c.method} ${c.path}`), [
    'POST /v1/appStoreVersions',
    'PATCH /v1/appStoreVersions/neu/relationships/build',
    'POST /v1/appStoreVersionLocalizations',
    'POST /v1/appInfoLocalizations',
    'POST /v1/appStoreReviewDetails',
  ]);
  assert.deepEqual(s[0].body.data.attributes, { platform: 'IOS', versionString: '1.0.0', releaseType: 'AFTER_APPROVAL' });
  assert.deepEqual(s[1].body, { data: { type: 'builds', id: 'b1' } });
  const lok = s[2].body.data;
  assert.equal(lok.attributes.locale, 'de-DE');
  assert.equal(lok.attributes.description, TEXTE.beschreibung);
  assert.equal(lok.attributes.keywords, TEXTE.schluesselwoerter);
  assert.equal(lok.attributes.supportUrl, TEXTE.supportUrl);
  assert.equal('whatsNew' in lok.attributes, false);
  assert.deepEqual(lok.relationships, { appStoreVersion: { data: { type: 'appStoreVersions', id: 'neu' } } });
  const info = s[3].body.data.attributes;
  assert.deepEqual(info, { locale: 'de-DE', name: 'Lageline Helfer', subtitle: TEXTE.untertitel, privacyPolicyUrl: TEXTE.datenschutzUrl });
  assert.equal(s[4].body.data.attributes.notes, TEXTE.reviewNotizen);
  // Ohne Einreichen: kein reviewSubmissions-Aufruf.
  assert.equal(a.aufrufe.some((c) => c.path.includes('reviewSubmission')), false);
});

test('Folgeversion: offene andere Version wird umbenannt, „Neuerungen“ gesetzt, vorhandene Sprachen aktualisiert', async () => {
  const a = api({
    versionen: [version('v0', '0.9.0', 'READY_FOR_DISTRIBUTION'), version('v1', '0.9.1', 'PREPARE_FOR_SUBMISSION')],
    sprachen: [{ id: 'l1', attributes: { locale: 'de-DE' } }],
    infoSprachen: [{ id: 'il1', attributes: { locale: 'de-DE' } }],
    detail: { id: 'd1', attributes: { notes: '' } },
  });
  const e = await lauf(a);
  assert.equal(e.erste, false);
  const s = schreibend(a);
  assert.deepEqual(s.map((c) => `${c.method} ${c.path}`), [
    'PATCH /v1/appStoreVersions/v1',
    'PATCH /v1/appStoreVersions/v1/relationships/build',
    'PATCH /v1/appStoreVersionLocalizations/l1',
    'PATCH /v1/appInfoLocalizations/il1',
    'PATCH /v1/appStoreReviewDetails/d1',
  ]);
  assert.deepEqual(s[0].body.data.attributes, { versionString: '1.0.0', releaseType: 'AFTER_APPROVAL' });
  assert.equal(s[2].body.data.attributes.whatsNew, TEXTE.neuerungen);
  // Der Name geht auch an vorhandene App-Infos: so kommt eine Umbenennung zu Apple.
  assert.deepEqual(s[3].body.data.attributes, { name: 'Lageline Helfer', subtitle: TEXTE.untertitel, privacyPolicyUrl: TEXTE.datenschutzUrl });
  assert.equal(s[4].body.data.attributes.notes, TEXTE.reviewNotizen);
});

test('abgelehnte Version derselben Nummer wird weiterverwendet, Notizen mit Zugang bleiben', async () => {
  const a = api({
    versionen: [version('v1', '1.0.0', 'REJECTED')],
    detail: { id: 'd1', attributes: { notes: 'Zugang: https://test.example 1234-5678' } },
  });
  await lauf(a);
  const s = schreibend(a);
  assert.deepEqual(s[0].body.data.attributes, { releaseType: 'AFTER_APPROVAL' });
  assert.equal(s.some((c) => c.path.startsWith('/v1/appStoreReviewDetails')), false);
});

test('Version liegt bei Apple oder war im Store: nichts schreiben, grün mit Hinweis', async () => {
  for (const [zustand, ergebnis] of [['WAITING_FOR_REVIEW', 'bei-apple'], ['IN_REVIEW', 'bei-apple'],
    ['PENDING_DEVELOPER_RELEASE', 'bei-apple'], ['READY_FOR_DISTRIBUTION', 'anheben'], ['READY_FOR_SALE', 'anheben']]) {
    const a = api({ versionen: [version('v1', '1.0.0', zustand)] });
    const e = await lauf(a);
    assert.equal(e.ergebnis, ergebnis, zustand);
    assert.deepEqual(schreibend(a), [], zustand);
  }
  // Älteres Feld appStoreState zählt genauso.
  const a = api({ versionen: [{ id: 'v1', attributes: { versionString: '1.0.0', appStoreState: 'READY_FOR_SALE' } }] });
  assert.equal((await lauf(a)).ergebnis, 'anheben');
});

test('gesperrte App-Infos: Name, Untertitel und Datenschutz-URL bleiben, der Rest läuft', async () => {
  const a = api({ infos: [{ id: 'i1', attributes: { state: 'READY_FOR_DISTRIBUTION' } }], detail: 404 });
  const e = await lauf(a);
  assert.equal(e.ergebnis, 'bereit');
  assert.equal(schreibend(a).some((c) => c.path.includes('appInfoLocalizations')), false);
});

test('ungültiger Build bricht ab, bevor die Version einen Build bekommt', async () => {
  const a = api({ buildZustand: 'INVALID' });
  await assert.rejects(lauf(a), /Build 1042: INVALID/);
  assert.equal(schreibend(a).some((c) => c.path.endsWith('/relationships/build')), false);
});

test('zusammenfassung: Schritte von Hand, bei der ersten Version Bilder, Datenschutz und Antrag', () => {
  const erst = zusammenfassung({ ergebnis: 'bereit', version: '1.0.0', buildNummer: '1042', erste: true });
  assert.match(erst, /Lageline Helfer 1\.0\.0 \(Build 1042\) vorbereitet/);
  assert.match(erst, /appstoreconnect\.apple\.com\/apps\/6838950939/);
  assert.match(erst, /Einladung erzeugen \(höchstens 72 Stunden/);
  assert.match(erst, /„nicht gelistet“ beantragen/);
  const folge = zusammenfassung({ ergebnis: 'bereit', version: '1.1.0', buildNummer: '1050', erste: false });
  assert.doesNotMatch(folge, /nicht gelistet/);
  assert.match(folge, /^3\. „Zur Prüfung einreichen“/m);
  assert.match(zusammenfassung({ ergebnis: 'anheben', zustand: 'READY_FOR_DISTRIBUTION', version: '1.0.0' }), /HELFER_VERSION.*anheben/);
  assert.match(zusammenfassung({ ergebnis: 'bei-apple', zustand: 'IN_REVIEW', version: '1.0.0' }), /liegt schon bei Apple \(IN_REVIEW\)/);
});

// ---------- Review-Zugang aus dem Geheimnis (LLH-2405, ADR-0158) ----------

const ZUGANG = 'https://test.example · Code ABCD-EFGH';

test('review-notizen.txt: stehender Zugang, der Server bestätigt selbst', () => {
  assert.match(TEXTE.reviewNotizen, /Access for review \(standing test access\)/);
  assert.match(TEXTE.reviewNotizen, /^Zugang: </m);
  assert.match(TEXTE.reviewNotizen, /within about 15 seconds/);
  assert.match(TEXTE.reviewNotizen, /sample task/i);
  assert.doesNotMatch(TEXTE.reviewNotizen, /72 hours/);
  assert.doesNotMatch(TEXTE.reviewNotizen, /several times a day/);
});

test('notizenMitZugang: ersetzt nur die Platzhalterzeile, ohne Zugang bleibt die Vorlage', () => {
  const mit = notizenMitZugang(TEXTE.reviewNotizen, `  ${ZUGANG}\n`);
  assert.match(mit, /^Zugang: https:\/\/test\.example · Code ABCD-EFGH$/m);
  assert.doesNotMatch(mit, /<Serveradresse/);
  const zeilen = (t) => t.split('\n').filter((z) => !z.startsWith('Zugang: '));
  assert.deepEqual(zeilen(mit), zeilen(TEXTE.reviewNotizen));
  for (const leer of [undefined, null, '', '  \n']) {
    assert.equal(notizenMitZugang(TEXTE.reviewNotizen, leer), TEXTE.reviewNotizen);
  }
});

test('notizenMitZugang: Ersatzmuster im Wert bleiben wörtlich', () => {
  const mit = notizenMitZugang(TEXTE.reviewNotizen, 'https://t.example/$&$1 · Code $`X');
  assert.match(mit, /^Zugang: https:\/\/t\.example\/\$&\$1 · Code \$`X$/m);
});

test('notizenMitZugang: bricht ab, ohne den Wert zu nennen', () => {
  const nennt = (err) => !/geheim/.test(err.message);
  assert.throws(() => notizenMitZugang(TEXTE.reviewNotizen, 'geheim-1\ngeheim-2'), (err) => /eine Zeile/.test(err.message) && nennt(err));
  assert.throws(() => notizenMitZugang('ohne Platzhalter', 'geheim'), (err) => /Zugang: </.test(err.message) && nennt(err));
  assert.throws(() => notizenMitZugang(TEXTE.reviewNotizen, 'geheim'.repeat(700)), (err) => /4000/.test(err.message) && nennt(err));
});

test('mit Zugang: leere Notizen bekommen ihn, vorhandene bleiben unberührt', async () => {
  const texte = { ...TEXTE, reviewNotizen: notizenMitZugang(TEXTE.reviewNotizen, ZUGANG) };
  const neu = api({ detail: 404 });
  await lauf(neu, { texte });
  assert.match(schreibend(neu).at(-1).body.data.attributes.notes, /^Zugang: https:\/\/test\.example · Code ABCD-EFGH$/m);
  const leer = api({ detail: { id: 'd1', attributes: { notes: ' ' } } });
  await lauf(leer, { texte });
  assert.match(schreibend(leer).at(-1).body.data.attributes.notes, /Code ABCD-EFGH/);
  const alt = api({ detail: { id: 'd1', attributes: { notes: 'Zugang: alt' } } });
  await lauf(alt, { texte });
  assert.equal(schreibend(alt).some((c) => c.path.startsWith('/v1/appStoreReviewDetails')), false);
});

test('zusammenfassung: mit Zugang kein Handschritt für die Einladung', () => {
  const mit = zusammenfassung({ ergebnis: 'bereit', version: '1.1.0', buildNummer: '1050', erste: false, zugang: true });
  assert.doesNotMatch(mit, /Einladung erzeugen/);
  assert.match(mit, /^1\. Review-Notizen prüfen/m);
  assert.match(mit, /HELFER_REVIEW_ZUGANG/);
  assert.match(mit, /^2\. „Zur Prüfung einreichen“/m);
  const erst = zusammenfassung({ ergebnis: 'bereit', version: '1.0.0', buildNummer: '1042', erste: true, zugang: true });
  assert.match(erst, /^2\. Erste Version: Bildschirmbilder/m);
  assert.match(erst, /^3\. „Zur Prüfung einreichen“/m);
  assert.match(erst, /^4\. Danach als Kontoinhaber/m);
});

const cli = (env) => execFileSync(process.execPath, [fileURLToPath(new URL('./appstore-vorbereiten.mjs', import.meta.url))], {
  env: {
    PATH: process.env.PATH, APP_STORE_CONNECT_KEY_ID: 'K', APP_STORE_CONNECT_ISSUER_ID: 'I',
    ASC_KEY_PATH: '/gibt/es/nicht.p8', BUILD_NUMMER: '1042', ...env,
  },
  encoding: 'utf8',
});

test('CLI: Alpha nie, Beta ohne Schalter nicht, beides grün ohne Netz und ohne Schlüssel', () => {
  assert.match(cli({ TAG: 'v1.0.0-alpha.212', STORE: 'true' }), /Kanal alpha: Lageline Helfer geht nicht in den App Store \(Alpha geht nie/);
  assert.match(cli({ TAG: 'v1.0.0-beta.3' }), /Kanal beta: .*Beta nur mit dem Schalter store/);
});

test('CLI: der Zugang steht in keiner Ausgabe', () => {
  const geheim = 'https://geheim.example · Code GEHE-IM12';
  assert.doesNotMatch(cli({ TAG: 'v1.0.0-alpha.212', HELFER_REVIEW_ZUGANG: geheim }), /geheim|GEHE/);
  assert.throws(() => cli({ TAG: 'v1.0.0', HELFER_REVIEW_ZUGANG: geheim }), (err) => err.status === 1 && !/geheim|GEHE/.test(err.stderr + err.stdout));
  assert.throws(() => cli({ TAG: 'v1.0.0', HELFER_REVIEW_ZUGANG: 'geheim-1\ngeheim-2' }), (err) => err.status === 1 && /eine Zeile/.test(err.stderr) && !/geheim/.test(err.stderr + err.stdout));
});

test('CLI: stabiler Tag ohne lesbaren Schlüssel bricht rot ab (kein stilles Auslassen)', () => {
  assert.throws(() => cli({ TAG: 'v1.0.0' }), (err) => err.status === 1 && /FEHLER: .*nicht\.p8/.test(err.stderr));
});
