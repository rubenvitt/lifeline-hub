# Einarbeitungs-Leitfaden als Skill: neu erzeugbar aus dem Repo-Stand

- Aufgabe: LLH-2318 (`wgo9spgc5f7wmd4fwi650ssh`), Route `entwurf`
- Stand: 01.12.2026, Basis `origin/alpha` `1ebd1aca6`
- Leitfaden heute: https://claude.ai/artifact/SG6XSbfSCXammoXhafW5Gh (erzeugt am 29.11.2026 am Stand `8c47ae61`, `1.0.0-alpha.204`)

## Entscheidung (Ruben, 01.12.2026)

Präsentationen und Schulungsunterlagen liegen im eigenen Projekt „Lifeline Hub Schulung“
(`rubenvitt/lifeline-hub-schulung`, Zunder `LLHS`, LLH-2319 dorthin verschoben). In dieses Repo
kommt die **Erzeugung** des Leitfadens als Skill. Das Erzeugnis (Digests, `daten.json`, Bilder)
kommt nicht ins Repo. Es liegt am Artefakt, und das Schulungsprojekt liest es von dort.

## Befund aus dem Probelauf (01.12.2026)

`bauen.py` läuft mit den Digests vom 29.11. gegen `origin/alpha` ohne eine Warnung durch und
liefert dieselbe `daten.json`. Mechanisch ist der Teil ab den Digests also reproduzierbar. Es
fehlen vier Dinge:

1. **Die Aufträge an die 13 Agenten.** Die Briefe verweisen auf „deinen Auftrag“: welche Kapitel
   je Bereich und, für die Architektur, das Schema. Beides steht nirgends, nur in den Daten. Die
   Kapitelzuordnung folgt der Bereichstabelle in `docs/anwender/README.md`, mit drei
   redaktionellen Abweichungen: „Kräfte & Mittel“ ist in zwei Digests geteilt,
   `instanzkopplung` liegt in `vernetzung`, und `vernetzung` nimmt drei Kapitel aus „Gekoppelte
   Geräte“. Die drei Architektur-Schemas sind voller Vertrag: `index.html` liest alle 20
   Schlüssel.
2. **Festwerte im Skript:** `REPO=/workspace/lifeline-hub`, `stand` (Version, Commit, Datum),
   `AUFGABEN` (zwölf Zunder-Aufgaben vom 01.12.) und `DOKU_FUNDE` (elf Funde eines Prüflaufs,
   zwei davon inzwischen überholt: ADR-0112 existiert, ADR-0077 ist akzeptiert).
3. **Festwerte in der Seite:** Commit `8c47ae61`, „zwölf Etappen“, „neun Pakete … drei einzelne
   Aufgaben“, Etappen-Navigation, die Liste der Architekturdateien.
4. **Kein Drift-Signal.** Seit dem 29.11. haben sich 21 von 67 Anwenderkapiteln, die
   Architekturkapitel 5, 6, 8 und 11, neun Betriebsdokumente und zwölf ADRs geändert. Das sieht
   heute niemand, weil die Seite ihren Stand nicht mit dem Repo vergleicht.

## Entwurf

### Ablage

```
.claude/skills/einarbeitung-leitfaden/
  SKILL.md              Wann, Ablauf, Kosten, Veröffentlichen
  briefe/
    kapitel.md          bisher brief-kapitel.md, Repo-Pfad als Platzhalter
    architektur.md      bisher brief-architektur.md
    architektur-schemas.md   die drei Schemas, abgeleitet aus den Digests vom 29.11.
  auftraege.json        Digest → Kapitel-Slugs bzw. Architektur-Quelldateien
  etappen.json          ETAPPEN, KERNPFAD, faden2-Texte (Redaktion, bisher im Skript)
  bauen.py              Zusammenbau, parametrisiert
  seite/index.html      Seitengerüst, Zahlen aus daten.json
```

Kein Teil davon gehört ins Binary, in `frontend/` oder in das Sammel-Gate.

### Ablauf eines Laufs

1. **Stand bestimmen:** Commit und Datum aus git, Version aus `Cargo.toml`. Das Skript schreibt
   sie in `daten.json.stand`. Nichts davon ist fest verdrahtet.
2. **Drift bestimmen:** Der letzte Lauf liegt am Artefakt (`quelle/digest/*.json` und
   `quelle/stand.json` mit dem Basis-Commit je Digest). `bauen.py --drift <arbeitsordner>` zeigt
   je Digest die seit seiner Basis geänderten Quelldateien (`git diff --stat`) und neue oder
   entfernte Kapitel.
3. **Digests erzeugen:** Je betroffenem Digest ein Agent (Sonnet als Minimum, laut
   Memory-Regel Opus für Massenläufe) mit Brief plus Auftrag aus `auftraege.json`. Einheit ist
   immer der ganze Digest, nicht das einzelne Kapitel, weil `roter_faden` und `reihenfolge` den
   Bereich beschreiben. Unveränderte Digests werden übernommen. Der Vollauf aller 13 ist die
   Ausnahme: auf Wunsch, oder wenn sich die Bereichstabelle geändert hat.
4. **Zusammenbauen:** `bauen.py --repo <wurzel> --arbeit <ordner>`. Die Prüfungen bleiben: alle
   Kapitel da, Slugs der Verbindungen gültig, Bilder vorhanden, jedes Kapitel in einer Etappe.
   Ein neues Kapitel ohne Etappe bricht den Lauf ab, statt nur zu warnen. Es wird in
   `etappen.json` eingeordnet, bevor veröffentlicht wird.
5. **Doku-Funde:** Sie sind ein Laufergebnis, kein Skriptinhalt. Das Skript sammelt die
   `auffaelligkeiten` der Digests. `DOKU_FUNDE` entfällt als Konstante. Eine Prüfung gegen die
   Doku (`geprueft`) gibt es nur mit eigenem Prüfauftrag, und das Ergebnis liegt als
   `quelle/funde.json` am Artefakt.
6. **Aufgaben:** `AUFGABEN` entfällt. Die Seite rendert ohne (geprüft, `index.html` Z. 943). Die
   Funde verweisen auf das Board. Ein Zunder-Abruf im Skript wäre eine Kopplung an einen
   externen Dienst für eine Liste, die nach einem Tag veraltet.
7. **Veröffentlichen:** Auf **dieselbe** URL republizieren. Fortschritt und Notizen liegen in der
   `db` des Artefakts (`window.claude.use('db')`), eine neue URL begänne leer. Mit hochgeladen
   werden `daten.json`, die Bilder und `quelle/` (Digests, `stand.json`, ggf. `funde.json`),
   damit der nächste Lauf inkrementell arbeiten kann.

### Wann neu erzeugen

- Vor jeder Beta (Release-Kanal `beta`), als Punkt der Beta-Checkliste.
- Auf Wunsch nach größeren Doku-Änderungen. Den Anlass liefert Schritt 2: `--drift` lässt sich
  jederzeit billig fahren.
- Nicht automatisch: Ein Lauf kostet Agentenläufe, und ein Skill wird nur auf Anfrage gestartet.

### Schnittstelle zum Schulungsprojekt

`lifeline-hub-schulung` nimmt `daten.json` und `bilder/` vom Artefakt. Seine Decks tragen
`daten.json.stand.commit`. Ein neuer Leitfaden-Stand ist der Anlass, die Decks gegen ihn zu
prüfen. Der Vertrag ist das Schema von `daten.json`. `SKILL.md` nennt die Felder, die die Decks
lesen (`kapitel[].kern`, `.uebungen`, `.schulung`, `.fragen`, `.bild`).

## Pre-Mortem (Inversion: woran scheitert das?)

- **Stille Veraltung:** Die Seite sieht aktuell aus, ist es aber nicht. → `stand` aus git,
  `--drift` als billiger Erstschritt, Stand sichtbar in der Seite.
- **Fortschritt weg:** Eine neue URL verliert Haken und Notizen. → Republizieren auf dieselbe
  URL ist Pflicht und steht in `SKILL.md`.
- **Redaktion verrottet im Code:** Etappen und Texte im Skript werden nicht gepflegt. →
  `etappen.json`, und ein neues Kapitel bricht den Bau ab.
- **Kosten:** 13 Opus-Agenten bei jeder Kleinigkeit. → inkrementell je Digest, Vollauf nur
  ausdrücklich.
- **Schema-Drift Digest ↔ Seite:** Ein Agent erfindet Felder. → Die Schemas liegen als Datei
  vor, und `bauen.py` prüft die Pflichtschlüssel der Architektur (die 20, die die Seite liest).

## Nicht im Umfang

- Inhalt der Digests verbessern, den Kapitelschnitt der Etappen ändern.
- Ein Workflow-Skript. Der Skill weist den Main-Loop an, die Agenten per `Agent` parallel zu
  starten. Ein Workflow bräuchte Rubens ausdrückliche Zustimmung je Lauf.
- Google Fonts in der Seite durch lokale Schriften ersetzen (eigene Frage, kein Teil der
  Neuerzeugbarkeit).

## Nachweis (Akzeptanzkriterium)

Ein Lauf gegen den aktuellen Stand: `--drift` zeigt Änderungen in praktisch allen Bereichen (21
Kapitel aus 10 Digests, dazu alle drei Architektur-Digests). Der erste echte Lauf ist deshalb
faktisch ein Vollauf mit 13 Agenten. **Freigabe dafür nötig.** Ohne Freigabe weist der PR nach:
`bauen.py` mit den vorhandenen Digests gegen den Repo-Stand, `--drift` gegen `8c47ae61`, und eine
Seite, die ihre Zahlen aus `daten.json` nimmt.

## Offene Fragen an Ruben

1. Ersten Lauf als Vollauf (13 Agenten) jetzt fahren, oder erst vor der nächsten Beta?
2. Aufgabenliste in der Seite weglassen (Vorschlag) oder per Zunder-Abruf füllen?
3. Neu erzeugen „vor jeder Beta“ als Punkt in die Beta-Checkliste (LLH-1544) aufnehmen?
