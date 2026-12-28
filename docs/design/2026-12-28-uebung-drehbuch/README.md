# Drehbücher für den Trainingsmodus (28.12.2026)

Entwurf zu LLH-2716 (Trainingsmodus 2/11) nach der Spec
`docs/superpowers/specs/2026-12-28-ddnwvlyz-uebung-drehbuch-design.md` (freigegeben von Ruben am
28.12.2026). Drehbücher gehören der Organisation; wer eine Übung vorbereitet, wählt eines und ordnet
die Rollen den Stellen des Einsatzes zu.

**Stand dieses Ordners:** die Zeichenflächen des Canvas
https://claude.ai/artifact/HaK9ZLRTsb9feJkce3sMpC (Artifact-Typ „Design“, Design System „Lifeline
Hub“, Modus Nacht), Inline-Styles maßgeblich. Die Schriften lädt der Canvas von Google Fonts; im
Repo fallen die Flächen auf die Systemschrift zurück.

| Datei                  | Zeichenfläche                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `Main.dc.html`         | Stammdaten › Drehbücher: Liste, „Einlesen“, „Neues Drehbuch“; Titel beim Einlesen vergeben |
| `Editor.dc.html`       | Editor als eigene Seite: Kopf, Besetzung, Einlagen nach Übungszeit                         |
| `Einlage.dc.html`      | Dialog „Einlage“: Zeit, Weg, Absender, Wortlaut, erwartete Reaktionen                      |
| `Paneel.dc.html`       | Paneel „Übung“: Drehbuch wählen, Rollen zuordnen                                           |
| `PaneelBereit.dc.html` | Paneel „Übung“ vorbereitet: Drehbuch und Zuordnung                                         |
