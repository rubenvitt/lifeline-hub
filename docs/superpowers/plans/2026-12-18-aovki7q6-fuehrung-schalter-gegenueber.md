# Plan: Schalterstand der Führung beim Gegenüber (LLH-2487)

Entwurf: `docs/superpowers/specs/2026-12-18-aovki7q6-fuehrung-schalter-gegenueber-design.md`
(freigegeben 18.12.2026). Umsetzung im Main-Loop (`executing-plans`), kurzer Plan.

- [x] Migration `gegenueber_fuehrung_an` an `instanz_kopplung` (NULL = unbekannt)
- [x] `MeldenAnfrage`/`MeldenAntwort.fuehrung_an` (additiv), beide Seiten speichern den Wert
      (`repo::save_gegenueber_fuehrung`); Unit-Test ältere Meldung/Antwort ohne Feld
- [x] API: `InstanzUebersicht.fuehrung_an`, `InstanzKopplungAnzeige.gegenueber_fuehrung_an`,
      `FuehrungGegenueber.fuehrung_an` samt `wechsel_grund`
- [x] Sperre `fordere_fuehrung_beim_gegenueber` in Übergabe und Code-Abgabe (409)
- [x] Integrationstests `tests/instanz_fuehrung.rs`: Stand nach der Meldung auf beiden Seiten,
      409 bei aus, wieder an geht; unbekannt sperrt nichts
- [x] openapi.json und types.generated.ts neu erzeugen
- [x] Frontend: `fuehrungSchalterZeile`/`kopplungHinweise`, `fuehrungMoeglich` (aus = gesperrt,
      unbekannt = Zeile), Paneel-Zeile; Vitest
- [x] Kapitel „Instanzkopplung“, Abschnitt „Führung je Einsatz“
- [x] Gates: `check-all.sh --geaendert --ohne-e2e` bzw. gezielte Läufe (siehe PR „Geprüft“)
- [x] Bilder der Änderung (Kopplungszeile, Paneel)
