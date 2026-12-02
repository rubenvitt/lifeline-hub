#!/usr/bin/env node
/**
 * Plugin-Pin-Wächter (LLH-2212, ADR-0069): jedes Plugin, das `.claude/settings.json` aktiviert,
 * kommt von einem festen Commit.
 *
 * Ein Plugin bringt Code mit, der in jeder Sitzung läuft (Superpowers etwa `hooks/hooks.json`).
 * Ohne Pin zöge Claude Code beim Sitzungsstart den jeweils neuesten Stand. Ein Pin nur des
 * Marktplatzes reicht nicht, weil dessen Eintrag selbst wieder ungepinnt aufs Plugin-Repo zeigen
 * kann. Deshalb gilt:
 * - jeder Marktplatz in `extraKnownMarketplaces` (und im Alias `additionalMarketplaces`) ist
 *   vom Typ `settings`, sein `name` gleich dem Schlüssel, und jeder seiner Plugin-Einträge hat
 *   eine Quelle mit vollem 40-stelligem `sha` in Kleinbuchstaben (Form des Settings-Schemas);
 * - jedes aktivierte Plugin (`enabledPlugins`, alles außer `false`) steht als `<name>@<marktplatz>`
 *   in einem solchen Marktplatz.
 * Wie ein Pin gehoben wird: ADR-0069, Nachtrag vom 02.12.2026.
 *
 *   node scripts/check-plugin-pins.mjs [<settings.json>]   (Standard: .claude/settings.json)
 *
 * Selbsttest: `check-plugin-pins.test.mjs`, beide in Schritt 13 von `scripts/check-all.sh`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const MIT_SHA = new Set(["github", "url", "git-subdir"]);

/** Liefert die Funde als Liste lesbarer Zeilen; leer heißt grün. */
export function pruefePluginPins(einstellungen) {
  const funde = [];
  const marktplaetze = new Map();

  for (const schluessel of ["extraKnownMarketplaces", "additionalMarketplaces"]) {
    for (const [name, eintrag] of Object.entries(einstellungen?.[schluessel] ?? {})) {
      const quelle = eintrag?.source;
      const art = quelle?.source ?? "<ohne source>";
      if (art !== "settings") {
        funde.push(
          `${schluessel}.${name}: Quelle '${art}' ist kein Pin — Plugins nur über einen Marktplatz vom Typ 'settings' mit sha je Plugin.`,
        );
        continue;
      }
      if (quelle.name !== name) {
        funde.push(`${schluessel}.${name}: name '${quelle.name}' muss gleich dem Schlüssel sein.`);
      }
      const plugins = new Map();
      for (const plugin of Array.isArray(quelle.plugins) ? quelle.plugins : []) {
        const p = plugin?.source;
        const ort = `${schluessel}.${name}: Plugin '${plugin?.name}'`;
        if (typeof p !== "object" || p === null) {
          funde.push(`${ort} hat keine Quelle mit sha (Zeichenkette '${p}').`);
        } else if (!MIT_SHA.has(p.source)) {
          funde.push(`${ort}: Quelle '${p.source}' kennt keinen Commit-Pin; github, url oder git-subdir mit sha nehmen.`);
        } else if (typeof p.sha !== "string" || !SHA.test(p.sha)) {
          funde.push(`${ort}: sha fehlt oder ist kein voller 40-stelliger Commit in Kleinbuchstaben ('${p.sha ?? ""}').`);
        }
        plugins.set(plugin?.name, plugin);
      }
      marktplaetze.set(name, plugins);
    }
  }

  for (const [id, wert] of Object.entries(einstellungen?.enabledPlugins ?? {})) {
    if (wert === false) continue;
    const at = id.lastIndexOf("@");
    if (at <= 0) {
      funde.push(`enabledPlugins.${id}: keine ID der Form <plugin>@<marktplatz>.`);
      continue;
    }
    const plugin = id.slice(0, at);
    const markt = id.slice(at + 1);
    if (!marktplaetze.has(markt)) {
      funde.push(`enabledPlugins.${id}: Marktplatz '${markt}' ist hier nicht als 'settings'-Marktplatz mit Pin eingetragen.`);
    } else if (!marktplaetze.get(markt).has(plugin)) {
      funde.push(`enabledPlugins.${id}: Marktplatz '${markt}' führt kein Plugin '${plugin}'.`);
    }
  }
  return funde;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const datei =
    process.argv[2] ?? fileURLToPath(new URL("../.claude/settings.json", import.meta.url));
  const funde = pruefePluginPins(JSON.parse(readFileSync(datei, "utf8")));
  if (funde.length > 0) {
    console.error(`FEHLER: ${datei}: Plugin ohne Commit-Pin:`);
    for (const f of funde) console.error(`         ${f}`);
    console.error("       Hebung und Form: ADR-0069, Nachtrag 02.12.2026 (LLH-2212).");
    process.exit(1);
  }
  console.log("OK: jedes aktivierte Plugin ist per sha gepinnt.");
}
