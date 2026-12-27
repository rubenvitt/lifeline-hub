# 3. Kontextabgrenzung

Stand: 07.12.2026 (Rechtestufe „Einsatzverwaltung“, LLH-2281; Leckprüfung neuer Passwörter, LLH-2284; iOS-Push über das Push-Relais, LLH-1981; Einwurf-Zugang, LLH-1654).

Lifeline Hub ist ein einzelner Server (`lifeline-hub`), der Oberfläche, API und Live-Kanal
ausliefert. An der Systemgrenze stehen Menschen an Geräten und Fremdsysteme, die der Server
anfragt. Kein Fremdsystem ist für die Arbeit im lokalen Netz nötig: fällt eines aus, liefert der
Server einen gehaltenen Stand oder einen Status `offline` statt eines Fehlers
([`docs/fachebenen-quellen.md`](../fachebenen-quellen.md), Absatz „Offline-Verhalten“;
[Kapitel 1](01-einfuehrung-und-ziele.md), Q2). Alles hier steht im Code; eine Mail-Anbindung gibt
es nicht (kein SMTP-Crate in [`Cargo.toml`](../../Cargo.toml)).

## 3.1 Fachlicher Kontext

| Partner | Was ausgetauscht wird |
| --- | --- |
| Einsatzverwaltung, Führungspersonal, Mitarbeit, Beobachter | Erfassen und lesen Einsatzdaten in Browser, PWA, Desktop- oder iOS-Hülle; Rechte nach Rolle im Einsatz ([Kapitel 1](01-einfuehrung-und-ziele.md), Stakeholder) |
| Einsatzkräfte an gekoppelten Geräten | Erfassen für genau eine Stelle eines Einsatzes ohne Personenkonto (Spec [`geraete-kopplung`](../../openspec/specs/geraete-kopplung/spec.md)) |
| Lagemonitor | Zeigt das Lagebild ohne Bedienung und ohne personenbezogene Daten (Spec [`lagemonitor`](../../openspec/specs/lagemonitor/spec.md)) |
| Administration | Benutzer, Organisation, Karten, Aufbewahrung, Zugangsprotokoll |
| Identitätsanbieter der Organisation | Anmeldung per OIDC als Alternative zu Passwort und Passkey |
| Amtliche und offene Datenquellen | Warnungen, Wetter, Pegel, Strahlung, Verkehr, Luftqualität, Energieanlagen, kritische Infrastruktur als Fachebenen der Lagekarte ([`docs/fachebenen-quellen.md`](../fachebenen-quellen.md)) |
| Karten- und Ortsdienste | Hintergrundkarten online und als Offline-Datei, Ortsnamen zu Koordinaten und Adresssuche |
| Push-Dienste der Browser-Hersteller | Benachrichtigungen bei geschlossener App, nur mit Schalter `--web-push` ([`docs/betrieb/web-push.md`](../betrieb/web-push.md)) |
| Push-Relais des Projekts und Apple (APNs) | Benachrichtigungen an die iOS-App bei geschlossener App, nur mit Schalter `--ios-push`; der Inhalt ist für das Gerät verschlüsselt, Relais und Apple sehen Token, Stufe und Zeitpunkt, nicht den Inhalt ([ADR-0090](entscheidungen/ADR-0090-ios-push-laeuft-ueber-ein-relais-mit-ende-zu-ende-verschluesselter-nutzlast.md), [`docs/betrieb/push-relais.md`](../betrieb/push-relais.md)) |
| Leckdienst für Passwörter (`api.pwnedpasswords.com`) | Prüfung selbst gewählter neuer Passwörter, nur mit Schalter `--passwort-leckpruefung`; vom Passwort sieht der Dienst nur die ersten fünf Zeichen des SHA-1-Hashes, dazu die Kennung des Abrufs ([ADR-0167](entscheidungen/ADR-0167-neue-passwoerter-pruefen-eine-eingebettete-liste-und-optional-den-leckdienst.md)) |

## 3.2 Technischer Kontext

```mermaid
flowchart LR
  subgraph geraete["Geräte"]
    browser["Browser / PWA<br/>frontend"]
    huelle["Desktop-Hülle<br/>src-tauri"]
    ios["iOS-Hülle<br/>ios"]
    geraet["Gekoppeltes Gerät,<br/>Lagemonitor<br/>frontend"]
  end

  maschine["Fremdsystem mit Maschinenzugang<br/>(Adapter, Einsatzbuch,<br/>crates/lifeline-machine-client)"]
  absender["Absender ohne Signatur<br/>(BOSWatch, FE2, Divera-Webhook,<br/>OsmAnd)"]

  hub["lifeline-hub<br/>(Server, SQLite eingebettet)"]

  subgraph karten["Karten"]
    ks["karten-service"]
    s3[("S3-Speicher<br/>(Garage im Dev)")]
    kb["karten-build"]
    online["Online-Kartenquellen<br/>(Styles, Tiles)"]
  end

  subgraph fremd["Fremdsysteme"]
    idp["OIDC-Identitätsanbieter"]
    nominatim["Geocoder<br/>(Nominatim-kompatibel)"]
    brightsky["Bright Sky"]
    pegel["PEGELONLINE"]
    fach["Fachebenen-Quellen<br/>NINA, DWD, LHP, BfS-ODL,<br/>Autobahn, UBA, MaStR, Overpass,<br/>Copernicus EMS"]
    geofabrik["Geofabrik<br/>(OSM-Extrakt)"]
    push["Push-Dienste<br/>Google, Mozilla, Apple, Microsoft"]
    relais["push-relais<br/>(betreibt das Projekt)"]
    apns["APNs (Apple)"]
    clamd["clamd (ClamAV)"]
    leck["Leckdienst<br/>api.pwnedpasswords.com"]
    gh["GitHub Releases"]
  end

  browser -- "HTTP(S), REST + SSE" --> hub
  huelle -- "Webview lädt Server-Adresse" --> hub
  ios -- "Webview lädt Server-Adresse,<br/>GET /api/shell" --> hub
  ios -. "Verbindung des Systems,<br/>Zustellung der Pushes" .-> apns
  geraet -- "HTTP(S), REST + SSE" --> hub
  maschine -- "HTTP(S) /api/v1,<br/>Authorization: Machine" --> hub
  absender -- "HTTPS /api/v1/intake,<br/>Schlüssel im Pfad, nur schreibend" --> hub
  browser -. "Redirect zur Anmeldung" .-> idp
  browser -. "Tiles direkt (Quelle ohne Proxy)" .-> online
  huelle -- "Updater: latest.json" --> gh

  hub -- "Discovery, Token" --> idp
  hub -- "Style- und Tile-Proxy, Offline-Download" --> online
  hub -- "Bearer: /regions, /builds" --> ks
  hub -- "Offline-Karten laden" --> s3
  ks -- "Kartendateien, Manifest" --> s3
  ks -- "make tiles" --> kb
  kb -- "Region-Extrakt" --> geofabrik
  hub --> nominatim
  hub --> brightsky
  hub --> pegel
  hub --> fach
  hub -- "KRITIS-Extrakt" --> geofabrik
  hub -- "Web Push (RFC 8291)" --> push
  hub -- "iOS-Push: POST /v1/senden,<br/>Nutzlast für das Gerät verschlüsselt" --> relais
  relais -- "HTTP/2, Anbieter-Token aus dem .p8" --> apns
  hub -- "Webhook: HTTPS POST,<br/>signiert in Lifeline-Signature" --> maschine
  hub -- "INSTREAM (TCP oder Unix-Socket)" --> clamd
  hub -- "GET /range/Hash-Präfix" --> leck
```

Alle Pfeile zeigen die Richtung des Verbindungsaufbaus. Der Server baut jede ausgehende
Verbindung selbst auf; eingehend nimmt er nur Anfragen der Geräte und angebundener Fremdsysteme an,
diese nur unter `/api/v1/`.

## 3.3 Schnittstellen

| Schnittstelle | Richtung | Protokoll | Code |
| --- | --- | --- | --- |
| Oberfläche (eingebettetes `frontend/dist`) | Gerät → Server | HTTP(S), statische Dateien | `src/static_files.rs` (`rust-embed`) |
| REST-API `/api/…` | Gerät → Server | HTTP(S), JSON; Vertrag als OpenAPI | `src/routes/`, `src/api_doc.rs`, `frontend/src/api/` |
| Öffentliche API `/api/v1/` | Fremdsystem → Server | HTTP(S), JSON; je Anfrage ein JWS im Kopf `Authorization: Machine`, Antwort signiert in `Lifeline-Signature`; Vertrag `docs/api/public-v1.json` | `crates/lifeline-fachmodule/src/public_api/`, Referenz-Client `crates/lifeline-machine-client`; [`docs/api/maschinenzugang.md`](../api/maschinenzugang.md) |
| Einwurf `/api/v1/intake/<schlüssel>/…` | Absender ohne Signatur → Server | HTTPS, GET oder POST; der Schlüssel im Pfad ist die Anmeldung, die Antwort ist 204 oder ein Fehler ohne Daten; nur über TLS ([ADR-0023](entscheidungen/ADR-0023-absender-ohne-signatur-werfen-ueber-einen-einwurf-zugang-ein.md)) | `crates/lifeline-fachmodule/src/public_api/einwurf/`, Verwaltung `src/routes/einwurf_zugaenge.rs`; [`docs/api/einwurf.md`](../api/einwurf.md) |
| Webhook | Server → Fremdsystem | HTTPS POST, ein Ereignis je Anfrage, signiert mit dem Instanzschlüssel im Kopf `Lifeline-Signature` (`typ lifeline-event+jwt`); keine Weiterleitung, kein Proxy, Ziel aufgelöst und geprüft, LAN nur als Ausnahme am Webhook ([ADR-0046](entscheidungen/ADR-0046-webhooks-sind-mit-dem-instanzschluessel-signiert-und-gehen-nur-an-gepruefte-adressen.md)) | `crates/lifeline-fachmodule/src/public_api/webhook/`, Verwaltung `src/routes/anbindungen_webhook.rs`; [`docs/api/maschinenzugang.md`](../api/maschinenzugang.md), „Webhooks empfangen“ |
| Live-Kanal | Server → Gerät (vom Gerät geöffnet) | Server-Sent Events, Ereignisnamen als `LiveEvent` | `crates/lifeline-fachmodule/src/live/`, `frontend/src/live/` |
| TLS am Server (optional) | Gerät → Server | rustls; eigenes Zertifikat oder selbstsigniertes per `rcgen` | `crates/lifeline-fachmodule/src/tls/`, `--tls`; [`docs/betrieb-tls.md`](../betrieb-tls.md) |
| Reverse-Proxy davor (optional) | Proxy → Server | HTTP mit `X-Forwarded-For`/`-Proto`; für den Einwurf zählt `X-Forwarded-Proto` nur von einem Proxy aus `--trusted-proxies`, und der Proxy protokolliert unter `/api/v1/intake/` nichts | `--trusted-proxies` in `crates/lifeline-fachmodule/src/config.rs`, `is_tls_nachgewiesen` in `crates/lifeline-kern/src/extract.rs`; [`docs/betrieb/env-registry.md`](../betrieb/env-registry.md), [`docs/betrieb-tls.md`](../betrieb-tls.md) |
| Desktop-Hülle | Hülle → Server | Webview lädt die https-Adresse; Anmeldung im Systembrowser über `POST /api/auth/app-code` | [`src-tauri/AGENTS.md`](../../src-tauri/AGENTS.md) |
| iOS-Hülle | Hülle → Server | Webview lädt die https-Adresse; nativ nur `GET /api/shell` und beim Entfernen eines Servers `POST /api/ios-push/unregister` | [`ios/AGENTS.md`](../../ios/AGENTS.md) |
| Update der Desktop-Hülle | Hülle → GitHub | HTTPS, `latest.json` am Release (stabil) bzw. Tag `desktop-alpha` | `src-tauri/tauri.conf.json` (`plugins.updater`), `src-tauri/src/update.rs` |
| OIDC-Anmeldung | Server → IdP (Discovery, Token); Browser → IdP (Redirect) | OpenID Connect über HTTPS, ohne Redirect-Folgen, Antwort gedeckelt | `crates/lifeline-fachmodule/src/auth/oidc/`, `LIFELINE_OIDC_*` in `crates/lifeline-fachmodule/src/config.rs`; [`docs/betrieb-oidc.md`](../betrieb-oidc.md) |
| Online-Kartenquellen | Server → Anbieter (Proxy, Vorgabe an) oder Browser → Anbieter (Proxy pro Quelle abgeschaltet) | HTTPS, Style-JSON, TileJSON, Tiles, Sprites, Glyphs | `crates/lifeline-fachmodule/src/karte/proxy.rs`, `crates/lifeline-fachmodule/src/karte/tile_cache.rs`, `crates/lifeline-fachmodule/src/karte/registry/`, `src/routes/karte.rs`; Vorschläge `default_online_styles` in `crates/lifeline-fachmodule/src/config.rs` |
| Offline-Karten laden | Server → Download-URL aus dem Katalog | HTTPS, Streaming mit SSRF-Schutz und Prüfsumme | `crates/lifeline-fachmodule/src/karte/download.rs`, `crates/lifeline-fachmodule/src/karte/auto_aktualisierung.rs` |
| Katalog-Manifest der Offline-Karten | Server → Manifest-URL | HTTPS, JSON, höchstens 1 MiB | `crates/lifeline-fachmodule/src/karte/katalog.rs`; Override `--offline-katalog-manifest-url` |
| karten-service | Server → karten-service | HTTP mit Bearer-Token; `GET /regions`, `GET`/`POST /builds` | `src/routes/karte.rs` (`KARTEN_SERVICE_CLIENT`), `karten-service/src/api.rs`, Vertragstypen `crates/karten-katalog` |
| Kartenspeicher | karten-service → S3 | S3-API; Lesepfad öffentlich über `KS_BASE_URL` | `karten-service/src/storage/`; Dev-Instanz in [`compose.yml`](../../compose.yml), [`garage.toml`](../../garage.toml) |
| Kartenbau | karten-service → `karten-build` → Geofabrik | `make tiles` mit Planetiler-Abbild, Region-Extrakt per HTTPS | `karten-service/src/build/`, [`karten-build/README.md`](../../karten-build/README.md) |
| Geocoding und Ortssuche | Server → Geocoder | HTTPS, Nominatim-API; 1 Anfrage/s, Zeitlimit 1,5 s | `crates/lifeline-fachmodule/src/geocoding/` (`NOMINATIM_DEFAULT`, URL je Organisation überschreibbar) |
| Wetter | Server → Bright Sky | HTTPS, `/alerts`, `/weather`, `/current_weather` | `crates/lifeline-fachmodule/src/wetter/abruf.rs`, `BRIGHTSKY_BASIS_URL` in `crates/lifeline-fachmodule/src/karte/mod.rs` |
| Pegel | Server → PEGELONLINE | HTTPS, Stationen, Messreihe `W`, Vorhersage `WV` | `crates/lifeline-fachmodule/src/pegel/abruf.rs`, `crates/lifeline-fachmodule/src/pegel/vorhersage.rs`, `PEGELONLINE_BASIS_URL` in `crates/lifeline-fachmodule/src/karte/mod.rs` |
| Fachebenen | Server → NINA, DWD, LHP, BfS-ODL, Autobahn, UBA, MaStR, Overpass, Copernicus EMS | HTTPS, JSON/GeoJSON/WFS; normalisiert zu GeoJSON | `crates/lifeline-fachmodule/src/karte/quellen.rs`, `crates/lifeline-fachmodule/src/karte/copernicus.rs`, `crates/lifeline-fachmodule/src/karte/copernicus_alt.rs`, Satellitenbilder per HTTP-Range in `crates/lifeline-fachmodule/src/karte/copernicus_bilder.rs` (ADR-0100); Tabelle der Quellen in [`docs/fachebenen-quellen.md`](../fachebenen-quellen.md) |
| KRITIS-Extrakt | Server → Geofabrik | HTTPS, `HEAD` und Download einer `.osm.pbf` | `crates/lifeline-fachmodule/src/karte/kritis/scheduler.rs`; `--kritis-extrakt-url` in `crates/lifeline-fachmodule/src/config.rs` |
| Web Push | Server → Push-Dienst | HTTPS, verschlüsselt nach RFC 8291; nur bekannte Dienste (`PUSH_DIENSTE`) | `crates/lifeline-fachmodule/src/web_push/`; [`docs/betrieb/web-push.md`](../betrieb/web-push.md) |
| Leckprüfung | Server → Leckdienst | HTTPS, `GET /range/<5 Zeichen>` mit `Add-Padding: true`, Zeitlimit 3 s, Antwort höchstens 256 KiB; jeder Fehler nimmt an | `crates/lifeline-fachmodule/src/auth/passwort_pruefung.rs`; [`docs/betrieb/env-registry.md`](../betrieb/env-registry.md) |
| iOS-Push | Server → Push-Relais → APNs | HTTPS, JSON: `POST /v1/server` (Selbstanmeldung beim ersten Versand), `POST /v1/senden` mit `Authorization: Bearer <server_id>.<geheimnis>`, höchstens 100 Nachrichten je Aufruf; die Nutzlast ist AES-256-GCM mit dem Schlüssel des Geräts. Das Relais spricht APNs über HTTP/2 mit einem Anbieter-Token (ES256) | `crates/lifeline-fachmodule/src/ios_push/`, `push-relais/src/api.rs`, `push-relais/src/apns.rs`; [`docs/betrieb/push-relais.md`](../betrieb/push-relais.md) |
| Virenscan der Uploads | Server → clamd | ClamAV `INSTREAM` über TCP oder `unix:`-Socket; ohne Adresse kein Scan | `clamd_verbinden` in `crates/lifeline-fachmodule/src/anhang/mod.rs`; [`src/AGENTS.md`](../../src/AGENTS.md), Abschnitt „Backend — ClamAV-Upload-Scan“ |
| Sicherung | Server → lokales Verzeichnis | Datei, optional mit `age` verschlüsselt | `crates/lifeline-fachmodule/src/backup/`; [`docs/betrieb/backup-restore.md`](../betrieb/backup-restore.md) |

Jede ausgehende Antwort, die der Server ganz einliest, läuft über eine Größenobergrenze
(`crates/lifeline-kern/src/http_begrenzt.rs`). Jeder ausgehende Abruf nennt sich im `User-Agent` mit Zweck,
Softwarestand und Projektadresse, mit `--betreiber-kontakt` auch mit dem Kontakt des Betreibers
(`crates/lifeline-kern/src/ausgehend.rs`); die Nutzungsregeln des öffentlichen Nominatim verlangen das. Wie Ports, Prozesse und Speicherorte verteilt sind, steht in
[Kapitel 7](07-verteilungssicht.md), die Abläufe über diese Schnittstellen in
[Kapitel 6](06-laufzeitsicht.md).
