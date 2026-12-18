# Schalterstand der Führung beim Gegenüber zeigen (LLH-2487)

Zunder: https://zunder.rubeen.dev/#/aufgabe/aovki7q6z8a46u0lmx7mxqog · Herkunft: LLH-2314, ADR-0044

## Problem

Die Führung je Einsatz wirkt nur, wenn `LIFELINE_FUEHRUNG` an **beiden** Installationen einer
Kopplung an ist. Heute sieht keine Seite den Schalterstand der anderen. Ist er nur an einer Seite
an, fehlt der Wechsel ohne Erklärung. Schlimmer: Übergibt die eingeschaltete Seite die Führung an
eine Gegenstelle mit ausgeschaltetem Schalter, übernimmt diese die Akte nie (sie wendet den
Eingang der Führung nur mit Schalter an, `melden.rs`), während die übergebende Seite den Einsatz
ab da nur noch liest. Dann führt niemand.

## Bediensicht

1. **Seite „Instanzkopplung“, Zeile der Kopplung** (aktive Kopplung, Liste „Gekoppelte
   Instanzen“), ein Hinweis in der Achtungsfarbe wie die übrigen Hinweise der Zeile:
   - hier an, dort aus: „Führung je Einsatz bei ‹Gegenüber› aus“
   - hier aus, dort an: „Führung je Einsatz hier aus, bei ‹Gegenüber› an“
   - hier an, dort unbekannt (ältere Gegenstelle, oder noch keine Meldung seit dem Update):
     „Führung je Einsatz bei ‹Gegenüber› unbekannt“
   - beide gleich, oder hier aus und dort unbekannt: nichts.
2. **Paneel „Führung“** (nur sichtbar mit eigenem Schalter an):
   - Gegenüber mit Schalter **aus**: Die Zeile „Führung je Einsatz bei ‹Gegenüber› aus“ steht
     bei den Gründen, warum die Führung nicht wechselt (wie heute „… braucht ein Update …“).
     „Führung an … übergeben“ und „Führung per Code … abgeben“ für dieses Ziel entfallen.
   - Gegenüber **unbekannt**: Zeile „Führung je Einsatz bei ‹Gegenüber› unbekannt“, die Knöpfe
     bleiben (eine ältere Gegenstelle kann den Schalter an haben; heute geht der Wechsel auch).
3. **Server sperrt mit**: Übergabe und Abgabe per Code an ein Gegenüber mit gemeldetem Schalter
   aus enden mit 409 und demselben Satz („Führung je Einsatz bei ‹Gegenüber› aus“). Anfrage und
   Notübernahme (diese Instanz holt die Führung) bleiben offen, wie bei der Rollensperre
   (LLH-2282). Eine wartende Anfrage braucht keine eigene Sperre: Anfragen kann nur eine
   Gegenstelle mit Schalter an (ohne ihn sind die Routen 404).

Nach der nächsten Meldung (Vorgabe alle 60 s) zeigen beide Seiten den neuen Stand.

## Ansätze

- **A (gewählt): Feld in Meldung und Antwort, Spalte an der Kopplung.** `fuehrung_an` in
  `MeldenAnfrage` und `MeldenAntwort`, additiv (`Option<bool>`, `serde(default)`): eine ältere
  Gegenstelle ignoriert es beim Lesen und sendet es nicht, dann gilt „unbekannt“. Jede Seite
  speichert den Wert der anderen bei jeder Meldung in `instanz_kopplung.gegenueber_fuehrung_an`
  (NULL = unbekannt). Keine Protokollerhöhung, wie bei `rolle_mitarbeit`, `helfer_sichtung`.
- B: Wert nur im Speicher halten. Verworfen: nach einem Neustart bis zur nächsten Meldung falsch
  „unbekannt“, und die meldende Seite eines Paares erfährt ihn nur aus der Antwort.
- C: Protokoll erhöhen und Kopplung ohne Schalter als `gesperrt` führen (`Wechselregel`).
  Verworfen: `Wechselregel` steuert auch die Annahmeregel eingehender Akten (`austausch.rs`), und
  der Schalter ist kein Protokollstand.

## Umsetzung

- **Migration** `04xx_kopplung_gegenueber_fuehrung.sql`: `ALTER TABLE instanz_kopplung ADD COLUMN
  gegenueber_fuehrung_an INTEGER` (NULL erlaubt). Nummer erst beim PR festlegen (parallele
  Threads).
- **Leitung** (`src/instanz/melden.rs`): beide Richtungen setzen `fuehrung_an: Some(fuehrung_an)`
  aus `fuehrung::is_enabled`; beide speichern den empfangenen Wert per
  `repo::save_gegenueber_fuehrung(conn, id, Option<bool>)` in derselben Transaktion wie
  `mark_gesehen`.
- **Anzeige**:
  - `InstanzUebersicht.fuehrung_an: bool` (eigener Schalter).
  - `InstanzKopplungAnzeige.gegenueber_fuehrung_an: Option<bool>` (fehlt = unbekannt).
  - `FuehrungGegenueber.fuehrung_an: Option<bool>` und, bei `Some(false)`, `wechsel_grund` mit
    dem Satz oben (der Grund kommt vom Server wie heute bei `gesperrt`).
- **Sperre** (`dienst.rs`): `fordere_schalter_beim_gegenueber` neben `fordere_rollen_rechte` in
  `uebergeben` und `code_abgeben`, 409 mit `fuehrung_aus_hinweis(name)`. `fordere_wechsel` bleibt
  unverändert, weil es auch den Weg zum Führer (Anfrage, Notübernahme) prüft.
- **Frontend**: `kopplungHinweise` (instanzText.ts) bekommt den eigenen Schalter; Texte in
  `fuehrungText.ts`; `fuehrungMoeglich` filtert Ziele mit `fuehrung_an === false` aus
  `uebergeben`/`perCode` und nimmt ihren Grund in `gesperrt` auf, unbekannte als eigene Zeile.
- **Doku**: Kapitel „Instanzkopplung“, Abschnitt zur Führung je Einsatz: beide Seiten müssen den
  Schalter haben, wo der Hinweis steht, und dass die Übergabe an eine Gegenstelle ohne Schalter
  gesperrt ist.
- **Tests**: Rust: Rundlauf Meldung/Antwort mit und ohne Feld (alte Gegenstelle → NULL),
  Übergabe an Gegenüber mit Schalter aus → 409. Vitest: `kopplungHinweise` (vier Fälle),
  `fuehrungMoeglich` (aus = gesperrt, unbekannt = Zeile ohne Sperre), Paneel zeigt die Zeile.

## Offen / bewusst nicht

- Kein eigener Push oder Benachrichtigung beim Wechsel des Schalters; die Zeile genügt.
- Keine Sperre der Anfrage an eine Gegenstelle ohne Schalter: sie bleibt dort unbeantwortet, der
  Hinweis im Paneel erklärt es.
