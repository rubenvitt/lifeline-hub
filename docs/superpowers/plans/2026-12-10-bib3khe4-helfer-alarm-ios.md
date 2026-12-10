# Helfer-Alarm iOS Implementation Plan (LLH-2569)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die iOS-Helfer-App empfängt Alarme an der Heimat (Push am Gerät), meldet die Zustellung aus dem Mitteilungsdienst, zeigt eine Alarmseite mit drei Antworten und meldet bei „Komme“ gleich am Einsatz an.

**Architecture:** Entscheidungen im Kern `ios/HelferKern` (neue Datei `Alarme.swift`) gegen die gemeinsamen Fälle `src-tauri/faelle/helfer-alarm.json`; `ios/Helfer` führt nur aus (Modell, Dienste, Seiten). Der Geräteschlüssel zieht mit der Heimat-Adresse in die geteilte Schlüsselbundgruppe, damit der Mitteilungsdienst `delivered` senden kann.

**Tech Stack:** Swift 6, SwiftUI, XCTest, `swift test` (Kern), `scripts/ios/simulator-pruefung.sh` (App), XcodeGen.

**Spec:** `docs/superpowers/specs/2026-12-10-wqcwxcnp-helfer-alarm-apps-design.md` (dazu der Eltern-Entwurf `2026-12-10-wqcwxcnp-helfer-alarmierung-design.md` und ADR-0176).

## Global Constraints

- Regeln: `ios/AGENTS.md`, `ios/Helfer/AGENTS.md`, ADR-0176, ADR-0153, ADR-0101. Logik in den Kern, App dünn.
- Stufe 0 ist erledigt (Commit `26eb973a6`): `helfer-alarm.json` mit `meldung`, `antwort`, `minuten`, `anmelden`, `antwort_folge`, `join_folge`, `sse`, `mitteilung`, `erinnerung`, `texte`. **Die Datei nicht ändern.** Passt ein Fall nicht, abbrechen und den Blocker zurückgeben.
- Neue Testzustände, in genau dieser Reihenfolge am Ende von `Testzustand` (Android hängt dieselben an): `alarmierung`, `alarmierung-hinweis`, `alarm`, `alarm-beantwortet`.
- Feste Texte nur aus `AlarmAnzeige` (Kern), Wortlaut = `texte` in `helfer-alarm.json`; nicht in `Anzeige`/`helfer-einrichtung.json`.
- Wire englisch, wie der Server: `PUT/DELETE api/helper-devices/me/push` (Body wie `Pushanmeldung`: `registration_id`, `token`, `environment`, `key`, `critical_alerts`), `GET api/helper-devices/me/alarms`, `POST …/alarms/{id}/response` (`{"response":…,"minutes":n}`), `POST …/alarms/{id}/delivered` (ohne Body), `POST api/helper-devices/me/test-alarm` (202, 429), `POST …/me/incidents/{id}/join` mit `alarm_id`.
- Geräteschlüssel nur als `Authorization: Bearer`, nur an `api/helper-devices/…`, ohne Weiterleitungen. Nichts davon und kein Alarmtext ins Log.
- Alarme nur im Speicher. Mitteilungsdienst: genau ein Netzaufruf (`delivered`), Mitteilung sofort ausliefern, nicht auf die Antwort warten.
- `…ThisDeviceOnly` für jeden Schlüsselbund-Eintrag; keine Entitlement-Änderung.
- Kein Push, kein PR, kein Zunder-Aufruf, nichts unter `docs/superpowers/` außer dem Abhaken dieses Plans, nichts unter `openspec/`. Bei einer Frage, die nur der Mensch beantworten kann: abbrechen und den Blocker strukturiert zurückgeben.

## Review Focus

- Update ohne Start der App: alter Geräteschlüssel noch außerhalb der Gruppe → der Dienst findet ihn nicht; erwartet: Mitteilung erscheint trotzdem, nur ohne `delivered` (Test in Task 3).
- Heimatwechsel bei eingeschalteter Alarmierung: `DELETE me/push` geht an die **alte** Heimat, bevor die neue gespeichert ist (Test in Task 5).
- Gleichzeitige Antworten (zweimal schnell tippen): nur ein `response` in Flug, kein doppeltes `join` (Test in Task 6).
- Alarm endet, während die Seite offen ist (409 `alarm_ended`): Knöpfe weg, `alarm_beendet` (Test in Task 6).
- Probealarm über Push: kein `delivered`, Tippen öffnet nur Titel/Text ohne Knöpfe (Tests in Task 2 und 4).

---

### Task 1: Kern – Alarm-Typen, Antwort, Folgen, Texte, Testzustände

**Files:**
- Create: `ios/HelferKern/Sources/HelferKern/Alarme.swift`
- Modify: `ios/HelferKern/Sources/HelferKern/Testzustand.swift`
- Test: `ios/HelferKern/Tests/HelferKernTests/GemeinsameFaelle.swift` (neue Klasse `HelferAlarmFaelleTests`), `ios/HelferKern/Tests/HelferKernTests/TestzustandTests.swift`

**Interfaces (Produces):**
- `public struct HelferAlarm: Decodable, Equatable, Sendable` — `id: Int64`, `incidentId: Int64`, `keyword: String`, `location: String?`, `text: String?`, `triggeredAt: String`, `response: String?`, `minutes: Int?` (Decoder mit `.convertFromSnakeCase`, wie `Wire`).
- `public enum Alarmwahl: Equatable, Sendable { case komme, kommeIn(Int), kommeNicht }`
- `public struct Antwortsendung: Encodable, Equatable, Sendable { let response: String; let minutes: Int? }` (nil-Minuten nicht kodieren).
- `public enum Kopplungslage: String { case keine, dieserEinsatz = "dieser_einsatz", andererEinsatz = "anderer_einsatz" }`
- `public enum Antwortfolge: String { case fertig, weg, beendet, entzogen, fehler, wiederholen }`
- `public enum Anmeldefolge: String { case angemeldet, geschlossen, entzogen, wiederholen, fehler }`
- `public enum Alarme` mit
  - `static let minuten: [Int]` = `[5, 10, 15, 30]`
  - `static func sendung(_ wahl: Alarmwahl) -> Antwortsendung?`
  - `static func anmelden(antwort: String, kopplung: Kopplungslage) -> (join: Bool, hinweis: String?)` (Hinweis ist der Text aus `AlarmAnzeige`)
  - `static func antwortfolge(status: Int, grund: String?) -> Antwortfolge`
  - `static func anmeldefolge(status: Int, grund: String?) -> (folge: Anmeldefolge, hinweis: String?)`
  - `static func zustellpfad(alarmId: Int64) -> String` = `"api/helper-devices/me/alarms/<id>/delivered"`
- `public enum AlarmAnzeige` — je Schlüssel aus `texte` eine Konstante in camelCase (`karteTitel`, `schalter`, … `dienstVerbindet`) und `static let alle: [String: String]` (Schlüssel aus der JSON → Wert) für den Test; `static func kommeIn(minuten: Int) -> String` aus `komme_in_minuten`.
- `Testzustand`: `alarmierung`, `alarmierungHinweis = "alarmierung-hinweis"`, `alarm`, `alarmBeantwortet = "alarm-beantwortet"`.

- [x] **Step 1: Tests schreiben** — `HelferAlarmFaelleTests` liest `helfer-alarm.json` über `GemeinsameFaelle.load` und prüft je Abschnitt: `antwort` (Wahl → JSON-Body gleich `erwartet`, `null` → `sendung == nil`), `minuten`, `anmelden`, `antwort_folge`, `join_folge` (Hinweis-Schlüssel über `AlarmAnzeige.alle` auf Text abgebildet), `texte` in beiden Richtungen gleich `AlarmAnzeige.alle`. `TestzustandTests.testDieWerteSindDieDerAndroidApp` um die vier Werte am Ende ergänzen.
- [x] **Step 2:** `swift test --package-path ios/HelferKern --filter HelferAlarmFaelleTests` → FAIL (Typen fehlen).
- [x] **Step 3:** `Alarme.swift` und die Testzustände umsetzen.
- [x] **Step 4:** `swift test --package-path ios/HelferKern` → alles PASS.
- [x] **Step 5:** Commit `feat(helfer-ios): Alarme im Kern (LLH-2569)`.

### Task 2: Kern – Alarm-Nutzlast im Mitteilungsdienst

**Files:**
- Modify: `ios/HelferKern/Sources/HelferKern/PagerNutzlast.swift` (oder neues `AlarmNutzlast` in `Alarme.swift`, Umschlag-Lesen teilen)
- Test: `HelferAlarmFaelleTests` (Abschnitt `meldung`)

**Interfaces (Produces):**
- `public struct AlarmMeldung: Equatable, Sendable { titel, text, thread: String; alarmId, einsatzId: Int64; probe, zustellmelden: Bool }`
- `public enum AlarmNutzlast { static func meldung(klartext: Data) -> AlarmMeldung? }` — `v == 1`, `art` `alarm` (braucht `t`) oder `probe`; Erinnerung `w ≥ 1` setzt `AuftragAnzeige.erinnerung` („Erinnerung · “) davor; Probe nimmt `AlarmAnzeige.probealarmTitel`/`probealarmText`; `thread` = `"alarme-<e>"`.
- `PagerNutzlast` bleibt für `art: auftrag` unverändert.

- [x] **Step 1:** Test für jeden Fall in `meldung` (Klartext UTF-8 → `erwartet` bzw. `nil`).
- [x] **Step 2:** `swift test --package-path ios/HelferKern --filter HelferAlarmFaelleTests` → FAIL.
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** Kern-Tests PASS.
- [x] **Step 5:** Commit.

### Task 3: Geräteschlüssel und Heimat in die geteilte Gruppe

**Files:**
- Create: `ios/Helfer/Gemeinsam/Geraeteschluessel.swift` (nur Helfer-App und Helfer-Mitteilungsdienst binden ihn ein; in `ios/project.yml` den Quellen beider Ziele hinzufügen)
- Modify: `ios/Helfer/App/Dienste/Heimatablage.swift` (liest/schreibt über `Geraeteschluessel`), `ios/Helfer/App/Modell/HelferModell.swift` (Umzug beim Start neben `schutzklasseNachziehen`)
- Test: `ios/HelferTests/` (neu `GeraeteschluesselTests.swift`)

**Interfaces (Produces):**
- `enum Geraeteschluessel` mit `struct Eintrag: Codable { server: URL; schluessel: String }`, `static func lesen() -> Eintrag?`, `static func speichern(_:) throws`, `static func loeschen()`, `static func umziehen()` (alten Eintrag ohne Gruppe lesen → in `LifelineSchluesselbundGruppe` anlegen → erst nach Erfolg den alten löschen; nicht lesbar → nichts tun). Schutzklasse `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`.

- [x] **Step 1:** Tests: speichern/lesen/löschen in der Gruppe; `umziehen` nimmt einen Alt-Eintrag ohne Gruppe mit und löscht ihn danach; zweimal `umziehen` ändert nichts; ohne Alt-Eintrag nichts.
- [x] **Step 2:** `scripts/ios/simulator-pruefung.sh` (bzw. `xcodebuild test` für `HelferTests`) → FAIL.
- [x] **Step 3:** Umsetzen, `Heimatablage` darauf umstellen (Heimat-Adresse bleibt zusätzlich in `UserDefaults`, wo die App sie heute liest).
- [x] **Step 4:** Tests PASS.
- [x] **Step 5:** Commit.

### Task 4: Mitteilungsdienst – Alarm zeigen, Zustellung melden

**Files:**
- Modify: `ios/Helfer/Dienst/Dienst.swift`
- Create: `ios/Helfer/Dienst/Zustellmeldung.swift`
- Test: `ios/HelferTests/AlarmEntschluesselnTests.swift` (Vektoren `nutzlast` aus `helfer-alarm.json`), `ios/HelferTests/ZustellmeldungTests.swift`

**Interfaces:**
- Consumes: `AlarmNutzlast.meldung`, `Alarme.zustellpfad`, `Geraeteschluessel.lesen`.
- Produces: `enum Zustellmeldung { static func anfrage(heimat: URL, schluessel: String, alarmId: Int64) -> URLRequest; static func senden(_:) }` — POST, `Authorization: Bearer`, Timeout 10 s, eigene ephemere `URLSession` mit Delegate ohne Weiterleitung. `userInfo` der Alarm-Mitteilung: `alarm_id`, `incident_id`.

- [ ] **Step 1:** Tests: Entschlüsseln der drei Alarm-Vektoren liefert die `meldung`-Erwartung; `Zustellmeldung.anfrage` hat Methode POST, Pfad aus dem Kern, Bearer, keinen Body; Probe (`zustellmelden == false`) erzeugt keine Anfrage.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** In `Dienst.swift`: `art` alarm/probe → `AlarmNutzlast`; Inhalt setzen (Pagerton/kritisch wie beim Auftrag), bei `zustellmelden` `Zustellmeldung.senden` starten, dann sofort `contentHandler`. Ohne Geräteschlüssel: Mitteilung trotzdem, ohne Meldung. Kopfkommentar „einziger Netzaufruf“.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit.

### Task 5: Schalter, Push am Gerät, Probealarm (Modell und Serververbindung)

**Files:**
- Modify: `ios/Helfer/App/Dienste/Serververbindung.swift`, `ios/Helfer/App/Dienste/Wire.swift`, `ios/Helfer/App/Dienste/Mitteilungen.swift` (zweite Kennung/Schlüssel `Geraetepush`, getrennt von `Pushschluessel`), `ios/Helfer/App/Modell/HelferModell.swift`
- Test: `ios/HelferTests/HelferModellTests.swift`

**Interfaces (Produces, im Modell):**
- `var alarmierungAn: Bool` (UserDefaults, Vorgabe `false`), `func setzeAlarmierung(_ an: Bool) async`, `var alarmierungHinweis: String?` (aus Kern, Reihenfolge: Mitteilungen aus > Push fehlt > kritisch fehlt), `func probealarm() async` mit Meldung `probealarmUnterwegs`/`probealarmWarten`.
- Serververbindung: `meldeGeraetPushAn(_ body: Pushanmeldung)`, `meldeGeraetPushAb()`, `alarme() -> [HelferAlarm]`, `antworte(alarm: Int64, _ s: Antwortsendung) -> Int` (Status), `probealarm() -> Int`; `Beitreten` bekommt `alarmId: Int64?`.
- Regeln: an → Mitteilungsrecht mit `.criticalAlert`, dann `PUT me/push`; neu bei neuem Token und geänderter Critical-Einstellung; aus, Heimatwechsel (an die alte Heimat, vor dem Speichern der neuen), 401, Wechsel auf geteiltes Gerät oder Profil gelöscht → `DELETE me/push`, Kennung/Schlüssel weg, Schalter aus. Karte nur bei freigeschaltetem Handy mit Profil.

- [ ] **Step 1:** Modelltests mit Probe-Serververbindung: Schalter an → `PUT` mit `critical_alerts`; aus → `DELETE`; Heimatwechsel → `DELETE` an alte Heimat zuerst; 401 → Schalter aus; geteiltes Gerät → aus; Probealarm 202/429 → Text.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Umsetzen.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit.

### Task 6: Alarme laden, Alarmseite, Antwort und Anmelden

**Files:**
- Create: `ios/Helfer/App/Seiten/AlarmSeite.swift`
- Modify: `ios/Helfer/App/Modell/HelferModell.swift`, `ios/Helfer/App/Seiten/ZuhauseSeite.swift` (Karte „Alarmierung“, Band „Offener Alarm“), `ios/Helfer/App/HelferApp.swift` (Alarmseite über jeder Phase), `ios/Helfer/App/Dienste/Mitteilungen.swift` (Tippen mit `alarm_id` öffnet die Seite; `willPresent` lädt Alarme)
- Test: `ios/HelferTests/HelferModellTests.swift`

**Interfaces (Produces, im Modell):**
- `var offeneAlarme: [HelferAlarm]`, `var geoeffneterAlarm: Int64?`, `func ladeAlarme() async` (beim Öffnen, im 30-s-Takt von Zuhause, nach Push), `func antworte(_ wahl: Alarmwahl) async`, `func erneutAnmelden() async`, `var alarmMeldung: String?`.
- Ablauf: `response` → `Alarme.antwortfolge`; bei `fertig` → `Alarme.anmelden(antwort:kopplung:)`; bei `join` → bestehendes `beitreten` mit `alarmId`, `target: nil`, `track:` = Ortungsrecht schon erteilt (nie fragen); Folge `Alarme.anmeldefolge`. Nur eine Antwort zur Zeit in Flug.

- [ ] **Step 1:** Modelltests: „Komme“ ohne Kopplung → `response` dann `join` mit `alarm_id`; „Komme in 10“ nach „Komme“ mit Kopplung → kein zweites `join`; gekoppelt an anderem Einsatz → kein `join`, Hinweis; `join` 409 `enrollment_closed` → Hinweis, Antwort bleibt; `join` 503 → `erneut_anmelden` möglich; 409 `alarm_ended` → Alarm weg, `alarm_beendet`; Doppeltipp → ein Aufruf; `track` folgt dem Ortungsrecht.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Umsetzen (Seite: Stichwort, Ort, Text, Zeit, drei Knöpfe, „Komme in …“ mit 5/10/15/30, „Deine Antwort“, beendet ohne Knöpfe; Probealarm-Seite ohne Knöpfe).
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit.

### Task 7: Bilder, Regeln, Prüfung

**Files:**
- Modify: `HelferModell.zeige(_:)` (Beispieldaten für die vier Testzustände), `ios/HelferUITests/StartTests.swift` (je ein `bild(...)`), `ios/Helfer/AGENTS.md` (Abschnitt „Alarme (ADR-0176)“: Gerätepush, geteilter Geräteschlüssel, einziger Netzaufruf des Mitteilungsdienstes, Antwort und Anmelden, Testzustände)

- [ ] **Step 1:** Testzustände zeigen und Bilder aufnehmen.
- [ ] **Step 2:** `scripts/ios/version.sh && scripts/ios/helfer-version.sh && xcodegen generate --spec ios/project.yml && scripts/ios/simulator-pruefung.sh` → grün (inkl. `HelferUITests`).
- [ ] **Step 3:** `swift test --package-path ios/HelferKern` → grün.
- [ ] **Step 4:** Commit `docs(helfer-ios): Regeln und Bilder der Alarmierung (LLH-2569)`.
- [ ] **Step 5:** Bilderpfade und Ergebnis der Läufe im Abschlussbericht nennen.
