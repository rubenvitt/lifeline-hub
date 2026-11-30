# Gegenstelle bestimmt zu viel: Antragskonto und Geocoder-Adresse — Design

Zunder: https://zunder.rubeen.dev/#/aufgabe/esaic10fk1eju0qukw8t1jc9 (LLH-2183)
Stand: 30.11.2026, Lösungsweg am Checkpoint abgestimmt (Punkte 1, 2a, 3a, 4a, 5a, 6a, 7).
Befunde: Security-Review 29.11.2026 (LLH-2165), INST-09 (Hinweis) und AUSG-02 (niedrig).

## Absicht

Eine gekoppelte Instanz setzt heute an zwei Stellen Werte, die lokal mehr bewirken, als die
Vertrauensstufe der Kopplung hergibt:

- **INST-09 · Antragskonto.** `spiegel::antrag::ausfuehren_innen` nimmt `a.konto.gegen_id` in jeder
  Richtung und Kopplungsart an. Geprüft wird nur: Konto aktiv, Org des Einsatzes, kein
  Stellvertreter. Der Antrag läuft dann als dieses Konto durch den Router (`AntragAkteur`). Die
  Route verlangt danach die Einsatzrolle (`EinsatzKontext`, nur aus `einsatz_mitgliedschaft`); eine
  Gegenstelle kann so als jedes **Mitglied** mit passender Rolle Erfassungen anlegen, etwa als
  Einsatzleitung. Ehrlich sendet `gegen_id` nur die meldende Seite einer Standardkopplung
  (`antrag.rs`, Sammeln der Anträge: `stammdaten_fremd` nur bei `meldend`). Sonst sendet der
  Absender `stellvertreter_fremd`, also die echte Konto-ID beim Gegenüber, die ein eigener
  Stellvertreter abbildet. Das kommt praktisch nie vor, weil ein Stellvertreter sich nicht anmeldet
  und keinen Antrag stellt.
- **AUSG-02 · Geocoder-Adresse vom Hub.** `geocoder_url` ist eine verteilte Spalte der Art
  `OrgEinstellungen` (`instanz/stammdaten/art.rs`). Der ELW übernimmt sie ohne
  `ist_gueltige_geocoder_url`, und sein Admin darf sie wegen des Schutz-Triggers nicht ändern. Eine
  LAN-Adresse des Hubs zeigt im Netz des ELW auf einen anderen Rechner; ein böswilliger Hub richtet
  den ELW auf beliebige interne GET-Ziele. Allgemein prüft die Übernahme verteilte
  Org-Einstellungen nicht feldweise.

## Ziele

- Ein Antrag wirkt beim Führer nur als Konto, das Mitglied des Einsatzes ist.
- `gegen_id` zählt nur, wenn die Gegenseite die meldende Seite einer Standardkopplung ist.
- Für jeden ausgeführten Antrag hält der Führer fest, welche Instanz ihn gestellt hat.
- Die Geocoder-Adresse gilt je Instanz; der Hub bestimmt sie am ELW nicht mehr.
- Verteilte Org-Einstellungen durchlaufen bei der Übernahme dieselben Prüfungen wie die API.

## Nicht-Ziele

- Keine Anzeige der Antrags-Herkunft in der Oberfläche (eigene Aufgabe, falls gewünscht).
- Kein Beweis, dass die Person tatsächlich an der Gegenstelle angemeldet ist. Über `vor_ort` kann
  eine Gegenstelle weiter als jedes **Mitglied** des Einsatzes beantragen (Ursprungskennung). Das ist
  das Grundvertrauen einer Direktkopplung; die Herkunftstabelle macht es nachvollziehbar.
- Keine SSRF-Sperre für den Geocoder (Offline-Betrieb braucht Nominatim im LAN, Triage #9 bleibt).
- `abbildung::konto_lokal` (Zuordnung des Erfassers in gespiegelten Zeilen) bleibt unverändert:
  dort ist `gegen_id` auch von der nicht meldenden Seite ehrlich (Stellvertreter, die auf ein Konto
  der empfangenden Seite zurückzeigen), und es geht nur um die Anzeige im schreibgeschützten Spiegel.

## Anti-Ziele

- Ein ehrlicher Antrag darf nicht abgelehnt werden: Der Antragsteller hat am Spiegel eine
  Einsatzrolle (`beantragen` prüft sie), und die Mitgliedschaften sind gespiegelt.
- Ein lokaler Schreibweg darf keine verteilte Spalte am Schutz-Trigger vorbei ändern.
- Ein einzelner Wert, den eine ältere Version am ELW nicht kennt, darf nicht alle Org-Einstellungen
  blockieren.

## Ansätze

**Geocoder (Punkt 4):**

1. **Lokal je Instanz (gewählt).** `geocoder_url` wandert nach `ORG_EINSTELLUNGEN_LOKAL`, Muster
   LLH-2131 (`2026-11-25-tp87hv3e-fremdebenen-lan-elw-design.md`). Passt fachlich: das Netz des ELW
   ist ein anderes als das des Hubs, eine LAN-Adresse vom Hub wäre dort ohnehin falsch.
2. *Bei der Übernahme prüfen und private bzw. Loopback-Hosts verwerfen.* Verworfen: Ein ELW hätte
   offline keinen Geocoder und sein Admin könnte keinen eintragen.

**Antrags-Herkunft (Punkt 3):**

1. **Eigene Tabelle beim Führer (gewählt).** Eine Zeile je ausgeführtem Antrag mit Ergebnis und
   Gegenstelle. Unabhängig vom Lebensende der Kopplung, ohne Eingriff in gespiegelte Tabellen.
2. *Spalte an jeder Zielzeile (ETB, Meldung, Person, Sichtung) mit Anzeige.* Verworfen: vier
   gespiegelte Tabellen, Schwärzung, Akte und Abgleich wären betroffen; für eine Prüfspur zu breit.
3. *Nur `spiegel_antrag_eingang`.* Verworfen: Die Zeile hängt per `ON DELETE CASCADE` an der
   Kopplung und wird bei neu vergebener Antragsnummer ersetzt.

**Ungültiges Feld bei der Übernahme (Punkt 6):**

1. **Feldweise: bisheriger Wert bleibt, Hinweis (gewählt).**
2. *Ganze Zeile verwerfen.* Verworfen: ein unbekannter Wert eines neueren Hubs blockierte alles.

## Entscheidungen (abgestimmt)

### 1. Wann `gegen_id` gilt (INST-09)

In `ausfuehren_innen` wird `a.konto.gegen_id` nur gelesen, wenn die Gegenseite die meldende Seite
einer Standardkopplung ist: `kopplung.richtung() == Some(WirdGemeldet)` **und**
`kopplung.art() == Standard`. Sonst gilt das Feld als nicht gesendet; das Konto ergibt sich wie
heute aus `stammdaten_lokal` (nur wenn hier `meldend`) und danach aus der Ursprungskennung.
Die Bedingung bekommt einen Namen neben `abgleich::uebersetzt` (Gegenstück aus Sicht der
empfangenden Seite); `uebersetzt` selbst bleibt unverändert.

### 2. Nur Mitglieder des Einsatzes (alle Kopplungsarten)

Nach der Auflösung prüft `ausfuehren_innen` zusätzlich zur heutigen Abfrage (aktiv, Org, kein
Stellvertreter), dass das Konto in `einsatz_mitgliedschaft` des Einsatzes steht (jede Rolle). Sonst
Quittung `abgelehnt` mit „Konto ist am Führer nicht Mitglied des Einsatzes.“ Unbekanntes Konto
behält „Konto am Führer unbekannt.“ Die Prüfung gilt für Standard- und Direktkopplung. Ob die Rolle
für die Art reicht, entscheidet weiter die Route.

Einordnung: Ein Nicht-Mitglied scheitert schon heute an der Route (403 → `abgelehnt`, nichts
angelegt). Die Prüfung ist eine zweite Schranke vor dem Router, die nicht davon abhängt, dass jede
künftige beantragbare Route die Rolle verlangt, und sie gibt einen klaren Grund. Der Test hält
deshalb den neuen Grund fest, nicht nur „abgelehnt“; nur so ist er vor der Änderung rot. Die
eigentliche Verengung von INST-09 leistet Entscheidung 1.

### 3. Herkunft eines Antrags

Neue Tabelle (Migration, nächste freie Nummer nach `migrations/AGENTS.md`), Name
`spiegel_antrag_herkunft`, beim Führer:

| Spalte | Inhalt |
| --- | --- |
| `id` | Schlüssel |
| `einsatz_id` | `REFERENCES einsatz(id) ON DELETE CASCADE` |
| `ergebnis_art`, `ergebnis_schluessel` | wie in der Quittung (`AntragQuittung`) |
| `art` | Art des Antrags (`BEANTRAGBAR`) |
| `benutzer_id` | Konto, als das ausgeführt wurde; `REFERENCES benutzer(id) ON DELETE SET NULL` |
| `gegenueber_kennung`, `gegenueber_name` | Kopie aus `instanz_kopplung` zum Zeitpunkt |
| `kopplung_art` | `standard` / `vor_ort` |
| `fremde_antrag_id` | Antragsnummer bei der Gegenstelle |
| `ausgefuehrt_at` | UTC, `zeit::FORMAT` |

Kein Fremdschlüssel auf `instanz_kopplung`: die Spur überlebt das Ende der Kopplung. Geschrieben
wird nur bei `uebernommen`, in derselben Transaktion wie der Eintrag in `spiegel_antrag_eingang`
(`ausfuehren`, `write_retry!`). Eine zweite Zustellung desselben Antrags (gleicher Fingerabdruck)
schreibt keine zweite Zeile. Der Weg „eigener Antrag nach Führungswechsel“ schreibt nichts (keine
fremde Instanz). Einordnung für die Wächter: nicht gespiegelt („Herkunft eines ausgeführten
Antrags; bleibt beim Führer“, `spiegel::art`), in der Schwärzungs-Registry als Prüfspur behalten
(keine Personendaten Betroffener; Strategie nach Registry-Regeln), Lebensende über die Kaskade
am Einsatz.

### 4. Geocoder je Instanz (AUSG-02)

- `art.rs`: `geocoder_url` aus den Spalten der Art `OrgEinstellungen` in `ORG_EINSTELLUNGEN_LOKAL`
  (Kommentar: Netz der Instanz, LLH-2183). Der Hub liefert sie nicht mehr; ein älterer Hub, der sie
  noch sendet, wird ignoriert (`werte_liste` liest nur die Spalten der Art).
- Migration: `org_einstellungen_schutz_u` neu ohne `OLD.geocoder_url IS NOT NEW.geocoder_url`. Der
  Wächter `schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte` und
  `jede_spalte_der_org_einstellungen_ist_verteilt_oder_lokal` halten Liste und Trigger gleich.
- Neuer Schreibweg `PUT /api/org-settings/geocoder` (Segment nach Glossar
  `scripts/api-routen-woerter.tsv`; fehlt `geocoder`, kommt es dazu), `AdminUser`, Body
  `{ "url": string | null }`, Antwort wie `GET /api/org-settings`. Prüfung wie heute
  (`bereinige`, `ist_gueltige_geocoder_url`, sonst 400). UPSERT nur von `geocoder_url`,
  `geaendert_at`, `geaendert_von` in `BEGIN IMMEDIATE`, wie `save_fremdebenen_lan`; geht auch an
  einer Zeile vom Hub.
- Ein Schreibweg je Spalte: `geocoder_url` fällt aus `OrgEinstellungenUpdate` und aus dem UPSERT
  von `einstellungen::speichern`. Der Response-Typ behält das Feld.
- Ein schon vom Hub übernommener Wert bleibt stehen (Punkt 5a); ab jetzt ändert ihn der Admin des
  ELW.
- `docs/security/codeql-triage.md` #9: zweiter Schreibweg über die Stammdaten-Übernahme genannt,
  seit LLH-2183 geschlossen (Wert je Instanz, nur über die Admin-Route).

### 5. Feldweise Prüfung der übrigen Org-Einstellungen

In `stammdaten::uebernehmen` vor dem `upsert` der Art `OrgEinstellungen` (neben den Sonderfällen
für Konten): jedes verteilte Feld läuft durch denselben Prüfer wie in
`routes::org_einstellungen::setzen` (`ist_gueltige_zeitzone`, `…_zeitdarstellung`,
`…_einheiten_system`, `…_koordinatenformat`, `…_nummer_praefix` für die vier Präfixe,
`…_frist_min` für die drei Fristen, `…_retention_dauer` für Aufbewahrung und Nachbereitung,
`…_skelett_dauer`; `auto_etb_eintraege`, `ortung_im_einsatz`, `ortung_personen` nur 0/1,
`ortung_personen = 1` nur mit `ortung_im_einsatz = 1`; `ortung_bestaetigt_at` ein Zeitpunkt nach
`zeit::FORMAT` oder leer). `null` ist gültig, wo die API `None` annimmt und die Spalte `NULL`
erlaubt. Ein ungültiger Wert wird durch den bisherigen lokalen Wert ersetzt, ohne Zeile durch den
Standard der Spalte (`ortung_im_einsatz`, `ortung_personen`: 0, beide `NOT NULL`; sonst `null`), und
`ergebnis.hinweise` bekommt „Org-Einstellung „<feld>“ vom Hub nicht übernommen: ungültiger Wert.“
Ein Feld, das der Hub gar nicht sendet (älterer Stand), behält ebenso den lokalen Wert bzw. den
Standard, ohne Hinweis. Heute bräche eine solche Lieferung an `NOT NULL` und verwürfe die ganze
Zeile. Die übrigen Felder gehen durch. Die Prüfer kommen an eine Stelle, die API und Übernahme beide rufen, damit sie nicht
auseinanderlaufen (eine Funktion je Feld oder eine Tabelle Feld → Prüfer).

### 6. Regeln

- `src/AGENTS.md`, Instanzkopplung (bei `uebersetzt`): „Ein Antrag läuft beim Führer nur als
  Mitglied des Einsatzes; `gegen_id` zählt nur von der meldenden Seite einer Standardkopplung.
  Jeder ausgeführte Antrag steht in `spiegel_antrag_herkunft`.“
- `src/AGENTS.md`, Stammdaten-Verteilung: „Eine Org-Einstellung mit einer Adresse im Netz der
  Instanz gilt je Instanz (`ORG_EINSTELLUNGEN_LOKAL`). Verteilte Org-Einstellungen prüft die
  Übernahme feldweise mit den Prüfern der API.“

### 7. Oberfläche

`AnzeigeEinstellungen`: Das Feld „Geocoder-URL“ ist für Admins auch bei `vomHub` bedienbar, wie der
Schalter „Fremdebenen“. „Speichern“ schickt den allgemeinen PUT (entfällt bei `vomHub`) und, nur
wenn die URL geändert wurde, den neuen Weg. Hilfetext am Feld ergänzt um „Gilt nur für diese
Instanz.“ Seitenhinweis bei `vomHub` nennt beide Ausnahmen („außer Geocoder und Fremdebenen“).
Anwenderdoku `docs/anwender/kapitel/verwaltung.md` (Ort-Vorschau) entsprechend.

## Tests (Akzeptanzkriterien)

- Antrag über `vor_ort` mit `gegen_id` eines aktiven Kontos der Org, das nicht Mitglied ist →
  `abgelehnt` mit dem neuen Grund (bzw. ohne Ursprungskennung „Konto am Führer unbekannt.“),
  nichts angelegt.
- Antrag der meldenden Seite einer Standardkopplung mit `gegen_id` eines Nicht-Mitglieds →
  `abgelehnt` mit „Konto ist am Führer nicht Mitglied des Einsatzes.“
- Antrag über `vor_ort` mit `gegen_id` eines Mitglieds, aber ohne Ursprungskennung → `gegen_id`
  ignoriert → „Konto am Führer unbekannt.“
- Antrag der meldenden Seite einer Standardkopplung mit `gegen_id` eines Mitglieds → ausgeführt,
  Zeile in `spiegel_antrag_herkunft` mit Gegenstelle und Konto; zweite Zustellung ohne zweite Zeile.
- Übernahme ohne lokale Zeile, Hub sendet die Ortungs-Schalter nicht → Zeile entsteht mit 0,
  übrige Felder übernommen.
- Übernahme einer Org-Einstellung vom Hub mit `geocoder_url` → lokaler Wert unverändert; neue Route
  setzt ihn trotz Hub-Zeile; ungültige URL → 400; allgemeiner PUT ändert ihn nicht.
- Übernahme mit ungültiger `retention_dauer_tage` (0) und gültiger `zeitzone` → Aufbewahrung bleibt,
  Zeitzone übernommen, Hinweis vorhanden.
- Frontend: Geocoder-Feld bei `vomHub` bedienbar, Speichern ruft nur den neuen Weg.

## Dem Umsetzer überlassen

- Namen von Request-Typ, Handler und Hilfsfunktionen (Wurzel-`AGENTS.md`, Bezeichner-Sprache).
- Ob der Typ-Codegen den neuen Request-Typ ausgibt; generierte Dateien gehen mit.
- Admin-Spur für einen Wechsel der Geocoder-URL: wenn `AdminAktion` dafür heute nichts kennt, nicht
  neu einführen (der allgemeine PUT schreibt heute auch keine).
- Genaue Strategie-Konstante der Schwärzungs-Registry und Einordnung in weiteren Wächtern, die eine
  neue Tabelle mit `einsatz_id` verlangen (Akte, Demo-Daten, Archiv); Leitlinie: Prüfspur beim
  Führer, nicht exportiert, nicht gespiegelt.

## Eigene Entscheidungen (ohne Rückfrage getroffen)

- Ein älterer ELW an einem neuen Hub bekommt `geocoder_url` nicht mehr geliefert und setzt sie bei
  der nächsten Lieferung auf leer (öffentliche Vorgabe). Hingenommen in der Alpha; nach dem Update
  trägt der Admin des ELW sie selbst ein.
- `geocoder_url` verlässt den allgemeinen PUT, damit es genau einen Schreibweg gibt (wie LLH-2131).
- Fehlt ein Feld in der Lieferung oder ist es ungültig, gilt der lokale Wert, ohne Zeile der
  Standard der Spalte (nach Gegenlesen: `NOT NULL` der Ortungs-Schalter).
- Die Mitgliedsprüfung (Entscheidung 2) wird als zweite Schranke mit eigenem Grund getestet, weil
  die Route ein Nicht-Mitglied schon heute ablehnt.
