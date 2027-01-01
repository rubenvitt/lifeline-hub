# Betrieb: Helfer-App „Lageline Helfer“ (iPhone, Android)

Die Helfer-App ist eine **eigene native App** (SwiftUI, Compose), kein Webview und keine Hülle
([ADR-0101](../architektur/entscheidungen/ADR-0101-die-helfer-app-ist-eine-eigene-native-app-und-ortet-im-hintergrund-nur-fuer-eine-aktive-helfer-kopplung.md)).
Helfende melden sich damit an einem Einsatz an, empfangen Aufträge und melden auf Wunsch ihre
Position an die Einsatzleitung; die Bedienung steht im Anwenderkapitel
[Helfer anmelden](../anwender/kapitel/helfer-anmelden.md), die Datenschutzvorlage unter
[`docs/datenschutz/dsfa-vorlage-ortung.md`](../datenschutz/dsfa-vorlage-ortung.md). Neben ihr
bleiben die [iOS-App](ios-app.md) und die [Android-App](android-app.md) unverändert.

Quellcode und Regeln: `ios/Helfer/` ([`ios/Helfer/AGENTS.md`](../../ios/Helfer/AGENTS.md)),
`android/helfer/` ([`android/helfer/AGENTS.md`](../../android/helfer/AGENTS.md)) und die Kerne
`ios/HelferKern`, `android/helferkern`. Herleitung:
`docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, für Heimat, Helfergerät und
Vermittlung `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`
([ADR-0153](../architektur/entscheidungen/ADR-0153-ein-freigeschaltetes-helfergeraet-sieht-die-laufenden-einsaetze-seiner-organisation-und-meldet-sich-an-seiner-heimat-an.md)).

## Kennungen

| | iOS | Android |
|---|---|---|
| Bundle-ID / Application-ID | `dev.rubeen.lifeline.helfer` | `dev.rubeen.lifeline.helfer` |
| Erweiterung (Live-Aktivität) | `dev.rubeen.lifeline.helfer.aktivitaet` | – |
| Erweiterung (Mitteilungsdienst, ADR-0105) | `dev.rubeen.lifeline.helfer.dienst` | – |
| Erweiterung (Teilen, ADR-0187) | `dev.rubeen.lifeline.helfer.teilen` | – (Intent-Filter `ACTION_SEND` der App) |
| Team | `H95J852PKP` | – |
| App Store Connect | „Lageline Helfer“, App-ID 6838950939 | – |
| Verteilung | App Store „nicht gelistet“ (stabil, [App Store](#app-store-iphone)); TestFlight: „Intern“ (alle Stände), „Extern“ mit öffentlichem Link (Beta, stabil) | APK-Kanäle `android-helfer-*` mit Selbst-Updater |
| Signierung | App-Store-Connect-API-Schlüssel (`APP_STORE_CONNECT_*`), automatisch | derselbe Keystore wie die Lageline-App (`ANDROID_KEY*`) |
| Version | `scripts/ios/helfer-version.sh` (`HELFER_VERSION`, einzige Stelle) | dieselbe Quelle (`versionName` in `android/helfer/build.gradle.kts`) |

Der **Android-Signierschlüssel ist derselbe** wie der der Lageline-App: Keystore und die vier
Geheimnisse `ANDROID_KEY*` werden mitbenutzt, ein zweiter Keystore entsteht nicht. Er wechselt nie
(`android/AGENTS.md`, „Signierschlüssel wechselt nie“); sonst lässt sich keine installierte App
mehr aktualisieren.

Bis zum Januar 2027 hieß die App „Lifeline Helfer“. Kennungen, Links (`lifeline-helfer://`) und der
Dateiname `lifeline-helfer.apk` behalten den alten Namen: nur so bleibt sie für Apple und Android
dieselbe App und aktualisiert sich über die vorhandene. Der Name bei Apple wechselt getrennt davon,
siehe [iOS-App](ios-app.md#name-in-app-store-connect).

## Org-Schalter: Ortung einschalten

Anmelden, Bestätigen und Aufträge gehen ohne Schalter; ohne ihn gibt es nur keine Ortung, auch mit
installierter App nicht: Die App bietet „Mich orten lassen“ dann nicht an. Die Organisation schaltet in
der Verwaltung unter „Einsatz-Vorgaben“ im Bereich „Ortung“ **„Ortung im Einsatz“** ein. Der
Dialog verlangt die Bestätigung, dass eine Einwilligung der Helfenden bzw. eine
Betriebsvereinbarung vorliegt; der Server speichert, wer es wann bestätigt hat. „Auch Personen
orten“ ist ein zweiter Schalter und nur bei eingeschalteter Ortung frei. Vorher die Vorlage
`docs/datenschutz/dsfa-vorlage-ortung.md` durcharbeiten. Ausschalten geht ohne Rückfrage und nimmt
„Auch Personen orten“ mit; die Positionen der Personen laufender Helfer verschwinden dabei von der
Karte (`crates/lifeline-einsatz/src/org/einstellungen.rs`, `speichern`).

## Heimat, Org-QR und Helfergerät

LLH-2391, LLH-2393, ADR-0153. Die App hat eine **Heimat**: den Server ihrer Organisation, meist den
Hub. Sie wird bei der Ersteinrichtung gesetzt, mit dem **Org-QR** oder nur als Adresse, und
bleibt nach „Ich bin raus“ und nach dem Ende einer Anmeldung; erst „Heimat ändern“ ersetzt sie.

Der Org-QR kommt auf drei Wegen in die App (LLH-2530): mit der Kamera, mit „Bild wählen“ aus einem
Bild (Bildauswahl des Systems ohne Fotorecht; erkannt auf dem Handy mit ML Kit bzw. Vision, das
Bild geht an keinen Server und wird nicht gespeichert) oder von Hand mit „Adresse eingeben“ und
„Org-Code“ (die App baut daraus `https://<adresse>/helfer-org#<CODE>`). Der Scanner des Einsatz-QR
hat ebenso „Bild wählen“. Welcher QR-Code eines Bilds gilt und wie die Eingabe von Hand gelesen
wird, legen die gemeinsamen Fälle `aus_bild` und `eingabe_org` in
`src-tauri/faelle/helfer-einrichtung.json` fest.

- **Org-QR:** `https://<server>/helfer-org#<CODE>`, angelegt in der Verwaltung unter „Stammdaten“ →
  „Helfergeräte“ (nur System-Admins). Code wie bei der Helfer-Einladung (8 Zeichen, nur als
  SHA-256 gespeichert), ohne Ablauf; je Organisation gilt einer, „Ersetzen …“ widerruft den alten.
  Den Code zeigt die Seite nur gleich nach dem Anlegen oder Ersetzen, zusammen mit der Adresse
  zum Eintippen (Host ohne `https://`); das Blatt „Drucken …“ danach aufhängen oder weitergeben.
- **Weiche `/helfer-org`** (LLH-2456): Scannt jemand den Org-QR mit der Kamera des Systems, öffnet
  der Browser diese Seite. Sie zeigt „Adresse“ und „Org-Code“ zum Kopieren, „In Lageline Helfer
  öffnen“ und die Bezugswege der App wie `/helfer`. Sie fragt den Server nichts; der Code bleibt
  im Fragment und erreicht kein Zugriffsprotokoll. Der Knopf öffnet die App mit
  `lifeline-helfer://heimat?server=<server>#<CODE>`; die App liest ihn wie den Org-QR. Vor dem
  Einrichten merkt sie ihn sich bis zur Seite „Heimat“, auf der Seite „Heimat“ beantragt sie
  sofort, mit derselben Heimat und laufendem Antrag oder Freischaltung tut sie nichts, mit einer
  anderen Heimat (oder ohne bzw. mit entzogener Freischaltung) fragt sie „Heimat ändern?“, und
  während einer Anmeldung sagt sie nur, dass es erst nach „Ich bin raus“ geht (gemeinsame Fälle
  `org_link`). Universal Links und App Links gibt es dafür nicht: Sie verlangen, dass die Domains
  beim Bau der App feststehen, und jede Organisation betreibt ihren eigenen Server.
- **Antrag:** `POST /api/helper-devices/enroll` mit Code, Name aus dem Profil (bzw. „Geteiltes
  Gerät“), Gerätename (Android `MANUFACTURER MODEL`, iOS das Gerätemodell) und ob es ein
  geteiltes Gerät ist.
  Öffentlich, gedrosselt wie das Einlösen einer Helfer-Einladung. Die App erhält einmal den
  **Geräteschlüssel** `llh_hg_…` (Bearer); der Server speichert nur den Hash. Der Schlüssel öffnet
  nur die Routen aus `HELFERGERAET_ROUTEN` (`crates/lifeline-fuehrung/src/helfer/geraet.rs`): eigener Stand, Liste der
  Einsätze, Ziele, „Ich bin dabei“ und das Senden einer Sichtung (siehe „Sichtung am Handy“). Er
  ist kein Konto und keine Sitzung.
- **Freischalten:** der Admin unter „Helfergeräte“ („Freischalten“, „Ablehnen“, „Sperren“,
  „Entfernen“); jede Aktion steht in der Admin-Spur als „Helfergerät #<id>“, ohne Namen. Ein
  abgelehnter Antrag wird gelöscht. Beide Tabellen (`helfer_geraet`, `helfer_org_einladung`) sind
  instanzlokal und werden nicht gespiegelt: Ein Handy ist nur an seiner Heimat freigeschaltet.
- **Liste:** laufende Einsätze der Organisation mit „Selbstanmeldung aus der App“, nur Stichwort,
  Ort, Beginn und führende Stelle. Die App lädt sie bei geöffneter Seite alle 30 Sekunden.
- **Auf dem Gerät** liegen Heimat, Nutzung und Stand der Freischaltung im Klartext, der
  Geräteschlüssel verschlüsselt (Android: AES/GCM mit Schlüssel aus dem Keystore; iOS:
  Schlüsselbund, nur dieses Gerät), das Profil nur bei „Mein Handy“ (Android verschlüsselt, iOS
  Datei mit Data Protection) und nie in der Gerätesicherung
  (`android/helfer/.../dienste/Heimatablage.kt`, `Profilablage.kt`,
  `ios/Helfer/App/Dienste/Heimatablage.swift`, `Profilablage.swift`).

Der Einsatz-QR (Helfer-Einladung, `/helfer#…`) bleibt daneben: für Handys ohne Freischaltung, für
Einsätze, die die Liste nicht anbietet, und für einen anderen Server als die Heimat.

## Vermittlung Hub → ELW

LLH-2392, ADR-0153 (Nachtrag). Führt ein ELW den Einsatz und hält der Hub nur den Spiegel, meldet
sich das Handy trotzdem an seiner Heimat, dem Hub, an. Der Hub legt dort eine vermittelte
Helfer-Kopplung an und reicht Anmeldung, Zieländerung, Pause, „Ich bin raus“, Abmeldung und
Quittungen über die Instanzkopplung an das ELW weiter (`crates/lifeline-fuehrung/src/helfer/vermittlung/`); Bestätigung,
Ablehnung, Aufträge und Ende schickt das ELW im selben Abgleich zurück. Positionen puffert der Hub
nur im Speicher und höchstens 2 Minuten (`POSITION_ALTER_MAX`).

- **Fähigkeit `helfer_vermittlung`:** Das ELW nennt sie in jeder Meldung (`MeldenAnfrage`,
  `crates/lifeline-fuehrung/src/instanz/melden.rs`); der Hub speichert sie an der Kopplung
  (`instanz_kopplung.gegenueber_helfer_vermittlung`). Jede Instanz dieser Fassung nennt sie
  immer; es gibt keinen Schalter. Ein ELW älterer Fassung nennt sie nicht, dann zeigt die App am
  Einsatz „Nur vor Ort per QR“.
- **Nur über eine Standardkopplung,** bei der sich das ELW beim Hub meldet; über eine
  Direktkopplung vor Ort wird nicht vermittelt („Nur vor Ort per QR“).
- **Takt:** Das ELW holt die Meldungen mit dem Abgleich des Spiegels, alle 5 Sekunden. Hat es sich
  länger als 180 Sekunden nicht gemeldet, zeigt die App „ELW gerade nicht erreichbar“; die
  Anmeldung wartet im Ausgang des Hubs.
- **Ausgang:** Eine Meldung bleibt in `helfer_vermittlung_ausgang`, bis das ELW sie quittiert.
  Höchstens 500 offene Meldungen je Einsatz; darüber antwortet der Hub dem Handy mit 503
  `relay_backlog` („Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.“).
  Nach 24 Stunden löscht der Takt eine unzugestellte Meldung, außer „Ich bin raus“ und Abmeldung.
- **Führungswechsel:** Wechselt die Führung des Einsatzes, enden alle Helfer-Kopplungen des
  Einsatzes an beiden Seiten (Grund `lead_changed`); Helfende melden sich neu an.
- **Am Spiegel** gibt es keinen Einsatz-QR; Einladungen legt die Einsatzverwaltung am ELW an.

## Sichtung am Handy

LLH-2445 bis LLH-2447 und LLH-2450, ADR-0184 (ersetzt ADR-0156); für Anwender: Kapitel „Sichtung mit der Helfer-App“. Sichten geht
ohne Einrichtung, ohne Server und ohne Einsatz. Was gilt (Nummer der Tasche aufbereiten,
vorläufige Nummer, Fristen, Body und Antworten beim Senden), entscheiden die Kerne `HelferKern`
und `helferkern` gegen die gemeinsamen Fälle `src-tauri/faelle/helfer-sichtung.json`; der Server
liest dieselbe Datei.

- **Ablage:** genau eine Sichtung je Handy, als `sichtung.bin`, verschlüsselt mit AES-GCM und einem
  eigenen Schlüssel, nicht in der Gerätesicherung.
  - iOS: im Verzeichnis der `Profilablage`, Schlüssel im Schlüsselbund mit
    `…WhenUnlockedThisDeviceOnly`, Dateischutz `.complete`
    (`ios/Helfer/App/Dienste/Sichtungsablage.swift`).
  - Android: in `noBackupFilesDir` (`allowBackup="false"`), Schlüssel `helfer-sichtung` im Android
    Keystore (`android/helfer/.../dienste/Sichtungsablage.kt`).
  - Gibt der Schlüsselspeicher den Schlüssel einer vorhandenen Ablage nicht her (vor dem ersten
    Entsperren, Fehler des Keystore), überschreibt die App die Datei nie und ersetzt den Schlüssel
    nie; die Sichtung bleibt gesperrt, bis jemand „Sichtung beenden“ wählt.
- **Keine Namen von Patienten:** Am Handy stehen Nummer (PAT-Nummer oder vorläufig), Kategorien mit
  Uhrzeit, Notiz (höchstens 200 Zeichen), je Patient ein Fundort und „gesichtet von“ (Name aus dem
  Profil, am geteilten Gerät leer).
- **Löschen:** „Sichtung beenden“ und die Frist nehmen Datei und Schlüssel. Die Frist löscht
  72 Stunden nach der letzten Änderung, nicht aber, solange die Sichtung mit einem Einsatz
  verbunden oder dort vorgemerkt ist und noch Patienten offen sind (Fälle `frist`,
  `frist_verbunden`).
- **PDF:** „Als PDF teilen“ schreibt die Datei nur für das Teilen-Menü: iOS nach `tmp/Sichtung/`,
  solange das Teilen-Blatt offen ist; Android nach `cacheDir/sichtung/` über den `FileProvider`
  `…sichtung`, gelöscht beim nächsten Teilen, bei „Sichtung beenden“ und beim Start der App. Was die gewählte App
  damit tut, liegt außerhalb der Helfer-App.
- **Fundort:** die einzige Ortung ohne Anmeldung an einem Einsatz. Eine Messung je neu erfasstem
  Patienten, nur aus der geöffneten App, höchstens 6 Sekunden, gespeichert nur am Patienten, ohne
  Verlauf und ohne Dienst; ohne Standortfreigabe kein Fundort.
- **Senden:** an die Heimat mit dem Geräteschlüssel (`GET /api/helper-devices/me/triage/incidents`
  für die Liste, `POST /api/helper-devices/me/incidents/{id}/triage`) oder über eine bestätigte
  Helfer-Kopplung (`POST /api/devices/me/triage`, Routenliste `HELFER` in `crates/lifeline-fuehrung/src/geraet/mod.rs`).
  Ziel ist ein aktiver Einsatz der Organisation mit Modul „Personen“. Führt ihn ein ELW, reicht
  der Hub die Sendung weiter (nächster Abschnitt); ohne diesen Weg antwortet ein Spiegel 409
  `relayed_incident`. Einen eigenen Schalter gibt es nicht. Nach dem ersten Senden schickt die App jede Änderung von selbst,
  gebündelt nach 2 Sekunden, nur bei geöffneter App.
- **Stand abholen** (LLH-2451): `POST /api/helper-devices/me/incidents/{id}/triage/state` bzw.
  `POST /api/devices/me/triage/state` über die Kopplung, nur lesend, gleiche Prüfung des Ziels
  wie das Senden. Body: je Patient `client_id` und die eigenen `triage_ids` (höchstens 500
  Patienten); Antwort je bekanntem Patienten Registriernummer, aktuelle Kategorie mit Uhrzeit,
  `own`, `cancelled`, `whereabouts`, `accepts_triage` und die Serverzeit. Unbekannte Kennungen
  fehlen in der Antwort. Die App fragt verbunden und im Vordergrund jede Minute, beim Öffnen der
  Übersicht und nach jeder quittierten Sendung; kein ETB-Eintrag, kein Log mit Nummer oder
  Kategorie. Führt ein ELW den Einsatz (LLH-2608), liest der Hub den Stand aus seinem Spiegel,
  unter denselben Bedingungen wie das Weiterreichen (nächster Abschnitt; eine Kopplung nur, wenn
  sie an diese Instanzkopplung vermittelt ist). Hat sich das ELW länger als 60 Sekunden nicht
  gemeldet, antwortet er 202 `{status: "relayed"}`, und die App behält ihren letzten Stand.
- **Am Server** (`crates/lifeline-fuehrung/src/helfer/sichtung.rs`, Migration `0422_helfer_sichtung.sql`): Abgleich über
  `client_id`, dann über die aufbereitete PAT-Nummer; Uhr des Handys über `sent_at` umgerechnet;
  je Sendung ein ETB-Eintrag und höchstens ein Hinweis „Sichtung I“. Erfasser ist ein
  Gerätekonto ohne Rolle, nie die Person, die das Gerät freigeschaltet hat. Der Name „gesichtet
  von“ steht als `herkunft_name` an der Sichtung und wird mit dem Einsatz geschwärzt
  (`crates/lifeline-einsatz/src/einsatz/schwaerzung_registry.rs`). Kein Log mit Nummer, Notiz, Name oder Koordinate.
- **Weiterreichen an das ELW** (LLH-2450, `crates/lifeline-fuehrung/src/helfer/vermittlung/sichtung.rs`, Migration
  `0473_helfer_sichtung_vermittlung.sql`): nur über eine Standardkopplung, deren ELW die
  Fähigkeiten `helfer_vermittlung` und `helfer_sichtung` nennt; die Liste zeigt den Einsatz dann
  mit `relayable` (und `reachable`, ob sich das ELW in den letzten 180 Sekunden gemeldet hat).
  Der Hub rechnet die Uhr des Handys um, teilt die Sendung in Stücke von höchstens 16 KiB, legt
  sie in `helfer_sichtung_ausgang` und antwortet 202 `{status: "relayed"}`. Das ELW holt die
  Stücke mit dem Abgleich (alle 5 Sekunden), legt die Personen an (je Stück ein ETB-Eintrag) und
  schickt die Antwort mit der nächsten Runde zurück. Die App wiederholt, bis sie 200 mit der
  Quittung des ELW (R-Nummern) oder dessen Ablehnung bekommt; bis dahin zeigt sie „beim ELW“.
  Erfasser am ELW ist das Konto der vermittelten Kopplung bzw. je Hub und Organisation ein Konto
  „Helfergeräte über <Hub>“. Patientendaten liegen am Hub nur bis zur Antwort; Stücke und
  Antworten (`helfer_sichtung_fern` am ELW) löscht der Takt nach 24 Stunden. Höchstens 500
  offene Stücke je Einsatz, darüber 503 `relay_backlog`.

## Bezug und Installation

Eine Organisation gibt Helfenden zwei feste Links, auch als QR-Code; die Seite hinter dem QR der
Einladung (`/helfer`, `frontend/src/geraet/helferBezug.ts`) zeigt beide unter „Noch keine App?“
(LLH-2373, [ADR-0150](../architektur/entscheidungen/ADR-0150-helfende-bekommen-die-helfer-app-ueber-einen-oeffentlichen-testflight-link-und-apk-kanaele-mit-selbst-updater.md);
App Store LLH-2384, [ADR-0154](../architektur/entscheidungen/ADR-0154-die-iphone-helfer-app-kommt-nicht-gelistet-aus-dem-app-store-testflight-bleibt-fuer-beta.md)).
Vorab, ohne laufende Einladung, gibt sie die Seite **„Helfer-App“ der Website** weiter
(`https://lifeline-hub.de/helfer-app/`, LLH-2385): TestFlight-Link und die feste APK je Kanal
(Wahl Stabil, Beta, Alpha; Vorgabe Beta), je als QR-Code mit drei Schritten, druckbar als Blatt
mit dem gewählten Kanal. Sobald der App-Store-Link gesetzt ist (LLH-2406), steht die Wahl über
beiden Paneelen und gilt auch für das iPhone: Stabil zeigt den App Store, Beta und Alpha
TestFlight, wie die Weiche nach dem Stand des Servers. Die Weiche verweist mit
„Installationsanleitung“ dorthin. Die Links der Website sind eine Kopie
(`website/src/daten/helfer-app.json`); ändert sich ein Link in `helferBezug.ts`, schlägt der
Wächter `helferBezug.guard.test.ts` an, bis die Kopie nachgezogen ist.
Dieselbe Seite ist mit ihrem Abschnitt „Hilfe“ die Support-URL im App Store; Datenschutz:
`https://lifeline-hub.de/datenschutz/helfer-app/` (Anbieterangaben in `website/src/daten/anbieter.ts`).

- **iPhone, stabiler Server:** aus dem **App Store**, „nicht gelistet“: nur über den Link
  `https://apps.apple.com/app/id6838950939`, nicht in Suche und Charts, ohne TestFlight und ohne
  90-Tage-Ablauf. Die Weiche zeigt „iPhone: App Store“, sobald `HELFER_APPSTORE_LINK` in
  `helferBezug.ts` steht (nach Apples erster Freigabe, [App Store](#app-store-iphone)); bis dahin
  TestFlight.
- **iPhone, Alpha- und Beta-Server:** über TestFlight. Der Bau lädt jeden Stand in die App
  „Lageline Helfer“ in App Store Connect.
  - Gruppe **„Intern“** verteilt automatisch jeden Stand (nur Mitglieder des Teams, die dort
    eingetragen sind).
  - Gruppe **„Extern“** bekommt nur Beta- und stabile Stände, mit **öffentlichem Link**
    (`https://testflight.apple.com/join/UtP9hGpJ`): jede Apple-ID, bis 10.000 Personen, ohne
    Zugang zu App Store Connect. Externe sehen einen Stand erst nach Apples Beta-Prüfung; meist
    braucht nur der erste Build einer neuen `HELFER_VERSION` die volle Prüfung.
  - Auf dem Gerät „TestFlight“ aus dem App Store laden, den Link öffnen und „Lageline Helfer“
    installieren. Ein Build läuft in TestFlight nach 90 Tagen ab; jedes Release bringt einen neuen.
- **Android:** eine signierte APK an den GitHub-Releases, ohne Konto zu laden, nicht bei Google
  Play. Der Link führt immer zur aktuellen Fassung des Kanals und taugt als QR-Code:

  | Kanal | Link | Stand |
  |---|---|---|
  | Alpha | `https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-alpha/lifeline-helfer.apk` | Bau des letzten Alpha-Tags |
  | Beta | `https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-beta/lifeline-helfer.apk` | Bau des letzten Beta-Tags |
  | Stabil | `https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-stabil/lifeline-helfer.apk` | Bau des letzten stabilen Release (erst ab dem ersten) |

  Die Datei auf dem Gerät öffnen und „Unbekannte Apps installieren“ für den Browser zulassen
  (Schritte wie in der [Android-App](android-app.md#erste-installation)). Danach aktualisiert
  sich die App selbst ([Updates](#updates-android)).

## Bauen und Verteilen

Beide Workflows laufen **nicht bei jedem Push** und sind kein Pflicht-Check (ADR-0048):

| Wunsch | Auslöser |
|---|---|
| iPhone-Build zu TestFlight | PR mit Label **`testflight-helfer`** (beim Setzen und danach bei jedem Push, solange es hängt; jeder Lauf wartet auf die Freigabe im Environment `helfer-pr`) oder „Run workflow“ an `ios-helfer.yml` mit einem Release-Tag als Ref |
| Android-APK | PR mit Label **`apk-helfer`** (ebenso; ergibt ein Test-Paket, siehe unten) oder „Run workflow“ an `android-helfer.yml` mit einem Release-Tag als Ref |

Jeder Workflow hat einen Job `pr` (Label) und einen Job `tag` (Handstart). Der Handstart läuft
nur am Tag: Der Job `herkunft` prüft mit `scripts/release/tag-herkunft.sh`, dass der Tag von der
Release-App auf `alpha`, `beta` oder `main` stammt; erst dann gibt das Environment `signatur` die
Schlüssel frei (ADR-0132, [Environments](environments.md)).

- **iOS** (`ios-helfer.yml`): archiviert das Schema `LifelineHelfer` auf `macos-26` mit Xcode 26.6,
  signiert automatisch und lädt über `scripts/ios/testflight.sh --app helfer` hoch. Die
  Build-Nummer ist die Laufnummer plus 1000; Profile holt `-allowProvisioningUpdates`, die
  Kennungen von App und Erweiterungen aber nicht: Sie müssen vorher registriert sein
  ([Erste Einrichtung](#erste-einrichtung-einmalig), Schritt 1). Die Teilen-Erweiterung öffnet die App auf einem inoffiziellen
  Weg ([ADR-0187](../architektur/entscheidungen/ADR-0187-ein-an-die-helfer-app-geteiltes-bild-gilt-wie-ein-geoeffneter-link-ios-uebergibt-es-ueber-den-schluesselbund.md));
  lehnt die Prüfung das ab, bleibt die Übergabe, und die Person öffnet die App selbst. Die Gruppe „Intern“ verteilt selbst. Am Beta- oder stabilen
  Tag hängt danach der Job `verteilen` (Ubuntu, Environment `signatur`) den Build an „Extern“:
  `scripts/ios/testflight-verteilen.mjs --app helfer` wartet auf Apples Verarbeitung, setzt „Was
  testen“, reicht zur Beta-Prüfung ein und schaltet den öffentlichen Link ein. Den Link schreibt er
  in die Zusammenfassung des Laufs. Vor der ersten bestandenen Beta-Prüfung lehnt Apple das
  Einschalten ab; der Lauf bleibt grün und meldet „noch aus“. Am Alpha-Tag endet der Job sofort.
  Daneben bereitet der Job `store` (Ubuntu, Environment `signatur`) am stabilen Tag die
  App-Store-Version vor, am Beta-Tag nur mit dem Schalter **`store`** beim Handstart
  ([App Store](#app-store-iphone)).
- **Android, Tag** (`android-helfer.yml`, Job `tag`): `:helfer:assembleRelease` mit dem
  Keystore der Lageline-App und dem Tag als `HELFER_RELEASE`, prüft Signatur und Paket und legt
  die APK als Artefakt `android-helfer-apk` ab. `versionCode` ist die Laufnummer plus 1000. Fehlt
  ein Geheimnis, wird der Lauf rot; eine unsignierte APK entsteht nie. Danach (Jobs `ablegen` und
  `kanal`, ohne Environment, nur `contents: write`): die APK als
  `lifeline-helfer-android-<version>-<code>.apk` mit `.sha256` ans Release des Tags, nie
  überschrieben (`scripts/android/apk-ablegen.sh --datei`), dann `helfer.json` und die feste
  `lifeline-helfer.apk` in die Kanäle (siehe [Updates](#updates-android)). Ein Entwurf schreibt
  keinen Kanal. Den Dateinamen bilden `ablegen` und `kanal` selbst aus Version und Code
  (`android-kanal.mjs --app helfer --apk-name`), er ist keine Ausgabe des Jobs `tag`: GitHub
  verwirft eine Job-Ausgabe, deren Wert ein Geheimnis des Jobs enthält („Skip output … since it
  may contain secret“), und der Key-Alias der Signatur steht im Namen (LLH-2442; am Tag
  `v1.0.0-alpha.212` hing deshalb keine Helfer-APK am Release). Fehlt eine der übrigen Ausgaben,
  endet `ablegen` mit diesem Grund.
- **Android, PR** (Job `pr`): `:helfer:assemblePr` ohne jedes Geheimnis. Die APK ist ein
  **Test-Paket**: Paket `dev.rubeen.lifeline.helfer.pr`, Name „Lageline Helfer PR“, signiert mit
  dem eingecheckten Debug-Schlüssel `android/helfer/pr-debug.keystore`. Sie installiert sich
  neben der echten App und nie als deren Update; Artefakt `android-helfer-pr-apk`.
- **iOS, PR** (Job `pr`): baut den Kopf des PRs, aber erst nach Freigabe im Environment
  `helfer-pr` (Prüfer: Ruben). Vor der Freigabe den Diff ansehen: der Lauf sieht die
  App-Store-Connect-Schlüssel.
- **PRs aus Forks** haben keine Secrets; der iOS-Lauf bricht dort mit einer Meldung ab.
- Die Prüfungen der Kerne (`swift test`, Kotlin-Tests, Bildschirmbilder `android-helfer-bilder`)
  laufen im Gate bzw. in `android-pruefung.yml`, nicht in diesen beiden Workflows.

## App Store (iPhone)

LLH-2384, [ADR-0154](../architektur/entscheidungen/ADR-0154-die-iphone-helfer-app-kommt-nicht-gelistet-aus-dem-app-store-testflight-bleibt-fuer-beta.md).
Die App steht **„nicht gelistet“** im App Store (Unlisted App Distribution): volle App-Review wie
jede Store-App, aber nur über den direkten Link zu finden. Sie taugt nur mit der Einladung einer
Organisation; öffentlich gelistet fände sie jeder, ohne etwas damit anfangen zu können. TestFlight
bleibt für Alpha und Beta daneben.

**Was der Workflow tut.** Der Job `store` in `ios-helfer.yml` fährt
`scripts/ios/appstore-vorbereiten.mjs`: stabile Tags immer, Beta-Tags nur mit dem Schalter `store`
(„Run workflow“ an `ios-helfer.yml`, Ref der Beta-Tag, Häkchen „Beta-Tag auch für den App Store
vorbereiten“), Alpha-Tags nie. Er

- legt die Version `HELFER_VERSION` (`scripts/ios/helfer-version.sh`) an oder nimmt die offene
  Version (eine offene mit anderer Nummer benennt er um), Freigabe „automatisch nach der Prüfung“;
- wartet auf Apples Verarbeitung und hängt den Build des Laufs an;
- setzt die Texte aus `ios/Helfer/Store/` (Beschreibung, Werbetext, Schlüsselwörter,
  Support-URL; Name, Untertitel und Datenschutz-URL an den App-Infos; ab der zweiten Version
  „Neuerungen“ aus `neuerungen.txt`);
- füllt leere Review-Notizen mit der Vorlage `review-notizen.txt` und setzt dabei den Zugang aus
  dem Geheimnis `HELFER_REVIEW_ZUGANG` ein (fehlt es, bleibt der Platzhalter stehen), überschreibt
  aber nie vorhandene;
- reicht **nicht** ein. Die Zusammenfassung des Laufs nennt die Schritte von Hand.

Liegt die Version schon bei Apple (in Prüfung, wartet auf Freigabe) oder war sie im Store, ändert
der Job nichts und bleibt grün: dann `HELFER_VERSION` anheben (Apple gibt je Version nur einmal
frei). Neue Stände derselben Version erreichen den Store also nicht von selbst; der Store bekommt
einen Stand nur, wenn sich die Version der App ändert.

**Einreichen (je Version, von Hand):**

1. App Store Connect → Lageline Helfer → Version: Review-Notizen und Kontaktdaten der App-Review
   prüfen. Neu gefüllte Notizen tragen den Zugang schon (Zeile `Zugang: …`); steht dort noch der
   Platzhalter `Zugang: <…>`, fehlt das Geheimnis `HELFER_REVIEW_ZUGANG` (unten).
2. „Zur Prüfung einreichen“. Während der Prüfung ist nichts zu tun: der Testserver bestätigt
   Geräte, die sich mit dem Review-Zugang anmelden, selbst und schickt ihnen einen
   Beispielauftrag.
3. Nach bestandener Prüfung gibt Apple die Version selbst frei.

**Review-Zugang einrichten (einmalig, LLH-2405,
[ADR-0158](../architektur/entscheidungen/ADR-0158-ein-review-zugang-bestaetigt-helfer-nur-mit-startschalter-und-nur-an-der-review-einladung.md)).**
Der Zugang ist ein Startschalter eines **Testservers**, nie eines Servers im Echtbetrieb: Mit ihm
hält der Server einen Einsatz „App-Review (Testzugang)“ mit der Einheit „Review-Team“ und einer
Einladung ohne Ablauf, bestätigt Geräte dieser Einladung nach wenigen Sekunden selbst und schickt
ihnen rund eine halbe Minute später einen Beispielauftrag. Andere Einladungen und Einsätze
desselben Servers bestätigt weiter nur die Einsatzverwaltung. Der Review-Einsatz wird nie an einen
Hub gespiegelt.

1. Einen Code wählen: acht Zeichen aus dem Alphabet der Einladungscodes (Ziffern und
   Großbuchstaben ohne `I`, `L`, `O`, `U`; `crates/lifeline-einsatz/src/geraet/code.rs`), frei gewählt und sonst nirgends
   benutzt.
2. Am Testserver `LIFELINE_REVIEW_ZUGANG_CODE=<Code>` setzen und neu starten. Der Server meldet
   beim Start „Review-Zugang aktiv“ und legt Einsatz, Einheit und Einladung an; er braucht dafür
   einen System-Admin. Ein Wert, der kein Einladungscode ist, bricht den Start ab.
3. Am selben Server „Ortung im Einsatz“ der Organisation einschalten
   ([Org-Schalter](#org-schalter-ortung-einschalten)) und mit `--ios-push` starten, damit die
   Review Ortung und Mitteilungen sieht.
4. Das Geheimnis für die Notizen anlegen, eine Zeile mit Serveradresse und Code:

   ```sh
   gh secret set HELFER_REVIEW_ZUGANG --repo rubenvitt/lifeline-hub --env signatur
   # Eingabe: https://<testserver> · Code XXXX-XXXX
   ```

5. Einmal von Hand, weil das Skript vorhandene Notizen nie überschreibt: in App Store Connect die
   Review-Notizen einer schon angelegten Version und die Notiz unter TestFlight →
   **Beta-App-Review** auf den Stand von `ios/Helfer/Store/de-DE/review-notizen.txt` mit dieser
   Zeile bringen.

Abschalten: Variable entfernen und neu starten; der Server widerruft die Einladung beim Start.
Code wechseln: neuen Wert setzen, neu starten, Geheimnis und Notizen nachziehen. Der Code steht
nur in der Umgebung des Testservers und im Geheimnis, nie im Repo; der Server speichert nur seinen
Hash.

**Einmalig zur ersten Version:**

- **App-Datenschutz** (App → App-Datenschutz) genau wie das Privacy-Manifest der App
  (`ios/Helfer/App/PrivacyInfo.xcprivacy`, geprüft in `ios/HelferTests/PrivacyManifestTests.swift`).
  „Ja, wir erheben Daten“, und je Typ: Zweck nur „App-Funktionalität“, mit der Identität
  verknüpft, nicht für Tracking:
  - Kontaktinformationen → **Name** (Name aus dem Profil, mit dem Antrag des Helfergeräts und
    mit jeder Anmeldung) und **Telefonnummer** (optional im Profil);
  - Standort → **Genauer Standort** (nur während der Anmeldung, ohne Verlauf);
  - Kennungen → **Geräte-ID** (APNs-Token und Push-Kennung);
  - Sonstige Daten → **Andere Datentypen** (Qualifikationen aus dem Profil, Gerätemodell beim
    Antrag des Helfergeräts).

  Begründung (LLH-2404): Nach Apples Wortlaut erhebt nur, wer selbst oder über Drittpartner
  Zugriff hat; die Daten liegen aber auf dem Server der einladenden Organisation, der Anbieter
  sieht sie nicht. Wie bei der Lageline-App (LLH-2071) gilt trotzdem vorsichtig als erhoben, was
  die App an den Server schickt, damit App Review kein Profilformular neben „Keine Daten“
  sieht. Telefon und Qualifikationen stehen schon drin, bevor die App sie sendet (LLH-2394),
  damit die Angabe nur einmal geändert wird. Nicht angegeben: Nutzer-ID (vergibt der Server)
  und Antworten auf Aufträge (Bedienung, keine Nutzungsanalyse). Manifest, Test und Angabe
  ändern sich nur gemeinsam.
- **Bildschirmbilder** 6,9″ (1320 × 2868): auf einem Mac im Simulator „iPhone 17 Pro Max“ die
  UI-Tests der Helfer-App fahren (`-HelferTestzustand <seite>`, etwa `zuhause`, `anmelden`,
  `angemeldet`, `auftraege`; alle in `ios/HelferKern/Sources/HelferKern/Testzustand.swift`) oder die Seiten dort öffnen und mit `xcrun simctl io booted screenshot`
  aufnehmen; in App Store Connect hochladen.
- **Altersfreigabe** ausfüllen (keine der Inhaltsfragen trifft zu), Kategorie
  „Dienstprogramme“, Preis kostenlos.
- **„Nicht gelistet“ beantragen**: nach dem ersten Einreichen als Kontoinhaber das Formular
  [Unlisted App Distribution](https://developer.apple.com/support/unlisted-app-distribution/)
  ausfüllen (App-Name, App-ID 6838950939). Apple lehnt Beta- und Vorabstände ab; die Vorlage der
  Review-Notizen nennt den Wunsch schon. Lehnt Apple den Antrag ab, bleibt die App öffentlich
  gelistet; ein neuer Antrag ist möglich.
- **Nach der ersten Freigabe** `HELFER_APPSTORE_LINK` in `frontend/src/geraet/helferBezug.ts`
  auf `https://apps.apple.com/app/id6838950939` setzen und denselben Link als `appstore` in die
  Kopie der Website (`website/src/daten/helfer-app.json`) schreiben; der Wächter
  `helferBezug.guard.test.ts` ist rot, solange beide auseinanderlaufen. Ab dann zeigt die Weiche
  stabilen Servern den App Store, und die Seite „Helfer-App“ der Website zeigt ihn im Kanal
  Stabil (LLH-2406).

## Updates (Android)

Die Helfer-App nutzt den Updater der Lageline-App (gemeinsames Modul `android/aktualisierung`,
[Android-App, Updates](android-app.md#updates)): Prüfen beim Start, bei der Rückkehr in den
Vordergrund und im Hintergrund höchstens alle 4 Stunden, Laden nur von GitHub mit `sha256`,
dieselben Rückfragen des Systems (das erste Update nach einer Installation aus dem Browser fragt
immer, ab dem zweiten ab Android 12 nicht mehr). Anders als dort:

- **Kanäle:** eigene Releases `android-helfer-alpha`, `android-helfer-beta`,
  `android-helfer-stabil` mit `helfer.json` (`version`, `version_code`, `release`, `url`,
  `sha256`) und der festen `lifeline-helfer.apk`. Welche Kanäle ein Tag fortschreibt und wann die
  feste APK ersetzt wird, ist wie bei der Lageline-App (Alpha-Tag nur Alpha, Beta nur Beta,
  stabil alle drei; die feste APK nur aus dem eigenen Kanal; Alpha nach einem stabilen Release
  wartet auf einen höheren Kern), nur nach dem Release-Tag, an dem gebaut wurde
  (`scripts/release/android-kanal.mjs --app helfer`).
- **Kanal der App:** kommt aus dem Tag des Baus, wird beim ersten Start gespeichert und ändert
  sich nie. Debug-, PR- und lokale Bauten suchen keine Updates.
- **Neuer** ist ein Stand, wenn `version_code` größer und die Version nicht kleiner ist
  (`HELFER_VERSION` steigt selten). Der Kanal geht dazu nur vorwärts nach dem Release-Tag: ein
  Handstart eines älteren Tags (neue Laufnummer, größerer Code) dreht ihn nicht zurück, ein
  Nachbau desselben Tags mit neuem Lauf schreibt ihn fort. „Re-run all jobs“ behält die
  Laufnummer und damit den Code; dieser Bau schreibt weder Release noch Kanal.
- **Installieren nie während einer Kopplung:** Ein Update beendet den Prozess und damit Ortung
  und Auftragsempfang. Solange die App gekoppelt ist, zeigt sie nur „Neue Version bereit“ mit
  „Die Ortung stoppt beim Installieren.“ und „Installieren“. Ohne Kopplung zeigt die Startseite
  den Hinweis ohne Folgesatz und installiert nach 15 Minuten im Hintergrund von selbst, wenn
  Android nicht nachfragt. Einen Installationsweg beim Start vor der Oberfläche hat die
  Helfer-App nicht. Die Startseite nennt unten Version und Build.
- Nach einem Update meldet sie sich mit „Lageline Helfer aktualisiert – zum Öffnen tippen“ (wenn
  Mitteilungen erlaubt sind). Die Kopplung bleibt, die Ortung startet beim Öffnen wieder.

## Erste Einrichtung (einmalig)

1. In App Store Connect die App „Lageline Helfer“ mit der Bundle-ID `dev.rubeen.lifeline.helfer`
   anlegen (ist unter der ASC-App-ID 6838950939 geschehen). Jede Kennung aus [Kennungen](#kennungen)
   (App und Erweiterungen) vorher unter developer.apple.com → Certificates, Identifiers & Profiles
   → Identifiers im Team `H95J852PKP` registrieren, mit der Fähigkeit App Groups
   (`group.dev.rubeen.lifeline.helfer`). Der API-Schlüssel der CI legt keine Kennungen an; fehlt
   eine, scheitert der Upload mit „No profiles for '…' were found“ (LLH-2643: `…helfer.teilen`,
   registriert 22.12.2026). Das gilt auch für jede künftige Erweiterung.
2. In TestFlight die interne Gruppe **„Intern“** anlegen, **automatische Verteilung** einschalten
   und die Tester eintragen.
3. Für „Extern“ (legt der erste Beta-Lauf selbst an): in App Store Connect, Helfer-App →
   TestFlight → **Testinformationen** Beschreibung (Text unter [iOS-App](ios-app.md),
   „Helfer-App“), Feedback-Mail, Kontakt und Datenschutz-URL eintragen; ohne sie lehnt Apple das
   Einreichen ab und `verteilen` wird rot. Unter **Beta-App-Review** den festen Zugang hinterlegen:
   Serveradresse und Code des Review-Zugangs ([App Store](#app-store-iphone), „Review-Zugang
   einrichten“); er läuft nicht ab.
4. Den öffentlichen Link der Gruppe „Extern“ (Zusammenfassung von `verteilen`, oder App Store
   Connect → TestFlight → „Extern“) in `HELFER_TESTFLIGHT_LINK`
   (`frontend/src/geraet/helferBezug.ts`) eintragen. Erledigt (LLH-2400):
   `https://testflight.apple.com/join/UtP9hGpJ`. Ohne Link nennt die Seite für das iPhone nur
   „iPhone: über TestFlight“.
5. Die Secrets `APP_STORE_CONNECT_*` und `ANDROID_KEY*` sind dieselben wie für die Hüllen und
   liegen im Environment `signatur`; die `APP_STORE_CONNECT_*` zusätzlich in `helfer-pr`. Für die
   Helfer-App kommt nur `HELFER_REVIEW_ZUGANG` hinzu (optional, [Environments](environments.md)).
6. App Store: [App Store](#app-store-iphone), „Einmalig zur ersten Version“.
7. Das Tag-Ruleset muss die Kanal-Tags `android-helfer-alpha`, `android-helfer-beta`,
   `android-helfer-stabil` ausnehmen, sonst kann der erste Lauf die Kanal-Releases nicht anlegen
   (Befehl unter [Environments](environments.md), „Helfer-Kanäle nachtragen“).

## Berechtigungen am Gerät

Den Standort fragt die App erst, wenn jemand „Mich orten lassen“ wählt oder zum ersten Mal einen
Patienten sichtet (Fundort); ohne Ortung und ohne Fundort braucht sie keine Standortfreigabe.

- **iOS:** „Beim Verwenden der App“ für den Standort (nie „Immer“), dazu die Kamera für den
  Scanner (QR-Codes, Barcodes der Patiententaschen). Die Ortung im Hintergrund läuft über
  `UIBackgroundModes location` mit Standortanzeige und Live-Aktivität.
- **Android:** Standort „Nur während der Nutzung der App“ (für den Fundort genügt „ungefähr“),
  die Kamera für den Scanner und Benachrichtigungen (ab Android 13); die Ortung läuft als
  Vordergrund-Dienst vom Typ `location` mit dauerhafter Benachrichtigung („Pausieren“), der
  Fundort ohne Dienst. `ACCESS_BACKGROUND_LOCATION` fordert die App nie an.

Wo die App sendet: an ihre Heimat mit dem Geräteschlüssel (Antrag, Stand, Liste, „Ich bin
dabei“, Sichtungen) und an den Server ihrer Kopplung mit deren Sitzung; beides ist der Server der eigenen
Organisation (bei einem Einsatz-QR eines anderen Servers dieser). Auf Android liest dazu der
Updater `helfer.json` und die APK von GitHub, ohne Sitzung und ohne Daten der Kopplung. Das Gerät
hält nur die letzte Position im Speicher, nie auf der Platte; ein Verlauf entsteht nirgends.
