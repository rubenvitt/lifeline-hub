/**
 * Selbsttest des Plugin-Pin-Wächters (`check-plugin-pins.mjs`, LLH-2212) — läuft in Schritt 13
 * des Gates. Der Wächter irrt still in zwei Richtungen: ließe er ein Plugin ohne Commit-Pin
 * durch, käme fremder Code (Hooks!) beim nächsten Sitzungsstart ungeprüft herein; schlüge er auf
 * den gepinnten Stand an, würde er abgeschaltet.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { pruefePluginPins } from "./check-plugin-pins.mjs";

const SHA = "22f0b463e7a5e579904dd6211a520321035526f7";

/** Grüner Stand wie in `.claude/settings.json`: settings-Marktplatz, Plugin per sha gepinnt. */
const gruen = () => ({
  extraKnownMarketplaces: {
    "superpowers-marketplace": {
      source: {
        source: "settings",
        name: "superpowers-marketplace",
        plugins: [
          {
            name: "superpowers",
            source: { source: "github", repo: "obra/superpowers", sha: SHA },
          },
        ],
      },
    },
  },
  enabledPlugins: { "superpowers@superpowers-marketplace": true },
});

const rot = (einstellungen, muster) => {
  const funde = pruefePluginPins(einstellungen);
  assert.ok(funde.length > 0, "erwartet rot, gemessen grün");
  assert.match(funde.join("\n"), muster);
};

test("grün: settings-Marktplatz mit 40-stelligem sha", () => {
  assert.deepEqual(pruefePluginPins(gruen()), []);
});

test("grün: ohne Plugins und Marktplätze", () => {
  assert.deepEqual(pruefePluginPins({ hooks: {} }), []);
});

test("grün: abgeschaltetes Plugin braucht keinen Marktplatz", () => {
  const e = gruen();
  e.enabledPlugins["fremd@nirgends"] = false;
  assert.deepEqual(pruefePluginPins(e), []);
});

test("grün: url- und git-subdir-Quellen mit sha", () => {
  const e = gruen();
  e.extraKnownMarketplaces["superpowers-marketplace"].source.plugins.push(
    { name: "a", source: { source: "url", url: "https://example.org/a.git", sha: SHA } },
    { name: "b", source: { source: "git-subdir", url: "o/r", path: "p", sha: SHA } },
  );
  e.enabledPlugins["a@superpowers-marketplace"] = true;
  e.enabledPlugins["b@superpowers-marketplace"] = true;
  assert.deepEqual(pruefePluginPins(e), []);
});

test("rot: der alte Stand — github-Marktplatz ohne Pin", () => {
  rot(
    {
      extraKnownMarketplaces: {
        "superpowers-marketplace": {
          source: { source: "github", repo: "obra/superpowers-marketplace" },
        },
      },
      enabledPlugins: { "superpowers@superpowers-marketplace": true },
    },
    /superpowers-marketplace.*github/,
  );
});

test("rot: github-Marktplatz auch mit ref, solange er Plugins liefern kann", () => {
  const e = gruen();
  e.extraKnownMarketplaces.anderer = {
    source: { source: "github", repo: "o/m", ref: "v1.0.0" },
  };
  rot(e, /anderer/);
});

test("rot: Plugin-Quelle ohne sha, nur mit ref", () => {
  const e = gruen();
  const q = e.extraKnownMarketplaces["superpowers-marketplace"].source.plugins[0].source;
  delete q.sha;
  q.ref = "v7.0.2";
  rot(e, /superpowers.*sha/);
});

test("rot: verkürzter sha", () => {
  const e = gruen();
  e.extraKnownMarketplaces["superpowers-marketplace"].source.plugins[0].source.sha = SHA.slice(0, 7);
  rot(e, /sha/);
});

test("rot: sha in Großbuchstaben (das Schema verlangt Kleinbuchstaben)", () => {
  const e = gruen();
  e.extraKnownMarketplaces["superpowers-marketplace"].source.plugins[0].source.sha = SHA.toUpperCase();
  rot(e, /sha/);
});

test("rot: Quelle als Zeichenkette (relativer Pfad, kein Pin möglich)", () => {
  const e = gruen();
  e.extraKnownMarketplaces["superpowers-marketplace"].source.plugins[0].source = "./plugins/x";
  rot(e, /superpowers/);
});

test("rot: npm-Quelle hat keinen Commit-Pin", () => {
  const e = gruen();
  e.extraKnownMarketplaces["superpowers-marketplace"].source.plugins[0].source = {
    source: "npm",
    package: "superpowers",
    version: "7.0.2",
  };
  rot(e, /superpowers/);
});

test("rot: ungepinnter Eintrag im settings-Marktplatz, auch wenn nicht aktiviert", () => {
  const e = gruen();
  e.extraKnownMarketplaces["superpowers-marketplace"].source.plugins.push({
    name: "frei",
    source: { source: "github", repo: "o/frei" },
  });
  rot(e, /frei/);
});

test("rot: aktiviertes Plugin aus unbekanntem Marktplatz", () => {
  const e = gruen();
  e.enabledPlugins["x@claude-plugins-official"] = true;
  rot(e, /x@claude-plugins-official/);
});

test("rot: aktiviertes Plugin fehlt im settings-Marktplatz", () => {
  const e = gruen();
  e.enabledPlugins["fehlt@superpowers-marketplace"] = true;
  rot(e, /fehlt@superpowers-marketplace/);
});

test("rot: aktiviert als Liste oder Objekt zählt wie true", () => {
  const e = gruen();
  e.enabledPlugins["y@woanders"] = ["x"];
  rot(e, /y@woanders/);
});

test("rot: Marktplatzname weicht vom Schlüssel ab", () => {
  const e = gruen();
  e.extraKnownMarketplaces["superpowers-marketplace"].source.name = "anders";
  rot(e, /anders/);
});

test("rot: Alias additionalMarketplaces wird genauso geprüft", () => {
  rot(
    {
      additionalMarketplaces: { m: { source: { source: "url", url: "https://x/m.json" } } },
      enabledPlugins: {},
    },
    /m.*url/,
  );
});

test("rot: Plugin-ID ohne @", () => {
  const e = gruen();
  e.enabledPlugins.ohneMarktplatz = true;
  rot(e, /ohneMarktplatz/);
});

test("Aufruf: grün und rot über die Kommandozeile, Meldungen auf stderr", () => {
  const skript = fileURLToPath(new URL("./check-plugin-pins.mjs", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "plugin-pins-"));
  const gut = join(dir, "gut.json");
  const schlecht = join(dir, "schlecht.json");
  writeFileSync(gut, JSON.stringify(gruen()));
  const s = gruen();
  delete s.extraKnownMarketplaces["superpowers-marketplace"].source.plugins[0].source.sha;
  writeFileSync(schlecht, JSON.stringify(s));

  assert.match(execFileSync(process.execPath, [skript, gut], { encoding: "utf8" }), /^OK/);
  assert.throws(
    () => execFileSync(process.execPath, [skript, schlecht], { encoding: "utf8", stdio: "pipe" }),
    (f) => f.status === 1 && /FEHLER/.test(f.stderr) && /ADR-0069/.test(f.stderr),
  );
});

test("das Repo selbst ist grün", () => {
  const datei = fileURLToPath(new URL("../.claude/settings.json", import.meta.url));
  assert.deepEqual(pruefePluginPins(JSON.parse(readFileSync(datei, "utf8"))), []);
});
