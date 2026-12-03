# Betrieb: Helfer-App „Lifeline Helfer“ (iPhone, Android)

Die Helfer-App ist eine **eigene native App** (SwiftUI, Compose), kein Webview und keine Hülle
([ADR-0101](../architektur/entscheidungen/ADR-0101-die-helfer-app-ist-eine-eigene-native-app-und-ortet-im-hintergrund-nur-fuer-eine-aktive-helfer-kopplung.md)).
Helfende melden damit ihre Position an die Einsatzleitung; die Bedienung steht im Anwenderkapitel
[Helfer anmelden](../anwender/kapitel/helfer-anmelden.md), die Datenschutzvorlage unter
[`docs/datenschutz/dsfa-vorlage-ortung.md`](../datenschutz/dsfa-vorlage-ortung.md). Neben ihr
bleiben die [iOS-App](ios-app.md) und die [Android-App](android-app.md) unverändert.

Quellcode und Regeln: `ios/Helfer/` ([`ios/Helfer/AGENTS.md`](../../ios/Helfer/AGENTS.md)),
`android/helfer/` ([`android/helfer/AGENTS.md`](../../android/helfer/AGENTS.md)) und die Kerne
`ios/HelferKern`, `android/helferkern`. Herleitung:
`docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`.

## Kennungen

| | iOS | Android |
|---|---|---|
| Bundle-ID / Application-ID | `dev.rubeen.lifeline.helfer` | `dev.rubeen.lifeline.helfer` |
| Erweiterung (Live-Aktivität) | `dev.rubeen.lifeline.helfer.aktivitaet` | – |
| Team | `H95J852PKP` | – |
| App Store Connect | „Lifeline Helfer“, App-ID 6838950939 | – |
| Verteilung | App Store „nicht gelistet“ (stabil, [App Store](#app-store-iphone)); TestFlight: „Intern“ (alle Stände), „Extern“ mit öffentlichem Link (Beta, stabil) | APK-Kanäle `android-helfer-*` mit Selbst-Updater |
| Signierung | App-Store-Connect-API-Schlüssel (`APP_STORE_CONNECT_*`), automatisch | derselbe Keystore wie die Lifeline-App (`ANDROID_KEY*`) |
| Version | `scripts/ios/helfer-version.sh` (`HELFER_VERSION`, einzige Stelle) | dieselbe Quelle (`versionName` in `android/helfer/build.gradle.kts`) |

Der **Android-Signierschlüssel ist derselbe** wie der der Lifeline-App: Keystore und die vier
Geheimnisse `ANDROID_KEY*` werden mitbenutzt, ein zweiter Keystore entsteht nicht. Er wechselt nie
(`android/AGENTS.md`, „Signierschlüssel wechselt nie“); sonst lässt sich keine installierte App
mehr aktualisieren.

## Org-Schalter: Ortung einschalten

Ohne Schalter gibt es keine Ortung, auch mit installierter App nicht. Die Organisation schaltet in
der Verwaltung unter „Einsatz-Vorgaben“ im Bereich „Ortung“ **„Ortung im Einsatz“** ein. Der
Dialog verlangt die Bestätigung, dass eine Einwilligung der Helfenden bzw. eine
Betriebsvereinbarung vorliegt; der Server speichert, wer es wann bestätigt hat. „Auch Personen
orten“ ist ein zweiter Schalter und nur bei eingeschalteter Ortung frei. Vorher die Vorlage
`docs/datenschutz/dsfa-vorlage-ortung.md` durcharbeiten. Ausschalten geht ohne Rückfrage, nimmt
„Auch Personen orten“ mit und sperrt „Helfer einladen“.

## Bezug und Installation

Eine Organisation gibt Helfenden zwei feste Links, auch als QR-Code; die Seite hinter dem QR der
Einladung (`/helfer`, `frontend/src/geraet/helferBezug.ts`) zeigt beide unter „Noch keine App?“
(LLH-2373, [ADR-0150](../architektur/entscheidungen/ADR-0150-helfende-bekommen-die-helfer-app-ueber-einen-oeffentlichen-testflight-link-und-apk-kanaele-mit-selbst-updater.md);
App Store LLH-2384, [ADR-0154](../architektur/entscheidungen/ADR-0154-die-iphone-helfer-app-kommt-nicht-gelistet-aus-dem-app-store-testflight-bleibt-fuer-beta.md)).
Vorab, ohne laufende Einladung, gibt sie die Seite **„Helfer-App“ der Website** weiter
(`https://lifeline-hub.de/helfer-app/`, LLH-2385): TestFlight-Link und die feste APK je Kanal
(Wahl Stabil, Beta, Alpha; Vorgabe Beta), je als QR-Code mit drei Schritten, druckbar als Blatt
mit dem gewählten Kanal. Die Weiche verweist mit „Installationsanleitung“ dorthin. Die Links der
Website sind eine Kopie (`website/src/daten/helfer-app.json`); ändert sich ein Link in
`helferBezug.ts`, schlägt der Wächter `helferBezug.guard.test.ts` an, bis die Kopie nachgezogen ist.
Dieselbe Seite ist mit ihrem Abschnitt „Hilfe“ die Support-URL im App Store; Datenschutz:
`https://lifeline-hub.de/datenschutz/helfer-app/` (Anbieterangaben in `website/src/daten/anbieter.ts`).

- **iPhone, stabiler Server:** aus dem **App Store**, „nicht gelistet“: nur über den Link
  `https://apps.apple.com/app/id6838950939`, nicht in Suche und Charts, ohne TestFlight und ohne
  90-Tage-Ablauf. Die Weiche zeigt „iPhone: App Store“, sobald `HELFER_APPSTORE_LINK` in
  `helferBezug.ts` steht (nach Apples erster Freigabe, [App Store](#app-store-iphone)); bis dahin
  TestFlight.
- **iPhone, Alpha- und Beta-Server:** über TestFlight. Der Bau lädt jeden Stand in die App
  „Lifeline Helfer“ in App Store Connect.
  - Gruppe **„Intern“** verteilt automatisch jeden Stand (nur Mitglieder des Teams, die dort
    eingetragen sind).
  - Gruppe **„Extern“** bekommt nur Beta- und stabile Stände, mit **öffentlichem Link**
    (`https://testflight.apple.com/join/BHQQMKzq`): jede Apple-ID, bis 10.000 Personen, ohne
    Zugang zu App Store Connect. Externe sehen einen Stand erst nach Apples Beta-Prüfung; meist
    braucht nur der erste Build einer neuen `HELFER_VERSION` die volle Prüfung.
  - Auf dem Gerät „TestFlight“ aus dem App Store laden, den Link öffnen und „Lifeline Helfer“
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
  Build-Nummer ist die Laufnummer plus 1000; App-ID, Erweiterung und App Group legt
  `-allowProvisioningUpdates` an. Die Gruppe „Intern“ verteilt selbst. Am Beta- oder stabilen
  Tag hängt danach der Job `verteilen` (Ubuntu, Environment `signatur`) den Build an „Extern“:
  `scripts/ios/testflight-verteilen.mjs --app helfer` wartet auf Apples Verarbeitung, setzt „Was
  testen“, reicht zur Beta-Prüfung ein und schaltet den öffentlichen Link ein. Den Link schreibt er
  in die Zusammenfassung des Laufs. Vor der ersten bestandenen Beta-Prüfung lehnt Apple das
  Einschalten ab; der Lauf bleibt grün und meldet „noch aus“. Am Alpha-Tag endet der Job sofort.
  Daneben bereitet der Job `store` (Ubuntu, Environment `signatur`) am stabilen Tag die
  App-Store-Version vor, am Beta-Tag nur mit dem Schalter **`store`** beim Handstart
  ([App Store](#app-store-iphone)).
- **Android, Tag** (`android-helfer.yml`, Job `tag`): `:helfer:assembleRelease` mit dem
  Keystore der Lifeline-App und dem Tag als `HELFER_RELEASE`, prüft Signatur und Paket und legt
  die APK als Artefakt `android-helfer-apk` ab. `versionCode` ist die Laufnummer plus 1000. Fehlt
  ein Geheimnis, wird der Lauf rot; eine unsignierte APK entsteht nie. Danach (Jobs `ablegen` und
  `kanal`, ohne Environment, nur `contents: write`): die APK als
  `lifeline-helfer-android-<version>-<code>.apk` mit `.sha256` ans Release des Tags, nie
  überschrieben (`scripts/android/apk-ablegen.sh --datei`), dann `helfer.json` und die feste
  `lifeline-helfer.apk` in die Kanäle (siehe [Updates](#updates-android)). Ein Entwurf schreibt
  keinen Kanal.
- **Android, PR** (Job `pr`): `:helfer:assemblePr` ohne jedes Geheimnis. Die APK ist ein
  **Test-Paket**: Paket `dev.rubeen.lifeline.helfer.pr`, Name „Lifeline Helfer PR“, signiert mit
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
  Support-URL; Untertitel und Datenschutz-URL an den App-Infos; ab der zweiten Version
  „Neuerungen“ aus `neuerungen.txt`);
- füllt leere Review-Notizen mit der Vorlage `review-notizen.txt`, überschreibt aber nie
  vorhandene;
- reicht **nicht** ein. Die Zusammenfassung des Laufs nennt die Schritte von Hand.

Liegt die Version schon bei Apple (in Prüfung, wartet auf Freigabe) oder war sie im Store, ändert
der Job nichts und bleibt grün: dann `HELFER_VERSION` anheben (Apple gibt je Version nur einmal
frei). Neue Stände derselben Version erreichen den Store also nicht von selbst; der Store bekommt
einen Stand nur, wenn sich die Version der App ändert.

**Einreichen (je Version, von Hand):**

1. Auf einem Testserver mit eingeschalteter Ortung eine Helfer-Einladung erzeugen (Gültigkeit
   72 Stunden, [Helfer anmelden](../anwender/kapitel/helfer-anmelden.md)).
2. App Store Connect → Lifeline Helfer → Version: in den Review-Notizen die Zeile `Zugang: <…>`
   durch Serveradresse und Code ersetzen; Kontaktdaten der App-Review prüfen.
3. „Zur Prüfung einreichen“. Während der Prüfung den Testserver mehrmals am Tag ansehen und
   wartende Helfer bestätigen: die Review kommt sonst nicht über „Wartet auf Bestätigung“
   hinaus. Läuft die Einladung ab, bevor Apple prüft, eine neue erzeugen und die Notiz ändern.
   Einen Zugang ohne diesen Handgriff klärt LLH-2405.
4. Nach bestandener Prüfung gibt Apple die Version selbst frei.

**Einmalig zur ersten Version:**

- **App-Datenschutz** (App → App-Datenschutz) genau wie das Privacy-Manifest der App
  (`ios/Helfer/App/PrivacyInfo.xcprivacy`, geprüft in `ios/HelferTests/PrivacyManifestTests.swift`).
  „Ja, wir erheben Daten“, und je Typ: Zweck nur „App-Funktionalität“, mit der Identität
  verknüpft, nicht für Tracking:
  - Kontaktinformationen → **Name** (Anzeigename, Name aus dem Profil) und **Telefonnummer**
    (optional im Profil);
  - Standort → **Genauer Standort** (nur während der Anmeldung, ohne Verlauf);
  - Kennungen → **Geräte-ID** (APNs-Token und Push-Kennung);
  - Sonstige Daten → **Andere Datentypen** (Qualifikationen aus dem Profil).

  Begründung (LLH-2404): Nach Apples Wortlaut erhebt nur, wer selbst oder über Drittpartner
  Zugriff hat; die Daten liegen aber auf dem Server der einladenden Organisation, der Anbieter
  sieht sie nicht. Wie bei der Lifeline-App (LLH-2071) gilt trotzdem vorsichtig als erhoben, was
  die App an den Server schickt, damit App Review kein Profilformular neben „Keine Daten“
  sieht. Telefon und Qualifikationen stehen schon drin, bevor die App sie sendet (LLH-2394),
  damit die Angabe nur einmal geändert wird. Nicht angegeben: Nutzer-ID (vergibt der Server)
  und Antworten auf Aufträge (Bedienung, keine Nutzungsanalyse). Manifest, Test und Angabe
  ändern sich nur gemeinsam.
- **Bildschirmbilder** 6,9″ (1320 × 2868): auf einem Mac im Simulator „iPhone 17 Pro Max“ die
  UI-Tests der Helfer-App fahren (`-HelferTestzustand <seite>`, Seiten Start, Anmelden,
  Angemeldet, Aufträge) oder die Seiten dort öffnen und mit `xcrun simctl io booted screenshot`
  aufnehmen; in App Store Connect hochladen.
- **Altersfreigabe** ausfüllen (keine der Inhaltsfragen trifft zu), Kategorie
  „Dienstprogramme“, Preis kostenlos.
- **„Nicht gelistet“ beantragen**: nach dem ersten Einreichen als Kontoinhaber das Formular
  [Unlisted App Distribution](https://developer.apple.com/support/unlisted-app-distribution/)
  ausfüllen (App-Name, App-ID 6838950939). Apple lehnt Beta- und Vorabstände ab; die Vorlage der
  Review-Notizen nennt den Wunsch schon. Lehnt Apple den Antrag ab, bleibt die App öffentlich
  gelistet; ein neuer Antrag ist möglich.
- **Nach der ersten Freigabe** `HELFER_APPSTORE_LINK` in `frontend/src/geraet/helferBezug.ts`
  auf `https://apps.apple.com/app/id6838950939` setzen; ab dann zeigt die Weiche stabilen
  Servern den App Store.

## Updates (Android)

Die Helfer-App nutzt den Updater der Lifeline-App (gemeinsames Modul `android/aktualisierung`,
[Android-App, Updates](android-app.md#updates)): Prüfen beim Start, bei der Rückkehr in den
Vordergrund und im Hintergrund höchstens alle 4 Stunden, Laden nur von GitHub mit `sha256`,
dieselben Rückfragen des Systems (das erste Update nach einer Installation aus dem Browser fragt
immer, ab dem zweiten ab Android 12 nicht mehr). Anders als dort:

- **Kanäle:** eigene Releases `android-helfer-alpha`, `android-helfer-beta`,
  `android-helfer-stabil` mit `helfer.json` (`version`, `version_code`, `release`, `url`,
  `sha256`) und der festen `lifeline-helfer.apk`. Welche Kanäle ein Tag fortschreibt und wann die
  feste APK ersetzt wird, ist wie bei der Lifeline-App (Alpha-Tag nur Alpha, Beta nur Beta,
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
- Nach einem Update meldet sie sich mit „Lifeline Helfer aktualisiert – zum Öffnen tippen“ (wenn
  Mitteilungen erlaubt sind). Die Kopplung bleibt, die Ortung startet beim Öffnen wieder.

## Erste Einrichtung (einmalig)

1. In App Store Connect die App „Lifeline Helfer“ mit der Bundle-ID `dev.rubeen.lifeline.helfer`
   anlegen (ist unter der ASC-App-ID 6838950939 geschehen).
2. In TestFlight die interne Gruppe **„Intern“** anlegen, **automatische Verteilung** einschalten
   und die Tester eintragen.
3. Für „Extern“ (legt der erste Beta-Lauf selbst an): in App Store Connect, Helfer-App →
   TestFlight → **Testinformationen** Beschreibung (Text unter [iOS-App](ios-app.md),
   „Helfer-App“), Feedback-Mail, Kontakt und Datenschutz-URL eintragen; ohne sie lehnt Apple das
   Einreichen ab und `verteilen` wird rot. Unter **Beta-App-Review** einen Zugang hinterlegen:
   eine Einladung eines Testservers (höchstens 72 Stunden gültig) mit Server und Code in der
   Notiz; bei einer Ablehnung wegen eines abgelaufenen Codes neu erzeugen.
4. Den öffentlichen Link der Gruppe „Extern“ (Zusammenfassung von `verteilen`, oder App Store
   Connect → TestFlight → „Extern“) in `HELFER_TESTFLIGHT_LINK`
   (`frontend/src/geraet/helferBezug.ts`) eintragen. Erledigt (LLH-2400):
   `https://testflight.apple.com/join/BHQQMKzq`. Ohne Link nennt die Seite für das iPhone nur
   „iPhone: über TestFlight“.
5. Die Secrets `APP_STORE_CONNECT_*` und `ANDROID_KEY*` sind dieselben wie für die Hüllen und
   liegen im Environment `signatur`; die `APP_STORE_CONNECT_*` zusätzlich in `helfer-pr`. Für die
   Helfer-App kommen keine neuen hinzu ([Environments](environments.md)).
6. App Store: [App Store](#app-store-iphone), „Einmalig zur ersten Version“.
7. Das Tag-Ruleset muss die Kanal-Tags `android-helfer-alpha`, `android-helfer-beta`,
   `android-helfer-stabil` ausnehmen, sonst kann der erste Lauf die Kanal-Releases nicht anlegen
   (Befehl unter [Environments](environments.md), „Helfer-Kanäle nachtragen“).

## Berechtigungen am Gerät

- **iOS:** „Beim Verwenden der App“ für den Standort (nie „Immer“), dazu die Kamera für den
  QR-Scanner. Die Ortung im Hintergrund läuft über `UIBackgroundModes location` mit
  Standortanzeige und Live-Aktivität.
- **Android:** Standort „Nur während der Nutzung der App“ und Benachrichtigungen; die Ortung
  läuft als Vordergrund-Dienst vom Typ `location` mit dauerhafter Benachrichtigung („Pausieren“).
  `ACCESS_BACKGROUND_LOCATION` fordert die App nie an.

Wo die App sendet: nur an den Server ihrer Kopplung und nur mit deren Sitzung. Auf Android liest
dazu der Updater `helfer.json` und die APK von GitHub, ohne Sitzung und ohne Daten der Kopplung.
Das Gerät hält nur die letzte Position im Speicher, nie auf der Platte; ein Verlauf entsteht
nirgends.
