# Helfer-App iOS — Regeln

Gilt für `ios/Helfer/` und den Kern `ios/HelferKern/`, zusätzlich zu `ios/AGENTS.md` und der
Wurzel. Entscheidung: ADR-0101; Herleitung: `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`.

- **Eigene native App** (`dev.rubeen.lifeline.helfer`, SwiftUI), kein Webview. „Keine
  Anwendungslogik in der Hülle“ aus `ios/AGENTS.md` gilt hier nicht; die Lifeline-Hülle bleibt
  davon unberührt.
- **Logik im Kern:** was ohne UIKit, CoreLocation und SwiftUI geht, steht in `ios/HelferKern` mit
  Tests (`swift test`). `ios/Helfer` bleibt dünn: Ansichten, Systemdienste.
- **Nur der Server der Kopplung:** die App sendet an keinen anderen Server und nur mit der
  Sitzung dieser Kopplung. Anfragen nur über `App/Dienste/Serververbindung.swift`, ohne
  Weiterleitungen (`OhneWeiterleitung`; eine 3xx-Antwort gilt als Serverfehler), der Code der
  Einladung nie in der Adresse (`POST …/helpers/targets` mit `{code}`).
- **Ruhe statt Ende** (403 `no_role`/`tracking_off`): Phase `ruht` im Kern, Ortung und
  Live-Aktivität aus, Kopplung und Sitzung bleiben; die App prüft jede Minute (Zustand, bei Ortung
  aus dazu `{paused: false}`) und ortet wieder, wenn der Kern es entscheidet, gestartet nur im
  Vordergrund. Ohne Ortungsgerät und Person startet sie gar nicht erst.
- **Heimat und Profil** (ADR-0153): die Heimat (Serveradresse der Einrichtung) und der Geräteschlüssel
  bleiben nach „Ich bin raus“ und `logout` gespeichert, der Schlüssel im Schlüsselbund (nie in
  `UserDefaults`, nie in der Sicherung). Das Profil (Name, Qualifikationen, Telefon) liegt nur auf
  dem Handy; der Server sieht es erst mit einer Anmeldung. Ein Org-QR ohne Profil wartet in der
  `Heimatablage` (Server und Code) bis „Speichern“ auf „Wer bist du?“; nach einem Neustart beginnt
  die App dann wieder auf dieser Seite.
- **Teilen → Lifeline Helfer** (LLH-2531, ADR-0187): die Erweiterung `HelferTeilen` liest den
  QR-Code eines geteilten Bilds auf dem Handy und übergibt nur den Text über die `Geteiltablage`
  (Schlüsselbund der App Group, zehn Minuten, genau einmal); die App holt ihn beim Aktivwerden oder
  mit `lifeline-helfer://geteilt` ab und behandelt ihn wie einen geöffneten Link. Die Erweiterung
  bindet nur Dateien ohne Modell ein (`ios/project.yml`); Übergabe und QR-Leser nicht in die
  Live-Aktivität.
- **Seitenfolge** (LLH-2394): Willkommen, Heimat, Profil, dann Zuhause; welche Seite gilt,
  entscheidet `Anmeldung` (Phasen `einrichten`, `heimatWaehlen`, `profilBearbeiten`, `zuhause`,
  `dabei`). Zuhause listet die Einsätze über `GET /api/helper-devices/me/incidents`, alle 30 s, nur
  im Vordergrund, und beim Herunterziehen; „Ich bin dabei“ meldet über `…/me/incidents/{id}/join`
  mit dem Profil an. Der Geräteschlüssel geht nur als `Authorization: Bearer` und nur an
  `api/helper-devices/…` (`Serververbindung.baueAnfrage`). Ein 401 dort heißt „Freischaltung
  entzogen“. Profilregeln wie der Server (`crates/lifeline-fachmodule/src/helfer/anmeldung.rs`, Fälle
  `src-tauri/faelle/helfer-profil.json`), Einrichtung nach `helfer-einrichtung.json`. Gleiche Seiten
  und Texte wie Android: jeder feste Text steht als Konstante in `Anzeige`, der Wortlaut in
  `helfer-einrichtung.json` („texte“); `AnzeigeTexteTests` prüft beide Kerne dagegen (neue Konstante
  auch in dessen Liste eintragen).
- **Ortung** (ADR-0101): nur „When in Use“ plus `UIBackgroundModes location`, nie
  `NSLocationAlways…`; nur solange eine Kopplung besteht (Ausnahme: der Fundort der Sichtung), Start nur aus dem Vordergrund; sichtbar
  durch Standortanzeige und Live-Aktivität. Kein Verlauf, nur die letzte Position, nur im
  Speicher.
- **Sichtung am Handy** (LLH-2445, Entwurf LLH-2443, ADR-0156): Sichten geht ohne Einrichtung,
  Server und Einsatz, auch von „Willkommen“ aus; die Seiten liegen in einer Vollbild-Hülle über
  jeder Phase (`SichtungHuelle`). Was gilt (Nummer der Tasche aufbereiten, vorläufige Nummer
  `S7-001`, „Betroffen, nicht gesichtet“ nur zuerst, Zähler, Liste, Grenzen wie am Server,
  72-h-Frist, Inhalt des PDF), entscheidet `Sichtungslage` im Kern mit den Fällen
  `src-tauri/faelle/helfer-sichtung.json`; ihre Feldnamen folgen dem Body von `POST …/triage`, die
  Ablageform ist aber nicht der Body (Fundort als Objekt, `changed_at`): das Senden (LLH-2447) baut
  den Body eigens und sichert ihn mit einem gemeinsamen Fall. Eine Ablage, die da ist, aber nicht
  lesbar (vor dem ersten Entsperren), wird nie überschrieben und ihr Schlüssel nie ersetzt.
  Keine Namen von Patienten. Ablage nur in `Sichtungsablage`: `sichtung.bin` im Verzeichnis der
  `Profilablage` (ohne Sicherung), AES-GCM mit eigenem Schlüssel im Schlüsselbund
  (`…WhenUnlockedThisDeviceOnly`), Dateischutz `.complete`; „Sichtung beenden“ und die Frist nehmen
  Datei und Schlüssel. Das PDF liegt nur, solange das Teilen-Blatt offen ist, in `tmp/Sichtung/`.
  **Fundort:** die einzige Ortung ohne Kopplung ist eine Messung je neu erfasstem Patienten
  (`Fundortdienst`): „When in Use“, aus dem Vordergrund, höchstens 6 s, gespeichert nur am
  Patienten, ohne Verlauf; ohne Freigabe kein Fundort.
- **Sichtung an den Hub senden** (LLH-2447, Entwurf LLH-2443 E8, E9, E13–E16, ADR-0156): nur
  über `SichtungsModell`; Ziele, Body (`Sichtungslage.sendeauftrag`, nur offene Patienten, roh
  über `Serververbindung`, nie durch `Wire.encoder`) und die Folge jeder Antwort
  (`entscheideSendung`) entscheidet der Kern mit den Fällen `sendung`, `antwort_sendung`,
  `frist_verbunden` und `ziele` in `src-tauri/faelle/helfer-sichtung.json`. Zwei Wege: über die
  Heimat mit dem Geräteschlüssel oder über die Kopplung mit ihrer Sitzung; steht derselbe Einsatz
  bei beiden, gilt der Weg der Heimat. Nach dem Verbinden sendet die App jede Änderung von
  selbst, gebündelt nach 2 s, nur im Vordergrund, eine Sendung zur Zeit, Fehler mit
  `Wiederholung`. 403 `not_confirmed` heißt „vorgemerkt“ und beendet die Kopplung nicht (nicht
  über `entscheide` der Kopplung leiten). Verbunden mit offenen Patienten löscht die Frist nichts.
  „Nicht mehr senden“ löst nur die Verbindung am Handy; im Hub bleibt alles.
- **Stand vom Hub abholen** (LLH-2451): verbunden und im Vordergrund holt `SichtungsModell` den
  Stand der quittierten Patienten (`POST …/triage/state`, nur lesen): beim Öffnen der Übersicht,
  dann jede Minute, und gleich nach jeder quittierten Sendung. Auftrag, Umrechnung auf die Uhr des
  Handys und Folge der Antwort entscheidet der Kern (`SichtungStand.swift`, Fälle `stand` in
  `helfer-sichtung.json`). Was der Hub hat, steht nur als `hubstand` am Patienten, nie als eigene
  Sichtung, und geht nie zurück an den Hub; Abholen ist keine Änderung für die Frist. Seiten zeigen
  `geltendeKategorie` (jüngere Hub-Sichtung gewinnt, mit Marke „Hub“), stornierte Patienten
  durchgestrichen und ohne Zählung; Nachsichten nur, wenn `nimmtSichtung`.
- **Geführte Vorsichtung** (LLH-2449): mSTaRT, PRIOR und tacSTART stehen einmal in
  `crates/lifeline-fachmodule/src/helfer/vorsichtung.json`; `scripts/vorsichtung-nativ.mjs` erzeugt daraus
  `HelferKern/Vorsichtungsverfahren.swift` (nie von Hand ändern, Wächter in Schritt 21 von
  `check-all.sh`). Den Gang durch die Fragen, den Vorschlag und die Einstellung entscheiden
  `Vorsichtungsgang` und `Vorsichtungseinstellung` im Kern mit den Fällen
  `src-tauri/faelle/helfer-vorsichtung.json`; `SichtungsModell` führt nur aus, die Seiten stehen in
  `Seiten/VorsichtungSeiten.swift`. Grund und Verfahren gehen nur mit, wenn die gewählte Fläche
  der Vorschlag ist (`Vorsichtungsvorschlag.vorsichtung(fuer:)`). Die Einstellung liegt in den
  `UserDefaults` (kein Geheimnis), nicht in der Ablage; die Vorgabe der Organisation kommt aus
  `GET /api/helper-devices/me` (`triage_method`). Neue Verfahren nur über die JSON-Quelle.
- **Nur auf diesem Gerät** (HUEL-07): Sitzung (`Sitzungsablage`) und Push-Schlüssel
  (`Schluesselbund`) liegen im Schlüsselbund mit `…ThisDeviceOnly`, beim Start zieht
  `HelferModell` ältere Push-Schlüssel nach (Regel: `ios/AGENTS.md`, „Daten nur auf diesem
  Gerät“). Dateien legt die App nur im Verzeichnis der `Profilablage` ab (Profil, Sichtung), das wie
  `Datenverzeichnis` der Hülle aus der Gerätesicherung genommen ist.
- **Design-Tokens** nur aus dem Generator `scripts/design/tokens-nativ.mjs`, nie von Hand in
  `Tokens.swift`.
- **Version** nur aus `scripts/ios/helfer-version.sh` (eigene Zählung, nicht `[workspace.package]`),
  Build-Nummer aus `ios-helfer.yml`; TestFlight über `scripts/ios/testflight.sh --app helfer`.
  Der App Store gibt je Version nur einmal frei: eine neue Store-Version braucht eine höhere
  `HELFER_VERSION` (ADR-0154). Store-Texte nur in `ios/Helfer/Store/` (`appstore-vorbereiten.mjs`).
- **Seite und Wirkung aus dem Kern:** welche Seite gilt, entscheidet `Anmeldung`, was der
  Ortungsdienst wann sendet `Sendeplan` (Takt, Puffer, Wiederholung, Lebenszeichen nur mit frischer
  Messung), feste Texte `Anzeige`; `App/Modell/HelferModell.swift` und
  `App/Dienste/Ortungsdienst.swift` führen nur aus. Jede Seite hat ein Bild in
  `ios/HelferUITests` (Startargument `-HelferTestzustand <seite>`, ohne Netz und Ablage).
- **Zeiten wie Android** (LLH-2457): Uhrzeit und Tag nur über `Anzeige.uhrzeit` (`HH:mm`) und
  `Anzeige.tagUndUhrzeit` (`dd.MM. HH:mm`), nie `formatted(date:time:)` oder `.dateTime`: die
  folgen der Region des Geräts (12 h, Komma). Mitlaufende Abstände (`Text(_:style: .relative)`)
  stehen unter `.environment(\.locale, Anzeige.sprache)`, an der App-Wurzel und in der
  Live-Aktivität.
- **Aufträge (Stufe 2, ADR-0176):** Push nur über das Relais an das Ziel `LifelineHelfer`
  (`aps-environment`), entschlüsselt im Mitteilungsdienst `ios/Helfer/Dienst`
  (`dev.rubeen.lifeline.helfer.dienst`). Ordnung der Liste, Stand und Knöpfe der eigenen Zeile
  (LLH-2154: Annehmen mit einem Tipp, Ablehnen und Erledigt mit Rückfrage; `Schrittstand`,
  `Zeilenschritt`, `Zeilenlage`), Angaben der Detailseite, der Kartensprung vom Ort (LLH-2163:
  `AuftragAnzeige.kartenlink`, Apple-Karten mit Punkt und Ortstext, keine Navigation), Nutzlast und „Mitteilung ja/nein“
  entscheidet `HelferKern` (`Auftraege`, `AuftragAnzeige`, `PagerNutzlast`) mit den Fällen
  `src-tauri/faelle/helfer-auftrag.json`. Die ältere Quittung (`…/acknowledge`) bietet die App
  nicht mehr an. Pager (LLH-2157): Ton `Helfer/App/Pagerton.caf` (nur aus
  `scripts/helfer/pagerton.sh`), Erinnerungen schickt der Server (`w` im Klartext → „Erinnerung · “).
  Critical Alerts (LLH-2158): die App fragt `.criticalAlert` mit und meldet `critical_alerts` bei
  der Push-Anmeldung (neu, sobald sich die Einstellung ändert); nur dann schickt der Server die
  Relais-Stufe `kritisch`, und der Mitteilungsdienst nimmt den Pagerton als kritischen Ton. Das
  Entitlement `com.apple.developer.usernotifications.critical-alerts` kommt erst nach Apples
  Freigabe in `LifelineHelfer.entitlements`; ohne Profil dafür scheitert das Signieren. Keine eigene Live-Verbindung: offen lädt die App bei
  Push und beim Öffnen neu. Aufträge nie auf die Platte. Mitteilungen abgelehnt → Hinweis in
  „Angemeldet“.
- **Alarme (ADR-0176, LLH-2569):** Alarmierung ohne Kopplung, nur auf dem eigenen,
  freigeschalteten Handy mit Profil (Karte „Alarmierung“ auf Zuhause, Schalter vorgegeben aus,
  Stand in `Heimatablage`). **Gerätepush:** eigene Kennung und eigener Push-Schlüssel
  (`Geraetepush`), getrennt von der Kopplung; `PUT/DELETE api/helper-devices/me/push` mit dem
  Geräteschlüssel. Anmelden beim Einschalten, nach neuem Token und bei geänderter
  Critical-Einstellung; Abmelden beim Ausschalten, vor einem Heimatwechsel (an die alte Heimat)
  und auf geteiltem Gerät; Ende der Freischaltung (401) schaltet ohne Abmelden aus.
  **Geteilter Geräteschlüssel:** `Gemeinsam/Geraeteschluessel.swift`, Dienst
  `dev.rubeen.lifeline.helfer.heimat` in der Schlüsselbundgruppe (`LifelineSchluesselbundGruppe`),
  `AfterFirstUnlockThisDeviceOnly`; der alte Eintrag zieht beim Start einmal um. Nur App und
  Mitteilungsdienst lesen ihn. **Mitteilungsdienst:** unterscheidet nach dem Entschlüsseln Auftrag
  (`PagerNutzlast`) und Alarm (`AlarmNutzlast`); sein einziger Netzaufruf ist
  `POST …/alarms/{id}/delivered` (`Dienst/Zustellmeldung.swift`), ohne zu warten; der Probealarm
  (`alarm_id` 0) meldet nichts. **Antwort und Anmelden:** Alarmseite über jeder Phase (Mitteilung
  oder Band „Offener Alarm“); Antwort, Folge und Hinweise entscheidet der Kern (`Alarme`,
  `AlarmAnzeige`, Fälle `src-tauri/faelle/helfer-alarm.json`); nach „Komme“ meldet die App mit
  `alarm_id` ohne Ziel an, Ortung nur mit schon erteiltem Recht, nie fragen (422
  `tracking_not_allowed`: einmal ohne Ortung, wie Android); eine Antwort zur Zeit,
  keine Wiederholung von selbst („Erneut anmelden“). Alarme nur im Speicher, kein Log von Text,
  Token oder Schlüssel. **Testzustände:** `alarmierung`, `alarmierung-hinweis`, `alarm`,
  `alarm-beantwortet`, `alarm-ueber-blatt` (Alarmseite im eigenen Fenster über jedem Blatt, wie Android); Modelltests über die Naht `HelferModell.netz`
  (`Serververbindung.Transport`) und `Alarmsystem`.
