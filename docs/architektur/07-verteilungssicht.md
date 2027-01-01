# 7. Verteilungssicht

Stand: 02.12.2026 (TestFlight bekommt jeden freigegebenen Tag, Helfer-App nach jeder Freigabe, LLH-2272; iOS-App-Daten und Push-Schlüssel nur auf dem Gerät, nicht in der Gerätesicherung, HUEL-07; Signier- und Release-Geheimnisse nur in Environments, Tag-Herkunft vor dem Signieren, ADR-0132; Pflichtnummern von der Prüf-App, ADR-0131; Herkunftsnachweis der Server-Dateien und Abbilder, Abbilder per Digest im Deployment, unveränderliche Releases, ADR-0133; Schlüsselspeicher des Matrix-Ausgangs unter `matrix/`, LLH-2094; Helfer-App über TestFlight und als APK, ADR-0101; Push-Relais hinter Cloudflare mit Proxy-Liste, LLH-2080; Push-Relais für iOS, LLH-1981; Schlüsselwechsel des Geheimnisspeichers, LLH-2025; Testjobs auf Kanal-Branches laufen zu Ende, ADR-0091; Android-App als APK, LLH-1989; CI nur auf GitHub, ADR-0078; Geheimnisspeicher und Abrufe der Adapter, LLH-2017; iOS-App über TestFlight, LLH-1978; ein Workflow je Ereignis, Ruleset-Prüfung, kein „Baut mit Ziel-Branch“; LLH-1896/1895/1899).

Lifeline Hub läuft als **ein Serverprozess** (`lifeline-hub`) mit eingebettetem Frontend und
SQLite. Die Endgeräte greifen über Browser, installierte PWA, Desktop-App, iOS-App oder Android-App darauf zu. Einen
festen Einsatzrechner gibt es nicht ([`docs/betrieb/packaging.md`](../betrieb/packaging.md),
„Datenträger: Mindest-Schreibrate“). Den Server trägt ein Mini-PC oder Notebook im
Einsatzleitwagen genauso wie ein Container beim Hoster. Gebaut werden vier Server-Plattformen
und zwei Container-Architekturen (7.2).

## 7.1 Überblick

```mermaid
flowchart LR
  subgraph EG["Endgeräte (beliebig viele)"]
    BR["Browser / PWA<br/>frontend + Service Worker<br/>IndexedDB"]
    DT["Desktop-App src-tauri<br/>(Webview, macOS/Windows)"]
    IOS["iOS-App ios<br/>(WKWebView, iPhone/iPad)"]
    AND["Android-App android<br/>(WebView, Handy/Tablet)"]
    GK["Gekoppeltes Gerät<br/>(Browser, Funktionsansicht)"]
  end
  subgraph SR["Server-Rechner (Mini-PC, Notebook, VM oder Container)"]
    RP["Reverse-Proxy (optional,<br/>TLS, X-Forwarded-Proto)"]
    LH["lifeline-hub<br/>(Binary oder Abbild)"]
    DATA[("Datenverzeichnis<br/>lifeline.db, karten/, matrix/,<br/>TLS-Zertifikat")]
    BK[("--backup-verzeichnis")]
    CL["clamd (optional)"]
  end
  subgraph EXT["Außen (nur mit Internet)"]
    IDP["OIDC-Anbieter"]
    PUSH["Push-Dienste der Browser"]
    TILE["Online-Kartenanbieter"]
    GEO["Geofabrik (KRITIS-Extrakt)"]
    OS[("Objektspeicher S3/R2<br/>MBTiles + Manifest")]
    KS["karten-service<br/>+ karten-build (Docker)"]
    GH["GitHub Releases + GHCR"]
    TF["App Store Connect<br/>+ TestFlight"]
    RL["push-relais (Docker)<br/>betreibt das Projekt"]
    APNS["APNs (Apple)"]
  end
  BR -->|"HTTPS (SSE, REST)"| RP
  DT -->|HTTPS| RP
  IOS -->|"HTTPS, GET /api/shell"| RP
  AND -->|"HTTPS, GET /api/shell"| RP
  GK -->|HTTPS| RP
  RP --> LH
  BR -.->|"direkt ohne Proxy"| LH
  LH --> DATA
  LH --> BK
  LH -.-> CL
  LH -.-> IDP
  LH -.-> PUSH
  LH -.-> TILE
  LH -.-> GEO
  LH -.->|"Download (Range, SHA256)"| OS
  LH -.->|"POST /builds (Token)"| KS
  KS --> OS
  DT -.->|"Update latest.json"| GH
  TF -.->|"Build installieren"| IOS
  LH -.->|"iOS-Push (--ios-push)"| RL
  RL -.->|"HTTP/2"| APNS
  APNS -.->|Push| IOS
  AND -.->|"Update android.json + APK"| GH
```

Gestrichelte Pfeile sind optional oder brauchen Internet. Ohne Internet läuft der Server weiter:
Offline-Karten liegen in `karten/`, der Rest scheitert still oder ist abgeschaltet (6.7).

## 7.2 Auslieferungsformen

| Form | Inhalt | Beleg |
| --- | --- | --- |
| Server-Binary | eine Datei mit API, eingebettetem `frontend/dist`, SQLite und OpenSSL statisch; Ziele `x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`, `aarch64-apple-darwin`, `x86_64-pc-windows-gnu` | `src/static_files.rs` (`#[folder = "frontend/dist"]`), Matrix in `.github/workflows/artefakte.yml`, [`packaging.md`](../betrieb/packaging.md) |
| Container-Abbild `ghcr.io/rubenvitt/lifeline-hub` | dieselbe Linux-Binary auf `distroless/cc-debian13:nonroot`, `linux/amd64` und `linux/arm64`, kein Build im Abbild | `Dockerfile`, Job `docker` in `artefakte.yml` |
| PWA im Browser | dasselbe Frontend, vom Server ausgeliefert; installierbar und offline nur im sicheren Kontext | `frontend/vite.config.ts` (`VitePWA`), [`packaging.md`](../betrieb/packaging.md), „Lokaler Betrieb“ |
| Desktop-App | Tauri-Hülle ohne Anwendungslogik, lädt die https-Adresse des Servers; macOS ab 14 arm64 (`.dmg`, signiert und notarisiert), Windows 10/11 x64 (`-setup.exe`, nicht signiert); Linux wird nur übersetzt | `src-tauri/tauri.conf.json`, `.github/workflows/desktop.yml`, [`desktop-app.md`](../betrieb/desktop-app.md) |
| iOS-App | Swift-App (SwiftUI und WKWebView) ohne Anwendungslogik, lädt die Oberfläche des gewählten Servers; iPhone und iPad ab iOS 17.4, Bundle-ID `dev.rubeen.lifeline.ios`; nur über TestFlight, jeder freigegebene Tag der Kanäle `alpha`, `beta` und `main`, Alpha nur an die Gruppe „Intern“ ([ADR-0080](entscheidungen/ADR-0080-jeder-freigegebene-tag-geht-zu-testflight-und-alpha-nur-an-die-interne-gruppe.md)), nicht im App Store | `ios/project.yml`, `.github/workflows/ios.yml`, `scripts/ios/testflight.sh`, [`ios-app.md`](../betrieb/ios-app.md) |
| Android-App | Kotlin-App (Jetpack Compose und Android-WebView) ohne Anwendungslogik, lädt die Oberfläche des gewählten Servers; Handys und Tablets ab Android 10 (`minSdk` 29), Paket `dev.rubeen.lifeline.android`; nur als signierte APK an den GitHub-Releases jedes Kanals, nicht über Google Play; eigener Updater liest `android.json` seines Kanals | `android/app/build.gradle.kts`, `.github/workflows/android.yml`, `scripts/android/release-apk.sh`, `scripts/release/android-kanal.mjs`, [`android-app.md`](../betrieb/android-app.md) |
| Helfer-App (iOS, Android) | Eigene native Apps `dev.rubeen.lifeline.helfer` (iOS Erweiterung `….helfer.aktivitaet`), je mit eigenem Kern; iOS über TestFlight (Gruppe „Intern“ automatisch für alle Stände, Gruppe „Extern“ mit öffentlichem Link nur für Beta und stabil über den Job `verteilen` und `scripts/ios/testflight-verteilen.mjs --app helfer`), hochgeladen von `ios-helfer.yml` nach der Freigabe jedes Tags (angestoßen vom Job `helfer` in `artefakte.yml`), an PRs mit dem Label `testflight-helfer` oder per Handstart, Version aus `scripts/ios/helfer-version.sh`; Android als APK mit demselben Signierschlüssel wie die Android-Hülle (ADR-0101), gebaut von `android-helfer.yml` nach der Freigabe jedes Tags (Job `helfer` in `artefakte.yml`), an PRs mit dem Label `apk-helfer` (Testpaket) oder per Handstart am Tag; dann am Release und in den Kanälen `android-helfer-alpha|beta|stabil` (`helfer.json`, feste `lifeline-helfer.apk`) mit Selbst-Updater aus dem gemeinsamen Modul `android/aktualisierung` (LLH-2373, ADR-0150); stabile iPhone-Stände zusätzlich „nicht gelistet“ im App Store: Job `store` in `ios-helfer.yml` bereitet die Version vor (`scripts/ios/appstore-vorbereiten.mjs`, Texte `ios/Helfer/Store/`), eingereicht wird von Hand (LLH-2384, ADR-0154) | `ios/Helfer/AGENTS.md`, `android/helfer/AGENTS.md`, `.github/workflows/ios-helfer.yml`, `.github/workflows/android-helfer.yml`, `scripts/ios/testflight.sh`, `scripts/ios/testflight-verteilen.mjs`, `scripts/ios/appstore-vorbereiten.mjs`, `scripts/release/android-kanal.mjs` |
| `karten-service` | Region-Build-Dienst; Linux-Binary und Abbild `ghcr.io/rubenvitt/lifeline-hub-karten-service` auf `debian:13-slim` mit `make`, `sqlite3` und Docker-CLI | `karten-service/Dockerfile`, Job `docker-karten` in `artefakte.yml`, [Runbook](../ops/lfh-204-karten-service-ops-runbook.md) |
| `push-relais` | Relais für iOS-Push, betrieben vom Projekt (`https://push.rubeen.dev`); ein Lifeline-Server braucht es nicht selbst; Linux-Binary und Abbild `ghcr.io/rubenvitt/lifeline-hub-push-relais` auf `distroless/cc-debian13:nonroot`, `linux/amd64` und `linux/arm64` | `push-relais/Dockerfile`, Job `docker-relais` in `artefakte.yml`, [`push-relais.md`](../betrieb/push-relais.md) |
| `website` | statische Astro-Seite auf Cloudflare Pages, Produktions-Branch `alpha`, nicht im Binary | [`website/AGENTS.md`](../../website/AGENTS.md) |

`compose.yml` und `garage.toml` sind **reine Entwicklungsinfrastruktur**: ein lokaler
S3-kompatibler Objektspeicher (Garage) für den `karten-service`. Der Server selbst braucht
kein Docker (Kopf von `compose.yml`).

## 7.3 Prozesse und Ports

| Prozess | Port (Vorgabe) | Beleg |
| --- | --- | --- |
| `lifeline-hub` | `127.0.0.1:8080` (`--bind`, `LIFELINE_BIND`); im Abbild `0.0.0.0:8080`. `--tls` ändert den Port nicht | `crates/lifeline-fachmodule/src/config.rs`, `Dockerfile`, [`betrieb-tls.md`](../betrieb-tls.md) |
| `lifeline-hub` Health | `GET /api/health`: 200 mit Version, 503 ohne Datenbank | `src/routes/health.rs` |
| `karten-service` | `0.0.0.0:8088` (`KS_BIND`), `GET /healthz`, Bearer-Token `KS_TOKEN` | `karten-service/src/config.rs`, `karten-service/src/api.rs` |
| `push-relais` | `0.0.0.0:8089` (`PUSH_RELAIS_BIND`), `GET /v1/status`; spricht selbst kein TLS, läuft hinter einem Proxy (`PUSH_RELAIS_TRUSTED_PROXIES`, ein CDN davor in `PUSH_RELAIS_CDN_PROXIES`; für genau einen Proxy ohne CDN `PUSH_RELAIS_HINTER_PROXY`) | `push-relais/src/config.rs`, `push-relais/Dockerfile`, [`push-relais.md`](../betrieb/push-relais.md) |
| Garage (nur Dev) | `3900` S3-API, `3902` unsignierter Lesepfad | `compose.yml` |

Der Server begrenzt sich selbst: höchstens 1024 Verbindungen, Kopflesefrist 15 s, HTTP/1-Köpfe
bis 32 KiB (`crates/lifeline-einsatz/src/verbindung.rs`). Per mDNS kündigt er sich nur mit `--lan-entdeckung`
an, zusammen mit `--tls` und nicht auf einem Loopback-Bind, als `_lifeline-hub._tcp` über
UDP 5353 (`crates/lifeline-fuehrung/src/instanz/entdeckung.rs`, LLH-1497); sonst kommt der Hostname vom Betriebssystem
oder vom lokalen DNS ([`packaging.md`](../betrieb/packaging.md), „Lokaler Betrieb“). Beim Herunterfahren bekommen offene Verbindungen 10 s, eine laufende Sicherung bis
45 s und das Schließen des Pools bis 10 s (`src/main.rs`).

## 7.4 Speicherorte

| Ort | Inhalt | Beleg |
| --- | --- | --- |
| `--db-path` (Vorgabe `lifeline.db`, Abbild `/data/lifeline.db`) | Datenbank im WAL-Modus; Anhänge als BLOB in der Tabelle `anhang`, Schlüssel des Web Push, Zugang zum Push-Relais (`ios_push_relais`) | `crates/lifeline-fachmodule/src/config.rs`, `migrations/0052_anhang.sql`, `crates/lifeline-einsatz/src/web_push/mod.rs` |
| `<Verzeichnis von --db-path>/karten` | Offline-Karten (MBTiles), `tile-cache.db`, Welt-Übersicht, `kritis/` | `default_karten_dir` in `crates/lifeline-fachmodule/src/config.rs`, `crates/lifeline-fachmodule/src/karte/tile_cache.rs`, `crates/lifeline-fachmodule/src/karte/kritis/scheduler.rs` |
| `<Verzeichnis von --db-path>/matrix` | je Matrix-Anbindung ein Unterverzeichnis `<adapter_id>/`: SQLite-Speicher des SDK (Krypto-, Zustands- und Ereignis-Speicher, Werte verschlüsselt mit der Passphrase der Anbindung aus dem Geheimnisspeicher) und `geraet.json` (Nutzer und Gerät des Tokens). **Nicht in der Sicherung**; nach Restore oder Umzug braucht der Bot ein neues Access-Token (LLH-2094) | `default_matrix_dir` in `crates/lifeline-fachmodule/src/config.rs`, `crates/lifeline-fachmodule/src/adapter/matrix.rs`, [ADR-0107](entscheidungen/ADR-0107-matrix-ist-ein-kanal-des-ausgangskorbs-verschluesselt-mit-einem-speicher-je-anbindung.md), [`backup-restore.md`](../betrieb/backup-restore.md) |
| neben der Datenbank | `lifeline-tls-cert.pem`/`lifeline-tls-key.pem` (Zertifikat-Cache), `lifeline-download-…` (Kopie für den Sicherungs-Download) | `crates/lifeline-fuehrung/src/tls/mod.rs`, `crates/lifeline-einsatz/src/backup/mod.rs` |
| `--backup-verzeichnis` | automatische Sicherungen, Vorgabe alle 360 min, 7 behalten, mit `--backup-empfaenger` per age verschlüsselt | `crates/lifeline-fachmodule/src/config.rs`, [`backup-restore.md`](../betrieb/backup-restore.md) |
| `LIFELINE_GEHEIMNIS_SCHLUESSEL` oder `…_DATEI` (Umgebung, Flag oder eine Datei, deren Pfad die Umgebung nennt; nie Datenbank oder Sicherung) | privater age-Schlüssel des Geheimnisspeichers der Adapter; in der Datenbank liegen nur Chiffrate mit seinem Fingerabdruck (`adapter_geheimnis`). Getrennt sichern: ohne ihn sind die Geheimnisse nach einer Wiederherstellung neu zu setzen. Für einen Wechsel zusätzlich `…_ALT` (oder `…_ALT_DATEI`) für einen Neustart; der Start schlüsselt um (LLH-2025) | `crates/lifeline-fachmodule/src/config.rs`, `crates/lifeline-fachmodule/src/adapter/geheimnis.rs`, [ADR-0077](entscheidungen/ADR-0077-geheimnisse-der-adapter-liegen-nur-verschluesselt-und-adapter-rufen-nur-ueber-den-rahmen-ab.md), [`backup-restore.md`](../betrieb/backup-restore.md) |
| Endgerät, Browserprofil oder Webview | IndexedDB `lifeline-lagebild`, `lifeline-offline`, `lifeline-ortcache`, ETB-Entwürfe; Liste aller Orte in `GERAETESPEICHER` | `frontend/src/offline/geraetRaeumung.ts`, [`endgeraete.md`](../betrieb/endgeraete.md) |
| Desktop-App | `verbindung.json` (Server, `bekannt`), `kanal.json` (Update-Kanal) im App-Konfigurationsverzeichnis (`app_config_dir`, Kennung `dev.rubeen.lifeline.desktop`) | `src-tauri/src/verbindung.rs`, `src-tauri/src/kanal.rs`, [`desktop-app.md`](../betrieb/desktop-app.md) |
| iOS-App | Serverliste `server.json` und Push-Kennungen je Server `push.json` in Application Support (Verzeichnis `Lifeline/`, nicht in der Gerätesicherung, HUEL-07), Schalter „Haptik“ in `UserDefaults`, Zahl der Server in den `UserDefaults` der App Group; Schlüssel des iOS-Push im gemeinsamen Schlüsselbund von App und Extension, nur auf diesem Gerät (`…ThisDeviceOnly`); je Server ein eigener `WKWebsiteDataStore` mit der UUID des Eintrags (Cookies, IndexedDB, Cache) | `ios/LifelineKern/Sources/LifelineKern/Huellenhilfen.swift` (`Serverablage`), `ios/LifelineKern/Sources/LifelineKern/PushAnmeldungen.swift` (`Pushablage`), `ios/App/Datenverzeichnis.swift`, `ios/Gemeinsam/Schluesselbund.swift`, `ios/App/Webview.swift` (`Webviewfabrik`), [`ios-app.md`](../betrieb/ios-app.md) |
| Android-App | Serverliste `filesDir/lifeline/server.json`; Schalter „Haptik“, Update-Kanal und Stand des Updaters in `SharedPreferences("lifeline")`; geladenes Update unter `noBackupFilesDir/update/`, Downloads zum Teilen höchstens 24 h unter `cacheDir/downloads/`; je Server ein eigenes WebView-Profil mit der UUID des Eintrags (Cookies, IndexedDB, Service Worker, Cache); keine Cloud-Sicherung (`allowBackup="false"`) | `android/app/src/main/kotlin/dev/rubeen/lifeline/android/MainActivity.kt`, `android/kern/src/main/kotlin/dev/rubeen/lifeline/kern/Serverablage.kt`, `android/app/src/main/kotlin/dev/rubeen/lifeline/android/web/WebviewFabrik.kt`, `android/app/src/main/AndroidManifest.xml`, [`android-app.md`](../betrieb/android-app.md) |
| `push-relais` | Volume `/data` mit `push-relais.sqlite` (Server, Hash des Geheimnisses, Sperre; keine Tokens), `.p8` nur lesbar eingehängt unter `/geheimnisse/AuthKey.p8` | `push-relais/Dockerfile`, `push-relais/src/speicher.rs`, [`push-relais.md`](../betrieb/push-relais.md) |
| `karten-service` | Volume `/opt/karten-build/out` (Quelldaten, Warteschlange `auftraege.json`), Ergebnis im Objektspeicher | `karten-service/Dockerfile`, `karten-service/src/queue_file.rs`, `karten-service/src/storage/s3.rs` |

Das Abbild legt Datenbank, `karten/` und `matrix/` auf **ein** Volume `/data`, weil Karten- und
Matrix-Pfad aus dem Datenbankpfad folgen (`Dockerfile`, `crates/lifeline-fachmodule/src/config.rs`). Datenbank, Sicherungen und Swap gehören auf einen
verschlüsselten Datenträger; die Anwendung verschlüsselt nicht selbst und prüft das stündlich
([`packaging.md`](../betrieb/packaging.md), „Datenträgerverschlüsselung ist Pflicht“).

## 7.5 TLS

| Betriebsart | Verhalten | Beleg |
| --- | --- | --- |
| eigenes TLS (`--tls`) | Zertifikat in der Reihenfolge eigenes Paar, Cache neben der DB, `mkcert`, selbst signiert (`rcgen`); `--bind` muss IP:Port sein; HTTP/2 per ALPN | `crates/lifeline-fuehrung/src/tls/mod.rs`, `src/main.rs`, [`betrieb-tls.md`](../betrieb-tls.md) |
| hinter einem Reverse-Proxy | `X-Forwarded-Proto: https` setzt `Secure` je Anfrage; `--trusted-proxies` legt fest, wem `X-Forwarded-For` geglaubt wird, `--cdn-proxies` die Bereiche eines CDN davor, von denen einer einmal übersprungen wird (LLH-2080) | `SichererTransport` (`crates/lifeline-einsatz/src/auth/session.rs`), `extract::init_vertraute_proxys`, `extract::init_cdn_proxys` (`src/main.rs`) |
| Einwurf (`/api/v1/intake/`) | nur über TLS: `--tls`, oder `X-Forwarded-Proto: https` von einer Gegenstelle aus `--trusted-proxies`; sonst `403 tls_required`. `--einwurf-allow-http` hebt das für ein Netz auf, das selbst verschlüsselt | `is_tls_nachgewiesen` (`crates/lifeline-kern/src/extract.rs`), `check_einwurf` (`crates/lifeline-fachmodule/src/public_api/einwurf/routen.rs`), `RouterOptionen` (`src/app.rs`), [`betrieb-tls.md`](../betrieb-tls.md) |
| Klartext-HTTP | funktioniert, aber ohne Service Worker, PWA, Passkey, Eigenposition und Einwurf | [`packaging.md`](../betrieb/packaging.md), „Lokaler Betrieb“ |

Die Desktop-App nimmt nur `https` mit Hostnamen an ([`desktop-app.md`](../betrieb/desktop-app.md),
„Erster Start“), iOS- und Android-App ebenso (gemeinsame Fälle `src-tauri/faelle/`). Sie prüfen
Zertifikate wie das System ohne Ausnahme: ein Server im Einsatz-LAN braucht ein Zertifikat aus
mkcert oder einer eigenen CA, deren Profil (iOS) bzw. CA-Zertifikat (Android, Nutzer-CAs laut
`android/app/src/main/res/xml/network_security_config.xml`) auf dem Gerät installiert ist; das
selbst signierte Rückfall-Zertifikat aus `crates/lifeline-fuehrung/src/tls/mod.rs` reicht dafür nicht
([`ios-app.md`](../betrieb/ios-app.md), „CA-Profil für das Einsatz-LAN“;
[`android-app.md`](../betrieb/android-app.md), „CA-Zertifikat für das Einsatz-LAN“). Ohne HTTP/2 teilen sich alle Tabs eines Profils etwa sechs Verbindungen je Origin; jede offene
SSE-Verbindung belegt eine davon ([`betrieb-tls.md`](../betrieb-tls.md), LFH-264).

## 7.6 Konfiguration

Der Server liest seine Konfiguration nur in `crates/lifeline-fachmodule/src/config.rs` aus Flags oder `LIFELINE_*`. Die
vollständige Liste gibt `lifeline-hub --help` aus. Welche Schalter eine Vertrauensgrenze
verschieben, steht in [`docs/betrieb/env-registry.md`](../betrieb/env-registry.md). Den
`karten-service` konfigurieren `KS_*` und `AWS_*` (`karten-service/src/config.rs`,
[Runbook](../ops/lfh-204-karten-service-ops-runbook.md)). Die Kartenquellen stehen nicht in der
Umgebung, sondern in der Datenbank und werden unter `/admin/karten` gepflegt
([`packaging.md`](../betrieb/packaging.md), „Lagekarte / Basemap“).

Diese ausgehenden Verbindungen hängen an Schaltern (Vorgaben aus `crates/lifeline-fachmodule/src/config.rs`):

| Ziel | Schalter, Vorgabe |
| --- | --- |
| Geofabrik-Extrakt für KRITIS (rund 4–5 GB je neuem Stand) | `--kritis-extrakt` aus; eingeschaltet alle 168 h |
| Katalog und neue Stände der Offline-Karten | `--karten-auto-aktualisierung` an, alle 6 h |
| `karten-service` | `--karten-service-url` und `--karten-service-token`, beide nötig |
| Geocoder (Ortssuche, Ort-Vorschau) | „Geocoder-URL“ je Organisation (Verwaltung → Anzeige), ohne Eintrag `https://nominatim.openstreetmap.org`; für die Beta betreibt das Projekt `https://geocoder.rubeen.dev` ([`geocoder.md`](../betrieb/geocoder.md)), nicht einkompiliert; höchstens ein Abruf je Sekunde |
| clamd | `--clamav-addr`, ohne Angabe ungescannt; nicht erreichbar → 503 außer `--clamav-fail-open` |
| Push-Dienste der Browser | `--web-push` aus |
| Push-Relais für iOS | `--ios-push` aus; Adresse `--ios-push-relais`, Vorgabe `https://push.rubeen.dev`, nur `https`; Kontakt erst beim ersten Versand |
| OIDC-Anbieter | alle vier `--oidc-*` gesetzt |
| Webhook-Empfänger der Anbindungen | je eingerichtetem Webhook; nur `https`, ohne Weiterleitung, LAN nur mit Ausnahme (ADR-0046) |
| Quellen der Adapter (Divera, HiOrg …) | je angelegtem Adapter im Intervall, Vorgabe der Art; nur `https`, ohne Weiterleitung, LAN nur mit Ausnahme (ADR-0077). Ohne Adapter kein Abruf |

## 7.7 Release-Kette und Kanäle

```mermaid
flowchart LR
  PR["PR auf alpha"] -->|jeder Push| CIPR["pr.yml<br/>Schnellprüfungen"]
  PR -->|Merge| CI["ci.yml auf alpha, beta, main<br/>Schnellprüfungen und Suiten,<br/>laufende Tests enden, ein Push wartet"]
  PR -->|Merge| KAN["nach-dem-merge.yml: migrationen-kanal.yml,<br/>ruleset.yml (nur alpha), stau-waechter.yml"]
  CIPR -->|"Label voll: ruft auf"| SU["suiten.yml<br/>Rust, Frontend, Bericht"]
  CI -->|ruft auf| SU
  SU -->|ruft auf| E2E["e2e.yml<br/>e2e-Binary, e2e 1/4 bis 4/4"]
  CI -->|"Tests grün,<br/>nicht abgebrochen"| REL["release.yml<br/>Ruhefenster, semantic-release"]
  REL --> TAG["Tag, Versions-Commit,<br/>Release als Entwurf"]
  TAG --> ART["artefakte.yml"]
  ART --> B["bauen: 4 Binaries,<br/>karten-service, push-relais, SBOM"]
  ART --> D["docker, docker-karten,<br/>docker-relais (GHCR)"]
  ART --> DS["desktop (nur stabil)"]
  NZ["kanal-nachziehen.yml<br/>Alpha-Tag nach beta"] -->|Push auf beta| CI
  B --> F["freigeben"]
  D --> F
  DS --> F
  F --> PUB["Release veröffentlicht,<br/>latest, alpha oder beta am Abbild"]
  F -->|alpha| DEP["deployment.yml<br/>→ Pull-Agent am Server"]
  F -->|alpha, beta| DA["desktop-alpha<br/>→ desktop-kanal"]
  F -->|"alpha, beta, stabil"| IOSJ["ios → ios.yml<br/>→ TestFlight"]
  F -->|"alpha, beta, stabil"| HJ["helfer → ios-helfer.yml,<br/>android-helfer.yml"]
  F -->|"alpha, beta, stabil"| ANDJ["android → android.yml<br/>→ APK, android-alpha/-beta/-stabil"]
```

Jeder Workflow hört entweder auf einen PR oder auf einen Push, damit ein PR keine Jobs der
Kanal-Branches als übersprungene Einträge trägt. Im PR prüft `pr.yml` jeden Push mit den
Schnellprüfungen. Pflicht sind daneben nur `Migrationsnummern` und `ADR-Nummern`, Check-Runs
der Prüf-App aus `pflichtnummern.yml` (`pull_request_target` mit Code vom Ziel-Branch, Schlüssel
im Environment `pruefung`; bis zur Umstellung noch Status aus `migrationen.yml`,
[ADR-0131](entscheidungen/ADR-0131-die-pflichtnummern-setzt-nur-die-pruef-app-aus-einem-lauf-mit-code-vom-ziel-branch.md),
[`docs/betrieb/pruef-app.md`](../betrieb/pruef-app.md)); die Liste steht in
`scripts/ruleset-pruefen.sh`, und
`ruleset.yml` prüft das Ruleset von `alpha` dagegen. Rust-, Frontend- und e2e-Suite
(`suiten.yml`) fährt ein PR nur mit dem Label `voll`, ohne Pflicht. Auf `alpha`, `beta` und
`main` läuft `ci.yml` bei jedem Push voll; gestartete Testjobs laufen zu Ende, je Job wartet
höchstens ein Lauf, und ein laufender Release bricht nie ab (`concurrency` der Jobs in
`suiten.yml` und `ci.yml`,
[ADR-0048](entscheidungen/ADR-0048-ein-workflow-je-ereignis-ein-pr-prueft-leicht-und-das-ruleset-wird-geprueft.md),
[ADR-0091](entscheidungen/ADR-0091-testjobs-auf-kanal-branches-laufen-zu-ende.md)).
Nach dem Push bewertet `migrationen-kanal.yml` die Nummern der offenen PRs neu; einen Kompilierlauf
je offenem PR gibt es nicht mehr
([ADR-0049](entscheidungen/ADR-0049-kein-pflicht-check-baut-mit-ziel-branch-bei-rotem-alpha-ist-genau-ein-pr-zustaendig.md)).
Brüche, die erst der Build oder ein Test zeigt, fallen so auf `alpha` auf (11.2, R41).

| Kanal | Branch | Version | Desktop-Update liest |
| --- | --- | --- | --- |
| Vorabversion | `alpha` (Default-Branch, jeder Merge) | `X.Y.Z-alpha.N` | Release `desktop-alpha`, `latest.json` |
| Beta | `beta`, nur durch den Workflow „Beta nachziehen“ mit einem Alpha-Tag | `X.Y.Z-beta.N` | Release `desktop-beta`, `latest.json` |
| Stabil | `main`, nur durch Merge `alpha → main` | `X.Y.Z` | `releases/latest/download/latest.json` |

- Kanäle und Versionsquelle: `release.config.mjs`. `prepareCmd` setzt die Version in
  `Cargo.toml` und `frontend/package.json`; Server und Hülle erben sie aus `[workspace.package]`.
  `release.yml` läuft nur nach grünem und nicht abgebrochenem Gate bei einem Push (`ci.yml`,
  Job `release`).
- Ein Release erscheint erst, wenn alle Bau-, Abbild- und bei stabilen Tags auch Desktop-Jobs
  grün sind (Job `freigeben`, Kopf von `artefakte.yml`). Die Desktop-Pakete einer Alpha
  entstehen danach und halten nichts auf (Job `desktop-alpha` in `artefakte.yml`, `desktop.yml`).
- Die iOS-App geht nach der Freigabe jedes Tags der Kanäle `alpha`, `beta` und `main` zu
  TestFlight (Job `ios` in `artefakte.yml`, `ios.yml`, `scripts/ios/testflight.sh`); Alpha nur an
  die Gruppe „Intern“, Beta und Stabil auch an „Extern“ ([ADR-0080](entscheidungen/ADR-0080-jeder-freigegebene-tag-geht-zu-testflight-und-alpha-nur-an-die-interne-gruppe.md),
  Job `verteilen`); ein roter Upload hält das Release nicht auf. `ios.yml` lässt sich auch von Hand starten, mit dem Tag als Ref. Signiert wird
  automatisch über einen App-Store-Connect-API-Schlüssel ([`ios-app.md`](../betrieb/ios-app.md)).
- Die Android-App baut nach der Freigabe jedes Tags der Kanäle `alpha`, `beta` und `main` eine
  signierte APK (Job `android` in `artefakte.yml`, `android.yml`, `scripts/android/release-apk.sh`)
  und hängt sie ans Release, ohne je eine schon abgelegte zu überschreiben
  (`scripts/android/apk-ablegen.sh`); ein roter Bau hält das Release nicht auf. Das Manifest
  `android.json` und eine APK unter festem Namen liegen in den Kanal-Releases `android-alpha`,
  `android-beta` und `android-stabil`, nur vorwärts (`scripts/release/android-kanal.mjs`); auch
  stabil nicht unter `releases/latest/download/`, das bis zum fertigen Bau leer wäre. Signiert wird mit einem Schlüssel für immer aus den
  Geheimnissen `ANDROID_KEY*` ([`android-app.md`](../betrieb/android-app.md)).
- Beta (LLH-1545, [ADR-0019](entscheidungen/ADR-0019-beta-zaehlt-neben-alpha-und-zieht-nur-alpha-tags-nach.md)):
  `kanal-nachziehen.yml` bringt einen veröffentlichten Alpha-Tag nach `beta`
  (`scripts/release/kanal-nachziehen.sh`, Angleich-Commit gegen die Konflikte des
  Versions-Commits). Alpha zählt daneben weiter. Jeder Desktop-Kanal und jeder gleitende
  Abbild-Tag (`:latest`, `:alpha`, `:beta`) führt nur Releases seines Kanals, nur vorwärts
  (`scripts/release/desktop-kanal.mjs`, `scripts/release/abbild-kanal.mjs`). Beta legt kein
  Deployment an.
- `deployment.yml` rollt nichts aus: es legt ein GitHub-Deployment an, das ein Pull-Agent auf dem
  Zielserver abholt (`scripts/pull-agent/deploy-agent.sh`,
  [`pull-agent.md`](../betrieb/pull-agent.md)). Der Agent zieht die Abbilder per Digest und
  prüft vorher ihre Herkunft mit `gh attestation verify`. Bei Releases ohne Abbilder zieht er sie
  per Tag und sagt das im Status. Die Konfiguration des einzelnen Servers liegt nicht im Repo. Der
  Payload nennt neben `version` die Abbilder per Digest (`abbilder`, Objekt mit `hub`, `karten`,
  `relais`, je `<abbild>@sha256:<64 hex>`); sie kommen aus dem Job `abbilder` von
  `artefakte.yml`, der sie als `abbilder.json` ans Release hängt. Ein Handstart ohne Eingabe liest
  diese Datei; ein Release von vor LLH-2214 hat keine, dann nennt der Payload nur `version`.
- Ein veröffentlichtes Release ändert sich nicht (LLH-2214, ADR-0133): Assets legt
  `scripts/release/assets-ablegen.sh` ab, das an einem Entwurf ersetzt, an einem veröffentlichten
  Release nur Fehlendes ergänzt und eine abweichende vorhandene Datei rot (`--streng`) oder als
  Warnung meldet; fehlende und abweichende zugleich sind rot. Ersetzt wird dort nur
  `latest.json` der Desktop-Hülle, wenn das neue das alte enthält. `veroeffentlichen` prüft das
  vor der Attestation (`--nur-pruefen`). `--clobber` steht nur noch an den markierten
  Kanal-Releases. Die Docker-Jobs pushen keine Version neu, deren Release schon veröffentlicht ist.
- Herkunftsnachweis ([ADR-0133](entscheidungen/ADR-0133-server-dateien-und-eigene-abbilder-eines-release-tragen-einen-herkunftsnachweis.md)):
  jede Datei, die der Job `veroeffentlichen` ans Release hängt (außer `*.sha256`), und jedes
  eigene Abbild über seinen Index-Digest trägt eine Attestation von `artefakte.yml`
  (`actions/attest-build-provenance`, Sigstore ohne eigenen Schlüssel). Geprüft wird mit
  `gh attestation verify` ([`packaging.md`](../betrieb/packaging.md), „Herkunft prüfen“).
- Geheimnisse ([ADR-0132](entscheidungen/ADR-0132-signier-und-release-geheimnisse-liegen-nur-in-environments-mit-ref-regeln.md)):
  Signierschlüssel (Desktop, iOS, Android) liegen nur im Environment `signatur` (nur Tags `v*`),
  der Schlüssel der Release-App nur in `release` (nur `alpha`, `beta`, `main`). Vor jedem
  Signierschritt prüft ein Job `herkunft` mit `scripts/release/tag-herkunft.sh`, dass der Tag
  auf seinem Kanal-Branch liegt und der Lauf am Tag gestartet ist; Tags setzt nur die
  Release-App (Tag-Ruleset). Einrichtung und Probe: [`environments.md`](../betrieb/environments.md).
- Regeln für Release-Skripte: [`scripts/AGENTS.md`](../../scripts/AGENTS.md); Ablauf und
  Signaturschlüssel der Desktop-App: [`desktop-app.md`](../betrieb/desktop-app.md).
- **Wo die CI läuft** ([ADR-0078](entscheidungen/ADR-0078-alle-ci-jobs-laufen-auf-github.md)):
  alle Jobs auf den gehosteten Runnern von GitHub (`ubuntu-latest`, die Desktop- und iOS-Builds
  auf ihren Plattformen, die Android-APK auf `ubuntu-latest` mit dessen Android-SDK). Der eigene Server für Rust-Suite und e2e (LLH-1666, LLH-2014) ist am
  22.11.2026 zurückgebaut.

## 7.8 Beobachtbarkeit und Betrieb

- Logs gehen auf stdout, nicht blockierend mit höchstens 16 Ki Zeilen Puffer; bei Stau fallen
  Zeilen weg (`src/main.rs`). Request-ID, Log-Flut-Schutz, Auth-Audit, Admin-Spur und
  Zugangsprotokoll: [`docs/betrieb/observability.md`](../betrieb/observability.md).
- Die Datenträgerprüfung meldet einen unverschlüsselten oder unbekannten Ort im Log und in einer
  Warnleiste für System-Admins (`crates/lifeline-fuehrung/src/datentraeger/mod.rs`, [`packaging.md`](../betrieb/packaging.md)).
- Sicherung im laufenden Betrieb über `VACUUM INTO`, Download unter `/api/backup`, Unterkommandos
  `backup` und `restore`: [`docs/betrieb/backup-restore.md`](../betrieb/backup-restore.md).
- Vorgaben für Endgeräte (Verschlüsselung, Bildschirmsperre, Gemeinschaftsgeräte, Verlust):
  [`docs/betrieb/endgeraete.md`](../betrieb/endgeraete.md). Web Push:
  [`docs/betrieb/web-push.md`](../betrieb/web-push.md); Push-Relais für iOS:
  [`docs/betrieb/push-relais.md`](../betrieb/push-relais.md).
