# Helfer-App: Einrichten, Profil, Zuhause, Ich bin dabei, Ich bin raus — Plan (iOS und Android)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die native Helfer-App (iOS und Android) richtet sich an einer Heimat ein, hält ein Profil nur auf dem Handy, zeigt laufende Einsätze der Organisation, meldet sich mit „Ich bin dabei“ selbst an und mit „Ich bin raus“ ab.

**Architecture:** Alle Entscheidungen (Phasen, Antworten der Geräteschlüssel-Routen, Profilprüfung, Org-QR-Deutung) stehen in den Kernen `android/helferkern` und `ios/HelferKern` mit gleichen Namen und gleichen gemeinsamen Fällen; die Apps führen nur aus (Ablage, Anfragen, Seiten). Der Server (LLH-2390–2392) ist fertig; dieser Plan ändert ihn nur um eine Rust-Gegenprobe der Profilfälle.

**Tech Stack:** Kotlin/Compose (Robolectric, Roborazzi), Swift 6.1/SwiftUI (XCTest, XCUITest), JSON-Fälle unter `src-tauri/faelle/`.

**Spec:** `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, Abschnitte „Ablauf: eigenes Handy“, „Ablauf: geteiltes Gerät“, „Die Helfer-App“. Seitenentwurf (freigegeben 04.12.2026, Zunder LLH-2394): https://claude.ai/artifact/D7LkMxQXrbhU9RkmeHouRE

## Global Constraints

- Regeln aus `ios/Helfer/AGENTS.md` und `android/helfer/AGENTS.md` gelten unverändert: Logik im Kern, nur der Server der Kopplung bzw. der Heimat, keine Weiterleitungen, Tokens nur aus `scripts/design/tokens-nativ.mjs`, je Seite ein Testzustand und ein Bild.
- Geräteschlüssel: Android AES-GCM mit Keystore-Schlüssel (wie `Sitzungsablage`), iOS Schlüsselbund `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. Nie in `UserDefaults`/`SharedPreferences` im Klartext, nie geloggt. Er geht nur als `Authorization: Bearer llh_hg_…` an die Heimat und nur an `/api/helper-devices/…`.
- Heimat (Herkunft `https://host[:port]/`) und Nutzung (`eigen`/`geteilt`) in `UserDefaults`/`SharedPreferences`.
- Profil nur bei Nutzung `eigen`: iOS Datei im App-Container mit Data Protection `completeUntilFirstUserAuthentication`, `isExcludedFromBackup`; Android verschlüsselt wie die Sitzung. Wechsel `eigen` → `geteilt` löscht es. Der bisher gespeicherte Anzeigename wird beim ersten Start als Profilname übernommen und danach gelöscht.
- Grenzen wie der Server (`src/helfer/anmeldung.rs`): Name Pflicht, getrimmt höchstens 60 Zeichen; höchstens 10 Qualifikationen, je getrimmt nicht leer, höchstens 60 Zeichen, ohne Komma; Telefon optional, getrimmt höchstens 30 Zeichen aus Ziffern, Leerzeichen, `+`, `/`, `-` mit mindestens einer Ziffer; keine Steuerzeichen (Unicode Cc) und keine Zeichen der Kategorie Cf in allen Feldern.
- Texte wörtlich aus dem Seitenentwurf: „Lifeline Helfer auf deinem Handy“, „Los geht's“, „Das ist ein geteiltes Gerät“, „Org-QR scannen“, „QR-Code deiner Organisation“, „Adresse eingeben“, „Wer bist du?“, „Nur für die Einsatzleitung, wenn die App nicht erreichbar ist.“, „Deine Daten bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest.“, „Speichern“, „Wartet auf Freischaltung durch deine Organisation“, „Laufende Einsätze“, „geführt von <Name>“, „ELW gerade nicht erreichbar“, „Ich bin dabei“, „Nur vor Ort per QR“, „Einsatz-QR scannen“, „Teilt mir die Einsatzleitung zu“, „Mich orten lassen“, „… auch als Person“, „Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die Einsatzleitung dieses Einsatzes.“, „Anmelden“, „Ich bin raus“, „Ich bin raus?“, „Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy.“, „Weiter dabei“. Menü am Zuhause: „Profil“, „Heimat ändern“, „Gerätenutzung“, „Code eingeben“.
- Festlegungen (Ruben 04.12.): „… auch als Person“ nur wählbar mit „Mich orten lassen“; mit „Mich orten lassen“ ist ein Ziel Pflicht (sonst ist „Anmelden“ gesperrt); „Ich bin dabei“ bleibt bei `reachable = false` tippbar; Karte mit `relay_supported = false` zeigt „Nur vor Ort per QR“ statt des Knopfs; beide Häkchen fehlen, wenn `tracking_allowed` bzw. `person_tracking_allowed` aus ist.
- Liste nur im Vordergrund, alle 30 s, dazu Ziehen zum Aktualisieren; nur mit Freischaltung `freigeschaltet`.
- Bezeichner nach `AGENTS.md` „Bezeichner-Sprache“ (Fachbegriffe deutsch, Technik englisch); Kotlin- und Swift-Kern tragen dieselben Namen (Swift-Enum-Fälle klein: `.eigen`).
- Commits deutsch, `feat(helfer): … (LLH-2394)` bzw. `(LLH-2395)`, Body mit `Zunder: https://zunder.rubeen.dev/#/aufgabe/lmfx8iowss3gjqt4nszgdlg3` (iOS) bzw. `Zunder: https://zunder.rubeen.dev/#/aufgabe/zmfqn5qr0bo9g812zj13zkj2` (Android).

## Review Focus

1. **Update einer laufenden Anmeldung:** Eine App mit bestehender Kopplung und ohne Heimat startet nach dem Update in „Angemeldet“/„Wartet“, nicht in „Willkommen“; erst nach dem Ende kommt die Einrichtung. Test im Kern (`Startphase`).
2. **Schlüssel entzogen während einer Kopplung:** 401 an einer Geräteschlüssel-Route setzt nur die Freischaltung auf `entzogen`; die Kopplung (eigene Sitzung) läuft weiter. Test im Kern.
3. **Einsatz-QR eines anderen Servers:** Anmeldung dort, die Heimat bleibt gespeichert; nach „Ich bin raus“ zeigt Zuhause wieder die Heimat. Test im App-Modell.
4. **Geteiltes Gerät:** Nach „Ich bin raus“ ist im Blatt „Ich bin dabei“ kein Feld vorbelegt, auf der Platte liegt kein Profil. Test im App-Modell.
5. **Anmeldung ohne Ortungswunsch:** `tracking_requested = false` ist weder „Ruht“ noch Fehler; der Ortungsdienst startet nicht (nur Empfang), 403 `tracking_not_requested` stoppt nur die Ortung. Test im Kern.

---

### Task 1: Gemeinsame Fälle und Rust-Gegenprobe

**Files:**
- Create: `src-tauri/faelle/helfer-profil.json`, `src-tauri/faelle/helfer-einrichtung.json`
- Modify: `src/helfer/anmeldung.rs` (Test-Modul)

**Interfaces:**
- Produces: Fallformate, die Task 2 und 3 lesen.

`helfer-profil.json`: `{"zweck": "…", "faelle": [{"name": "…", "eingabe": {"name": "…", "qualifications": [...], "phone": "…"|null}, "ergebnis": {"name": "…", "qualifications": [...], "phone": "…"|null} | null, "feld": "name"|"qualifications"|"phone"|null}]}`. `ergebnis` ist das geprüfte Profil (getrimmt, doppelte Qualifikationen einmal), `null` mit `feld` = erstes abgewiesenes Feld. Mindestens: gültig minimal, gültig voll, Name leer/nur Leerzeichen/61 Zeichen/mit `\n`/mit U+200B, 11 Qualifikationen, Qualifikation mit Komma/leer/61 Zeichen, Duplikat, Telefon leer → null, Telefon `+49 151/234-56`, Telefon ohne Ziffer, mit Buchstabe, 31 Zeichen.

`helfer-einrichtung.json`: Abschnitte
- `deute_org`: `[{"text": "…", "server": "https://…/"|null, "code": "…"|null}]` für `https://<host>/helfer-org#CODE` (auch `/helfer-org/`), Code groß; `http`, fremder Pfad, `/helfer#…` (Einsatz-QR) und leerer Code → `null`.
- `freischaltung`: `[{"state": "pending", "wert": "beantragt"}, …]` mit `approved`→`freigeschaltet`, `blocked`→`entzogen`, Unbekanntes → `null`.
- `antwort_heimat`: `[{"status": 401, "reason": null, "wert": "entzogen"}, …]` (siehe Task 2, `entscheideHeimat`).
- `automat`: `[{"name": "…", "start": "<phase>", "ereignisse": ["…"], "ende": "<phase>"}]` mit den Phasennamen aus Task 2 (`einrichten`, `heimat_waehlen`, `profil_bearbeiten`, `zuhause`, `dabei`, `anmelden`, `unbestaetigt`, `aktiv`, `beendet`) und Ereignisnamen (`eingerichtet_eigen`, `eingerichtet_geteilt`, `heimat_gesetzt`, `profil_gespeichert`, `profil_oeffnen`, `heimat_aendern`, `dabei`, `gescannt`, `eingeloest`, `abgemeldet`, `zurueck`, `weiter`).
- `startphase`: `[{"eingerichtet": bool, "gekoppelt": bool, "phase": "…"}]`.

- [ ] **Step 1:** Fälle schreiben (oben).
- [ ] **Step 2:** Rust-Test `profilfaelle_wie_die_apps` in `src/helfer/anmeldung.rs`: liest `src-tauri/faelle/helfer-profil.json` (`include_str!`), ruft `check_profil` je Fall; `ergebnis` = `Ok` mit `qualifikationen_liste` und `telefon` gleich, `null` = `Err`. Lauf: `mise exec -- cargo test --lib profilfaelle` → PASS.
- [ ] **Step 3:** Commit `test(helfer): gemeinsame Fälle für Profil und Einrichtung (LLH-2394)`.

### Task 2: Kotlin-Kern (`android/helferkern`)

**Files:**
- Create: `Einrichtung.kt`, `Profil.kt`, Tests `EinrichtungTest.kt`, `ProfilTest.kt`
- Modify: `Anmeldung.kt`, `Antwortentscheidung.kt`, `Anzeige.kt`, `Wire.kt`, `Testzustand.kt`, `GemeinsameFaelle.kt`, `GemeinsameFaelleTest.kt`, `AnmeldungTest.kt`, `TestzustandTest.kt`

**Interfaces (Produces, Swift spiegelt jede Zeile):**

```kotlin
enum class Nutzung(val wert: String) { EIGEN("eigen"), GETEILT("geteilt") ; companion object { fun from(wert: String?): Nutzung? } }
enum class Freischaltung(val wert: String) { KEINE("keine"), BEANTRAGT("beantragt"), FREIGESCHALTET("freigeschaltet"), ENTZOGEN("entzogen");
    companion object { fun ausWire(state: String?): Freischaltung? } }   // pending/approved/blocked
data class OrgEinladung(val server: ServerAdresse, val code: String)
fun deuteOrgLink(text: String): OrgEinladung?                               // Pfad HelferLink.ORG_PFAD = "/helfer-org"

enum class HeimatAntwort(val kennwort: String) { WEITER("weiter"), ENTZOGEN("entzogen"), NUR_VOR_ORT("nur_vor_ort"),
    GESCHLOSSEN("geschlossen"), VOLL("voll"), WIEDERHOLEN("wiederholen"), MELDUNG("meldung") }
fun entscheideHeimat(status: Int, grund: String?): HeimatAntwort
// 2xx WEITER; 401 ENTZOGEN; 409 relay_unsupported NUR_VOR_ORT; 409 enrollment_closed GESCHLOSSEN;
// 503 relay_backlog VOLL; 0, 408, 429, 5xx WIEDERHOLEN; sonst MELDUNG (Text über Anzeige.meldung)

data class Profil(val name: String, val qualifikationen: List<String>, val telefon: String?) {
    fun pruefe(): Profilpruefung }
sealed interface Profilpruefung { data class Gueltig(val profil: Profil) : Profilpruefung; data class Fehler(val feld: Profilfeld, val text: String) : Profilpruefung }
enum class Profilfeld(val wire: String) { NAME("name"), QUALIFIKATIONEN("qualifications"), TELEFON("phone") }
object Profilgrenzen { const val NAME_MAX = 60; const val QUALIFIKATIONEN_MAX = 10; const val QUALIFIKATION_MAX = 60; const val TELEFON_MAX = 30 }
```

Phase und Ereignisse (in `Anmeldung.kt`, `Phase.Start` entfällt):

```kotlin
data object Einrichten : Phase                               // „Willkommen“
data class HeimatWaehlen(val ersteinrichtung: Boolean) : Phase
data class ProfilBearbeiten(val ersteinrichtung: Boolean) : Phase
data object Zuhause : Phase
data class Dabei(val einsatzId: Long) : Phase                // Blatt über Zuhause
// Ereignisse neu: Eingerichtet(nutzung), HeimatGesetzt(profilNoetig: Boolean), ProfilGespeichert,
// ProfilOeffnen, HeimatAendern, DabeiGewaehlt(einsatzId), Zurueck, Weiter
fun startphase(eingerichtet: Boolean, gekoppelt: Boolean): Phase   // gekoppelt → wie bisher wiederhergestellt; !eingerichtet → Einrichten; sonst Zuhause
```

Übergänge: Einrichten –Eingerichtet→ HeimatWaehlen(true); HeimatWaehlen –HeimatGesetzt(true)→ ProfilBearbeiten(true), –HeimatGesetzt(false)→ Zuhause, –Zurueck→ Einrichten (bei `ersteinrichtung`) sonst Zuhause, –Gescannt→ Anmelden; ProfilBearbeiten –ProfilGespeichert→ Zuhause, –Zurueck(false)→ Zuhause; Zuhause –ProfilOeffnen/HeimatAendern/DabeiGewaehlt/Gescannt→ …; Dabei –Eingeloest→ Unbestaetigt, –Zurueck/Abgemeldet→ Zuhause; Anmelden –Abgemeldet→ Zuhause; Beendet –Weiter→ Zuhause, –Gescannt→ Anmelden. Alles Übrige wie heute.

Ortungswunsch: `Rolle` bekommt `ortungGewuenscht: Boolean` (Wire `tracking_requested`, fehlt → `true`). `aktiv` ohne Wunsch ist `Phase.Aktiv`, nicht `Ruht`. `Anmeldung.ortungGewuenscht: Boolean` (aus `Eingeloest(ortung: Boolean)` und jedem `Zustand`); `Anmeldung.ortet` = `phase.ortet && ortungGewuenscht`. `entscheide(403, "tracking_not_requested")` → neue `Antwort.OHNE_ORTUNG`: setzt `ortungGewuenscht = false`, Phase bleibt.

Wire neu (Feldnamen wie Server): `Profilsendung(name, qualifications, phone?)`, `Antrag(code, name, device_name, shared)`, `AntragAntwort(key, state)`, `GeraetSelbst(state, org_name, shared, last_end_reason?)`, `Qualifikation(id, label)`, `HeimatEinsatz(id, keyword, location?, started_at, led_by?, relayed, reachable, relay_supported)`, `Beitreten(profile, target?, track, track_person)`; `Einloesung` bekommt `profile` und `track` (`display_name` bleibt = Profilname); `Zielliste.trackingAllowed` (`tracking_allowed`, fehlt → `true`); `Zustand.trackingRequested` (fehlt → `true`).

Anzeige neu: Konstanten der Global Constraints; `Anzeige.beginn(startedAt: String, jetzt: Instant): String` („seit 08:15“ am selben Tag, sonst „seit 03.12. 22:40“, Ortszeit); `Anzeige.gefuehrtVon(name: String?)` („geführt von <Name>“, ohne Namen `null`); `Anzeige.meldungHeimat(antwort, error)` für `GESCHLOSSEN` („Die Selbstanmeldung ist für diesen Einsatz geschlossen.“), `VOLL` („Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.“), `NUR_VOR_ORT` („Nur vor Ort per QR“), `ENTZOGEN` („Dieses Gerät ist nicht mehr freigeschaltet.“).

Testzustand neu (Werte gleich auf iOS): `willkommen`, `heimat`, `profil`, `zuhause-wartet`, `zuhause`, `zuhause-leer`, `dabei`, `dabei-geteilt`, `raus`; `start` entfällt.

- [ ] **Step 1:** Fälle in `GemeinsameFaelle.kt` laden (Muster der bestehenden Abschnitte), `GemeinsameFaelleTest` um `profil`, `deute_org`, `freischaltung`, `antwort_heimat`, `automat`, `startphase` erweitern → FAIL.
- [ ] **Step 2:** Einzeltests: `EinrichtungTest` (Review Focus 1, 2), `AnmeldungTest` (Review Focus 5: `aktiv` mit `tracking_requested=false` bleibt `Aktiv`, `ortet == false`; 403 `tracking_not_requested` → `ortungGewuenscht == false`), `ProfilTest`, `TestzustandTest` (alle Werte eindeutig, `from("start") == null`).
- [ ] **Step 3:** Umsetzen, bis `LC_ALL=C.UTF-8 android/gradlew -p android/helferkern test` grün ist.
- [ ] **Step 4:** Commit `feat(helfer): Kern für Einrichten, Profil und Zuhause in Kotlin (LLH-2395)`.

### Task 3: Swift-Kern (`ios/HelferKern`)

**Files:**
- Create: `Sources/HelferKern/Einrichtung.swift`, `Profil.swift`, `Testzustand.swift` (falls die Werte heute nur in der App stehen: dorthin ziehen), Tests `EinrichtungTests.swift`, `ProfilTests.swift`
- Modify: `Anmeldung.swift`, `Antwortentscheidung.swift`, `Anzeige.swift`, `Tests/HelferKernTests/GemeinsameFaelle.swift`, `AnmeldungTests.swift`

**Interfaces:** wie Task 2, Swift-Schreibweise (`enum Nutzung: String { case eigen, geteilt }`, `func deuteOrgLink(_:) -> OrgEinladung?`, `func entscheideHeimat(status:grund:) -> HeimatAntwort`, `Phase.heimatWaehlen(ersteinrichtung:)` …). Wire-Typen liegen auf iOS in `ios/Helfer/App/Dienste/Wire.swift` (Task 5).

- [ ] **Step 1:** Fälle in `GemeinsameFaelle.swift` ergänzen → FAIL.
- [ ] **Step 2:** Einzeltests wie Task 2 Step 2.
- [ ] **Step 3:** Umsetzen, bis `swift test --package-path ios/HelferKern` (Swift 6.1) grün ist.
- [ ] **Step 4:** Commit `feat(helfer): Kern für Einrichten, Profil und Zuhause in Swift (LLH-2394)`.

### Task 4: Android-App (`android/helfer`)

**Files:**
- Create: `dienste/Heimatablage.kt` (Heimat, Nutzung, Schlüssel verschlüsselt), `dienste/Profilablage.kt`, `seiten/WillkommenSeite.kt`, `seiten/HeimatSeite.kt`, `seiten/ProfilSeite.kt`, `seiten/ZuhauseSeite.kt`, `seiten/DabeiBlatt.kt`
- Modify: `HelferModell.kt`, `Wurzel.kt`, `dienste/Serververbindung.kt` (Geräteschlüssel-Routen: `beantragen`, `selbst`, `katalog`, `einsaetze`, `ziele(einsatzId)`, `beitreten`, `raus`), `seiten/AngemeldetSeite.kt` („Ich bin raus“ statt „Abmelden“, Rückfrage), `seiten/WartetSeite.kt` (Abbrechen über `raus`), `seiten/BeendetSeite.kt` („Weiter“ → Zuhause), `seiten/StartSeite.kt` (entfällt; „Code eingeben“ wandert ins Menü am Zuhause als Dialog), `dienste/OrtungsDienst.kt` (ohne Ortungswunsch nur `remoteMessaging`), Tests `HelferModellTest.kt`, `BilderTest.kt`, neue `ZuhauseSeiteTest.kt`, `DabeiBlattTest.kt`

**Interfaces:**
- Consumes: Task 2 komplett.
- Produces: Testzustände nach Task 2 mit Bildern `build/bilder/<wert>(-dunkel).png`.

- [ ] **Step 1:** Robolectric-Tests (`HelferModellTest`): Review Focus 3 und 4; Org-QR → Antrag mit Profilname und `Build.MODEL` als Gerätename, Schlüssel nur in `Heimatablage`; 401 an `einsaetze` → `Freischaltung.ENTZOGEN`, Liste leer; Takt 30 s nur bei `Lifecycle.State.STARTED`; Migration des alten Anzeigenamens. → FAIL.
- [ ] **Step 2:** Seiten-Tests: `ZuhauseSeiteTest` (drei Kartenformen; „Nur vor Ort per QR“ ohne Knopf; Band „Wartet auf Freischaltung …“), `DabeiBlattTest` („Anmelden“ gesperrt bei „Mich orten lassen“ ohne Ziel; „… auch als Person“ gesperrt ohne „Mich orten lassen“; Häkchen fehlen ohne `tracking_allowed`).
- [ ] **Step 3:** Umsetzen nach Seitenentwurf (Bausteine aus `seiten/Bausteine.kt`, Farben aus `ui/Thema.kt`), TalkBack-Beschriftung je Knopf.
- [ ] **Step 4:** `LC_ALL=C.UTF-8 android/gradlew -p android :helfer:testDebugUnitTest :helfer:assembleDebug` grün; Bilder unter `android/helfer/build/bilder/` hell und dunkel ansehen.
- [ ] **Step 5:** Commit `feat(helfer): Android-App mit Einrichten, Zuhause und Ich bin dabei (LLH-2395)`.

### Task 5: iOS-App (`ios/Helfer`)

**Files:**
- Create: `App/Dienste/Heimatablage.swift`, `App/Dienste/Profilablage.swift`, `App/Seiten/WillkommenSeite.swift`, `HeimatSeite.swift`, `ProfilSeite.swift`, `ZuhauseSeite.swift`, `DabeiBlatt.swift`
- Modify: `App/Modell/HelferModell.swift`, `App/HelferApp.swift` (Seitenwahl), `App/Dienste/Serververbindung.swift`, `App/Dienste/Wire.swift`, `App/Seiten/AngemeldetSeite.swift`, `WartetSeite.swift`, `BeendetSeite.swift`, `StartSeite.swift` (entfällt), `App/Dienste/Ortungsdienst.swift`, `ios/HelferTests/…` (Modell-Tests wie Task 4 Step 1), `ios/HelferUITests/…` (ein Bild je neuem Testzustand), `ios/project.yml` nur, wenn Dateien nicht über Ordner erfasst sind.

**Interfaces:** Consumes Task 3.

- [ ] **Step 1–3:** wie Task 4 in Swift; Liste per `scenePhase == .active` und `Task.sleep(30 s)`.
- [ ] **Step 4:** Lokal nur `swift test` des Kerns; App und UI-Tests laufen im PR (`ios-pruefung.yml`, Bilder als Artefakt) oder auf einem Mac mit `scripts/ios/simulator-pruefung.sh`.
- [ ] **Step 5:** Commit `feat(helfer): iOS-App mit Einrichten, Zuhause und Ich bin dabei (LLH-2394)`.

### Task 6: Regeln und Abschluss

**Files:** `ios/Helfer/AGENTS.md`, `android/helfer/AGENTS.md` (Seitenfolge, Geräteschlüssel-Routen, Takt der Liste), Kopfkommentar `ios/HelferKern/Package.swift` (neue Fallsdateien).

- [ ] **Step 1:** Regeln nachziehen, `./scripts/check-all.sh --geaendert --ohne-e2e` grün (Swift im PATH).
- [ ] **Step 2:** Commit `docs(helfer): Regeln der Helfer-App für Heimat und Zuhause (LLH-2394)`.

Doku-Kapitel, Datenschutzseite und DSFA folgen in LLH-2396.
