# Neues Design System „Lebenslinie“

**Stand 24.12.2026: Entwurf freigegeben.** Noch hängt kein Produktcode daran. Bis eine Etappe umgesetzt ist,
gelten die Gestaltungsregeln in `frontend/AGENTS.md` unverändert.

**Maßgeblich ist das Design-Dokument:**
[`docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md`](../../superpowers/specs/2026-12-23-lebenslinie-design-system-design.md).
Wo eine Datei hier etwas anderes sagt, gilt das Dokument.

## Ansehen

`index.html` im Browser öffnen: oben der bedienbare Prototyp mit Übungsdaten, darunter das
Verzeichnis aller Ansichten, Regeln, Seitenformen, Farben, Schrift, Umstellung und die offenen
Entscheidungen.

## Dateien

| Pfad | Inhalt |
| --- | --- |
| `ansichten/01` bis `17` | je Bereich: Bestand heute, Schwächen, Entwurf, Begründung. Unabhängig voneinander entstanden, deshalb an einzelnen Stellen widersprüchlich |
| `regeln/a` bis `g` | jede heutige Gestaltungs- und Bedienregel mit Urteil: bleibt, wandert in einen Baustein, entfällt |
| `bausteine.md` | 14 Seitenformen, 35 Bausteine, Form und Haupttaste je Ansicht |
| `ablaeufe.md` | sechs Einsatzabläufe über mehrere Ansichten, Griffe heute und neu |
| `abdeckung.md` | welche Route und welches Fenster wo behandelt ist |
| `grundlagen/` | Einsatzbedingungen mit Fundstellen, Blick auf andere Anwendungen und Browsertechnik |
| `app.css`, `proto/` | der Prototyp, Wegwerf-Code und keine Vorlage für `frontend/`. Aufbau und Prüfstand: `proto/BAUEN.md` |
| `index.html`, `seite.css`, `seite.js` | die Präsentation |
| `bilder/` | heutige Ansichten aus `docs/anwender/bilder/` (`heute-*`) und eigene Aufnahmen der laufenden App mit Demo-Daten (`h-*`) |
| `dinish.woff2`, `mono.woff2` | Teilschnitte von DINish und JetBrains Mono, beide OFL (`dinish-OFL.txt`, `mono-OFL.txt`) |
| `proto/zeichen.js` | taktische Zeichen aus `@einsatzzeichen/core` 7.0.0 (MIT) |

Einige Dateien nennen als Beleg Bilder unter `shots/` oder `rundgang/`. Das sind Aufnahmen eines
Rundgangs durch die laufende App mit Demo-Daten; sie liegen nicht im Repo.
