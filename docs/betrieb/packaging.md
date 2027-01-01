# Betrieb: Bauen & Betreiben der Binary

Lageline wird als **eine** ausführbare Datei `lifeline-hub` ausgeliefert. Sie enthält API,
eingebettetes Frontend, SQLite und OpenSSL — alles statisch gebündelt, kein
separater Webserver, keine Laufzeit-Bibliotheken vom Zielsystem. Die frühere
Ausnahme (System-OpenSSL über WebAuthn/Passkeys, LFH-275) ist seit **LFH-522**
geschlossen; der nächste Abschnitt erklärt wie und was das kostet.

**Name:** Bis Januar 2027 hieß das Produkt „Lifeline Hub“. Programm, Abbild, Dateinamen der
Releases, Schalter und Umgebungsvariablen (`LIFELINE_*`), Dienstname und Bundle-Kennungen behalten
den alten Namen, damit bestehende Installationen ohne Eingriff weiterlaufen (LLH-2801).

Die **Desktop-App** für macOS und Windows ist eine Hülle um genau diese Anwendung und
beschreibt sich selbst in [desktop-app.md](desktop-app.md).

Wer an der **Beta 1** teilnimmt, arbeitet vor dem ersten Einsatz die
[Beta-Einweisung](beta-einweisung.md) ab: Einrichtung, Geräte und bekannte Grenzen als Checkliste.

## Bauen

Voraussetzungen: rustup (installiert die Rust-Version aus `rust-toolchain.toml` selbst),
Node.js (für den Frontend-Build), **Perl und ein C-Compiler** (für das mitkompilierte OpenSSL) sowie `nasm`
(für die TLS-Krypto `aws-lc-sys`).

```bash
./scripts/build-release.sh
```

Das Skript baut zuerst das Frontend nach `frontend/dist` und danach die
Release-Binary, die `frontend/dist` zur Compile-Zeit einbettet. Ergebnis:
`target/release/lifeline-hub`.

> **Wichtig:** Das Frontend muss **vor** dem Release-Build gebaut sein, sonst
> bettet die Binary einen veralteten/leeren Frontend-Stand ein. Das Skript
> erledigt die Reihenfolge automatisch und erzwingt sie seit LFH-242/F19 auch:
> es räumt `frontend/dist` vorher aus, bricht ab, wenn nach dem Frontend-Build
> keine `index.html` da ist, und stößt das Embed-Modul per `touch` an — Cargo
> kennt die Dateien unter `frontend/dist` nämlich nicht als Abhängigkeit und
> würde nach einer reinen Frontend-Änderung gar nicht neu übersetzen.
>
> Ein direkter `cargo build --release` **ohne** das Skript hat diese Garantien
> nicht.

## Eingebackenes OpenSSL (WebAuthn/Passkeys, LFH-275 → LFH-522)

Das Projekt ist sonst durchgehend pure-Rust + rustls (kein OpenSSL) —
`webauthn-rs` (Passkey-Login) durchbricht das und zieht `openssl-sys`
**unvermeidbar** in den Graphen: `webauthn-rs-core`/`webauthn-attestation-ca`
deklarieren es als unconditional, nicht-optionale Abhängigkeit, kein
`default-features = false` entfernt es (verifiziert per `cargo tree -i
openssl-sys`).

**Was LFH-522 geändert hat:** nicht der Pull, sondern die Bindung.
`Cargo.toml` führt `openssl` mit dem Feature `vendored` als direkte
Abhängigkeit; Cargos Feature-Unifikation aktiviert es quer durch den Graphen.
OpenSSL wird damit **aus Quelle mitkompiliert und statisch eingelinkt** statt
dynamisch gegen die System-`libssl`/`libcrypto` zu binden.

Folgen, beide relevant:

- **Betrieb (der eigentliche Gewinn):** „bauen, Datei kopieren, starten" gilt
  wieder ohne Sternchen. Der ELW-/Mini-PC-Rechner braucht **keine** kompatible
  OpenSSL-Runtime mehr; es gibt keine `.so`/`.dylib`, die fehlen oder in der
  falschen Version dastehen kann. Nachprüfbar am gebauten Binary — dort taucht
  weder `libssl` noch `libcrypto` auf:

  ```bash
  otool -L target/release/lifeline-hub          # macOS
  ldd    target/release/lifeline-hub            # Linux
  x86_64-w64-mingw32-objdump -p …/lifeline-hub.exe | grep 'DLL Name'   # Windows
  ```

- **Cross-Build:** ohne `vendored` bricht `openssl-sys` beim Bauen für
  `x86_64-pc-windows-gnu` ab („Could not find directory of OpenSSL
  installation") — es gibt auf dem Linux-Build-Rechner schlicht keine
  Windows-OpenSSL, gegen die er linken könnte. Das Windows-Artefakt existiert
  nur wegen dieser Umstellung.

- **Build-Zeit (der Preis):** Perl und ein C-Compiler müssen auf dem
  Build-Rechner vorhanden sein (statt pkg-config + Dev-Headern), und ein
  **kalter** Build kompiliert OpenSSL mit (~2 Minuten; danach im
  Cargo-Cache).

- **Patch-Pfad (wie beim SQLite unten):** eine OpenSSL-CVE ist **nur** per
  Crate-Bump (`cargo update -p openssl-src`) + Rebuild + Redeploy zu
  schließen. Kein `apt upgrade` auf dem Zielrechner erreicht diese Kopie. Das
  ist die Kehrseite der Autarkie und muss im Advisory-Fall bekannt sein — die
  eingebaute Version steht im SBOM neben dem Binary.

## Eingebettetes SQLite (LFH-233/G02)

SQLite wird als mitgelieferte C-Amalgamation **ins Binary kompiliert**
(`libsqlite3-sys` mit Feature `bundled`, `Cargo.toml`). Das ist eine bewusste
Entscheidung — reproduzierbarer Build, exakt bekannte Version, kein System-`libsqlite`
nötig. Sie hat aber eine Betriebsfolge, die man kennen muss:

**Aktuell eingebacken: SQLite 3.54.1** (`libsqlite3-sys` 0.40, seit 21.11.2026; schließt CVE-2026-119375 / RUSTSEC-2026-0459)

Abfragbar am gebauten Binary — das liest die tatsächlich geladene Bibliothek, nicht
eine gepflegte Konstante:

```bash
./target/release/lifeline-hub sqlite-version
```

**Patch-Pfad bei einer SQLite-CVE — ausschließlich Rebuild:**

1. `libsqlite3-sys` in `Cargo.toml` bumpen (`cargo update -p libsqlite3-sys`),
2. `./scripts/build-release.sh`,
3. Binary neu ausrollen.

Ein `apt upgrade`/System-Update auf dem Zielrechner erreicht diese SQLite-Kopie
**nie** — die übliche „Sicherheitsupdates einspielen"-Erwartung greift hier also
nicht. Das ist der eigentliche Punkt dieses Abschnitts: ohne ihn weiß im Ernstfall
niemand, dass die Datenbank-Engine nur über einen Rebuild patchbar ist.

Damit diese Angabe nicht unbemerkt veraltet, hält `tests/sqlite_version.rs` die
Version hart gepinnt: bei jedem `libsqlite3-sys`-Bump wird der Test rot und erzwingt,
dass dieser Abschnitt nachgezogen wird.

`scripts/build-release.sh` legt die Version zusätzlich neben den SBOM
(`target/release/sbom/eingebettete-sqlite-version.txt`), damit im Advisory-Fall ohne
laufendes System beantwortbar ist, welche Version ausgeliefert wurde.

> Anmerkung zur Autarkie: Seit LFH-522 ist das Binary auch bei OpenSSL autark
> (Abschnitt oben), das Argument „bundled hält die Binary unabhängig vom Zielsystem"
> trägt also durchgehend — mit der Folge, dass **beide** eingebackenen Bibliotheken
> nur per Rebuild patchbar sind. Ob für gehärtete Deployments eine per OS gepflegte
> `libsqlite` sinnvoller wäre (CVE schließt dann per Paketmanager statt per Rebuild),
> ist eine offene Abwägung und hier bewusst nicht entschieden.

## Herkunft prüfen (LLH-2214)

Eine `.sha256` neben der Datei belegt nur, dass der Download heil ankam: wer das Release ändern
darf, ersetzt Datei und Prüfsumme zusammen. Deshalb trägt jede Server-Datei eines Release und
jedes eigene Abbild einen **Herkunftsnachweis** (Attestation nach SLSA, signiert über Sigstore,
[ADR-0133](../architektur/entscheidungen/ADR-0133-server-dateien-und-eigene-abbilder-eines-release-tragen-einen-herkunftsnachweis.md)).
Er bindet den SHA-256 der Datei an den Workflow `artefakte.yml` dieses Repositorys, den Commit
und den Tag, mit dem er lief. Einen Schlüssel gibt es dabei nicht: die CI meldet sich für jeden
Lauf mit ihrem OIDC-Token bei Sigstore an und bekommt ein kurzlebiges Zertifikat.

**Was einen Nachweis hat** (Job `veroeffentlichen` bzw. die Docker-Jobs in `artefakte.yml`):

- jede Datei am Release, die dieser Job hochlädt, außer den `*.sha256`: `lifeline-hub` für
  Linux (x86_64, arm64), macOS (arm64) und Windows (x86_64), `karten-service` und `push-relais`
  für Linux, die Software-Stückliste (`…-sbom.zip`), Drittanbieter-Hinweis und -Quellen und die
  Lizenz;
- die Abbilder `ghcr.io/rubenvitt/lifeline-hub`, `…-karten-service` und `…-push-relais`, über den
  Digest des Multi-Arch-Index (beide Architekturen). Der Nachweis liegt bei GitHub und zusätzlich
  als Referrer am Abbild in der Registry.

Ohne Nachweis bleiben die Desktop-Pakete (macOS signiert und notarisiert, Updates über die
Signatur des Updaters, `desktop-app.md`), die APK (signiert, `android-app.md`) und die iOS-App
(TestFlight).

**Eine Datei prüfen** (die [GitHub-CLI](https://cli.github.com) `gh` und Netz genügen; sie holt
den Nachweis von GitHub und den Vertrauensanker von Sigstore):

```bash
gh release download v<version> --repo rubenvitt/lifeline-hub \
  --pattern 'lifeline-hub-<version>-x86_64-unknown-linux-gnu'
gh attestation verify lifeline-hub-<version>-x86_64-unknown-linux-gnu --repo rubenvitt/lifeline-hub \
  --signer-workflow rubenvitt/lifeline-hub/.github/workflows/artefakte.yml --source-ref refs/tags/v<version>
```

**Ein Abbild prüfen:** erst den Digest des Index lesen (Zeile `Digest:`), dann über ihn prüfen,
nie über den Tag. Ein Tag kann sich bewegen, der Digest nicht.

```bash
docker buildx imagetools inspect ghcr.io/rubenvitt/lifeline-hub:<version>
gh attestation verify oci://ghcr.io/rubenvitt/lifeline-hub@sha256:<digest> --repo rubenvitt/lifeline-hub \
  --signer-workflow rubenvitt/lifeline-hub/.github/workflows/artefakte.yml --source-ref refs/tags/v<version>
```

Für `karten-service` und `push-relais` dasselbe mit `ghcr.io/rubenvitt/lifeline-hub-karten-service`
bzw. `ghcr.io/rubenvitt/lifeline-hub-push-relais`. Die drei Digests stehen seit LLH-2214 auch in
`abbilder.json` am Release (`{"hub": "…@sha256:…", "karten": …, "relais": …}`); dieselben nennt
das Deployment im Payload (`payload.abbilder`). Die Datei selbst trägt keinen Nachweis: sie sagt,
welches Abbild gemeint ist, belegt wird es erst mit `gh attestation verify`. Wer streng prüft, hängt
`--deny-self-hosted-runners` an: alle Jobs laufen auf Runnern von GitHub
([ADR-0078](../architektur/entscheidungen/ADR-0078-alle-ci-jobs-laufen-auf-github.md)).

**Was „bestanden“ heißt:** die Datei hat genau die Bytes, die `artefakte.yml` dieses Repositorys
beim Lauf für diesen Tag gebaut hat. Es heißt nicht, dass der Code fehlerfrei ist, und nicht, dass
das Release veröffentlicht wurde (auch ein Entwurf trägt Nachweise). **Was scheitert:** eine
fremde oder veränderte Datei (kein Nachweis zu ihrem Digest), ein Bau in einem anderen
Repository oder Workflow, und ein Nachbau, den jemand per Handstart von einem Branch statt vom
Tag gestartet hat (dessen `--source-ref` ist der Branch). Nachbauten deshalb immer mit
`gh workflow run artefakte.yml --ref v<version> -f tag=v<version>` starten, wie `release.yml` es
tut. Die Einträge stehen im öffentlichen Transparenzlog von Sigstore; das Repository ist ohnehin
öffentlich.

**Ein veröffentlichtes Release ändert sich nicht.** Betreiber können Dateien und Abbilder schon
geladen und geprüft haben. `scripts/release/assets-ablegen.sh` legt die Dateien ab: am Entwurf
ersetzt es, am veröffentlichten Release lädt es nur fehlende hoch. Ob eine vorhandene gleich ist,
liest es aus dem `digest` der Release-API (ältere Assets ohne `digest`: herunterladen und selbst
rechnen). Eine abweichende Server-Datei, Prüfsumme oder `abbilder.json` macht den Lauf rot, und
schon **vor** dem Nachweis: ein Prüflauf (`--nur-pruefen`) steht vor der Attestation, damit ein
Nachbau keinen zweiten Nachweis für Bytes bekommt, die nie ans Release gehen. Die Docker-Jobs
pushen `:<version>` eines veröffentlichten Release nicht neu. Asset-Namen bestehen nur aus
`A-Z a-z 0-9 . _ + -`. Eine kaputte Datei an einem veröffentlichten Release ersetzt nur, wer sie
dort von Hand löscht und den Lauf wiederholt.

## Starten

```bash
./target/release/lifeline-hub --db-path /var/lib/lifeline/lifeline.db --bind 0.0.0.0:8080 \
  --lizenz-akzeptiert
```

Konfiguration per CLI-Flag oder ENV (Auszug):

| Flag | ENV | Default | Bedeutung |
|---|---|---|---|
| `--db-path` | `LIFELINE_DB_PATH` | `lifeline.db` | Pfad zur SQLite-Datei |
| `--bind` | `LIFELINE_BIND` | `127.0.0.1:8080` | Lausch-Adresse |
| `--org-name` | `LIFELINE_ORG_NAME` | `Meine Organisation` | Org-Name beim ersten Start |
| `--admin-user` | `LIFELINE_ADMIN_USER` | `admin` | Initialer Admin (erster Start) |
| `--admin-password` | `LIFELINE_ADMIN_PASSWORD` | *(generiert)* | Startpasswort, 8–128 Zeichen; fehlt es, wird beim ersten Start ein Zufallspasswort ins Log geschrieben |
| `--lizenz-akzeptiert` | `LIFELINE_LIZENZ_AKZEPTIERT` | `false` | Nimmt die Lizenz an; ohne bricht der erste Start ab (nur `true`/`false`) |
| `--upload-mindestplatz-mib` | `LIFELINE_UPLOAD_MINDESTPLATZ_MIB` | `1024` | So viel muss nach einem Upload im Datenverzeichnis frei bleiben, sonst 503 ([Mindestplatz](#datenträger-mindestplatz-für-uploads-llh-2188)) |
| `--einsatz-speicher-hinweis-mib` | `LIFELINE_EINSATZ_SPEICHER_HINWEIS_MIB` | `2048` | Ab so vielen MiB Dateien je Einsatz bekommt die Einsatzverwaltung einen Hinweis; Uploads gehen weiter |

> **Erstes Admin-Passwort:** Wurde kein `--admin-password` gesetzt, schreibt die
> Binary beim ersten Start ein Zufallspasswort als Warnung ins Log. Mit systemd:
> `journalctl -u lifeline-hub | grep -i passwort`. Beim direkten Start:
> in der Konsolenausgabe nach „Initiales Admin-Passwort" suchen. Ein vorgegebenes
> Passwort braucht 8 bis 128 Zeichen, sonst bricht der erste Start ab. Das
> Startpasswort gilt in beiden Fällen nur für die erste Anmeldung: Danach fragt
> die Weboberfläche nach einem eigenen Passwort, und erst damit beginnt die
> Sitzung. Log-Zeile und Umgebungsvariable sind danach wertlos.

Beim ersten Start legt die Binary die DB-Datei an, spielt die Migrationen ein
und bootstrappt das Admin-Konto.

> **Lizenz (LLH-1446, LLH-1447):** Der erste Start auf leerer Datenbank verlangt
> `--lizenz-akzeptiert` bzw. `LIFELINE_LIZENZ_AKZEPTIERT=true`. Ohne Schalter steht
> der volle Lizenztext gerahmt auf stderr, und der Server bricht ab, bevor er
> Organisation oder Admin anlegt. Mit Schalter steht der Text ebenso dort, und der
> Start läuft weiter. Eine bestehende Installation startet ohne Schalter; jeder Start
> schreibt eine Lizenzzeile ins Log. `lifeline-hub lizenz` gibt den
> Text jederzeit aus, im Container auch `docker run --rm <abbild> lizenz`; dort liegt
> er zusätzlich unter `/LICENSE`, am Release als `lifeline-hub-<version>-LIZENZ.txt`.
> Einzige Quelle ist `LICENSE` im Repo; das Binary bettet die Datei beim Bauen ein,
> ein Lizenzwechsel ändert also nur diese Datei.

### Notfall: Admin ohne Passkey (LLH-1493)

Ein System-Admin mit Passkey meldet sich an einer Installation, die Stammdaten an einen ELW
verteilt, nicht per Passwort an (ADR-0120). Verliert er seinen Passkey, gibt ihm ein anderer Admin
in der Benutzerverwaltung ein Einmalpasswort; das entfernt dabei seine Passkeys. Gibt es keinen
anderen Admin, hilft der Startbefehl am Server:

```bash
./target/release/lifeline-hub --db-path /var/lib/lifeline/lifeline.db admin-zugang-zuruecksetzen anna
```

Er entfernt die Anmelde-Passkeys des Admins, beendet seine Sitzungen und gibt ein Einmalpasswort
aus. Mit diesem meldet er sich an, legt ein eigenes Passwort fest und richtet einen neuen Passkey
ein. Das Zugangsprotokoll hält den Vorgang mit „Notfallbefehl am Server“ fest. Der Befehl gilt nur
für System-Admins und braucht Zugang zur Maschine; andere Konten setzt ein Admin in der
Benutzerverwaltung zurück.

### Admin-Rolle am Server vergeben (LLH-2358)

Trägt eine Installation mehrere Organisationen, macht die Benutzerverwaltung niemanden zum
System-Admin (ADR-0134), und Konten vom Hub kommen dort ohne Admin-Rolle an. Braucht eine
Organisation einen Admin, vergibt ihn der Betreiber am Server:

```bash
./target/release/lifeline-hub --db-path /var/lib/lifeline/lifeline.db admin-rolle-vergeben anna
```

Das Konto muss aktiv sein und wird Admin seiner eigenen Organisation. Es darf vom Hub kommen:
Name, Passwort, Sperre und Löschung liefert der Hub weiter, nur die Admin-Rolle hält der Server
fest, bis ein Admin der Organisation sie in der Benutzerverwaltung ändert (bei lokalen Konten)
oder der Gegenbefehl sie zurücknimmt:

```bash
./target/release/lifeline-hub --db-path /var/lib/lifeline/lifeline.db admin-rolle-entziehen anna
```

Danach entscheidet wieder der Hub über die Rolle. Den letzten aktiven Admin einer Organisation
lässt der Gegenbefehl stehen. Das Zugangsprotokoll hält beide mit „Befehl am Server“ fest
(ADR-0140). Der Gegenbefehl nimmt auch einem Admin vom Hub die Rolle, den eine Lieferung als
letzten Admin seiner Organisation stehen ließ (ADR-0137), sobald die Organisation einen anderen hat.

## Lokaler Betrieb (ELW / Mini-PC)

`--bind 0.0.0.0:8080` macht den Server im lokalen WLAN erreichbar. Eine Eingabe
für die Server-Adresse gibt es nicht: das Frontend ist in die Binary eingebettet
und spricht die API unter derselben Adresse an, unter der es geladen wurde. Die
Server-URL ist also die Adresse, die man auf dem Tablet oder Laptop im Browser
öffnet.

**Empfohlen ist `https://` mit einem festen Hostnamen**, etwa `https://elw.local:8443`,
gestartet mit `--bind 0.0.0.0:8443 --tls --tls-hostname elw.local` (`--tls` ändert den
Port nicht, der kommt allein aus `--bind`; Einzelheiten in [betrieb-tls.md](../betrieb-tls.md)).
Zwei Voraussetzungen bringt die Anwendung dabei nicht selbst mit:

- **Der Name muss auflösbar sein.** Die Binary löst keinen Hostnamen per mDNS auf; `elw.local`
  kommt vom Betriebssystem des ELW-Rechners (Bonjour, Avahi) oder aus dem lokalen DNS. Mit
  `--lan-entdeckung` kündigt sie sich zusätzlich als Dienst `_lifeline-hub._tcp` an, damit eine
  andere Instanz sie für eine Direktkopplung vor Ort findet (LLH-1497,
  [env-registry.md](env-registry.md)). Im Container geht das nur mit Host-Netz
  (`network_mode: host`), und ein Router oder WLAN, das UDP 5353 filtert, verhindert es; die
  Adresse von Hand geht immer.
- **Das Zertifikat muss auf jedem Gerät vertraut sein** (mkcert-Root-CA ausrollen oder ein
  eigenes Zertifikat der Organisation). Wer die Zertifikatswarnung nur wegklickt, bekommt
  dieselben Einschränkungen wie bei Klartext-HTTP.

Klartext-HTTP funktioniert zwar, egal ob über eine IP oder einen Hostnamen, dort fehlt dem
Browser aber der sichere Kontext:

- kein Service Worker, also kein Offline-Precache und keine Installation als PWA,
- keine Passkeys (WebAuthn verlangt zusätzlich einen Hostnamen statt einer IP, siehe
  [betrieb-webauthn.md](../betrieb-webauthn.md)).
- keine Eigenposition auf der Lagekarte: der Browser gibt den Gerätestandort nur im sicheren
  Kontext heraus, der Knopf steht dann gesperrt da und nennt den Grund.

Die Erfassung selbst bleibt dort bedienbar: Idempotenzschlüssel und Entwurfskennungen entstehen
über `neueClientId()` (`frontend/src/offline/clientId.ts`), das ohne `crypto.randomUUID`
auskommt, denn das fehlt ohne sicheren Kontext (LFH-762).

Die Adresse sollte außerdem **stabil** bleiben. Die Offline-Warteschlange, lokal gemerkte
Einstellungen (etwa die Bediendichte) und eine installierte PWA hängen an der Adresse, mit
der das Gerät die Seite geöffnet hat. Wer erst über die IP und später über den Hostnamen
arbeitet, hat zwei getrennte Stände, und was offline in der Warteschlange lag, erscheint
unter der neuen Adresse nicht.

Umgekehrt dürfen **mehrere ELW dieselbe Adresse** tragen (etwa jedes Fahrzeug `elw.local`): Der
Browser hält dann einen gemeinsamen Speicher, aber jeder Eintrag darin ist an die Instanz
gebunden, die ihn erzeugt hat (LLH-2205,
[ADR-0128](../architektur/entscheidungen/ADR-0128-browserspeicher-ist-an-die-instanz-gebunden.md)).
Vorgemerktes eines anderen ELW geht nicht an diesen, auch nicht bei gleicher Benutzer-ID; es
erscheint als „nicht zugeordnet“ und wird gesendet, sobald das Gerät wieder am richtigen ELW ist.

> **Hinweis:** Die Binary wird auf einem Entwickler-/Build-Rechner mit Node.js und
> Rust gebaut und dann als fertige Datei auf den ELW-Rechner kopiert. Auf dem
> ELW-Rechner selbst werden weder Node.js noch eine Internetverbindung benötigt.

### Datenträgerverschlüsselung ist Pflicht (LFH-1004)

Ein Mini-PC oder Notebook im ELW kann verloren gehen. Die Datenbank liegt im Klartext auf der
Platte, mit allen Einsatzdaten und den Anhängen als BLOBs. Der Rechner, auf dem der Server
läuft, **muss** deshalb einen verschlüsselten Datenträger haben:

- **Linux:** LUKS2 für das Datenverzeichnis (`--db-path`, Sicherungen, Karten, `matrix/`) **und** für den
  Swap. Mit TPM-Entsperrung (`systemd-cryptenroll --tpm2-device=auto`) startet der Rechner ohne
  Eingabe, eine ausgebaute Platte bleibt trotzdem unlesbar.
- **Windows:** BitLocker. Windows Home hat kein BitLocker, nur die „Geräteverschlüsselung“ auf
  passender Hardware. Ohne beides ist der Rechner für den Server nicht geeignet.
- **macOS:** FileVault.

Den Wiederherstellungsschlüssel verwahrt die Organisation getrennt vom Gerät, sonst ist mit
dem Schlüssel auch die Einsatzdokumentation verloren.

Die Anwendung verschlüsselt die Datenbank **nicht selbst** (kein SQLCipher). Gegen ein
verlorenes Gerät schützt das nicht mehr als die Datenträgerverschlüsselung mit TPM. Swap,
Logs und Temp-Dateien erreicht es nicht, und die eingebettete SQLite fiele auf den älteren
Stand von SQLCipher zurück. Bewertung und Messung stehen im Ticket. Neu bewertet wird, wenn
die Desktop-App eine eigene Datenbank bekommt, ein Betrieb ohne Datenträgerverschlüsselung
unvermeidbar wird oder der Server ohne Konsole am Gerät entsperrt werden muss.

#### Prüfung im Betrieb (LFH-1100)

Der Server prüft beim Start und danach stündlich, ob das Verzeichnis der Datenbank, das
Sicherungsverzeichnis (`--backup-verzeichnis`) und die Auslagerung auf einem verschlüsselten
Datenträger liegen. Jeder Ort ist danach **verschlüsselt**, **unverschlüsselt** oder
**unbekannt**. Ist einer unverschlüsselt oder unbekannt, steht eine Warnzeile im Log (beim
ersten Ergebnis und bei jeder Änderung) und über jeder Seite der Verwaltung eine Warnleiste mit
Ort und Pfad. Die Leiste sehen nur System-Admins. Der Server läuft bei jedem Ergebnis normal
weiter; er blockiert nichts.

| System | Geprüft wird | Ohne Adminrechte |
|---|---|---|
| Linux | Gerätekette des Mounts über `/proc/self/mountinfo` und `/sys/dev/block`: dm-crypt (`CRYPT-…`) direkt, unter LVM oder RAID; Swap aus `/proc/swaps` (zram zählt nicht) | ja |
| macOS | Startvolume über `fdesetup isactive`, andere Volumes über `diskutil info -plist`; Auslagerung über `sysctl vm.swapusage` | ja |
| Windows | BitLocker-Schutzstatus des Laufwerks über PowerShell (`System.Volume.BitLockerProtection`), Auslagerungsdateien aus `Win32_PageFileUsage` | ja |

**Unbekannt** heißt: Die Prüfung kann es nicht feststellen. Das gilt für ein Netzlaufwerk, ein
Container-Dateisystem (overlay), ZFS, fehlende Rechte oder eine Ausgabe, die sie nicht kennt.
Die Ausgaben unter macOS und Windows sind aus Beispielen abgeleitet. Was nicht passt, ergibt
„unbekannt“, nie „verschlüsselt“.

**Docker/Hetzner:** Ein Volume auf einem LUKS-Host erkennt die Prüfung oft auch im Container.
Eine Swap-Partition des Hosts (`/dev/dm-1`, `/dev/mapper/…`) findet sie über `/sys/class/block`,
auch wenn die Gerätedatei im Container fehlt; dafür muss sysfs im Container lesbar sein (bei
Docker und Podman Vorgabe). Eine Swap-**Datei** des Hosts sieht sie nicht, das Ergebnis ist dann
„unbekannt“. Liegt die Verschlüsselung beim Host, wird
`--datentraeger-verschluesselung-extern` (`LIFELINE_DATENTRAEGER_VERSCHLUESSELUNG_EXTERN=true`)
gesetzt. Dann warnt „unbekannt“ nicht mehr. Ein erkannter unverschlüsselter Datenträger warnt
weiter, die Zusicherung verdeckt keinen Befund.

**Virtuelle Maschine:** Eine VM auf einem verschlüsselten Host (Proxmox, Hyper-V, WSL2) sieht
ihre virtuelle Platte als nacktes Gerät (`/dev/vda`, `/dev/sda`) und meldet „unverschlüsselt“.
Der Schalter hilft dort bewusst nicht. Die Warnung verschwindet erst mit einer Verschlüsselung
in der VM selbst.

Unter Linux zählen nur Geräte, die mit Schlüssel arbeiten (LUKS, plain, BitLocker- und
TrueCrypt-Container über cryptsetup); dm-integrity und dm-verity ohne Verschlüsselung darüber
gelten als unverschlüsselt. Ein btrfs über mehrere Geräte ist nur verschlüsselt, wenn jedes
Gerät es ist. Hinter einem loop-Gerät liegt eine Datei, deren Datenträger die Prüfung nicht
verfolgt: „unbekannt“. Unter Windows ist ein Volume, das ohne eigenen Buchstaben in einen
Ordner eingehängt ist, „unbekannt“.

Für die Geräte im Einsatz (Laptop, Tablet, Handy, Desktop-App) gilt dasselbe, dazu
Bildschirmsperre und Abmelden an Gemeinschaftsgeräten, siehe [endgeraete.md](endgeraete.md).
Sicherungen, die das Gerät verlassen, gehören auf ein verschlüsseltes Medium
([backup-restore.md](backup-restore.md)).

### Datenträger: Mindest-Schreibrate (LFH-1052)

Einen festen Einsatzrechner gibt es nicht; die Anforderung gilt deshalb für jeden Rechner, der
den Server trägt. Der Datenträger mit dem Datenverzeichnis (`--db-path`) muss **dauerhaft mehr
als etwa 5,2 MB/s** schreiben. Die Schwärzung überschreibt Anhänge einzeln, jeder höchstens
26 MB groß; solange ein Anhang in unter 5 s auf der Platte steht, wartet kein anderer
Schreibender länger als `busy_timeout` und bekommt keinen Fehler. Jede SSD und jede SD-Karte
ab Klasse 10 schafft das, billige USB-2-Sticks oft nicht.

Wer einen Datenträger prüfen will, misst auf ihm direkt (Rust-Toolchain nötig, `TMPDIR` auf
denselben Datenträger wie die Datenbank):

```
mkdir -p /pfad/zum/datenverzeichnis/lfh-mess
TMPDIR=/pfad/zum/datenverzeichnis/lfh-mess LFH725_MB=50,200,500 \
  cargo test --release --lib secure_delete_messung -- --ignored --nocapture
```

`warten max` im Modus `ON-einzeln` muss unter 5 s liegen. Herleitung:
`openspec/changes/archive/2026-10-05-lfh-905-schwaerzung-schreibsperre-begrenzen/design.md`,
Abschnitt „Messung“.

### Datenträger: Mindestplatz für Uploads (LLH-2188)

Ein voller Datenträger stoppt jeden Schreiber, auch die Datenbank selbst. Deshalb nimmt der
Server einen Upload nur an, wenn danach im Datenverzeichnis (Verzeichnis von `--db-path`) noch
`--upload-mindestplatz-mib` frei bleibt, Vorgabe **1024 MiB**. Gerechnet wird mit der Größe aus
`Content-Length`, ohne Angabe mit der Body-Grenze der Upload-Routen. Darunter antwortet er mit
503 und nennt freien und nötigen Platz („Auf dem Server ist zu wenig Speicherplatz frei (…).
Bitte die Verwaltung informieren.“), bevor er ein Byte liest. Lässt sich der Platz nicht messen,
geht der Upload durch, und das Log sagt es.

- **Kleine SD-Karte oder Mini-PC:** Ist der Datenträger kleiner, als die Vorgabe vorsieht,
  bekommt nach dem Update jeder Upload 503. Dann den Wert senken (etwa `256`), aber nicht auf
  `0`: die Datenbank braucht für Sicherungen und Schwärzung selbst Luft.
- **Nach einem 503:** Platz schaffen (alte Einsätze nach der Aufbewahrung, alte Sicherungen,
  Logs) oder den Datenträger tauschen; der nächste Upload prüft neu.

Unabhängig davon bekommt die Einsatzverwaltung einmal den Hinweis „Viel Speicher belegt“, sobald
die Dateien eines Einsatzes (Anhänge, Kartenbilder, UHS-Pläne, Fremdebenen) die Grenze
`--einsatz-speicher-hinweis-mib` erreichen, Vorgabe **2048 MiB**. Der Hinweis sperrt nichts. Liegt
der Einsatz einen Tag später noch darüber, kommt er beim nächsten Upload wieder.

## Lagekarte / Basemap

Die Lagekarte (Modul „Lagekarte") rendert mit MapLibre GL und ist offline-fähig. Die
Kartenkonfiguration ist **DB-gestützt und zur Laufzeit über das Admin-UI verwaltbar**
(`/admin/karten`) — **keine ENV/CLI-Optionen mehr** (LFH-179). Die Registry **startet leer**;
die Karte läuft im **Blind-Modus**, bis ein Admin Quellen hinzufügt:

- **Online-Quellen** (Vektor-Style-JSON oder Raster-Tile-Template mit `{z}/{y}/{x}`): pro Quelle
  `name`, `url`, `typ` (`vektor`|`raster`) und eine **Pflicht-Attribution** (je View angezeigt).
  Ein kuratierter, schlüsselfreier **Vorschlagskatalog** (OpenFreeMap, basemap.de, TopPlusOpen)
  steht zum Hinzufügen bereit.
- **Server-Proxy + Tile-Cache** (LFH-182/190): Online-Quellen werden **standardmäßig** „über
  Server geproxt" (pro Quelle abschaltbar). `/api/map/config` gibt dann nur relative
  `/api/map/proxy/{id}/…`-URLs aus; der Server holt Style/Tiles/Sprite/Glyphs und reicht sie
  durch — **ein Key in der Upstream-URL bleibt server-seitig und erscheint nie im Browser** (für
  Nicht-Admins ist die URL in der Verwaltungsliste maskiert). Jeder Upstream-Abruf ist SSRF-geschützt
  (https-only, interne Ziele + DNS-Rebinding/IPv6-eingebettetes IPv4 blockiert, pinnender Resolver).
  - **Tile-Cache:** Binär-Assets (Tiles/Sprite/Glyphs) werden serverseitig zwischengespeichert
    (separate `tile-cache.db` im `karten_dir`, damit Tile-Writes nicht gegen operative Writes
    konkurrieren). Respektiert die Upstream-Header (`no-store`/`private` → nie cachen, `max-age`
    → TTL, `ETag` → bedingte Revalidierung); LRU-Eviction unter **256 MB** Cap; bei Upstream-Ausfall
    wird der (Stale-)Cache weiter serviert (Resilienz). Damit trifft eine im Einsatz geteilte
    Kachel den Anbieter **nur einmal**. Style/TileJSON werden nicht gecacht (selten, key-frei
    umgeschrieben).
  - **ToS-Pflicht:** Proxy/Cache **nur** aktivieren, wenn der Anbieter Proxying/Caching erlaubt.
    OpenFreeMap und basemap.de/BKG (eingebauter Katalog) sind erlaubt; **OSM-Standard-Tiles**
    (`tile.openstreetmap.org`) **verbieten** es → dort Proxy pro Quelle abschalten.
  - **v1-Grenzen:** unterstützte Platzhalter `{z}/{x}/{y}/{-y}`, `{fontstack}/{range}` (andere
    werden beim Speichern abgelehnt); kein Single-Flight (parallele Erst-Misses derselben Kachel
    erzeugen je einen Upstream-Fetch, konvergieren danach).
- **Offline-Karte (Shortbread/MBTiles)** (LFH-195): eine **lokale MBTiles-Datei** (= SQLite)
  im **Shortbread-Schema** wird als Offline-Karte registriert/aktiviert; der Server liest die
  Kacheln selbst aus der SQLite-DB und liefert sie unter `/api/map/offline/tiles/{z}/{x}/{y}`
  aus (XYZ, TMS-Y-Flip, `Content-Encoding: gzip`). **Glyphs (OFL) und Sprite (CC0)** sind ins
  Binary eingebettet und werden lokal unter `/api/map/offline/{fonts,sprites}/…` serviert →
  **Beschriftung offline verfügbar**, kein Fremd-Abruf. Ideal für den ELW ohne Netz. Das
  Datenverzeichnis leitet sich aus dem DB-Pfad ab (`<Verzeichnis von --db-path>/karten`) und
  wird beim Start angelegt.
  - **Erzeugen des MBTiles** (bau-zeitig, nicht in der App): das Repo-Projekt `karten-build/`
    (Docker + **Planetiler-Shortbread**) baut ein Regions-Bundle, Default **Deutschland z0–14**
    (`make -C karten-build tiles AREA=germany`, ~einige GB). Der `karten-service` des Projekts
    baut die Regionen quartalsweise und veröffentlicht sie mit Größe und SHA256 im Manifest
    `https://karten.rubeen.dev/offline-katalog-manifest.json`; das ist der einkompilierte
    Vorgabe-Katalog (`OFFLINE_KATALOG_MANIFEST_URL`, LLH-1546). Eine frische Installation zeigt
    ohne weiteren Schalter die dort gebauten Regionen. Ein eigener karten-service wird mit
    `--offline-katalog-manifest-url` eingetragen, sein öffentlicher Schlüssel mit
    `--offline-katalog-schluessel` (signiertes Manifest, LLH-2203, ADR-0194). **Kein Laufzeit-Docker / kein externer
    Tile-Service** — die App serviert die MBTiles selbst (LFH-178-Eckpunkt „alles in-App").
  - **Laden/Aktualisieren über die Admin-UI:** der Offline-Karten-Manager lädt das Bundle per
    verifiziertem Download (SHA256-Pin, SSRF-Guard) und aktiviert es; „Aktualisieren" = neue
    Version laden + aktivieren + alte entfernen (One-Click-Update).

**Laufzeit-Bevorzugung im Frontend:** online (falls erreichbar) → Offline (Shortbread/MBTiles) →
**Blind-Modus** (neutrales Raster). Im Blind-Modus funktionieren Marker und das Verorten
weiterhin — nur der Kartenhintergrund fehlt. Ein Umschalter in der Sidebar erlaubt
die manuelle Wahl; im Modus **Online** erscheint zusätzlich ein **Sub-Switcher**, mit dem
zwischen den konfigurierten Online-Views umgeschaltet wird (Stil + Pflicht-Attribution
wechseln dynamisch). Ohne aktive Offline-Karte liefert `/api/map/offline/tiles/{z}/{x}/{y}`
`204 No Content` und das Frontend nutzt automatisch Online bzw. Blind.

**Schema-Hinweis (Offline-Vektor-Style):** Der Offline-Style
(`frontend/src/pages/lagekarte/basemapStil.ts`) nimmt das **Shortbread-Schema** an und rendert
**mit Beschriftung** (`name_de`-Label-Layer über die lokal eingebetteten Glyphs/Sprite). Die
exakte visuelle Stil-Feinjustage (colorful/graybeard/„amtlich"-getunt) ist eine spätere
Entscheidung an Live-Demos. Der frühere Protomaps-PMTiles-Pfad (Online-Protomaps + statischer
`/api/karte/tiles.pmtiles`-Serve) ist entfernt (LFH-196).
