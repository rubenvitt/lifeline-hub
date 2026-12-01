# Plan: Einarbeitungs-Leitfaden als Skill (LLH-2318)

- Entwurf: `docs/superpowers/specs/2026-12-01-wgo9spgc-leitfaden-skill-design.md`
- Freigabe: Ruben, 01.12.2026 (Vollauf ja, Aufgabenliste weg, Neuerzeugung vor jeder Beta)
- Umsetzung: parallel per Agenten, Ergebnis geprüft im Main-Loop

## Aufgaben

1. **Aufträge festhalten** — `auftraege.json`: Digest → Kapitel-Slugs (aus den Digests vom
   29.11.) bzw. Architektur-Quellen und „deckt“. Briefe mit `{REPO}` statt festem Pfad.
2. **Schemas der Architektur** — `briefe/architektur-schemas.md`, gegen die alten Digests
   gemessen; die Seite liest alle 20 Schlüssel.
3. **Redaktion aus dem Code** — `etappen.json` mit Etappen, Kernpfad und `faden2`, Inhalt
   unverändert aus dem alten Skript.
4. **`bauen.py` parametrisieren** — `--repo`, `--arbeit`; Stand aus `Cargo.toml` und git;
   `AUFGABEN`/`DOKU_FUNDE` entfallen (`funde.json` optional); Kapitel ohne Etappe oder Digest und
   fehlende Pflichtschlüssel sind Fehler; `quelle/stand.json` je Digest; `--drift`, `--erneuert`,
   `--briefe`.
5. **Seite** — Stand, Datum, Commit und Etappenzahl aus `daten.json`; Aufgaben-Panel entfernt;
   leerer Abschnitt „Architektur- und Betriebsdokumentation“ ausgeblendet.
6. **`SKILL.md`** — Wann (vor jeder Beta Pflicht), Kosten, Ablauf mit Prompt-Vorlagen,
   Veröffentlichen auf dieselbe URL, Folgen für Haken, Schnittstelle zum Schulungsprojekt.
7. **Nachweis** — Vollauf mit 13 Agenten gegen `origin/alpha` `1ebd1aca6`, Bau, Veröffentlichung.

## Prüfungen (01.12.2026)

- Bau mit den Digests vom 29.11. gegen `1ebd1aca6`: Exit 0, keine Warnung; `daten.json` gleich
  bis auf `stand`, `aufgaben*`, `doku_funde`; Bilder byte-gleich.
- `--drift --seit 8c47ae61`: 13 von 13 Digests betroffen (21 Kapitel, Architektur 05/06/08/11,
  9 Betriebsdateien, 13 ADR-Dateien).
- Fehlerfälle (Kapitel ohne Etappe, fehlender Pflichtschlüssel, fehlender Basis-Commit,
  unbekannter Digest): jeweils Exit 1, `daten.json` nicht geschrieben.
- Seite lokal im Browser: Stand und Etappenzahl aus den Daten, Gegenprobe mit elf Etappen,
  Konsole ohne Fehler außer `favicon.ico`.
- Vollauf: 13 neue Digests, Bau ohne Warnung (67/67 Kapitel, 217 Übungen, 70 Auffälligkeiten,
  Stand `1.0.0-alpha.207` · `1ebd1aca6`), veröffentlicht auf
  https://claude.ai/artifact/SG6XSbfSCXammoXhafW5Gh (Version 4), `db` beibehalten.
