#!/usr/bin/env node
// Erzeugt die Verfahren der geführten Vorsichtung für die Helfer-Apps aus der einzigen Quelle:
//   crates/lifeline-fachmodule/src/helfer/vorsichtung.json
//     → ios/HelferKern/Sources/HelferKern/Vorsichtungsverfahren.swift
//     → android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Vorsichtungsverfahren.kt
// Der Server (`crates/lifeline-fachmodule/src/helfer/vorsichtung.rs`) und die Oberfläche lesen die JSON direkt. Die Ausgabe ist
// deterministisch (Reihenfolge der JSON, keine Zeitstempel). Der Wächter
// `scripts/check-vorsichtung-nativ.sh` (Schritt 21 von check-all.sh) erzeugt sie neu und vergleicht.
//
//   node scripts/vorsichtung-nativ.mjs                    schreibt ins Repo
//   node scripts/vorsichtung-nativ.mjs --nach <ordner>    schreibt dieselben Pfade unter <ordner>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const QUELLE = "crates/lifeline-fachmodule/src/helfer/vorsichtung.json";
const SWIFT = "ios/HelferKern/Sources/HelferKern/Vorsichtungsverfahren.swift";
const KOTLIN =
  "android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Vorsichtungsverfahren.kt";
const KOPF = `Erzeugt aus ${QUELLE} von scripts/vorsichtung-nativ.mjs — nicht von Hand ändern.`;
const KATEGORIEN = ["sk1", "sk2", "sk3", "tot"];

/** Text als Literal; Steuerzeichen und `$`/`\` kommen in der Quelle nicht vor. */
function text(s) {
  if (typeof s !== "string") throw new Error(`Kein Text: ${JSON.stringify(s)}`);
  if (/[\u0000-\u001f\\$]/.test(s)) throw new Error(`Unerlaubtes Zeichen in: ${s}`);
  return `"${s.replaceAll('"', '\\"')}"`;
}

function kategorie(k) {
  if (!KATEGORIEN.includes(k)) throw new Error(`Unerlaubte Kategorie: ${k}`);
  return k;
}

function pruefe(d) {
  for (const v of d.verfahren) {
    for (const s of v.schritte) {
      if (s.art !== "frage" && s.art !== "massnahme") throw new Error(`Unbekannte Art: ${s.art}`);
      if (s.art === "frage") kategorie(s.kategorie);
    }
    kategorie(v.sonst.kategorie);
  }
}

function swift(d) {
  const z = [`// ${KOPF}`, ""];
  z.push("extension Vorsichtungsverfahren {");
  z.push("    /// Die eingebauten Verfahren in der Reihenfolge der Quelle.");
  z.push("    public static let alle: [Vorsichtungsverfahren] = [");
  for (const v of d.verfahren) {
    z.push("        Vorsichtungsverfahren(");
    z.push(`            kennung: ${text(v.kennung)},`);
    z.push(`            name: ${text(v.name)},`);
    z.push(`            fassung: ${text(v.fassung)},`);
    z.push(`            quelle: ${text(v.quelle)},`);
    z.push("            lage: [");
    for (const l of v.lage) z.push(`                ${text(l)},`);
    z.push("            ],");
    z.push("            schritte: [");
    for (const s of v.schritte) {
      z.push("                Vorsichtungsschritt(");
      z.push(`                    kennung: ${text(s.kennung)}, zeichen: ${text(s.zeichen)}, art: .${s.art},`);
      z.push(`                    frage: ${text(s.frage)},`);
      if (s.art === "frage") {
        z.push(`                    merkmale: ${text(s.merkmale)},`);
        z.push(`                    kategorie: .${kategorie(s.kategorie)}, grund: ${text(s.grund)}),`);
      } else {
        z.push(`                    massnahme: ${text(s.massnahme)}),`);
      }
    }
    z.push("            ],");
    z.push(
      `            sonst: Vorsichtungsergebnis(kategorie: .${kategorie(v.sonst.kategorie)}, grund: ${text(v.sonst.grund)})),`,
    );
  }
  z.push("    ]");
  z.push("}", "");
  return z.join("\n");
}

function kotlin(d) {
  const k = (x) => `Sichtungskategorie.${kategorie(x).toUpperCase()}`;
  const z = [`// ${KOPF}`, "", "package dev.rubeen.lifeline.helferkern", ""];
  z.push("/** Die eingebauten Verfahren in der Reihenfolge der Quelle ([Vorsichtungsverfahren.alle]). */");
  z.push("internal val VORSICHTUNGSVERFAHREN: List<Vorsichtungsverfahren> = listOf(");
  for (const v of d.verfahren) {
    z.push("    Vorsichtungsverfahren(");
    z.push(`        kennung = ${text(v.kennung)},`);
    z.push(`        name = ${text(v.name)},`);
    z.push(`        fassung = ${text(v.fassung)},`);
    z.push(`        quelle = ${text(v.quelle)},`);
    z.push("        lage = listOf(");
    for (const l of v.lage) z.push(`            ${text(l)},`);
    z.push("        ),");
    z.push("        schritte = listOf(");
    for (const s of v.schritte) {
      z.push("            Vorsichtungsschritt(");
      z.push(`                kennung = ${text(s.kennung)},`);
      z.push(`                zeichen = ${text(s.zeichen)},`);
      z.push(`                art = Vorsichtungsart.${s.art.toUpperCase()},`);
      z.push(`                frage = ${text(s.frage)},`);
      if (s.art === "frage") {
        z.push(`                merkmale = ${text(s.merkmale)},`);
        z.push(`                kategorie = ${k(s.kategorie)},`);
        z.push(`                grund = ${text(s.grund)},`);
      } else {
        z.push(`                massnahme = ${text(s.massnahme)},`);
      }
      z.push("            ),");
    }
    z.push("        ),");
    z.push(`        sonst = Vorsichtungsergebnis(${k(v.sonst.kategorie)}, ${text(v.sonst.grund)}),`);
    z.push("    ),");
  }
  z.push(")", "");
  return z.join("\n");
}

function main(args) {
  let ziel = WURZEL;
  if (args[0] === "--nach") {
    if (!args[1]) {
      console.error("FEHLER: --nach braucht einen Ordner.");
      process.exit(2);
    }
    ziel = resolve(args[1]);
  } else if (args.length > 0) {
    console.error("FEHLER: erlaubt ist nur --nach <ordner>.");
    process.exit(2);
  }
  const d = JSON.parse(readFileSync(join(WURZEL, QUELLE), "utf8"));
  pruefe(d);
  for (const [pfad, inhalt] of [
    [SWIFT, swift(d)],
    [KOTLIN, kotlin(d)],
  ]) {
    const voll = join(ziel, pfad);
    mkdirSync(dirname(voll), { recursive: true });
    writeFileSync(voll, inhalt);
    console.log(`geschrieben ${pfad}`);
  }
}

main(process.argv.slice(2));
