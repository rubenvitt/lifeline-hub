# Betrieb: Desktop-App (macOS, Windows)

Die Desktop-App „Lageline“ ist eine **Hülle** um die Webanwendung (LFH-721, Variante A
aus LFH-720). Sie lädt die https-Adresse des Einsatzservers, genau wie ein Browser. Die
Anwendung selbst, die Daten und die Anmeldung liegen weiter auf dem Server. Die Hülle bringt
eigene Fenster, die Serverauswahl beim ersten Start, die Anzeige „Server nicht erreichbar“, den
Deeplink aus „Geräte verbinden“,
den Druck auf dem Mac, die Behandlung neuer Fenster und fremder Links, die Mitteilungen des
Betriebssystems sowie das Update mit.

Anforderungen: `openspec/specs/desktop-huelle/` und `openspec/specs/desktop-auslieferung/`.
Quellcode: `src-tauri/`.

## Bezug

Pakete hängen an jedem Release unter
[Releases](https://github.com/rubenvitt/lifeline-hub/releases), an stabilen (`vX.Y.Z`) und seit
LLH-1280 auch an Alpha-Releases (`vX.Y.Z-alpha.N`). Am Alpha-Release erscheinen sie erst einige
Zeit nach der Veröffentlichung, weil Bau und Notarisierung danach laufen (siehe
„Release-Ablauf“). Scheitert der Desktop-Bau eines Alpha-Releases, fehlen dort die Pakete, das
Release selbst bleibt gültig.

| System | Datei |
|---|---|
| macOS ab 14 (Apple Silicon) | `lifeline-hub-desktop-<version>-macos-arm64.dmg` |
| Windows 10/11 (x64) | `lifeline-hub-desktop-<version>-windows-x64-setup.exe` |

Neben jeder Datei liegt eine `.sha256`.

## Installation

Das macOS-Paket ist mit Developer ID signiert und von Apple notarisiert (LFH-722). Der
Windows-Installer ist **noch nicht signiert** (LFH-875).

- **macOS:** `.dmg` öffnen und „Lageline“ nach „Programme“ ziehen. Beim ersten Start
  fragt macOS einmal sinngemäß, ob die aus dem Internet geladene App geöffnet werden soll, und
  nennt sie dabei von Apple auf Schadsoftware geprüft. „Öffnen“ bestätigen, mehr ist nicht
  nötig. Das
  geht auch ohne Internet, weil das Prüfergebnis im Paket steckt. Die App immer aus
  „Programme“ starten, nicht direkt aus dem `.dmg` oder aus „Downloads“: Dort führt macOS sie
  aus einer schreibgeschützten Kopie aus, und ein Update scheitert mit „Read-only file system“.
  Beim ersten Verbinden fragt macOS nach dem Zugriff aufs **lokale Netzwerk**. Ohne diese
  Freigabe erreicht die App `elw.local` nicht.
- **Windows:** Installer starten. SmartScreen warnt, dann „Weitere Informationen“ →
  „Trotzdem ausführen“. Der Installer richtet die App für den angemeldeten Benutzer ein und
  braucht keine Administratorrechte. Die WebView2-Laufzeit bringt Windows 11 mit, unter
  Windows 10 lädt der Installer sie bei Bedarf nach.

## Erster Start und Serveradresse

Beim ersten Start fragt die App nach der **Serveradresse**, zum Beispiel
`https://elw.local:8443`. Angenommen wird nur `https` mit Hostnamen und ohne Name/Passwort vor
„@“, denn Offline-Betrieb (Service Worker) und Passkeys brauchen eine gesicherte Verbindung.
Abgelehnt werden auch Ports, die der Webview sperrt (die „bad ports“ der Fetch-Spezifikation wie
6000 oder 10080, LLH-1987): dorthin lädt er nichts, das Fenster bliebe leer. Steht eine solche
Adresse schon gespeichert, zeigt die App beim Start die Maske; die übrigen bekannten Server bleiben
zur Auswahl. Das Zertifikat des Servers
muss der Rechner kennen, so wie bei einem Browser (mkcert-CA oder ein öffentliches Zertifikat,
siehe [betrieb-tls.md](../betrieb-tls.md)). Sonst kommt keine Seite an (siehe „Server nicht
erreichbar“). Nach einem Netzausfall fordert Menü „Lageline“ → „Neu laden“ (macOS: Menü
„Fenster“) die Seite neu an.

Vor dem Speichern fragt die App `GET /api/shell` des Servers ab (LLH-1982, siehe „Server nicht
verträglich“). Einen Server, mit dem diese App nicht arbeiten kann, speichert sie nicht; die Maske
nennt dann beide Versionen. Ein Server, der gerade nicht antwortet, lässt sich trotzdem eintragen.

Die Adresse bleibt gespeichert, und jeder weitere Start lädt sie nach derselben Prüfung; solange
sie läuft, zeigt das Fenster „Verbinde…“:
- macOS: `~/Library/Application Support/dev.rubeen.lifeline.desktop/verbindung.json`
- Windows: `%APPDATA%\dev.rubeen.lifeline.desktop\verbindung.json`

**Server wechseln:** Menü „Lageline“ → „Server wechseln…“. Seit LLH-1282 merkt sich die App
die zuletzt verbundenen Server (bis zu acht, in `verbindung.json` unter `bekannt`). Die Maske
zeigt sie zur Auswahl, ein Klick verbindet; der verbundene trägt „verbunden“. Mit „×“ verschwindet
ein anderer Server aus der Liste. Darunter lässt sich eine neue Adresse eingeben. „Abbrechen“
führt zum verbundenen Server zurück.

### Server nicht erreichbar (LLH-1283)

Kommt beim Laden des Servers keine Seite an, zeigt das Fenster **„Server nicht erreichbar“** mit
der Adresse, „Erneut versuchen“ und „Server wechseln“, statt leer zu bleiben. Das gilt für jedes
Fenster und jedes Laden, das die App selbst anstößt (Start, Verbinden, Abbrechen, neues Fenster):

- **Der Server antwortet gar nicht** (aus, falsche Adresse, kein Netz): die Anzeige kommt nach
  wenigen Sekunden. Sie prüft alle 5 Sekunden weiter und lädt die Seite, sobald der Server
  antwortet, ohne Zutun.
- **Der Server antwortet, aber es kommt keine Seite** (abgelehntes Zertifikat, hängender Server):
  die Anzeige kommt nach 20 Sekunden. Weiter geht es dann nur mit „Erneut versuchen“, sonst lüde
  das Fenster im Kreis.
- **Die App war schon einmal geladen:** Dann liefert sie der Service Worker ohne Server, die App
  startet offline wie bisher, und die Anzeige erscheint nicht. Den Netzzustand zeigt dann die
  Anwendung selbst.

Unter Windows zeigt WebView2 bei einem Fehler eine eigene Fehlerseite; dort bleibt es dabei. Ob
der Server antwortet, prüft die App über eine TCP-Verbindung zu Host und Port, ohne TLS.

### Server nicht verträglich (LLH-1982)

Vor jedem Laden, das die App selbst anstößt (Start, Verbinden, Abbrechen, Wechsel per Deeplink,
„Erneut versuchen“), fragt sie `GET /api/shell` ab und lädt die Oberfläche nur, wenn sie den
Hüllen-Vertrag (`shell_contract`) des Servers kennt. Sonst zeigt das Fenster eine eigene Seite:

| Seite | Wann | Weiter |
|---|---|---|
| App aktualisieren | der Server hat einen neueren Vertrag, als die App kennt | „Nach Update suchen“ (wie im Menü), „Erneut prüfen“, „Server wechseln“ |
| Server ist zu alt für diese App | der Server antwortet auf `GET /api/shell` mit 404 oder mit JSON ohne lesbaren Vertrag, oder er hat einen älteren Vertrag | Server aktualisieren, dann „Erneut prüfen“; die Seite nennt seine Version (bei 404 aus `GET /api/health`) |

Beide Seiten nennen Adresse und App-Version, dazu die Server-Version, sofern der Server eine nannte. Ein neues Fenster (⌘N/Strg+N) oder ein
Link in ein Nebenfenster zeigt für einen so erkannten Server dieselbe Seite statt der Oberfläche.

- **Ohne Verbindung** lädt die App wie bisher (Anzeige „nicht erreichbar“ oder Offline-Start über
  den Service Worker). Dabei gilt der zuletzt bestätigte Vertrag des Servers, gemerkt in
  `verbindung.json` unter `vertraege`.
- **Captive Portal oder Auth-Proxy:** Die Prüfung folgt Weiterleitungen nur auf derselben Origin;
  eine fremde Weiterleitung, eine 200 ohne JSON oder ein Serverfehler gelten wie ohne Verbindung.
- **Zertifikate** prüft die Abfrage über den Vertrauensspeicher des Systems, wie die Seite selbst.
- **Wartezeit:** Antwortet der Server gar nicht, wartet die Abfrage höchstens 1,5 Sekunden auf die
  Verbindung; jeder Abruf dauert höchstens 5 Sekunden (bei einem Server ohne Endpunkt folgt
  `GET /api/health` als zweiter).
- **Neues Fenster während der Prüfung:** Ein Fenster für einen Server, den die App seit dem Start
  noch nicht bestätigt hat, zeigt erst „Verbinde…“ und prüft selbst.

## Deeplink „Geräte verbinden“ (Vertrag für LFH-38)

```
lifeline://verbinden?server=<https-Adresse, URL-kodiert>
```

Beispiel: `lifeline://verbinden?server=https%3A%2F%2Felw.local%3A8443`. Das Schema und der
Pfad `verbinden` sind **fest**. Ein QR-Code oder Link aus „Geräte verbinden“ muss genau diese
Form erzeugen. Das Verhalten:

- **Ohne gespeicherte Adresse:** Die Erststart-Maske zeigt die Adresse. Verbunden wird erst mit
  „Verbinden“.
- **Andere Adresse als die gespeicherte:** Die App fragt nach und nennt dabei beide Adressen.
  Ein Link darf nie still auf einen anderen Server umlenken, denn der könnte die Anmeldung
  abgreifen.
- **Gleiche Adresse, anderer Pfad, fehlendes oder unsicheres `server`:** keine Wirkung.

Die App läuft immer nur einmal. Ein zweiter Start oder ein Link bei laufender App holt das
erste Fenster nach vorn, ist es geschlossen, ein anderes.

## Mehrere Fenster (LLH-1281)

**Menü „Fenster“ → „Neues Fenster“** (Windows: Menü „Lageline“), auch mit ⌘N bzw. Strg+N,
öffnet ein weiteres Fenster, etwa für einen zweiten Bildschirm. Es beginnt auf der Seite des
Fensters, das vorn ist, liegt leicht versetzt darüber und hat dessen Größe. Ohne verbundenen
Server öffnet sich stattdessen die Maske.

Alle Fenster sind gleichrangig: Schließt man eines, auch das erste, bleiben die anderen offen.
Mit dem letzten Fenster endet die App. „Server wechseln…“ öffnet die Maske im ersten Fenster und
baut es neu, wenn es schon geschlossen war. Zeigen mehrere Fenster denselben Einsatz, meldet jedes
eine Benachrichtigung für sich; als Mitteilung des Systems erscheint dieselbe Meldung (gleicher
Titel und Text) innerhalb von 3 Sekunden nur einmal.

### Fenster und Schirme merken (LLH-2731)

Die App merkt sich je Fenster Schirm, Lage, Größe, „maximiert“, Vollbild und die zuletzt offene
Seite und stellt beim nächsten Start alle wieder her, jedes auf seinem Schirm und seiner Seite.
Gemerkt wird nur der Pfad der Seite, nie der Suchteil (`?q=…`). Gespeichert alle 10 Sekunden,
beim Schließen eines Fensters und beim Beenden in `fenster.json` neben `verbindung.json`.

- **Ein Fenster schließen** heißt: beim nächsten Start nicht wieder. Das letzte Fenster, mit dem
  die App endet, und alle Fenster beim Beenden über das Menü kommen wieder.
- **Fehlt ein Schirm beim Start** (Laptop allein, Fernseher aus), öffnet das erste Fenster
  trotzdem, die anderen und die Wand nicht. Das Menü nennt sie dann unter **„Fehlende Fenster
  öffnen: …“** und öffnet sie auf Wunsch, auf ihrem Schirm, wenn er inzwischen da ist, sonst
  versetzt zum vorderen Fenster. Einen Schirm erkennt die App an seinem Namen (bei zwei gleichen
  Modellen zusätzlich an seiner Lage); ohne Namen nur an Lage und Auflösung.
- **„Wand öffnen“** (Menü „Fenster“, Windows: „Lageline“) öffnet die Wand des Einsatzes, in
  dem das vordere Fenster steht, oder holt die offene nach vorn. Eine neue Wand kommt auf einen
  Schirm, auf dem noch kein Fenster der App steht (der Fernseher), dort maximiert; gibt es keinen,
  versetzt wie jedes neue Fenster. Ebenso, wenn die Seite selbst „Wand öffnen“ anbietet. Es gibt
  höchstens eine Wand.
- Nach einem Serverwechsel beginnen die gemerkten Fenster auf der Startseite; eine Wand und
  fehlende Fenster des alten Servers kommen nicht mit.

## Neue Fenster, fremde Links, Dateien (LFH-782)

Ein Webview öffnet von sich aus weder Tabs noch fremde Seiten. Die App entscheidet deshalb
selbst, wohin ein Link geht:

- **Seite des eigenen Servers in neuem Fenster** (etwa „in neuem Tab öffnen“ in der
  Sprungpalette, Strg/⌘+↵): Die App öffnet ein **weiteres Fenster**, angemeldet und mit Druck.
  Das bisherige Fenster bleibt, wo es war. Ein Serverwechsel schließt die weiteren Fenster eines
  anderen Servers. „Neu laden“ wirkt auf das Fenster, das vorn ist.
- **Fremde Website** (Links im Fachebenen-Inspector, Lizenzhinweise): Sie öffnet der
  **Standardbrowser** des Systems. `mailto:`- und `tel:`-Links gehen an das zuständige
  Programm.
- **Datei vom eigenen Server** (Adressen unter `/api/`, etwa Anhänge): Sie wird
  **heruntergeladen** und landet im Download-Ordner. Die Anwendung bleibt stehen.
  Ausgenommen ist die Anmeldung (`/api/auth/`), die im Fenster läuft.
- **Export einer Liste** („CSV exportieren“ auf Betroffene und Tiere): Die Datei landet
  ebenso im Download-Ordner, etwa als `personen-einsatz-42-2026-10-01-0705.csv`. Scheitert
  der Export, steht der Fehler auf der Seite, und es entsteht keine Datei.
- **Alles andere** (`file:`, `javascript:` …) öffnet nichts und steht im Protokoll, dort
  ohne Query und bei `mailto:`/`tel:` ohne Adresse.

Führt ein Link **im Fenster** auf eine fremde Seite, bleibt die App dort. Das ist nötig, weil
die Anmeldung über einen Identitätsanbieter so abläuft. Einen Zurück-Knopf gibt es nicht. Der
Weg zurück ist „Server wechseln“ → „Abbrechen“.

## Mitteilungen

Ist das Fenster minimiert oder verdeckt, erscheint eine Benachrichtigung (etwa „Auftrag
überfällig“) zusätzlich als **Mitteilung des Betriebssystems**, mit Titel und Kurztext. Ein Klick
darauf holt das Fenster nach vorn. Dort steht die Benachrichtigung mit „Öffnen“, wie sie ohne
Mitteilung stünde. Bei sichtbarem Fenster gibt es keine Mitteilung, nur Hinweis und Ton in der
App. Im Kopf des Einsatzes steht in der App immer „Benachrichtigung erlaubt“; ob das System die
Mitteilung zeigt, erfährt die App nicht. Ob das System Mitteilungen der App durchlässt, zeigt
„Testbenachrichtigung“ unter Benutzermenü → „Benachrichtigungen“: sie erscheint auch bei
sichtbarem Fenster; bleibt sie trotz „gesendet“ aus, hält das System sie zurück.

Ob und wie Mitteilungen erscheinen, regelt das Betriebssystem je App:
- **macOS:** Systemeinstellungen → Mitteilungen → „Lageline“: „Mitteilungen erlauben“ an.
  Als Stil empfiehlt sich „Hinweise“: sie bleiben stehen, bis jemand sie wegklickt, ein Banner
  verschwindet nach wenigen Sekunden. Ein Fokus („Nicht stören“) unterdrückt sie.
- **Windows:** Einstellungen → System → Benachrichtigungen: „Benachrichtigungen“ und der
  Eintrag „Lageline“ an. „Nicht stören“ bzw. der Fokus-Assistent unterdrückt sie. Mitteilungen
  gibt es nur von der installierten App, nicht von einem Entwicklungsbau aus `target/`.

**Zahl am App-Symbol (LLH-1423):** Unter macOS trägt das Symbol im Dock die Zahl der ungelesenen
Eingänge, dieselbe wie am Knopf „Eingänge“ und im Fenstertitel; ohne ungelesene Eingänge entfällt
sie. Zeigen mehrere Fenster Einsätze, steht dort die größte ihrer Zahlen. Die Zahl erscheint nur,
wenn unter Systemeinstellungen → Mitteilungen → „Lageline“ „Kennzeichen für App-Symbol“ an ist.
Windows kennt keine Zahl am Symbol in der Taskleiste; dort bleibt es bei der Zahl im Fenstertitel.

Herleitung: `openspec/changes/archive/2026-10-15-kcjecn9e-benachrichtigungskonzept/design.md`, D7.

## Update

Nach jedem Start prüft die App im Hintergrund, ob es ein neueres Release gibt. Welches, hängt an
der installierten Version (LLH-1280, LLH-1545):

- **Stabile App** (`1.2.0`): liest
  `https://github.com/rubenvitt/lifeline-hub/releases/latest/download/latest.json`. GitHub lässt
  Vorabversionen bei „latest“ aus, eine stabile App bekommt also nie eine Alpha angeboten.
- **Alpha-App** (einmal als `…-alpha.N` installiert): liest den **Alpha-Kanal**
  `https://github.com/rubenvitt/lifeline-hub/releases/download/desktop-alpha/latest.json`. Er
  zeigt auf das neueste veröffentlichte Release mit Desktop-Paketen, Alpha oder stabil; eine
  höhere Version ist immer neuer als die Alphas davor (`1.0.0` nach `1.0.0-alpha.N`, `1.1.0`
  nach `1.0.1-alpha.N`).
- **Beta-App** (einmal als `…-beta.N` installiert): liest den **Beta-Kanal**
  `https://github.com/rubenvitt/lifeline-hub/releases/download/desktop-beta/latest.json`, mit
  Betas und stabilen Releases. Eine Beta kommt nie in den Alpha-Kanal und umgekehrt: Alpha und
  Beta zählen nebeneinander (`1.0.0-alpha.180` neben `1.0.0-beta.3`), und nach SemVer wäre jede
  Beta „neuer“ als jede Alpha.
- Die App merkt sich ihren Vorabkanal in `kanal.json` neben `verbindung.json` und bleibt auch
  nach einem stabilen Update darin. **Kanal wechseln:** eine Version des anderen Kanals
  installieren (`.dmg` oder `.exe` vom Release), die App merkt sich dann diesen. Zurück zum
  stabilen Kanal: `kanal.json` löschen und eine stabile Version installieren.

- **Ohne Internet** (Einsatz-LAN) scheitert die Prüfung nach höchstens 10 s still. Die App
  läuft normal weiter, eine Fehlermeldung erscheint nicht.
- **Gibt es ein Update,** fragt die App **zweimal**: erst mit Versionsnummer, ob geladen wird
  („Laden“/„Später“), dann — wenn das Update da ist — ob **jetzt** neu gestartet wird („Jetzt neu
  starten“/„Später“). Sie installiert nie ohne Zustimmung und startet nie unangekündigt neu;
  was zwischen den Fragen getippt wird, geht also nicht verloren. „Später“ im zweiten Dialog
  verwirft den Download, beim nächsten Start kommt das Angebot wieder. Unter Windows beendet der
  Installer die App zum Neustart selbst.
- **Auf Wunsch prüfen:** Menü „Lageline“ → „Nach Updates suchen…“. Das meldet auch „Sie
  verwenden die aktuelle Version“.
- Jedes Update ist signiert. Passt die Signatur nicht zum öffentlichen Schlüssel in der App
  (`src-tauri/updater-schluessel.pub`, solange die leer ist `src-tauri/tauri.conf.json`,
  `plugins.updater.pubkey`), meldet sie das nach dem Laden,
  installiert nichts und läuft in der alten Version weiter.

### Von „Lifeline Hub“ zu „Lageline“ (LLH-2804)

Bis Beta 3 hieß die App „Lifeline Hub“. Das erste Update mit dem neuen Namen löst sie ab.
Anmeldung, Server und Einstellungen bleiben, denn sie liegen unter der unveränderten Kennung
`dev.rubeen.lifeline.desktop`. Auch `lifeline://` und die Namen der Pakete bleiben.

- **Windows:** Der Installer entfernt das alte Programm und stellt Verknüpfungen in Startmenü,
  Desktop, Autostart und Taskleiste um. Lageline liegt danach in `%LOCALAPPDATA%\Lageline`, auch wenn
  Lifeline Hub in einem selbst gewählten Ordner lag. Ist das neue Programm nicht angekommen (etwa
  durch einen Virenschutz), bleibt das alte stehen.
- **macOS:** Nach einem Update aus der App zeigen Menü, Finder und Dock „Lageline“; die Datei heißt
  weiter `Lifeline Hub.app`. Wer Lageline aus dem `.dmg` daneben legt, findet die alte App nach dem
  ersten Start im Papierkorb.

## Signaturschlüssel des Updaters

Die Update-Archive signiert der Release-Lauf (`.github/workflows/desktop.yml`,
aus `artefakte.yml`) mit minisign: bis zum Wechsel mit Ed25519, danach mit SLH-DSA-SHA2-128s
(Minisign 2, quantensicher, LLH-2656, ADR-0191). Den öffentlichen Teil trägt jede installierte App.
Einen SLH-DSA-Schlüssel kennt tauri-cli nicht; der Lauf erkennt ihn am Secret und signiert dann
nach dem Bau mit `crates/updater-signatur` (die `.sig` ist rund 14 KB statt 0,4 KB). Die Signier-Secrets liegen seit LLH-2211 nur im
Environment `signatur` (Deployment-Refs nur Tags `v*`), nie als Repository-Secret; signiert wird
nur ein Tag der Release-App auf seinem Kanal
([ADR-0132](../architektur/entscheidungen/ADR-0132-signier-und-release-geheimnisse-liegen-nur-in-environments-mit-ref-regeln.md),
Einrichtung: [environments.md](environments.md)).

| Secret (GitHub, Environment `signatur`) | Inhalt |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | privater Schlüssel (Inhalt der Datei) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | sein Passwort |

**Ablage:** 1Password, Tresor „Dev“, Eintrag „Lifeline Hub – Updater-Signaturschlüssel SLH-DSA“
(`5kzzth7x4zdhjcv3bftafkit6i`; Passwort im Feld `password`, die Schlüssel als Dateien
`privater-schluessel` und `oeffentlicher-schluessel`). Die Secrets stehen seit dem 30.12.2026 auf
diesem Schlüssel (LLH-2658). Der frühere Ed25519-Eintrag „Lifeline Hub –
Tauri-Updater-Signaturschlüssel“ (`jz5254ilixliaoxnlqji5iet7y`) bleibt als Rückweg für Geräte vor
dem Zwischen-Release. Neu setzen, ohne dass ein Wert im Terminal erscheint. `op` nimmt den
Gedankenstrich im Eintragsnamen nicht an, die Befehle verweisen deshalb auf die ID des Eintrags:

```bash
op read "op://Dev/5kzzth7x4zdhjcv3bftafkit6i/privater-schluessel" | gh secret set TAURI_SIGNING_PRIVATE_KEY --env signatur
```

```bash
op read --no-newline "op://Dev/5kzzth7x4zdhjcv3bftafkit6i/password" | gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env signatur
```

**Der 1Password-Eintrag ist die Sicherung.** Geht der private Schlüssel
verloren, nimmt keine installierte App mehr ein Update an. Dann hilft nur ein neues
Schlüsselpaar (`cargo run -p updater-signatur -- schluessel-erzeugen`), der neue öffentliche
Schlüssel in `src-tauri/updater-schluessel.pub` und eine **einmalige Neuinstallation von Hand**
auf jedem Gerät. Fehlt das
Secret im Lauf, bricht der Desktop-Bau mit einer Meldung ab. Die Server-Artefakte entstehen
trotzdem.

### Wechsel auf SLH-DSA (LLH-2656)

Eine installierte App prüft nur gegen den Schlüssel, den sie trägt. Deshalb geht der Wechsel über
ein **Zwischen-Release**, das noch mit dem alten Schlüssel signiert ist und schon den neuen trägt:

1. **Paar erzeugen**, auf dem eigenen Rechner, nicht in einer Cloud-Sitzung. Das Passwort kommt
   aus der Umgebung, damit es nicht in der Shell-Geschichte steht:
   ```bash
   read -rs UPDATER_SIGNATUR_PASSWORT && export UPDATER_SIGNATUR_PASSWORT
   cargo run -q -p updater-signatur -- schluessel-erzeugen
   ```
   Privaten Schlüssel und Passwort als neuen 1Password-Eintrag ablegen (den alten behalten).
   **Erledigt am 29.12.2026 (LLH-2658):** Tresor „Dev“, Eintrag „Lifeline Hub –
   Updater-Signaturschlüssel SLH-DSA“ (`5kzzth7x4zdhjcv3bftafkit6i`), Passwort im Feld
   `password`, die Schlüssel als Dateien `privater-schluessel` und `oeffentlicher-schluessel`.
   Öffentlicher Schlüssel `161B8E3E728C7A72`.
2. **Öffentlichen Schlüssel einchecken:** die ausgegebene Zeile in
   `src-tauri/updater-schluessel.pub`, PR gegen `alpha`. Der Test
   `updater_schluessel_ist_leer_oder_slh_dsa` fängt einen Tippfehler.
3. **Zwischen-Release:** das nächste Release mit dieser Zeile, auf allen Kanälen (Alpha, Beta,
   stabil), wie gewohnt mit dem alten Ed25519-Secret signiert. Ab ihm nimmt die App nur noch
   SLH-DSA-Updates an.
4. **Secrets tauschen,** sobald das Zwischen-Release auf jedem Kanal veröffentlicht ist:
   `TAURI_SIGNING_PRIVATE_KEY` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` im Environment
   `signatur` auf den neuen Schlüssel setzen. Das Protokoll des Laufs zeigt dann
   `Updater-Schlüssel: slh-dsa` und `signiert (SLH-DSA)`.
   ```bash
   op read "op://Dev/5kzzth7x4zdhjcv3bftafkit6i/privater-schluessel" | gh secret set TAURI_SIGNING_PRIVATE_KEY --env signatur
   ```
   ```bash
   op read --no-newline "op://Dev/5kzzth7x4zdhjcv3bftafkit6i/password" | gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env signatur
   ```
   **Erledigt:** Zwischen-Releases `1.0.0-alpha.276` und `1.0.0-beta.3` (30.12.2026, noch
   Ed25519), Secrets getauscht am 30.12.2026. Den alten Ed25519-Eintrag behalten, bis kein Gerät
   mehr vor dem Zwischen-Release steht.

Eine App, die das Zwischen-Release überspringt (älter als es und erst nach dem Tausch geprüft),
nimmt kein Update mehr an und braucht eine Neuinstallation von Hand. Passt das neue Secret nicht
zu `updater-schluessel.pub`, bricht der Bau ab, statt ein Release zu signieren, das keine App
annimmt.

## Signierung und Notarisierung (macOS)

Der Release-Lauf signiert die Mac-App mit dem Zertifikat „Developer ID Application: Ruben Vitt
(H95J852PKP)“ und lässt App und `.dmg` von Apple notarisieren (LFH-722). Herleitung:
`openspec/changes/archive/2026-10-01-lfh-722-macos-signierung-notarisierung/design.md`. Lokale Bauten
(`cargo tauri build`) bleiben ad hoc signiert, denn `tauri.conf.json` trägt weiter `"-"`. Die
Identität setzt nur der Release-Lauf.

| Secret (GitHub, Environment `signatur`) | Inhalt |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` (Zertifikat samt privatem Schlüssel) als base64, einzeilig |
| `APPLE_CERTIFICATE_PASSWORD` | Passwort der `.p12` |
| `APPLE_API_ISSUER` | Issuer-ID des App-Store-Connect-API-Schlüssels |
| `APPLE_API_KEY` | Schlüssel-ID (`9TM77AJNCQ`) |
| `APPLE_API_KEY_P8` | Inhalt der `.p8`-Datei des API-Schlüssels |

**Ablage:** 1Password, Tresor „Dev“: „Lifeline Hub – Developer ID Application (.p12)“
(`baldywovbwvjv3heixiujyb54y`, Datei und `password`) und „Lifeline Hub – Apple Notarisierung
(App Store Connect API)“ (`aqf66xquxzvnanz7nz4tleiwua`, Datei, `Issuer-ID`, `username` =
Schlüssel-ID). Die Secrets sind gesetzt (01.10.2026). Neu setzen, ohne dass ein Wert im
Terminal erscheint. Die Dateien nur über `--out-file` lesen, weil `op read` nach stdout
Binärdaten verfälscht. Der Block braucht `bash` oder `zsh` (in `fish` vorher `bash` starten):

```bash
d=$(mktemp -d) && chmod 700 "$d" \
  && op read --out-file "$d/c.p12" "op://Dev/baldywovbwvjv3heixiujyb54y/developer-id-p12" > /dev/null \
  && op read --out-file "$d/k.p8" "op://Dev/aqf66xquxzvnanz7nz4tleiwua/sqfd237hljf5wnirpxhkhv4dri" > /dev/null \
  && base64 -i "$d/c.p12" | tr -d '\n' | gh secret set APPLE_CERTIFICATE --env signatur \
  && op read --no-newline "op://Dev/baldywovbwvjv3heixiujyb54y/password" | gh secret set APPLE_CERTIFICATE_PASSWORD --env signatur \
  && op read --no-newline "op://Dev/aqf66xquxzvnanz7nz4tleiwua/Issuer-ID" | gh secret set APPLE_API_ISSUER --env signatur \
  && op read --no-newline "op://Dev/aqf66xquxzvnanz7nz4tleiwua/username" | gh secret set APPLE_API_KEY --env signatur \
  && gh secret set APPLE_API_KEY_P8 --env signatur < "$d/k.p8"; rm -rf "$d"
```

Fehlt eines der fünf Secrets, bricht der macOS-Bau mit einer Meldung ab. Tauri selbst würde die
Notarisierung sonst nur mit einer Warnung überspringen. Ein Prüfschritt belegt danach
Developer ID, Hardened Runtime und das angeheftete Ticket für App, `.dmg` und die App im
Update-Archiv. Scheitert macOS, fehlt es im Release und in `latest.json`, Windows bleibt
unberührt.

**Kosten und Termine** (Stand 01.10.2026):

| Was | Kosten | Termin |
|---|---|---|
| Apple Developer Program, Team `H95J852PKP` (Einzelperson) | 99 €/Jahr | verlängert sich automatisch am **06.06.2027** |
| Zertifikat „Developer ID Application“ | im Programm enthalten | gültig bis **17.09.2031** |
| API-Schlüssel „Lifeline Hub Notarisierung“ (Rolle Entwickler) | im Programm enthalten | läuft nicht ab, einzeln widerrufbar |

**Wenn die Notarisierung scheitert:**

- **Lizenzvereinbarung:** Apple ändert die Programm-Lizenzvereinbarung gelegentlich. Bis sie
  unter developer.apple.com/account akzeptiert ist, lehnt Apple jede Einreichung ab.
- **Mitgliedschaft abgelaufen:** Ohne Verlängerung keine Notarisierung. Bereits ausgelieferte
  Pakete bleiben gültig.
- **Zertifikat abgelaufen:** Vor dem 17.09.2031 ein neues „Developer ID Application“-Zertifikat
  anlegen (developer.apple.com → Certificates), als `.p12` exportieren, in 1Password ablegen
  und `APPLE_CERTIFICATE` samt Passwort neu setzen. Der Name der Identität bleibt gleich, der
  Workflow ändert sich nicht.
- **API-Schlüssel widerrufen oder verloren:** In App Store Connect → Benutzer und
  Zugriffsrechte → Integrationen einen neuen Team-Schlüssel mit der Rolle „Entwickler“ anlegen.
  Die `.p8` lässt sich nur einmal laden. Danach die drei `APPLE_API_*`-Secrets neu setzen.

## Release-Ablauf

- Server und App tragen dieselbe Version aus `[workspace.package]` der Wurzel-`Cargo.toml`;
  `semantic-release` setzt sie (`prepareCmd` in `release.config.mjs`). `tauri.conf.json` trägt
  keine eigene, der Test `version_kommt_aus_dem_workspace` in `src-tauri` pinnt das.
- Den Bau trägt `.github/workflows/desktop.yml`, aufgerufen aus `artefakte.yml`. Bei
  **stabilen** Tags läuft er vor der Freigabe (Job `desktop`), ein roter Bau hält das Release
  auf. Bei **Alpha**- und **Beta**-Tags läuft er erst nach der Freigabe ans schon veröffentlichte
  Release (Job `desktop-alpha`, „Desktop-Hülle (Vorabkanal)“, LLH-1280): Bau und zwei Notarisierungen dauern länger als die
  Server-Artefakte und hängen an Apple, Release und Deployment warten deshalb nicht darauf.
- **Vorabkanäle:** Danach schreibt der Job `desktop-kanal` das `latest.json` des Releases in
  das Release seines Kanals: eine Alpha nach `desktop-alpha`, eine Beta nach `desktop-beta`, ein
  stabiles Release in beide (Vorabversion, nie „latest“, legt der Job beim ersten Mal selbst an).
  Nur vorwärts, nur vollständig, nur der eigene Kanal: ein älteres Release (überholter Lauf,
  Nachbau), eines, dem eine Plattform fehlt, oder eines aus dem anderen Vorabkanal lässt den
  Kanal stehen (`scripts/release/desktop-kanal.mjs`). Ein Entwurf schreibt nie in einen Kanal.
  Die Releases `desktop-alpha` und `desktop-beta` nicht löschen, sonst finden die Apps dieses
  Kanals kein Update mehr, bis das nächste Release des Kanals es neu anlegt.
- **Beta:** entsteht nur über den Workflow „Beta nachziehen“ (`kanal-nachziehen.yml`, „Run
  workflow“ mit einem veröffentlichten Alpha-Tag wie `v1.0.0-alpha.180`). Der erste Lauf legt
  den Branch `beta` auf dem Tag an, jeder weitere mergt den Tag nach `beta`; der Push startet
  Gate und Release (`1.0.0-beta.N`). Auf `beta` wird nicht entwickelt, Fehler werden auf `alpha`
  behoben und mit dem nächsten Tag nachgezogen ([ADR-0019](../architektur/entscheidungen/ADR-0019-beta-zaehlt-neben-alpha-und-zieht-nur-alpha-tags-nach.md)).
  Die Abbilder bekommen nach der Freigabe den gleitenden Tag `:beta` (Alpha `:alpha`, stabil
  `:latest`, jeweils nur vorwärts, `scripts/release/abbild-kanal.mjs`). Ein Deployment gibt es
  für Beta nicht.
- **Nachbau eines Vorab-Releases** mit Desktop: „Run workflow“ mit dem Tag als Ref („Use workflow
  from“ → Tags) und als Eingabe `tag`, dazu `desktop: true`, ohne `freigeben`. Ein anderer Ref
  bricht im Schritt „Tag und Herkunft prüfen“ ab (`scripts/release/tag-herkunft.sh`, LLH-2211).
  Ist das Release veröffentlicht und neuer als der Kanal, schreibt der Lauf ihn auch fort.
- `latest.json` erzeugt `scripts/release/desktop-manifest.mjs` aus den tatsächlich gebauten
  Paketen. Scheitert eine Plattform, fehlt sie im Manifest, statt ins Leere zu zeigen.
- **Ein Release erscheint erst, wenn alles gebaut ist** (LFH-1054). `semantic-release` legt es
  als Entwurf an und startet `artefakte.yml` mit `freigeben`. Erst wenn alle Server-Binaries,
  beide Abbilder und bei stabilen Tags beide Desktop-Pakete samt `latest.json` hängen,
  veröffentlicht der Job „Release freigeben“ den Entwurf, setzt den gleitenden Tag an den
  Abbildern (`latest`, `alpha` oder `beta`), kommentiert die enthaltenen PRs und legt bei Alpha das Deployment an. Die Apps
  sehen ein neues stabiles Release also erst, wenn sein Manifest vollständig ist.
- **Ein Job bleibt rot:** Release bleibt Entwurf (unter „Releases“ nur für Berechtigte
  sichtbar), Tag und Versions-Commit bleiben, die Nummer ist verbraucht. War die Ursache eine
  Störung (Runner, Apple-Notarisierung), im Lauf „Re-run failed jobs“ — er veröffentlicht dann
  doch. War es ein Fehler im Code, den Fix mergen: der nächste Lauf erzeugt die nächste Nummer.
  Den liegengebliebenen Entwurf bei Gelegenheit löschen (das Tag bleibt).
- **Ein veröffentlichtes Release ändert sich nicht** (LLH-2214,
  [ADR-0133](../architektur/entscheidungen/ADR-0133-server-dateien-und-eigene-abbilder-eines-release-tragen-einen-herkunftsnachweis.md)):
  Dateien gehen über `scripts/release/assets-ablegen.sh` ans Release. Am Entwurf ersetzt ein
  Re-run, was schon da ist; am veröffentlichten Release lädt er nur fehlende Dateien hoch und
  übergeht abweichende mit Warnung (Zusammenfassung des Laufs). Fehlen Dateien und weichen
  zugleich andere ab, stammt der Satz aus einem anderen Bau: der Schritt wird rot und lädt
  nichts. Fehlte einer Vorabversion beim ersten Lauf eine Plattform, reicht „Re-run failed jobs“
  sie nach: die schon gebauten Pakete sind dieselben, das neue `latest.json` enthält jede
  Plattform des alten mit gleicher Signatur und URL und ersetzt es deshalb. Weicht eine schon
  gelistete Plattform ab (ganzer Lauf neu gestartet), bleibt das alte `latest.json`. Ein Nachbau
  eines veröffentlichten Tags wird in den Server- und Abbild-Jobs rot (nichts wird ersetzt).
- **Entwurf ohne Bau** (der Schritt „Artefakte starten“ in `release.yml` ist gescheitert):
  „Run workflow“ auf `artefakte.yml` mit dem Tag als Ref („Use workflow from“ → Tags), dem Tag
  als Eingabe und `freigeben: true`. Ein Start am Branch wird rot (Tag-Herkunft, ADR-0132).

## Im Browser anmelden (macOS, LFH-818)

Auf der Anmeldeseite der Mac-App steht „Im Browser anmelden“. Der Weg trägt jede Anmeldung, die
der Browser kann, auch den Passkey für Lifeline und den beim Identitätsanbieter. So kommen auch
Konten hinein, die nur per SSO angelegt wurden und deren Anbieter nur Passkeys kennt (etwa
PocketID).

1. Die App öffnet ein Anmeldefenster des Standardbrowsers. Beim ersten Mal fragt macOS, ob die
   App „elw.local“ (bzw. die Serveradresse) zum Anmelden verwenden darf.
2. Ist man im Browser noch nicht angemeldet, erscheint die gewohnte Anmeldung (Passwort, TOTP,
   SSO, Passkey).
3. Die Seite „In der Mac-App anmelden als …“ nennt das Konto. „In der App anmelden“ übergibt die
   Anmeldung, „Mit anderem Konto“ meldet im Browser ab, damit sich jemand anderes anmelden kann.
   Auf geteilten Rechnern im ELW ist das die Stelle, an der man prüft, wer im Browser angemeldet
   ist.
4. Das Fenster schließt sich, und die App ist angemeldet. Im Browser bleibt man angemeldet, die
   App hat eine eigene Sitzung.

Die Übergabe läuft über einen Einmalcode: 60 Sekunden gültig, nur einmal einlösbar und an ein
Geheimnis gebunden, das nur die App kennt. Ein Code, den eine fremde Seite der App unterschiebt,
ergibt keine Sitzung. Die Sitzung der App erbt die Höchstdauer der Browsersitzung, aus der der Code
kam, und verlängert sich mit der Benutzung nur bis dorthin; ist die Browsersitzung beim Einlösen
schon abgemeldet oder abgelaufen, ergibt der Code keine Sitzung (LLH-2176, LLH-2322). So verlängert
eine Kette aus Übergaben keine Anmeldung. Im Auth-Audit steht die Übergabe als `login_ok` mit dem Anbieter
`systembrowser`. Herleitung: `openspec/changes/archive/2026-09-30-lfh-818-anmeldung-im-systembrowser/design.md`.

## App-Symbol

Die Symbole in `src-tauri/icons/` zeigen die Bildmarke „Lebenslinie“ (LFH-837). Sie entstehen
zusammen mit Favicon und PWA-Symbolen aus den Quellen in `scripts/marke/`. Für macOS gibt es
eine eigene Quelle nach dem Raster der Plattform. Neu erzeugen (braucht `cargo tauri`):

```bash
scripts/marke/erzeuge-symbole.sh
```

## Daten auf dem Gerät

Die App hat keine eigene Datenbank. Was sie offline vorhält, liegt im Speicher des Webviews,
genau wie im Browser: das Lagebild für den Betrieb ohne Netz (ETB, Meldebild, Betroffene,
Aufträge, Lagekarte), die Offline-Warteschlange und ETB-Entwürfe. Abmelden räumt das Lagebild
und die Entwürfe, die Warteschlange bleibt (Beweissicherung).

Der Rechner **muss** deshalb einen verschlüsselten Datenträger haben: FileVault auf dem Mac,
BitLocker oder die Geräteverschlüsselung unter Windows. Eine Verschlüsselung in der App gibt
es nicht. Begründung in [packaging.md](packaging.md#datenträgerverschlüsselung-ist-pflicht-lfh-1004),
Vorgaben für alle Endgeräte (Bildschirmsperre, Gemeinschaftsgeräte, Verlust) in
[endgeraete.md](endgeraete.md).

## Grenzen (offen)

- **Signierung unter Windows:** LFH-875. Bis dahin warnt SmartScreen (siehe Installation).
  macOS ist signiert und notarisiert (LFH-722).
- **Fremde Seite im Fenster:** Die App hat keinen Zurück-Knopf (siehe „Neue Fenster, fremde
  Links, Dateien“).
- **Anmeldung über einen Neustart:** LFH-779/780. Nach jedem Neustart der App ist eine neue
  Anmeldung nötig.
- **Passkey auf macOS:** Im Mac-Fenster selbst scheitert jeder Passkey (LFH-783). Die Mac-App
  bietet ihn dort deshalb nicht an (LFH-817), sondern „Im Browser anmelden“ (LFH-818, siehe
  unten). Die Einrichtung eines Passkeys geschieht im Browser. Windows und der Browser bleiben
  unverändert.
- **Anmeldung im Browser, nicht gemessen:** mit Firefox oder Safari als Standardbrowser.
  Gemessen ist Vivaldi als Standardbrowser (Chromium) sowie Safari direkt
  (`openspec/changes/archive/2026-09-30-lfh-818-anmeldung-im-systembrowser/belege/macos/messung.md`),
  mit der signierten und notarisierten App erneut Vivaldi als Standardbrowser (LFH-722,
  `openspec/changes/archive/2026-10-01-lfh-722-macos-signierung-notarisierung/design.md`).
- **Mitteilungen bleiben stehen:** Eine Mitteilung, die niemand anklickt, bleibt in der
  Mitteilungszentrale (macOS) bzw. im Info-Center (Windows), auch wenn die Benachrichtigung in der
  App längst erledigt ist. Die App kann sie dort nicht entfernen.
- **Mitteilungen, nicht gemessen:** auf echten Geräten unter macOS und Windows, besonders der
  Klick auf eine ältere Mitteilung aus der Mitteilungszentrale bzw. dem Info-Center.
- **Linux:** Die Hülle wird dort übersetzt (Tests), aber nicht ausgeliefert. Wer sie selbst baut:
  WebKitGTK kann keine Passkeys (gemessen mit 2.54.3), deshalb steht auch dort „Im Browser
  anmelden“. Die Bestätigungsseite öffnet im Standardbrowser, zurück geht es über
  `lifeline://anmeldung`. Dafür muss das Schema `lifeline` auf die Hülle zeigen (`.desktop`-Datei mit
  `MimeType=x-scheme-handler/lifeline;` und `Exec=… %u`), sonst kommt die Anmeldung nicht an.
