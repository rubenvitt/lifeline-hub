---
id: ADR-0069
titel: Superpowers trägt den Änderungszyklus, OpenSpec ist eingefrorenes Archiv
status: akzeptiert
datum: 2026-11-18
ersetzt: ADR-0013
gilt_fuer:
  - openspec/**
  - docs/superpowers/**
  - .claude/settings.json
  - scripts/check-openspec-eingefroren.sh
  - scripts/check-plugin-pins.mjs
herleitung:
  - docs/superpowers/specs/2026-11-18-superpowers-statt-openspec-design.md
---

# ADR-0069: Superpowers trägt den Änderungszyklus, OpenSpec ist eingefrorenes Archiv

## Regeln

- MUST: Eine Änderung auf der Route `entwurf` entsteht als Design-Doc unter
  `docs/superpowers/specs/` und Plan unter `docs/superpowers/plans/`, mit Freigabe-Halt nach dem
  Design-Doc; Ablauf: Wurzel-`AGENTS.md`, „Planung und Ausführung — Superpowers“.
- MUST NOT: keine neue Change unter `openspec/changes/` und kein OpenSpec-Werkzeug
  (`openspec/config.yaml`, `/opsx`-Befehle, `openspec-*`-Skills); Wächter: Schritt 13 von
  `scripts/check-all.sh`.
- SHOULD NOT: Archiv und Fähigkeits-Specs unter `openspec/` ändern; sie bleiben lesbar.
- MUST: Superpowers ist als Plugin in `.claude/settings.json` eingetragen; seine Skills werden
  nicht ins Repo kopiert.
- MUST: Neue verbindliche Regeln stehen in der Bereichs-`AGENTS.md` oder einer ADR, die
  Begründung im Design-Doc.
- MUST: Eine Entscheidung (E1) zieht eine ADR mit, die auf ihr Design-Doc verweist; Pflicht und
  Form: `docs/architektur/AGENTS.md`, „Mitänderungsregel“ und „Entscheidungen (ADRs)“.

## Prüfung

```sh
test ! -e openspec/config.yaml
test -x scripts/check-openspec-eingefroren.sh
verlange 'check-openspec-eingefroren\.sh' scripts/check-all.sh
verlange '"superpowers@superpowers-marketplace": true' .claude/settings.json
verlange 'check-plugin-pins\.mjs' scripts/check-all.sh
verlange '"sha": "[0-9a-f]{40}"' .claude/settings.json
verbiete '/opsx:' '**/AGENTS.md' '.claude/**'
```

## Kontext

Seit ADR-0013 führte OpenSpec den Änderungszyklus und Superpowers nur die Arbeitsdisziplin.
Ruben entschied am 18.11.2026, OpenSpec abzulösen und wieder allein mit Superpowers zu planen,
die Arbeit mit Zunder aber zu behalten (Zunder LLH-1967). Das OpenSpec-Archiv bleibt, weil Code, ADRs
und unveränderliche Migrationen auf seine Herleitungen verweisen.

## Konsequenzen

Entwürfe und Pläne liegen wieder unter `docs/superpowers/`, ohne Archivschritt vor dem PR. Die
Fähigkeits-Specs unter `openspec/specs/` werden nicht mehr fortgeschrieben und können veralten;
was gilt, steht in `AGENTS.md`-Dateien und ADRs. Die Zunder-Skills führen durch `superpowers:*`.

## Nachtrag 02.12.2026 (LLH-2212)

- MUST: Superpowers ist per Commit gepinnt: `.claude/settings.json` trägt den Marktplatz
  `superpowers-marketplace` als Quelle vom Typ `settings`, sein Eintrag `superpowers` zeigt auf
  `obra/superpowers` mit vollem 40-stelligem `sha` (Stand: v7.0.2). Die Plugin-ID bleibt; jedes
  weitere Plugin kommt genauso. Wächter: `scripts/check-plugin-pins.mjs`, Schritt 13.
- MUST: Hebung wie eine Abhängigkeit: Diff des Plugins vom alten zum neuen `sha` lesen, besonders
  `hooks/` (läuft in jeder Sitzung), Karenz 14 Tage ab dem Commit, im Montags-Sammel-PR.

Ein Pin nur des Marktplatzes wirkte nicht: dessen Eintrag zeigt ohne `ref` aufs Plugin-Repo.
