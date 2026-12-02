# 9. Architekturentscheidungen

Stand: 11.11.2026.

Die tragenden Entscheidungen stehen als ADRs unter [`entscheidungen/`](entscheidungen/), eine
Datei je Entscheidung, geschrieben für Agenten, die sie vor einer Änderung lesen. Form und
Pflege regelt [`AGENTS.md`](AGENTS.md), Abschnitt „Entscheidungen (ADRs)“; die Vorlage ist
[`entscheidungen/VORLAGE.md`](entscheidungen/VORLAGE.md).

- **Aufbau:** Kopf mit `gilt_fuer` (Git-Pfadmuster), Regeln als MUST, MUST NOT oder SHOULD, ein
  Prüfblock, dann Kontext und Konsequenzen in wenigen Sätzen. Die lange Begründung steht in der
  `herleitung` (Archiv-`design.md`, Superpowers-Spec, Review).
- **Prüfung:** `scripts/check-architektur.sh` führt den Prüfblock jeder akzeptierten ADR aus; ein
  Fehlschlag heißt, der Code trägt die Entscheidung nicht mehr.
- **Unveränderlich:** Eine akzeptierte ADR ändert Regeln und Kontext nicht mehr. Eine Abkehr ist
  eine neue ADR mit `ersetzt`, die alte bekommt `status: ersetzt`.
- **Vor einer Änderung:** `scripts/adr-fuer.sh <pfad>…` nennt die ADRs, deren `gilt_fuer` die
  Datei trifft, samt ihren Regeln.

Die ADRs 0001 bis 0013 sind am 23.10.2026 nachträglich erfasst. Ihr `datum` ist der Tag der
ursprünglichen Entscheidung laut Herleitung, nicht der Tag der Niederschrift.

## 9.1 Verzeichnis der ADRs

Das Verzeichnis ist der Ordner [`entscheidungen/`](entscheidungen/): eine Datei je ADR, der
Dateiname trägt Nummer und Kurztitel. Eine Tabelle steht hier bewusst nicht (LLH-1660): Jede
neue Zeile kollidierte mit jedem anderen offenen Pull Request, der auch eine ADR anlegt.

- **Im Terminal:** `scripts/adr-fuer.sh --alle` gibt je ADR Kennung, Status, Datum und Titel aus.
- **Auf der Website:** die Seite `/architektur/` listet die ADRs aus denselben Dateien
  (`website/src/pages/architektur/index.astro`).
- **Nummern:** Eine neue ADR nimmt eine Nummer, die auf dem Ziel-Branch frei ist. Geprüft wird
  das je Pull Request über den Pflicht-Check `ADR-Nummern` (`scripts/check-adr-nummern.sh`,
  [`AGENTS.md`](AGENTS.md), Abschnitt „Entscheidungen (ADRs)“); ihn setzt die Prüf-App aus
  `pflichtnummern.yml`, damit kein PR ihn selbst setzen kann
  ([ADR-0131](entscheidungen/ADR-0131-die-pflichtnummern-setzt-nur-die-pruef-app-aus-einem-lauf-mit-code-vom-ziel-branch.md)).

## 9.2 Weitere Entscheidungen ohne eigene ADR

Diese Entscheidungen sind in Archiv-Designs hergeleitet und in einer `AGENTS.md` oder einer
Fähigkeits-Spec als Regel verankert. Sie bekommen eine ADR, sobald jemand von ihnen abweichen
will.

| Design | Entscheidung |
| --- | --- |
| [`lfh-658-migrationsnummern-vor-dem-merge`](../../openspec/changes/archive/2026-09-29-lfh-658-migrationsnummern-vor-dem-merge/design.md) | Migrationen behalten die fortlaufende Nummer; Kollisionen fängt ein Check gegen `alpha` vor dem Merge, weil sqlx eine kleinere fehlende Version still nachspielt. |
| [`lfh-1014-migrationsnummern-autofix`](../../openspec/changes/archive/2026-10-03-lfh-1014-migrationsnummern-autofix/design.md) | Ein reiner Nummernkonflikt wird per Bot-Commit auf dem PR-Branch umgelegt, nie auf `alpha`; seit LLH-2210 nur aus dem Kanal-Lauf, nicht aus dem PR-Lauf. |
| [`lfh-387-auth-zustand-tabuebergreifend`](../../openspec/changes/archive/2026-09-29-lfh-387-auth-zustand-tabuebergreifend/design.md) | Jede Schreibanfrage trägt den Benutzer, den der Tab zeigt; gehört die Sitzung inzwischen jemand anderem, antwortet der Server 412. |
| [`lfh-1312-bezeichner-sprache`](../../openspec/changes/archive/2026-10-11-lfh-1312-bezeichner-sprache/design.md) | Fachbegriffe deutsch, Technik englisch; Wire-Werte, Tabellen und Routen bleiben, wie sie sind. |
| [`lfh-23-retention-rest`](../../openspec/changes/archive/2026-09-29-lfh-23-retention-rest/design.md) | Aufbewahrung: Frist, Soft-Delete, 30 Tage Karenz, dann irreversible Schwärzung; der Org-Admin liest das pseudonyme Skelett und kann in der Karenz wiederherstellen. |
| [`lfh-749-fristen-je-datenkategorie`](../../openspec/changes/archive/2026-10-02-lfh-749-fristen-je-datenkategorie/design.md) | Aufbewahrungsfristen gelten je Datenkategorie statt einer Frist je Einsatz. |
| [`lfh-725-schwaerzung-physisch-ueberschreiben`](../../openspec/changes/archive/2026-10-01-lfh-725-schwaerzung-physisch-ueberschreiben/design.md) | Der Produktions-Pool läuft mit `secure_delete = ON`, damit geschwärzte Bytes nicht in Freelist und WAL überleben. |
| [`lfh-996-schwaerzung-clients-raeumen`](../../openspec/changes/archive/2026-10-05-lfh-996-schwaerzung-clients-raeumen/design.md) | Nach einer Schwärzung meldet der Purge-Lauf `einsatz` und `einsatzliste` an offene Clients, damit sie geschwärzte Werte nicht weiter zeigen. |
| [`lfh-767-geraet-raeumung-abmelden`](../../openspec/changes/archive/2026-10-02-lfh-767-geraet-raeumung-abmelden/design.md) | Beim Abmelden räumt das Gerät alle personenbezogenen Daten, nicht nur das Lagebild. |
| [`lfh-942-browserspeicher-abgesichert`](../../openspec/changes/archive/2026-10-06-lfh-942-browserspeicher-abgesichert/design.md) | Jeder Zugriff auf Browserspeicher ist abgesichert; ohne `localStorage` startet die App trotzdem. |
| [`lfh-937-eingabegrenzen`](../../openspec/changes/archive/2026-10-06-lfh-937-eingabegrenzen/design.md) | Freitexte und Listen von außen haben feste Grenzen (`*_MAX`), geprüft, bevor eine Abfrage läuft; darüber antwortet der Server 400. |
| [`lfh-669-modulfreigabe-vom-server`](../../openspec/changes/archive/2026-10-01-lfh-669-modulfreigabe-vom-server/design.md) | Ob ein Modul frei ist, rechnet nur der Server und liefert das Ergebnis an den Client. |
| [`lfh-612-serverseitige-zaehler`](../../openspec/changes/archive/2026-09-29-lfh-612-serverseitige-zaehler/design.md) | Zahlen im ETB-Kopf und an den Modulen liefert der Server, nur für Module, die der Benutzer sehen darf. |
| [`lfh-922-live-neuladeflut`](../../openspec/changes/archive/2026-10-06-lfh-922-live-neuladeflut/design.md) | Live-Ereignisse lösen gebündelte Neuabrufe aus, verdeckte Tabs rufen erst beim Zurückwechseln ab, und nach einem Wiederaufbau ersetzt der Replay über `Last-Event-ID` den Vollabgleich. |
| [`lfh-931-listen-gezielt-nachladen`](../../openspec/changes/archive/2026-10-06-lfh-931-listen-gezielt-nachladen/design.md) | Lagebericht- und Befehlslisten liefern nur Kopfdaten (die Pressemitteilungen sind mit ADR-0015 entfallen); ändert sich nur ein Abschnittstext, laden andere Tabs nur das Detail. |
| [`lfh-892-funktionsansichten-geraete`](../../openspec/changes/archive/2026-10-05-lfh-892-funktionsansichten-geraete/design.md) | Ausgegebene Geräte melden sich über eine Kopplung an, gebunden an eine Stelle und eine Funktionsansicht statt an eine Person. |
| [`kcjecn9e-benachrichtigungskonzept`](../../openspec/changes/archive/2026-10-15-kcjecn9e-benachrichtigungskonzept/design.md) | Ein Gesamtkonzept legt fest, welches Ereignis wen wie laut erreicht. |
| [`lfh-690-demo-daten-laufzeit-import`](../../openspec/changes/archive/2026-09-29-lfh-690-demo-daten-laufzeit-import/design.md) | Demo-Daten spielt ein System-Admin im laufenden Betrieb ein, freigeschaltet über `--demo-daten`, im selben Binary. |
| [`lfh-1053-schreibweisen-waechter`](../../openspec/changes/archive/2026-10-05-lfh-1053-schreibweisen-waechter/design.md) | Ein Wächter verbietet Dateinamen, die sich nur in der Groß- und Kleinschreibung unterscheiden. |
| [`uzfj5f43-design-system-aus-code`](../../openspec/changes/archive/2026-10-19-uzfj5f43-design-system-aus-code/design.md) | Das Design System wird aus dem Code erzeugt und versioniert unter `docs/design/design-system/` abgelegt; ein Wächter macht Drift rot. |
| [`a36p545r-nummer-beim-fuehrungswechsel`](../../openspec/changes/archive/2026-11-12-a36p545r-nummer-beim-fuehrungswechsel/design.md) | Wird ein Spiegel zum eigenen Einsatz und ist seine Einsatznummer dort schon vergeben, bekommt er eine neue (über allen Einsätzen des Jahres, auch Spiegeln), statt den Wechsel scheitern zu lassen; das ETB hält sie fest, und ein Führungswechsel meldet Kopf und Vollabgleich. |

Ohne datierbare Herleitung im Repo und deshalb ohne ADR: die Regelablage je Bereich in
`AGENTS.md`-Dateien (LFH-556, Wurzel-[`AGENTS.md`](../../AGENTS.md), „Wo die Regeln stehen“) und
das Sammel-Gate `scripts/check-all.sh` als einzige Wahrheit der CI (LFH-235/F17, ebenda,
„Qualitäts-Gates“).
