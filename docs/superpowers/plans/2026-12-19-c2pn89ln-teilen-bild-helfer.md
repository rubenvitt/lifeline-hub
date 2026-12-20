# LLH-2531 Teilen → Lifeline Helfer — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Bild mit Org-QR oder Einsatz-QR lässt sich aus Fotos/Screenshot-Vorschau an „Lifeline Helfer“ teilen (Android `ACTION_SEND`, iOS Share Extension) und läuft danach wie ein Deeplink von außen.

**Architecture:** Der Kern entscheidet aus den QR-Texten (`geteiltesBild`), die Apps führen aus. Android liest das geteilte Bild in `MainActivity` mit dem Leser von „Bild wählen“. iOS liest im Blatt der Erweiterung, legt den QR-Text im Schlüsselbund der Gruppe ab (10 min) und öffnet die App auf Tippen über die Responder-Kette; die App holt beim Aktivwerden ab.

**Tech Stack:** Kotlin/Compose, Robolectric, ML Kit; Swift/SwiftUI, Vision, XcodeGen; gemeinsame Fälle in `src-tauri/faelle/helfer-einrichtung.json`.

**Spec:** `docs/superpowers/specs/2026-12-19-c2pn89ln-teilen-bild-helfer-design.md` (freigegeben 19.12.2026, Variante b)

## Global Constraints

- Nur genau ein Bild; kein `SEND_MULTIPLE`, keine Texte/Links.
- Bild verlässt das Gerät nicht und wird nicht gespeichert; übergeben wird nur der QR-Text.
- Übergabe iOS: Schlüsselbund, Dienst `dev.rubeen.lifeline.helfer.geteilt`, Gruppe `LifelineSchluesselbundGruppe`, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, gültig 600 s, einmalig.
- Erweiterung: `HelferTeilen`, `dev.rubeen.lifeline.helfer.teilen`, iOS 17.4, ohne Netz/Ortung/Kamera.
- Feste Texte nur über `Anzeige` beider Kerne und `texte` in `helfer-einrichtung.json`; UI-Texte erklären keine Bedienung.
- ADR-0187 (0186 gehört LLH-2564).

## Review Focus

- Activity-Neubau (Drehen, Rückkehr aus „Zuletzt verwendet“) darf ein geteiltes Bild nicht erneut auswerten → Test in Task 2.
- Geteiltes Bild während einer laufenden Anmeldung (Einsatz-QR) → Rückfrage „Neue Einladung“, nicht stilles Umhängen → Test in Task 2.
- `lifeline-helfer://geteilt` ohne abgelegte Übergabe darf keine Meldung „kein QR-Code einer Helfer-Einladung“ zeigen → Test in Task 3.
- Verfallene Übergabe (> 10 min) wird gelöscht, nicht ausgeführt → Test in Task 1/3.
- Nicht lesbares Bild (kaputte Datei, fehlendes Leserecht) = „Im Bild ist kein QR-Code.“, kein Absturz → Leser fängt ab (vorhanden), Test über Stub in Task 2.

---

### Task 1: Kern `geteiltesBild` und Frist der Übergabe

**Files:**
- Modify: `android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Einrichtung.kt`, `ios/HelferKern/Sources/HelferKern/Einrichtung.swift`, `src-tauri/faelle/helfer-einrichtung.json` (Fälle `geteilt`, Zweck-Text, neue `texte`), beide `Anzeige`
- Test: `GemeinsameFaelleTest.kt`, `GemeinsameFaelle.swift`, neue `ios/HelferKern/Tests/HelferKernTests/GeteiltTests.swift`

**Interfaces (Produces):**
- Kotlin: `sealed interface GeteiltesBild { data class Oeffnen(val text: String); data object KeinQr; data object KeineEinladung }`, `fun geteiltesBild(texte: List<String>): GeteiltesBild`
- Swift: `public enum GeteiltesBild: Equatable { case oeffnen(String), keinQr, keineEinladung }`, `public func geteiltesBild(_ texte: [String]) -> GeteiltesBild`, `public func geteiltGilt(abgelegt: Date, jetzt: Date) -> Bool` (0 ≤ Δ ≤ 600 s), `HelferLink.geteiltBefehl = "geteilt"`, `public func istGeteiltLink(_ text: String) -> Bool`
- Texte (beide `Anzeige`, JSON): `teilen_oeffnen` „In Lifeline Helfer öffnen“, `teilen_org` „Zugang der Organisation“, `teilen_einsatz` „Einladung zum Einsatz“, `teilen_nicht_geoeffnet` „Lifeline Helfer konnte nicht geöffnet werden.“

- [ ] Fälle `geteilt` (`texte`, `ergebnis` kein_qr|keine_einladung|oeffnen, `text`): `[]`→kein_qr; `["", " "]`→kein_qr; `["WIFI:S:Gast;T:WPA;P:geheim;;"]`→keine_einladung; `["https://example.org/","https://hub.example/helfer-org#K7RM4QX2"]`→oeffnen Org-Link; `["https://elw.local:8443/helfer#AB12CD34"]`→oeffnen; Deeplink `lifeline-helfer://heimat?server=https%3A%2F%2Fhub.example#K7RM4QX2`→oeffnen; `["http://hub.example/helfer-org#K7RM4QX2"]`→keine_einladung.
- [ ] Tests „jeder gemeinsame Fall von geteilt gilt“ in Kotlin und Swift; Swift-Tests Frist (0 s, 600 s gilt; 601 s, −1 s nicht) und `istGeteiltLink` (`lifeline-helfer://geteilt` ja, `…://heimat?…` nein, Großschreibung des Befehls egal). Rot sehen.
- [ ] Umsetzen (`geteiltesBild` über `qrAusBild` + `deuteOrgLink`/`deuteHelferLink`), Tests grün: `gradle -p android :helferkern:test`, Swift per Docker (`swift test` in `ios/HelferKern`).
- [ ] Commit.

### Task 2: Android-Teilen-Ziel

**Files:**
- Modify: `android/helfer/src/main/AndroidManifest.xml`, `MainActivity.kt`, `HelferModell.kt`, `seiten/Bildwahl.kt` (`liesQr` → `internal`)
- Test: `HelferModellTest.kt`, neue `android/helfer/src/test/kotlin/dev/rubeen/lifeline/helfer/TeilenTest.kt`

**Interfaces:**
- Consumes: `geteiltesBild` (Task 1)
- Produces: `HelferModell.geteilt(texte: List<String>): Boolean`; `MainActivity.Companion.qrLeser: suspend (Context, Uri) -> List<String>` (Naht, Vorgabe `::liesQr`)

- [ ] Modelltests: Org-QR auf Seite Heimat beantragt; Einsatz-QR während Kopplung → `ausstehenderScan`; leer → `meldung == KEIN_QR_IM_BILD`; WLAN → `KEINE_EINLADUNG`.
- [ ] Activity-Test (Robolectric, Testzustand `ZUHAUSE`): `ACTION_SEND` mit `EXTRA_STREAM` → Stub bekommt genau diese Uri, Meldung „Im Bild ist kein QR-Code.“; `recreate()` ruft den Leser nicht erneut; `ACTION_SEND` ohne Stream tut nichts.
- [ ] Intent-Filter `SEND` + `DEFAULT` + `image/*`; `oeffne(intent)` liest Stream (`IntentCompat.getParcelableExtra`), startet im `lifecycleScope`. Tests grün (`gradle -p android :helfer:testDebugUnitTest --tests '*Teilen*' --tests '*HelferModellTest*'`).
- [ ] Commit.

### Task 3: iOS-Erweiterung und Übergabe

**Files:**
- Create: `ios/Helfer/Gemeinsam/Schluesselzugriff.swift` (aus `Geraeteschluessel.swift` gezogen), `ios/Helfer/Gemeinsam/Geteiltablage.swift`, `ios/Helfer/Gemeinsam/QrLeser.swift` (Datenfunktion aus `Bildwahl.swift`), `ios/Helfer/Teilen/TeilenController.swift`, `ios/Helfer/Teilen/TeilenBlatt.swift`, `ios/Helfer/Teilen/HelferTeilen.entitlements`, `ios/Helfer/Teilen/PrivacyInfo.xcprivacy`, `ios/HelferTests/GeteiltTests.swift`
- Modify: `ios/project.yml` (Ziel `HelferTeilen`, Abhängigkeit der App, `Schluesselzugriff.swift` im Dienst), `ios/Helfer/App/Seiten/Bildwahl.swift`, `ios/Helfer/App/Modell/HelferModell.swift`, `ios/Helfer/App/HelferApp.swift`, `.github/workflows/ios-helfer.yml` (Vorprüfung „Kennung teilen“, beide Stellen)

**Interfaces:**
- Consumes: Task 1
- Produces: `struct Geteiltablage { func ablegen(_ text: String, jetzt: Date) throws; func abholen(jetzt: Date) -> String? }` (abholen löscht immer, liefert nur Gültiges); `HelferModell.geteiltAbholen(jetzt: Date = .now)`; `enum QrLeser { static func texte(aus daten: Data) -> [String] }`

- [ ] `GeteiltTests` (Speicher im Arbeitsspeicher): abholen nach ablegen liefert Text und löscht; verfallen liefert nil und löscht; zweites ablegen ersetzt; `oeffne(lifeline-helfer://geteilt)` ohne Ablage setzt keine Meldung; mit Org-Link auf Heimat-Seite → Antrag wie `oeffne`.
- [ ] Umsetzen; Blatt: Kopf mit Markenkachel, Augenbraue `teilen_org`/`teilen_einsatz`, Server-Host in Mono, Knopf `teilen_oeffnen`, „Schließen“; bei `keinQr`/`keineEinladung` nur Meldung + „Schließen“. Öffnen: Responder-Kette bis `UIApplication`, `open(_:options:completionHandler:)`; false → `teilen_nicht_geoeffnet`, Übergabe bleibt.
- [ ] Commit; Kompilieren und Tests belegt die PR-Prüfung `ios-pruefung.yml`.

### Task 4: ADR, Regeln, Doku

**Files:** `docs/architektur/entscheidungen/ADR-0187-…md`, `ios/Helfer/AGENTS.md`, `android/helfer/AGENTS.md`, `docs/anwender/kapitel/helfer-anmelden.md`, `docs/betrieb/helfer-app.md`

- [ ] ADR nach `VORLAGE.md` (< 80 Zeilen, Pfade versioniert), Regeln je eine Zeile, Doku-Sätze.
- [ ] `scripts/adr-fuer.sh` und ADR-Wächter grün; Commit.

### Task 5: Gates, Bilder, PR

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e`; Ergebnis im PR unter „Geprüft“.
- [ ] Bilder: Android-Teilen-Menü und iOS-Blatt (Rubens Mac/Simulator, falls erreichbar; sonst CI-Artefakt bzw. Robolectric-Seiten).
- [ ] PR gegen `alpha`, Zunder `review` + `pr_url`.
