# Helfer-Alarm Android Implementation Plan (LLH-2568)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Android-Helfer-App hält bei eingeschalteter Alarmierung im bestehenden Vordergrund-Dienst den Gerätestrom zur Heimat, klingelt bei einem Alarm wie der Pager, meldet die Zustellung, zeigt eine Alarmseite mit drei Antworten und meldet bei „Komme“ gleich am Einsatz an; nach Neustart und Update startet der Dienst von selbst.

**Architecture:** Entscheidungen im Kern `android/helferkern` (neu `Alarme.kt`, Erweiterung `Livestrom.kt`) gegen `src-tauri/faelle/helfer-alarm.json`; `android/helfer` führt aus (Dienst, Serververbindung, Mitteilungen, Seiten). Der Dienst bekommt einen zweiten Strang (Gerätestrom), unabhängig von der Kopplung.

**Tech Stack:** Kotlin, Jetpack Compose, kotlinx.serialization, JUnit/kotlin.test, Robolectric (Bilder), Gradle.

**Spec:** `docs/superpowers/specs/2026-12-10-wqcwxcnp-helfer-alarm-apps-design.md` (dazu der Eltern-Entwurf `2026-12-10-wqcwxcnp-helfer-alarmierung-design.md` und ADR-0176).

## Global Constraints

- Regeln: `android/helfer/AGENTS.md`, ADR-0176, ADR-0153, ADR-0101, ADR-0150 (Prüfblöcke: `foregroundServiceType="location|remoteMessaging"` bleibt; kein `firebase`; kein `ACCESS_BACKGROUND_LOCATION`; kein `import android.` im `helferkern`; `inArbeit = { Sitzungsablage.isGekoppelt` bleibt als Präfix).
- Stufe 0 ist erledigt (Commit `26eb973a6`): `helfer-alarm.json` mit `meldung`, `antwort`, `minuten`, `anmelden`, `antwort_folge`, `join_folge`, `sse`, `mitteilung`, `erinnerung`, `texte`. **Die Datei nicht ändern.** Passt ein Fall nicht, abbrechen und den Blocker zurückgeben.
- Neue Testzustände, in genau dieser Reihenfolge am Ende von `Testzustand` (iOS hängt dieselben an): `alarmierung`, `alarmierung-hinweis`, `alarm`, `alarm-beantwortet`.
- Feste Texte nur aus `AlarmAnzeige` (Kern), Wortlaut = `texte` in `helfer-alarm.json`; nicht in `Anzeige`/`helfer-einrichtung.json`.
- Wire englisch, wie der Server: `GET api/helper-devices/me/live` (SSE: `helfer_alarm`/`helfer_alarm_ende` mit `{"alarm_id":n}`, `heartbeat` alle 15 s, kein Nachholen: nach jedem Verbinden `GET me/alarms`), `GET api/helper-devices/me/alarms`, `POST …/alarms/{id}/response`, `POST …/alarms/{id}/delivered` (nicht für 0), `POST api/helper-devices/me/test-alarm` (202, 429), `POST …/me/incidents/{id}/join` mit `alarm_id`. Höchstens 2 Ströme je Gerät.
- Geräteschlüssel nur als `Authorization: Bearer`, nur an `api/helper-devices/…`. Nichts davon und kein Alarmtext ins Log. Alarme nur im Speicher.
- Selbststart nur bei Schalter an und freigeschaltetem Gerät, nur mit `FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING` (Android 15 verbietet `location` aus einem Empfänger). Ortung startet wie heute nur aus dem Vordergrund.
- Vollbild über dem Sperrbildschirm wie der Pager, ohne Inhalt (`sperrbild_titel`, `sperrbild_ansehen`).
- Kein neues Recht außer `RECEIVE_BOOT_COMPLETED`. Kein `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`.
- Kein Push, kein PR, kein Zunder-Aufruf, nichts unter `docs/superpowers/` außer dem Abhaken dieses Plans, nichts unter `openspec/`. Bei einer Frage, die nur der Mensch beantworten kann: abbrechen und den Blocker strukturiert zurückgeben.

## Review Focus

- Kopplung endet (401/403/404 der Kopplung) bei Schalter an: Dienst und Gerätestrom laufen weiter, nur die Ortung endet (Test in Task 4).
- Gerätestrom bricht ab (Ende nach 30–45 min, Netzwechsel): Neuverbindung mit Backoff und danach `GET me/alarms`; kein Alarm geht verloren, keiner klingelt doppelt (Test in Task 4).
- 401 auf dem Gerätestrom: Schalter aus, Strom zu, kein Dauer-Reconnect (Test in Task 4).
- Boot mit Schalter aus oder Gerät nicht freigeschaltet: Dienst startet nicht (Test in Task 5).
- Gleichzeitige Antworten (zweimal schnell tippen): ein `response` in Flug, kein doppeltes `join` (Test in Task 6).

---

### Task 1: Kern – Alarm-Typen, Antwort, Folgen, Mitteilung, Erinnerung, Texte, Testzustände

**Files:**
- Create: `android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Alarme.kt`
- Modify: `…/helferkern/Wire.kt` (`HelferAlarm`, `Beitreten.alarmId`), `…/helferkern/Testzustand.kt`
- Test: `android/helferkern/src/test/kotlin/dev/rubeen/lifeline/helferkern/AlarmeFaelleTest.kt` (neu), `TestzustandTest.kt`

**Interfaces (Produces):**
- `@Serializable data class HelferAlarm(id: Long, @SerialName("incident_id") incidentId: Long, keyword: String, location: String? = null, text: String? = null, @SerialName("triggered_at") triggeredAt: String, response: String? = null, minutes: Int? = null)`
- `Beitreten`: `@SerialName("alarm_id") val alarmId: Long? = null`
- `sealed interface Alarmwahl { object Komme; data class KommeIn(val minuten: Int); object KommeNicht }`
- `@Serializable data class Antwortsendung(val response: String, val minutes: Int? = null)`
- `enum class Kopplungslage { KEINE, DIESER_EINSATZ, ANDERER_EINSATZ }`, `enum class Antwortfolge { FERTIG, WEG, BEENDET, ENTZOGEN, FEHLER, WIEDERHOLEN }`, `enum class Anmeldefolge { ANGEMELDET, GESCHLOSSEN, ENTZOGEN, WIEDERHOLEN, FEHLER }`
- `object Alarme`: `MINUTEN = listOf(5, 10, 15, 30)`, `ERINNERUNG_NACH_MS = listOf(120_000L, 300_000L)`, `fun sendung(w: Alarmwahl): Antwortsendung?`, `fun anmelden(antwort: String, kopplung: Kopplungslage): Pair<Boolean, String?>`, `fun antwortfolge(status: Int, grund: String?): Antwortfolge`, `fun anmeldefolge(status: Int, grund: String?): Pair<Anmeldefolge, String?>`, `fun sollMitteilen(a: HelferAlarm, gemeldet: Set<Long>): Boolean`, `fun erinnerungsstufe(a: HelferAlarm, gemeldeteStufe: Int, jetztMs: Long): Int?` (Zeitformat wie `Auftraege.erinnerungsstufe`), `fun meldungTitel(a: HelferAlarm, stufe: Int): String`, `fun meldungText(a: HelferAlarm): String` (Ort und Text durch Zeilenumbruch, wie der Server).
- `object AlarmAnzeige` — je Schlüssel aus `texte` eine Konstante in UPPER_SNAKE (`KARTE_TITEL`, … `DIENST_VERBINDET`), `val ALLE: Map<String, String>`, `fun kommeIn(minuten: Int): String`.
- `Testzustand`: `ALARMIERUNG("alarmierung")`, `ALARMIERUNG_HINWEIS("alarmierung-hinweis")`, `ALARM("alarm")`, `ALARM_BEANTWORTET("alarm-beantwortet")`.

- [x] **Step 1:** `AlarmeFaelleTest` über `GemeinsameFaelle` je Abschnitt: `antwort`, `minuten`, `anmelden`, `antwort_folge`, `join_folge`, `mitteilung`, `erinnerung` (Stufe und `praefix`), `texte` in beiden Richtungen gleich `AlarmAnzeige.ALLE`. `TestzustandTest` um die vier Werte ergänzen.
- [x] **Step 2:** `LC_ALL=C.UTF-8 android/gradlew -p android/helferkern test` → FAIL.
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** PASS.
- [x] **Step 5:** Commit `feat(helfer-android): Alarme im Kern (LLH-2568)`.

### Task 2: Kern – Gerätestrom lesen und entscheiden

**Files:**
- Modify: `…/helferkern/Livestrom.kt`, `…/helferkern/Empfang.kt`
- Test: `AlarmeFaelleTest` (Abschnitt `sse`), bestehende `GemeinsameFaelleTest` bleiben grün (Auftragsstrom unverändert)

**Interfaces (Produces):**
- `LiveEreignis.Alarm(val alarmId: Long)`, `LiveEreignis.Probe`, `LiveEreignis.AlarmEnde(val alarmId: Long)`
- `SseLeser(strom: Strom)` mit `enum class Strom { KOPPLUNG, GERAET }`: im Gerätestrom ist `helfer_auftrag` unbekannt, im Kopplungsstrom bleiben Alarm-Ereignisse unbekannt.
- `object Geraetestrom { fun nachAntwort(status: Int): Folge }` mit `enum class Folge { VERBINDEN, WARTEN, ENTZOGEN }` (200 → VERBINDEN, 401 → ENTZOGEN, sonst WARTEN mit dem vorhandenen Backoff).
- `Dienstanzeige.zeile` kennt den Stand ohne Kopplung (`AlarmAnzeige.DIENST_BEREIT` / `DIENST_VERBINDET`).

- [x] **Step 1:** Tests: `sse`-Fälle mit `Strom.GERAET`; Auftragsfälle (`helfer-auftrag.json` `sse`) mit `Strom.KOPPLUNG` unverändert; `Geraetestrom.nachAntwort`.
- [x] **Step 2:** FAIL.
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** Kern-Tests PASS.
- [x] **Step 5:** Commit.

### Task 3: Serververbindung und Schalter

**Files:**
- Modify: `android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Serververbindung.kt` (`geraeteLive()`, `alarme()`, `antworten()`, `zugestellt()`, `probealarm()`; Bearer nur mit Präfix `GERAET_PFAD`), `…/dienste/Heimatablage.kt` (Schalter `alarmierung` als Boolean, unverschlüsselt, Vorgabe false), `…/dienste/Systemdienste.kt` (Schnittstelle erweitern)
- Test: `android/helfer/src/test/kotlin/dev/rubeen/lifeline/helfer/` (Probedienste, `HelferModellTest`)

- [x] **Step 1:** Tests: Anfragen haben Methode/Pfad/Bearer; `zugestellt(0)` wird nie gesendet; Schalter liest/schreibt und überlebt einen neuen `Heimatablage`-Leser.
- [x] **Step 2:** FAIL (SDK vorher mit `scripts/android/sdk-installieren.sh` einrichten; `android/gradlew -p android :helfer:testDebugUnitTest`).
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** PASS.
- [x] **Step 5:** Commit.

### Task 4: Dienst hält den Gerätestrom, Alarm-Mitteilung, Erinnerung

**Files:**
- Modify: `…/dienste/OrtungsDienst.kt` (zweiter Strang; Start ohne Sitzung bei Schalter an; Ende der Kopplung beendet nur die Ortung; `START_STICKY` bei Schalter an; Dienst endet, wenn weder Kopplung noch Schalter), `…/HelferModell.kt` (`aktualisiereDienst`/`beendeDienst` fallen auf „nur Alarm“ zurück), `…/dienste/Mitteilungen.kt` oder neu `…/dienste/Alarmmitteilungen.kt` (Kanal `alarmierung`: `USAGE_ALARM`, Pagerton, Full-Screen-Intent, `FLAG_INSISTENT`, `VISIBILITY_PRIVATE` mit öffentlicher Fassung `sperrbild_titel`), neu `…/dienste/Alarmstand.kt` (im Speicher: gemeldet, Stufe), `…/PagerActivity.kt` und `…/MainActivity.kt` (Extra `alarm_id`)
- Test: `MitteilungenTest`, Diensttests in `android/helfer/src/test/…`

**Interfaces:** Ereignis `Alarm(n)` → `alarme()` → je `Alarme.sollMitteilen` Mitteilung + `zugestellt(n)`; `Probe` → Mitteilung mit `probealarm_titel`/`probealarm_text`, kein `zugestellt`; `AlarmEnde(n)` → Mitteilung weg, Erinnerung aus; nach jedem Verbinden `alarme()`; Erinnerung alle 15 s über `Alarme.erinnerungsstufe`; 401 → Schalter aus, Strom zu.

- [x] **Step 1:** Tests der Review-Focus-Punkte 1–3 und: Alarm → genau eine Mitteilung und ein `zugestellt`; Neuverbinden mit bekanntem Alarm → keine zweite Mitteilung; Ende → Mitteilung weg; Erinnerung Stufe 1 und 2 je einmal.
- [x] **Step 2:** FAIL.
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** PASS.
- [x] **Step 5:** Commit.

### Task 5: Selbststart nach Boot und Update

**Files:**
- Create: `…/dienste/Selbststart.kt` (Empfänger `BOOT_COMPLETED`), Kern `Selbststart.soll(schalter: Boolean, freigeschaltet: Boolean): Boolean` in `Alarme.kt`
- Modify: `…/dienste/PaketErsetzt.kt` (zusätzlich Dienst starten), `android/helfer/src/main/AndroidManifest.xml` (`RECEIVE_BOOT_COMPLETED`, Empfänger, Kommentare zu ADR-0176), `OrtungsDienst.companion starte` (Start aus Empfänger erlaubt, nur Typ `REMOTE_MESSAGING`)
- Test: Kern-Test für `Selbststart.soll`; Robolectric-Test des Empfängers

- [ ] **Step 1:** Tests: Boot mit Schalter aus → kein Start; nicht freigeschaltet → kein Start; an + freigeschaltet → Start mit nur `REMOTE_MESSAGING`; `MY_PACKAGE_REPLACED` gleich.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Umsetzen.
- [ ] **Step 4:** PASS, und die ADR-Prüfblöcke grün (`./scripts/check-all.sh --nur adr` bzw. der ADR-Schritt).
- [ ] **Step 5:** Commit.

### Task 6: Karte „Alarmierung“, Alarmseite, Antwort und Anmelden

**Files:**
- Create: `…/seiten/AlarmSeite.kt`
- Modify: `…/seiten/ZuhauseSeite.kt` (Karte: Schalter, Erklärung, Hinweise Mitteilungen/Akku mit `einstellungen_oeffnen`/Vollbild/Neustart/nicht verbunden, Probealarm nur bei verbundenem Strom; Band „Offener Alarm“), `…/Wurzel.kt` (Alarmseite als Ebene über jeder Phase), `…/HelferModell.kt`
- Test: `HelferModellTest`

**Interfaces (Produces, im Modell):** `alarmierungAn`, `setzeAlarmierung(an)`, `offeneAlarme`, `geoeffneterAlarm`, `antworte(wahl)`, `erneutAnmelden()`, `probealarm()`, `alarmMeldung`. Ablauf wie iOS: `response` → `Alarme.antwortfolge`; bei `FERTIG` `Alarme.anmelden`; bei `join` `beitreten` mit `alarmId`, `target = null`, `track` = Ortungsrecht schon erteilt (nie fragen); `Alarme.anmeldefolge`; danach `koppeln`. Karte nur bei freigeschaltetem Handy mit Profil; Wechsel auf geteiltes Gerät oder Profil gelöscht → Schalter aus.

- [ ] **Step 1:** Modelltests: „Komme“ ohne Kopplung → `response` + `join` mit `alarm_id`; Wechsel bei Kopplung → kein zweites `join`; anderer Einsatz → nur Antwort, Hinweis; `enrollment_closed` → Hinweis; 503 → `erneut_anmelden`; 409 `alarm_ended` → beendet; Doppeltipp → ein Aufruf; `track` folgt dem Ortungsrecht; geteiltes Gerät → Schalter aus.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Umsetzen.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit.

### Task 7: Bilder, Regeln, Prüfung

**Files:**
- Modify: `HelferModell` (`when (testzustand)` für die vier Werte), Vollbild-Bild nach `PagerBilderTest`, `android/helfer/AGENTS.md` (Stellen, die ADR-0176 widersprechen: Selbstneustart, Dienst nur mit Kopplung; neuer Abschnitt „Alarme (ADR-0176)“), KDoc von `OrtungsDienst` und Manifest-Kommentare

- [ ] **Step 1:** Testzustände mit Beispieldaten; `BilderTest` erzeugt die Bilder.
- [ ] **Step 2:** `LC_ALL=C.UTF-8 android/gradlew -p android/helferkern test` und `android/gradlew -p android :helfer:testDebugUnitTest :helfer:assembleDebug` → grün.
- [ ] **Step 3:** ADR-Prüfblöcke grün.
- [ ] **Step 4:** Commit `docs(helfer-android): Regeln und Bilder der Alarmierung (LLH-2568)`.
- [ ] **Step 5:** Bilderpfade und Ergebnis der Läufe im Abschlussbericht nennen.
