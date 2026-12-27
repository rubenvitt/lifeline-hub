# Helfer-App Android — Regeln

Gilt für `android/helfer/` und den Kern `android/helferkern/`, zusätzlich zu `android/AGENTS.md`
und der Wurzel. Entscheidung: ADR-0101; Herleitung: `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`.

- **Eigene native App** (`dev.rubeen.lifeline.helfer`, Compose), kein WebView. „Keine
  Anwendungslogik in der Hülle“ aus `android/AGENTS.md` gilt hier nicht; die Lifeline-Hülle
  bleibt davon unberührt.
- **Logik im Kern:** was ohne Android-SDK geht, steht in `android/helferkern` mit Tests (nur ein
  JDK nötig). `android/helfer` bleibt dünn: Oberfläche, Dienst, Systemdienste.
- **Nur der Server der Kopplung:** die App sendet an keinen anderen Server und nur mit der
  Sitzung dieser Kopplung. Einzige Ausnahme ist der Updater (LLH-2373, ADR-0150): er liest
  `helfer.json` und lädt die APK nur von GitHub (`Updateentscheidung.ERLAUBTE_HOSTS`, eigene
  Vertrauensregel in `network_security_config.xml`), ohne Sitzung, Geräteschlüssel oder Daten der
  Kopplung und des Profils.
- **Heimat und Profil** (ADR-0153): die Heimat (Serveradresse der Einrichtung) und der Geräteschlüssel
  bleiben nach „Ich bin raus“ und `logout` gespeichert, der Schlüssel verschlüsselt mit einem
  Schlüssel aus dem Android Keystore (wie die Sitzung, keine Sicherung). Das Profil (Name,
  Qualifikationen, Telefon) liegt nur auf dem Handy; der Server sieht es erst mit einer Anmeldung.
  Ein Org-QR ohne Profil wartet in der `Heimatablage` (Server und Code) bis „Speichern“ auf der Seite
  „Profil“; nach einem Neustart beginnt die App dann wieder dort, Zurück führt zur Heimat.
- **Teilen → Lifeline Helfer** (LLH-2531, ADR-0187): `MainActivity` nimmt `ACTION_SEND` mit
  genau einem `image/*` an, liest den QR-Code einmal je Intent (`liesQr`, nicht nach einem
  Neuaufbau) und gibt die Texte an `HelferModell.geteilt`; ein Org-QR oder eine Einladung gilt dann
  wie ein geöffneter Link (`oeffne`), sonst die Meldung wie bei „Bild wählen“.
- **Seitenfolge** (LLH-2395): Willkommen, Heimat, Profil, dann Zuhause; welche Seite gilt,
  entscheidet `Anmeldung` (Phasen `Einrichten`, `HeimatWaehlen`, `ProfilBearbeiten`, `Zuhause`,
  `Dabei`). Zuhause listet die Einsätze über `GET /api/helper-devices/me/incidents`, alle 30 s (`LISTE_MS`), nur
  im Vordergrund, und beim Herunterziehen; „Ich bin dabei“ meldet über `…/me/incidents/{id}/join`
  mit dem Profil an. Der Geräteschlüssel geht nur als `Authorization: Bearer` und nur an
  `api/helper-devices/…` (`dienste/Serververbindung.kt`). Ein 401 dort heißt „Freischaltung
  entzogen“. Profilregeln wie der Server (`crates/lifeline-fachmodule/src/helfer/anmeldung.rs`, Fälle
  `src-tauri/faelle/helfer-profil.json`), Einrichtung nach `helfer-einrichtung.json`. Gleiche Seiten
  und Texte wie iOS: jeder feste Text steht als Konstante in `Anzeige`, der Wortlaut in
  `helfer-einrichtung.json` („texte“); `AnzeigeTexteTest` prüft beide Kerne dagegen.
- **Ortung** (ADR-0101): nur ein Vordergrund-Dienst vom Typ `location`, nie
  `ACCESS_BACKGROUND_LOCATION`; nur solange eine Kopplung besteht (Ausnahme: der Fundort der
  Sichtung), Start nur aus dem Vordergrund; sichtbar durch die Benachrichtigung des Dienstes. Kein
  Verlauf, nur die letzte Position, nur im Speicher.
- **Sichtung am Handy** (LLH-2446, Entwurf LLH-2443, ADR-0156; wie iOS, `ios/Helfer/AGENTS.md`):
  Sichten geht ohne Einrichtung, Server und Einsatz, auch von „Willkommen“ aus; die Seiten liegen
  als Vollbild-Ebene über jeder Phase (`SichtungEbene` in `Wurzel`), die Zurück-Taste geht Schritt
  für Schritt (`SichtungsModell.zurueck`). Was gilt, entscheidet `Sichtungslage` im Kern mit den
  Fällen `src-tauri/faelle/helfer-sichtung.json`; `SichtungsModell` führt nur aus. Keine Namen von
  Patienten. Ablage nur in `dienste/Sichtungsablage.kt`: `sichtung.bin` in `noBackupFilesDir`
  (`allowBackup="false"`), AES/GCM mit eigenem Schlüssel im Android Keystore
  (`helfer-sichtung`); eine Ablage, die da ist, deren Schlüssel der Keystore aber nicht hergibt
  oder als fehlend meldet (das tut er auch bei vorübergehenden Fehlern), wird nie überschrieben,
  ihr Schlüssel nie ersetzt und die Lage im Speicher nie durch sie ersetzt (wie iOS); aus der
  Sperre führt nur „Sichtung beenden“. „Sichtung beenden“ und die 72-h-Frist nehmen Datei und
  Schlüssel. Das PDF (`dienste/Sichtungspdf.kt`, `PdfDocument`) liegt nur in
  `cacheDir/sichtung/` und geht über den `FileProvider` `…sichtung` an die gewählte App; weil die
  Ziel-App es oft erst nach der Rückkehr des Teilen-Menüs liest, nimmt die App es beim nächsten
  Teilen, beim Beenden und beim Start. Der Scanner liest dort auch die Barcodes der Taschen
  (`TASCHENFORMATE`). **Fundort:** die einzige Ortung ohne Kopplung und ohne Dienst ist eine
  Messung je neu erfasstem Patienten (`dienste/Fundortmessung.kt`): Recht fein oder grob, gefragt
  vor dem ersten „Patient sichten“, nur aus der geöffneten App, höchstens 6 s, gespeichert nur am
  Patienten, ohne Verlauf; ohne Freigabe kein Fundort.
- **Sichtung an den Hub senden** (LLH-2447, Entwurf LLH-2443, ADR-0156; wie iOS): nur über
  `SichtungsModell`; Ziele (`Sendeziel.liste`), Body (`Sichtungslage.sendeauftrag`, nur offene
  Patienten, Zeiten auf Sekunden, roh über `dienste/Serververbindung.kt`) und die Folge jeder
  Antwort (`entscheideSendung`) entscheidet der Kern (`SichtungSenden.kt`) mit den Fällen
  `sendung`, `antwort_sendung`, `frist_verbunden` und `ziele` in `helfer-sichtung.json`. Zwei
  Wege: über die Heimat mit dem Geräteschlüssel oder über die Kopplung mit ihrer Sitzung; steht
  derselbe Einsatz bei beiden, gilt der Weg der Heimat. Nach dem Verbinden sendet die App jede
  Änderung von selbst, gebündelt nach 2 s (`SichtungsModell.LIVE_MS`), nur im Vordergrund, eine
  Sendung zur Zeit, Fehler mit `Wiederholung`. 403 `not_confirmed` heißt „vorgemerkt“ und beendet
  die Kopplung nicht (nicht über `entscheide` der Kopplung leiten; `HelferModell` meldet die
  Bestätigung mit `kopplungBestaetigt`, das Ende mit `kopplungBeendet`). Verbunden mit offenen
  Patienten löscht die Frist nichts. „Nicht mehr senden“ löst nur die Verbindung am Handy; im Hub
  bleibt alles.
- **Stand vom Hub abholen** (LLH-2451; wie iOS): verbunden und im Vordergrund holt
  `SichtungsModell` den Stand der quittierten Patienten (`POST …/triage/state`, nur lesen): beim
  Öffnen der Übersicht, dann jede Minute (`STAND_MS`), und gleich nach jeder quittierten Sendung.
  Auftrag, Umrechnung auf die Uhr des Handys und Folge der Antwort entscheidet der Kern
  (`SichtungStand.kt`, Fälle `stand` in `helfer-sichtung.json`). Was der Hub hat, steht nur als
  `hubstand` am Patienten, nie als eigene Sichtung, und geht nie zurück an den Hub; Abholen ist
  keine Änderung für die Frist. Seiten zeigen `geltendeKategorie` (jüngere Hub-Sichtung gewinnt,
  mit Marke „Hub“), stornierte Patienten durchgestrichen und ohne Zählung; Nachsichten nur, wenn
  `nimmtSichtung`.
- **Geführte Vorsichtung** (LLH-2449; wie iOS): Verfahren aus `crates/lifeline-fachmodule/src/helfer/vorsichtung.json`, im
  Kern erzeugt (`Vorsichtungsverfahren.kt`, `scripts/vorsichtung-nativ.mjs`, nie von Hand ändern).
  Gang, Vorschlag und Einstellung entscheidet der Kern (`Vorsichtung.kt`, Fälle
  `helfer-vorsichtung.json`); `SichtungsModell` führt nur aus, die Seiten stehen in
  `seiten/VorsichtungSeiten.kt`, die Zurück-Taste geht in der Vorsichtung Frage für Frage. Die
  Einstellung liegt in den SharedPreferences `helfer` (`Sichtungsdienste.vorsichtung`), nicht in
  der Ablage, und bleibt bei „Sichtung beenden“. `GET …/me` fragt die App deshalb auch
  freigeschaltet ab (`triage_method`).
- **Ruhe statt Ende** (403 `no_role`/`tracking_off`): Phase `Ruht` im Kern, der Dienst stoppt
  (Benachrichtigung weg), Kopplung und Sitzung bleiben; die App prüft jede Minute
  (`Ruhegrund.PRUEFABSTAND_S`: Zustand, bei `pruefeMitFortsetzen` dazu `{paused: false}`) und ortet
  wieder, wenn der Kern es entscheidet, gestartet nur im Vordergrund (sonst beim nächsten Öffnen).
  Ohne Ortungsgerät und Person startet sie gar nicht erst. Nur 401, 404 und ein 403 ohne
  `Ruhegrund` beenden die Kopplung.
- **Design-Tokens** nur aus dem Generator `scripts/design/tokens-nativ.mjs`, nie von Hand in
  `Tokens.kt`.
- **Seite und Wirkung aus dem Kern:** welche Seite gilt, entscheidet `Anmeldung`, was der
  Ortungsdienst wann sendet `Sendeplan` (Takt, Puffer, Wiederholung), die Wire-Bodies stehen in
  `Wire.kt`, feste Texte in `Anzeige`. `HelferModell.kt` und `dienste/OrtungsDienst.kt` führen nur
  aus. Für eine Kopplung startet der Dienst nie von selbst (`START_NOT_STICKY`); nur die
  eingeschaltete Alarmierung hält ihn mit `START_STICKY` und startet ihn nach Neustart und Update
  (Abschnitt „Alarme“).
- **Sitzung verschlüsselt:** das Cookie `lifeline_sid` (beim Server unter TLS
  `__Host-lifeline_sid`; die App schickt beide Namen und speichert nur den Wert, ADR-0180) liegt
  nur AES/GCM-verschlüsselt mit einem
  Schlüssel aus dem Android Keystore in den privaten Einstellungen (`dienste/Sitzungsablage.kt`),
  keine Sicherung (`allowBackup="false"`), Anfragen nur über `dienste/Serververbindung.kt`, ohne
  Weiterleitungen (`instanceFollowRedirects = false` an jeder Anfrage; eine 3xx-Antwort gilt als
  Serverfehler), der Code der Einladung nie in der Adresse (`POST …/helpers/targets` mit `{code}`).
- **Bildschirmbilder:** jede Seite hat einen `Testzustand` im Kern (Intent-Extra
  `lifeline.helfer.testzustand`, nur in Debug-Bauten) und ein Bild in
  `android/helfer/src/test/…/BilderTest.kt` (Roborazzi, hell und dunkel, nach
  `android/helfer/build/bilder/`); `android-pruefung.yml` lädt sie als `android-helfer-bilder` hoch.
  Die Bilder der Anwenderdoku (Kapitel `helfer-anmelden`) macht `DokuBilderTest` über
  `scripts/helfer/doku-bilder.sh`; im gewöhnlichen Testlauf überspringt er sich
  (`docs/anwender/AGENTS.md`, „Bilder der Helfer-App“).
- **Ausliefern:** derselbe Signierschlüssel wie die Lifeline-App (`android/AGENTS.md`,
  „Signierschlüssel wechselt nie“), aber nur am Release-Tag: `android-helfer.yml`, Job `tag`
  (Handstart am Tag, auch aus `artefakte.yml`), Environment `signatur` nach der Tag-Herkunft
  (ADR-0132). Version: `HELFER_VERSION` in `scripts/ios/helfer-version.sh` (eine Zählung für
  beide Plattformen), `versionCode` aus der Laufnummer. Danach legen die Jobs `ablegen` und
  `kanal` die APK ans Release und schreiben die Kanäle `android-helfer-alpha|beta|stabil`
  (`helfer.json`, feste `lifeline-helfer.apk`) mit `scripts/release/android-kanal.mjs --app helfer`.
- **Updates** (LLH-2373, ADR-0150): der gemeinsame Updater `android/aktualisierung` mit dem
  Profil `dienste/Helferupdate.kt`. Der Kanal kommt aus `BuildConfig.HELFER_RELEASE` (nur der
  Tag-Bau setzt es), wird beim ersten Start gespeichert und von Updates nie geändert; Debug-,
  PR- und lokale Bauten haben keinen und suchen nichts. Neuer ist ein Stand nach
  `Updateentscheidung.isNeuerNachCode` (Code größer, Version nicht kleiner), weil
  `HELFER_VERSION` selten steigt. **Solange eine Kopplung besteht, installiert der Updater nie
  von selbst** (`inArbeit`, ein Update beendet Ortung und Empfang), nur der Hinweis „Neue
  Version bereit“ mit Folgesatz. Ohne Kopplung nach 15 Minuten im Hintergrund ohne Rückfrage
  des Systems; einen Installationsweg beim Start vor der Oberfläche wie die Lifeline-App hat die
  Helfer-App nicht. Texte des Hinweises in `Aktualisierung` (Kern).
- **PR-APKs sind Test-Pakete** (LLH-2211, Nachtrag ADR-0101): mit dem Label `apk-helfer` baut der
  Job `pr` den Build-Typ `pr` (`:helfer:assemblePr`): Paket `dev.rubeen.lifeline.helfer.pr`, Name
  „Lifeline Helfer PR“ (`src/pr/res`), signiert mit dem eingecheckten Debug-Schlüssel
  `pr-debug.keystore` (Passwort `android`, kein Geheimnis). Sie liegt neben der echten App und ist
  nie ein Update für sie. Den Schlüssel nie gegen einen geheimen tauschen, nie den
  Produktionsschlüssel an einen PR-Bau geben.
- **Lokal bauen** (mit SDK): `LC_ALL=C.UTF-8 android/gradlew -p android :helfer:testDebugUnitTest
  :helfer:assembleDebug`; der Kern allein ohne SDK: `LC_ALL=C.UTF-8 android/gradlew -p
  android/helferkern test`.

## Aufträge (Stufe 2, ADR-0176)

- **Ein Dienst für Ortung und Empfang** mit einer Benachrichtigung, Typen
  `location|remoteMessaging`. Er startet beim Einlösen immer aus dem Vordergrund, ohne Ortung nur
  mit `remoteMessaging`; kein Pushdienst von Google. Die Kopplung startet nie von selbst wieder;
  den Selbststart gibt es nur für die Alarmierung (Abschnitt „Alarme“).
- **Empfang** über `GET /api/incidents/{id}/live` (Ereignis `helfer_auftrag`) ab `aktiv`; SSE-Lesen,
  Wiederverbinden, Ordnung, Quittungsstand und „Mitteilung ja/nein“ entscheidet `helferkern`
  (`Livestrom`, `Empfang`, `Auftraege`) mit den Fällen `src-tauri/faelle/helfer-auftrag.json`.
- **Zeilenschritte (LLH-2154):** je eigener Empfängerzeile Annehmen (ein Tipp) und Ablehnen
  (Rückfrage mit „Grund“), angenommen dann Erledigt (Rückfrage mit „Rückmeldung“) über
  `POST …/recipients/{id}/accept|decline|complete`; „Übernommen“ (`acknowledge`) bietet die App nicht
  mehr an. Stand, Knöpfe, Ordnung, Rückfragen und die Angaben des Details entscheidet
  `Auftraege` (Fälle `schritt`, `ordnung`); nichts wird vorgemerkt, ein gescheiterter Schritt
  nennt „Bitte über Funk bestätigen“ an der Zeile.
- **Kartensprung (LLH-2163):** der Ort mit Koordinate öffnet per `geo:`-Link
  (`Auftraege.kartenlink`, Fälle `karte`) die Karten-App am Punkt mit Ortstext, ohne Navigation;
  ohne Karten-App bleibt der Ort Text.
- **Mitteilungen** im Kanal „Aufträge“ (`auftraege-pager`), `VISIBILITY_PRIVATE`, öffentliche
  Fassung „Neuer Auftrag“. Ohne Mitteilungsrecht Hinweis in „Angemeldet“. Aufträge nie auf die Platte.
- **Pager (LLH-2157):** Pagerton `res/raw/pagerton.wav` (nur aus `scripts/helfer/pagerton.sh`) mit
  `USAGE_ALARM`, `CATEGORY_ALARM`, `FLAG_INSISTENT` und Full-Screen-Intent auf `PagerActivity`
  (über dem Sperrbildschirm, ohne Inhalt; sichtbar macht sie die Mitteilung still). Ein Kanal ist
  unveränderlich: ein neuer Ton braucht eine neue Kanal-Kennung, die alte wird gelöscht.
  Erinnerungen entscheidet `Auftraege.erinnerungFaellig` (Fälle `erinnerung`), der Dienst prüft alle 15 s.

## Alarme (ADR-0176, LLH-2568)

- **Nur eigene Handys:** Karte „Alarmierung“ auf Zuhause nur am freigeschalteten Handy mit
  Profil (`HelferModell.zeigtAlarmierung`). Der Schalter liegt unverschlüsselt in der
  `Heimatablage` (`alarmierung`, kein Geheimnis). Der Wechsel auf „geteilt“ und ein 401 schalten
  ihn aus.
- **Ein Dienst:** `OrtungsDienst` hält bei Schalter an zusätzlich den Gerätestrom
  `GET /api/helper-devices/me/live` (`dienste/Geraeteempfang.kt`), auch ohne Kopplung, dann nur
  mit `remoteMessaging`. Das Ende einer Kopplung beendet nur Ortung und Auftragsempfang
  (`beendeKopplung`); der Dienst endet erst, wenn weder Kopplung noch Schalter ihn braucht.
  `START_STICKY` nur bei Schalter an. `Ortungsstand.dienstLaeuft` heißt nur „Dienst läuft“;
  ob er eine Kopplung führt, sagt `Ortungsstand.kopplungImDienst` (Hinweis „Empfang starten“,
  Vorgaben aus dem Hintergrund).
- **Selbststart:** `dienste/SelbststartEmpfaenger.kt` (`BOOT_COMPLETED`, Recht
  `RECEIVE_BOOT_COMPLETED`) und `PaketErsetzt` (`MY_PACKAGE_REPLACED`) starten den Dienst nur mit
  Schalter an und freigeschaltetem Gerät (`Selbststart.soll` im Kern), nur als
  `remoteMessaging`: `location` darf Android aus einem Empfänger nicht starten. Das Manifest
  behält `location|remoteMessaging` (ADR-Prüfungen).
- **Genau einmal klingeln:** Dienst und Modell laden `GET me/alarms` über
  `Geraeteempfang.uebernimm`; `Alarmstand` merkt in einem synchronisierten Schritt, was
  klingelt, und meldet `delivered`, sobald die Mitteilung am Gerät gemeldet hat (nie für den
  Probealarm, `alarm_id` 0; ohne Netz beim nächsten Laden noch einmal). Jedes GET holt vorher
  `Alarmstand.beginneLauf()`: ein Lauf, der vor einem schon übernommenen, einer Antwort, einem
  Ende oder dem Vergessen begann, gilt nicht; eine eigene Antwort fällt nie auf `null` zurück,
  beendete Alarme bleiben weg. „Fehlt“ heißt auf der Alarmseite nur aus einem Lauf nach dem
  Öffnen „beendet“. Nach jedem (Neu-)Verbinden lädt der Dienst, denn der Strom wiederholt
  nichts. Alarme nur im Speicher; das Ende einer Kopplung räumt `Alarmstand` nicht ab. Nach
  Neustart oder Update ist der Alarmstand leer: offene, unbeantwortete Alarme klingeln erneut
  (bewusst, lieber doppelt als verpasst).
- **Alarmseite** in einem eigenen Vollbild-`Dialog`, damit sie über jedem Dialog der Seite
  darunter liegt; Testzustände `alarm`, `alarm-beantwortet`, `alarm-ueber-blatt` (über „Ich bin
  raus?“).
- **Mitteilung** im Kanal „Alarmierung“ (`dienste/Alarmmitteilungen.kt`): Pagerton mit
  `USAGE_ALARM`, `FLAG_INSISTENT`, Vollbild über `PagerActivity` (nur „Alarm“ und „Ansehen“,
  Extra `lifeline.helfer.alarm`), `VISIBILITY_PRIVATE` mit öffentlicher Fassung „Alarm“.
  Erinnerung nach `Alarme.erinnerungsstufe`, Prüfung alle 15 s. Kein Alarmtext und kein
  Geräteschlüssel ins Log.
- **Antwort und Anmelden:** Folgen aus dem Kern (`Alarme.antwortfolge`, `anmelden`,
  `anmeldefolge`, Fälle `src-tauri/faelle/helfer-alarm.json`). Angemeldet wird mit `alarm_id`,
  ohne Ziel, `track` nur mit schon erteiltem Ortungsrecht (die Alarmseite fragt nie). Antwortet
  die Organisation mit 422 `tracking_not_allowed`, folgt ein zweiter Versuch ohne Ortung. Die
  Phase geht dafür wie „Ich bin dabei“ über `DabeiGewaehlt` → `Eingeloest`.
- **Hinweise der Karte:** Mitteilungen aus, Akku-Optimierung (Sprung in
  `ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS`, kein Recht dafür), Vollbild verboten, einmal
  nach dem Einschalten der Neustart-Satz, Strom nicht verbunden. „Probealarm an mich“ nur bei
  stehendem Strom.
