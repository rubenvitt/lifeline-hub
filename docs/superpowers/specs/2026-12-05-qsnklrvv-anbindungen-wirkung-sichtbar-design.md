# Anbindungen: sichtbar machen, was heute wirkt (LLH-2335)

Zunder: https://zunder.rubeen.dev/#/aufgabe/qsnklrvvba2jtq6ojfims873 (LLH-2335) · Stand: 05.12.2026 ·
Anlass: Neuerzeugung des Einarbeitungs-Leitfadens (LLH-2318) · Nachbarn: LLH-1192 (Alarmübernahme,
Einsatzvorschlag), LLH-2097 (Veranstaltungen-Abruf), LLH-2317

## Absicht

Vor der Beta soll ein Admin in der Verwaltung nichts wählen können, dessen Wirkung er nicht
erkennen kann. Heute kann er zwei Rechte an eine Anbindung vergeben, die nichts öffnen, und
Veranstaltungen abrufen lassen, die niemand zu sehen bekommt. Testende halten beides für Fehler.

## Abgestimmt am 05.12.2026 (Checkpoint)

1. **Rechte ohne Weg (Variante a):** „Alarmmeldungen einliefern“ und „Positionen einliefern“
   bleiben in „Anbindung anlegen“ sichtbar, sind aber gesperrt, mit Grund und Verweis auf den
   Einwurf-Zugang. Verworfen: b) ausblenden (wer das Recht aus der Doku eines Fremdsystems kennt,
   sucht es vergeblich), c) wählbar mit Kennzeichen (vergibt weiter ein Recht ohne Wirkung).
2. **Abgerufene Veranstaltungen (Variante a):** eine eigene, rein lesende Liste in der Ansicht
   des Adapters. Verworfen: b) nur kennzeichnen (dann bleibt unprüfbar, ob der Abruf überhaupt
   etwas bringt), c) die Art aus der Auswahl nehmen (bestehende Adapter liefen ohne Erklärung
   weiter, und die Anbindung an die IUK-Suite ließe sich vor LLH-1192 nicht testen).

## Befund (Stand `alpha` `00b9c81d`)

- Bei Anbindungen (JWT unter `/api/v1/`) öffnen `alarmmeldungen:write` und `positionen:write`
  keine Route. Alarme und Positionen kommen nur über **Einwurf-Zugänge** herein (Tabelle
  `einwurf_zugang`, dieselben Wire-Namen als Zweck). Das Panel „Einwurf-Zugänge“ steht auf
  derselben Seite unter den Anbindungen.
- Wirksam sind heute `lage:read`, `einsaetze:read`, `events:read`, `rechner:use`,
  `meldungen:write`.
- Von den Adapter-Arten hat nur `veranstaltungen_abruf` keine sichtbare Wirkung. Die Daten liegen in
  `veranstaltung_extern`; `veranstaltung_extern::repo::load_for_adapter` liest sie schon nach
  Beginn sortiert, aber keine Route ruft es.

## Ziele

1. In „Anbindung anlegen“ und beim Bearbeiten einer Anbindung sind Rechte ohne Weg nicht neu
   wählbar; eine Zeile unter der Auswahl nennt den Grund und den Einwurf-Zugang.
2. Eine bestehende Anbindung, die ein solches Recht schon trägt, behält es und kann es abwählen.
   Wo ihre Rechte angezeigt werden (Zeile der Liste, Ansicht), steht daneben „ohne Wirkung“.
3. Die Ansicht eines Adapters der Art „Veranstaltungen (Schnittstelle v1)“ zeigt das Paneel
   „Abgerufene Veranstaltungen“ mit dem letzten Stand jeder Veranstaltung.
4. Das Kapitel `docs/anwender/kapitel/anbindungen.md` beschreibt beides; die Sätze „Mit den
   übrigen Rechten prüft ein Fremdsystem bisher nur seine Anmeldung“ und „Eine Ansicht der
   abgerufenen Veranstaltungen gibt es in der App nicht“ entfallen bzw. werden ersetzt.

## Nicht-Ziele

- **Kein Einsatzvorschlag, kein „Einsatz daraus anlegen“** aus einer Veranstaltung — LLH-1192.
- **Kein neuer Weg** für `alarmmeldungen:write` oder `positionen:write` an Anbindungen.
- **Keine Serverprüfung**, die diese Rechte beim Anlegen ablehnt: der Wert bleibt im Enum
  (Stabilitätszusage v1), Bestand bleibt gültig, und die Verwaltung schreibt nur über die
  Oberfläche. Die Sperre ist eine Auskunft der Oberfläche, keine Berechtigung.
- **Keine Änderung an der Auswahl der Adapter-Arten:** nach Ziel 3 hat jede Art eine sichtbare
  Wirkung.
- Kein Filtern, Suchen oder Bearbeiten in der Liste der Veranstaltungen.

## Anti-Ziele

- Die Sperre darf eine bestehende Anbindung nicht verändern oder beim Speichern still ein Recht
  entfernen (nur der Admin wählt ab).
- Die Liste darf nicht wie ein Einsatzvorschlag aussehen, keine Aktion je Zeile.

## Entwurf

### Teil 1 — Rechte ohne Weg (nur Frontend)

- **Eine Quelle:** in `frontend/src/api/anbindungen.ts` neben `SCOPE_TEXT` ein vollständiges
  `SCOPE_WIRKT: Record<Scope, boolean>`; ein neuer Scope aus dem Backend bricht den Typecheck, bis
  jemand einträgt, ob er wirkt. Dazu `scopeWirkt(scope: string)` für Wire-Werte (unbekannt → wie
  bisher nur Text, keine Markierung).
- **`RechteAuswahl`** (`AnbindungDialoge.tsx`): ein Recht ist gesperrt, wenn es nicht wirkt **oder**
  die Instanz am Hub hängt (bestehende Regel), jeweils außer es steht in `behalten`. Unter der
  Gruppe steht, sobald mindestens ein Recht wegen fehlender Wirkung gesperrt ist, eine Zeile
  (`data-lfh="anbindung-rechte-ohne-weg"`), Wortlaut als Vorschlag:
  „Alarmmeldungen einliefern“ und „Positionen einliefern“ öffnen bei einer Anbindung noch nichts.
  Alarme und Positionen liefert ein Fremdsystem heute über einen Einwurf-Zugang (weiter unten auf
  dieser Seite).
  Die Namen kommen aus `SCOPE_TEXT`, nicht als fester Text. Am Hub steht zusätzlich die bisherige
  Zeile.
- **`RechteText`:** hinter einem Recht ohne Wirkung „(ohne Wirkung)“ in der schwachen Farbe, an
  Liste und Ansicht gleich.

### Teil 2 — Abgerufene Veranstaltungen

**Backend**

- Route `GET /api/admin/adapter/{id}/planned-events` in `src/routes/adapter.rs`, gebaut wie
  `list_versuche`: `darf_admin_bereich()` (System-Admin und Führungskraft), Adapter über
  `repo::load_in_org` (Org-Isolation, fremde ID → 404). Ein Adapter anderer Art liefert eine leere
  Liste, kein Fehler. Antwort aus `veranstaltung_extern::repo::load_for_adapter`, nach Beginn.
- Neues Glossarwort `planned-events	Veranstaltungen` in `scripts/api-routen-woerter.tsv`
  (`events` ist schon „Ereignisse“ der API v1).
- Neuer Response-Typ `VeranstaltungAnzeige` mit englischen Wire-Feldern (neuer Typ, AGENTS.md
  „Bezeichner-Sprache“): `id` (Kennung der Quelle), `name`, `kind`, `status`, `location`,
  `organizer`, `remark`, `starts_at`, `ends_at`, `changed_at`. `kind` und `status` sind die
  bestehenden `wire_enum!`s `VeranstaltungsArt` und `VeranstaltungsStatus` mit ihren deutschen
  Werten (Grenzwerte bleiben); sie bekommen `ToSchema`. `org_id`, `adapter_id`, `fingerabdruck`
  gehen nicht hinaus.
- Typ-Codegen nachziehen (`scripts/check-typ-codegen.sh`, beide generierten Dateien), Route in
  `api_doc.rs`.

**Frontend**

- `loadAdapterVeranstaltungen(id)` neben `loadAdapterVersuche`; Query-Key
  `globalKeys.adapterVeranstaltungen(id)` mit Eintrag in der Liste der Keys ohne Ereignis
  (wie `adapterVersuche`: Abruf alle 30 s, kein Ereignis je Lauf).
- In `AdapterAnsicht` für `adapter.art === 'veranstaltungen_abruf'` (wie schon `stammdaten_abruf`
  und `matrix`) das Paneel **„Abgerufene Veranstaltungen“** über dem Verlauf, Zahl im Titel:
  - Kopfzeile, Vorschlag: „Letzter Stand jeder Veranstaltung aus der liefernden Anwendung. Ein
    Einsatz entsteht daraus nicht.“
  - Je Veranstaltung eine Zeile: Zeitraum (Beginn–Ende in der Anzeigezone, `frontend/src/anzeige/`),
    Name, Art, Status, Ort, Veranstalter; Bemerkung als zweite, schwache Zeile, wenn vorhanden.
  - „abgesagt“ und „entfernt“ sind als Status sichtbar abgesetzt (Name gedämpft), damit eine
    Absage nicht wie ein geplanter Dienst wirkt.
  - Leer: „Noch keine Veranstaltung abgerufen.“ Fehler beim Laden wie im Verlauf.
  - Klartexte für Art und Status als vollständige `Record`s im Frontend.

### Doku

- `anbindungen.md`, Abschnitt „Rechte“: die beiden Rechte als „noch ohne Weg, in der Auswahl
  gesperrt“ beschreiben, mit Verweis auf Einwurf-Zugänge; Bestand behält sie, markiert „ohne
  Wirkung“.
- Abschnitt „Abgerufene Veranstaltungen“: das Paneel beschreiben, wer es sieht, was „entfernt“
  heißt, und dass daraus noch kein Einsatz wird.
- Bilder nach `docs/anwender/AGENTS.md` (ob das Kapitel ein Bild des Paneels braucht, entscheidet
  die dortige Regel).

## Was dem Bauenden bleibt

- Genaue Anordnung und Dichte der Zeilen im Paneel nach `frontend/AGENTS.md` (Gestaltungssprache,
  `Paneel`/`PaneelZeile` wie im Verlauf).
- Tests: Backend-Route (Rechte, Org-Isolation, Sortierung, fremde Art leer), Frontend
  (`RechteAuswahl` gesperrt/behalten/Hinweis, `RechteText`-Markierung, Paneel mit Daten, leer,
  abgesagt).
