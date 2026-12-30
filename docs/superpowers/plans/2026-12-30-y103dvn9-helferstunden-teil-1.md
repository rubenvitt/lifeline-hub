# Plan LLH-2115 Helferstunden, Teil 1 (Vorschau und CSV)

Entwurf: `docs/superpowers/specs/2026-12-30-y103dvn9-helferstunden-design.md`, freigegeben
30.12.2026. Ein PR gegen `alpha`, keine Migration. Teil 2 (Buchung über die Suite) folgt in eigenen
Aufgaben.

1. `lifeline-einsatz::helferstunden`: reine Rechnung `zeilen` aus den Perioden der Zeitachse bis zum
   Abschluss (offene Perioden enden dort, Marke `until_closure`), `stunden_text`, `dauer_text`.
   Unit-Tests in `helferstunden/tests.rs`, dazu die gemeinsame Vorlage
   `frontend/src/kraefte/helferstunden.faelle.json`, die auch `kraftDauern` prüft.
2. `helferstunden::repo`: Personen des Einsatzes ohne Stornierte, Kennung aus `stammdaten_kennung`,
   422 vor dem Abschluss; CSV `name;beginn;ende;dauer;stunden;vermerk`.
3. Routen `GET /api/incidents/{id}/personnel/volunteer-hours` und `…/export` unter dem Modul
   Personal (erben dessen Sperre). Abweichung vom Entwurf: dort stand der Pfad ohne `personnel/`.
   Unter dem Modul bekommt die Route die Lesesperre ohne eigene Prüfung.
4. Typen (`openapi.json`, `types.generated.ts`), Paneel „Helferstunden“ unter dem Einsatzabschluss
   mit Vitest, Query-Key nicht live mit dem Abschlusszeitpunkt.
5. Doku im Kapitel „Einsatz abschließen“.
6. Gates, Bilder, PR, Auto-Merge.
