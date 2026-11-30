# Schutzköpfe: Rahmenschutz, Referrer-Policy, HSTS, `no-store` für die API und App-CSP (LLH-2191)

Zunder: https://zunder.rubeen.dev/#/aufgabe/mgys1p4bgn909x5qnkx5zz9p

Herkunft: Security-Review vom 29.11.2026 (LLH-2165), Befunde FE-05 und VERW-05, beide
„niedrig“. Abgestimmt mit dem Menschen am 30.11.2026 (Punkte 1a–8, „passt“).

## Absicht

Heute trägt jede Antwort genau einen Schutzkopf, `X-Content-Type-Options: nosniff` (LFH-797,
äußerste Schicht in `src/app.rs`). Das ist kein eigener Angriffsweg. Es verstärkt aber jedes
künftige XSS und die Funde zu Markdown-Bildern und zum Kartenproxy. Außerdem lässt sich die App
in fremde Seiten einrahmen (Clickjacking), und API-Antworten mit Personendaten können im
Plattencache geteilter Geräte liegen bleiben. Die CSV-Exporte von Personen, Schäden und Tieren
setzen heute gar kein `Cache-Control`.

`src/AGENTS.md` („Schutzköpfe“) und das Design zu LFH-797 führen die App-CSP bisher als offene
Entscheidung. Diese Änderung trifft sie und hält sie als ADR fest.

## Ziele

- Jede Antwort trägt eine **scharfe** CSP mit `frame-ancestors 'none'` und
  `Referrer-Policy: strict-origin-when-cross-origin`, ohne dass eine Route daran denken muss.
- Jede Antwort unter `/api/` ohne eigenes `Cache-Control` trägt `Cache-Control: no-store`.
- HSTS nur dort, wo es nicht schaden kann: auf ausdrücklichen Wunsch des Betreibers
  (`--hsts`), und nur unter `--tls`.
- Die volle App-CSP liegt als `Content-Security-Policy-Report-Only` am eingebetteten Frontend.
  Verstöße erscheinen in der Konsole, nichts bricht. Scharf geschaltet wird sie erst in einer
  Folgeaufgabe.
- `frontend/index.html` enthält kein Inline-Skript mehr. Ein Wächter hält das fest.

## Nicht-Ziele

- Die volle App-CSP **nicht** scharf schalten. Ungeprüft sind libheif (embind könnte
  `new Function` brauchen), der Worker von hls.js, maplibre mit `blob:`-Bildquellen und die
  Tauri-IPC unter `connect-src`. Alle e2e-Läufe und `/verify` gehen über Vite und sehen keinen
  Kopf aus Rust; einen Prüflauf gegen den eingebetteten Build gibt es noch nicht.
- Keine Pflicht zum Kartenproxy und kein Proxy für Webcam-Bilder (eigene Aufgabe, falls gewollt).
- Keine `Permissions-Policy`. Sie begrenzt vor allem Rahmen und Fremdskripte, beides gibt es nach
  dieser Änderung nicht, und der Standort wird genutzt.
- Kein `report-uri`/`report-to`-Endpunkt. Die Report-Only-Phase liest die Konsole.
- Kein `X-Frame-Options` zusätzlich. `frame-ancestors` deckt jeden unterstützten Browser ab, und
  die Hüllen (Tauri, iOS, Android) laden die App als oberstes Dokument.

## Anti-Ziele (wäre ein Fehlschlag, obwohl es technisch läuft)

- Ein Kopf, der die App auf einem Gerät bricht: Anmeldung (auch OIDC), Karte mit direkter
  OSM-Quelle, HEIC-Vorschau, Drohnen-Livebild, Druck, Desktop-, iOS- und Android-Hülle.
- HSTS auf einem Server mit mkcert- oder selbst signiertem Zertifikat. LAN-Geräte könnten den
  Zertifikatsfehler danach ein Jahr lang nicht mehr wegklicken.
- JSON-Antworten, die nicht mehr gepackt werden. Das Kompressionsprädikat (`nur_json_ab`) lässt
  Antworten mit `Cache-Control` ungepackt; die neue `no-store`-Schicht darf also erst **nach**
  der Kompression wirken.
- Ein überschriebener Cache-Kopf einer Route (Kacheln, Logo, Anhänge, Fremdebenen).

## Rahmenbedingungen

- Schichten in `build_router_mit` (`src/app.rs`): `.layer()` hängt nach außen. `nosniff` liegt
  ganz außen, damit Panik-500, Lastabwurf, 405 und Frontend-Fallback ihn tragen. Die neuen Köpfe
  liegen genauso und mit `SetResponseHeaderLayer::if_not_present`.
- `public_api::contract_layer` setzt unter `/api/v1/` schon `no-store` (außerhalb der
  Kompression). Die neue Schicht muss damit verträglich sein: dort ist der Kopf schon gesetzt.
- `ANHANG_CSP` (`default-src 'none'; sandbox`) setzen Anhang, Drohnenfoto und UHS-Plan selbst;
  `if_not_present` lässt ihn stehen. Er braucht deshalb selbst `frame-ancestors 'none'`.
- Den Vite-Dev-Server erreicht kein Kopf aus Rust (er proxyt nur `/api`). Die App-CSP wirkt
  also nur am eingebetteten Bundle (`static_files.rs`). Das ist gewollt: Vites HMR-Preamble ist
  ein Inline-Skript.
- `RouterOptionen` kennt `tls` schon, aber nicht, ob das Zertifikat vom Betreiber kommt.
- Wire, Tabellen und gespeicherte Schlüssel ändern sich nicht. Der Schlüssel
  `lifeline-hub.theme`/`lifeline-hub.helligkeit` und die Logik der Vorlauf-Skripte bleiben
  unverändert, sie ziehen nur um.

## Ansätze

### Schnitt (gewählt: a)

- **a) Mindest-CSP scharf, volle App-CSP als Report-Only (gewählt).** Was heute nichts bricht,
  geht scharf: Rahmenschutz an jeder Antwort, am HTML dazu `object-src 'none'; base-uri 'none';
  form-action 'self'`. Die volle Policy sammelt in der Konsole, was fehlt. Das folgt der
  Projektregel „ein rot geborenes Gate wird abgeschaltet statt befolgt — erst sweepen, dann
  scharf schalten“.
- b) Volle CSP sofort scharf. Verworfen: vier Mechanismen sind ungeprüft, und kein Test sieht
  den Kopf. Ein Fehler zeigt sich erst im Einsatz.
- c) Nur die einfachen Köpfe, CSP ganz später. Verworfen: Die Report-Only-Phase kostet fast
  nichts und liefert die Daten für das Scharfschalten.

### Fremde Hosts der Karte und Webcams (gewählt: a)

Direkte Kartenquellen (`proxy=false`: manche Anbieter wie die OSM-Standard-Kacheln verbieten
Proxy und Cache, `default_proxy` in `src/routes/karte.rs`; Vorgabe der Spalte bei Altbeständen) und die Webcam-Standbilder der Autobahn-API lädt der
Browser von fremden Hosts. Die Hosts im fremden Style-JSON kennt die Registry nicht.

- **a) `https:` in `img-src` und `connect-src` (gewählt).** Der Kern einer CSP bleibt voll
  wirksam: keine fremden oder Inline-Skripte, kein `object`, kein `<base>`, kein Rahmen. Offen
  bleibt Abfluss per `fetch`/`<img>` an beliebige https-Hosts.
- b) Hosts je Anfrage aus der Registry erzeugen. Verworfen: unvollständig (Style-JSON) und
  macht `index.html` von der Datenbank abhängig.
- c) Proxy wird Pflicht, Webcams über den Server. Verworfen für jetzt: eine eigene Änderung am
  Produkt.

### Referrer-Policy (gewählt: a)

- **a) `strict-origin-when-cross-origin` (gewählt).** Fremde Hosts bekommen nur die Origin,
  nie Pfad oder Einsatz-ID. OSM verlangt einen Referer und bekommt ihn.
- b) `same-origin` wie im Ticket. Verworfen: bricht OSM-Kacheln im Direktmodus.

### HSTS (gewählt: a, nach Builder-Check geändert)

Ursprünglich abgestimmt war „HSTS bei `--tls` mit `--tls-cert`“. Der Builder-Check hat gezeigt:
`docs/betrieb/ios-app.md` („CA-Profil für das Einsatz-LAN“) empfiehlt genau für `--tls-cert`
ein Zertifikat aus mkcert oder einer eigenen CA, und `beschaffe_cert` prüft das Paar nicht. Ein
eigenes Zertifikat ist also kein Beleg für ein öffentlich gültiges.

- **a) Eigener Schalter `--hsts` (`LIFELINE_HSTS`), Vorgabe aus, wirkt nur unter `--tls`
  (Empfehlung, wartet auf Bestätigung).** Dann
  `Strict-Transport-Security: max-age=31536000`, ohne `includeSubDomains` und `preload`. Der
  Betreiber entscheidet, ob jedes Gerät dem Zertifikat traut. Hinter einem Reverse-Proxy ist
  HSTS dessen Sache; Browser ignorieren HSTS ohnehin bei IP-Adressen.
- b) Bei `--tls` mit `--tls-cert`. Verworfen: trifft genau das Anti-Ziel bei mkcert/eigener CA.
- c) Gar nicht. Verworfen: wer ein öffentliches Zertifikat direkt am Server hat, verliert den
  Schutz vor dem Herabstufen auf http.

### Inline-Skripte in `index.html` (gewählt: a)

- **a) Auslagern in eine Datei, synchron im `<head>` geladen (gewählt).** Ein Wächter verbietet
  Inline-Skripte in `index.html`.
- b) Per sha256-Hash zulassen. Verworfen: Jede Formatierung (Prettier) ändert den Hash, und der
  Server müsste ihn kennen.

### `no-store` (gewählt: a)

- **a) Jede Antwort unter `/api/` ohne eigenes `Cache-Control` (gewählt).** Das deckt die
  CSV-Exporte mit Personendaten.
- b) Nur `application/json`. Verworfen: die Exporte blieben offen.

## Entscheidungen im Einzelnen

### D1 — Köpfe an jeder Antwort (äußerste Schichten)

In `build_router_mit` neben `nosniff`, je mit `SetResponseHeaderLayer::if_not_present`:

| Kopf | Wert | Bedingung |
|---|---|---|
| `Content-Security-Policy` | `frame-ancestors 'none'` | immer |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | immer |
| `Strict-Transport-Security` | `max-age=31536000` | nur `RouterOptionen::hsts` (`--hsts` und `--tls`) |

Die Werte stehen als Konstanten an einer Stelle (Vorschlag: neues Modul `src/schutzkoepfe.rs`,
das auch D2 und D3 trägt), damit Tests und `static_files` dieselben benutzen.

`RouterOptionen` bekommt `hsts: bool`. `Config` bekommt den Schalter `hsts` (`--hsts`,
`LIFELINE_HSTS`, Vorgabe aus) und `Config::hsts_aktiv()` = `tls && hsts`; `main.rs` reicht das
durch. Setzt der Betreiber `--hsts` ohne `--tls`, schreibt der Server beim Start eine Warnzeile
(der Schalter wirkt dann nicht). Der neue Schalter kommt in `docs/betrieb/env-registry.md`. Die Konstante für den HSTS-Wert ist `pub`, damit der Test sie
vergleicht.

### D2 — `no-store` unter `/api/`

Eine Middleware (`map_response` mit Blick auf den Pfad, oder `from_fn`), die bei Pfaden unter
`/api/` `Cache-Control: no-store` einfügt, **wenn die Antwort keinen eigenen hat**. Sie hängt
**außerhalb** der `CompressionLayer` (also später im `.layer()`-Stapel als diese), sonst bleibt
JSON ab 1 KiB ungepackt. `/api/v1/` ist schon durch `contract_layer` versorgt; die Schicht
ändert dort nichts.

Server-Sent Events (`/api/…/live`) bekommen dadurch `no-store`; das ist unschädlich.
Kartenkacheln über den Proxy ohne Upstream-`Cache-Control` verlieren das heuristische Cachen
des Browsers. Der eigene Kachel-Cache des Servers bleibt; das ist hinnehmbar. Wo eine
Kartenroute heute **gar keinen** Kopf setzt und Caching im Browser erwartet, setzt sie ihn
künftig selbst (der Plan prüft die Routen unter `/api/map/` einzeln).

### D3 — CSP des eingebetteten Frontends (`static_files::baue_antwort`)

Jede Antwort aus `baue_antwort` (HTML, Assets, Worker, Service Worker) **und** aus
`libheif_antwort` (eigener Weg mit ETag/304 für `/bibliotheken/libheif/*`) trägt:

- **scharf** `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri
  'none'; form-action 'self'`. Weil die Route ihn selbst setzt, lässt die Schicht aus D1 ihn
  stehen.
- **Report-Only** `Content-Security-Policy-Report-Only:`

  ```
  default-src 'self';
  script-src 'self' 'wasm-unsafe-eval';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob: https:;
  connect-src 'self' blob: https: ipc: http://ipc.localhost;
  font-src 'self';
  worker-src 'self' blob:;
  media-src 'self' blob:;
  manifest-src 'self';
  object-src 'none';
  base-uri 'none';
  form-action 'self';
  frame-ancestors 'none'
  ```

  (eine Zeile, `; ` getrennt). Begründung je Quelle: `wasm-unsafe-eval` für libheif;
  `'unsafe-inline'` bei Styles für antd (CSS-in-JS) und den `<style>`, den iOS- und
  Android-Hülle einfügen; `blob:` bei Bildern für Anhang-Vorschau, Kartenbilder, UHS-Plan und
  Skizze; `blob:` bei `connect-src` für maplibre-Bildquellen; `ipc:`/`http://ipc.localhost` für
  die Tauri-IPC; `blob:` bei Worker und Medien für hls.js (MSE).

Auch die Assets bekommen die Köpfe, weil ein Worker seine CSP aus der eigenen Antwort erbt.

Die 404-Antworten von `serve` (Datei fehlt, Frontend nicht eingebettet) brauchen nur D1.

### D4 — `ANHANG_CSP` mit Rahmenschutz

`ANHANG_CSP` wird `default-src 'none'; sandbox; frame-ancestors 'none'`. Damit trägt auch der
Anhang-Download den Rahmenschutz, obwohl seine Route den Kopf selbst setzt.

### D5 — Inline-Skripte auslagern, gehasht unter `assets/`

Die beiden Skripte aus `frontend/index.html` (Theme, Helligkeit) wandern unverändert in eine
Quelldatei (Vorschlag `frontend/src/vorlauf/vorlauf.js`, beide Funktionen nacheinander). Ein
kleines Vite-Plugin gibt sie beim Build als Asset mit Hash unter `assets/` aus
(`this.emitFile`) und setzt im `<head>` an derselben Stelle ein klassisches, synchrones
`<script src="/assets/vorlauf-<hash>.js"></script>` ein. Kein `type="module"`, kein
`defer`/`async`: das Skript muss vor dem ersten Bild laufen. Im Dev-Server liefert dasselbe
Plugin die Datei unter einem festen Pfad aus.

**Warum unter `assets/` und nicht in `public/`** (Builder-Check): Der Start der iOS-Hülle ohne
Server (LLH-1980, ADR-0082) wärmt nur die Liste aus `/api/shell` vor, und die enthält nur
Pfade unter `assets/` (`static_files::filter_offline_assets`; der iOS-Kern verwirft die ganze
Liste, sobald ein Pfad außerhalb liegt, `Vorrat.swift`, `isAssetPfad`). Eine Datei in
`public/` würde nie vorgewärmt; das synchrone Skript im `<head>` hinge beim Start ohne Server
am Verbindungs-Timeout, länger als die Startprüfung wartet (10 s). Unter `assets/` landet sie
von selbst in der Liste, im Vorrat des Service Workers und bekommt `immutable`. Rust und iOS
ändern sich dafür nicht.

- Die Spiegel-Tests (`theme/helligkeit.test.ts`, „Bootstrap-Spiegel in index.html“) lesen
  künftig die Quelldatei statt `index.html`. Ein Test für den Theme-Spiegel, falls einer
  `index.html` liest, ebenso.
- Ein Wächter (Vitest, neben `zoomFrei.guard.test.ts`) verbietet ein `<script>` ohne `src` in
  `index.html`. Ein zweiter Test prüft am Plugin, dass das gebaute HTML das Skript vor dem
  Modul-Einstieg und mit einem Pfad unter `/assets/` lädt.
- Kommentare im HTML, die auf die Skripte zeigen (FOUC, LFH-397), wandern mit.

### D6 — ADR, Regeln, Doku

- **ADR-0116** (nächste freie Nummer, vor dem PR gegen `origin/alpha` prüfen):
  „Jede Antwort trägt Rahmenschutz und Referrer-Policy; die App-CSP gilt zunächst nur als
  Report-Only“. Regeln (MUST): Köpfe aus D1 an jeder Antwort; `no-store` unter `/api/` ohne
  eigenen Kopf; kein Inline-Skript in `index.html`; jede Route-eigene CSP enthält
  `frame-ancestors 'none'`; HSTS nur mit `--hsts` unter `--tls`. Prüfung: `verbiete`
  Inline-Skripte in `frontend/index.html` und `verlange` die Konstanten in `src/schutzkoepfe.rs`, nach den Hilfen
  in `docs/architektur/AGENTS.md`. `gilt_fuer`: `src/app.rs`, `src/schutzkoepfe.rs`,
  `src/static_files.rs`, `src/routes/support.rs`, `frontend/index.html`.
- `src/AGENTS.md`, „Backend — Schutzköpfe“: die neuen Köpfe, die Lage der `no-store`-Schicht
  (außerhalb der Kompression), die Regel „eigene CSP einer Route enthält `frame-ancestors
  'none'`“, und dass die App-CSP Report-Only ist bis zur Folgeaufgabe. Der Satz „Weitere Köpfe
  … sind eine eigene Entscheidung“ fällt weg. Im Abschnitt „Anhänge“ (Satz „Eine künftige
  App-CSP muss …“) auf die Policy in `src/schutzkoepfe.rs` verweisen statt sie zu beschreiben.
- `docs/betrieb-tls.md`: ein Absatz zu HSTS (`--hsts` nur, wenn jedes Gerät dem Zertifikat
  traut, weil es öffentlich gültig ist; nicht mit mkcert oder eigener CA im Einsatz-LAN; hinter
  einem Proxy setzt der Proxy ihn). `docs/betrieb/env-registry.md`: `LIFELINE_HSTS`.
- Architekturdoku (arc42): ob ein Kapitel zur Sicherheit die Köpfe nennt, prüft der Plan nach
  der Mitänderungsregel in `docs/architektur/AGENTS.md`.

### D7 — Tests

Rust, `tests/schutzkoepfe.rs` (bestehender Aufbau mit `kopf()`):

- An denselben Antworten wie heute (JSON, 401, unbekannte `/api/`-Route, Frontend-Fallback, 405,
  Anhang-Download): genau ein `Content-Security-Policy`, der `frame-ancestors 'none'` enthält,
  und genau ein `Referrer-Policy: strict-origin-when-cross-origin`.
- `no-store`: an einer JSON-Antwort unter `/api/`, an einem CSV-Export (z. B. Personen), an
  401/404 unter `/api/`. Eine Route mit eigenem Kopf (Logo `private, no-cache` oder Anhang)
  behält ihren Wert, genau einmal. Außerhalb von `/api/` (Fallback) kein `no-store`.
- Kompression bleibt: eine JSON-Antwort über 1 KiB mit `Accept-Encoding: gzip` kommt gepackt
  **und** mit `no-store`. Steht ein solcher Test schon, wird er erweitert.
- HSTS: ohne Option kein `Strict-Transport-Security`; mit `RouterOptionen { hsts: true, … }`
  genau der Wert der Konstante.

Unit-Tests in `src/static_files.rs`: `baue_antwort` setzt die scharfe CSP und die Report-Only-
CSP für HTML, für ein Asset und an `libheif_antwort`. In `src/config.rs`: `--hsts` ist per
Vorgabe aus, wird geparst, und `hsts_aktiv()` ist nur bei `tls && hsts` wahr.

Frontend: der Wächter aus D5 und die umgezogenen Spiegel-Tests.

### D8 — Prüflauf gegen den eingebetteten Build

Einmal vor dem PR: Frontend bauen, Backend mit eingebettetem Bundle bauen und mit Demo-Daten
starten, die Hauptseiten direkt über den Backend-Port öffnen (Anmeldung, Theme und Helligkeit
nach Neuladen, Einsatzübersicht,
Lagekarte mit Offline-Karte, ETB, ein Druck, Einstellungen) und die Konsole nach
„Content Security Policy“ durchsuchen. Das Ergebnis (welche Report-Only-Verstöße, welche
nicht) steht im PR und in der Folgeaufgabe. Das Skript bleibt **nicht** im Repo; einen
dauerhaften Prüflauf gegen den Prod-Build baut die Folgeaufgabe.

Die scharfen Köpfe dürfen dabei **keinen** Fehler erzeugen. Tut der Report-Only-Teil es,
ist das ein Befund für die Folgeaufgabe, kein Blocker.

### D9 — Folgeaufgabe

Über `zunder-task-anlegen`: „App-CSP scharf schalten“. Inhalt: Befunde aus D8, Prüfung von
libheif, hls.js, maplibre `blob:` und Tauri-IPC auf echten Geräten, dauerhafter Prüflauf gegen
den Prod-Build, Entscheidung zu Kartenproxy-Pflicht und Webcam-Proxy (würde `https:` aus der
Policy nehmen).

## Was beim Bauen offen bleibt

- Name und genaue Gestalt des Moduls für die Konstanten und der `no-store`-Middleware.
- Ob `baue_antwort` die CSP an jedes Asset hängt oder nur an HTML und JS (D3 sagt „jede“;
  einfacher und schadet nicht).
- Welche Kartenroute unter `/api/map/` heute ohne `Cache-Control` antwortet und künftig einen
  eigenen setzen sollte (D2).
- Reihenfolge der Schichten im Detail, solange D2 (außerhalb der Kompression) und D1 (ganz
  außen) gelten.
