# Schemas der drei Architektur-Digests

Abgeleitet aus den Digests vom 29.11.2026 (Stand `8c47ae61`) und gegen sie geprüft: jeder
Schlüssel, jedes Feld, jeder Typ. Zahlen in Klammern sind die Mengen dieses Stands, keine
Vorgabe. Wortangaben sind Obergrenzen.

**Das Schema ist voller Vertrag.** `bauen.py` vereint die drei Dateien zu einem Objekt
(Schlüssel disjunkt), und `index.html` liest alle 20 Schlüssel. Ein fehlender Schlüssel bricht den
Bau ab. Ein umbenanntes Feld bricht die Seite still: sie zeigt dann leere Zellen. Erfinde keine
Felder und lass keine weg. Wo nichts zu sagen ist: leerer String bzw. leere Liste.

## Kennungen (Fortschritt hängt daran)

Die Seite speichert Haken unter Kennungen aus diesen Feldern **plus einer Prüfsumme über den
Inhalt** des Punkts: Ändert sich der Inhalt, beginnt der Haken leer (gewollt). Ein unveränderter
Punkt behält seinen Haken nur, wenn auch der Schlüssel gleich bleibt.

- `ablaeufe[].nr` und `konzepte[].nr`: genau die Abschnittsnummer der Doku (`6.3a`, `6.6e1`,
  `8.27`), als String, ohne Zusatz.
- `betrieb[].datei`: repo-relativer Pfad der Datei.
- `risiken[].id`: die Kennung aus Kapitel 11 (`R19`).
- `erstbetrieb`: der Wortlaut des Schritts (die Position zählt nicht).

## Pfadformen (werden in Links eingesetzt)

- `adr_themen[].adrs[].datei`: **nur der Dateiname** (`ADR-0001-ein-binary-….md`). Die Seite baut
  daraus `lifeline-hub.de/architektur/entscheidungen/<datei ohne .md>/`.
- `betrieb[].datei`, `konzeptpapiere[].datei`: **repo-relativer Pfad** (`docs/betrieb/packaging.md`),
  die Seite verlinkt ihn auf GitHub.
- `teile[].pfad`: repo-relativer Ordner (`src/`, `frontend/`), wird nur angezeigt.
- `anwenderkapitel` (überall): nur Slugs aus `docs/anwender/kapitel/` (Dateiname ohne `.md`).
  Unbekannte Slugs streicht `bauen.py` ohne Meldung.

Wertebereiche sind exakt einzuhalten. `prioritaet` steuert Filter und Haken
(`muss` erscheint im Kernpfad, `sollte` daneben, `kann` nur in „Alle“).

---

## `arch-bausteine` (Kapitel 1, 3, 4, 5, 6): 6 Schlüssel

| Schlüssel | Typ | Inhalt |
|---|---|---|
| `gesamtbild` | str | Das System in einem Absatz (≤ 260 Wörter): was es ist, welche Teile, wie sie zusammenhängen. |
| `schichtung` | str | Weg einer Anfrage durch die Schichten des Servers (≤ 140 Wörter). |
| `teile` | list (12) | Die auslieferbaren bzw. eigenständigen Teile des Repos. |
| `backend_gruppen` | list (10) | Die Module des Backends in fachlichen Gruppen. |
| `frontend` | object | Aufbau der Oberfläche. |
| `ablaeufe` | list (24) | **Jeder** Abschnitt aus Kapitel 6, jede Nummer. |

`teile[]`:
- `name` str (≤ 3 Wörter), `pfad` str, `wozu` str (≤ 30 Wörter), `merke` str (≤ 30 Wörter)
- `art` str ∈ `server` · `app` · `oberflaeche` · `huelle` · `dienst` · `bibliothek` · `werkzeug`
- `spricht_mit` list[str]: Namen oder Pfade anderer Teile, 0–9 Einträge

`backend_gruppen[]`:
- `gruppe` str (≤ 4 Wörter), `wozu` str (≤ 40 Wörter)
- `module` list[str]: Modulnamen unter `src/` (ein Wort je Eintrag)
- `anwenderkapitel` list[str]: Slugs

`frontend`:
- `aufbau` str (≤ 150 Wörter)
- `gruppen` list (7) von { `gruppe` str, `wozu` str (≤ 30 Wörter) }

`ablaeufe[]`:
- `nr` str (`6.1` … `6.8c`), `titel` str (≤ 8 Wörter)
- `in_kurz` list[str]: 5–6 Schritte, je ≤ 35 Wörter
- `warum_wichtig` str (≤ 40 Wörter), `selbst_erleben` str (≤ 35 Wörter): wie man den Ablauf an
  einer Instanz selbst beobachtet
- `anwenderkapitel` list[str]: Slugs, 0–5
- `prioritaet` str ∈ `muss` · `sollte` · `kann`

```json
{
  "gesamtbild": "Lifeline Hub ist ein einzelner Server in einer ausführbaren Datei: …",
  "schichtung": "Eine Anfrage trifft zuerst auf einen Schutz unterhalb des Routers, …",
  "teile": [{ "name": "Backend lifeline-hub", "pfad": "src/", "art": "server",
              "wozu": "Ein Binary: REST-API, Live-Kanal per Server-Sent Events, …",
              "merke": "Alles Fachliche liegt in diesem einen Prozess mit einer SQLite-Datei. …",
              "spricht_mit": ["frontend", "Desktop-Hülle src-tauri"] }],
  "backend_gruppen": [{ "gruppe": "Einsatz & ETB", "wozu": "Lebenszyklus eines Einsatzes …",
                        "module": ["einsatz", "helfer"], "anwenderkapitel": ["einsatztagebuch"] }],
  "frontend": { "aufbau": "Die Oberfläche ist eine React-Anwendung mit …",
                "gruppen": [{ "gruppe": "Grundgerüst und Querschnitt", "wozu": "Routen und Deeplinks, …" }] },
  "ablaeufe": [{ "nr": "6.1", "titel": "Start des Servers",
                 "in_kurz": ["Der Betreiber startet den Server mit Schaltern oder Umgebungsvariablen.", "…"],
                 "warum_wichtig": "…", "selbst_erleben": "Server lokal starten und das Log mitlesen: …",
                 "anwenderkapitel": [], "prioritaet": "muss" }]
}
```

## `arch-betrieb` (Kapitel 2, 7, 8, 12, Betriebsdokumente): 6 Schlüssel

| Schlüssel | Typ | Inhalt |
|---|---|---|
| `randbedingungen` | list[str] (10) | Je ein Satz oder zwei (≤ 30 Wörter). |
| `verteilung` | object | Kapitel 7 plus Betrieb. |
| `konzepte` | list (34) | **Jeder** Abschnitt aus Kapitel 8, jede Nummer. |
| `betrieb` | list (15) | Jedes Betriebsdokument unter `docs/betrieb/` und `docs/betrieb-*.md`. |
| `erstbetrieb` | list[str] (10) | Schritte, um eine Instanz zum ersten Mal aufzusetzen (≤ 40 Wörter je Schritt). |
| `glossar` | list (40) | Die Begriffe, die man zum Lesen der Doku am dringendsten braucht. |

`verteilung`:
- `ueberblick` str (≤ 130 Wörter)
- `formen` list (10) von { `name` str (≤ 3 Wörter), `wozu` str (≤ 30), `start` str (≤ 25) }
- `prozesse_ports` str (≤ 110 Wörter)
- `speicherorte` list (14) von { `was` str (≤ 4 Wörter), `wo` str (Schalter, Vorgabe, Pfad), `merke` str (≤ 25) }
- `tls` str (≤ 110), `konfiguration` str (≤ 100), `beobachtbarkeit` str (≤ 90)
- `release` object:
  - `in_kurz` str (≤ 180 Wörter)
  - `kanaele` list (3) von { `kanal` str ∈ `alpha` · `beta` · `main`, `bedeutung` str (≤ 25), `was_entsteht` str (≤ 35) }
  - `beta_schritt` str (≤ 150 Wörter): wie ein Stand in die Beta kommt

`konzepte[]`:
- `nr` str (`8.1` … `8.34`), `titel` str (≤ 6 Wörter), `in_kurz` str (≤ 105 Wörter)
- `prioritaet` str ∈ `muss` · `sollte` · `kann`
- `anwenderkapitel` list[str]: Slugs, 0–4

`betrieb[]`:
- `datei` str (repo-relativ), `titel` str (≤ 7 Wörter), `wozu` str (≤ 25)
- `merke` list[str]: genau 4 Punkte, je ≤ 30 Wörter
- `prioritaet` str ∈ `muss` · `sollte`

`glossar[]`: `begriff` str (≤ 6 Wörter), `bedeutung` str (≤ 30 Wörter), `art` str ∈ `fach` · `technik`

```json
{
  "randbedingungen": ["Ein Rust-Prozess (axum, tokio, sqlx) bedient API, Live-Kanal und …"],
  "verteilung": {
    "ueberblick": "Lifeline Hub läuft als ein Serverprozess mit …",
    "formen": [{ "name": "Server-Binary", "wozu": "Für den Betrieb direkt auf einem Rechner …",
                 "start": "Datei kopieren und starten, etwa mit lifeline-hub --db-path … --bind …" }],
    "prozesse_ports": "Der Server lauscht in der Vorgabe auf 127.0.0.1:8080, …",
    "speicherorte": [{ "was": "Haupt-Datenbank", "wo": "--db-path, Vorgabe lifeline.db, im Abbild /data/lifeline.db",
                       "merke": "SQLite im WAL-Modus; enthält auch Anhänge als BLOB, …" }],
    "tls": "Mit --tls terminiert der Server HTTPS selbst …",
    "konfiguration": "Der Server liest seine Konfiguration nur an einer Stelle …",
    "release": { "in_kurz": "Entwickelt wird per Pull Request auf alpha; …",
                 "kanaele": [{ "kanal": "alpha", "bedeutung": "Entwicklungs- und Vorabkanal …", "was_entsteht": "Version X.Y.Z-alpha.N, …" }],
                 "beta_schritt": "Wer einen Alpha-Stand für erprobt hält, startet …" },
    "beobachtbarkeit": "Logs gehen nicht blockierend auf stdout; …"
  },
  "konzepte": [{ "nr": "8.1", "titel": "Organisation als Mandant", "in_kurz": "Die Organisation ist der Mandant: …",
                 "prioritaet": "muss", "anwenderkapitel": ["verwaltung", "benutzer"] }],
  "betrieb": [{ "datei": "docs/betrieb/packaging.md", "titel": "Betrieb: Bauen & Betreiben der Binary",
                "wozu": "Der Einstieg für Betreiber: …", "merke": ["…", "…", "…", "…"], "prioritaet": "muss" }],
  "erstbetrieb": ["Den Rechner vorbereiten: …", "Die Lizenz lesen und den Server zum ersten Mal …"],
  "glossar": [{ "begriff": "Einsatz", "bedeutung": "Die Lage, in der gearbeitet wird; gehört genau einer Organisation.", "art": "fach" }]
}
```

## `arch-entscheidungen` (Kapitel 9, 10, 11, ADRs, Konzeptpapiere): 8 Schlüssel

| Schlüssel | Typ | Inhalt |
|---|---|---|
| `entscheidungsweg` | str | Wie Entscheidungen entstehen und abgelegt werden (≤ 140 Wörter). |
| `adr_zahl` | object | Zählung über **alle** ADR-Dateien. |
| `adr_themen` | list (9) | Rund 40 für Einarbeitung und Beta wichtigste ADRs in rund 9 Themen. |
| `qualitaet` | object | Kapitel 10. |
| `risiken` | list (52) | **Alle** offenen Einträge aus Kapitel 11. |
| `risiken_behoben_zahl` | int | Zahl der Einträge, die Kapitel 11 als behoben führt (Tabellen „Behobene Befunde“ und „Behobene Risiken“ zusammen). Die Seite schreibt: „Als behoben führt das Kapitel N Einträge.“ |
| `risiken_fazit` | str | Einordnung für die Beta (≤ 160 Wörter). |
| `konzeptpapiere` | list (4) | Jede Datei in `docs/konzepte/`. |

`adr_zahl`: { `gesamt` int, `akzeptiert` int, `ersetzt` int, `vorgeschlagen` int, `verworfen` int }.
Gezählt aus der Status-Zeile jeder Datei `docs/architektur/entscheidungen/ADR-*.md`, nicht
geschätzt. `gesamt` = Zahl der Dateien = Summe der vier Status.

`adr_themen[]`:
- `thema` str (≤ 4 Wörter), `in_kurz` str (≤ 55 Wörter)
- `adrs` list (2–7) von:
  - `id` str (`ADR-0001`), `datei` str (nur Dateiname), `titel` str (Titel der ADR, ≤ 20 Wörter)
  - `entschieden` str (≤ 50 Wörter), `folge` str (≤ 30 Wörter)
  - `prioritaet` str ∈ `muss` · `sollte`

`qualitaet`:
- `ziele` list (5) von { `nr` str (`Q1` …), `titel` str (≤ 5 Wörter), `in_kurz` str (≤ 40) }
- `szenarien` list (16) von { `id` str (`S1` …), `ziel` str (eine `nr` aus `ziele`), `szenario` str (≤ 40), `pruefbar` str (≤ 25): wie man es selbst prüft }
- `abgrenzung` str (≤ 55 Wörter): was Kapitel 10 bewusst nicht festlegt

`risiken[]`:
- `id` str (`R19`), `titel` str (≤ 12 Wörter), `in_kurz` str (≤ 45), `warum` str (≤ 20): warum es für die Beta zählt
- `beta_relevanz` str ∈ `gering` · `mittel` · `hoch`: deine Einschätzung aus Kapitel 11 (die Seite
  kennzeichnet sie so); `hoch` und `mittel` werden zu Haken der Etappe 12
- `status` str ∈ `offen` · `teilweise`

`konzeptpapiere[]`: `datei` str (repo-relativ), `titel` str (≤ 7 Wörter), `in_kurz` str (≤ 50 Wörter)

```json
{
  "entscheidungsweg": "Jede tragende Entscheidung steht als eigene Datei (ADR) …",
  "adr_zahl": { "gesamt": 114, "akzeptiert": 82, "ersetzt": 24, "vorgeschlagen": 7, "verworfen": 1 },
  "adr_themen": [{ "thema": "Grundaufbau und Produktgrenzen", "in_kurz": "Der Server ist ein einziges Programm …",
                   "adrs": [{ "id": "ADR-0001", "datei": "ADR-0001-ein-binary-liefert-api-und-frontend.md",
                              "titel": "Ein Rust-Binary mit axum liefert API und Frontend aus",
                              "entschieden": "Der Server ist genau ein Programm: …", "folge": "Auslieferung, Version und Rücksprung betreffen eine Datei. …",
                              "prioritaet": "muss" }] }],
  "qualitaet": { "ziele": [{ "nr": "Q1", "titel": "Einsatztauglichkeit", "in_kurz": "Bedienbar unter Druck: …" }],
                 "szenarien": [{ "id": "S1", "ziel": "Q1", "szenario": "Eine Einsatzkraft liest Text in jeder Textstufe, …",
                                 "pruefbar": "Tag- und Nachtbetrieb umschalten und …" }],
                 "abgrenzung": "Für Antwortzeiten, Durchsatz oder Verfügbarkeit in Prozent gibt es keine festgelegten Ziele. …" },
  "risiken": [{ "id": "R19", "titel": "Datenbank liegt unverschlüsselt auf der Platte", "in_kurz": "…",
                "beta_relevanz": "hoch", "warum": "Ein verlorenes Gerät ohne Verschlüsselung gibt alle Einsatzdaten preis.",
                "status": "offen" }],
  "risiken_behoben_zahl": 50,
  "risiken_fazit": "Kapitel 11 führt 52 offene Einträge; …",
  "konzeptpapiere": [{ "datei": "docs/konzepte/2026-10-29-instanzkopplung-elw-hub.md",
                       "titel": "Instanzkopplung: ELW-Instanz und öffentlicher Hub", "in_kurz": "Konzept vom 29.10.2026 mit 14 Entscheidungen: …" }]
}
```
