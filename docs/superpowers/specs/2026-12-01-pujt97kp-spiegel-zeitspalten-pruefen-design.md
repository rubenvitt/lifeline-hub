# Zeitpunkte und Zahlen gespiegelter Zeilen beim Empfang prüfen (LLH-2339) — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/pujt97kp3v5hrn7b4a1re83x
Herkunft: Nachzug zu LLH-2220 (Review vom 01.12.2026, Fälle a–c im Kommentar der Aufgabe).
Route `entwurf` (E1 Umgang mit ungültigen Werten, E2 neue Regel in `src/AGENTS.md`). Lösungsweg
am 01.12.2026 abgestimmt („Passt“ zu den Punkten 1–5 im Zunder-Kommentar, jeweils Variante a).

## Wozu

Zeilen eines Spiegels kommen von der Gegenstelle und werden heute ohne Prüfung ihrer Werte
gespeichert (`spiegel::uebernehmen`). Nach einer Verwahrung (`lebensende::umwandeln`) gehören sie
dieser Instanz, und ihre Werte fallen in eigene Rechnungen. Drei Fälle aus dem Review zu LLH-2220:

- **b) Löschung zu früh:** `einsatz.retention_bis = '+262142-12-31 00:00:00'` vergleicht als Text
  kleiner als jedes heutige Datum (`einsatz/repo.rs`, Phase A). Der erste Purge-Takt nach der
  Verwahrung löscht, obwohl die Frist „nie“ meint. `nachbereitung_bis` vergleicht genauso.
- **a) Skelett bleibt für immer:** Mit `abgeschlossen_at = '+262142-…'` wird
  `skelett_loeschung_faellig` nie wahr, und niemand merkt es.
- **c) Frist fehlt still:** `einsatz_einstellungen.retention_dauer_tage = 10^9` liefert beim
  erneuten Abschluss keine Frist. Die API lässt nur 1–3650 zu. Ähnlich ungeprüft bleibt
  `schichtplan_min_ruhe_min`: `Duration::minutes` mit einem großen Wert löst in
  `abloesung/schichtplan/pruefung.rs` eine Panik aus.

Dazu bricht ein Zeitpunkt in fremdem Format (`2026-11-01T00:00:00`) die Textsortierung der
Zeitspalten (ADR-0012).

## Ziele

1. **Jede Zeitspalte einer gespiegelten Tabelle prüft die Übernahme.** Gültig ist ein Text, der
   `zeit::parse_streng` besteht (kanonisches Format mit Rundreise) und dessen Jahr vierstellig
   ist (0000–9999). Gültig sind außerdem `NULL` und `''` in einer Spalte, deren Vorgabe `''` ist
   (heute nur `einsatz.angelegt_at`, Bestand vor dessen Einführung).
2. **Umgang mit einem ungültigen Zeitpunkt:**
   - Nullbare Spalte: Der Wert wird **leer** (`NULL`), bei Neuanlage wie bei Änderung. Das ist
     dieselbe Regel wie im Lebensende (LLH-2220): leer heißt keine Frist, kein Abschlusszeitpunkt.
     Gelöscht wird dadurch nie früher.
   - Pflichtspalte (`NOT NULL`): Der Wert gilt als **nicht geliefert** (D7 der Spiegel-Change).
     Eine vorhandene Zeile behält ihren Wert, eine neue bekommt die Vorgabe der Spalte.
   - **Neue Zeile mit einer Pflichtspalte ohne Vorgabe** (38 Spalten, etwa
     `etb_eintrag.ereigniszeit`): Die Zeile wird nicht angelegt. Das geht wie bei „zu groß“
     (LLH-1630): Der Stand rückt vor, ein haftender Hinweis bleibt am Spiegel, bis dieselbe Zeile
     gültig ankommt (`Ergebnis::erledigt`). Kein Nachholen, sonst käme die Zeile in jedem Takt
     wieder.
3. **Zahlen, die in Zeitrechnungen gehen**, prüft die Übernahme mit den Grenzen der API:
   `einsatz_einstellungen.retention_dauer_tage` (`einsatz::einstellungen::ist_gueltige_retention_dauer`),
   `schichtplan_max_dienst_min` (`MAX_DIENST_BEREICH`) und `schichtplan_min_ruhe_min`
   (`MIN_RUHE_BEREICH`). Ein Wert, der keine ganze Zahl ist oder außerhalb liegt, gilt als nicht
   geliefert. `NULL` bleibt gültig (Vorgabe der Org).
4. **Jede Abweichung ist sichtbar:** ein Hinweis am Spiegel (Kopplungsseite) und ein
   `tracing::warn` mit Kennung, Tabelle, Spalte und gekürztem Wert. Hinweise werden je
   Lieferung, Tabelle und Spalte zusammengefasst, mit Anzahl der Zeilen.
5. **Wächter halten die Erkennung vollständig** (unten).
6. **Vier ungeprüfte Additionen werden geprüft gerechnet**, auch wenn sie nach Ziel 1 mit
   gespiegelten Werten nicht mehr überlaufen: `lagebesprechung/ics.rs` (`termin + 30 min`),
   `abloesung/schichtplan/wechselpunkte.rs` (`ende + toleranz`), `abloesung/schichtplan/pruefung.rs`
   (`block.von + schwelle`, `Duration::minutes(min_ruhe_minuten)`). Bei einem Überlauf gilt der
   Rand, oder der Vergleich entfällt; der Builder wählt je Stelle das Naheliegende und hält es im
   Test fest.

## Nicht-Ziele

- Werte, die schon gespeichert sind, bevor diese Prüfung kommt: Sie bleiben. Ein Spiegel, der neu
  geliefert wird, bekommt die Prüfung.
- Lokale Schreibwege, die Zeitpunkte ohne Jahresprüfung annehmen (`etb::normalisiere_zeit` u. a.):
  Sie bleiben, wie sie sind. Die Grenze 0000–9999 ist bewusst weiter als `zeit::JAHRE`, damit der
  Spiegel nichts verwirft, was der Führer selbst speichern durfte.
- Stammdaten-Übernahme, Anträge, Akten und Lebensende: haben eigene Prüfungen (LLH-2183,
  LLH-2184, LLH-2220).
- Weitere Zahlen ohne Bezug zu Zeitrechnungen, etwa Nummern-Startwerte und Fristen in Minuten.
  Die Fristen in Minuten rechnet `zeit::plus_minuten` schon geprüft.

## Ansätze

**Wo geprüft wird:**

- **a) In der Übernahme je Zeile, nach `abbilden` (gewählt).** Die Prüfung sitzt dort, wo die
  Werte zu Spalten werden, also im Kopf (`kopf_uebernehmen`) und in jeder anderen Zeile. Eine
  fehlerhafte Zeile hält den Rest der Lieferung nicht an, wie bisher.
- b) In `SpiegelPaket::check`, das ganze Paket ablehnen. Verworfen, weil ein einziger falscher
  Zeitpunkt dann die ganze Kopplung anhielte, in jedem Takt wieder.
- c) Als Trigger oder `CHECK` in der Datenbank. Verworfen, weil 247 Spalten eine große Migration
  bräuchten und lokale Schreibwege mit Jahren außerhalb `zeit::JAHRE` brächen. Einen Hinweis an
  der Kopplung könnte ein Trigger auch nicht geben.

**Welche Spalten Zeitpunkte sind:**

- **a) Namensregel aus dem Schema mit zwei Listen und Wächtern (gewählt).** `lies_schema` setzt
  `Spalte::zeitpunkt` für jede TEXT-Spalte, deren Name auf `_at`, `_seit` oder `_bis` endet.
  `ZEITPUNKTE_OHNE_ENDUNG` ergänzt Spalten ohne diese Endung (`ereigniszeit`, `prognose_zeit`,
  `zeitstand`, `einsatz_planschicht.von`/`bis`, `fernmeldeskizze_schriftfeld.gueltig_ab` …).
  `KEINE_ZEITPUNKTE` nennt Spalten, die nur so klingen, je mit Grund (`quelle_last_modified`,
  `quelle_etag`, `geburtsdatum`, `wechselzeiten`, `zeitdarstellung`, `etb_eintrag.von`,
  `auftrag.zeit`). Das folgt dem Muster von `VERWEISE_OHNE_FK` und `jede_id_spalte_ist_eingeordnet`.
- b) Nur die Vorgabe `datetime('now')` als Merkmal. Verworfen, weil die meisten Zeitpunkte ohne
  Vorgabe sind (`abgeschlossen_at`, `retention_bis`).
- c) Eine Hand-Liste aller 247 Spalten. Verworfen, weil sie bei jeder neuen Spalte veraltet.

## Entscheidungen im Einzelnen

- **`zeit`**: neue Konstante für den Speicherbereich (Jahre 0–9999) und eine Funktion
  `ist_gespeicherter_zeitpunkt(&str) -> bool` (Rundreise plus Jahr). `+262142-…` besteht die
  Rundreise von chrono, deshalb braucht es die Jahresgrenze ausdrücklich.
- **`schema::Spalte`** bekommt `zeitpunkt: bool`, `nullbar: bool` und `vorgabe_leer: bool`
  (Vorgabe `''`). `pflicht` bleibt, wie es ist.
- **Neues Modul `spiegel::werte`** (Name nach Ermessen des Builders) mit:
  - `ZEITPUNKTE_OHNE_ENDUNG`, `KEINE_ZEITPUNKTE` (je `(tabelle, spalte)`, Ausnahmen mit Grund),
    `ZAHLEN` (`(tabelle, spalte, prüfer)`).
  - Einer Funktion, die die abgebildeten Werte einer Zeile prüft und in Ziel 2 und 3 umsetzt. Sie
    meldet, ob eine Pflichtspalte ohne Vorgabe betroffen ist, und liefert die Hinweise.
- **`uebernehmen`**: Die Prüfung läuft im Kopf und in der Schleife der übrigen Zeilen nach
  `abbilden`, vor `zeile_schreiben`. Ist eine Pflichtspalte ohne Vorgabe betroffen und die Zeile
  hier noch nicht bekannt (`abbildung::einsatz_lokal`), wird sie nicht geschrieben und nicht in
  `wartend` gelegt. Sie bekommt den haftenden Hinweis. Ist die Zeile bekannt, fällt nur die
  Spalte weg, und die Zeile wird geändert.
- **Haftender Hinweis:** beginnt mit `Zeile {art} {schluessel} hat einen ungültigen Zeitpunkt`.
  `abgleich::hinweise_fortschreiben` erkennt ihn als haftend, wie „ist zu groß“. Er gilt als
  erledigt, sobald die Zeile in `Ergebnis::erledigt` steht.
- **Kopf:** `einsatz` hat keine Pflichtspalte ohne Vorgabe. Der Kopf wird also immer übernommen,
  höchstens mit leeren oder lokal behaltenen Zeitpunkten.

## Wächter (Tests)

1. **Jede TEXT-Spalte einer gespiegelten Tabelle, deren Name nach Zeit klingt**
   (`zeit`, `datum`, `seit`, `bis`, `von`, `_ab`, `_at`, `frist`, `termin`, `uhr`), ist
   Zeitspalte oder steht in `KEINE_ZEITPUNKTE`.
2. **Jede Spalte mit Vorgabe `datetime('now')`/`strftime(…'now')` ist Zeitspalte.** Die Vorgabe
   wird aus dem Schema gelesen.
3. **Die Demo-Daten aller Lagen bestehen die Prüfung:** Der Test spielt jede `DemoLage` ein und
   prüft jeden Wert jeder Zeitspalte jeder gespiegelten Tabelle. Damit verwirft die Prüfung keine
   echten Daten.
4. **Keine veralteten Einträge:** Jeder Eintrag in `ZEITPUNKTE_OHNE_ENDUNG`, `KEINE_ZEITPUNKTE`
   und `ZAHLEN` nennt eine Spalte, die es in einer gespiegelten Tabelle gibt.

## Verhalten, das Tests festhalten

- Ein neuer Spiegel mit `abgeschlossen_at = '+262142-12-31 00:00:00'` bzw.
  `retention_bis = '2026-11-01T00:00:00'` speichert `NULL`. Am Spiegel steht ein Hinweis.
  Das ist das Akzeptanzkriterium der Aufgabe.
- Ein vorhandener Spiegel mit gültigem `retention_bis` bekommt einen ungültigen: Der Wert wird
  `NULL`.
- `einsatz.begonnen_at` ungültig bei Neuanlage: Die Vorgabe gilt. Bei Änderung: Der alte Wert
  bleibt.
- Ein neuer ETB-Eintrag mit ungültiger `ereigniszeit` wird nicht angelegt. Der Stand rückt vor,
  und der haftende Hinweis bleibt, bis derselbe Eintrag gültig kommt. Ein vorhandener behält seine
  `ereigniszeit`.
- `retention_dauer_tage = 1_000_000_000` und `schichtplan_min_ruhe_min = i64::MAX` werden nicht
  übernommen.
- `''` in `einsatz.angelegt_at` bleibt gültig.

## Regel (neu in `src/AGENTS.md`, „Spiegel und Anträge“)

> **Zeitpunkte und Zahlen der Gegenstelle prüft die Übernahme** (LLH-2339, `spiegel::werte`):
> Eine Zeitspalte nimmt nur `zeit::ist_gespeicherter_zeitpunkt` an. Ein ungültiger Wert wird in
> einer nullbaren Spalte leer und gilt in einer Pflichtspalte als nicht geliefert, beides mit
> Hinweis am Spiegel. Eine neue Zeitspalte ohne Endung `_at`/`_seit`/`_bis` steht in
> `ZEITPUNKTE_OHNE_ENDUNG`, ein Text, der nur so heißt, in `KEINE_ZEITPUNKTE`. Eine Zahl, die in
> eine Zeitrechnung geht, steht mit dem Prüfer der API in `ZAHLEN`. Wächter: die Tests in
> `spiegel::werte`.

## Nachtrag nach dem Review (01.12.2026)

Eine Zeile mit verworfenen Werten kann danach an der Datenbank scheitern: an einer `CHECK`-Bedingung
über die geleerte Spalte (etwa `einsatz_kraft_zeitachse`: `gestrichen_at` und `streichgrund` nur
zusammen) oder an einem Upsert, dem die `NOT NULL`-Spalte fehlt (`einsatz_unterkunft_richtwert`,
SQLite prüft `NOT NULL` vor dem Konflikt). Sie käme sonst in jedem Takt wieder. Sie wird behandelt
wie eine neue Zeile ohne gültigen Pflicht-Zeitpunkt: Die bisherige Fassung bleibt, der Hinweis
haftet, der Stand rückt vor. Der Kopf hat keine solche Bedingung.

Offen als Folgeaufgabe: Zeilen, die auf eine so ausgelassene (oder „zu große“) Zeile verweisen,
warten mit „Bezug fehlt“ und halten den Stand fest, bis der Führer die ausgelassene Zeile ändert.

## Dem Builder überlassen

- Name und genaue Schnittstelle des Moduls, Wortlaut der Hinweise.
- Ob die Wächter-Tests auf der Referenz-Datenbank (`db::referenz_pool`) oder dem Test-Pool laufen.
- Der Umgang mit einem Überlauf je Stelle in Ziel 6.
