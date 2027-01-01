# Betrieb: iOS-App (iPhone, iPad)

Die iOS-App „Lageline“ ist eine **Hülle** um die Webanwendung (LLH-1978,
[ADR-0068](../architektur/entscheidungen/ADR-0068-die-ios-huelle-ist-eine-eigene-swift-app-ohne-anwendungslogik-die-die-serveroberflaeche-laedt.md)).
Sie lädt die https-Adresse des Einsatzservers in einen Webview, wie die
[Desktop-App](desktop-app.md). Anwendung, Daten und Anmeldung liegen auf dem Server. Die Hülle
bringt das Onboarding, eine Serverliste mit einem eigenen Datenspeicher je Server, native
Status-Seiten, die Anmeldung im Systembrowser, Downloads mit dem Teilen-Blatt, Drucken, die
Meldung bei offener App, Meldungen bei geschlossener App über Apple Push (siehe „Meldungen im
Hintergrund“), die Zahl am App-Symbol und Haptik mit.

Anforderungen: Specs `ios-huelle`, `huellen-vertrag` und `ios-auslieferung`, für den Push
[ADR-0090](../architektur/entscheidungen/ADR-0090-ios-push-laeuft-ueber-ein-relais-mit-ende-zu-ende-verschluesselter-nutzlast.md).
Quellcode und Regeln: `ios/` ([`ios/AGENTS.md`](../../ios/AGENTS.md)). Herleitung: `design.md`
der Change `t39ltxxi-ios-huelle`, für den Push
`docs/superpowers/specs/2026-11-22-mbbk7iwo-ios-apns-alarme-design.md`.

## Bezug und Installation (TestFlight)

Die App gibt es nur über **TestFlight**, nicht im App Store. Sie läuft auf iPhone und iPad ab
iOS bzw. iPadOS 17.4.

1. Eine Person mit Zugang zu App Store Connect lädt die Testerin oder den Tester ein: unter
   „TestFlight“ in die Gruppe **„Intern“** (nur Mitglieder des Teams in App Store Connect, bekommt
   jeden Kanal samt Alpha) oder in die Gruppe **„Extern“** (beliebige Apple-Accounts, bekommt nur
   Beta und stabil). Den ersten Build einer neuen Version für externe Tester prüft Apple vorher
   (Beta-App-Review).
2. Auf dem Gerät die App **TestFlight** aus dem App Store laden und die Einladung (Mail oder
   öffentlicher Link) annehmen.
3. In TestFlight „Lageline“ installieren. Neue Builds bietet TestFlight selbst an; „Automatische
   Updates“ lässt sich dort je App einschalten. Ein Build läuft in TestFlight nach 90 Tagen ab.

**Welche Stände kommen an** (LLH-1988,
[ADR-0080](../architektur/entscheidungen/ADR-0080-jeder-freigegebene-tag-geht-zu-testflight-und-alpha-nur-an-die-interne-gruppe.md)):

| Kanal | Tag | Gruppen |
|---|---|---|
| Alpha | `vX.Y.Z-alpha.N` | „Intern“ |
| Beta | `vX.Y.Z-beta.N` | „Intern“, „Extern“ (nach der Beta-Prüfung) |
| Stabil | `vX.Y.Z` | „Intern“, „Extern“ (nach der Beta-Prüfung) |

TestFlight zeigt die Version ohne Vorab-Suffix und dahinter die Build-Nummer, etwa
„1.0.0 (202611181200)“: Apple nimmt kein Suffix an. Welcher Kanal es ist, steht deshalb in der
ersten Zeile von „Was testen“ (`Lageline 1.0.0-alpha.196`), darunter die Release-Notizen des Tags
als Klartext, ohne Emoji und Symbole wie „⚠“: die lehnt App Store Connect ab (409, LLH-2642).
Die volle Version steht auch in der App unter Serverliste → Einstellungen → „Über“ und im
Onboarding unten. Die Build-Nummer ist der Zeitstempel des Uploads in UTC (`JJJJMMTTHHMM`,
`scripts/ios/version.sh`).

## Erster Start und Server

Ohne gespeicherten Server zeigt die App nur das Onboarding („Kein Server eingerichtet“). Drei
Wege:

- **Adresse eingeben**, zum Beispiel `https://elw.local:8443`. Angenommen wird nur `https` mit
  Hostnamen und ohne Name/Passwort vor „@“, auf keinem Port, den der Webview sperrt (etwa 6000);
  die Regeln und Meldungen sind dieselben wie in der Desktop-App (gemeinsame Fälle unter
  `src-tauri/faelle/`).
- **QR-Code scannen**: mit der Adresse oder mit dem Deeplink aus „Geräte verbinden“. Die App
  fragt dafür einmal nach der Kamera.
- **Deeplink** `lifeline://verbinden?server=<https-Adresse, URL-kodiert>` (Vertrag wie in der
  [Desktop-App](desktop-app.md#deeplink-geräte-verbinden-vertrag-für-lfh-38)): ein neuer Server
  belegt das Onboarding vor, ein bekannter anderer Server führt erst nach Rückfrage zum Wechsel,
  der aktive Server bewirkt nichts. Ein Link lenkt nie still auf einen anderen Server.

Vor dem Speichern fragt die App `GET /api/shell` des Servers ab und speichert ihn nur, wenn sie
dessen `shell_contract` kennt. Dieselbe Prüfung läuft bei jedem Start, Wechsel und bei der
Rückkehr in den Vordergrund (`ios/LifelineKern`, `Vertrag` und `Ablauf`). Beim Zugriff auf
`elw.local` fragt iOS einmal nach dem lokalen Netzwerk; ohne Zustimmung erreicht die App den
Server im Einsatz-LAN nicht.

**Serverliste:** der kleine Knopf am linken Rand öffnet sie. Dort lassen sich Server hinzufügen,
wechseln, umbenennen (Vorgabe ist der Hostname) und entfernen; der aktive Server erst nach einem
Wechsel. Jeder Server hat seinen **eigenen Datenspeicher** (Cookies, Anmeldung, Offline-Lagebild,
Warteschlange), Sitzungen zweier Server vermischen sich nicht. **Entfernen** löscht diesen
Speicher nach einer Rückfrage; noch nicht übertragene Einträge dieses Servers gehen dabei
verloren. Lässt sich der Speicher nicht löschen, bleibt der Server in der Liste, und die App
meldet den Fehler.

**Zur Oberfläche:** Fremde Seiten dürfen im Webview laufen, weil die Anmeldung beim
Identitätsanbieter dort stattfindet. Bleibt der Webview auf einer fremden Seite ohne Rücklink
stehen, führt „Zur Oberfläche“ oben in der Serverliste zurück: es lädt die Startseite des aktiven
Servers neu, ebenso ein Tipp auf den aktiven Server. Kehrt die App auf einer fremden Seite in den
Vordergrund zurück und läuft keine „Im Browser anmelden“-Sitzung, bleibt die Seite stehen, und
oben erscheint der Hinweis „Fremde Seite“ mit „Zur Oberfläche“; er verschwindet, sobald wieder
eine Seite des Servers geladen ist.

**Einstellungen** (aus der Serverliste): Schalter „Haptik“, Vorgabe an. Spürbar ist sie nur auf
dem iPhone.

### Status-Seiten

| Seite | Wann | Weiter |
|---|---|---|
| Server nicht erreichbar | der Server antwortet nicht (aus, falsche Adresse, kein Netz) | die App prüft alle 5 Sekunden weiter und lädt die Oberfläche, sobald er antwortet; „Erneut prüfen“, „Serverliste“ |
| Zertifikat nicht vertrauenswürdig | das Gerät vertraut dem Zertifikat des Servers nicht | Anleitung auf der Seite, siehe „CA-Profil für das Einsatz-LAN“ |
| App aktualisieren | der Server hat einen neueren Vertrag, als die App kennt | neuen Build über TestFlight installieren |
| Server ist zu alt für diese App | der Server antwortet auf `GET /api/shell` mit 404 oder mit JSON ohne lesbaren Vertrag, oder er hat einen älteren Vertrag | Server aktualisieren; die Seite nennt seine Version |

Texte: `ios/LifelineKern/Sources/LifelineKern/Statustext.swift`. Ohne Netz gilt der zuletzt
bestätigte Vertrag eines Servers. Ist die Oberfläche schon geladen und das Netz fällt weg, bleibt
sie stehen und arbeitet offline mit Lagebild und Warteschlange weiter; nur ein unverträglicher
Vertrag oder ein Zertifikatsfehler ersetzt sie durch die Status-Seite.

**Captive Portal und Auth-Proxy:** Die Prüfung folgt Weiterleitungen nur auf derselben Origin.
Leitet ein Hotel-WLAN oder ein vorgeschalteter Proxy auf eine eigene Seite um oder antwortet mit
HTML statt JSON, gilt das wie „ohne Verbindung“: der zuletzt bestätigte Vertrag bleibt, eine
geladene Oberfläche bleibt stehen, sonst erscheint „Server nicht erreichbar“. Erst nach der
Anmeldung im Portal (in Safari) erreicht die App den Server wieder.

## CA-Profil für das Einsatz-LAN

Die App prüft Zertifikate wie das System: ohne Ausnahme, ohne „Trotzdem fortfahren“ und ohne
Pinning (design.md, D2a). Ein Server mit öffentlichem Zertifikat (hinter einem Proxy mit Let's
Encrypt) braucht nichts. Ein Server im Einsatz-LAN braucht ein Zertifikat aus **mkcert oder einer
eigenen CA**, und jedes Gerät braucht deren Root-CA als eingeschaltetes Profil.

**Das selbst signierte Rückfall-Zertifikat taugt nicht.** Startet der Server mit `--tls` ohne
eigenes Paar und ohne `mkcert`, erzeugt er ein selbst signiertes Zertifikat
(`rcgen_pem` in `crates/lifeline-fuehrung/src/tls/mod.rs`, [betrieb-tls.md](../betrieb-tls.md#cert-beschaffung-präzedenz)).
Der Browser bietet dafür eine Ausnahme an, die App nicht: sie zeigt „Zertifikat nicht
vertrauenswürdig“. Vor dem Einsatz also auf dem Server-Rechner `mkcert` installieren (oder ein
eigenes Paar mit `--tls-cert`/`--tls-key` setzen) und den Hostnamen eintragen, unter dem die
Geräte den Server ansprechen, etwa `--tls-hostname elw.local`. Liegt schon ein Rückfall-Zertifikat
im Cache neben der Datenbank, die beiden Dateien `lifeline-tls-cert.pem` und
`lifeline-tls-key.pem` löschen und den Server neu starten.

Auf jedes iPhone und iPad:

1. Root-CA holen: auf dem Server-Rechner `mkcert -CAROOT` nennt das Verzeichnis, darin liegt
   `rootCA.pem` (bei einer eigenen CA deren Zertifikat). **Nie** `rootCA-key.pem` weitergeben.
2. Die Datei auf das Gerät bringen, per AirDrop, Mail oder Download in Safari. iOS meldet
   „Profil geladen“.
3. Einstellungen → Allgemein → VPN und Geräteverwaltung → das Profil → „Installieren“.
4. Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen → für die CA „Volles
   Vertrauen“ einschalten. Ohne diesen Schritt gilt das Profil für TLS nicht.
5. Zurück in die App; die Status-Seite prüft beim Wechsel in den Vordergrund neu, sonst
   „Erneut prüfen“.

Die Root-CA kann für jeden Hostnamen Zertifikate ausstellen, denen das Gerät dann vertraut. Ihren
Schlüssel deshalb nur auf dem Server-Rechner lassen und das Profil von privaten Geräten wieder
entfernen, wenn sie nicht mehr im Einsatz-LAN arbeiten.

## Anmeldung

Ein Passkey scheitert im Webview der App (Passkeys gibt es dort nur für fest eingetragene
Domains, design.md Fakt 4). Die App meldet der Seite `passkey: false`; die Anmeldeseite bietet
stattdessen **„Im Browser anmelden“** an, wie die Mac-App ([desktop-app.md](desktop-app.md#im-browser-anmelden-macos-lfh-818)):

1. iOS öffnet ein Anmeldeblatt mit dem Server und fragt beim ersten Mal, ob die App ihn zum
   Anmelden verwenden darf.
2. Dort meldet man sich an, wie im Browser: Passwort, TOTP, SSO oder Passkey.
3. Die Seite „In der Lageline-App anmelden als …“ nennt das Konto; „In der App anmelden“ übergibt
   die Anmeldung, das Blatt schließt sich.

Der Einmalcode ist an ein Geheimnis gebunden, das nur die App kennt, und der Rücksprung zählt nur
aus diesem Blatt; ein Link `lifeline://anmeldung` von außen bewirkt nichts. Im Zugangsprotokoll
steht die Anmeldung mit dem Anbieter `systembrowser` („Lageline-App“). Einen Passkey richtet man
im Browser ein, nicht in der App.

## Links, Dateien, Drucken, Meldungen

- **Links** folgen den Regeln der Desktop-App (gemeinsame Fälle): eigene Seiten bleiben in der
  App, auch „in neuem Tab öffnen“; fremde Websites, `mailto:` und `tel:` öffnet iOS in der
  zuständigen App.
- **Dateien vom eigenen Server** (Adressen unter `/api/` außer `/api/auth/`, CSV-Exporte) lädt
  die App und bietet sie im **Teilen-Blatt** an („In Dateien sichern“, AirDrop, Mail).
- **Drucken** öffnet den Druckdialog von iOS (AirPrint).
- **Rückfragen der Seite** (etwa „Tier löschen?“, ein Feldkonflikt) erscheinen als Dialog von iOS.
  Der Titel nennt, wer fragt: die Adresse des Servers oder, bei einer fremden Seite wie dem
  Anmeldedienst, deren Adresse.
- **Meldungen und Zahl am App-Symbol:** Bei laufender App zeigt sie eine Benachrichtigung als
  Mitteilung des Systems und setzt die Zahl der ungelesenen Eingänge am Symbol; bei geschlossener
  App kommen Meldungen nur über den Push („Meldungen im Hintergrund“), die Zahl am Symbol nicht.
  iOS fragt beim ersten Mal nach der Erlaubnis, auch wenn zuerst eine Zahl kommt (nur das
  Entfernen der Zahl fragt nie); ändern unter Einstellungen → Mitteilungen → „Lageline“.
- **Haptik:** beim Speichern einer Erfassung, bei einem eingehenden Alarm und beim Wechsel eines
  Segments, nur auf dem iPhone und nur mit eingeschaltetem Schalter.
- **Standort** (LLH-2071, [ADR-0093](../architektur/entscheidungen/ADR-0093-die-app-huellen-geben-den-standort-nur-dem-aktiven-server-im-vordergrund.md)): „Position“ auf
  der Lagekarte, „Eigene Position“ im Ortsfeld und „Mein Standort“ am gekoppelten Gerät gehen wie
  im Browser. iOS fragt beim ersten Mal, nur „Beim Verwenden der App“; wer „Genauer Standort“
  ausschaltet, bekommt eine grobe Position, und der Kreis auf der Karte zeigt, wie grob. Über
  die Hülle bekommt den Standort nur die Seite des aktiven Servers, nie eine fremde Seite oder ein
  eingebetteter Frame; umgeht eine fremde Seite das, fragt iOS selbst mit dem Namen ihres Hosts,
  wie im Browser. Die App ortet nicht im Hintergrund und speichert oder sendet den Standort nicht selbst:
  die Eigenposition bleibt auf dem Gerät, Ortsfeld und „Mein Standort“ schicken ihn erst mit dem
  Formular bzw. der Meldung an den Server. Entziehen oder wieder erlauben: Einstellungen →
  Datenschutz & Sicherheit → Ortungsdienste → „Lageline“.
- **Freigaben je Server** (LLH-2207, [ADR-0129](../architektur/entscheidungen/ADR-0129-die-apps-geben-kamera-standort-und-mitteilungen-je-server-frei.md)): Mit mehreren
  Servern in der App fragt jeder weitere Server einmal, bevor eine seiner Seiten den Standort
  bekommt oder sich für Mitteilungen anmeldet: Titel ist der Name des Servers, darunter „Standort
  nutzen?“ bzw. „Mitteilungen senden?“, Knöpfe „Erlauben“ und „Nicht erlauben“. Erst danach fragt
  iOS wie oben nach seiner eigenen Erlaubnis. Mit nur einem Server erscheint die Frage nicht; die
  Freigabe bleibt, wenn ein zweiter dazukommt. Server, die vor dem Update schon für Mitteilungen
  angemeldet waren, gelten als freigegeben. Eine Entscheidung gilt, bis man sie in der
  Serverliste zurücknimmt (Eintrag nach links wischen oder lange drücken → „Freigaben
  zurücksetzen“); Entfernen des Servers löscht sie. Die Kamera einer Seite fragt iOS selbst.

## Meldungen im Hintergrund

iOS hält die App kurz nach dem Wechsel in den Hintergrund an; der Live-Kanal ruht, und Web Push
gibt es im Webview nicht (Service Worker laufen im Webview einer App nicht). Benachrichtigungen
und Alarme erreichen ein iPhone mit geschlossener, verdeckter oder beendeter App deshalb über
Apples Push-Dienst (APNs) und das Push-Relais des Projekts (LLH-1981,
[push-relais.md](push-relais.md)). Voraussetzungen:

1. Der Betreiber des Servers schaltet `LIFELINE_IOS_PUSH=true` (`--ios-push`) ein
   ([env-registry.md](env-registry.md)). Der Server braucht ausgehend HTTPS zum Relais
   (`https://push.rubeen.dev`, anders mit `LIFELINE_IOS_PUSH_RELAIS`) und meldet sich dort beim
   ersten Versand selbst an. `--web-push` ist dafür nicht nötig.
2. Die Person schaltet in der App unter Benutzermenü → „Benachrichtigungen“ → „Dieses Gerät“ den
   Schalter „Auch bei geschlossener App“ ein und erlaubt die Mitteilungen, für jeden Server in der
   App einzeln (Anwenderdoku, Kapitel „Einsatz auswählen und Oberfläche“); mit mehreren Servern
   fragt die App dabei zuerst „Mitteilungen senden?“ für diesen Server.
3. Die Mitteilungen für „Lageline“ bleiben in den iOS-Einstellungen erlaubt; verweigert, zeigt der
   Schalter „In den iOS-Einstellungen verweigert“.

Was ankommt:

- Dieselben Regeln wie bei Web Push: ein Alarm immer, ein Hinweis nicht, wenn seine Art auf dem
  Gerät stumm ist; eine Meldung gilt 12 Stunden. Alarme sind zeitkritisch und kommen durch einen
  Fokus, sofern das für die App nicht abgeschaltet ist. Bei stummgeschaltetem iPhone klingen sie
  nicht: kritische Warnungen gibt es nicht.
- Titel und Detail wie im Browser, mit „Mit Absender und Wortlaut“ dazu Absender und der Anfang
  des Wortlauts. Den Inhalt verschlüsselt der Server für das Gerät; Relais und Apple sehen
  Gerätetoken, Stufe und Zeitpunkt, nicht den Inhalt. Entschlüsselt wird auf dem Gerät (Extension
  „Benachrichtigungsdienst“). Gelingt das nicht, steht nur „Alarm“ bzw. „Neue Benachrichtigung“
  mit „Öffnen, um die Meldung zu sehen“.
- Mit mehr als einem Server in der App nennt die Meldung den Server, und zwar mit dem Namen, den
  er in der Serverliste der App trägt (nach Umbenennen der neue); nur ein Eintrag ohne Namen zeigt
  den Namen, den der Server sich selbst gibt. So kann ein Server keine Meldungen unter dem Namen
  eines anderen zeigen. Meldungen zu einer Anmeldung, die zu keinem Server der Liste gehört,
  zeigt die App nur mit dem Rückfalltitel. Nach einem Update gilt das erst, wenn die App einmal
  gestartet wurde; bis dahin erscheinen Meldungen wie vor dem Update, mit dem Namen, den der
  Server sich selbst gibt.
- Tippen öffnet den Server der Meldung und dort ihre Seite; war ein anderer Server aktiv, wechselt
  die App sichtbar dorthin wie in der Serverliste. Läuft gerade die gespeicherte Oberfläche ohne
  Server (siehe „Daten auf dem Gerät“), prüft die App erst den Server; antwortet er nicht, bleibt
  es bei der gespeicherten Oberfläche, ohne die Seite der Meldung.
- Ist die App offen und zeigt den Server der Meldung, erscheint kein zweites Banner; die
  Oberfläche meldet selbst. Die gespeicherte Oberfläche ohne Server zählt nicht: ihr fehlt der
  Live-Kanal, das Banner erscheint.

Die Anmeldung hängt an Konto und Gerät, nicht an der Sitzung: anders als bei Web Push beenden der
Ablauf der Sitzung und ein Passwortwechsel sie nicht. Sie endet durch den Schalter, Abmelden in der
App, das Beenden der Anmeldung dieses Geräts unter Profil → „Anmeldungen“, „Alle anderen
beenden“ von einem anderen Gerät aus (trifft alle iOS-Anmeldungen der Person außer der des eigenen
Geräts, auch die, deren Sitzung längst abgelaufen ist: das verlorene Gerät), das Beenden aller
Anmeldungen der Person durch einen Admin, Deaktivieren des Kontos und Entfernen des Servers aus der
Serverliste. Beim Entfernen meldet die App das Gerät ohne Sitzung ab. Den Schlüssel der Anmeldung
löscht sie dabei sofort und behält nur den Nachweis zum Abmelden. Erreicht sie den Server nicht,
merkt sie sich die Abmeldung samt Nachweis und versucht sie bei jedem Start und jeder Rückkehr in
den Vordergrund einmal, bis der Server antwortet; bis dahin zeigen seine Meldungen nur den
Rückfalltitel, weil sie sich ohne Schlüssel nicht mehr öffnen lassen.

Am gekoppelten ELW gilt dasselbe wie bei Web Push ([web-push.md](web-push.md), „Gekoppelter ELW“),
aber je Kanal: bietet der Hub iOS-Push an, kommen die Meldungen für Konten vom Hub über den Hub;
dafür den Hub als Server in der App hinzufügen und dort einschalten; die Seite
„Benachrichtigungen“ des ELW sagt das in der App so und nennt die Adresse des Hubs. Bietet er ihn
nicht an, pusht der ELW selbst.

## Daten auf dem Gerät

Die App hat keine eigene Datenbank. Was sie offline vorhält, liegt im Datenspeicher des
Webviews, je Server getrennt: Lagebild, Warteschlange und ETB-Entwürfe, wie im Browser. Einen
Service Worker gibt es im Webview nicht; dafür legt die App nach jedem Laden vom Server dessen
`index.html` ab (`Oberflaechen/<uuid>.json` in Application Support, gelöscht mit dem Server),
sobald jedes Asset im HTTP-Cache des Webviews liegt. Antwortet der Server beim Start nicht, lädt
sie diese unter seiner Adresse und startet so die Oberfläche ohne Server (LLH-1980,
[ADR-0082](../architektur/entscheidungen/ADR-0082-die-ios-huelle-startet-ohne-server-aus-gespeicherter-index-html-und-dem-http-cache.md));
nie bei einem Zertifikatsfehler oder einem unverträglichen Server. Kommt der Server mit derselben
Version zurück, arbeitet die Seite einfach weiter. Die
Serverliste liegt als `server.json` in Application Support der App. Ein Eintrag, dessen Adresse
die Prüfung inzwischen ablehnt (etwa auf einem gesperrten Port), fällt beim Laden heraus, die
übrigen bleiben; war er aktiv, wird der erste übrige aktiv. Ist die Datei aus einem anderen Grund
unlesbar, legt die App sie als `server.defekt.json` beiseite und beginnt leer. Der Schalter „Haptik“
liegt in den Einstellungen der App (`ios/LifelineKern/Sources/LifelineKern/Huellenhilfen.swift`).
Für den Push liegt neben der Serverliste `push.json` (welche Kennung zu welchem Server gehört), der
Schlüssel je Kennung im Schlüsselbund, den App und Extension teilen (lesbar nach dem ersten
Entsperren), und in den Einstellungen der App Group die Zahl der Server und der Name je Anmeldung
(für den Untertitel der Meldungen). Eine ausstehende Abmeldung eines entfernten Servers liegt mit
ihrem Nachweis in `push.json`, ohne Schlüssel. Das Privacy-Manifest
(`ios/App/PrivacyInfo.xcprivacy`) erklärt dafür UserDefaults mit den Gründen CA92.1 und 1C8F.1,
kein Tracking und als erhobene Daten nur den genauen Standort (App-Funktion, mit dem Konto
verknüpft): Ortsfeld und „Mein Standort“ schicken ihn auf Knopfdruck an den Server (LLH-2071). Im
App-Umschalter zeigt die App eine schwarze Fläche statt der Oberfläche, sobald sie nicht mehr vorn
aktiv ist (LLH-2208); dieselbe Fläche liegt kurz hinter einer Systemabfrage (Standort, Kamera,
Anmeldung im Browser). Vorgaben für Gerätecode, Sperre und Verlust: [endgeraete.md](endgeraete.md).

**Nicht in der Gerätesicherung** (HUEL-07): Serverliste, `push.json` und die gespeicherten
Oberflächen liegen im Verzeichnis `Lifeline/` in Application Support, das die App bei jedem Start
aus iCloud- und Computer-Sicherungen nimmt (`ios/App/Datenverzeichnis.swift`). Die Push-Schlüssel
im Schlüsselbund sind nur auf diesem Gerät lesbar (`…ThisDeviceOnly`); Schlüssel älterer Versionen
stellt die App beim Start um (`Schluesselbund.schutzklasseNachziehen`). Wird eine Sicherung auf
ein neues Gerät gespielt, startet die App dort mit leerer Serverliste im Onboarding: jeden Server
neu hinzufügen und sich anmelden (ein neuer Eintrag bekommt einen eigenen, leeren Datenspeicher),
die Rückfragen je Server kommen wieder, und Push wird je Server unter „Benachrichtigungen“ neu
eingeschaltet; die App legt dann neue Kennung und neuen Schlüssel an. Mit der Sicherung kommen
nur die Einstellungen der App (etwa „Haptik“) und die der App Group; deren Zahl der Server und
Namen schreibt der erste Start neu. Sicherungen aus Versionen davor enthalten Verzeichnis und Schlüssel
noch. Ebenso aus der Sicherung genommen sind die Datenspeicher der Webviews je Server
(unter `Library/WebKit/`, `ios/App/Webdatenverzeichnis.swift`, LLH-2382) mit dem
Sitzungs-Cookie und den Offline-Daten; die App markiert sie bei jedem Start und bei jeder Rückkehr
in den Vordergrund. Ohne diese Markierung landete das Cookie sofort und die Offline-Daten nach
24 h in jeder Sicherung: die App nutzte sie nach dem Einspielen zwar nicht (neue Einträge bekommen
neue Speicher), wer die Sicherung hat, könnte das Cookie aber auslesen, solange die Sitzung lebt.
Sicherungen aus Versionen davor können beides noch enthalten. Apple beschreibt die
Markierung als Hinweis an das System, nicht als Garantie.

## Grenzen (offen)

- **Meldungen im Hintergrund nur mit Push** (siehe dort): ohne `--ios-push` am Server, ohne
  erreichbares Relais oder ohne Schalter auf dem Gerät erscheint eine Benachrichtigung erst, wenn
  die App wieder vorn ist. Kritische Warnungen (hörbar trotz Stummschaltung) gibt es nicht, und
  eine anderswo quittierte Meldung bleibt auf dem Sperrbildschirm stehen.
- **Kein Passkey im Webview:** Anmeldung über „Im Browser anmelden“ (siehe „Anmeldung“).
- **Start ohne Server nur mit vollem Cache** (LLH-1980): Räumt iOS den HTTP-Cache des Webviews,
  fährt die gespeicherte Oberfläche nicht hoch, und die App zeigt „Server nicht erreichbar“, bis
  der Server wieder antwortet.
- **iPad:** Die Sitzungsliste unter Profil → „Anmeldungen“ nennt ein iPad als Mac, weil sich sein
  Webview so meldet.
- **Nicht gemessen:** alles auf echten Geräten (Aufgabe 10.3 der Change): Onboarding mit
  `elw.local` und CA-Profil, zwei Server, Anmeldung mit Passkey, Haptik, Meldung, CSV-Export,
  Drucken, Start ohne Server, Push im Hintergrund (Gerätetest: [push-relais.md](push-relais.md), „Gerätetest“).
  Bisher belegt sind nur Simulator und Tests (`ios-pruefung.yml`).

## Helfer-App (Lageline Helfer)

Eigene native App neben der Hülle (ADR-0101, Regeln `ios/Helfer/AGENTS.md`): Helfer scannen den
Einsatz-QR, melden sich mit Namen und Ziel an und senden danach ihre Position, auch bei gesperrtem
Bildschirm. Bundle-ID `dev.rubeen.lifeline.helfer`, Erweiterungen
`dev.rubeen.lifeline.helfer.aktivitaet` (Live-Aktivität), `dev.rubeen.lifeline.helfer.dienst`
(Mitteilungsdienst, ADR-0105) und `dev.rubeen.lifeline.helfer.teilen` (Teilen, ADR-0187), App Group
`group.dev.rubeen.lifeline.helfer`, eigene App „Lageline Helfer“ in App Store Connect. Jede neue
Kennung (App oder Erweiterung) muss vor dem ersten Lauf im Team `H95J852PKP` registriert sein
(developer.apple.com → Certificates, Identifiers & Profiles → Identifiers, Fähigkeit App Groups
mit `group.dev.rubeen.lifeline.helfer`): Der API-Schlüssel der CI legt keine Kennungen an, der Lauf
scheitert sonst mit „No profiles for '…' were found“ (LLH-2643).

- **Upload:** `.github/workflows/ios-helfer.yml` nach jedem freigegebenen Release (Job `helfer`
  in `artefakte.yml` startet ihn mit dem Tag), an einem PR mit dem Label `testflight-helfer`
  (beim Setzen und bei jedem weiteren Push) oder per Handstart (Actions → „Helfer-App
  (TestFlight)“). Den Ablauf trägt `scripts/ios/testflight.sh --app helfer --build <n>`; die
  Build-Nummer ist die Laufnummer plus 1000, die Version steht in `scripts/ios/helfer-version.sh`.
  Secrets und Signierung wie bei der Hülle (unten).
- **Verteilen:** die interne Gruppe „Intern“ der Helfer-App verteilt automatisch jeden Stand.
  Beta- und stabile Tags hängt der Job `verteilen` (`scripts/ios/testflight-verteilen.mjs --app
  helfer`, LLH-2373, ADR-0150) zusätzlich an die externe Gruppe „Extern“ und schaltet ihren
  öffentlichen Link ein; Alpha-Tags nie. Bezug, Link und Übergaben:
  [helfer-app.md](helfer-app.md#bezug-und-installation). Für „Extern“ prüft Apple
  `UIBackgroundModes location` in der Beta-Prüfung. Beschreibung dafür: „Lageline Helfer sendet die Position von
  Einsatzkräften an die Einsatzleitung eines Sanitäts- oder Katastrophenschutzeinsatzes, solange
  die Kraft am Einsatz angemeldet ist und „Mich orten lassen“ gewählt hat. Die Ortung läuft auch
  bei gesperrtem Bildschirm, ist durch die Standortanzeige und eine Live-Aktivität sichtbar und
  lässt sich dort pausieren. Sie endet mit „Ich bin raus“, dem Einsatzende oder dem Widerruf
  durch die Einsatzleitung. Gespeichert wird
  nur die letzte Position.“ Für die Prüfung braucht Apple eine Einladung eines Testservers.
- **App Store:** stabile Stände bereitet der Job `store` (`scripts/ios/appstore-vorbereiten.mjs`,
  LLH-2384, ADR-0154) als Store-Version „nicht gelistet“ vor; eingereicht wird von Hand
  ([helfer-app.md](helfer-app.md#app-store-iphone)).
- **Auf dem Gerät:** das Sitzungs-Cookie der Kopplung, der Geräteschlüssel der Heimat und der
  Push-Schlüssel liegen im Schlüsselbund, nur auf diesem Gerät lesbar (HUEL-07). Daneben Heimat,
  Nutzung und Stand der Freischaltung in den `UserDefaults`, die Kennung der Push-Anmeldung und,
  bei „Mein Handy“, das Profil (Name, Qualifikationen, Telefon) als Datei mit Data Protection,
  aus der Gerätesicherung genommen ([helfer-app.md](helfer-app.md#heimat-org-qr-und-helfergerät)).
  Nach dem Einspielen einer Sicherung auf ein neues Gerät fehlen Sitzung, Geräteschlüssel und
  Profil: die App beginnt mit der Einrichtung, und die Push-Anmeldung bekommt eine neue Kennung. Positionen nur im Speicher. Im
  App-Umschalter zeigt die App nur ihre Grundfarbe, keine Aufträge (LLH-2208). Wird die App
  beendet, endet die Ortung; nach einem Neustart fragt die App, ob sie sie wieder starten soll.
- **Nicht gemessen:** Akku über 4 h Sanitätsdienst, Hintergrundortung auf echten Geräten,
  Live-Aktivität auf Sperrbildschirm und Dynamic Island. Belegt sind nur Simulator und Tests
  (`ios-pruefung.yml`).

## Release-Ablauf

- Server und App tragen dieselbe Version aus `[workspace.package]`; `ios/` hat keine eigene.
  `scripts/ios/version.sh` schreibt Marketing-Version, `LifelineVersion` und Build-Nummer.
- `.github/workflows/ios.yml` lädt hoch: aufgerufen aus `artefakte.yml` (Job `ios`, „iOS-App
  (TestFlight)“) **nach** der Freigabe jedes Tags der Kanäle `alpha`, `beta` und `main`. Der Job
  hält nichts auf: scheitert er, ist das Release trotzdem veröffentlicht, und der Fehler steht im
  Lauf von `artefakte.yml`. Den Upload trägt `scripts/ios/testflight.sh` (Version gegen den Tag
  prüfen, `xcodegen generate`, `xcodebuild archive`, Export mit Upload) im Job `testflight`.
- **Verteilen** (Job `verteilen`, auf Ubuntu, `scripts/ios/testflight-verteilen.mjs`): wartet bis
  zu 45 Minuten, bis Apple den Build verarbeitet hat, setzt „Was testen“, hängt ihn an die Gruppen
  des Kanals (Tabelle oben) und reicht ihn für „Extern“ zur Beta-Prüfung ein, sofern dafür noch
  keine läuft. Fehlt eine der beiden Gruppen, legt das Skript sie vor dem Warten an: „Intern“ als
  interne Gruppe, die nur zugewiesene Builds bekommt, „Extern“ ohne öffentlichen Link. Ist der Job
  rot, liegt der Build in TestFlight, ist aber nicht (vollständig) verteilt: den Handstart
  wiederholen oder in App Store Connect von Hand zuweisen.
- **Handstart** (auch zum Nachholen nach einer Störung bei Apple): Actions → „iOS-App
  (TestFlight)“ → „Run workflow“, unter „Use workflow from“ den **Tag** wählen und denselben Tag
  eingeben, etwa `v1.0.0-beta.3`. Mit einem Branch als Ref bricht der Job „Tag-Herkunft prüfen“
  ab (Environment `signatur`, nur Tags `v*`, LLH-2211). Andere Vorabkanäle (`-rc.1`)
  weist das Skript ab, ebenso Alpha-Tags von vor LLH-1988: der Lauf nutzt das Skript des Tags.
- **Vorab-Build** (Handstart mit „stand“): baut den Kopf von `alpha`, `beta` oder `main` statt
  des Tags, etwa solange `alpha` rot ist und kein Release entsteht; andere Branches und Commits
  nimmt der Lauf seit LLH-2211 nicht mehr an. Der Stand muss auf dem Kanal des Tags liegen, der Tag
  gibt Kanal und Gruppen vor und muss zur Workspace-Version dieses Stands passen; „Was testen“
  nennt den Stand statt der Release-Notizen. Ref ist auch hier der Tag. Per Kommandozeile:
  `gh workflow run ios.yml --ref v1.0.0-alpha.195 -f tag=v1.0.0-alpha.195 -f stand=alpha`.
- **Xcode:** gebaut wird mit Xcode 26.6 auf dem Runner `macos-26` (`ios.yml`, `ios-pruefung.yml`).
  App Store Connect nimmt seit dem 28.04.2026 nur Builds mit Xcode 26 und dem iOS-26-SDK an und
  nie einen Build aus einer Beta von Xcode. Lokal hochladen geht deshalb nur mit einem
  freigegebenen Xcode, nicht mit einer Beta.
- Nach dem Upload verarbeitet Apple den Build (meist Minuten, selten länger); erst dann erscheint
  er in TestFlight. Externe Tester sehen ihn nach dem Beta-App-Review. Fehlen dafür die
  Testinformationen (siehe Übergaben), scheitert die Einreichung, und Apples Begründung steht im
  Job `verteilen`.
- Zwei Uploads derselben Minute trügen dieselbe Build-Nummer; Apple lehnt den zweiten ab. Dann
  den Lauf eine Minute später neu starten.
- Die Verschlüsselungsfrage beim Upload ist beantwortet (`ITSAppUsesNonExemptEncryption = false`
  in `ios/project.yml`): die App nutzt nur die Verschlüsselung des Systems (HTTPS, dazu CryptoKit
  für das Öffnen der Push-Meldungen).

## Signierung und Secrets

Signiert wird **automatisch** über einen App-Store-Connect-API-Schlüssel: `xcodebuild` mit
`-allowProvisioningUpdates` und `-authenticationKey*` holt Verteilzertifikat und Profil selbst
(cloud-verwaltet). Auf dem Runner liegt kein Zertifikat; der Schlüssel liegt nur während des
Laufs mit Rechten 600 in einem Wegwerf-Ordner. Die Signier-Secrets liegen seit LLH-2211 nur im Environment `signatur` (Deployment-Refs nur Tags `v*`), nie als Repository-Secret; signiert wird nur ein Tag der Release-App auf seinem Kanal ([ADR-0132](../architektur/entscheidungen/ADR-0132-signier-und-release-geheimnisse-liegen-nur-in-environments-mit-ref-regeln.md), Einrichtung: [environments.md](environments.md)). Eine Kopie
der drei Secrets liegt im Environment `helfer-pr` (Pflichtprüfer Ruben) für PR-Bauten der
Helfer-App ([helfer-app.md](helfer-app.md)).

| Secret (GitHub, Environment `signatur`) | Inhalt |
|---|---|
| `APP_STORE_CONNECT_KEY_ID` | Schlüssel-ID des API-Schlüssels |
| `APP_STORE_CONNECT_ISSUER_ID` | Issuer-ID (App Store Connect → Benutzer und Zugriffsrechte → Integrationen) |
| `APP_STORE_CONNECT_KEY_P8` | Inhalt der `.p8`-Datei |

Fehlt eines davon, bricht der Lauf mit einer Meldung ab, die die fehlenden nennt. Der Schlüssel
der Notarisierung (`APPLE_API_*`, [desktop-app.md](desktop-app.md#signierung-und-notarisierung-macos))
hat nur die Rolle „Entwickler“ und reicht für den Upload nicht; deshalb ein eigener Schlüssel.
Setzen, ohne dass ein Wert im Terminal erscheint, die `.p8` nur über eine Datei:

```bash
gh secret set APP_STORE_CONNECT_KEY_ID --env signatur
gh secret set APP_STORE_CONNECT_ISSUER_ID --env signatur
gh secret set APP_STORE_CONNECT_KEY_P8 --env signatur < AuthKey_<Schlüssel-ID>.p8
# Kopie für PR-Bauten der Helfer-App (nur nach Freigabe je Lauf)
gh secret set APP_STORE_CONNECT_KEY_ID --env helfer-pr
gh secret set APP_STORE_CONNECT_ISSUER_ID --env helfer-pr
gh secret set APP_STORE_CONNECT_KEY_P8 --env helfer-pr < AuthKey_<Schlüssel-ID>.p8
```

Die `.p8` lässt sich in App Store Connect nur einmal laden. Ablage wie die übrigen Schlüssel in
1Password, Tresor „Dev“.

## Name in App Store Connect

Bis zum Januar 2027 hießen die Apps „Lifeline“ und „Lifeline Helfer“. Den Namen auf dem Gerät setzt
der Build (`CFBundleDisplayName` in `ios/project.yml`), den Namen in TestFlight und im App Store
App Store Connect. Bundle-IDs, Links (`lifeline://`) und Schlüsselbund-Gruppen behalten den alten
Namen: nur so bleibt es für Apple dieselbe App und ein Update über die vorhandene.

Ändern (Rolle Admin oder App Manager), je App:

1. App Store Connect → Apps → App wählen → Allgemein → **App-Informationen**.
2. Unter „Lokalisierbare Informationen“, Deutsch: **Name** auf „Lageline“ bzw. „Lageline Helfer“
   setzen und sichern. Das geht nur, solange eine Version bearbeitbar ist (etwa „Zur Übermittlung
   vorbereiten“).
3. TestFlight → **Testinformationen**: Beschreibung auf den neuen Namen prüfen, bei der Helfer-App auch
   die Datenschutz-URL (`ios/Helfer/Store/datenschutz-url.txt`).

Meldet Apple, der Name sei vergeben, einen Zusatz wählen („Lageline Einsatz“); auf dem Gerät steht
trotzdem „Lageline“. Bei der Helfer-App setzt `scripts/ios/appstore-vorbereiten.mjs` den Namen auch
mit der nächsten App-Store-Version; der Handgriff zieht ihn nur vor.

## Übergaben (einmalig, Ruben)

Bevor der erste Upload gelingt (Aufgabe 10.1 der Change):

1. **Bundle-ID** `dev.rubeen.lifeline.ios` im Team `H95J852PKP` registrieren
   (developer.apple.com → Certificates, Identifiers & Profiles → Identifiers) mit den Fähigkeiten
   Push Notifications, Time Sensitive Notifications und App Groups; dazu die Bundle-ID
   `dev.rubeen.lifeline.ios.benachrichtigung` der Extension mit App Groups und die App Group
   `group.dev.rubeen.lifeline.ios` (LLH-1981). Den APNs-Schlüssel braucht nur das Relais
   ([push-relais.md](push-relais.md), „Apple-Schlüssel anlegen“).
2. **App in App Store Connect anlegen** (Meine Apps → „+“ → Neue App, Plattform iOS, diese
   Bundle-ID). Der Name in App Store Connect muss im App Store eindeutig sein; auf dem
   Home-Bildschirm steht unabhängig davon „Lageline“ (`CFBundleDisplayName`). Umbenennen: siehe
   [Name in App Store Connect](#name-in-app-store-connect).
3. **API-Schlüssel** anlegen (Benutzer und Zugriffsrechte → Integrationen → Team-Schlüssel) und die
   drei Secrets setzen. Der Entwurf sieht die Rolle **App Manager** vor. Berichte im Apple
   Developer Forum ([Thread 698117](https://developer.apple.com/forums/thread/698117)) nennen für
   den Export mit cloud-verwalteter Signierung nur Schlüssel mit der Rolle **Admin** als
   erfolgreich; ein App-Manager-Schlüssel scheitert dort mit „Cloud signing permission error“.
   Scheitert der erste Upload so, den Schlüssel mit der Rolle Admin neu anlegen. **Rolle prüfen
   (LLH-2211):** Ein Admin-Schlüssel darf in App Store Connect alles, auch Nutzer und Verträge.
   Läuft der Upload mit einem neuen App-Manager-Schlüssel durch (Probe: Handstart von
   `ios.yml` am letzten Tag), den Admin-Schlüssel widerrufen und die drei Secrets in `signatur`
   und `helfer-pr` ersetzen; sonst bleibt Admin, und der Schlüssel liegt nur in diesen beiden
   Environments.
4. **Tester einladen:** Die Gruppen „Intern“ und „Extern“ legt der erste Lauf von `verteilen` an.
   Danach in App Store Connect → TestFlight die Tester eintragen. Für „Extern“ zusätzlich unter
   „Testinformationen“ Beschreibung, Feedback-Mail und Kontakt ausfüllen, die Apple für das
   Beta-App-Review verlangt.
5. **App-Datenschutz** in App Store Connect (App → App-Datenschutz) wie im Privacy-Manifest
   angeben: „Genauer Standort“, Zweck „App-Funktionalität“, mit der Identität verknüpft, kein
   Tracking; sonst keine Datentypen (LLH-2071).
6. Der erste Upload läuft mit dem ersten Alpha-Tag nach LLH-1988.

**Kosten:** im Apple Developer Program enthalten (siehe
[desktop-app.md](desktop-app.md#signierung-und-notarisierung-macos), „Kosten und Termine“).
Läuft die Mitgliedschaft ab oder ist eine geänderte Lizenzvereinbarung nicht akzeptiert, lehnt
Apple jeden Upload ab; bereits installierte Builds laufen bis zu ihrem Ablauf in TestFlight weiter.
