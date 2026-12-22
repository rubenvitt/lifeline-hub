/**
 * Selbsttest des Beta-Vorspanns im Release-Text (`beta-vorspann.mjs`, LLH-1551) und der
 * Release-Vorlage in `release.config.mjs`, die ihn setzt.
 *
 * Ein Fehler fiele erst beim nächsten Beta-Release auf: eine Vorlage, die nicht übersetzt, bricht
 * das Release nach dem Tag ab; ein doppelter Vorspann oder einer im Alpha-Release stünde
 * öffentlich da.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ANFANG,
  ENDE,
  grenzenAus,
  istBetaTag,
  mitVorspann,
  ohneWarnzeichen,
  vorspann,
} from './beta-vorspann.mjs';

const WURZEL = fileURLToPath(new URL('../../', import.meta.url));
const SKRIPT = fileURLToPath(new URL('./beta-vorspann.mjs', import.meta.url));
const EINWEISUNG = readFileSync(join(WURZEL, 'docs/betrieb/beta-einweisung.md'), 'utf8');

const BEISPIEL = [
  '# Einweisung',
  '',
  '## 3. Davor',
  'Text.',
  '',
  '## 4. Bekannte Grenzen der Beta 1',
  '',
  '| Bereich | Grenze |',
  '|---|---|',
  '| iOS-App | Start nur aus der Ablage, siehe oben. |',
  '',
  '## 5. Danach',
  'Mehr.',
].join('\n');

const NOTIZEN = '## 1.0.0-beta.2 (2026-12-28)\n\n### ⚠ BREAKING CHANGES\n\n* etwas\n';

test('Beta-Tags erkennen', () => {
  assert.equal(istBetaTag('v1.0.0-beta.1'), true);
  assert.equal(istBetaTag('v1.0.0-alpha.249'), false);
  assert.equal(istBetaTag('v1.0.0'), false);
  assert.equal(istBetaTag('v1.0.0-beta.1; rm -rf /'), false);
});

test('Grenzen: genau die Tabelle aus Abschnitt 4, „siehe oben“ zeigt auf die Einweisung', () => {
  const g = grenzenAus(BEISPIEL);
  assert.equal(g, '| Bereich | Grenze |\n|---|---|\n| iOS-App | Start nur aus der Ablage, siehe Einweisung. |');
  assert.throws(() => grenzenAus('# leer\n'), /Abschnitt „4\. Bekannte Grenzen“ fehlt/);
  assert.throws(() => grenzenAus('## 4. Bekannte Grenzen\n\nkeine\n'), /keine Tabelle/);
});

test('Die echte Einweisung liefert eine Tabelle', () => {
  const g = grenzenAus(EINWEISUNG);
  assert.match(g, /^\| Bereich \| Grenze \|/);
  assert.ok(g.split('\n').length >= 3);
});

test('Vorspann: Marken, Verweis auf die Einweisung am Tag, Tabelle', () => {
  const v = vorspann({ einweisung: BEISPIEL, tag: 'v1.0.0-beta.2' });
  assert.ok(v.startsWith(`${ANFANG}\n## Beta\n`));
  assert.ok(v.endsWith(ENDE));
  assert.match(v, /blob\/v1\.0\.0-beta\.2\/docs\/betrieb\/beta-einweisung\.md/);
  assert.match(v, /\| iOS-App \|/);
});

test('Vorspann ohne Vorlagen-Trennzeichen', () => {
  const kaputt = BEISPIEL.replace('Start nur', 'Start <% nur');
  assert.throws(() => vorspann({ einweisung: kaputt, tag: 'v1.0.0-beta.2' }), /enthält „<%“/);
});

test('mitVorspann: oben drüber, ein zweiter Lauf ersetzt statt zu doppeln', () => {
  const v1 = vorspann({ einweisung: BEISPIEL, tag: 'v1.0.0-beta.2' });
  const einmal = mitVorspann(NOTIZEN, v1);
  assert.ok(einmal.startsWith(v1));
  assert.ok(einmal.endsWith(NOTIZEN));
  const v2 = vorspann({ einweisung: BEISPIEL.replace('Ablage', 'Dateien-App'), tag: 'v1.0.0-beta.2' });
  const zweimal = mitVorspann(einmal, v2);
  assert.equal(zweimal.split(ANFANG).length - 1, 1);
  assert.match(zweimal, /Dateien-App/);
  assert.doesNotMatch(zweimal, /Ablage/);
  assert.ok(zweimal.endsWith(NOTIZEN));
});

test('ohneWarnzeichen: nur das Zeichen (auch mit Variantenwähler), sonst nichts', () => {
  assert.equal(ohneWarnzeichen('### ⚠ BREAKING CHANGES'), '### BREAKING CHANGES');
  assert.equal(ohneWarnzeichen('### ⚠️ BREAKING CHANGES'), '### BREAKING CHANGES');
  assert.equal(ohneWarnzeichen('Umlaute „ä“ → bleiben'), 'Umlaute „ä“ → bleiben');
});

test('CLI: setzt den Vorspann, filtert auf Wunsch, lehnt Nicht-Beta-Tags ab', () => {
  const dir = mkdtempSync(join(tmpdir(), 'beta-vorspann-'));
  writeFileSync(join(dir, 'einweisung.md'), BEISPIEL);
  writeFileSync(join(dir, 'text.md'), NOTIZEN);
  const lauf = (...a) =>
    execFileSync(process.execPath, [SKRIPT, '--einweisung', join(dir, 'einweisung.md'), '--text', join(dir, 'text.md'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const neu = lauf('--tag', 'v1.0.0-beta.2', '--ohne-warnzeichen');
  assert.ok(neu.startsWith(ANFANG));
  assert.match(neu, /### BREAKING CHANGES/);
  assert.doesNotMatch(neu, /⚠/);
  assert.match(lauf('--tag', 'v1.0.0-beta.2'), /### ⚠ BREAKING CHANGES/);
  assert.throws(() => lauf('--tag', 'v1.0.0-alpha.3'), /kein Beta-Tag/s);
});

/*
 * Die Vorlage in release.config.mjs ist lodash-Syntax `<% Code %><%= Ausdruck %>`. Hier wird sie
 * in dieselbe Funktion übersetzt, die lodash daraus baut; ein Syntaxfehler im Code träfe sonst
 * erst das nächste Release.
 */
async function vorlage() {
  const { default: config } = await import(join(WURZEL, 'release.config.mjs'));
  const github = config.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/github');
  const quelle = github[1].releaseBodyTemplate;
  const m = /^<%([\s\S]*)%><%=([\s\S]*)%>$/.exec(quelle);
  assert.ok(m, 'Vorlage hat die Form <% … %><%= … %>');
  assert.doesNotMatch(quelle, /\$\{/);
  // eslint-disable-next-line no-new-func
  return new Function('nextRelease', `${m[1]}\nreturn (${m[2]});`);
}

test('Release-Vorlage: Beta bekommt den Vorspann mit dem echten Tag, Alpha nicht', async () => {
  const f = await vorlage();
  const beta = f({ notes: NOTIZEN, version: '1.0.0-beta.2', gitTag: 'v1.0.0-beta.2' });
  assert.ok(beta.startsWith(ANFANG));
  assert.match(beta, /blob\/v1\.0\.0-beta\.2\//);
  assert.doesNotMatch(beta, /@@TAG@@/);
  assert.ok(beta.endsWith(NOTIZEN));
  const alpha = f({ notes: NOTIZEN, version: '1.0.0-alpha.250', gitTag: 'v1.0.0-alpha.250' });
  assert.equal(alpha, NOTIZEN);
});

test('Release-Vorlage: gekürzt bleibt eine Beta unter der Grenze, mit Vorspann und Hinweis', async () => {
  const f = await vorlage();
  const lang = `## 1.0.0-beta.3\n\n${'* eine Zeile mit Text\n'.repeat(8000)}`;
  const text = f({ notes: lang, version: '1.0.0-beta.3', gitTag: 'v1.0.0-beta.3' });
  assert.ok(text.length <= 120000, `Länge ${text.length}`);
  assert.ok(text.startsWith(ANFANG));
  assert.match(text, /\*\*Gekürzt\.\*\*/);
});
