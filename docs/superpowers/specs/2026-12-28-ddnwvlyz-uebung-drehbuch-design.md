# Drehbuch (Trainingsmodus 2/11)

Zunder: LLH-2716, Teil 2 von 11 des Epics LLH-2714 „Trainingsmodus“. Baut auf Teil 1 (LLH-2715,
Übung und Übungsuhr, PR #2388) auf. Der Ansatz des Epics (Regie im Server, gespielte Stelle als
interne Gerätekopplung, Sperre auf Einsatzart Übung) ist am 28.12.2026 freigegeben; dieses
Dokument legt nur das Drehbuch fest.

## Wozu

Teil 3 (Regie) spielt Einlagen zur Übungszeit ein, Teile 5–7 spielen Stellen nach einem
Ablaufmodell, Teil 10 wertet je Einlage aus. Alle brauchen dasselbe: ein Drehbuch, das die
Organisation vorbereitet, mit anderen Gruppen tauscht und beim Vorbereiten einer Übung auf die
Stellen des Einsatzes legt. In diesem Teil entsteht das Drehbuch als Stammdatum mit Editor,
Datei-Austausch und je einem Beispiel für die Übungslagen; abgespielt wird noch nichts.

## Ziele

- Drehbücher je Organisation: Kopf, Besetzung (Rollen), Einlagen.
- Editor in der App (Stammdaten → „Drehbücher“).
- Aus- und Einlesen als JSON-Datei mit Formatkennung und Version; eine andere Organisation liest
  ein ausgelesenes Drehbuch unverändert ein.
- Beim Vorbereiten einer Übung ein Drehbuch wählen und seine Rollen den Stellen des Einsatzes
  zuordnen; die Übung hält eine Abschrift des Drehbuchs fest.
- Beispiel-Drehbuch je Übungslage (Starkregen, Stadtfest) im Demo-Import.

## Nichtziele

- Abspielen, Zeitleiste, Sprechzettel, Regieplan (Teil 3).
- Bedeutung und Felder der Ablaufmodell-Werte je Stellenart (Teile 5–7). Hier werden sie nur
  getragen.
- Prüfen, ob die erwartete Reaktion erfüllt ist (Teil 10).

## Antiziele

- Übende lesen das Drehbuch vor oder während der Übung mit (Spoiler).
- Ein Drehbuch, das nach dem Aus- und Einlesen anders aussieht.
- Eine laufende Übung, die sich ändert, weil jemand das Drehbuch in den Stammdaten bearbeitet.

## Ansätze für die Ablage

1. **Ein JSON-Dokument je Drehbuch (gewählt).** Tabelle `uebung_drehbuch` mit Bezeichnung und
   `inhalt` (das Dokument in kanonischer Form, geprüft in Rust). Datei, Speicher und Verteilung
   an den ELW sind dasselbe Format; Speichern ist ein Vollersatz. Einlagen haben keine eigene
   Zeile in den Stammdaten, erst in der Übung (unten).
2. **Tabellen für Kopf, Rollen, Einlagen.** Feiner, aber jede Feldänderung des Formats braucht
   Migration, Unterlisten der Stammdaten-Verteilung und eine Übersetzung Datei ↔ Zeilen, die
   genau das „unverändert“ gefährdet. Verworfen.
3. **Drehbuch nur als Datei, nicht gespeichert.** Kein Editor, keine Auswahl beim Vorbereiten.
   Fällt gegen den Auftrag. Verworfen.

## Entwurf

### Dateiformat (Version 1)

Feldnamen englisch wie die API, Inhalte deutsch:

```json
{
  "format": "lifeline-hub/drehbuch",
  "version": 1,
  "title": "Starkregen Musterstadt – Abend der Pegelspitze",
  "description": "90 Minuten, Funk über die Regie, für I&K-Gruppe ab 4 Personen",
  "seed": 4711,
  "cast": [
    { "role": "UHS 1", "kind": "uhs", "suggest": "UHS Festplatz", "model": {} },
    { "role": "Einheit 1", "kind": "einheit", "model": {} },
    { "role": "Leitstelle", "kind": "leitstelle", "model": {} }
  ],
  "injects": [
    {
      "at_ms": 300000,
      "channel": "funk",
      "from": { "role": "UHS 1" },
      "to": "Einsatzleitung",
      "text": "UHS 1 an Einsatzleitung: drei Verletzte aus dem Bühnenbereich aufgenommen …",
      "expect": ["etb", "meldung"],
      "expect_note": "Lage an UHS 1 bestätigen",
      "note": "Nur vorlesen, wenn die EL schon besetzt ist"
    }
  ]
}
```

- `format` und `version` sind Pflicht; eine andere Kennung oder eine höhere Version weist das
  Einlesen mit 422 ab („Drehbuch-Version 2 kennt dieser Server noch nicht“).
- `cast[].kind`: `uhs`, `einheit`, `leitstelle` (die ersten gespielten Stellen des Epics). `role`
  ist der Name im Drehbuch, eindeutig im Drehbuch. `suggest` ist optional: Name der Stelle, die
  beim Zuordnen vorgeschlagen wird, wenn der Einsatz eine gleichnamige hat.
- `cast[].model`: ein JSON-Objekt mit den Werten des Ablaufmodells. Dieser Teil trägt es
  unverändert (auch unbekannte Schlüssel), die Teile 5–7 legen Felder und Vorgaben fest.
- `injects[].channel`: `funk`, `telefon`, `melder`, `fax`, `digital`.
- `injects[].from`: entweder eine Rolle der Besetzung (`{ "role": … }`) oder ein freier Absender
  ohne Stelle (`{ "name": "Polizei" }`, für Anrufer, Polizei, Presse).
- `injects[].to`: freier Empfänger, optional (Vorgabe in der Oberfläche „Einsatzleitung“).
- `injects[].expect`: erwartete Reaktionen aus einer festen Liste, damit Teil 10 sie prüfen kann:
  `etb` (ins ETB), `meldung` (als Meldung erfassen), `auftrag`, `nachforderung`, `lagekarte`.
  Dazu `expect_note` als freier Satz.
- `injects[].note`: Regie-Notiz, nie für Übende sichtbar.
- **Kanonisch:** Der Server schreibt das Dokument immer in derselben Form zurück (Felder in
  fester Reihenfolge, Einlagen nach `at_ms`, bei Gleichstand in Eingabereihenfolge, leere
  optionale Felder weggelassen). Darum ist Auslesen → Einlesen → Auslesen bytegleich, auch über
  Organisationen hinweg. Eine Datei enthält keine ids, keine Organisation, keine Personen.

Grenzen (alles 422 mit Feldangabe): Titel 1–120 Zeichen, eindeutig je Organisation;
Beschreibung ≤ 2.000; höchstens 30 Rollen, Rollenname 1–40; höchstens 500 Einlagen;
`at_ms` 0 bis 30 Tage (Grenze der Übungsuhr); Wortlaut 1–2.000; Empfänger ≤ 120; Regie-Notiz
und `expect_note` ≤ 1.000; `model` ≤ 8 KB; Datei ≤ 1 MB; `seed` 0 bis 2^53 (in JSON-Zahlen
genau darstellbar), fehlt er, setzt der Server beim Speichern einen festen Wert.

### Ablage

Neue Tabelle `uebung_drehbuch` (Migration ab 0491): `id`, `org_id`, `bezeichnung` (= Titel,
UNIQUE je Org), `inhalt` (kanonisches JSON), `demo_import_id` (Marke des Demo-Imports wie bei
den übrigen Demo-Stammdaten), `angelegt_at`, `geaendert_at`, `geaendert_von`.

Modul `crates/lifeline-einsatz/src/uebung/drehbuch/` neben dem Übungsmodul aus Teil 1: Typen
mit `serde` (`deny_unknown_fields` außer in `model`), Prüfung, kanonische Form, Repo.

**Verteilung an den ELW:** neue Stammdatenart `UebungDrehbuch` (Spalten `bezeichnung`,
`inhalt`, natürlicher Schlüssel `bezeichnung`) mit ihren Triggern. Wird eine Übung am ELW
geführt, hat er die Drehbücher des Hubs; dort sind sie wie alle Stammdaten vom Hub nur lesbar.

### Rechte und Spoiler

- **Lesen und Schreiben in den Stammdaten:** System-Admin und Führungskraft der Org
  (`darf_admin_bereich`), nicht jedes Mitglied, damit Übende das Drehbuch nicht vorher lesen.
  Abweichung von den übrigen Stammdaten (Schreiben nur System-Admin): Drehbücher schreibt meist
  die Übungsleitung der Gruppe, die selten System-Admin ist.
- **Beim Vorbereiten:** Wer im Einsatz „Übung leiten“ hat, liest über die Übungsroute die Liste
  der Drehbücher (Titel, Beschreibung, Rollen, Zahl der Einlagen, Dauer), nicht die Einlagen.
- Die Abschrift in der Übung liest in diesem Teil niemand außer dem Server; ihre Anzeige kommt
  mit der Regie (Teil 3), ebenfalls nur mit „Übung leiten“.

### Routen

- `GET /api/exercise-scripts` (Liste mit Kopf und Zählern), `POST` (anlegen aus Dokument),
  `GET /{id}` (ganzes Dokument), `PUT /{id}` (Vollersatz), `DELETE /{id}`.
- Auslesen ist `GET /{id}` mit `Content-Disposition` über `?download=1`; Einlesen ist `POST` mit
  dem Dateiinhalt. Ein Titel, den es schon gibt, antwortet 409; die Oberfläche bietet dann an, den
  Titel vor dem Einlesen zu ändern.
- `GET /api/incidents/{id}/exercise/scripts` für das Vorbereiten (Gate „Übung leiten“).
- Wörter `exercise-scripts`, `scripts` ins Glossar `scripts/api-routen-woerter.tsv`.

### Zuordnung beim Vorbereiten

`POST /api/incidents/{id}/exercise` (aus Teil 1) bekommt einen optionalen Body
`{ "script_id": 3, "cast": [{ "role": "UHS 1", "uhs_id": 12 }, { "role": "Einheit 1",
"unit_id": 40 }] }`. Ohne Body bleibt es die Übung ohne Drehbuch aus Teil 1.

- Jede Rolle `uhs` bzw. `einheit` braucht genau eine Stelle dieser Art im Einsatz, jede Stelle
  höchstens eine Rolle; `leitstelle` bekommt keine (es gibt kein Leitstellen-Gerät). Fehlt eine
  Zuordnung oder passt sie nicht, 422 mit der Rolle.
- Solange die Übung `vorbereitet` ist, ändert `PUT …/exercise/cast` die Zuordnung. Nach dem
  Start steht sie; gespielt oder besetzt je Stelle schaltet Teil 4.
- Die Übung hält fest: `uebung.drehbuch_id` (Herkunft, `ON DELETE SET NULL`) und
  `uebung.drehbuch` (Abschrift des Dokuments). Dazu Zeilen `uebung_rolle` (Rolle, Art,
  `uhs_id` oder `einsatz_einheit_id`) und `uebung_einlage` (Nummer, `at_ms`, Weg, Absender,
  Wortlaut …), damit Teil 3 und Teil 10 einen Zustand und Ereignisse je Einlage daranhängen.
- Alle drei sind Einsatztabellen: gespiegelt (Trigger in derselben Migration, Verweise auf UHS
  und Einheit übersetzt der Spiegel wie bei anderen Tabellen), in der Schwärzungsliste ohne
  Personenbezug, geschrieben nur hinter `check_uebungseinsatz`.

### Oberfläche

- **Stammdaten → Drehbücher** (neuer Reiter, sichtbar für Admin und Führungskraft): Liste mit
  Titel, Rollen, Einlagen, Dauer; Knöpfe „Neues Drehbuch“, „Einlesen“; je Zeile „Bearbeiten“,
  „Auslesen“, „Löschen“.
- **Editor** als eigene Seite (`/stammdaten/drehbuecher/{id}`) wie die Einheiten-Vorlagen: Kopf
  (Titel, Beschreibung, Startwert), Besetzung (Rolle, Stellenart, Vorschlag), Einlagen als
  Tabelle nach Übungszeit (T+mm:ss, Weg, Absender, Wortlaut gekürzt, erwartete Reaktionen),
  Bearbeiten je Einlage im Dialog. Hinweis im Editor: nur erfundene Orte, Namen und Funkrufnamen.
  Speichern als Ganzes; ungespeicherte Änderungen hält ein Verlassen-Hinweis.
- **Vorbereiten im Paneel „Übung“** (Einsatzdaten, aus Teil 1): Auswahl „ohne Drehbuch“ oder ein
  Drehbuch, dann je Rolle eine Auswahl der UHS bzw. Einheiten des Einsatzes, vorbelegt über
  `suggest` und gleiche Namen. Nach dem Vorbereiten zeigt das Paneel Drehbuch und Zuordnung.
- Das Aussehen von Liste und Editor entsteht vor dem Bau als Entwurf auf dem Design System
  (`frontend/AGENTS.md`, „Größere UI-Entwürfe“) und kommt als Bild in den PR.

### Beispiel-Drehbücher

Zwei Dateien im Repo (`crates/lifeline-fachmodule/src/demo/drehbuch_starkregen.json`,
`…_stadtfest.json`) im Dateiformat, per `include_str!` eingelesen, also durch denselben Prüfweg
wie jede Datei. Der Demo-Import legt je Lage das Drehbuch an (oder benutzt ein gleichnamiges mit)
und markiert es; Entfernen löscht es. Rollen mit `suggest` auf die Stellen der Lage (Stadtfest:
UHS Festplatz, Streifen, Leitstelle; Starkregen: Einheiten und Leitstelle), etwa 12–15 Einlagen
über 60–90 Minuten, Wortlaut erfunden. Gepinnte Zahlen der Import-Tests werden nachgezogen.

## Tests (Akzeptanz)

- Auslesen in Org A, Einlesen in Org B, Auslesen in B: bytegleich (Akzeptanz des Tickets).
- Kanonische Form: vertauschte Felder und unsortierte Einlagen ergeben dieselbe Datei.
- Prüfung: unbekannte Formatkennung, Version 2, unbekannter Weg, Absender-Rolle ohne Besetzung,
  doppelte Rolle, Grenzen → 422 mit Feld.
- Rechte: Mitglied ohne Admin/Führungskraft 403 auf Stammdaten-Routen; „Übung leiten“ liest die
  Auswahlliste ohne Einlagen.
- Vorbereiten mit Drehbuch: Abschrift, Rollen und Einlagen angelegt; fehlende oder doppelte
  Zuordnung 422; Realeinsatz 422 (Prüfpunkt); Bearbeiten des Drehbuchs danach ändert die Übung
  nicht.
- Stammdaten-Verteilung: Drehbuch kommt am ELW an und ist dort schreibgeschützt.
- Demo: beide Beispiel-Drehbücher bestehen die Prüfung, Import legt sie an, Entfernen löscht sie.
- Vitest: Liste, Editor (Einlage anlegen, sortiert, Hinweis), Einlesen mit 409, Vorbereiten mit
  Zuordnung.

## Dem Umsetzenden überlassen

Aufteilung von Repo und Handlern, Texte der Rückfragen, Wortlaut der Beispiel-Drehbücher,
Testaufteilung auf Bündel.
