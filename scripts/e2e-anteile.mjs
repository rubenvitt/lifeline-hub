#!/usr/bin/env node
/**
 * e2e-Anteile nach Laufzeit (LFH-1117, je Test seit LLH-2484): welche Tests ein CI-Shard
 * `e2e k/n` fährt.
 *
 * Playwrights `--shard` schneidet die Suite nach TESTZAHL in Dateireihenfolge, und eine Datei
 * ohne `mode: 'parallel'` bleibt dabei ganz. Bis LLH-2484 wurde hier nach gemessener Laufzeit je
 * DATEI verteilt; die langsamste Datei (`gate3-trefflaeche`, über 50 min) lief so in einem einzigen
 * Worker und bestimmte allein die Dauer der ganzen Suite. Seitdem ist die Einheit der einzelne
 * Test: längste zuerst in den jeweils leichtesten Anteil. Innerhalb eines Anteils laufen die Tests
 * einer Datei weiter nacheinander in einem Worker (kein `fullyParallel`): jeder Anteil hat sein
 * eigenes Backend, Tests einer Datei laufen also nie gleichzeitig gegen dieselbe Datenbank.
 *
 * Ablauf im Shard (`scripts/check-all.sh`, Schritt 7): `playwright test --list --reporter json`
 * nennt alle Tests, `liste` wählt die des Anteils und schreibt sie als Testliste, die Suite läuft
 * mit `--test-list`. Die Messwerte stehen in `frontend/e2e/laufzeiten.json`, je Projekt und Test
 * (`datei › describe › titel`).
 *
 * Ein Titel mit `›` oder `>` lässt sich in einer Testliste nicht schreiben (Playwright trennt
 * daran). Ein solcher Test wird über seinen längsten schreibbaren Präfix gewählt (Describe-Block
 * oder Datei), und alle Tests unter diesem Präfix bilden dann eine Einheit.
 *
 * Auffrischen der Tabelle (der Job „e2e-Bericht" in `.github/workflows/e2e.yml` legt sie
 * fertig als Artefakt `e2e-laufzeiten` ab und zeigt die Bilanz in der Zusammenfassung):
 *
 *   node scripts/e2e-anteile.mjs aktualisieren --aus bericht.json [--aus …] \
 *     --nach frontend/e2e/laufzeiten.json [--anteile n]
 *
 * Testliste eines Anteils:
 *
 *   node scripts/e2e-anteile.mjs liste --aus tests.json --laufzeiten frontend/e2e/laufzeiten.json \
 *     --anteil k/n --nach anteil.txt
 *
 * `bericht.json` ist ein zusammengeführter JSON-Bericht (`playwright merge-reports --reporter
 * json`), `tests.json` die Ausgabe von `playwright test --list --reporter json`. Selbsttest:
 * `e2e-anteile.test.mjs`, Schritt 11 von `scripts/check-all.sh`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

/** Trenner im Testschlüssel, wie in Playwrights Testliste. */
const TRENNER = ' › ';

/** `"k/n"` → `{ nummer: k, gesamt: n }`; alles andere ist ein Fehler, nie ein stiller Vollauf. */
export function leseAnteil(text) {
  const treffer = /^\s*(\d+)\/(\d+)\s*$/.exec(text);
  const nummer = treffer ? Number(treffer[1]) : NaN;
  const gesamt = treffer ? Number(treffer[2]) : NaN;
  if (!(gesamt >= 1 && nummer >= 1 && nummer <= gesamt)) {
    throw new Error(`Kein gültiger Anteil: '${text}' (erwartet k/n mit 1 ≤ k ≤ n, etwa 2/4).`);
  }
  return { nummer, gesamt };
}

/**
 * Gewicht einer Einheit ohne Messwert: der Median der Tabelle. Null häufte neue Tests im
 * leichtesten Anteil, der größte Wert machte jeden neuen Test zum Ausreißer. Leere Tabelle:
 * alle gleich schwer, die Verteilung geht dann nach Anzahl.
 */
function ersatzgewicht(laufzeiten) {
  const werte = Object.values(laufzeiten)
    .flatMap((einheiten) => Object.values(einheiten))
    .sort((a, b) => a - b);
  if (werte.length === 0) return 1;
  const mitte = Math.floor(werte.length / 2);
  return werte.length % 2 ? werte[mitte] : (werte[mitte - 1] + werte[mitte]) / 2;
}

function gewichter(laufzeiten) {
  const ersatz = ersatzgewicht(laufzeiten);
  return (e) => laufzeiten[e.projekt]?.[e.datei] ?? ersatz;
}

/**
 * Teilt die Einheiten `{ projekt, datei }` auf `gesamt` Anteile: schwerste zuerst, jeweils in
 * den leichtesten Anteil (bei Gleichstand der vordere). Reihenfolge der Eingabe egal — jeder
 * Shard rechnet für sich und muss dieselbe Aufteilung ergeben. `datei` ist der Schlüssel der
 * Einheit: ein Test (`datei › titel`), ein Präfix oder eine Datei.
 */
export function verteile(einheiten, laufzeiten, gesamt) {
  const gewicht = gewichter(laufzeiten);
  const name = (e) => `${e.projekt}\u0000${e.datei}`;
  const sortiert = [...einheiten].sort(
    (a, b) => gewicht(b) - gewicht(a) || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0),
  );
  const anteile = Array.from({ length: gesamt }, () => []);
  const last = new Array(gesamt).fill(0);
  for (const e of sortiert) {
    let ziel = 0;
    for (let i = 1; i < gesamt; i += 1) if (last[i] < last[ziel]) ziel = i;
    anteile[ziel].push(e);
    last[ziel] += gewicht(e);
  }
  return anteile;
}

/**
 * Testzeit je Anteil in Sekunden: verteilt nach `verteilTabelle`, gezählt nach `messTabelle`.
 * Mit zwei Tabellen zeigt das, wie die bisherige Verteilung unter neuen Messwerten trägt.
 */
export function bilanz(einheiten, verteilTabelle, gesamt, messTabelle = verteilTabelle) {
  const gewicht = gewichter(messTabelle);
  return verteile(einheiten, verteilTabelle, gesamt).map((anteil) =>
    anteil.reduce((summe, e) => summe + gewicht(e), 0),
  );
}

/**
 * Alle Tests eines JSON-Berichts (Lauf oder `--list`): `{ projekt, pfad }`, `pfad` = Datei, dann
 * die Describe-Titel, dann der Testtitel. `dauer` ist die Summe aller Versuche in ms.
 */
export function testsAusBericht(bericht) {
  const tests = [];
  const lauf = (suite, pfad) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const dauer = (t.results ?? []).reduce((s, r) => s + (r.duration ?? 0), 0);
        tests.push({ projekt: t.projectName, pfad: [...pfad, spec.title], dauer });
      }
    }
    for (const kind of suite.suites ?? []) lauf(kind, [...pfad, kind.title]);
  };
  // Die oberste Suite ist die Datei; ihr Titel ist der Pfad relativ zum Testverzeichnis.
  for (const datei of bericht.suites ?? []) lauf(datei, [datei.file ?? datei.title]);
  return tests;
}

/** Ob ein Titelteil in einer Testliste stehen kann (Playwright trennt an `›` und `>`). */
const schreibbar = (teil) => !/[›>]/.test(teil) && teil.trim() === teil && teil !== '';

/**
 * Laufzeit je Projekt und Test in ganzen Sekunden (mindestens 1) aus JSON-Berichten. Jeder
 * Versuch zählt, auch die Wiederholung: sie belegt den Worker genauso. Mehrere Berichte werden
 * gemittelt, je Test über die Berichte, in denen er vorkommt. Ein Titel, der in keiner Testliste
 * stehen kann, zählt unter seinem längsten schreibbaren Präfix (siehe Kopf).
 */
export function laufzeitenAusBerichten(berichte) {
  const proBericht = berichte.map((b) => {
    const summen = {};
    for (const t of testsAusBericht(b)) {
      const projekt = (summen[t.projekt] ??= {});
      const schluessel = praefix(t.pfad).join(TRENNER);
      projekt[schluessel] = (projekt[schluessel] ?? 0) + t.dauer;
    }
    return summen;
  });
  const ergebnis = {};
  const projekte = [...new Set(proBericht.flatMap((s) => Object.keys(s)))].sort();
  for (const projekt of projekte) {
    const schluessel = [
      ...new Set(proBericht.flatMap((s) => Object.keys(s[projekt] ?? {}))),
    ].sort();
    ergebnis[projekt] = {};
    for (const k of schluessel) {
      const werte = proBericht.map((s) => s[projekt]?.[k]).filter((w) => w !== undefined);
      const mittel = werte.reduce((a, b) => a + b, 0) / werte.length;
      ergebnis[projekt][k] = Math.max(1, Math.round(mittel / 1000));
    }
  }
  return ergebnis;
}

/** Der längste schreibbare Präfix eines Testpfads (mindestens die Datei). */
function praefix(pfad) {
  const ende = pfad.findIndex((teil, i) => i > 0 && !schreibbar(teil));
  return ende === -1 ? pfad : pfad.slice(0, ende);
}

/**
 * Die Einheiten der Verteilung aus der Testliste (`testsAusBericht` eines `--list`-Berichts),
 * mit Gewicht nach `laufzeiten`. Jeder Test ist eine Einheit, außer sein Pfad ist nicht
 * schreibbar: dann sein längster schreibbarer Präfix, und jeder Test darunter gehört dazu (sonst
 * liefe er zweimal). Ergebnis: `{ einheiten, tabelle }`, `tabelle` die Gewichte je Einheit, wie
 * `verteile` sie liest.
 */
export function einheitenAusTests(tests, laufzeiten) {
  const ersatz = ersatzgewicht(laufzeiten);
  const proProjekt = new Map();
  for (const t of tests) {
    if (!proProjekt.has(t.projekt)) proProjekt.set(t.projekt, []);
    proProjekt.get(t.projekt).push(t.pfad);
  }
  const einheiten = [];
  const tabelle = {};
  for (const [projekt, pfade] of proProjekt) {
    // Präfixe der nicht schreibbaren Tests; ein Präfix unter einem anderen geht in diesem auf.
    const gruppen = [
      ...new Set(
        pfade.filter((p) => praefix(p).length < p.length).map((p) => praefix(p).join(TRENNER)),
      ),
    ]
      .sort((a, b) => a.length - b.length)
      .filter((g, i, alle) => !alle.slice(0, i).some((h) => g.startsWith(h + TRENNER)));
    const gruppeVon = (schluessel) =>
      gruppen.find((g) => schluessel === g || schluessel.startsWith(g + TRENNER));
    const gewichte = (tabelle[projekt] ??= {});
    // Die Tabelle führt nicht schreibbare Tests summiert unter ihrem Präfix: der zählt einmal.
    const gezaehlt = new Set();
    for (const pfad of pfade) {
      const voll = pfad.join(TRENNER);
      const eigen = praefix(pfad).join(TRENNER);
      const schluessel = gruppeVon(voll) ?? voll;
      if (!(schluessel in gewichte)) einheiten.push({ projekt, datei: schluessel });
      const zaehlt = !gezaehlt.has(eigen);
      if (eigen !== voll) gezaehlt.add(eigen);
      gewichte[schluessel] =
        (gewichte[schluessel] ?? 0) + (zaehlt ? (laufzeiten[projekt]?.[eigen] ?? ersatz) : 0);
    }
  }
  return { einheiten, tabelle };
}

/** Testliste für `playwright test --test-list` (eine Zeile je Einheit, mit Projekt). */
export function testListe(einheiten) {
  return einheiten.map((e) => `[${e.projekt}]${TRENNER}${e.datei}`).join('\n') + '\n';
}

function minuten(sekunden) {
  return `${(sekunden / 60).toFixed(1).replace('.', ',')} min`;
}

function tabelleMd(titel, summen) {
  const mittel = summen.reduce((a, b) => a + b, 0) / summen.length;
  const zeilen = summen.map((s, i) => `| ${i + 1}/${summen.length} | ${minuten(s)} |`);
  return [
    titel,
    '',
    '| Anteil | Testzeit (Summe über die Worker) |',
    '| --- | --- |',
    ...zeilen,
    '',
    `Langsamster Anteil über dem Mittel: ${minuten(Math.max(...summen) - mittel)}.`,
    '',
  ].join('\n');
}

function aktualisieren(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      aus: { type: 'string', multiple: true },
      nach: { type: 'string' },
      anteile: { type: 'string', default: '16' },
    },
  });
  if (!values.aus?.length || !values.nach) {
    throw new Error(
      'Aufruf: aktualisieren --aus <bericht.json> [--aus …] --nach <laufzeiten.json>',
    );
  }
  const gesamt = leseAnteil(`1/${values.anteile}`).gesamt;
  const neu = laufzeitenAusBerichten(values.aus.map((p) => JSON.parse(readFileSync(p, 'utf8'))));
  const bisher = existsSync(values.nach) ? JSON.parse(readFileSync(values.nach, 'utf8')) : {};
  const einheiten = Object.entries(neu).flatMap(([projekt, tests]) =>
    Object.keys(tests).map((datei) => ({ projekt, datei })),
  );
  writeFileSync(values.nach, `${JSON.stringify(neu, null, 2)}\n`);
  return [
    '### e2e-Anteile nach Laufzeit',
    '',
    tabelleMd(
      'Gemessen, verteilt nach der bisherigen Tabelle:',
      bilanz(einheiten, bisher, gesamt, neu),
    ),
    tabelleMd('Verteilt nach der neuen Tabelle:', bilanz(einheiten, neu, gesamt)),
  ].join('\n');
}

function liste(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      aus: { type: 'string' },
      laufzeiten: { type: 'string' },
      anteil: { type: 'string' },
      nach: { type: 'string' },
    },
  });
  if (!values.aus || !values.laufzeiten || !values.anteil || !values.nach) {
    throw new Error(
      'Aufruf: liste --aus <tests.json> --laufzeiten <laufzeiten.json> --anteil k/n --nach <liste.txt>',
    );
  }
  const anteil = leseAnteil(values.anteil);
  const tests = testsAusBericht(JSON.parse(readFileSync(values.aus, 'utf8')));
  if (tests.length === 0) throw new Error(`Keine Tests in ${values.aus}: --list lieferte nichts.`);
  const laufzeiten = JSON.parse(readFileSync(values.laufzeiten, 'utf8'));
  const { einheiten, tabelle } = einheitenAusTests(tests, laufzeiten);
  const meine = verteile(einheiten, tabelle, anteil.gesamt)[anteil.nummer - 1];
  writeFileSync(values.nach, testListe(meine));
  const sekunden = meine.reduce((s, e) => s + tabelle[e.projekt][e.datei], 0);
  return `Anteil ${anteil.nummer}/${anteil.gesamt}: ${meine.length} von ${einheiten.length} Einheiten (${tests.length} Tests), erwartet ${minuten(sekunden)} Testzeit (Summe über die Worker).`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [befehl, ...rest] = process.argv.slice(2);
  const befehle = { aktualisieren, liste };
  if (!(befehl in befehle)) {
    console.error(
      'Unbekannter Befehl. Aufruf: node scripts/e2e-anteile.mjs aktualisieren|liste … (siehe Kopf)',
    );
    process.exit(2);
  }
  console.log(befehle[befehl](rest));
}
