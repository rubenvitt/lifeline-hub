# Mobile Hüllen: Freigaben je Server – Umsetzungsplan (LLH-2207, HUEL-03)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/lokkyd3f4sbkvjmcmxacuhnt

**Goal:** Kamera (Android), Standort (iOS, Android) und Push-Anmeldung (iOS) bekommt eine Seite nur, wenn ihr Server dafür freigegeben ist; ein einziger Server gilt als freigegeben.

**Architecture:** Eine reine Kernregel `freigabe(recht, zustand, anzahlServer)` je Plattform, geprüft gegen gemeinsame Fälle `src-tauri/faelle/freigaben.json`; Zustand je Recht am `ServerEintrag`; Abfrage vor dem Systemrecht.

**Tech Stack:** Swift (LifelineKern, SwiftUI), Kotlin (android/kern JVM, android/app Robolectric).

**Spec:** `docs/superpowers/specs/2026-12-02-lokkyd3f-freigaben-je-server-design.md`

## Global Constraints

- Rechte: `kamera`, `standort`, `mitteilungen`; Zustände `erlaubt`, `abgelehnt`, offen (fehlt).
- Regel: erlaubt→erlaubt; abgelehnt→abgelehnt; offen + 1 Server → erlaubt **und festhalten**; offen + >1 Server → fragen.
- Serverfreigabe **vor** der Systemabfrage.
- Alte Dateien ohne `freigaben` lesen sich als leer (iOS `decodeIfPresent`, Android Vorgabewert).
- iOS-Übergang: Einträge mit vorhandener Push-Kennung in `push.json` zählen als `mitteilungen: erlaubt`.
- Dialogtexte genau: Titel = Servername; Frage „Kamera nutzen?“ / „Standort nutzen?“ / „Mitteilungen senden?“; Knöpfe „Erlauben“, „Nicht erlauben“. Keine Erklärsätze.
- Aktion in der Serverliste: „Freigaben zurücksetzen“.
- ADR-Nummer **0129** (reserviert). iOS-Kamera und Android-Push bleiben unberührt; Onboarding-QR-Scan unberührt.

## Review Focus

1. Ein Server, Update von alter Version: kein Dialog, Standort/Kamera gehen wie vorher → Fall in `freigaben.json` + Test.
2. Zweiter Server kommt dazu: der erste behält seine (beim Einzelbetrieb festgehaltene) Freigabe, der zweite fragt → Test mit Zustandsfolge.
3. iOS stiller Push-Abgleich nach Update mit zwei Servern und bestehender Push-Kennung: `push_register` läuft ohne Dialog → `BrueckenbefehlTests`.
4. Serverwechsel während offener Rückfrage (Android): Antwort landet nicht am falschen Eintrag → `SeitenzugriffeTest`.
5. Abgelehnt bleibt abgelehnt (kein erneutes Fragen) bis „Freigaben zurücksetzen“ → Test.

---

### Task 1: Gemeinsame Fälle und Kernregel (beide Plattformen)

**Files:** Create `src-tauri/faelle/freigaben.json`; Modify `scripts/bereiche.sh` (Ausnahme wie `helfer.json`, Z. ~102), `scripts/bereiche.test.sh`, `src-tauri/AGENTS.md`; Create Kernregel in `ios/LifelineKern/Sources/LifelineKern/` und `android/kern/src/main/kotlin/dev/rubeen/lifeline/kern/`; Tests, die die Fälle lesen, nach dem Muster der vorhandenen Fall-Tests (z. B. die `helfer.json`-Leser).

**Interfaces:** Produces `enum Recht { kamera, standort, mitteilungen }`, `enum FreigabeZustand { erlaubt, abgelehnt }`, `enum FreigabeErgebnis { erlaubt, erlaubtFesthalten, abgelehnt, fragen }`, `func freigabe(zustand: FreigabeZustand?, anzahlServer: Int) -> FreigabeErgebnis` (Kotlin entsprechend).

- [ ] Fälle schreiben (mind. alle 3 Zustände × {1, 2} Server, je Recht einmal) mit Feldern `{beschreibung, anzahl_server, zustand, recht, erwartet}`.
- [ ] Tests in Swift und Kotlin, die alle Fälle laufen lassen; rot sehen; Regel umsetzen; grün.
- [ ] `bash scripts/bereiche.test.sh`; Commit `feat(huellen): Kernregel Freigaben je Server mit gemeinsamen Fällen (LLH-2207)`.

### Task 2: Speicher am ServerEintrag

**Files:** `ios/LifelineKern/Sources/LifelineKern/Serverliste.swift`, `android/kern/…/Serverliste.kt`, `Serverablage.kt`; Tests `ServerlisteTest`/`ServerablageTest` und iOS-Pendant.

**Interfaces:** Produces `ServerEintrag.freigaben: [Recht: FreigabeZustand]`; `Serverliste.setzeFreigabe(id, recht, zustand)`, `Serverliste.freigabenZuruecksetzen(id)`.

- [ ] Tests: alte JSON-Datei ohne Feld → leere Freigaben; Setzen/Zurücksetzen/Entfernen des Eintrags; Rundreise.
- [ ] Umsetzen; Android-Downgrade-Folge (`server.defekt.json`) in `android/AGENTS.md` nennen.
- [ ] Commit `feat(huellen): Freigaben am Serverlisten-Eintrag (LLH-2207)`.

### Task 3: Android – Kamera und Standort

**Files:** `android/app/src/main/kotlin/dev/rubeen/lifeline/android/web/HuellenChromeClient.kt`, Dialog im Muster `zeigeSeitendialog`/`Seitendialog.Art.Rueckfrage`, `seiten/ServerlisteSeite.kt` (Aktion „Freigaben zurücksetzen“); Tests `SeitenzugriffeTest.kt`, `ServerlisteSeiteTest.kt`.

- [ ] Tests (Robolectric): 1 Server → keine Rückfrage, Recht durchgereicht, Freigabe festgehalten; 2 Server, offen → Rückfrage; „Nicht erlauben“ → verweigert und gespeichert, zweiter Aufruf fragt nicht; Serverwechsel während Rückfrage → nichts gespeichert; Aktion setzt zurück.
- [ ] Umsetzen; `./scripts/check-all.sh --nur android` (mit `ANDROID_KERN_PFLICHT=1`); Commit `feat(android): Kamera und Standort je Server freigeben (LLH-2207)`.

### Task 4: iOS – Standort und Push-Anmeldung

**Files:** `Huellendienste` (Protokoll + Umsetzung), Standortpfad (`isStandortErlaubt`, aktuell + beobachten), `.pushRegister`-Pfad, `RootView.swift` (`confirmationDialog` wie `wechselRueckfrage`), Serverlisten-Ansicht (Aktion), Übergang aus `push.json`; Tests `BrueckenbefehlTests.swift` (Attrappe).

- [ ] Tests: Standort mit 2 Servern und offenem Zustand → Rückfrage über die Attrappe; erlaubt → Systempfad wie heute; `push_register` mit vorhandener Push-Kennung nach Übergang → ohne Rückfrage; abgelehnt → Fehlerantwort wie bei fehlendem Systemrecht.
- [ ] Umsetzen; `./scripts/check-all.sh --nur ios` mit `IOS_SWIFT_PFLICHT=1` (Kern läuft hier; App-Code nur auf macOS-CI prüfbar – im Bericht sagen, was ungeprüft blieb).
- [ ] Commit `feat(ios): Standort und Mitteilungen je Server freigeben (LLH-2207)`.

### Task 5: Doku

**Files:** Create `docs/architektur/entscheidungen/ADR-0129-…md` (Aufbau wie ADR-0127; Status von ADR-0093 nach `docs/architektur/AGENTS.md`); Modify `ios/AGENTS.md`, `android/AGENTS.md`, `docs/betrieb/ios-app.md`, `docs/betrieb/android-app.md` (~Z. 390), `docs/anwender/kapitel/einsatz-oberflaeche.md` (~Z. 308, falls beschrieben).

- [ ] Schreiben; `./scripts/check-all.sh --nur schnell` grün; Commit `docs(huellen): ADR-0129 Freigaben je Server (LLH-2207)`.
