# Regie für den Trainingsmodus (29.12.2026)

Entwurf zu LLH-2717 (Trainingsmodus 3/11) nach dem freigegebenen Entwurf „Regie-Ansicht“
(Abschnitte „Seite Regie“, „Paneel Übung“, „Regieplan“). Die Übungsleitung bekommt eine eigene
Seite **Regie** unter `…/einsatzdaten/regie`: Übungsuhr, Einlagen (fällig, kommend, gelaufen),
Stellen und den Regieplan als Druckansicht. Das Paneel „Übung“ auf den Einsatzdaten wird schmal.

**Stand dieses Ordners:** die Zeichenflächen des Canvas
https://claude.ai/artifact/ULGtiCJxEdBtmjc8WjiXcS (Artifact-Typ „Design“, Design System „Lifeline
Hub“, Modus Nacht; Regieplan hell wie Papier), Inline-Styles maßgeblich. Die Schriften lädt der
Canvas von Google Fonts; im Repo fallen die Flächen auf die Systemschrift zurück.

| Datei                 | Zeichenfläche                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------- |
| `Main.dc.html`        | Regie, Übung läuft (breit): Übungsuhr, Einlagen mit fälligem Sprechzettel, kommend, gelaufen; Stellen |
| `Handy.dc.html`       | Regie am Handy: einspaltig, Gelaufen eingeklappt, Stellen unter den Einlagen                          |
| `Vorbereitet.dc.html` | Regie, Übung vorbereitet: Uhr `T+0:00`, „Starten“, alle Einlagen kommend, Zuordnung der Rollen        |
| `Paneel.dc.html`      | Paneel „Übung“ auf den Einsatzdaten, schmal: Zustand, Uhr, „Regie öffnen“                             |
| `Regieplan.dc.html`   | Regieplan – Druckansicht, A4 quer: Druckkopf mit „ÜBUNG“, Tabelle mit Kästchen zum Abhaken            |
