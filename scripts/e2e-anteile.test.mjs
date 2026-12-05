/**
 * Selbsttest der e2e-Verteilung nach Laufzeit (`e2e-anteile.mjs`, LFH-1117, je Test seit
 * LLH-2484) — läuft in Schritt 11 des Gates.
 *
 * Die Verteilung irrt still: ein Test, der in keinem Anteil landet, fährt nie, und kein Check
 * wird rot. Ein Test in zwei Anteilen kostet nur Zeit. Geprüft wird deshalb zuerst die
 * Vollständigkeit, dann das Gleichgewicht und die Stabilität (jeder Anteil rechnet für sich und
 * muss dieselbe Aufteilung ergeben).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  leseAnteil,
  verteile,
  laufzeitenAusBerichten,
  bilanz,
  testsAusBericht,
  einheitenAusTests,
  testListe,
} from './e2e-anteile.mjs';

const SKRIPT = fileURLToPath(new URL('./e2e-anteile.mjs', import.meta.url));

const einheit = (projekt, datei) => ({ projekt, datei });
const schluessel = (e) => `${e.projekt}:${e.datei}`;

test('Anteil: „k/n" mit 1 ≤ k ≤ n, sonst ein Fehler mit dem Wert', () => {
  assert.deepEqual(leseAnteil('2/4'), { nummer: 2, gesamt: 4 });
  assert.deepEqual(leseAnteil(' 1/1 '), { nummer: 1, gesamt: 1 });
  for (const falsch of ['0/4', '5/4', '2', '2/0', 'a/4', '2/4/1', '']) {
    assert.throws(() => leseAnteil(falsch), new RegExp(`'${falsch}'`));
  }
});

test('jede Einheit landet in genau einem Anteil', () => {
  const einheiten = [];
  for (let i = 0; i < 37; i += 1) einheiten.push(einheit('chromium', `d${i}.spec.ts`));
  einheiten.push(einheit('firefox', 'd3.spec.ts'), einheit('webkit', 'd3.spec.ts'));
  const laufzeiten = { chromium: { 'd1.spec.ts': 900, 'd2.spec.ts': 5 }, firefox: {} };
  const anteile = verteile(einheiten, laufzeiten, 4);
  assert.equal(anteile.length, 4);
  const alle = anteile.flat().map(schluessel).sort();
  assert.deepEqual(alle, einheiten.map(schluessel).sort());
});

test('verteilt nach Laufzeit, nicht nach Anzahl: die langsamen Dateien liegen getrennt', () => {
  // Das Muster des Befunds: drei langsame Dateien stehen alphabetisch nebeneinander.
  const laufzeiten = {
    chromium: {
      'a.spec.ts': 60,
      'b.spec.ts': 60,
      'f.spec.ts': 900,
      'g1.spec.ts': 700,
      'g3.spec.ts': 400,
    },
  };
  const einheiten = ['a', 'b', 'f', 'g1', 'g3', 'x', 'y'].map((d) =>
    einheit('chromium', `${d}.spec.ts`),
  );
  const anteile = verteile(einheiten, laufzeiten, 3);
  const wo = (datei) => anteile.findIndex((a) => a.some((e) => e.datei === datei));
  assert.notEqual(wo('f.spec.ts'), wo('g1.spec.ts'));
  assert.notEqual(wo('f.spec.ts'), wo('g3.spec.ts'));
  assert.notEqual(wo('g1.spec.ts'), wo('g3.spec.ts'));
});

test('gleiche Eingabe in anderer Reihenfolge ergibt dieselben Anteile', () => {
  const laufzeiten = {
    chromium: { 'a.spec.ts': 10, 'b.spec.ts': 10, 'c.spec.ts': 10, 'd.spec.ts': 30 },
  };
  const einheiten = ['a', 'b', 'c', 'd', 'e'].map((d) => einheit('chromium', `${d}.spec.ts`));
  const vorwaerts = verteile(einheiten, laufzeiten, 2).map((a) => a.map(schluessel).sort());
  const rueckwaerts = verteile([...einheiten].reverse(), laufzeiten, 2).map((a) =>
    a.map(schluessel).sort(),
  );
  assert.deepEqual(rueckwaerts, vorwaerts);
});

test('eine Datei ohne Messwert zählt mit dem Median der Tabelle', () => {
  // Median 20: die neue Datei wiegt wie eine mittlere, nicht null (sonst häuften sich neue
  // Specs im leichtesten Anteil) und nicht wie die langsamste.
  const laufzeiten = { chromium: { 'a.spec.ts': 10, 'b.spec.ts': 20, 'c.spec.ts': 1000 } };
  const b = bilanz([einheit('chromium', 'neu.spec.ts')], laufzeiten, 1);
  assert.deepEqual(b, [20]);
  // Leere Tabelle: jede Datei gleich schwer, also nach Anzahl.
  const anteile = verteile(
    ['a', 'b', 'c', 'd'].map((d) => einheit('chromium', `${d}.spec.ts`)),
    {},
    2,
  );
  assert.deepEqual(
    anteile.map((a) => a.length),
    [2, 2],
  );
});

test('dieselbe Datei in zwei Projekten sind zwei Einheiten mit eigener Laufzeit', () => {
  const laufzeiten = { chromium: { 'd.spec.ts': 100 }, firefox: { 'd.spec.ts': 100 } };
  const anteile = verteile(
    [einheit('chromium', 'd.spec.ts'), einheit('firefox', 'd.spec.ts')],
    laufzeiten,
    2,
  );
  assert.deepEqual(
    anteile.map((a) => a.map(schluessel)),
    [['chromium:d.spec.ts'], ['firefox:d.spec.ts']],
  );
});

/**
 * Ein JSON-Bericht (`playwright merge-reports --reporter json` oder `--list`), auf das Nötige
 * gekürzt. Ein Eintrag: Datei, Projekt, Titelpfad (Describe-Titel und Testtitel, mit `|`
 * getrennt), Dauern der Versuche.
 */
function bericht(eintraege) {
  const dateien = new Map();
  for (const [datei, projekt, titel, ...dauern] of eintraege) {
    if (!dateien.has(datei))
      dateien.set(datei, { title: datei, file: datei, specs: [], suites: [] });
    let suite = dateien.get(datei);
    const teile = titel.split('|');
    for (const describe of teile.slice(0, -1)) {
      let kind = suite.suites.find((k) => k.title === describe);
      if (!kind)
        suite.suites.push((kind = { title: describe, file: datei, specs: [], suites: [] }));
      suite = kind;
    }
    let spec = suite.specs.find((sp) => sp.title === teile.at(-1));
    if (!spec) suite.specs.push((spec = { title: teile.at(-1), file: datei, tests: [] }));
    spec.tests.push({ projectName: projekt, results: dauern.map((duration) => ({ duration })) });
  }
  return { suites: [...dateien.values()] };
}

test('Laufzeiten aus Berichten: Summe je Projekt und Test, Wiederholungen zählen mit', () => {
  const t = laufzeitenAusBerichten([
    bericht([
      ['a.spec.ts', 'chromium', 'Gruppe|eins', 30_000, 12_400],
      ['a.spec.ts', 'chromium', 'zwei', 2_000],
      ['a.spec.ts', 'firefox', 'Gruppe|eins', 8_000],
      ['b.spec.ts', 'chromium', 'drei', 400],
    ]),
  ]);
  assert.deepEqual(t, {
    chromium: { 'a.spec.ts › Gruppe › eins': 42, 'a.spec.ts › zwei': 2, 'b.spec.ts › drei': 1 },
    firefox: { 'a.spec.ts › Gruppe › eins': 8 },
  });
});

test('Laufzeiten aus mehreren Berichten: Mittel über die Berichte, die den Test enthalten', () => {
  const t = laufzeitenAusBerichten([
    bericht([['a.spec.ts', 'chromium', 'x', 100_000]]),
    bericht([
      ['a.spec.ts', 'chromium', 'x', 50_000],
      ['b.spec.ts', 'chromium', 'y', 20_000],
    ]),
  ]);
  assert.deepEqual(t, { chromium: { 'a.spec.ts › x': 75, 'b.spec.ts › y': 20 } });
});

test('ein Titel mit › oder > zählt unter seinem längsten schreibbaren Präfix', () => {
  const t = laufzeitenAusBerichten([
    bericht([
      ['a.spec.ts', 'chromium', 'Gruppe|„Weiter ›“ führt hin', 10_000],
      ['a.spec.ts', 'chromium', 'Gruppe|a > b', 5_000],
      ['a.spec.ts', 'chromium', 'Gruppe|ruhig', 3_000],
      ['b.spec.ts', 'chromium', 'Kopf › Fuß|innen', 7_000],
    ]),
  ]);
  assert.deepEqual(t, {
    chromium: { 'a.spec.ts › Gruppe': 15, 'a.spec.ts › Gruppe › ruhig': 3, 'b.spec.ts': 7 },
  });
});

test('Einheiten: jeder Test für sich, ein nicht schreibbarer zieht seinen Präfix mit', () => {
  const tests = testsAusBericht(
    bericht([
      ['a.spec.ts', 'chromium', 'Gruppe|„Weiter ›“ führt hin'],
      ['a.spec.ts', 'chromium', 'Gruppe|ruhig'],
      ['a.spec.ts', 'chromium', 'frei'],
      ['a.spec.ts', 'firefox', 'Gruppe|ruhig'],
      ['b.spec.ts', 'chromium', 'eins'],
    ]),
  );
  const laufzeiten = {
    chromium: { 'a.spec.ts › Gruppe': 15, 'a.spec.ts › Gruppe › ruhig': 3, 'a.spec.ts › frei': 4 },
  };
  const { einheiten, tabelle } = einheitenAusTests(tests, laufzeiten);
  assert.deepEqual(einheiten.map(schluessel).sort(), [
    'chromium:a.spec.ts › Gruppe',
    'chromium:a.spec.ts › frei',
    'chromium:b.spec.ts › eins',
    'firefox:a.spec.ts › Gruppe › ruhig',
  ]);
  // Die Gruppe wiegt ihren Präfix-Messwert und den des schreibbaren Tests darunter; ohne
  // Messwert zählt der Median der Tabelle (4).
  assert.equal(tabelle.chromium['a.spec.ts › Gruppe'], 18);
  assert.equal(tabelle.chromium['b.spec.ts › eins'], 4);
  assert.equal(tabelle.firefox['a.spec.ts › Gruppe › ruhig'], 4);
  assert.equal(
    testListe([{ projekt: 'chromium', datei: 'a.spec.ts › Gruppe' }]),
    '[chromium] › a.spec.ts › Gruppe\n',
  );
});

test('die Tests einer langsamen Datei verteilen sich auf alle Anteile', () => {
  const eintraege = [];
  for (let i = 0; i < 12; i += 1) eintraege.push(['gate.spec.ts', 'chromium', `fall ${i}`, 60_000]);
  for (let i = 0; i < 12; i += 1) eintraege.push([`d${i}.spec.ts`, 'chromium', 'kurz', 5_000]);
  const b = bericht(eintraege);
  const { einheiten, tabelle } = einheitenAusTests(testsAusBericht(b), laufzeitenAusBerichten([b]));
  const anteile = verteile(einheiten, tabelle, 4);
  for (const anteil of anteile) {
    assert.equal(anteil.filter((e) => e.datei.startsWith('gate.spec.ts')).length, 3);
  }
});

function cli(...args) {
  return execFileSync(process.execPath, [SKRIPT, ...args], { encoding: 'utf8' });
}

test('CLI aktualisieren: schreibt die Tabelle sortiert und meldet bisherige und neue Anteile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-anteile-'));
  const quelle = join(dir, 'bericht.json');
  const tabelle = join(dir, 'laufzeiten.json');
  writeFileSync(
    quelle,
    JSON.stringify(
      bericht([
        ['z.spec.ts', 'chromium', 't', 60_000],
        ['m.spec.ts', 'chromium', 't', 60_000],
        ['a.spec.ts', 'chromium', 't', 120_000],
      ]),
    ),
  );
  // Die bisherige Tabelle hält z für langsam: z allein, m und a zusammen.
  writeFileSync(
    tabelle,
    JSON.stringify({ chromium: { 'z.spec.ts › t': 1000, 'a.spec.ts › t': 1 } }),
  );
  const ausgabe = cli('aktualisieren', '--aus', quelle, '--nach', tabelle, '--anteile', '2');
  assert.equal(
    readFileSync(tabelle, 'utf8'),
    '{\n  "chromium": {\n    "a.spec.ts › t": 120,\n    "m.spec.ts › t": 60,\n    "z.spec.ts › t": 60\n  }\n}\n',
  );
  const [bisher, neu] = ausgabe.split('Verteilt nach der neuen Tabelle:');
  assert.match(bisher, /bisherigen Tabelle/);
  assert.match(bisher, /\| 1\/2 \| 1,0 min \|\n\| 2\/2 \| 3,0 min \|/);
  assert.match(bisher, /über dem Mittel: 1,0 min/);
  assert.match(neu, /\| 1\/2 \| 2,0 min \|\n\| 2\/2 \| 2,0 min \|/);
});

test('CLI liste: die Anteile zusammen nennen jeden Test genau einmal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-anteile-'));
  const liste = join(dir, 'tests.json');
  const tabelle = join(dir, 'laufzeiten.json');
  const eintraege = [];
  for (let i = 0; i < 9; i += 1) eintraege.push([`d${i % 4}.spec.ts`, 'chromium', `G|t${i}`]);
  eintraege.push(['d0.spec.ts', 'webkit', 'G|t0'], ['d1.spec.ts', 'chromium', 'G|weiter ›']);
  writeFileSync(liste, JSON.stringify(bericht(eintraege)));
  writeFileSync(tabelle, JSON.stringify({ chromium: { 'd0.spec.ts › G › t0': 50 } }));
  const zeilen = [];
  for (const k of [1, 2, 3]) {
    const nach = join(dir, `anteil-${k}.txt`);
    assert.match(
      cli('liste', '--aus', liste, '--laufzeiten', tabelle, '--anteil', `${k}/3`, '--nach', nach),
      new RegExp(`^Anteil ${k}/3: \\d+ von 9 Einheiten \\(11 Tests\\)`),
    );
    zeilen.push(...readFileSync(nach, 'utf8').trim().split('\n'));
  }
  assert.deepEqual(zeilen.sort(), [
    '[chromium] › d0.spec.ts › G › t0',
    '[chromium] › d0.spec.ts › G › t4',
    '[chromium] › d0.spec.ts › G › t8',
    '[chromium] › d1.spec.ts › G',
    '[chromium] › d2.spec.ts › G › t2',
    '[chromium] › d2.spec.ts › G › t6',
    '[chromium] › d3.spec.ts › G › t3',
    '[chromium] › d3.spec.ts › G › t7',
    '[webkit] › d0.spec.ts › G › t0',
  ]);
  assert.throws(
    () =>
      cli(
        'liste',
        '--aus',
        liste,
        '--laufzeiten',
        tabelle,
        '--anteil',
        '4/3',
        '--nach',
        join(dir, 'x'),
      ),
    /4\/3/,
  );
});
