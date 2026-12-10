---
name: einarbeitung-leitfaden
description: Use to regenerate the owner's onboarding guide (Einarbeitungs-Leitfaden, artifact 27LkUnfQiaxMK7VwNjEuKC) from the current repo state — mandatory before every beta, otherwise on request after documentation changes. Trigger on „Leitfaden neu erzeugen“, „Einarbeitung aktualisieren“, „Leitfaden auf den neuen Stand bringen“, „vor der Beta den Leitfaden …“, „was hat sich seit dem Leitfaden geändert“ (then only the cheap `--drift` step). Not for changing the guide's content or stage layout by hand.
---

# Einarbeitungs-Leitfaden neu erzeugen (LLH-2318)

Der Leitfaden ist eine HTML-Seite am Artefakt https://claude.ai/artifact/27LkUnfQiaxMK7VwNjEuKC
(Slug `08fbc5bd-d3b2-4d80-9b2a-8cd5a15417b7`, Titel „Lifeline Hub Einarbeitung“). Er liegt im Konto
dieses Projekts und ist aus Projekt-Threads über den MCP-Server `claude-artifacts` erreichbar.
Das frühere Artefakt `SG6XSbfSCXammoXhafW5Gh` gehört einem anderen Konto und wird nicht mehr
gepflegt (LLH-2571, Neuaufbau am 10.12.2026).
Er führt den Besitzer in Etappen durch die Anwendung (bedienen, verstehen, erklären) und stützt
sich auf `docs/anwender/`, `docs/architektur/` und `docs/betrieb/`. Den Inhalt liefern 13
Digests (10 Kapitelbereiche, 3 Architekturteile), die je ein Agent aus der Doku erzeugt.
`bauen.py` fügt sie zu `daten.json` zusammen und prüft sie. Das Erzeugnis gehört nicht ins
Repo, es liegt am Artefakt.

## Wann

- **Vor jeder Beta: Pflicht.** Der Leitfaden muss den Stand beschreiben, der in die Beta geht.
- **Auf Wunsch** nach größeren Doku-Änderungen. Den Anlass zeigt `--drift` (Schritt 2), das
  kostet nichts außer einem git-Aufruf und lässt sich jederzeit fahren.
- **Nie automatisch.** Ein Lauf kostet Agentenläufe.

## Kosten

Ein Agent je betroffenem Digest, immer der ganze Digest (`roter_faden` und `reihenfolge`
beschreiben den Bereich, nicht ein Kapitel). Ein **Vollauf** sind 13 Opus-Agenten. Er ist
nötig, wenn `--drift` alle Bereiche als geändert meldet oder sich die Bereichstabelle in
`docs/anwender/README.md` geändert hat; sonst nur die betroffenen Digests. Kein Workflow-Skript:
das bräuchte Rubens Zustimmung je Lauf. Die Agenten startet der Main-Loop per `Agent`.

## Dateien des Skills

| Datei | Zweck |
|---|---|
| `bauen.py` | Bauen, `--drift`, `--briefe` (Python 3.11+, nur Standardbibliothek) |
| `auftraege.json` | Digest → Kapitel-Slugs bzw. Architektur-Quellen (Globs) und „deckt“ |
| `etappen.json` | Redaktion: Etappen, Lernziele, Kernpfad, `faden2`-Texte |
| `briefe/kapitel.md`, `briefe/architektur.md` | Briefe an die Agenten, Repo-Pfad als `{REPO}` |
| `briefe/architektur-schemas.md` | Schema der drei Architektur-Digests (voller Vertrag mit der Seite) |
| `seite/index.html` | Seitengerüst; alle Zahlen und der Stand kommen aus `daten.json` |

## Ablauf

`<skill>` ist dieser Ordner (`.claude/skills/einarbeitung-leitfaden`), `<arbeit>` ein frischer
Ordner im Scratchpad, `<repo>` eine Repo-Wurzel auf dem Stand, den der Leitfaden beschreiben
soll (**origin/alpha**, nicht der Hauptcheckout auf `main`). Steht die Sitzung nicht schon in
einem Worktree auf origin/alpha, eine Lesekopie anlegen:

```bash
git fetch origin alpha
git clone -q --shared "$(git rev-parse --show-toplevel)" <arbeit>/repo
git -C <arbeit>/repo checkout -q --detach "$(git rev-parse origin/alpha)"
```

### 1. Letzten Stand vom Artefakt holen

Werkzeuge: MCP-Server `claude-artifacts` (bei Bedarf per `ToolSearch` laden), Slug wie oben.

1. `get_artifact` mit dem Slug: liefert die live `version` (für Schritt 6 als `base_version`).
   `list_files` zeigt die veröffentlichten Pfade.
2. `read_file` mit `paths`: `quelle/stand.json`, `quelle/funde.json` (falls gelistet) und die 13
   `quelle/digest/<key>.json` (höchstens 32 Pfade, 4 MiB je Aufruf). Die Dateien kommen als
   Ressourcen; nach `<arbeit>/digest/` bzw. `<arbeit>/quelle/` kopieren.
3. **Sicherung:** Dieselben Dateien liegen nach jedem Lauf auch unter
   `/mnt/project-files/leitfaden/quelle/` (`stand.json`, `digest/*.json`). Ist das Artefakt nicht
   erreichbar, von dort lesen; ein Vollauf ist dann nicht nötig:
   ```bash
   mkdir -p <arbeit>/digest <arbeit>/quelle
   cp /mnt/project-files/leitfaden/quelle/digest/*.json <arbeit>/digest/
   cp /mnt/project-files/leitfaden/quelle/stand.json <arbeit>/quelle/
   ```
   Eine alte `funde.json` nur übernehmen (`<arbeit>/funde.json`), wenn sie gegen den neuen
   Stand nachgeprüft ist; sonst weglassen.

Der erste Lauf mit diesem Skill war der Vollauf vom 01.12.2026 am Stand `1ebd1aca6` (altes
Artefakt). Der Neuaufbau am 10.12.2026 war ein Vollauf am Stand `a83bc83d` (1.0.0-alpha.225);
seitdem führen das Artefakt und die Sicherung `quelle/stand.json`.

### 2. Drift bestimmen (billig, rein lesend)

```bash
python3 -I <skill>/bauen.py --repo <repo> --arbeit <arbeit> --drift
```

Zeigt je Digest die seit seinem Basis-Commit geänderten Quelldateien (`git diff --stat`), neue
und entfernte Kapitel und eine geänderte Bereichstabelle. Die letzte Zeile nennt die neu zu
erzeugenden Digests. `--seit <commit>` setzt eine Basis für alle Digests.

- **Neues Kapitel:** in `auftraege.json` dem passenden Digest zuordnen (Bereichstabelle in
  `docs/anwender/README.md`) und in `etappen.json` einer Etappe. Der Digest gilt als betroffen.
- **Entferntes Kapitel:** aus beiden Dateien streichen.
- Nichts betroffen: hier aufhören.

### 3. Digests erzeugen

```bash
python3 -I <skill>/bauen.py --repo <repo> --arbeit <arbeit> --briefe
```

Schreibt die Briefe mit eingesetztem Repo-Pfad nach `<arbeit>/briefe/`. Dann je betroffenem
Digest einen Agenten: `Agent`-Werkzeug, `model: "opus"`, im Hintergrund, **alle in einer
Nachricht**, damit sie parallel laufen. Kapitel-Slugs, Quellen und „deckt“ stehen in
`auftraege.json`, `<commit>` ist `git -C <repo> rev-parse --short HEAD`. Prompt wörtlich:

Kapitel-Digest:

> Lies zuerst den Brief `<arbeit>/briefe/kapitel.md` vollständig und halte dich exakt daran
> (Schema, Sorgfalt, Sprache, Rückmeldung). Dein Auftrag: Bereich `<key>`. Kapitel (genau diese,
> die Reihenfolge legst du fest): <slugs>. Repo-Lesekopie (Stand <commit>): <repo>.
> Ausgabedatei: `<arbeit>/digest/<key>.json`. Schreibe nur diese Datei. Nichts in einem echten
> Repo, nichts in Zunder.

Architektur-Digest:

> Lies zuerst den Brief `<arbeit>/briefe/architektur.md` vollständig und halte dich exakt daran
> (Schema, Sorgfalt, Sprache, Rückmeldung). Dein Auftrag: Bereich `<key>`. Deckt: <deckt>.
> Quellen (vollständig lesen): <quellen>. Schema: `<arbeit>/briefe/architektur-schemas.md`
> (exakt diese Schlüssel, Feldnamen, Typen, Wertebereiche). Felder `anwenderkapitel` nur Slugs
> aus docs/anwender/kapitel/. Repo-Lesekopie (Stand <commit>): <repo>. Ausgabedatei:
> `<arbeit>/digest/<key>.json`. Schreibe nur diese Datei. Nichts in einem echten Repo, nichts
> in Zunder.

Auf alle Rückmeldungen warten. Jede nennt in wenigen Zeilen das Überraschendste; das sammeln
für Schritt 5.

### 4. Bauen

```bash
python3 -I <skill>/bauen.py --repo <repo> --arbeit <arbeit> --erneuert <key1,key2|alle>
```

`--erneuert` nennt die Digests aus Schritt 3; sie bekommen in `quelle/stand.json` den aktuellen
Commit, die übrigen behalten ihren. Ergebnis in `<arbeit>/seite/`: `index.html`, `daten.json`,
`bilder/`, `quelle/` (Digests, `stand.json`, ggf. `funde.json`).

- **FEHLER** (Exit 1; `daten.json` und `quelle/` werden nicht geschrieben, `seite/bilder/` ist
  dann schon neu befüllt): Kapitel ohne Digest, Kapitel in keiner Etappe,
  fehlende Pflichtschlüssel (Kapitel-Digest: 6, Architektur: 20), Digest ohne Basis-Commit.
  Beheben und neu bauen. Ein Kapitel in keiner Etappe wird in `etappen.json` eingeordnet; ein
  fehlender Schlüssel heißt, den Agenten mit dem Schema nachbessern zu lassen.
- **WARNUNG:** unbekannte Slugs, entfernte Verbindungen, fehlende Bilder, unbekannte
  Ablauf-/Konzeptnummern in `etappen.json`. Jede klären: Nummern in `etappen.json` anpassen,
  wenn die Doku umnummeriert hat; sonst den Digest nachbessern.

Ansehen vor dem Veröffentlichen: `python3 -m http.server <port> -d <arbeit>/seite` im
Hintergrund, Seite im Browser öffnen (Stand, Etappenzahl, Bilder, Konsole), Server per eigener
PID beenden (kein `pkill -f`).

### 5. Funde

Die Seite zeigt die `auffaelligkeiten` aller Digests unter „Auffälligkeiten“. Sie sichten und
mit Ruben klären, was daraus Aufgaben werden (Skill `zunder-task-anlegen`). Eine geprüfte Liste
gegen die Architektur- und Betriebsdoku gibt es nur mit eigenem Prüfauftrag; ihr Ergebnis kommt
als `<arbeit>/funde.json` (Liste von `{"wo": str, "was": str, "geprueft": bool}`) dazu, danach
Schritt 4 wiederholen. Ohne Datei bleibt `doku_funde` leer, und die Seite blendet den Abschnitt aus.

### 6. Veröffentlichen, immer auf dieselbe URL

Fortschritt (Haken) und Notizen liegen in der `db` des Artefakts. Eine neue URL beginnt leer.
Deshalb `publish_files` (MCP-Server `claude-artifacts`) mit:

- `slug`: `08fbc5bd-d3b2-4d80-9b2a-8cd5a15417b7`, `base_version`: Version aus Schritt 1
- `files`: jede Datei unter `<arbeit>/seite` als `{"as": <Pfad relativ>, "path": <absoluter Pfad>}`
  (`cd <arbeit>/seite && find . -type f | sort`): `index.html`, `daten.json`, `bilder/*.png`,
  `quelle/digest/*.json`, `quelle/stand.json`, ggf. `quelle/funde.json`. Der Client nimmt nur
  Dateien im Arbeitsordner der Sitzung: die Seite vorher dorthin kopieren.
- `title`, `icon` weglassen: sie bleiben erhalten. Die `db`-Deklaration (nur `admin` liest und
  schreibt) bleibt ebenfalls; nicht neu deklarieren.
- Bilder, die das Artefakt noch führt (`list_files`), die aber nicht mehr in `seite/bilder/`
  liegen, unter `remove` nennen; sonst bleiben sie liegen.
- Danach `quelle/` nach `/mnt/project-files/leitfaden/quelle/` kopieren (Sicherung, siehe Schritt 1).

Grenzen: ~160 Dateien, ~16 MB, unter den Limits eines `publish_files` (256 Dateien, 64 MiB).
Ein **neues** Artefakt (nur wenn das alte verloren ist) braucht danach `declare_capabilities` mit
`{"db": {"rules": [{"path": "", "read": "admin", "write": "admin"}]}}`.

## Haken nach einem neuen Lauf

Jeder abhakbare Punkt trägt eine Prüfsumme über seinen Inhalt (`seite/index.html`, `hid`). **Ändert
ein neuer Digest einen Punkt, beginnt sein Haken leer**; ein unveränderter Punkt behält ihn, auch
wenn er die Position wechselt. Das gilt für Übungen (`u-<slug>-…`), die Fragen eines Kapitels
(`f-<slug>-…`), Abläufe, Konzepte, Betriebsdokumente, Risiken und Schritte des Erstbetriebs.
Auffälligkeiten werden über Slug und Wortlaut erkannt. Nur „Kapitel gelesen“ (`g-<slug>`) hängt
am Slug allein. Ein Agent formuliert beim Neuerzeugen fast jeden Punkt um: Nach einem Vollauf
sind praktisch alle Haken außer „gelesen“ leer. In der Rückmeldung an Ruben sagen.

## Schnittstelle zum Schulungsprojekt

`rubenvitt/lifeline-hub-schulung` liest `daten.json` und `bilder/` vom Artefakt; das Schema von
`daten.json` ist der Vertrag. `kapitel` ist ein Objekt Slug → Kapitel, keine Liste; die
Etappenfolge steht in `etappen[].slugs`. Die Decks lesen je Kapitel `kern`, `uebungen`,
`schulung`, `fragen` und `bild` (`{alt}` oder `null`, Datei unter
`bilder/<slug>.png` und `bilder/<slug>.dunkel.png`) und tragen `stand.commit`. Ändert sich ein
Feld davon, das Schulungsprojekt mitziehen. Ein neuer Leitfaden-Stand ist der Anlass, die Decks
gegen ihn zu prüfen; in der Rückmeldung an Ruben den neuen `stand.commit` nennen.

## Rückmeldung an Ruben

Stand (Version, Commit, Datum), erneuerte Digests, Warnungen und wie sie geklärt sind, Zahl der
Auffälligkeiten und das Wichtigste aus den Agenten-Rückmeldungen, Link zum Artefakt.
