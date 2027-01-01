# 5. Bausteinsicht

Stand: 29.12.2026 (Auswertung der Übung in `crates/lifeline-einsatz/src/uebung/auswertung`, LLH-2724; Regie der Übung, Einlagen und Takt in `crates/lifeline-einsatz/src/uebung/einlage.rs` und `crates/lifeline-fachmodule/src/uebung`, LLH-2717; Übung und Übungsuhr in `crates/lifeline-einsatz/src/uebung`, LLH-2715, ADR-0205; Fach B der Bibliothek in `crates/lifeline-fuehrung`, LLH-2700; Fenster derselben Anmeldung in `frontend/src/arbeitsplatz`, LLH-2727; Fach A der Bibliothek in `crates/lifeline-einsatz`, LLH-2699; Fachmodule der Bibliothek in `crates/lifeline-fachmodule`, LLH-2698, und ihr Kern in `crates/lifeline-kern`, LLH-2697, ADR-0204; „Ich übernehme das“ in `crates/lifeline-einsatz/src/uebernahme`, LLH-2662; Meldungen der Android-App bei geschlossener App in `crates/lifeline-einsatz/src/android_push`, LLH-2633, ADR-0197; Design System Lebenslinie in `frontend/src/lebenslinie`, LLH-2661, ADR-0196; Threema-Bestätigungen über den Callback, LLH-2159; Helfer-Alarm an Gruppen freigeschalteter Geräte, LLH-2566, ADR-0176; Dokumenten-Eingang in `crates/lifeline-fachmodule/src/dokument/eingang`, LLH-2292; eigene Einsatzrollen der Organisation in `crates/lifeline-einsatz/src/einsatzrolle`, LLH-2282; Log und Traces über `crates/lifeline-telemetry`, LLH-2522; Rechtestufe „Einsatzverwaltung“, LLH-2281; Review-Zugang der Helfer-App in `crates/lifeline-fachmodule/src/helfer/review_zugang.rs`, LLH-2405; Heimat, Selbstanmeldung und Vermittlung Hub → ELW der Helfer-App in `crates/lifeline-fuehrung/src/helfer/geraet.rs` und `crates/lifeline-fuehrung/src/helfer/vermittlung`, LLH-2391 bis LLH-2396; Herkunftsprüfung schreibender Browseranfragen in `crates/lifeline-fuehrung/src/origin_check.rs`, LLH-2190; Push-Relais sieht Geräte-Token, LLH-2272; Ausgang per Threema Gateway, `adapter::threema` und `zusteller::threema`, LLH-2096; Ortung über eine Direktkopplung zweier ELW in `crates/lifeline-fuehrung/src/ortung/fern.rs`, LLH-2144; Meldungsvorschläge in `crates/lifeline-fachmodule/src/meldung`, LLH-2112; Ortung über den Hub in `crates/lifeline-fuehrung/src/ortung/fern.rs`, LLH-2119; Fax über sipgate und PDF des Ausgangs, LLH-2095; Aufträge an die Helfer-App, LLH-2111; Ausgang per Matrix, `adapter::matrix` und kanalneutraler Zusteller, LLH-2094; Ausgangskorb `crates/lifeline-fachmodule/src/ausgang` und Anbindung E-Mail, LLH-2093; Fahrzeugortung über den Positionsbaustein `crates/lifeline-fuehrung/src/ortung`, LLH-2091; Fremdebenen `crates/lifeline-fachmodule/src/karte_fremdebene`, LLH-2099; iOS-Helfer-App `ios/Helfer` mit Live-Aktivität, ADR-0101; Veranstaltungen-Abruf `crates/lifeline-fachmodule/src/veranstaltung_extern`, LLH-2097; iOS-Push `crates/lifeline-fachmodule/src/ios_push` und Push-Relais `push-relais`, LLH-1981; Schlüsselwechsel des Geheimnisspeichers, LLH-2025; Android-Hülle `android`, LLH-1989; Adapter-Rahmen `crates/lifeline-fachmodule/src/adapter`, LLH-2017; iOS-Hülle `ios`, LLH-1978; Absturzbericht des Clients, LLH-1822; Einwurf-Zugang, LLH-1654; Lage für Maschinenzugänge, LLH-1638, mit dem entfallenen Lesezugang der Lagemonitore).

Dieses Kapitel nennt jeden Baustein des Repos mit einem Satz Zweck und seinen Schnittstellen.
Der Wächter `scripts/check-architektur.sh` verlangt, dass jedes Modul unter `src/`, jedes
Verzeichnis unter `frontend/src/`, jedes Crate unter `crates/` und jedes Teilprojekt hier steht
(Mitänderungsregel in [docs/architektur/AGENTS.md](AGENTS.md)). Äußere Nachbarn und
Fremddienste stehen in der [Kontextabgrenzung](03-kontextabgrenzung.md), Abläufe über mehrere
Bausteine in der [Laufzeitsicht](06-laufzeitsicht.md), Prozesse und Speicherorte in der
[Verteilungssicht](07-verteilungssicht.md).

## 5.1 Ebene 1: Whitebox Gesamtsystem

```mermaid
flowchart LR
  nutzer([Browser / PWA])
  website["website<br/>(Astro, statisch)"]
  tauri["src-tauri<br/>(Desktop-Hülle)"]
  ios["ios<br/>(iOS-Hülle)"]
  android["android<br/>(Android-Hülle)"]
  subgraph bin["Binary lifeline-hub"]
    hub["lifeline-hub<br/>(axum + SQLite)"]
    fach["crates/lifeline-fachmodule<br/>(Fachmodule der Bibliothek)"]
    fachb["crates/lifeline-fuehrung<br/>(Fach B: Führung, Instanzen, Helfer, Ablösung und Lage)"]
    facha["crates/lifeline-einsatz<br/>(Fach A: Einsatz und was ihn trägt)"]
    kern["crates/lifeline-kern<br/>(Kern der Bibliothek)"]
    fe["frontend<br/>(eingebettet aus frontend/dist)"]
  end
  katalog["crates/karten-katalog"]
  mclient["crates/lifeline-machine-client"]
  telemetrie["crates/lifeline-telemetry"]
  usig["crates/updater-signatur"]
  fremd([Fremdsystem])
  ks["karten-service"]
  kb["karten-build"]
  relais["push-relais<br/>(APNs-Relais)"]
  apns([APNs])
  s3[(S3-Speicher)]
  nutzer -- "HTTPS: Seiten, /api, SSE" --> hub
  tauri -- "Webview lädt Server-Adresse" --> hub
  ios -- "Webview lädt Server-Adresse,<br/>GET /api/shell" --> hub
  ios -.-|gemeinsame Fälle| tauri
  hub -- "HTTPS /v1/senden<br/>(iOS-Push, verschlüsselt)" --> relais
  relais -- "HTTP/2" --> apns
  apns -. "Push" .-> ios
  android -- "WebView lädt Server-Adresse,<br/>GET /api/shell" --> hub
  android -.-|gemeinsame Fälle| tauri
  hub -- "liefert aus" --> fe
  hub -- "pub use (Fassade)" --> fach
  hub -- "pub use (Fassade)" --> kern
  fach -- "pub use" --> fachb
  fachb -- "pub use" --> facha
  facha --> kern
  fachb --> kern
  fach --> kern
  hub -- "HTTP + Bearer-Token<br/>(Region-Bau)" --> ks
  ks -- "make tiles-start" --> kb
  ks -- "MBTiles + Manifest" --> s3
  hub -.-|Wire-Typen| katalog
  ks -.-|Wire-Typen| katalog
  fremd -- "HTTPS /api/v1, signiert" --> hub
  fremd -.-|Referenz-Client| mclient
  hub -.-|Kommando zugang| mclient
  hub -.-|Log und Traces| telemetrie
  ks -.-|Log und Traces| telemetrie
  usig -.-|signiert Updates| tauri
```

| Baustein | Verantwortung | Schnittstellen | Code |
| --- | --- | --- | --- |
| Backend `lifeline-hub` | Ein Binary: REST-API unter `/api`, Live-Kanal per SSE, SQLite-Datenbank, Hintergrund-Scheduler (u. a. Erinnerung, Purge, Sicherung) und Auslieferung des Frontends | HTTP(S), `GET /api/incidents/{id}/live` und `GET /api/live` (`src/routes/live.rs`), CLI-Subkommandos `backup`/`restore` (`crates/lifeline-fachmodule/src/config.rs`) | `src/`, Start `src/main.rs` |
| `frontend` | React-19/antd-6-Oberfläche als PWA (`frontend/package.json`); Stabsoberfläche und Gerätehülle | ruft `/api` über `frontend/src/api/client.ts`, Live über `EventSource` (`frontend/src/live/liveVerbindung.ts`) | `frontend/src/` |
| Desktop-Hülle `src-tauri` | Tauri-2-Crate `lifeline-desktop`, lädt die https-Adresse des Servers, keine Anwendungslogik | `GET /api/shell` (`src/routes/shell.rs`), Commands nach `src-tauri/build.rs`, Deeplink `lifeline://verbinden`, `POST /api/auth/app-code[/redeem]` | `src-tauri/` ([AGENTS.md](../../src-tauri/AGENTS.md)) |
| iOS-Hülle `ios` | Eigene Swift-App für iPhone und iPad (SwiftUI + WKWebView), lädt die Oberfläche des gewählten Servers, keine Anwendungslogik; testbare Logik im Swift-Paket `ios/LifelineKern`, App-Target unter `ios/App` | `GET /api/shell` (`src/routes/shell.rs`), Brücke `lifeline` mit Init-Skript `ios/App/Huelle/huelle.js`, Deeplink `lifeline://verbinden`, gemeinsame Fälle `src-tauri/faelle/` | `ios/` ([AGENTS.md](../../ios/AGENTS.md)) |
| Android-Hülle `android` | Eigene Kotlin-App für Android-Handys und -Tablets (Jetpack Compose + Android-WebView), lädt die Oberfläche des gewählten Servers in einem WebView-Profil je Server, keine Anwendungslogik; testbare Logik im Kotlin-Kern `android/kern` (ohne Android-SDK), App unter `android/app`, Versionskatalog und Gradle-Wrapper unter `android/gradle`; Auslieferung als APK mit eigenem Updater | `GET /api/shell` (`src/routes/shell.rs`), Brücke `lifeline` mit Init-Skript `android/app/src/main/assets/huelle.js`, Deeplink `lifeline://verbinden`, gemeinsame Fälle `src-tauri/faelle/`, Manifest `android.json` an den GitHub-Releases | `android/` ([AGENTS.md](../../android/AGENTS.md)) |
| `karten-service` | Zentraler Dienst, der Offline-Kartenregionen baut und in S3 ablegt | `/regions`, `/builds`, `/builds/{id}`, `/zeitplan`, `/healthz` (`karten-service/src/api.rs`) | `karten-service/` |
| `push-relais` | Eigener Dienst, den das Projekt betreibt: hält den APNs-Schlüssel und reicht verschlüsselte Pushes der Lifeline-Server an Apple weiter; liest keine Inhalte, sieht je Nachricht Geräte-Token und Stufe, speichert und protokolliert sie aber nicht (`push-relais/src/apns.rs`, `Nachricht`; [ADR-0090](entscheidungen/ADR-0090-ios-push-laeuft-ueber-ein-relais-mit-ende-zu-ende-verschluesselter-nutzlast.md)) | `POST /v1/server`, `POST /v1/senden`, `GET /v1/status` (`push-relais/src/api.rs`), Unterbefehle `sperren`/`entsperren` (`push-relais/src/main.rs`) | `push-relais/` ([AGENTS.md](../../push-relais/AGENTS.md)) |
| `karten-build` | Bau-zeitiges Erzeugen der Shortbread-MBTiles mit Planetiler, nie zur Laufzeit der App | `make tiles AREA=…`, `make validate` (`karten-build/README.md`) | `karten-build/` |
| `crates/lifeline-fachmodule` | Fachmodule der Bibliothek (LLH-2698, [ADR-0204](entscheidungen/ADR-0204-bibliothek-in-schicht-crates.md)): Einsatz, Kräfte, Lage, Kommunikation, Kopplung und die übrigen Fachbausteine samt öffentlicher API, Übungslagen und Lagebild; obere Fachschicht über Fach A und B | Lib-Crate; `src/lib.rs` gibt jedes Modul unter altem Namen weiter (`crate::einsatz`, `lifeline_hub::karte`); `AppState` in `app_zustand.rs`, gemeinsame Routen-Helfer in `routen_support.rs`; Feature `testhilfen` nur als Dev-Abhängigkeit | `crates/lifeline-fachmodule/src/lib.rs` |
| `crates/lifeline-fuehrung` | Fach B der Bibliothek (LLH-2700, [ADR-0204](entscheidungen/ADR-0204-bibliothek-in-schicht-crates.md)): Führung und Lage über dem Einsatz, also Instanzkopplung und Spiegel, Helfer-App und Helfergeräte, Ortung, Ablösung und Schichtmodell, Bereitstellungsraum und UHS, Planung, Skizzen, Lagebericht und Lagebesprechung, Zeitachse und Verpflegung; hängt am Kern und an Fach A. Testhilfen nur für die eigenen Unit-Tests in `crates/lifeline-fuehrung/src/testhilfen.rs` | Lib-Crate; die Fachmodule geben jedes Modul per `pub use lifeline_fuehrung::{…}` unter altem Namen weiter (`crate::instanz`, `lifeline_hub::ortung`); Extractors generisch über den Zustand (`FromRef`), Abläufe bekommen Pool und Live-Kanal statt `AppState`; Feature `testhilfen` nur als Dev-Abhängigkeit | `crates/lifeline-fuehrung/src/lib.rs` |
| `crates/lifeline-einsatz` | Fach A der Bibliothek (LLH-2699, [ADR-0204](entscheidungen/ADR-0204-bibliothek-in-schicht-crates.md)): der Einsatz und was ihn trägt, also Konten und Anmeldung, ETB, Meldungen und Aufträge, Personen, Einheiten, Fahrzeuge und Personal, Zeitachse, Live-Kanal, Benachrichtigung, Erinnerung, Archiv und Schwärzung; hängt nur am Kern. Geteilte Module haben hier ihren Teil (Kopf „Teil von … in Fach A“), die Fachmodule darüber ergänzen sie unter demselben Pfad | Lib-Crate; die Fachmodule geben jedes Modul per `pub use lifeline_einsatz::{…}` unter altem Namen weiter (`crate::einsatz`, `lifeline_hub::etb`); Feature `testhilfen` nur als Dev-Abhängigkeit | `crates/lifeline-einsatz/src/lib.rs` |
| `crates/lifeline-kern` | Kern der Bibliothek (LLH-2697, [ADR-0204](entscheidungen/ADR-0204-bibliothek-in-schicht-crates.md)): Fehler, Datenbank und Migrationen, Transaktionen, Zeit, Extractors, ausgehende Abrufe und die übrigen Grundbausteine ohne Fachwissen | Lib-Crate; `src/lib.rs` gibt jedes Modul unter altem Namen weiter (`crate::error`, `lifeline_hub::db`); Feature `testhilfen` nur als Dev-Abhängigkeit | `crates/lifeline-kern/src/lib.rs` |
| `crates/karten-katalog` | Geteilte Wire-Typen des Offline-Kartenkatalogs und der Bau-Jobs | Lib-Crate, Feature `schema` für den Typ-Codegen (`crates/karten-katalog/Cargo.toml`) | `crates/karten-katalog/src/lib.rs` |
| `crates/lifeline-machine-client` | Referenz-Client des Maschinenzugangs: Code einlösen, Anfragen signieren, Antworten prüfen; absichtlich unabhängig vom Server | Lib-Crate, Feature `http` (`crates/lifeline-machine-client/Cargo.toml`); genutzt vom Kommando `lifeline-hub zugang` | `crates/lifeline-machine-client/src/lib.rs` |
| `crates/lifeline-telemetry` | Log (Text oder JSON) und, nur mit `OTEL_EXPORTER_OTLP_ENDPOINT`, Traces per OTLP für `lifeline-hub` und `karten-service` | Lib-Crate: `init`, `set_parent_from_headers`, `propagation_headers`, `record_http_status` (`crates/lifeline-telemetry/src/lib.rs`) | `crates/lifeline-telemetry/src/lib.rs` |
| `crates/updater-signatur` | Signaturschlüssel des Desktop-Updaters: SLH-DSA-Paar erzeugen, Update-Archive nach `cargo tauri build` signieren (LLH-2656, ADR-0191) | Bin- und Lib-Crate, nur im Release-Lauf und als Testabhängigkeit der Hülle, nicht ausgeliefert | `crates/updater-signatur/src/lib.rs` |
| `website` | Marketing-Seite und Anwenderdoku, eigenständig, nicht im Binary | Cloudflare Pages, liest `docs/anwender/kapitel/` | `website/` ([AGENTS.md](../../website/AGENTS.md)) |

Geteilte Module (ADR-0204): Braucht ein Modul in Fach A einen Baustein eines Moduls darüber, liegt dieser Teil unter demselben Pfad in `crates/lifeline-einsatz/src` (Kopf „Teil von … in Fach A“), und das Modul oben gibt ihn per `pub use` weiter und ergänzt ihn; umgekehrt ergänzt ein Modul oben ein Modul aus Fach A um die Abläufe, die Module darüber brauchen (Kopf „… über Fach A“). Fach B (`crates/lifeline-fuehrung/src`) steht dazwischen und folgt demselben Muster nach beiden Seiten: Es ergänzt Module aus Fach A (Kopf „… über Fach A“, etwa `crates/lifeline-fuehrung/src/einheit` um das Auflösen), und die Fachmodule ergänzen Module aus Fach B (Kopf „… über Fach B“): `crates/lifeline-fuehrung/src/bereitstellungsraum`, `crates/lifeline-fuehrung/src/einheit`, `crates/lifeline-fuehrung/src/erinnerung`, `crates/lifeline-fuehrung/src/fernmeldewesen`, `crates/lifeline-fuehrung/src/helfer`, `crates/lifeline-fuehrung/src/lagebericht`. Teile in Fach A: `crates/lifeline-einsatz/src/abloesung`, `crates/lifeline-einsatz/src/adapter`, `crates/lifeline-einsatz/src/alarmuebernahme`, `crates/lifeline-einsatz/src/auftrag`, `crates/lifeline-einsatz/src/config.rs`, `crates/lifeline-einsatz/src/dokument`, `crates/lifeline-einsatz/src/drohne`, `crates/lifeline-einsatz/src/einheit`, `crates/lifeline-einsatz/src/erinnerung`, `crates/lifeline-einsatz/src/fahrzeug`, `crates/lifeline-einsatz/src/geraet`, `crates/lifeline-einsatz/src/helfer`, `crates/lifeline-einsatz/src/ios_push`, `crates/lifeline-einsatz/src/karte_hintergrundbild`, `crates/lifeline-einsatz/src/kraefte_disposition.rs`, `crates/lifeline-einsatz/src/lage_zone`, `crates/lifeline-einsatz/src/lagebild_extern`, `crates/lifeline-einsatz/src/material`, `crates/lifeline-einsatz/src/meldung`, `crates/lifeline-einsatz/src/nachforderung`, `crates/lifeline-einsatz/src/ortung`, `crates/lifeline-einsatz/src/person`, `crates/lifeline-einsatz/src/personal`, `crates/lifeline-einsatz/src/planung`, `crates/lifeline-einsatz/src/public_api`, `crates/lifeline-einsatz/src/routen_support.rs`, `crates/lifeline-einsatz/src/schichtmodell`, `crates/lifeline-einsatz/src/uhs`, `crates/lifeline-einsatz/src/zeitachse`.

Belege: Der Release-Build bettet `frontend/dist` per `rust-embed` ein, der Debug-Build liest vom
Dateisystem (`src/static_files.rs`); unbekannte Pfade ohne Dateiendung fallen auf `index.html`
zurück, eingehängt als Router-Fallback in `src/app.rs`. Der Workspace umfasst `.`,
`crates/karten-katalog`, `crates/lifeline-einsatz`, `crates/lifeline-fachmodule`, `crates/lifeline-fuehrung`, `crates/lifeline-kern`,
`crates/lifeline-machine-client`,
`crates/lifeline-telemetry`, `crates/updater-signatur`, `karten-service`, `push-relais` und `src-tauri` (`Cargo.toml`). Die Kopplung an den
`karten-service` ist optional: ohne `LIFELINE_KARTEN_SERVICE_URL` und
`LIFELINE_KARTEN_SERVICE_TOKEN` ist der Region-Bau aus (`crates/lifeline-fachmodule/src/config.rs`); die Proxy-Routen
`/api/map/offline-maps/build|buildable-regions|build-status` stehen in `src/app.rs`. Der
`karten-service` ruft `make tiles-start` im Verzeichnis von `karten-build`
(`karten-service/src/build/make_runner.rs`) und schreibt über `karten-service/src/storage/s3.rs`.

## 5.2 Ebene 2: Backend `lifeline-hub`

Regeln des Backends: [src/AGENTS.md](../../src/AGENTS.md) (Statuscodes, Eingabegrenzen,
Typ-Codegen, Anhänge, Schutzköpfe, Org-Ereignisse, Benachrichtigungen, Aufbewahrung, ClamAV).

### Schichtung einer Anfrage

```mermaid
flowchart TB
  v["crates/lifeline-einsatz/src/verbindung.rs<br/>Header-Timeout, unter dem Router"] --> a["src/app.rs<br/>Router, Layer: Body-Limit, Zulassung, Request-ID, Panik-Fang"]
  a --> r["src/routes/*<br/>Handler je Fachmodul"]
  r --> x["Extractors<br/>crates/lifeline-kern/src/extract.rs, auth::session::CurrentUser,<br/>einsatz::kontext::EinsatzLesezugriff/Schreibzugriff"]
  r --> f["Fachmodul src/&lt;modul&gt;/<br/>mod.rs (Typen, Regeln) + repo.rs (SQL)"]
  f --> t["crates/lifeline-kern/src/tx.rs<br/>write_retry!: BEGIN IMMEDIATE + Busy-Retry"]
  t --> d[("crates/lifeline-kern/src/db.rs<br/>SQLite-Pool, WAL, Migrationen")]
  f --> l["crates/lifeline-einsatz/src/live<br/>LiveHub: Einsatz- und Org-Kanal"]
  l --> s["src/routes/live.rs<br/>SSE"]
  r -.-> e["crates/lifeline-kern/src/error.rs<br/>AppError → {error}-JSON"]
```

- **Router:** Alle Routen stehen flach in `build_router_mit` (`src/app.rs`), die Handler in
  `src/routes/` (eine Datei je Ressource, gemeinsame Helfer in `crates/lifeline-fachmodule/src/routen_support.rs`).
  Die Demo-Routen gibt es nur mit `RouterOptionen::demo_daten` (`--demo-daten`); die Web-Push-Routen
  sind immer eingehängt und antworten ohne `--web-push` aus dem Handler mit 404.
- **Zugriff:** Jede `/api/incidents/{id}/…`-Route zieht `EinsatzKontext`; der Extractor prüft
  immer die Org-Zugehörigkeit (`crates/lifeline-einsatz/src/einsatz/kontext.rs`). Gerätesitzungen begrenzt
  `CurrentUser` auf eine Routenliste (`crates/lifeline-fuehrung/src/geraet/mod.rs`, `darf_route`).
- **Schreiben:** `write_retry!` holt den Schreib-Lock am `BEGIN` und wiederholt bis
  `MAX_VERSUCHE` = 4, danach 503 (`crates/lifeline-kern/src/tx.rs`).
- **Live:** `LiveEvent` (Einsatz-Kanal, gefiltert nach Modulrecht über `modul_keys`) und
  `OrgLiveEvent` (`einsatzliste`, `stammdaten`, `org_benachrichtigung`) in `crates/lifeline-einsatz/src/live/mod.rs` und
  `crates/lifeline-einsatz/src/live/org.rs`; `stammdaten` sendet eine Middleware nach jedem erfolgreichen Schreiben auf
  einen Stammdaten-Pfad (`src/routes/live.rs`). Das Frontend filtert auf dieselben Wire-Namen
  (`frontend/src/api/queryKeys.ts`).
- **Fachmodul-Form:** Ein Modul trägt in `mod.rs` Typen, Grenzen und reine Regeln, in `repo.rs`
  (oder `repo/`) die Abfragen; ETB-Einträge aus anderen Modulen schreibt `etb::repo::anlegen_tx`; der
  eine INSERT steht in `einfuegen` (`crates/lifeline-einsatz/src/etb/repo.rs`).

In den Tabellen unten bedeutet „Routen“ den Pfad-Präfix aus `src/app.rs`, „Live“ den Wire-Namen
aus `crates/lifeline-einsatz/src/live/mod.rs`. `{id}` ist die Einsatz-ID.

### Einsatz & ETB

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-fachmodule/src/einsatz` | Einsatz-Lebenszyklus, Rollen, Modulsichtbarkeit, Einstellungen, Zugriffs-Extractor, Nummernvergabe, Purge-Scheduler, Schwärzung und Archiv nach der Nachbereitung (`archiv.rs`) | Routen `/api/incidents`, `…/{id}/module-counts`, `…/{id}/situation-metric-selection`; Live `einsatz` |
| `crates/lifeline-fachmodule/src/helfer` | Helfer-Einladung (Code, Vorgabe 4 h, höchstens 72 h), Einlösen durch die Helfer-App, Bestätigen der Kopplung durch die Einsatzverwaltung, Position der Helfer-App (nur die letzte Position) und Aufträge an die Helfer-App (`auftraege.rs`, `pager.rs`, `push.rs`, ADR-0176), Helfer-Alarm an Gruppen freigeschalteter Geräte (`alarm.rs`, `gruppe.rs`, ADR-0176), Helfergerät mit Org-QR, Antrag, Freischaltung und Geräteschlüssel (`geraet.rs`, ADR-0153), Vermittlung der Helfergeräte vom Hub an das führende ELW (`vermittlung/`: Ausgang bis zur Quittung, Verweise, Entscheide des ELW, Positionspuffer nur im Speicher; Fähigkeit `helfer_vermittlung`, ADR-0153 Nachtrag LLH-2392), stehender Review-Zugang eines Testservers hinter dem Startschalter `--review-zugang-code` (`review_zugang.rs`, ADR-0158) | Routen für Einladung, Einlösen, Bestätigen und Position unter `/api/incidents/{einsatz_id}/…`; `/api/devices/me/tasks…`, `/api/devices/me/push`; `/api/helper-devices…` (Verwaltung, Antrag, Schlüsselrouten aus `HELFERGERAET_ROUTEN`, Alarme unter `/api/helper-devices/me/alarms` und `/api/incidents/{id}/helper-alarms`, Gerätestrom `/api/helper-devices/me/live`); Helferfelder im `SpiegelPaket` des Abgleichs (`crates/lifeline-fuehrung/src/instanz/spiegel/abgleich.rs`); SSE `helfer_auftrag`, `helfer_alarm`, `helfer_alarm_ende`; Deeplinks `lifeline-helfer://anmelden` und `lifeline-helfer://heimat` (Org-QR aus der Weiche `/helfer-org`, LLH-2456) | `crates/lifeline-fachmodule/src/helfer/` |
| `crates/lifeline-fuehrung/src/ortung` | Positionsbaustein: Quelle, Zeitpunkt und eine einzige Schreibstelle für die Position einer Einheit; Aufrufer sind Stab, Helfer-App und die Fahrzeugortung aus dem Einwurf (`uebernahme.rs`) | Rust-API `ortung::…`, keine eigene Route | `crates/lifeline-fuehrung/src/ortung/` |
| `crates/lifeline-fuehrung/src/einsatzakte` | Einsatzakte (LLH-1835): ZIP mit allen Anhängen (bereinigt), den Tabellen von Betroffenen, Tieren und Schäden und einem Inhaltsverzeichnis; Sammeln über die Linker, Bausperre je Einsatz und Server. Das Druckstück der Akte baut der Browser | `GET …/{id}/case-file/attachments.zip`; nutzt `routes::support::anhang_fuer_akte`, `routes::backup::chunk_stream` |
| `crates/lifeline-einsatz/src/einsatz_vorlage` | Org-Katalog „Einsatz-Vorlagen“: Modulsatz, der beim Anlegen Module ausblendet | `/api/incident-templates`; nutzt `einsatz::repo::anlegen_tx` |
| `crates/lifeline-einsatz/src/einsatzrolle` | Org-Katalog eigener Einsatzrollen: Name und Rechtemenge aus dem Katalog `einsatz::recht` mit Katalogstand; eine Zuweisung schreibt Grundstufe und Abzug (`rolle_id`, `rolle_name`, `rechte`) an `einsatz_mitgliedschaft` | Rust-API `einsatzrolle::repo`; Zuweisung über `einsatz::repo::setze_mitgliedschaft` mit `RollenZuweisung::Eigene`; HTTP `/api/incident-roles` (Liste, Katalog, Anlegen, Ändern, Löschen; `src/routes/einsatzrolle.rs`), Zuweisung per `rolle_id` an der Mitgliedschaft |
| `crates/lifeline-fuehrung/src/einsatzabschnitt` | Abschnittsbaum mit Leiter, Fläche und Sprechgruppen; schreibt System-ETB beim Anlegen | `…/{id}/sectors`; Live `abschnitt` |
| `crates/lifeline-einsatz/src/etb` | Einsatztagebuch: Eintragstypen, Einfügen als einzige Stelle, Lesemarke, Zähler | `…/{id}/etb`; Live `etb` |
| `crates/lifeline-einsatz/src/etb_baustein` | Org-Katalog der ETB-Textbausteine, Seed für neue Organisationen | `/api/etb-snippets` |
| `crates/lifeline-fuehrung/src/stichwort` | Org-weite Einsatzstichwort-Vorschläge, koppelbar an Einsatz-Vorlagen | `/api/keyword-suggestions` |

### Lage & Karte

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-fachmodule/src/karte` | Fachebenen-Aggregator (NINA, DWD, PEGELONLINE, KRITIS u. a.), Style-/Tile-Proxy mit SSRF-Schutz, MBTiles, Offline-Karten-Registry und -Download | `/api/map/…`; ruft `karten-service`; Cache in `crates/lifeline-kern/src/cache_db.rs` |
| `crates/lifeline-fuehrung/src/karte_hintergrundbild` | Hochgeladene Hintergrundbilder (PNG/JPEG) mit vier Eckkoordinaten | `…/{id}/map/background-images`; Live `karte_bild` |
| `crates/lifeline-fachmodule/src/karte_fremdebene` | Fremdebenen der Lagekarte (GeoJSON, KML, KMZ aus Datei oder https-Adresse): liest fremde Dateien ohne DTD und ohne Nachladen ein (`einlesen/`), speichert nur normiertes GeoJSON je Ebene (`repo.rs`) und holt eine URL-Ebene beim Lesen höchstens einmal je 60 s nach (`abruf.rs`, über `adapter::ziel`; [ADR-0102](entscheidungen/ADR-0102-geodaten-verlassen-das-system-aus-dem-client-fremde-nur-gepruef-ueber-den-server.md)) | `…/{id}/map/foreign-layers` (Liste, Anlegen, `…/{ebeneId}/data`, PATCH, DELETE); Live `karte_fremdebene`; Org-Schalter `fremdebenen_lan_erlaubt` je Instanz über `PUT /api/org-settings/foreign-layers/lan` (`crates/lifeline-einsatz/src/org/einstellungen.rs`, [ADR-0114](entscheidungen/ADR-0114-der-lan-schalter-der-fremdebenen-gilt-je-instanz.md)) |
| `crates/lifeline-fuehrung/src/karten_ansicht` | Einsatzweit geteilte, benannte Kartenkonfiguration | `…/{id}/map-views`; Live `karten_ansicht` |
| `crates/lifeline-fachmodule/src/lage_snapshot` | Unveränderlicher Stand des vollen Lagebilds als JSON-Dokument | `…/{id}/situation-snapshots`; Live `lage_snapshot` |
| `crates/lifeline-fuehrung/src/lage_zone` | Freie Gefahren- und Absperrzonen als GeoJSON | `…/{id}/zones`; Live `lage_zone` |
| `crates/lifeline-fuehrung/src/freies_zeichen` | Taktische Zeichen ohne Fachobjekt (`zeichen_spec`) | `…/{id}/free-symbols`; Live `freies_zeichen` |
| `crates/lifeline-fuehrung/src/zeichen_begriff` | Eigene Begriffe der Organisation für die Schnellwahl (Kürzel, Suchwörter, `zeichen_spec`), Stammdatenart | `/api/symbol-terms` |
| `crates/lifeline-einsatz/src/gefahr` | Gefahrengebiete aus Zonen mit Gefahrenmatrix und Beurteilung | `…/{id}/hazard-areas`; Live `gefahr` |
| `crates/lifeline-fachmodule/src/geocoding` | Peilung (offline), Reverse-Geocoding und Ortssuche über einen Nominatim-kompatiblen Dienst mit Cache und Drossel | `/api/place-search`, `/api/place-preview`, `…/{id}/place-search`, `…/{id}/place-preview`, `…/{id}/map/place-search` |
| `crates/lifeline-einsatz/src/schaden` | Schadenregister mit Statusmaschine, Kennzahlen, Export und Anhängen | `…/{id}/damages`; Live `schaden` |
| `crates/lifeline-einsatz/src/tier` | Tierregister mit Status, Halterbezug und Anhängen | `…/{id}/tiere`; Live `tier` |
| `crates/lifeline-fachmodule/src/pegel` | Maßgebliche PEGELONLINE-Pegel mit Trend und Vorhersage-Vorschlag | `…/{id}/gauges`; Cache über `karte::cache` |
| `crates/lifeline-fachmodule/src/wetter` | DWD-Warnungen, 24-h-Vorhersage und Messwerte über Bright Sky | `…/{id}/weather` |

### Kräfte & Mittel

Regeln: [frontend/src/kraefte/AGENTS.md](../../frontend/src/kraefte/AGENTS.md) (Client und Server).

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-fachmodule/src/einheit` | Einheiten im Einsatz bilden (auch aus Vorlage oder Nachforderung), zuordnen, Status, Stärke, Einheitstypen | `…/{id}/units`, `/api/unit-types`; Live `einheit` |
| `crates/lifeline-fachmodule/src/einheit_vorlage` | Org-Katalog stehender Einheiten mit Untereinheiten, Fahrzeugen und Stammbesetzung | `/api/unit-templates` |
| `crates/lifeline-fachmodule/src/fahrzeug` | Fahrzeugstamm, Status-Katalog, Disposition und Besatzung im Einsatz | `/api/vehicles`, `/api/vehicle-statuses`, `…/{id}/vehicles`; Live `fahrzeug` |
| `crates/lifeline-fuehrung/src/personal` | Personalstamm, Qualifikationen, Status-Katalog und Disposition | `/api/personnel`, `/api/qualifications`, `/api/personnel-statuses`, `…/{id}/personnel`; Live `personal` |
| `crates/lifeline-fachmodule/src/material` | Materialstamm, Disposition, Aufteilen und Ort im Einsatz | `/api/material`, `…/{id}/material`; Live `material` |
| `crates/lifeline-fachmodule/src/kraefte_disposition.rs` | Gemeinsamer Baustein „disponieren und zuordnen in einer Transaktion“, alles oder nichts mit Gründen je Zeile (422) | genutzt u. a. von `src/routes/einsatz_personal.rs`, `einsatz_fahrzeug.rs`, `einsatz_einheit.rs`, `abloesung.rs`, `crates/lifeline-fachmodule/src/einheit/aus_vorlage.rs`; `AppError::Zeilen` |
| `crates/lifeline-fachmodule/src/kraefte_disposition` | Nur die Tests zu `crates/lifeline-fachmodule/src/kraefte_disposition.rs` (`tests.rs`) | — |
| `crates/lifeline-einsatz/src/entlassung.rs` | Lebenszustand einer Kraft: entlassen oder storniert statt löschen | genutzt von Einheit, Fahrzeug, Personal, Material, Bereitstellungsraum |
| `crates/lifeline-fuehrung/src/status_ruecknahme.rs` | Gemeinsame Prüfung für die Rücknahme eines Statuswechsels (wer, binnen 10 Minuten, seither unverändert) und das Streichen des zugehörigen Zeitachsen-Ereignisses | genutzt von Fahrzeug, Personal, Material, Einheit (`…/status/zuruecknehmen`) |
| `crates/lifeline-fuehrung/src/zeitachse` | Append-only Kräfte-Zeitachse (Alarmierung, Eintreffen, Ablösung, Entlassung), Perioden beim Lesen | `…/{id}/units/timeline`, `…/{id}/personnel/timeline`; feuert `einheit` |
| `crates/lifeline-einsatz/src/helferstunden` | Helferstunden nach dem Abschluss (LLH-2115): je Person die Perioden der Kräfte-Zeitachse ab der Alarmierung, offene bis zum Abschluss, auf volle Minuten wie der Client (gemeinsame Fälle `frontend/src/kraefte/helferstunden.faelle.json`); Vorschau und CSV, gebucht wird noch nicht | `…/{id}/personnel/volunteer-hours`, `…/volunteer-hours/export` (`src/routes/helferstunden.rs`), Lesen im Modul Personal, erst nach dem Abschluss |
| `crates/lifeline-fuehrung/src/abloesung` | Schichten von Einheiten: Fälligkeit beim Lesen berechnet, Vollzug, Vorgaben je Abschnitt; `schichtplan/` der Schichtplan (Soll-Blöcke an Einheit, UHS, Pause, Befunde beim Lesen, LLH-1552) | `…/{id}/reliefs`, `…/reliefs/shift-plan`; Live `abloesung` |
| `crates/lifeline-fuehrung/src/schichtmodell` | Org-Schichtmodelle (Rhythmus oder Wechselzeiten), Kopie am Einsatz | `/api/shift-models` |
| `crates/lifeline-fuehrung/src/einlesen` | Gemeinsames Einlesen von Dateien: Tabellen (CSV/XLSX) und Namens-Vergleichstexte, genutzt vom Schichtplan-Einlesen und vom Stammdaten-Eingang (LLH-1633) | — |
| `crates/lifeline-fachmodule/src/stammdaten_eingang` | Stammdaten-Eingang (LLH-1633): Fahrzeuge, Personal und Qualifikationen aus einer neutralen Datei (CSV/XLSX) lesen (`datei`), über Kennung, Erkennungsmerkmal und Name abgleichen (`abgleich`), Vorschau ohne Schreiben und Übernehmen in einer Transaktion (`repo`); Kennung und Herkunft in `stammdaten_kennung`; nicht für Orgs am Hub (409) | `POST /api/master-data/import/preview`, `POST /api/master-data/import` (Routen in `src/routes/stammdaten_eingang.rs`) |
| `crates/lifeline-fuehrung/src/planung` | Vorplanung ohne Einsatz: Planungen der Organisation mit Posten, Blöcken und Helfern, Befunde und Kennzahlen über die Schichtplan-Prüfung, Löschfrist 90 Tage (LLH-1585); Programmpunkte der Planung (LLH-1583); Übernahme in einen neuen oder laufenden Einsatz über den Übernahme-Kern des Schichtplans, danach schreibgeschützt (LLH-1587), mit den Programmpunkten | `/api/plans`; Org-Live `planung`; `abloesung::schichtplan::uebernahme`, `einsatz::repo::anlegen_tx` |
| `crates/lifeline-fachmodule/src/bereitstellungsraum` | Bereitstellungsräume mit Statusmaschine, Belegung, Eintreffen und Abruf | `…/{id}/staging-areas`; Live `bereitstellungsraum` |
| `crates/lifeline-einsatz/src/staerke.rs` | Taktische Stärke Führer/Unterführer/Mannschaft, Summe berechnet | genutzt u. a. von Fahrzeug, Einheiten-Vorlage, UHS, Verpflegung |
| `crates/lifeline-kern/src/katalog.rs` | Geteilte Grundlagen der Status-Kataloge (Dienststatus, Semantik-Kategorie, TETRA-Betriebsart) | genutzt u. a. von Fahrzeug, Personal, Material, Sprechgruppe, Einheit |

### Betroffene & Betreuung

Regeln: [frontend/src/personen/AGENTS.md](../../frontend/src/personen/AGENTS.md),
[frontend/src/betreuung/AGENTS.md](../../frontend/src/betreuung/AGENTS.md).

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-fuehrung/src/skizze` | Skizzen an der Karte ohne Einsatz (LLH-2583, [ADR-0182](entscheidungen/ADR-0182-skizzen-an-der-karte-ohne-einsatz-liegen-in-eigenen-tabellen-am-konto.md)): benannte Zeichnungen am Konto in `skizze`/`skizze_zone`/`skizze_zeichen`, auf Wunsch für die Organisation geteilt (lesen alle, ändern der Ersteller, löschen auch Admin), nur am Hub; `zugriff` prüft Sicht und Schreibrecht, `repo` legt ab und übernimmt per Kopie in einen laufenden Einsatz (ETB-Eintrag) oder eine Planung | `/api/sketches` mit `…/zones` und `…/free-symbols`, Übernahme `/api/incidents/{id}/sketches/{sid}/transfer` und `/api/plans/{id}/sketches/{sid}/transfer` (`src/routes/skizze.rs`) |
| `crates/lifeline-fuehrung/src/zeichnung` | Gemeinsamer Zeichenkern der reinen Zeichnungen (LLH-2583): Typen, Prüfung und Kreisrechnung für Zonen und freie Zeichen an Planung und Skizze | genutzt von `crates/lifeline-fuehrung/src/planung/karte.rs` und `crates/lifeline-fuehrung/src/skizze`; Routenhilfen `src/routes/zeichnung.rs` |
| `crates/lifeline-fuehrung/src/person` | Betroffene: Sichtung, Verbleib, Transport, Maßnahmen, Verletzungen, Vermisstenabgleich, Anhänge | `…/{id}/persons`, `…/persons/{pid}/…`; Live `person` |
| `crates/lifeline-fuehrung/src/uhs` | Unfallhilfsstellen mit Plätzen, Belegung, Kräften, Grundriss und Anhängen | `…/{id}/uhs`; Live `uhs` |
| `crates/lifeline-fuehrung/src/betreuung` | Evakuierungsbezirke und Betreuungsstellen als Mengen mit append-only Meldereihen; Registrierstelle mit Haushalten und Kostform, namentlich geführte Belegung ([ADR-0017](entscheidungen/ADR-0017-belegung-einer-betreuungsstelle-hat-eine-meldereihe.md)) | `…/{id}/care`, `…/care/positions/{sid}/registrations`, `…/departures`, `…/care/diets`, `…/{id}/evacuation`; Live `betreuung`, `evakuierung`, `person` |
| `crates/lifeline-fachmodule/src/unterkunft` | Richtwerte des Unterkunftsrechners: Basis aus `richtwerte_basis.json`, Werte je Organisation und Einsatz; Rechenkern `rechner` für die Rechner-API (LLH-1524), der den TS-Kern der Oberfläche nachbildet und mit ihm dieselbe Fallsammlung `tests/fixtures/unterkunft/faelle.json` besteht | `/api/accommodation-guidelines`, `/api/org-accommodation-guidelines/{schluessel}`, `…/{id}/accommodation-guidelines`; Rechnung für Fremdsysteme über `crates/lifeline-fachmodule/src/public_api` |
| `crates/lifeline-fuehrung/src/verpflegung` | Verpflegungszeitfenster, erfasster Bedarf, Ausgaben, Stellen und Org-Vorlagen | `…/{id}/catering`, `/api/catering-templates`; Live `verpflegung` |

### Kommunikation & Meldungen

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-einsatz/src/kommunikation` | Gemeinsamer Unterbau: Quittung und Vollzug, polymorphe Bezüge, Auto-Fristen | genutzt von Chat, Erinnerung, Auftrag, Meldung, Nachforderung, Infotelefon |
| `crates/lifeline-fuehrung/src/chat` | Kanäle und Nachrichten je Einsatz, Erwähnungen, Tombstones | `…/{id}/chat/…`; Live `chat` |
| `crates/lifeline-fachmodule/src/erinnerung` | Fristen und Wiedervorlagen, Fälligkeit beim Lesen, Scheduler | `…/{id}/erinnerungen`; Live `erinnerung`, `sofortmeldung` |
| `crates/lifeline-fachmodule/src/auftrag` | Aufträge top-down: Empfänger-Quittung, Vollzug, ETB-Anordnung | `…/{id}/auftraege`; Live `auftrag` |
| `crates/lifeline-fuehrung/src/befehl` | Befehle nach Vorlage (Registry synchron zu `frontend/src/befehle/vorlagen.ts`) | `…/{id}/befehle`; Live `befehl` |
| `crates/lifeline-fachmodule/src/meldung` | Eingehende Meldungen bottom-up: Nachrichtenvordruck, Triage, Korrektur, Lagemeldungen; Vorschläge aus dem Maschinen-Eingang (LLH-2112, [ADR-0113](entscheidungen/ADR-0113-ein-maschinenzugang-liest-und-schreibt-einsatzbezogen-nur-im-freigegebenen-einsatz.md)): Tabelle `meldung_vorschlag`, Übernahme als Meldung, Ablauf nach 12 h, Aufräumen nach 7 Tagen | `…/{id}/meldungen`, `…/{id}/situation/…`, `…/{id}/report-suggestions`; Live `meldung`, `sofortmeldung` |
| `crates/lifeline-fachmodule/src/nachforderung` | Nachforderung von Kräften und Mitteln mit linearem Bedarfsstatus | `…/{id}/nachforderungen`; Live `nachforderung` |
| `crates/lifeline-einsatz/src/benachrichtigung` | Eine Stelle entscheidet Empfänger, schreibt je Empfänger eine Zeile, stellt zu | `/api/notifications`; Live `benachrichtigung`, `org_benachrichtigung` |
| `crates/lifeline-einsatz/src/uebernahme` | „Ich übernehme das“ (LLH-2662): wer sich um eine Meldung, einen Auftrag, eine Ablösung oder eine betroffene Person kümmert, mit Stelle und Frist von 15 Minuten; je Bezug höchstens eine, der Erste gewinnt; setzt und leert den Bearbeiter einer Meldung; jede Handlung am Bezug, auch in seinem Verlauf, setzt die Frist neu und gleicht den Alarm mit seiner Ursache ab (`record_handlung_tx`), nach ihrem Ablauf ruft der Alarm wieder (`ablauf.rs`, [6.8e](06-laufzeitsicht.md#68e-übernahme-läuft-ab-der-alarm-ruft-wieder)) | `…/{id}/takeovers`, `…/{uid}/extend`, `…/{uid}/return` (`src/routes/uebernahme.rs`); sendet das Live-Ereignis des Bezugs (`meldung`, `auftrag`, `abloesung`, `person`) |
| `crates/lifeline-einsatz/src/uebung` | Übung und Übungsuhr des Trainingsmodus (LLH-2715, [ADR-0205](entscheidungen/ADR-0205-uebungsregie-im-server.md)): je Einsatz der Art Übung höchstens eine offene Übung (vorbereitet, läuft, angehalten, beendet), Uhr als Stand plus Startzeitpunkt ohne Takt; der Prüfpunkt `check_uebungseinsatz` baut das Merkmal `Uebungseinsatz`, das jede schreibende Funktion nimmt; Artwechsel und Abschluss beenden die Übung. Die Uhr schreibt jeden Wechsel in `uebung.uhr_verlauf` (`uebung::uhr`); die Auswertung (`uebung::auswertung`, LLH-2724) rechnet daraus je Einlage und je Meldung gespielter Stellen Übungszeiten für Eingang, Erfasst, Gesichtet, Bearbeitung und Erledigt (Zeitstempel an jeder Meldung, Migration 0503) und prüft die erwarteten Reaktionen nach Regeln; die Regie hängt „Erfasst“ um und setzt Reaktionen von Hand | `/api/incidents/{id}/exercise` (`src/routes/uebung.rs`), Recht `incident:exercise`; gelesen über den Einsatzkopf (`EinsatzAnzeige.exercise`); Auswertung `/api/incidents/{id}/exercises`, `…/exercises/{uid}/evaluation` (lesbar auch nach Abschluss und am Spiegel) |
| `crates/lifeline-fachmodule/src/uebung` | Takt der Regie (LLH-2717): alle 2 s je laufender Übung die fälligen digitalen Einlagen als Meldung einspielen (`einlage::faellige_einspielen`, Erfasser das Regie-Konto aus `uebung::spieler::konto`), danach der Takt der gespielten Stellen (`uebung::spieler::takt`); Zustellung über `meldung::live_publikation_sicherstellen` | `/api/incidents/{id}/exercise/injects`, `…/self-run` (`src/routes/uebung.rs`); Live `einsatz`, `meldung` |
| `crates/lifeline-einsatz/src/web_push` | Web Push bei geschlossenem Tab, nur mit `--web-push`, RFC-8291-Verschlüsselung | `/api/web-push`; aus `benachrichtigung::melden` |
| `crates/lifeline-fachmodule/src/ios_push` | iOS-Push über das Push-Relais, nur mit `--ios-push`: Anmeldungen je Konto und Gerät, Klartext wie `GET /api/notifications/{id}`, AES-256-GCM je Gerät, Relais-Client mit Selbstanmeldung | `/api/ios-push` (`src/routes/ios_push.rs`); aus `benachrichtigung::melden`; `POST /v1/server`, `/v1/senden` am Relais |
| `crates/lifeline-einsatz/src/android_push` | Meldungen der Android-App bei geschlossener App (ADR-0197): Anmeldungen je Konto und Gerät mit Geheimnis, Verteiler aus `benachrichtigung::zustellen`, Klartext wie iOS-Push | `/api/android-push` (`src/routes/android_push.rs`), Gerätestrom `GET /api/android-push/live`; aus `benachrichtigung::zustellen` |
| `crates/lifeline-fachmodule/src/externe_stelle` | Org-Katalog externer Stellen als Vorschlagsquelle (Speicherform Text), mit Kanaladressen je Stelle (`kanal`: Mailadresse, Faxnummer in E.164 mit `normalize_fax`, Matrix-Raum, geprüft mit `normalize_matrix`, oder Threema-ID mit `normalize_threema`) | `/api/external-agencies`, `…/{id}/channels` |
| `crates/lifeline-fachmodule/src/ausgang` | Ausgangskorb für Nachrichten an Menschen (LLH-2093, [ADR-0104](entscheidungen/ADR-0104-nachrichten-an-menschen-gehen-nur-ueber-den-ausgangskorb.md)): Tabelle `ausgang` (ein Versand je Adresse, Schnappschuss von Betreff und Text), Zustandsmodell mit Wiederholfenster, Nachricht aus der freigegebenen Fassung (`nachricht`), PDF des Ausgangs für Fax und Mail-Anhang (`pdf`, LLH-2095, [ADR-0110](entscheidungen/ADR-0110-ein-pdf-entsteht-am-server-nur-fuer-den-ausgang.md)), Lauf mit Zustellern je Kanal (`lauf`, `zusteller`: die kanalneutrale `Zustellerwahl` gibt E-Mail an `SmtpZusteller`, Matrix an `zusteller::matrix`, LLH-2094, [ADR-0107](entscheidungen/ADR-0107-matrix-ist-ein-kanal-des-ausgangskorbs-verschluesselt-mit-einem-speicher-je-anbindung.md), Threema an `zusteller::threema`, LLH-2096, [ADR-0112](entscheidungen/ADR-0112-threema-ist-ein-kanal-des-ausgangskorbs-nur-e2e-mit-gemerktem-schluessel.md); Fax über sipgate samt Abfrage bis „zugestellt“), der ohne Datenbankverbindung zustellt und Ergebnis samt ETB-Eintrag in einer Transaktion schreibt; gesendete Teile eines Matrix- oder Threema-Versands stehen in `ausgang_teil`, gemerkte Threema-Schlüssel je Org in `org_threema_schluessel` | `POST …/{situation-reports,orders,resource-requests}/{id}/deliveries`, `GET …/deliveries`, `POST …/deliveries/{did}/retry` (`src/routes/ausgang.rs`), `LiveEvent::Ausgang` |

### Führungsorganisation

Regeln: [frontend/src/infotelefon/AGENTS.md](../../frontend/src/infotelefon/AGENTS.md),
[frontend/src/fernmeldewesen/AGENTS.md](../../frontend/src/fernmeldewesen/AGENTS.md),
[frontend/src/fuehrung/AGENTS.md](../../frontend/src/fuehrung/AGENTS.md),
[frontend/src/lagebesprechung/AGENTS.md](../../frontend/src/lagebesprechung/AGENTS.md).

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-fachmodule/src/fernmeldewesen` | Kommunikationsplan, Fernmeldeskizze und Fassungen der Pläne (eingefroren beim Ausgeben, [ADR-0183](entscheidungen/ADR-0183-eine-fassung-der-fernmeldeplaene-friert-ihre-quellen-auf-dem-server-ein.md)) des Moduls Fernmeldewesen | `…/{id}/staff/comms-plan`, `…/{id}/staff/comms-sketch`, `…/{id}/staff/comms-editions`; Live `fernmeldewesen` |
| `crates/lifeline-einsatz/src/fuehrung` | Geschlossener Katalog der Führungsfunktionen (FwDV 100) mit Org-Labels, Sachgebiete S1–S6 | `/api/command-roles`, `/api/org-command-roles/{funktion}` |
| `crates/lifeline-fuehrung/src/lagebesprechung` | Termin, Abschluss mit Entschluss und Verlauf, eigenes Modul | `…/{id}/briefing`, `…/{id}/briefings`; Live `lagebesprechung` |
| `crates/lifeline-fuehrung/src/ortung` (Fahrzeugortung) | Ortung aus dem Einwurf (LLH-2091, [ADR-0103](entscheidungen/ADR-0103-ortung-uebernimmt-positionen-nur-fuer-gekoppelte-fahrzeuge-laufender-einsaetze.md)): Kopplung eines Einsatzfahrzeugs an eine Kennung eines Einwurf-Zugangs (`kopplung.rs`, Tabelle `ortung_kopplung`, Kandidatenliste aus `position_letzte` ohne Koordinaten, nur mit Org-Schalter „Ortung im Einsatz“) und Übernahme der eingeworfenen Position in das gekoppelte Fahrzeug (`uebernahme.rs`, über den Positionsbaustein mit Quelle `einwurf`, Drossel 15 s mit einem Nachlauf); über den Hub (`fern.rs`, LLH-2119, [ADR-0109](entscheidungen/ADR-0109-hub-liefert-positionen-nur-fuer-kennungen-die-das-fuehrende-elw-gekoppelt-hat.md)): der Hub beantwortet die Ortungsanfragen des ELW im Spiegelabgleich, das ELW übernimmt die Positionen gekoppelter Hub-Kennungen; über eine Direktkopplung zweier ELW (LLH-2144, [ADR-0115](entscheidungen/ADR-0115-ueber-eine-direktkopplung-liefert-das-elw-mit-dem-einwurf-zugang-positionen-nur-fuer-kennungen-die-das-fuehrende-elw-gekoppelt-hat.md)) fragt und antwortet jede Seite, es liefert das ELW mit dem Einwurf-Zugang an das führende; angestoßen vom Einwurf in `crates/lifeline-fachmodule/src/public_api/einwurf/routen.rs`, beendet von Entlassen, Stornieren, Ablehnen und Abschluss (`crates/lifeline-fachmodule/src/fahrzeug/disposition_repo.rs`, `crates/lifeline-einsatz/src/einsatz/repo.rs`) | `/api/incidents/{id}/vehicles/{ef_id}/tracking` (GET, PUT, DELETE), `…/tracking/candidates` (`src/routes/ortung.rs`); Org-Schalter `ortung_im_einsatz` in `/api/org-settings` (ADR-0101); Live `fahrzeug` |
| `crates/lifeline-fuehrung/src/programmpunkt` | Programmpunkte der Veranstaltung (Ablauf), Quelle der nächsten Marken und des Lagemonitors | `…/{id}/agenda-items`, Feld `programm` von `…/{id}/situation-monitor`; Live `einsatz` |
| `crates/lifeline-fachmodule/src/lagebericht` | Lageberichte nach Vorlage (Registry synchron zu `frontend/src/lageberichte/vorlagen.ts`); `vorformulieren` lässt Abschnitte mit Quelle über die Anbindung `sprachmodell` vorformulieren (ADR-0178) | `…/{id}/lageberichte`; Live `lagebericht` |
| `crates/lifeline-fuehrung/src/vorlagendokument` | Gemeinsamer Kern von Befehl und Lagebericht: Entwurf, Freigabe als ETB-Snapshot, Fortschreibung, Anlagen, Verteiler | von `crates/lifeline-fuehrung/src/befehl`, `crates/lifeline-fachmodule/src/lagebericht` genutzt |
| `crates/lifeline-fuehrung/src/infotelefon` | Bürgertelefon, eigenes Modul `infotelefon`: Anrufprotokoll mit Rückrufbedarf | `…/{id}/staff/info-line`; Live `infotelefon` |
| `crates/lifeline-fuehrung/src/sprechgruppe` | TETRA-Sprechgruppen im Stamm und einsatzlokal, Zuordnung zu Zielen | `/api/talk-groups`, `…/{id}/talk-groups` |

Die Führungsstelle eines Einsatzes liegt in `crates/lifeline-fachmodule/src/einsatz` (`fuehrungsstelle.rs`, Routen
`…/{id}/command-post`).

### Geräte

Regeln: [frontend/src/geraet/AGENTS.md](../../frontend/src/geraet/AGENTS.md).

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-fuehrung/src/geraet` | Gerätekopplung per Code, Gerätekonto, Funktionsansicht, Stellenbindung, Routen-Whitelist | `…/{id}/devices`, `POST /api/devices/pair`, `…/{id}/situation-monitor` |
| `crates/lifeline-fachmodule/src/dokument/eingang` | Dokumenten-Eingang (LLH-2292, [ADR-0173](entscheidungen/ADR-0173-externe-laden-ueber-einen-wechselnden-qr-code-ohne-konto-in-den-dokumenten-eingang.md)): Eingänge vor der Ablage (Tabelle `dokument_eingang`, je Eingang ein Anhang mit Linker), QR-Anzeigen und ihre Codes (nur als Hash, instanzlokal), Extractor `EingangZugriff` für Externe ohne Konto; Übernahme legt in einer Transaktion ein Dokument an | `…/{id}/document-inbox` (Liste, Ablegen, Datei, `accept`, `discard`, `displays`), `GET`/`POST /api/external/v1/document-inbox` (Bearer) |
| `crates/lifeline-fuehrung/src/lagebild_extern` | Lagebild für Externe (LLH-1496): Link je Empfänger ohne Konto (Schlüssel nur als Hash), Stufen „Lagebild“ und „Öffentlich“, Ablauf und Widerruf, Protokoll je Öffnung ohne IP; Extractor `LagebildZugriff` für den Abruf, `KartenZugriff` öffnet den Karten-Proxy für Sitzung oder gültigen Link; gilt nur an der ausgebenden Instanz (aus dem Spiegel ausgenommen) | `…/{id}/situation-picture-shares`, `GET /api/external/v1/situation-picture` (Bearer) |
| `crates/lifeline-fachmodule/src/lagemonitor.rs` | Verdichtetes Lagebild der Lagemonitore (Betroffene, Kräfte, UHS, Zonen, Alarme, Karte) für `GET /api/incidents/{id}/situation-monitor`, den Lagebild-Link und die Lage der öffentlichen API; seit LLH-2698 im Fach-Crate, `routes::lagemonitor` gibt es weiter | `verdichte`, `alarm`, `lagebild` |
| `crates/lifeline-fachmodule/src/alarmuebernahme` | Alarmübernahme (LLH-1192, [ADR-0198](entscheidungen/ADR-0198-alarmmeldungen-werden-einsatzvorschlaege-einsaetze-legt-ein-mensch-an.md)): Alarmmeldungen aus Einwurf und signierter Route werden Einsatzvorschläge, über die ein Mensch entscheidet. Normalform (`normalform`, streng für die signierte Route, nachsichtig für den Einwurf), Profile der Absender BOSWatch, Fireboard und FE2 samt XML-Lesen und Entfernen des FE2-Geheimnisses (`profil`), Umrechnung von UTM und Gauß-Krüger nach WGS 84 (`koordinate`), Vorschläge mit Nachtrag, Ende, Reihenfolge, Hinweis auf frühere Meldungen, Annehmen, Verknüpfen, Verwerfen, Probealarm und Löschlauf (`repo`), zugesagte Veranstaltungen eines Adapters als Vorschläge (`veranstaltung`); Deutung je Meldung in `alarmmeldung.deutung`, Hinweis `einsatzvorschlag` und Live-Ereignis `einsatzvorschlaege` nach dem Commit | `POST /api/v1/alarms` (`crates/lifeline-fachmodule/src/public_api/alarme.rs`), Einwurf `…/intake/{schluessel}/alarm`; `/api/incident-suggestions`, `…/{id}`, `…/{id}/link`, `…/{id}/discard` (`src/routes/einsatzvorschlag.rs`); Annehmen über `POST /api/incidents` mit `einsatzvorschlag_id`; `PATCH /api/admin/intake-credentials/{id}` (Profil, Freigabe), `…/{id}/test-alarm` |
| `crates/lifeline-fachmodule/src/public_api` | Öffentliche API für Fremdsysteme unter `/api/v1/` (LLH-1653, [ADR-0193](entscheidungen/ADR-0193-fremdsysteme-signieren-hybrid-mit-ed25519-und-ml-dsa-65.md)): Router und OpenAPI-Dokument entstehen zusammen (`utoipa-axum`), Fehler `{error, code}` mit stabilem Code (`ApiError`, `ErrorCode`), Schichten für `code` und `no-store`, Body-Grenze 64 KiB vor jedem Handler. Maschinenzugang (LLH-1652): Extractor `MachineClient` (Signatur, Widerruf, Ablauf, Drosselung, Scope), Repo der Zugänge, Codes, `jti` und Abrufe, Kommando `lifeline-hub zugang`. Lage für Fremdsysteme (LLH-1638, [ADR-0113](entscheidungen/ADR-0113-ein-maschinenzugang-liest-und-schreibt-einsatzbezogen-nur-im-freigegebenen-einsatz.md)): `lage` baut das Lagebild aus der Verdichtung des Lagemonitors in eigenen v1-Schemas, `freigabe` hält, welchen Einsatz ein Zugang liest oder beschickt (höchstens einen, nicht gespiegelt). Meldungsvorschläge (LLH-2112): `meldung_vorschlag` nimmt `POST /api/v1/report-suggestions` mit Scope `meldungen:write` an; als einziger Zugang gilt er auch an einer bei einem Hub gemeldeten Instanz. Einwurf für Absender ohne Signatur (LLH-1654, [ADR-0023](entscheidungen/ADR-0023-absender-ohne-signatur-werfen-ueber-einen-einwurf-zugang-ein.md), `crates/lifeline-fachmodule/src/public_api/einwurf/`): Schlüssel `llh_ew_` im Pfad, Prüfreihenfolge in `einwurf/routen.rs`, Ablage der Alarmmeldungen (roh, mit Doppelerkennung) und der letzten Position je Kennung in `einwurf/ablage.rs`, Maskierung des Protokollpfads. Webhooks (LLH-1656, [ADR-0046](entscheidungen/ADR-0046-webhooks-sind-mit-dem-instanzschluessel-signiert-und-gehen-nur-an-gepruefte-adressen.md), `crates/lifeline-fachmodule/src/public_api/webhook/`): zweiter Leser der Outbox, ein Hintergrundlauf (`lauf`) stellt je Webhook der Reihe nach zu, `ziel` prüft Adressen und hält die Auflösung fest, `zustand` rechnet Backoff und Anhalten, `repo` hält Cursor, Störung und Verlauf. Rechner-API Unterkunft und Zelte (LLH-1524, `rechner`): eigene Wire-Formen, strenge Prüfung der Anfrage (400 je Feld, 422 im Zusammenhang), Richtwerte Anfrage vor Einsatz vor Organisation vor Basis, der Einsatz nur über `freigabe` (LLH-1856) | `GET /api/v1/openapi.json`, versioniert als `docs/api/public-v1.json`; `POST /api/v1/access/redeem`, `GET /api/v1/me`, `GET /api/v1/instance/jwks.json`, `GET /api/v1/situation`; `POST /api/v1/report-suggestions`; `POST /api/v1/alarms` (Alarmübernahme, `crates/lifeline-fachmodule/src/alarmuebernahme`); `POST /api/v1/calculators/accommodation`, `GET /api/v1/calculators/accommodation/reference-values` (Scope `rechner:use`, optional `einsatz_id`); `GET`/`POST /api/v1/intake/{schluessel}/alarm` und `…/position`; Verwaltung über `/api/admin/integrations` (`src/routes/anbindungen.rs`, Webhook `…/{id}/webhook` in `src/routes/anbindungen_webhook.rs`) und `/api/admin/intake-credentials` (`src/routes/einwurf_zugaenge.rs`), Freigabe durch die Einsatzverwaltung über `…/{id}/anbindungen` (`src/routes/einsatz_anbindungen.rs`) |
| `crates/lifeline-fachmodule/src/adapter` | Adapter-Rahmen (LLH-2017, [ADR-0077](entscheidungen/ADR-0077-geheimnisse-der-adapter-liegen-nur-verschluesselt-und-adapter-rufen-nur-ueber-den-rahmen-ab.md)): Anbindungen, die Lifeline Hub selbst abruft. `geheimnis` verschlüsselt Geheimnisse mit age an den Schlüssel aus Umgebung oder Datei und liest während eines Schlüsselwechsels auch mit dem alten, `art` beschreibt eine Adapterart (Plätze, Felder, Abruf in zwei Phasen) und das Verzeichnis der Arten, `ziel` ist der einzige Weg nach draußen (Zielschutz der Webhooks, keine Weiterleitung, Deckel), `lauf` ruft im Hintergrund ab und schlüsselt beim Start auf den neuen Schlüssel um, `live` gibt den Zugang eines Adapters für einen einzelnen Abruf außerhalb des Laufs heraus ([ADR-0098](entscheidungen/ADR-0098-adapter-rufen-fuer-ihre-eigenen-routen-auch-ausserhalb-des-laufs-ab.md)), `zustand` rechnet Wartezeit und Anhalten, `repo` hält Adapter, Geheimnisse und Verlauf. `smtp` ist ein kleiner SMTP-Client (tokio-rustls, Zielschutz), `smtp_art` die Art `smtp` (LLH-2093) als erste mit Versandweg (`lauf::zugang_fuer_versand`), `sipgate` der Client für die REST-API von sipgate (Fax senden, Stand abfragen, Zugang prüfen) und `sipgate_fax_art` die Art `sipgate_fax` (LLH-2095). `matrix` hält je Anbindung einen `matrix_sdk::Client` mit verschlüsseltem Schlüsselspeicher unter `matrix/` (E2EE, gepatchtes `vendor/matrix-sdk-sqlite`, [ADR-0108](entscheidungen/ADR-0108-rusqlite-nur-transitiv-fuer-den-speicher-des-matrix-sdk.md)), `matrix_art` die Art `matrix` (LLH-2094), deren Lauf nur die Verbindung prüft, `threema` den schlanken Client des Threema Gateway mit eigener E2E-Verschlüsselung (`threema::krypto`, LLH-2096) und dem Lesen seines Callbacks (`threema::callback`, MAC und Zustellbestätigung, LLH-2159) und `threema_art` die Art `threema`, deren Lauf Zugang, Schlüssel und Guthaben prüft. `sprachmodell` ruft ein OpenAI-kompatibles Sprachmodell für eine Route über `live` (Naht `Weg` im Rahmen), `sprachmodell_art` die Art `sprachmodell`, deren Lauf nur die Modelliste abfragt (LLH-2308, [ADR-0178](entscheidungen/ADR-0178-ein-sprachmodell-formuliert-lageberichtsabschnitte-nur-aus-dem-faktenblatt-und-nur-als-gekennzeichneten-entwurf.md)). Produktive Arten: `suchlage` und `hls_adresse` (`crates/lifeline-fachmodule/src/drohne`), `veranstaltungen_abruf` (`crates/lifeline-fachmodule/src/veranstaltung_extern`), `smtp`, `sipgate_fax`, `matrix`, `threema`, `sprachmodell` | Verwaltung über `/api/admin/adapter` (`src/routes/adapter.rs`); Konfiguration `LIFELINE_GEHEIMNIS_SCHLUESSEL`, `…_DATEI`, `…_ALT`, `…_ALT_DATEI` |
| `crates/lifeline-kern/src/basis32.rs` | Crockford-Base32 und Base64url der Instanzkopplung: Fingerabdrücke zum Abgleich am Bildschirm und Schlüssel auf der Leitung; seit LLH-2699 im Kern, weil auch Unterschriftsschlüssel in Fach A sie brauchen | genutzt von `crates/lifeline-fuehrung/src/instanz` und `crates/lifeline-einsatz/src/auth/unterschrift` |
| `crates/lifeline-kern/src/age_schluessel.rs` | Eine Stelle für die klassischen X25519-Schlüssel von age (LLH-2637): `Empfaenger` und `neue_identitaet()` kapseln die in age 0.13 als veraltet markierten Typen hinter Feature `legacy`, damit ein Umstieg auf Post-Quanten-Empfänger (LLH-2638) an einer Stelle beginnt | genutzt von `crates/lifeline-fachmodule/src/adapter`, `crates/lifeline-einsatz/src/backup`, `crates/lifeline-fachmodule/src/config`, `crates/lifeline-fachmodule/src/einsatz/archiv`, `crates/lifeline-fuehrung/src/instanz/stammdaten` und `crates/lifeline-einsatz/src/org/archiv_empfaenger` |
| `crates/lifeline-fachmodule/src/drohne` | Drohnenbild über Suchlage (LLH-2116): neutraler Vertrag einer Drohnenquelle (`vertrag`: Fluggeräte, Karte, Videos, Fotos mit eigenen Kennungen ohne Seriennummern), Übersetzung aus Suchlage `lagemonitor/v1` (`suchlage`), reines Livebild aus einer HLS-Adresse etwa eines MediaMTX im LAN (`hls`, LLH-2110, [ADR-0105](entscheidungen/ADR-0105-adapter-rufen-http-nur-zu-privaten-ip-literalen.md)), Playlist-Umschreibung und Bündel des Livebilds (`video`). Hält nichts in der Datenbank außer der Zuschaltung je Einsatz | genutzt von den Adapterarten „suchlage“ und „hls_adresse“ (`crates/lifeline-fachmodule/src/adapter`) |
| `crates/lifeline-fachmodule/src/veranstaltung_extern` | Veranstaltungen aus einer Fremdanwendung (LLH-2097): Adapterart `veranstaltungen_abruf` (`art`) ruft den neutralen Vertrag „Veranstaltungen-Abruf v1“ ab, `vertrag` prüft ihn mit seinen Grenzen (alles oder nichts), `repo` hält je Adapter jede Veranstaltung mit ihrem letzten Stand in `veranstaltung_extern` (Fingerabdruck, `entfernt` für Verschwundene, Löschung 14 Tage nach dem Ende). Kennt keine liefernde Anwendung beim Namen | `GET <basis_url>/api/abruf` ausgehend über `crates/lifeline-fachmodule/src/adapter` ([`docs/schnittstellen/veranstaltungen-abruf.md`](../schnittstellen/veranstaltungen-abruf.md)); Löschung im Purge-Lauf (`crates/lifeline-fachmodule/src/einsatz/purge_scheduler.rs`) |
| `crates/lifeline-fuehrung/src/instanz` | Instanzkopplung (LLH-1490): Identität und Ed25519-Schlüssel der Instanz, Kopplungscode, signierte Anfragen und Antworten, Extractor `GekoppelteInstanz`, Melden im Hintergrund, Widerruf ([ADR-0192](entscheidungen/ADR-0192-maschinen-weisen-sich-mit-schluesselpaar-aus-instanzen-hybrid-ausser-beim-einwurf.md)); `crates/lifeline-fuehrung/src/instanz/stammdaten` verteilt die Stammdaten einer Org von der erreichten zur meldenden Instanz (LLH-1493: Änderungslog und Schreibschutz per Trigger, Nachlieferung mit jeder Meldung, Kontogeheimnisse mit age); `crates/lifeline-fuehrung/src/instanz/fuehrung` hält je Einsatz die führende Instanz mit Epoche, tauscht die Akten in der Meldung und richtet den Spiegel danach aus: wer nicht führt, hält den Einsatz als Spiegel (LLH-1491, LLH-1641, LLH-1678, [ADR-0044](entscheidungen/ADR-0044-ueber-eine-direktkopplung-gibt-keine-seite-ohne-beweis-und-einsatzleitung-ab.md)); `crates/lifeline-fuehrung/src/instanz/spiegel` hält Einsätze einer gekoppelten Instanz als Spiegel in denselben Tabellen (LLH-1492, [ADR-0018](entscheidungen/ADR-0018-ein-einsatz-wird-als-spiegel-in-denselben-tabellen-gehalten.md)): Beschreibung der Tabellen und Trigger-Generator (`art`, `schema`), Liefern und Übernehmen über den Stand im Änderungslog `einsatz_aenderung`, Anhänge auf Abruf (`anhang`), Anträge am Spiegel und Ausführen beim Führer (`antrag`), eigener Takt (`takt`); Direktkopplung vor Ort (LLH-1497, [ADR-0029](entscheidungen/ADR-0029-eine-direktkopplung-beglaubigt-das-tls-zertifikat-per-signierter-aussage.md)): Art der Kopplung und ihre Flüsse (`InstanzKopplungArt::traegt`), Regel des Führungswechsels (`wechselregel`), beglaubigtes TLS-Zertifikat (`zertifikat`), LAN-Entdeckung per mDNS (`entdeckung`), Ursprungskennung der Stammdaten (`stammdaten::herkunft`, `spiegel::abbildung`) | `/api/admin/instance/…`, `/api/incidents/{id}/command/…`, `GET /api/instance/master-data/origin`, `POST /api/instance/pair`, `POST /api/instance/check-in`, `POST /api/instance/mirror`, `POST /api/instance/certificate` (signiert); `GET /api/admin/instance/lan`; `GET /api/incidents/{id}/requests`, `DELETE …/antraege/{antrag_id}`, `GET /api/requests/rejected`, `DELETE /api/requests/rejected/{antrag_id}` (LLH-1648, nach der Verwahrung); Unterschriftsschlüssel in `crates/lifeline-einsatz/src/auth/unterschrift` |

### Auth & Organisation

Regeln: [frontend/src/auth/AGENTS.md](../../frontend/src/auth/AGENTS.md) (Client und Server).

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-einsatz/src/auth` | Passwort, TOTP, WebAuthn, OIDC, Hüllen-Anmeldung (PKCE), Sitzungen, Drosseln, Anmelde- und Admin-Spur, Benutzerverwaltung, Unterschriftsschlüssel der Org-Admins (`unterschrift`, LLH-1490) | `/api/auth/…`, `/api/users`, `/api/access-log/…` |
| `crates/lifeline-einsatz/src/org` | Org-Einstellungen, Modul-Vorgaben, Logo, Aufbewahrungsfristen je Kategorie, Archiv-Schlüssel mit Schlüsselprobe | `/api/organization`, `/api/org-settings`, `/api/org-module-settings`, `/api/org-archive-keys` |
| `crates/lifeline-einsatz/src/benutzer_einstellungen` | Schlüssel/Wert-Fach je Benutzer mit Whitelist (erster Nutzer: Sprungpalette) | `/api/user-settings` |

### Aufbewahrung & Dokumente

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `crates/lifeline-einsatz/src/anhang` | Generische Anhänge als BLOB in SQLite: Allowlist, 25 MiB, Scan, Vorschaubilder, Audit | `…/{id}/anhaenge`; von ETB, Person, Tier, Schaden, UHS, Dokument genutzt |
| `crates/lifeline-fachmodule/src/dokument` | Dokumentenablage eines Einsatzes mit Kategorie und Bezug, Bytes in `anhang` | `…/{id}/dokumente`; Live `dokument` |
| `crates/lifeline-einsatz/src/aufbewahrung` | Lesender Archivpfad des Org-Admins: Übersicht, pseudonyme Archivakte, Wiederherstellen, Schwärzungsantrag, Download des verschlüsselten Archivs | `/api/retention` |
| `crates/lifeline-einsatz/src/backup` | Konsistente Sicherung (auch verschlüsselt mit `age`), Download, Restore, Scheduler | `GET /api/backup`, CLI `backup`/`restore` |
| `crates/lifeline-kern/src/storno.rs` | Soft-Delete einer Zeile genau einmal, mit 404/409-Semantik | von den Fachmodulen genutzt |
| `crates/lifeline-kern/src/feld_cas.rs` | Feldvergleich beim Speichern (`erwartet`): Altwerte je Feld gegen den Stand prüfen, 409 bei fremder Änderung, 422 bei unvollständigem Paar | genutzt von Einsatzkopf, Einheit, Führungsstelle, Personendaten |

### Plattform & Infrastruktur

| Pfad | Zweck | Schnittstellen |
| --- | --- | --- |
| `src/main.rs` | Start: Konfiguration, DB, Migrationen, Scheduler, TLS, Server, Herunterfahren | Binary `lifeline-hub` |
| `src/lib.rs` | Modulbaum des Crates; Fassade, die die Module von `crates/lifeline-kern` unter ihrem alten Namen weitergibt | — |
| `crates/lifeline-fachmodule/src/migrationen_tests.rs` | Migrationstests, die Fachkonstanten brauchen; die übrigen stehen im Kern (`crates/lifeline-kern/src/db/tests.rs`) | nur `cfg(test)` |
| `crates/lifeline-fachmodule/src/config.rs` | CLI- und ENV-Konfiguration (`clap`), maskierte Geheimnisse, Subkommandos | `LIFELINE_*`-Variablen |
| `crates/lifeline-fuehrung/src/lizenz.rs` | Lizenztext aus `LICENSE`, eingebettet; Hinweis bei `--help` und jedem Start, Volltext beim ersten Start | Subkommando `lifeline-hub lizenz` |
| `src/app.rs` | Router mit allen Routen und Layern, statischer Fallback | `build_router`, `build_router_mit` |
| `crates/lifeline-fachmodule/src/app_zustand.rs` | `AppState` und die Grenzen der Anfragekörper, damit Fachmodule ihn ohne das Web-Crate kennen (LLH-2698) | `src/app.rs` gibt ihn unter altem Pfad weiter |
| `src/routes` | HTTP-Handler je Ressource, gemeinsame Helfer in `crates/lifeline-fachmodule/src/routen_support.rs` (hier als `routes::support`); `client_fehler.rs` nimmt den Absturzbericht des Clients an und schreibt ihn nur gedrosselt ins Log ([Kapitel 8](08-querschnittliche-konzepte.md), Abschnitt 8.30); `threema_callback.rs` nimmt Empfangs- und Lesebestätigungen des Threema Gateways ohne Sitzung an, geprüft per MAC (LLH-2159, [ADR-0177](entscheidungen/ADR-0177-threema-bestaetigungen-kommen-nur-ueber-den-signierten-callback-und-aendern-nur-versaende-an-den-absender.md)) | alle `/api`-Routen, darunter `POST /api/client-errors` und `POST /api/integrations/{adapter_id}/threema-callback` |
| `crates/lifeline-kern/src/extract.rs` | Extractors mit `{error}`-Vertrag (`JsonBody`, `PfadParam`) und Quell-IP hinter vertrauten Proxys | von allen Handlern genutzt |
| `crates/lifeline-kern/src/error.rs` | `AppError` → JSON `{ "error": … }` mit Statuscode, Zeilenfehler (422) | Statuscode-Konvention in `src/AGENTS.md` |
| `crates/lifeline-kern/src/db.rs` | SQLite-Pool (WAL, Foreign Keys, `secure_delete`), Migrationen, Test-Pools | `connect`, `migrate` |
| `crates/lifeline-kern/src/db` | Physisches Überschreiben geschwärzter Werte, LIKE-Suche der Listen | `db::suche::like_muster` |
| `crates/lifeline-kern/src/tx.rs` | Schreibtransaktion mit `BEGIN IMMEDIATE` und Busy-Retry | Makro `write_retry!` |
| `crates/lifeline-einsatz/src/live` | Broadcast je Einsatz mit Replay-Ring, Org-Kanal, Stromgrenzen | `LiveHub`, `LiveEvent`, `OrgLiveEvent` |
| `src/api_doc.rs` | OpenAPI-Schemas als Quelle der Frontend-Typen | `frontend/src/api/types.generated.ts`, `scripts/check-typ-codegen.sh` |
| `src/static_files.rs` | Eingebettetes Frontend, MIME, Cache-Header, App-CSP je Modus, `sw.js` im Notausgang, SPA-Fallback | Router-Fallback |
| `crates/lifeline-fuehrung/src/schutzkoepfe.rs` | Werte der Schutzköpfe (Rahmenschutz, Referrer-Policy, HSTS, App-CSP und ihr Modus) und die Schicht `no-store` für `/api/` (LLH-2191, LLH-2234, [ADR-0127](entscheidungen/ADR-0127-die-app-csp-gilt-scharf-verstoesse-gehen-gedrosselt-ins-log-ein-schalter-stellt-auf-report-only-zurueck.md)) | Schichten in `src/app.rs`, `src/static_files.rs` |
| `crates/lifeline-fuehrung/src/origin_check.rs` | Herkunftsprüfung: schreibende Browseranfragen einer anderen Seite enden vor dem Routing mit 403 (Fetch Metadata, Rückfall `Origin` gegen `Host`; LLH-2190, [ADR-0141](entscheidungen/ADR-0141-schreibende-browseranfragen-fremder-seiten-und-eingebettete-abrufe-mit-wirkung-enden-mit-403.md)) | Schicht in `src/app.rs`; GET-Routen mit Wirkung über `extract::SameOriginRequest` |
| `crates/lifeline-kern/src/cache_db.rs` | Eigene SQLite-Datei für Nachschlage-Caches, getrennt vom operativen Writer | genutzt von `crates/lifeline-fachmodule/src/karte`, `src/routes/pegel.rs`, `wetter.rs`, `ort_vorschau.rs` |
| `crates/lifeline-kern/src/owner_only.rs` | Dateien und Verzeichnisse nur für das Konto des Servers (0600/0700), Warnung bei offenen Rechten, umask beim Start (LLH-2189) | Datenbank, Sicherungen, Akte-ZIP, TLS-Schlüssel |
| `crates/lifeline-fuehrung/src/tls` | HTTPS-Zertifikat in Präzedenz BYO → Cache → mkcert → rcgen | Start in `src/main.rs` |
| `crates/lifeline-einsatz/src/verbindung.rs` | Schutz unter dem Router: Header-Lese-Timeout gegen Slow Loris | hyper-Ebene |
| `crates/lifeline-einsatz/src/zulassung.rs` | Zeitbudget und Höchstzahl gleichzeitiger Requests, Lastabwurf | Layer in `src/app.rs` |
| `crates/lifeline-fachmodule/src/transfer.rs` | Upload- und Download-Grenzen für große Transfers: Konto-Schicht (höchstens zwei Uploads je Konto → 429, Mindestplatz → 503 mit Grund, Speicherhinweis je Einsatz), gemeinsame Upload-Grenze (voll → 503 mit `Retry-After`), Mindestdurchsatz (→ 408) | `UploadWaechter`, `UploadGrenze`, `DownloadGrenze` |
| `crates/lifeline-fachmodule/src/speicher.rs` | Speicher bei Uploads: Mindestplatz im Datenbankverzeichnis, Bytes je Einsatz, Hinweis „Viel Speicher belegt“ an die Einsatzverwaltung | `AppState::speicher`, `transfer::upload_konto` |
| `crates/lifeline-fuehrung/src/speicher_belegung.rs` | Belegung eines Einsatzes nach Ablagen und größten Dateien, mit Namen nur bei Leserecht; Ziel des Hinweises „Viel Speicher belegt“ | `/api/incidents/{id}/storage`, Sektion Einstellungen › Speicher |
| `crates/lifeline-kern/src/http_begrenzt.rs` | Begrenztes Einlesen fremder HTTP-Antworten | Geocoder, Fachebenen, OIDC |
| `crates/lifeline-kern/src/ausgehend.rs` | Einziger Bau der HTTP-Clients: Kennung im `User-Agent` mit Zweck, Softwarestand, Projektadresse und `--betreiber-kontakt` | `client_builder`, `tests/ausgehend_kennung_guard.rs` |
| `crates/lifeline-kern/src/log_drossel.rs` | Sammelzeilen für fremdausgelöste Logereignisse | Lastabwurf, Pool, 503 |
| `crates/lifeline-kern/src/zeit.rs` | Ein Zeitformat für DB und Wire: UTC, sekundengenau | überall |
| `crates/lifeline-einsatz/src/zeitdarstellung.rs` | Zeitpunkte in fertigen Servertexten (ETB-Sätze, Hinweise) in der Darstellung von Einsatz bzw. Organisation, Vorgabe taktisch | Gegenstück `frontend/src/anzeige/zeitDarstellung.ts` |
| `crates/lifeline-einsatz/src/zeitstellen.rs` | Beilage der Zeiten eines Servertexts (LLH-2434): `Zeitstil::mit_stellen()` markiert, die Senke (`ziehen`) liefert den sauberen Text und die Stellen in UTF-16-Einheiten; Spalte `etb_eintrag.zeitstellen`, Feld `detail_zeitstellen` der Benachrichtigung | Gegenstück `frontend/src/anzeige/serverText.ts`, Wächter `jede_zeit_in_einem_servertext_hat_eine_beilage` |
| `crates/lifeline-kern/src/uhrzeit.rs` | Wanduhrzeit `HH:MM` ohne Datum und Zone | Verpflegungsplan |
| `crates/lifeline-kern/src/wire_enum.rs` | Makro `wire_enum!`: Enum, Serde, Schema und `as_str()` aus einer Liste | Live-Ereignisse, Domänen-Enums |
| `crates/lifeline-fuehrung/src/datentraeger` | Prüfung der Datenträgerverschlüsselung beim Start und stündlich | `GET /api/system/storage` |
| `crates/lifeline-fuehrung/src/versionsstand` | Versionsstand der Instanz, Versionswechsel erkennen | `/api/release-notes` |
| `crates/lifeline-fachmodule/src/demo` | Übungseinsatz samt Stammdaten einspielen und entfernen, nur mit `--demo-daten` | `/api/demo-data` |
| `src/dev` | Seed-Benutzer für die Entwicklung, nur mit Feature `dev-seeds` (`src/lib.rs`) | `/api/dev/users` |
| `crates/lifeline-kern/src/test_log.rs` | Fängt Log-Ausgabe in Tests ein, nur unter `cfg(test)` | Tests |

## 5.3 Ebene 2: `frontend`

Regeln: [frontend/AGENTS.md](../../frontend/AGENTS.md) (Gestaltungssprache, UI-Form,
Bedien-Leitlinie, Erfassung, Deeplinks, Query-Keys, Browserspeicher); Bereichsdateien sind in
den Tabellen verlinkt.

### Struktur

```mermaid
flowchart TB
  main["main.tsx<br/>QueryClientProvider, RouterProvider, registerSW"] --> app["App.tsx<br/>Routenbaum"]
  app --> routing["routing / routes<br/>Pfade, Deeplinks, RequireAuth"]
  app --> pages["pages + Fachverzeichnisse<br/>(etb, kraefte, personen, fernmeldewesen …)"]
  pages --> ds["components, theme, icons, anzeige<br/>Gestaltungssprache"]
  pages --> api["api<br/>client.ts, queryKeys.ts, types.generated.ts"]
  live["live<br/>EventSource → Invalidierung"] --> api
  offline["offline<br/>IndexedDB: Queue + Lagebild"] --> api
  api -- "HTTPS /api" --> hub["lifeline-hub"]
  live -- "SSE" --> hub
```

- **Einstieg:** `frontend/src/main.tsx` baut den Router mit `createBrowserRouter` aus dem
  Routenbaum in `frontend/src/App.tsx` und registriert den Service Worker (`virtual:pwa-register`).
- **API-Schicht:** Ein Modul je Ressource in `frontend/src/api/`; die Response-Typen sind aus
  Rust generiert (`types.generated.ts`, Barrel `types.ts`, Regel „Typ-Codegen“ in
  `src/AGENTS.md`). Query-Keys und Live-Zuordnung in `frontend/src/api/queryKeys.ts`.
- **Live:** Höchstens eine `EventSource` je Tab, Einsatz- oder Org-Strom
  (`frontend/src/live/liveVerbindung.ts`, `frontend/src/live/einsatzStromStore.ts`).
- **Offline:** Schreib-Queue in der IndexedDB `lifeline-offline` (`frontend/src/offline/queue.ts`)
  und ein eigener Lagebild-Speicher daneben (`frontend/src/offline/lagebildSpeicher.ts`).
- **Gestaltung:** Bausteine der „Instrumententafel“ in `frontend/src/components/instrument/`;
  das Design System wird aus dem Code erzeugt (`frontend/scripts/design-system/`, Wächter
  `frontend/src/designSystem.guard.test.ts`).

### Grundgerüst und Querschnitt

| Pfad | Zweck | Gegenstück im Backend |
| --- | --- | --- |
| `frontend/src/routing` | Deeplink-Builder an einer Stelle, Pfadwahl Stabsoberfläche/Gerätehülle, Query-Param-Selektion | Routen des Routers |
| `frontend/src/routes` | `RequireAuth`: Weiterleitung ohne Sitzung, Gerätehülle abschirmen | `crates/lifeline-einsatz/src/auth`, `crates/lifeline-fuehrung/src/geraet` |
| `frontend/src/api` | API-Client, Ressourcen-Module, generierte Typen, `openapi.json`, Eingabegrenzen-Spiegel, Absturzbericht (`clientFehler.ts`) | `src/routes`, `src/api_doc.rs` |
| `frontend/src/live` | Live-Strom, gesammelte Invalidierung, Statusbanner, Benachrichtigungs- und Org-Listener | `crates/lifeline-einsatz/src/live`, `src/routes/live.rs` |
| `frontend/src/offline` | Lagebild ohne Netz, Schreiben ohne Netz, Sync, Serveruhr ([AGENTS.md](../../frontend/src/offline/AGENTS.md)) | offlinefähige Schreibrouten |
| `frontend/src/pwa` | App-Aktualisierung nach Bedienerklick | Service Worker aus `vite-plugin-pwa` |
| `frontend/src/auth` | Anmeldung, Sitzung über mehrere Tabs, Sitzungsliste, TOTP, Passwortwechsel ([AGENTS.md](../../frontend/src/auth/AGENTS.md)) | `crates/lifeline-einsatz/src/auth` |
| `frontend/src/arbeitsplatz` | Arbeitsplatz: Fenster derselben persönlichen Anmeldung kennen sich über einen BroadcastChannel (Anwesenheit, Absturz per Web Lock, Einsatz folgt) ([AGENTS.md](../../frontend/src/arbeitsplatz/AGENTS.md)) | — (kein Serverweg) |
| `frontend/src/lib` | `sichererSpeicher`: einziger Zugang zu `localStorage` | — |
| `frontend/src/components` | Geteilte Komponenten, Layout, Bausteine `instrument/`, Organigramm, Druckteile | — |
| `frontend/src/theme` | Farb- und Formrollen, Hell/Dunkel, Dichte, Schriften, Statusfarben | — |
| `frontend/src/lebenslinie` | Neues Design System „Lebenslinie“, Seite für Seite neben dem alten (ADR-0196): `grund.css` als eine Quelle für Farbe, Schrift und Maß; der neue Einsatzrahmen in `rahmen/` (Kopf mit Alarmzeile, fünf Bereiche, Ortszeile, Zeitlinie, Schreibzeile, Blätter für Module, Einsatz, Umstände und Alarme) kommt nur nachgeladen, trägt neue und alte Seiten, gewählt von `frontend/src/einsatz/EinsatzRahmenWahl.tsx`; eine neue Seite steht in `bausteine/Seite.tsx` mit einem Platz neben dem Inhalt, den sie mit einer Akte oder der Rahmen mit den Alarmen belegt ([AGENTS.md](../../frontend/src/lebenslinie/AGENTS.md)) | — |
| `frontend/src/vorlauf` | Vorlauf-Skript: setzt Farbschema und Helligkeit vor dem React-Mount, statt Inline-Skript in `index.html` (LLH-2191, ADR-0127); das Vite-Plugin `vorlaufSkript()` gibt es gehasht unter `assets/` aus | `frontend/src/theme` |
| `frontend/src/lizenz` | Prüft den Lizenzhinweis an KI-Agenten (LLH-2756, ADR-0208): Vorspann und `LICENSE` wörtlich, den das Vite-Plugin `lizenzHinweis()` aus `scripts/lizenz-hinweis.mjs` in `index.html` und jede gebaute JS- und CSS-Datei setzt | `scripts/lizenz-hinweis.mjs` |
| `frontend/src/icons` | Einziger Importort für Icons (generiert aus `scripts/icons/`) | — |
| `frontend/src/anzeige` | Anzeige-Konventionen: Zeit, Koordinaten, Stärke, Ortsfelder, Zeitpunkteingabe | `crates/lifeline-kern/src/zeit.rs`, `crates/lifeline-einsatz/src/staerke.rs` |
| `frontend/src/assets` | Schriftdateien (`fonts/`) | — |
| `frontend/src/marke` | Bildmarke „Lebenslinie“ und PWA-Manifest | — |
| `frontend/src/huelle` | Einzige Stelle, die die Kennung der Hüllen liest (`__LIFELINE_HUELLE__`) | `src-tauri`, `ios`, `android` |
| `frontend/src/heic` | HEIC-Vorschau im Browser per `libheif-js` (LGPL, `heic/LIESMICH.md`) | WASM aus `src/static_files.rs` |
| `frontend/src/command-palette` | Sprungpalette mit Befehlen, Datensätzen, Adress- und Koordinatensprung ([AGENTS.md](../../frontend/src/command-palette/AGENTS.md)) | `crates/lifeline-einsatz/src/benutzer_einstellungen` |
| `frontend/src/druck` | Druckmechanik und Listendruck ([AGENTS.md](../../frontend/src/druck/AGENTS.md)) | Listenrouten der Fachmodule |
| `frontend/src/hilfe` | Hilfe-Seite mit den Kapiteln aus `docs/anwender/kapitel/` | — |
| `frontend/src/neuigkeiten` | Versionshinweise aus dem CHANGELOG | `crates/lifeline-fuehrung/src/versionsstand` |
| `frontend/src/rueckmeldung` | Adresse des Rückmeldeformulars (GitHub-Issue) mit Version und Routenmuster | `.github/workflows/rueckmeldung.yml` |
| `frontend/src/alarm` | Benachrichtigungen, Alarmton, Badge, Desktop-Alarm, Anmeldung für Web Push, iOS-Push und den Dauerdienst der Android-App (`pushKanal.ts` wählt) | `crates/lifeline-einsatz/src/benachrichtigung`, `crates/lifeline-einsatz/src/web_push`, `crates/lifeline-fachmodule/src/ios_push`, `crates/lifeline-einsatz/src/android_push` |
| `frontend/src/test` | Test-Setup, Attrappen und Hilfen der Vitest-Suite | — |
| `frontend/src/pages` | Seiten der Module; Unterordner u. a. `lagekarte` ([AGENTS.md](../../frontend/src/pages/lagekarte/AGENTS.md)), `lage-dashboard`, `uhs`, `gefahren`, `einstellungen` | je Modul |
| `frontend/src/karte` | Karte ohne Einsatz unter `/karte` (LLH-2574): setzt Bausteine der Lagekarte zusammen, ohne Einsatzroute ([AGENTS.md](../../frontend/src/karte/AGENTS.md)) | `/api/map/…`, `/api/place-search` |

### Einsatz, Lage und Karte

| Pfad | Zweck | Gegenstück im Backend |
| --- | --- | --- |
| `frontend/src/einsatz` | Einsatz-Layout, Wahl zwischen altem und neuem Rahmen und ihr gemeinsamer Kern (`useEinsatzRahmen.ts`), Modulregistry, Navigation, Schreibrecht, Modulsperre | `crates/lifeline-fachmodule/src/einsatz` |
| `frontend/src/etb` | Zeitachse, Erfassung, Bausteine, Druck, Entwürfe ([AGENTS.md](../../frontend/src/etb/AGENTS.md)) | `crates/lifeline-einsatz/src/etb`, `crates/lifeline-einsatz/src/etb_baustein` |
| `frontend/src/lage` | Nur der Fixture-Test der Zählregeln (`tests/fixtures/verdichtung/regeln.json`) | `crates/lifeline-fachmodule/src/einsatz/zaehler.rs` (Gegenprobe `tests/verdichtung_fixture.rs`) |
| `frontend/src/lagemeldungen` | Zeitachse der Lagemeldungen | `crates/lifeline-fachmodule/src/meldung` |
| `frontend/src/karten` | Verwaltung der Online-Quellen und Offline-Karten samt Region-Bau | `crates/lifeline-fachmodule/src/karte` |
| `frontend/src/zeichen` | Taktische Zeichen: Übersetzung der Fachobjekte nach `@einsatzzeichen` | `crates/lifeline-fuehrung/src/freies_zeichen` |
| `frontend/src/wetter` | Wetter- und Pegel-Paneele, Unwetterhinweis | `crates/lifeline-fachmodule/src/wetter`, `crates/lifeline-fachmodule/src/pegel` |
| `frontend/src/pegel` | Pegel-Kennzahl | `crates/lifeline-fachmodule/src/pegel` |

### Kräfte und Mittel

| Pfad | Zweck | Gegenstück im Backend |
| --- | --- | --- |
| `frontend/src/kraefte` | Kräfteübersicht, Disposition, FMS, Material, Kräfte-Zeitachse ([AGENTS.md](../../frontend/src/kraefte/AGENTS.md)) | `crates/lifeline-fachmodule/src/einheit`, `crates/lifeline-fachmodule/src/fahrzeug`, `crates/lifeline-fuehrung/src/personal`, `crates/lifeline-fachmodule/src/material`, `crates/lifeline-fuehrung/src/zeitachse` |
| `frontend/src/einheit` | Kern „Einheit aus Vorlage bilden“ | `crates/lifeline-fachmodule/src/einheit` |
| `frontend/src/abloesung` | Ablösung, Einstufung, Schichtmodell-Dialog | `crates/lifeline-fuehrung/src/abloesung`, `crates/lifeline-fuehrung/src/schichtmodell` |
| `frontend/src/bereitstellungsraum` | BR-Zahlen und Eintreffen-Keys | `crates/lifeline-fachmodule/src/bereitstellungsraum` |
| `frontend/src/stammdaten` | Org-Kataloge: Fahrzeuge, Personal, Material, Vorlagen, Bausteine, Stellen, Funktionen | `crates/lifeline-fachmodule/src/fahrzeug`, `crates/lifeline-fuehrung/src/personal`, `crates/lifeline-fachmodule/src/einheit_vorlage`, `crates/lifeline-einsatz/src/einsatz_vorlage`, `crates/lifeline-fachmodule/src/externe_stelle`, `crates/lifeline-einsatz/src/org` |

### Betroffene und Betreuung

| Pfad | Zweck | Gegenstück im Backend |
| --- | --- | --- |
| `frontend/src/personen` | Betroffene, Sichtung, Patientenkopf, Erfassung, Druck ([AGENTS.md](../../frontend/src/personen/AGENTS.md)) | `crates/lifeline-fuehrung/src/person`, `crates/lifeline-fuehrung/src/uhs` |
| `frontend/src/planung` | Vorplanung ohne Einsatz: Liste, Planungsseite mit Kopf, Posten, Helfern und Plan; Adapter `planungZeilen.ts` auf Raster, Blockdialog und Handy-Liste des Schichtplans (LLH-1586); Dialog „In Einsatz übernehmen“ mit der Vorschau des Einlesens (LLH-1587); Reiter „Ablauf“ über `AblaufListe` (LLH-1583) | `crates/lifeline-fuehrung/src/planung`, `frontend/src/abloesung/schichtplan` |
| `frontend/src/betreuung` | Evakuierungsbezirke und Betreuungsstellen ([AGENTS.md](../../frontend/src/betreuung/AGENTS.md)) | `crates/lifeline-fuehrung/src/betreuung` |
| `frontend/src/verpflegung` | Zeitfenster, Deckung, Ausgabeansicht, Stellen | `crates/lifeline-fuehrung/src/verpflegung` |

### Kommunikation und Meldungen

| Pfad | Zweck | Gegenstück im Backend |
| --- | --- | --- |
| `frontend/src/kommunikation` | Geteilte Primitive für Chat, Erinnerung, Auftrag, Meldung, Nachforderung | `crates/lifeline-einsatz/src/kommunikation` |
| `frontend/src/chat` | Kanäle, Nachrichtenstrom, Erwähnungen, Heraufstufen | `crates/lifeline-fuehrung/src/chat` |
| `frontend/src/erinnerung` | Erinnerungsliste und -formular | `crates/lifeline-fachmodule/src/erinnerung` |
| `frontend/src/auftraege` | Aufträge und Befehle: Liste, Detail, Erteilen, Vollzug, Druck | `crates/lifeline-fachmodule/src/auftrag`, `crates/lifeline-fuehrung/src/befehl` |
| `frontend/src/befehle` | Befehlsvorlagen und Aktionsleiste | `crates/lifeline-fuehrung/src/befehl` |
| `frontend/src/meldungen` | Meldungsformular, Liste, Korrektur, Rückmeldung | `crates/lifeline-fachmodule/src/meldung` |
| `frontend/src/nachforderungen` | Board, Zusage, Übernahme als Einheit oder Material | `crates/lifeline-fachmodule/src/nachforderung` |
| `frontend/src/ausgang` | Senden-Dialog an freigegebenem Lagebericht, Befehl und an der Nachforderungskarte mit Mailadressen, Faxnummern, Matrix-Räumen und Threema-IDs (Kanal als Wort vor der Adresse), Empfängervorschlag aus den Kanaladressen der Externen Stellen (je Stelle eine Adresse, Matrix vor Threema vor Mail, nie Fax, `empfaengerVorschlag.ts`), Versandliste mit Kanal, „zugestellt“ und „Erneut senden“ | `crates/lifeline-fachmodule/src/ausgang`, `api/ausgang.ts` |

### Führungsorganisation

| Pfad | Zweck | Gegenstück im Backend |
| --- | --- | --- |
| `frontend/src/fernmeldewesen` | Funkplan, Skizze, Sprechgruppen, Kommunikationsplan ([AGENTS.md](../../frontend/src/fernmeldewesen/AGENTS.md)) | `crates/lifeline-fachmodule/src/fernmeldewesen`, `crates/lifeline-fuehrung/src/sprechgruppe` |
| `frontend/src/fuehrung` | Auswahl von Führungsfunktionen und Empfängern ([AGENTS.md](../../frontend/src/fuehrung/AGENTS.md)) | `crates/lifeline-einsatz/src/fuehrung` |
| `frontend/src/lagebesprechung` | Termin, Vorbereitung, Abschluss, Verlauf ([AGENTS.md](../../frontend/src/lagebesprechung/AGENTS.md)) | `crates/lifeline-fuehrung/src/lagebesprechung` |
| `frontend/src/programmpunkt` | Paneel „Ablauf“ der Einsatzdaten, `AblaufListe` ohne Datenquelle auch für die Planung, anstehende Programmpunkte | `crates/lifeline-fuehrung/src/programmpunkt` |
| `frontend/src/lageberichte` | Lageberichte mit Übernahmen aus der Lage und „Vorformulieren“ mit Sprachmodell | `crates/lifeline-fachmodule/src/lagebericht` |
| `frontend/src/entwurf` | Gegliederte Dokumente `DokumentEntwurf`, Freigabe, Anlagen, Verteiler ([AGENTS.md](../../frontend/src/entwurf/AGENTS.md)) | `crates/lifeline-fuehrung/src/vorlagendokument` |
| `frontend/src/infotelefon` | Anruferfassung ([AGENTS.md](../../frontend/src/infotelefon/AGENTS.md)) | `crates/lifeline-fuehrung/src/infotelefon` |
| `frontend/src/dokumente` | Dokument ablegen und bearbeiten | `crates/lifeline-fachmodule/src/dokument` |

### Geräte, Verwaltung und Archiv

| Pfad | Zweck | Gegenstück im Backend |
| --- | --- | --- |
| `frontend/src/geraet` | Gerätehülle, Funktionsansichten, Koppeln, Lagemonitor ([AGENTS.md](../../frontend/src/geraet/AGENTS.md)) | `crates/lifeline-fuehrung/src/geraet` |
| `frontend/src/extern` | Seite `/extern` des Lagebilds für Externe und Seite `/eingang` des Dokumenten-Eingangs, ohne Anmeldung, Schlüssel bzw. Code aus dem Fragment | `crates/lifeline-fuehrung/src/lagebild_extern`, `crates/lifeline-fachmodule/src/dokument/eingang` |
| `frontend/src/admin` | Verwaltungslayout, Datenträgerwarnung, Demo-Daten | `crates/lifeline-fuehrung/src/datentraeger`, `crates/lifeline-fachmodule/src/demo` |
| `frontend/src/instanz` | Verwaltungsseite „Instanzkopplung“: Identität, Kopplungen, Unterschriftsschlüssel (WebAuthn), Stammdaten-Stand, „ELW verloren“; Herkunfts-Abzeichen und Sperre „Wird am Hub gepflegt“ für die Stammdaten-Seiten (`herkunft.tsx`); Führung je Einsatz: Paneel, Hinweisband, „Einsätze beim Gegenüber“ (LLH-1491); Direktkopplung vor Ort: „Code vor Ort“, „Im Netz suchen“, Chip und Zertifikat an der Kopplung (LLH-1497) | `crates/lifeline-fuehrung/src/instanz`, `crates/lifeline-einsatz/src/auth/unterschrift` |
| `frontend/src/zugangsprotokoll` | Anmelde- und Admin-Spur | `crates/lifeline-einsatz/src/auth` (`/api/access-log`) |
| `frontend/src/aufbewahrung` | Aufbewahrungsübersicht, Archivakte, Fristen, Schwärzungsantrag, Archiv-Download | `crates/lifeline-einsatz/src/aufbewahrung`, `crates/lifeline-einsatz/src/org` |
| `frontend/src/einsatzvorschlag` | Einsatzvorschläge aus Alarmmeldungen und Veranstaltungen (LLH-1192): Band über den Kacheln der Einsatzliste, Leseansicht im Drawer (`?vorschlag=<id>`), Wörter der Alarmübernahme für Band und „Anbindungen“ (`einsatzvorschlagText.ts`); der vorbelegte Anlegedialog bleibt in `pages/EinsaetzePage.tsx` | `crates/lifeline-fachmodule/src/alarmuebernahme`, `src/routes/einsatzvorschlag.rs` |

## 5.4 Ebene 2: weitere Teilprojekte

### `src-tauri`

Crate `lifeline-desktop` (Tauri 2), Regeln in [src-tauri/AGENTS.md](../../src-tauri/AGENTS.md).
`src-tauri/src/main.rs` baut Fenster, Plugins und Commands, `menue.rs` das Menü;
`adresse.rs`, `deeplink.rs` und `verbindung.rs` tragen Serveradresse, Deeplink
`lifeline://verbinden` und gespeicherte Verbindungen; `anmeldung.rs`, `aswas.rs` und `pkce.rs` die
Anmeldung im Systembrowser; `links.rs` und `erreichbar.rs` neue Fenster, Links und die Wache über
das Laden des Servers; `vertrag.rs` die Prüfung des Hüllen-Vertrags vor jedem Laden (`GET
/api/shell`, LLH-1982); `kanal.rs` und `update.rs` Update-Kanal und Updater. Die Init-Skripte
(`kennung.js`, `faehigkeiten.js`, `benachrichtigung.js`, `druck.js`) liegen daneben, die Rechte
unter `src-tauri/capabilities/`.

### `ios`

Die iOS-Hülle (LLH-1978, ADR-0068), Regeln in [ios/AGENTS.md](../../ios/AGENTS.md).
`ios/LifelineKern` ist ein Swift-Paket ohne UIKit und WebKit (`ios/LifelineKern/Package.swift`):
Adressprüfung (`Adresse.swift`), Deeplink (`Deeplink.swift`), Linkregeln (`Linkregeln.swift`),
Serverliste (`Serverliste.swift`), Vertragsprüfung gegen `GET /api/shell` (`Vertrag.swift`),
Onboarding (`Onboarding.swift`), Haptik-Abbildung (`Haptik.swift`) sowie Nutzlast und Anmeldungen
des iOS-Push (`PushNutzlast.swift`, `PushAnmeldungen.swift`). Seine Suite liest die gemeinsamen
Fälle der Desktop-Hülle aus `src-tauri/faelle/` und läuft auch unter Linux (Schritt 18 von
`scripts/check-all.sh`); `AppVersion.swift` liest die Version aus der Info.plist. `ios/App` trägt
das App-Target `LifelineHub` (Einstieg `ios/App/LifelineHubApp.swift`); das Init-Skript
`ios/App/Huelle/huelle.js` meldet der Seite die Kennung `__LIFELINE_HUELLE__` und beschreibt das
Wire-Format der Brücke in seinem Kopf. Die Notification Service Extension
`ios/Benachrichtigungsdienst` entschlüsselt Push-Meldungen über APNs (`Dienst.swift`);
Schlüsselbund, Entschlüsseln und App Group teilt sie mit der App über `ios/Gemeinsam`. Das
Xcode-Projekt erzeugt XcodeGen aus `ios/project.yml` (App, Extension, `ios/AppTests`,
`ios/AppUITests`, lokales Paket `LifelineKern`), die Version schreibt `scripts/ios/version.sh`.

### `android`

Die Android-Hülle (LLH-1989, ADR-0084), Regeln in [android/AGENTS.md](../../android/AGENTS.md).
`android/kern` ist ein eigener Gradle-Build für Kotlin/JVM ohne Android-SDK
(`android/kern/build.gradle.kts`), Gegenstück zu `ios/LifelineKern`: Adressprüfung
(`Adresse.kt`), Deeplink, Linkregeln und Linkweiche, Serverliste und ihre Ablage, Vertragsprüfung
gegen `GET /api/shell` (`Vertrag.kt`), Ablauf und Onboarding, Brücke und ihre Ausführung,
Anmeldung im Browser, Statustexte, Testzustände, Kanal und Update-Entscheidungen (`Kanal.kt`,
`Update.kt`). Seine Suite liest die gemeinsamen Fälle aus `src-tauri/faelle/` und braucht nur ein
JDK (Schritt 20 von `scripts/check-all.sh`). `android/app` ist die App
`dev.rubeen.lifeline.android` (Einstieg `MainActivity.kt`, Ausführung in `AppModell.kt`): native
Seiten unter `seiten/`, WebView je Profil, Brücke und Vertragsabruf unter `web/`, Systemdienste
(Haptik, Meldung, Druck, Downloads, Anmeldung) unter `dienste/`, Ausstattung des Updaters unter
`update/`; das
Init-Skript `android/app/src/main/assets/huelle.js` meldet der Seite die Kennung
`__LIFELINE_HUELLE__` und beschreibt das Wire-Format in seinem Kopf. `android/gradle` trägt
Wrapper und Versionskatalog `libs.versions.toml`, `android/settings.gradle.kts` bindet den Kern per
`includeBuild` ein; die Version schreibt `scripts/android/version.sh`. `android/aktualisierung`
(LLH-2373, ADR-0150) ist die Android-Bibliothek des Updaters für beide Apps: Prüfen, Laden,
Installieren über den PackageInstaller, Hintergrundprüfung mit WorkManager; jede App gibt ihr ein
`Updateprofil` und trägt sie über `UpdaterTraeger`.

### Helfer-App (`ios/Helfer`, `android/helfer`)

Die Helfer-App (ADR-0101, Regeln in [ios/Helfer/AGENTS.md](../../ios/Helfer/AGENTS.md) und
[android/helfer/AGENTS.md](../../android/helfer/AGENTS.md)) ist je Plattform eine eigene native App
(SwiftUI, Compose) neben den Hüllen: Helfer richten die App einmal an ihrer Heimat ein (Org-QR
oder Adresse, Profil, Freischaltung; ADR-0153), melden sich aus der Liste oder mit dem Einsatz-QR
an und senden auf Wunsch die letzte Position an den Server ihrer Kopplung. Heimat, Nutzung
(eigenes oder geteiltes Gerät) und Profil liegen nur auf dem Gerät (`Heimatablage`,
`Profilablage` in `ios/Helfer/App/Dienste` und `android/helfer/.../dienste`), den Ablauf der
Einrichtung führt der Kern (`Anmeldung` und `Einrichtung` in `ios/HelferKern/Sources/HelferKern`
und `android/helferkern`). Die Logik steht im Kern (`ios/HelferKern`,
`android/helferkern`), die App-Ziele bleiben dünn. Die Hüllen `ios` und `android` bleiben
unverändert. Unter iOS stehen im XcodeGen-Projekt `ios/project.yml` das App-Ziel `LifelineHelfer`
(`ios/Helfer/App`: Modell, Dienste für Server, Ortung und Live-Aktivität, Seiten), die
Widget-Erweiterung `HelferAktivitaet` (`ios/Helfer/Aktivitaet`, Live-Aktivität mit „Pausieren“),
der gemeinsame Teil beider (`ios/Helfer/Gemeinsam`) und die Tests `ios/HelferTests` und
`ios/HelferUITests` (Bildschirmbilder über `-HelferTestzustand`).

### `push-relais`

Eigenes Binary im Workspace (`push-relais/Cargo.toml`, Abbild `push-relais/Dockerfile`), Regeln in
[push-relais/AGENTS.md](../../push-relais/AGENTS.md), Betrieb in
[`docs/betrieb/push-relais.md`](../betrieb/push-relais.md). `push-relais/src/api.rs` trägt die
Routen samt Bearer-Prüfung und Grenzen (Nachrichten je Server und Minute, Registrierungen je IP und
Stunde), `senden.rs` einen Aufruf von `/v1/senden` (Prüfung des Servers, Versand, Zählung im Log),
`apns.rs` den HTTP/2-Client mit dem Anbieter-Token (ES256 aus dem `.p8`) und die Abbildung der
Apple-Antworten auf `zugestellt`, `token_ungueltig`, `gedrosselt` und `fehler`, `speicher.rs` die
SQLite-Tabelle `server` (Hash des Geheimnisses, Kontakt, Version, Sperre), `config.rs` die Umgebung
`PUSH_RELAIS_*`. Es gehört nicht zur ausgelieferten Anwendung.

### `karten-service`

Eigenes Binary im Workspace (`karten-service/Cargo.toml`, Abbild `karten-service/Dockerfile`).
`karten-service/src/api.rs` trägt die HTTP-API, `regions.rs` den Regionssatz, `jobs.rs`,
`worker.rs` und `scheduler.rs` Job-Registry, Abarbeitung (ein Build-Slot) und zeitgesteuerte
Bauten mit Warteschlangengrenze, `queue_file.rs` die gespeicherte Warteschlange, `build/` den
`MakeRunner` (ruft `make tiles-start` in `karten-build` und übernimmt nach einem Neustart den
laufenden Container)
und die Validierung, `storage/s3.rs` die Ablage, `manifest.rs` den veröffentlichten Bestand. Lokal
dient Garage als S3-Speicher (`compose.yml`).

### `crates/lifeline-kern`

Unterste Schicht der Bibliothek (LLH-2692, LLH-2697,
[ADR-0204](entscheidungen/ADR-0204-bibliothek-in-schicht-crates.md)): `error`, `db` (samt
Migrationen aus `migrations/` und Migrationstests), `tx`, `zeit`, `uhrzeit`, `wire_enum`,
`extract`, `log_drossel`, `http_begrenzt`, `ausgehend`, `feld_cas`, `storno`, `katalog`,
`cache_db`, `owner_only`, `age_schluessel`, `test_log`. Kein Modul hier kennt ein Fachmodul;
Cargo erzwingt die Richtung. Fachmodule tragen ihre Fehler über `From` in `AppError` (etwa
`karte_fremdebene::FremdebeneFehler` als `AppError::AbgelehntMitGrund`). `src/lib.rs` gibt jedes
Modul per `pub use` weiter, deshalb gelten `crate::error` in den Fachmodulen und
`lifeline_hub::db` in `tests/` unverändert. Hilfen für die Unit-Tests der Crates darüber stehen
hinter dem Feature `testhilfen` (`db::migrationstest`, `http_begrenzt::fixture`,
`tx::hold_write_lock`, `test_log`, `quellwurzeln`). Wächter unter `tests/`, Unit-Tests, die den
Quelltext durchsuchen, und Skripte lesen alle Quellwurzeln aus `quellwurzeln.txt`, in Rust über
`crates/lifeline-kern/src/quellwurzeln.rs`, in Skripten über `scripts/lib/quellwurzeln.sh`.

### `crates/karten-katalog`

Lib-Crate mit `OfflineKatalogEintrag` und den Job-Typen des Kartenbaus
(`crates/karten-katalog/src/lib.rs`); `lifeline-hub` bindet es mit Feature `schema` für den
Typ-Codegen ein, `karten-service` ohne (`Cargo.toml`, `karten-service/Cargo.toml`).

### `crates/lifeline-telemetry`

Lib-Crate für Log und Traces (`crates/lifeline-telemetry/src/lib.rs`, LLH-2522,
[ADR-0169](entscheidungen/ADR-0169-traces-gehen-nur-mit-gesetztem-otlp-endpunkt-hinaus.md)):
`init` richtet das Log ein und, nur mit Endpunkt, den OTLP-Export samt Fehler- und
Datenbank-Spans; `set_parent_from_headers` und `propagation_headers` tragen `traceparent`.
`lifeline-hub` (`src/main.rs`, `src/app.rs`, `src/routes/karte.rs`) und `karten-service`
(`karten-service/src/main.rs`, `karten-service/src/api.rs`) binden es ein.

### `crates/lifeline-machine-client`

Lib-Crate für Fremdsysteme (`crates/lifeline-machine-client/src/lib.rs`): Code ableiten und
einlösen (`prepare_redeem`, `finish_redeem`), Anfragen signieren (`Credentials::sign_request`),
Antworten prüfen (`verify_response`), mit Feature `http` auch `redeem` und `me`. Es hängt nicht vom
Server ab; die Testvektoren `docs/api/machine-auth-testvektoren.json` prüfen beide gegeneinander.
`lifeline-hub` bindet es für das Kommando `zugang` ein (`crates/lifeline-fachmodule/src/public_api/kommando.rs`).

### `crates/updater-signatur`

Werkzeug für den Signaturschlüssel des Desktop-Updaters (`crates/updater-signatur/src/main.rs`,
LLH-2656): `schluessel-erzeugen`, `algorithmus`, `signiere`. tauri-cli 2 kann kein SLH-DSA; der
Release-Lauf (`.github/workflows/desktop.yml`) signiert damit nach dem Bau im Format von
tauri-cli. Die Hülle prüft gegen `src-tauri/updater-schluessel.pub` (`src-tauri/src/update.rs`).

### `karten-build`

`Makefile` und Skripte (`gen-assets.sh`, `gen-world-overview.sh`) um das Abbild
`versatiles/versatiles-planetiler`; Ergebnis ist `out/result/osm*.mbtiles` mit `.sha256`. Ein
gebautes Paket wird von Hand in `default_offline_katalog()` in `crates/lifeline-fachmodule/src/config.rs` eingetragen
(`karten-build/README.md`).

### `website`

Eigenständiges Astro-Projekt (`website/package.json`), Seiten unter `website/src/pages/`
(Start, `404.astro`, `doku/`). Kopien aus dem Frontend (Rollen-CSS, Modulliste, Bildmarke,
Hilfe-Gruppen) und die Bereitstellung über Cloudflare Pages regelt
[website/AGENTS.md](../../website/AGENTS.md).
