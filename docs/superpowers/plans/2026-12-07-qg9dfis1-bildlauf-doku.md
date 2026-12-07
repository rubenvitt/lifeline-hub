# Übungslagen 4/4: Bildlauf, Kapitel und Leitfaden-Brief — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Bilder-Specs nutzen die erweiterten Übungslagen, die Bilder zeigen den Stand nach Teil 1–3, und Kapitel `demo-daten`, `abloesung` und der Leitfaden-Brief beschreiben, was die Lagen tragen.

**Architecture:** Reine Doku- und Bildlauf-Arbeit: keine Produktänderung. Jede brechende Bilder-Spec wird auf „Lage nutzen, Fehlendes nach Namen ergänzen“ umgebaut; danach fährt der ganze Bildlauf, pixelgleiche Bilder werden verworfen. Kapitel und Brief werden gegen `src/demo/` belegt.

**Tech Stack:** Playwright-Bildlauf (`frontend/playwright.doku.config.ts`, `e2e/doku-bilder/`), GFM-Kapitel unter `docs/anwender/kapitel/`, Hilfe-Wächter (Vitest `frontend/src/hilfe/`).

**Spec:** `docs/superpowers/specs/2026-12-05-qg9dfis1-uebungslagen-erweitern-design.md`, Abschnitt „Bildlauf und Doku“, dazu „Was die Lagen zusätzlich tragen“, „Übungskonten“, „Bewusste Ausnahmen“. Zunder: LLH-2499 (`f8p4292b410276cdedonj0q3`).

## Global Constraints

- Regel (Spec): „Bilder-Specs nutzen die Daten der Lage, wo das Bild sie zeigen soll, füllen nur Fehlendes über die API und bauen nie auf eine leere Liste oder eine feste Gesamtzahl. Erweitert wird die Lage für Anwender, nicht für ein Bild.“
- Der Bildlauf importiert Starkregen **ohne** Übungskonten; `benutzer`, `rechte-im-einsatz`, `chat` bleiben in ihren Specs unverändert.
- Kapitelform nach `docs/anwender/AGENTS.md`: vier `##`, Kopf mit genau vier Schlüsseln, unpersönlich, kein Du/Sie, jede Aussage am Code belegt und unter `quellen:`, höchstens ein Bild je Ablauf, Alt-Text sagt, was zu sehen ist.
- Bilder nur per Skript (`pnpm doku:bilder`), PNG ≤ 300 KB, hell und dunkel.
- Keine Produktänderung, keine Release-Notiz (reine Doku).

## Review Focus

1. Ein Alt-Text oder Kapitelsatz nennt eine Zahl oder einen Namen, den das neue Bild nicht mehr zeigt (etwa „drei Zeitfenster“, „Hoppel“) — jede geänderte Bildaussage gegen ihren Alt-Text lesen.
2. Eine Spec ergänzt per Name, aber ein zweiter Test im selben Lauf legt denselben Datensatz noch einmal an (409) — jeder Füll-Helfer ist idempotent je Name.
3. Eine Spec liest Demo-Datensätze über einen Namen, den das Drehbuch nicht trägt — Namen aus `src/demo/szenario.rs` übernehmen, nicht raten.
4. Kapitel `demo-daten` verspricht etwas für die Übungskonten, das der Code nicht tut (z. B. Löschen statt Deaktivieren, Konten am ELW).
5. Ein Bild zeigt eine Uhrzeit, die der Text als feste Zeit nennt — Kapiteltexte nennen relative Zeiten.

---

### Task 1: Regel „Daten:“ in `docs/anwender/AGENTS.md`

**Files:** Modify `docs/anwender/AGENTS.md` (Abschnitt „Bilder“, Punkt „Daten:“).

- [ ] **Step 1:** Liste dessen, was die Lagen tragen, um Nachforderungen, Verpflegung (Stelle, Zeitfenster, Ausgabe), Tiere, Schäden, Einheit ohne Fahrzeug, Ablösung (laufende Schichten, vollzogene Ablösung), Einsatzort (Starkregen) sowie Reihe „Sanitätsdienst“, Schichtplan, Handstatus (Stadtfest) ergänzen; den Satz „das Demo-Szenario wird dafür nicht erweitert“ durch die Regel aus den Global Constraints ersetzen; Satz „Der Bildlauf importiert ohne Übungskonten“.
- [ ] **Step 2:** Commit `docs(anwender): Bilder-Specs nutzen die Übungslage, füllen nur Fehlendes (LLH-2316)`.

### Task 2: Brechende Bilder-Specs umbauen

**Files:** Modify `frontend/e2e/doku-bilder/{tiere,schaeden,nachforderung,verpflegung,geraet-verpflegung,abloesung,bereitstellungsraeume,einsatzdaten}.bilder.ts` (und `drucken-export`, falls der Fehler an den Lagedaten liegt).

Für jede Spec gleich:
- [ ] **Step 1 (RED):** Der Lauf `node_modules/.bin/playwright test -c playwright.doku.config.ts e2e/doku-bilder/<k>.bilder.ts` ist rot (gesehen am 07.12.: Ursache je Spec im Ledger).
- [ ] **Step 2:** Füll-Helfer auf „je Name prüfen, nur Fehlendes anlegen“ umbauen; wo die Lage passt (Tiere, Schäden, Feldküche und laufendes Zeitfenster, Nachforderungen, Ablösungsschichten, Einsatzort), deren Datensätze zeigen; feste Kartenzahlen durch Inhaltsanker ersetzen; Kopfkommentar „Daten:“ nachziehen.
- [ ] **Step 3 (GREEN):** derselbe Lauf grün; die neuen Bilder ansehen (Read) und gegen Alt-Text und Kapiteltext prüfen; passt der Text nicht mehr, Kapitel im selben Commit nachziehen.
- [ ] **Step 4:** Commit je Spec-Gruppe `docs(anwender): Bilder <kapitel> auf den erweiterten Übungslagen`.

Ebenso, ohne RED: `geraet-einheit`, `geraete-koppeln`, `ueberblick`, `lagebild` (laut Spec betroffen, laufen grün) — feste Gesamtzahlen und veraltete Daten-Kommentare suchen und ersetzen.

### Task 3: Ganzer Bildlauf und Bildpflege

- [ ] **Step 1:** Alle 67 Kapitel in Teilen fahren (je Kapitel eigener Lauf), alle grün.
- [ ] **Step 2:** Pixelgleiche PNGs zurücksetzen (`git checkout`); verbleibende Änderungen stichprobenartig ansehen, Alt-Texte der Kapitel gegen die Bilder mit geänderten Inhalten prüfen.
- [ ] **Step 3:** Wächter: `pnpm vitest run src/hilfe` (Bildgröße, Bildpaare, Kapitelform) grün. Commit `docs(anwender): Bilder auf dem Stand der erweiterten Übungslagen`.

### Task 4: Kapitel `demo-daten`

**Files:** Modify `docs/anwender/kapitel/demo-daten.md`, ggf. `frontend/e2e/doku-bilder/demo-daten.bilder.ts`.

- [ ] **Step 1:** Überblick: was jede Lage trägt, vollständig je Modul, belegt an `src/demo/szenario.rs` und `szenario_stadtfest.rs`.
- [ ] **Step 2:** Abläufe: Häkchen „Übungskonten anlegen“ beim Import/Neu-Import, Dialog mit Einmalpasswörtern (Beschriftungen aus `DemoDatenPage.tsx`, `UebungskontenDialog.tsx`); höchstens ein Bild je Ablauf.
- [ ] **Step 3:** Hintergrund: Übungskonten (zwei je Lage, Rollen, Funktion S2, Einmalpasswort mit Änderungszwang, nur bei Passwort-Anmeldung, Entfernen deaktiviert und Wiederaufnahme, 409 bei fremdem Konto gleichen Namens, nicht an gekoppelte Instanzen); Zeitregel (erster Takt nichts, 30 min kein Alarm); was bewusst fehlt (Pegel, Chat, Dokumente, Informationstelefon) und warum; „wird nicht archiviert“ (`src/einsatz/archiv.rs`), „wird nicht gespiegelt“ (`src/instanz/spiegel/art.rs`); den abgerissenen Listenpunkt „Beim Stadtfest: die Patientenkontakte …“ in die Liste holen; „Keine Benutzerkonten“ und „kein Alarm“ ersetzen.
- [ ] **Step 4:** `quellen:` ergänzen; `pnpm vitest run src/hilfe` grün; Bilder `--grep demo-daten` neu. Commit `docs(anwender): Kapitel Demo-Daten mit allem, was die Lagen tragen (LLH-2262, LLH-2316)`.

### Task 5: Kapitel `abloesung`

- [ ] **Step 1:** Öffnungsregel (Satz steht seit Teil 3) gegen den Code prüfen; übrige Stellen, die „die Demo-Daten tragen keine Schichten“ o. ä. voraussetzen, und Alt-Texte gegen die neuen Bilder prüfen. Commit, falls etwas zu ändern ist.

### Task 6: Leitfaden-Brief

**Files:** Modify `.claude/skills/einarbeitung-leitfaden/briefe/kapitel.md`, Abschnitt „Übungsdaten, auf die sich die Übungen stützen“.

- [ ] **Step 1:** Inhalt beider Lagen wie in Task 4; Übungskonten (Häkchen beim Import, „Übung Führung“ mit S2, „Übung Mitarbeit“); Regel „nenne als ersten Schritt, was die Lage vermutlich nicht hat“ mit aktuellen Beispielen (Lage hat jetzt zweites Konto nur mit Häkchen; Pegel, Chat, Dokumente, Informationstelefon fehlen). Commit `docs(leitfaden): Brief kennt die erweiterten Übungslagen`.

### Task 7: Prüfen und PR

- [ ] `check-all --nur schnell`, `pnpm vitest run src/hilfe`, `oxlint`/`tsc` über `e2e/` (Teil von `--nur schnell`/Typ-Drift), frischer Reviewer über den Branch, PR gegen `alpha`.
