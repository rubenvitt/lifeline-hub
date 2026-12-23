# Neues Design System „Lebenslinie“

**Stand 23.12.2026: Vorschlag, nicht freigegeben.** Kein Produktcode hängt daran. `index.html` im
Browser öffnen: oben ein bedienbarer Prototyp mit Übungsdaten, darunter Befunde, Regeln, Bausteine,
Umstellung und die drei offenen Entscheidungen.

## Warum

Die Schwächen des heutigen Systems sind keine Einzelfehler. Hierarchie, Farbe und Bedienbarkeit
stehen in Regeltexten statt in Bausteinen, deshalb kamen dieselben Klagen nach jedem Umbau wieder
(zuletzt Kräfteseite, LLH-2241).

## Geprüfte Wege

| Weg | Dafür | Dagegen |
| --- | --- | --- |
| Heutiges System weiter feilen | kein Umzug | die Ursachen bleiben: 53 Farbbedeutungen, 9 Arten von Paneel, 240 KB Regeltext |
| **Neu daneben, Seite für Seite (Empfehlung)** | jede Seite ist einzeln prüfbar und rücknehmbar | eine Zeit lang bestehen zwei Systeme |
| Alles auf einmal | keine Übergangszeit | der Schriftwechsel vom 17.11. scheiterte genau so an rund 30 Layouttests |

## Dateien

- `app.css`, `app.js`: der Prototyp. Er ist Wegwerf-Code, keine Vorlage für `frontend/`.
- `seite.css`, `seite.js`, `index.html`: die Präsentation.
- `zeichen.js`: taktische Zeichen aus `@einsatzzeichen/core` 7.0.0 (MIT).
- `dinish.woff2`: Teilschnitt der Schrift DINish, Lizenz OFL in `dinish-OFL.txt`.
- `bilder/`: heutige Ansichten aus `docs/anwender/bilder/` und eigene Aufnahmen der laufenden App (Demo-Daten).

## Nächster Schritt

Nach der Freigabe entsteht das Design-Doc unter `docs/superpowers/specs/`, danach der Plan. Bis dahin
gelten die Gestaltungsregeln in `frontend/AGENTS.md` unverändert.
