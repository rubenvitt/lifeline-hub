# App-CSP scharf schalten (LLH-2234)

Zunder: https://zunder.rubeen.dev/#/aufgabe/zkxw12xzgdzveud0hx4f2at7

Herkunft: Folgeaufgabe zu LLH-2191 (Schutzköpfe, ADR-0117,
`docs/superpowers/specs/2026-11-30-mgys1p4b-schutzkoepfe-design.md`, D8/D9). Am 01.12.2026 mit
dem Menschen abgestimmt: Punkte 1–7 des Kommentars an der Aufgabe, Antwort „passt“.

## Absicht

Seit LLH-2191 hängt die volle App-CSP nur als `Content-Security-Policy-Report-Only` am
eingebetteten Frontend. Scharf gelten nur `frame-ancestors`, `object-src`, `base-uri` und
`form-action`. Ein künftiges XSS liefe damit weiter ohne Bremse: Fremdskripte, `eval` und
Abfluss an beliebige Hosts sind erlaubt. Diese Änderung schaltet die volle Policy scharf. Damit
sie dabei keine Hülle und keine Funktion bricht, kommen drei Dinge dazu: ein dauerhafter
Prüflauf gegen den Prod-Build, ein Endpunkt, der Verstöße echter Geräte ins Server-Log bringt,
und ein Notausgang ohne neues Release.

## Ziele

- Das eingebettete Frontend trägt die volle App-CSP als `Content-Security-Policy`.
- Ein e2e-Prüflauf gegen den Prod-Bundle wird bei jedem CSP-Verstoß rot. Er deckt die
  Hauptseiten und die bisher ungeprüften Funktionen ab: HEIC-Vorschau, Drohnen-Livebild,
  Kartenbild/Lageplan als Ebene, direkte Kartenquelle und Webcam-Bild.
- Verstöße echter Geräte landen gedrosselt im Server-Log (`POST /api/csp-reports`), ohne Pfade,
  Einsatz-IDs oder Personendaten.
- Der Betreiber kann mit `--csp-nur-bericht` auf den Stand vor dieser Änderung zurückstellen
  (Mindest-CSP scharf, volle Policy Report-Only), ohne neues Release.
- Direkte Kartenquellen mit `http://` lassen sich nicht mehr anlegen. Bestehende zeigt die
  Verwaltung als „lädt nicht“ an.
- Eine Webcam mit `http://` zeigt den Link „Bild öffnen“ statt eines leeren Bildes.
- ADR-0127 ersetzt ADR-0117 vollständig.

## Nicht-Ziele

- **Kein Pflicht-Proxy für Kartenquellen und kein Bild-Proxy für Webcams.** `https:` bleibt in
  `img-src` und `connect-src`. Der Abfluss an fremde https-Hosts bleibt also offen; geschlossen
  sind Fremdskripte, `eval`, Inline-Skripte, Rahmen und `http:`.
- **`style-src 'unsafe-inline'` bleibt.** antd (CSS-in-JS) und der `<style>` der iOS- und
  Android-Hülle brauchen es. Nonces oder Hashes für antd sind eine eigene Aufgabe.
- Die lokale CSP der Tauri-Hülle (`src-tauri/tauri.conf.json`, `security.csp`) gilt nur für
  deren eigene Seiten (Einrichtung, „nicht erreichbar“). Sie bleibt unverändert.
- Keine `Permissions-Policy`, kein `X-Frame-Options` (Begründung unverändert aus LLH-2191).
- Kein Speichern der Berichte in der Datenbank und keine Anzeige in der Oberfläche. Das Log
  reicht für die Diagnose.

## Anti-Ziele (wäre ein Fehlschlag, obwohl es technisch läuft)

- Eine Hülle oder Funktion bricht im Einsatz: Anmeldung (auch OIDC und App-Code), Karte (online,
  offline, direkte Quelle), HEIC-Vorschau, Drohnen-Livebild, Druck, Tauri-IPC (Benachrichtigung,
  Download, Druck), der eingefügte Stil von iOS und Android.
- Der Bericht-Endpunkt wird zum Einfallstor: Log-Flut, Speicher ohne Grenze, CPU durch große
  Körper, Personendaten (Pfade mit Einsatz-IDs, Suchbegriffe in Query-Strings) im Log.
- Ein Prüflauf, der grün bleibt, weil er Verstöße gar nicht sehen kann: falscher Origin (Vite
  statt Backend), Listener zu spät registriert, Policy gar nicht scharf.
- Der Notausgang greift nicht: der Schalter ändert nur einen Teil der Antworten (etwa den HEIC-
  Decoder nicht).

## Befunde aus dem Scope (01.12.2026)

- **libheif 1.23.5:** Der Glue enthält kein `new Function` und kein `eval` (gesucht im
  ausgelieferten `libheif-wasm/libheif.js`). `'wasm-unsafe-eval'` reicht, kein `'unsafe-eval'`.
  Der Worker ist ein Modul-Worker vom selben Server (`frontend/src/heic/dekodiereHeic.ts`).
- **hls.js 1.7.4:** Vite bündelt `dist/hls.mjs`. Das ESM hat keinen eingebetteten Worker
  (`hasUMDWorker()` falsch, kein `workerPath` gesetzt), also wandelt hls.js im Hauptthread um und
  legt keinen blob-Worker an. Das Video kommt über `/api/incidents/{id}/drone/video/{key}/hls/…`.
  MSE braucht `media-src blob:`.
- **maplibre 6.20:** Der Worker ist eine Datei vom selben Server (`maplibreWorker.ts`,
  `setWorkerUrl`). Bild-Ebenen aus `blob:` (`bildLayer.ts`, Kartenbild, Lageplan, UHS-Plan) laden
  über `img-src`/`connect-src blob:`. Direkte Quellen lädt maplibre per `fetch` (`connect-src`).
  Glyphen sind PBF, keine CSS-Schriften (`font-src` ist nicht betroffen).
- **Hüllen:** iOS (WKUserScript), Android (`addDocumentStartJavaScript`) und Tauri
  (`initialization_script`, `eval`) bringen Skripte nativ ein. Dafür gilt die Seiten-CSP nicht.
  Der Stil der iOS- und Android-Hülle ist ein per Skript erzeugtes `<style>` und braucht
  `'unsafe-inline'`. Die Tauri-IPC nutzt `ipc://localhost` (macOS/Linux) bzw.
  `http://ipc.localhost` (Windows), beide sind in `connect-src` erlaubt. Fällt Tauri auf
  postMessage zurück, zeigt das ein Bericht.
- **Webcams:** `<img src>` direkt vom Betreiber (`FachebenenInspector.tsx`, `WebcamStandbild`).
  `nurWeb` lässt `http://` zu.
- **Direkte Kartenquellen:** `validiere_online` (`src/routes/karte.rs`) prüft die URL nur auf
  „nicht leer“.
- **Prüflauf:** Es gibt schon einen Weg, den Prod-Bundle mit echten Köpfen zu sehen. Das
  e2e-Backend (Debug-Build) liest `frontend/dist` vom Dateisystem und hängt dieselben Köpfe an
  (`static_files::baue_antwort`); `e2e/lagekarte-offline-precache.spec.ts` nutzt das mit
  `test.use({ baseURL: backendUrl })`. Schritt 7 von `check-all.sh` stellt `frontend/dist`
  bereit.
- Eigener Code: kein `eval`, kein `new Function`, keine `javascript:`-Links, keine iframes, kein
  `srcdoc`. Druck per `window.print()`, Downloads über `blob:`-Anker (Navigation, nicht von der
  CSP betroffen). Schriften sind eigene woff2-Dateien über 4 KiB, also kein `data:` in `font-src`.
  Ein Grenzfall: `skizzeAlsBild.ts` bettet `@font-face` mit `data:` in ein SVG, das als `blob:`-
  Bild geladen wird. Ein Bild-SVG unterliegt nicht der Seiten-CSP; der Prüflauf bestätigt das.

## Ansätze

**Prüflauf.** Abgestimmt war „eine neue Playwright-Config ohne Vite“.
- **a, gewählt (meine Wahl beim Nachlesen):** eine e2e-Spec in der bestehenden Suite, die wie die
  Precache-Spec gegen den Backend-Origin läuft.
  - Kein eigener Release-Build, keine zweite Config, kein zweiter Backend-Start.
  - Sie fährt in Chromium und, über die bestehenden Projekte, in Firefox und WebKit.
  - Der Debug-Build liefert `frontend/dist` mit genau dem Code von `baue_antwort`, den auch das
    Release nutzt.
- **b, verworfen:** eigene Config gegen ein Release-Binary. Sie bringt keinen zusätzlichen
  Beleg: Es sind dieselben Köpfe aus demselben Code, nur eingebettet statt gelesen. Dafür kostet
  sie einen Release-Bau (über 10 min) je Lauf.

**Scharf schalten.**
- **a, gewählt:** in diesem PR, mit dem Schalter `--csp-nur-bericht` als Notausgang.
- **b, verworfen:** zwei PRs (erst Prüflauf und Endpunkt, dann scharf). Das ist langsamer, und die
  Geräteprüfung vor dem Merge plus der Notausgang decken das Risiko ab.

**Kartenquellen/Webcams.**
- **a, gewählt:** direkt mit `https:`, `http://` abgelehnt bzw. als Link.
- **b, verworfen:** Proxy-Pflicht und Webcam-Proxy, um `https:` zu streichen. Das bricht
  bestehende direkte Quellen, belastet den Server und braucht für Webcams eine SSRF-Allowlist.

**Bericht-Endpunkt.**
- **a, gewählt:** `report-uri` und `report-to`, gedrosselt ins Log.
- **b, verworfen:** nur die Konsole. Auf iOS und Android sieht dann niemand einen Verstoß.

## Entscheidungen

### D1 — Die Policy

Eine Konstante `FRONTEND_CSP` in `src/schutzkoepfe.rs` (die bisherige Mindest-CSP heißt künftig
`FRONTEND_CSP_MINDEST` und gilt nur noch im Notausgang):

```
default-src 'self';
script-src 'self' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https:;
connect-src 'self' blob: https: ipc: http://ipc.localhost;
font-src 'self';
worker-src 'self' blob:;          ← D6: 'self' allein, wenn der Prüflauf es belegt
media-src 'self' blob:;
manifest-src 'self';
object-src 'none';
base-uri 'none';
form-action 'self';
frame-ancestors 'none';
report-uri /api/csp-reports;
report-to csp
```

Dazu der Kopf `Reporting-Endpoints: csp="/api/csp-reports"` an denselben Antworten. Firefox kennt
nur `report-uri`, Chromium nutzt `report-to`, wenn beides steht; deshalb stehen beide.
`report-uri` ist relativ und zeigt damit immer auf den eigenen Server, auch hinter einem Proxy.

### D2 — Wo der Kopf hängt, und der Notausgang

Jede Antwort aus `static_files` (`baue_antwort` und `libheif_antwort`, also HTML, Assets, Worker,
Service Worker und HEIC-Decoder) trägt:

| Modus | `Content-Security-Policy` | `Content-Security-Policy-Report-Only` | `Reporting-Endpoints` |
|---|---|---|---|
| Vorgabe (scharf) | `FRONTEND_CSP` | — | ja |
| `--csp-nur-bericht` | `FRONTEND_CSP_MINDEST` | `FRONTEND_CSP` | ja |

Der Schalter heißt `--csp-nur-bericht`, Env `LIFELINE_CSP_NUR_BERICHT`, Vorgabe aus, im Stil von
`--hsts` in `src/config.rs`. Der Modus erreicht `static_files::serve` über den Fallback in
`app.rs` (wie heute `heic_decoder`). Die Köpfe werden nicht mehr mit `from_static` gesetzt,
sondern aus dem Modus gewählt. Beim Start schreibt der Server einmal eine WARN-Zeile, wenn der
Notausgang an ist.

Die übrigen Antworten (API, Anhänge mit `ANHANG_CSP`, Fallback-Schicht `FRAME_ANCESTORS_CSP`)
bleiben unverändert.

**Der Notausgang erreicht auch installierte Service Worker** (Gegenlese, mit dem Menschen
abgestimmt am 01.12.2026, „1a“). Der Service Worker (`generateSW`, `navigateFallback`) liefert
`index.html` aus dem Precache, mit den Köpfen vom Zeitpunkt des Speicherns. Damit ein Neustart mit
`--csp-nur-bericht` diese Geräte erreicht, ändert `static_files` im Modus `nur-bericht` beim
Ausliefern von `sw.js` die Revision von `index.html` im eingebetteten Precache-Manifest (etwa ein
angehängtes `-csp-bericht`). Der Browser sieht einen neuen Service Worker, `onNeedRefresh` zeigt den
vorhandenen Hinweis „Aktualisierung verfügbar“, und der neue Worker holt `index.html` mit den
Report-Only-Köpfen. Zurück auf scharf ändert die Revision wieder, derselbe Weg. Die Assets unter
`assets/` (auch die Worker-Skripte) behalten ihre gespeicherte Policy; das betrifft nur die
Worker-CSP von HEIC und maplibre, die den Notausgang nicht brauchen (beide laufen scharf ohne
Verstoß, D4). Ein Rust-Test hält fest, dass `sw.js` je Modus eine andere Revision für `index.html`
trägt und im scharfen Modus byte-gleich zur Datei ist. Findet `static_files` die Revision nicht
(anderes Manifest-Format nach einem Workbox-Update), schlägt dieser Test fehl, statt still nichts zu
tun.

### D3 — Bericht-Endpunkt `POST /api/csp-reports`

- **Ohne Anmeldung.** Der Browser schickt keine Anmeldung mit, und ein Verstoß auf der
  Anmeldeseite soll auch ankommen. Die Route wird neben den anderen öffentlichen Routen
  eingehängt und braucht keinen CSRF-Schutz (sie ändert keinen Zustand).
- **Nimmt** `application/csp-report` (ein Objekt `csp-report`, von `report-uri`) und
  `application/reports+json` (eine Liste von Berichten mit `type: "csp-violation"`, von
  `report-to`). Andere Typen ergeben 415.
- **Körper höchstens 16 KiB**, darüber 413. Antwort immer `204`, auch wenn nichts geloggt wird.
- **Ins Log kommen nur:** die wirksame Direktive (`effective-directive` bzw. `effectiveDirective`,
  gekürzt auf 64 Zeichen) und die **Origin** der blockierten Quelle (Schema und Host, ohne Pfad
  und Query; `inline`, `eval`, `data`, `blob` bleiben als Wort stehen). Dazu `disposition`
  (`enforce`/`report`) und der Pfadtyp der Seite, grob gefasst („App“ oder „HEIC-Decoder“).
  Nie die Dokument-URL, Referrer, `script-sample`, Quelltextzeile oder Kopfzeilen.
- **Drosselung in zwei Stufen:**
  1. Je Quelle (IP-Gruppe wie `auth::rate_limit`, IPv6 /64) ein Token-Bucket (Muster
     `public_api::drossel::Rate`), etwa 30 am Stück und eine je 2 Sekunden. Ist er leer, wird der
     Bericht verworfen, Antwort trotzdem 204.
  2. Gleiche Schlüssel (Direktive, Origin, Disposition) zählt eine Tabelle mit höchstens 256
     Einträgen. Der erste Bericht eines Schlüssels schreibt sofort eine WARN-Zeile. Danach
     schreibt der Schlüssel höchstens eine Zeile je `log_drossel::SAMMEL_ABSTAND` mit der Zahl
     seither (Muster `Sammelzeile`). Ist die Tabelle voll, zählt eine gemeinsame Sammelzeile
     „weitere Schlüssel“.
- **Log-Ziel:** `tracing::warn!(target: "csp", …)` mit festen Feldern `direktive`, `quelle`,
  `disposition`, `anzahl`, damit der Betreiber per `RUST_LOG`/journal danach filtern kann.

### D4 — Prüflauf `frontend/e2e/csp-prod-bundle.spec.ts`

- Läuft wie `lagekarte-offline-precache.spec.ts` gegen den Backend-Origin
  (`test.use({ baseURL: backendUrl })`). Fehlt `frontend/dist`, scheitert sie mit klarer
  Meldung, statt still zu überspringen: Schritt 7 stellt den Bundle bereit, und eine stumm
  übersprungene CSP-Prüfung ist das Anti-Ziel.
- **Sammeln:** `page.addInitScript` registriert vor jedem Skript der Seite einen Listener auf
  `securitypolicyviolation` (an `document`, mit `capture`) und legt Direktive und blockierte URI
  in ein Fenster-Feld. Zusätzlich hört der Test auf `page.on('console')` nach „Content Security
  Policy“ (für Verstöße in Workern, die das Fenster nicht sieht). Am Ende jedes Schritts muss
  beides leer sein.
- **Gegenprobe (tragend):**
  - Die Antwort auf `/` trägt `Content-Security-Policy` mit `script-src 'self'` und keinen
    Report-Only-Kopf.
  - Ein per `page.evaluate` eingefügtes `<img src="http://csp-gegenprobe.invalid/x.png">` löst
    genau einen `img-src`-Verstoß aus. Damit sind Listener und Scharfschaltung belegt.
- **Schritte** (Demo-Daten, Admin angemeldet, je ein `test.step`):
  1. Hauptseiten: Start, Einsatzübersicht, Einsatzseite, ETB, Einstellungen, Hilfe, eine
     Druckansicht.
  2. Lagekarte mit Offline-Karte. Dabei wird der maplibre-Worker geladen.
  3. HEIC: `frontend/src/heic/__fixtures__/hochkant.heic` als Anhang hochladen und die Vorschau
     öffnen (Modul-Worker, WASM).
  4. Kartenbild bzw. Lageplan als Ebene (Helfer aus `e2e/lageplan-kern.ts`), damit die
     `blob:`-Bildquelle in maplibre lädt.
  5. Drohnen-Livebild mit `e2e/drohne-fixture` (Helfer `e2e/drohne-kern.ts`), damit MSE greift.
     In WebKit unter Linux fehlt MSE/HLS ggf.; dann läuft dieser Schritt nur in Chromium und
     Firefox, mit Begründung im Test.
  6. Direkte Kartenquelle: per Admin-API eine Online-Quelle mit `proxy=false` und
     `https://kacheln.csp-probe.invalid/style.json` anlegen, als Grundkarte wählen. Die Anfrage
     scheitert am Netz, aber ohne CSP-Verstoß (der Browser prüft die CSP vor dem Netz).
  7. Webcam: ein `<img>` mit `https://webcam.csp-probe.invalid/bild.jpg` ins Dokument. Das belegt
     `img-src https:` ohne die Autobahn-API, die im Lauf nicht erreichbar ist. Das Verhalten von
     `WebcamStandbild` selbst prüft Vitest (D7).
- **Bericht-Endpunkt im Lauf:** Ein letzter Schritt schickt einen Bericht per `fetch` an
  `/api/csp-reports` und erwartet 204. Den Rest des Endpunkts prüfen die Rust-Tests (D3).
- Projekte: Chromium, Firefox und WebKit. Die Spec kommt in die Muster von `playwright.config.ts`
  (`testMatch` je Browser), damit Firefox und WebKit sie fahren. Headless-Firefox hat kein WebGL2
  (`OHNE_WEBGL_SPECS`), die Lagekarte kommt dort nicht hoch. Die Kartenschritte (2, 4, 6) laufen
  deshalb nur in Chromium und WebKit, die übrigen in allen drei (meine Wahl: WebKit ist die
  Engine von iOS und macOS-Tauri, Firefox fehlt bei der Karte ohnehin keine Hülle).

### D5 — Kartenquellen mit `http://`

- `validiere_online` lehnt `proxy=false` mit einer URL ab, die nicht mit `https://` beginnt
  (Groß/Klein egal, getrimmt). Beim Aktualisieren (`validiere_online_patch`) gilt das nur, wenn
  der PATCH `url` oder `proxy` enthält, geprüft gegen den Zustand danach. So lässt sich eine
  kaputte Quelle weiter umbenennen oder abschalten (meine Wahl). Meldung mit 422
  (`AppError::UnprocessableEntity`, Statuscode-Konvention in `src/AGENTS.md`: Form gültig, Lage
  verbietet): „Direkte Kartenquellen brauchen https://. Für http-Quellen den Server-Proxy
  einschalten.“ Proxied Quellen bleiben, wie sie sind (der Server lädt sie, die CSP betrifft sie
  nicht).
- Bestehende `http://`-Direktquellen bleiben gespeichert. Die Verwaltung
  (`OnlineQuellenVerwaltung.tsx`) zeigt an ihnen ein Warn-Tag „lädt nicht (http)“ mit Tooltip
  „Der Browser blockt direkte http-Quellen. Proxy einschalten oder auf https umstellen.“ Eine
  Migration gibt es nicht: Der Betreiber entscheidet, ob er den Proxy will oder eine https-URL hat.

### D6 — `worker-src` enger

Belegt der Prüflauf, dass kein Worker aus `blob:` kommt (HEIC und Seiten in allen drei Browsern,
maplibre in Chromium und WebKit, s. D4), fällt `blob:` aus `worker-src`. Sonst bleibt es, und der
Grund steht am Kommentar in `schutzkoepfe.rs`. Das ist ein Ergebnis des Laufs, keine offene
Frage an den Menschen.

### D7 — Webcams mit `http://`

`WebcamStandbild` bekommt die Bild-URL wie bisher über `nurWeb`. Beginnt sie mit `http://`
(nicht `https://`), zeigt die Komponente statt `<img>` einen Link „Bild öffnen“ (neues Fenster,
`rel="noopener noreferrer"`) mit dem Hinweis „Standbild nur über http verfügbar“. Ein Vitest
hält das fest. `https://` bleibt unverändert.

### D8 — ADR und Regeln

- **ADR-0127** (Nummer beim Anlegen gegen `origin/alpha` und offene PRs prüfen,
  `scripts/check-adr-nummern.sh`): „Die App-CSP gilt scharf; Verstöße gehen gedrosselt ins Log,
  ein Schalter stellt auf Report-Only zurück“. `ersetzt: ADR-0117`. Sie übernimmt alle Regeln von
  ADR-0117, die weiter gelten (Rahmenschutz und Referrer-Policy an jeder Antwort, `no-store`
  unter `/api/`, HSTS nur mit `--hsts` unter `--tls`, kein Inline-Skript in `index.html`). Neu
  dazu kommen die scharfe Policy (D1), der Notausgang (D2), der Endpunkt ohne Personendaten (D3),
  der Prüflauf (D4) und `https://` für direkte Quellen (D5). Ihre `## Prüfung` verlangt die
  Konstanten und den Schalter und verbietet `FRONTEND_CSP_REPORT_ONLY`.
- **ADR-0117:** `status: ersetzt`, `ersetzt_durch: ADR-0127`.
- **`src/AGENTS.md`:** „Backend — Schutzköpfe“ nachziehen (scharfe Policy, Notausgang, Endpunkt,
  „wer eine neue Quelle braucht: Konstante in `schutzkoepfe.rs`, Begründung am Kommentar,
  Schritt in `csp-prod-bundle.spec.ts`“). Der Absatz unter „Anhänge“, der
  `FRONTEND_CSP_REPORT_ONLY` nennt, verweist danach auf `FRONTEND_CSP`. Verweise per `grep`
  nachziehen.
- **Mitänderungen:** `docs/architektur/AGENTS.md` und `docs/anwender/AGENTS.md` nennen, welche
  Kapitel bei einer neuen ADR bzw. einem neuen Server-Schalter mitzuändern sind (etwa Kapitel 8
  oder 11 der Architekturdoku, Betriebshinweise zu Schaltern). Der Builder folgt diesen Regeln.

### D8a — Austausch-HEIC-Decoder

Abgestimmt am 01.12.2026 („2a“): Die Policy bleibt auch mit `--heic-decoder-verzeichnis` streng.
Ein Austausch-Decoder (LGPL, LFH-1000) muss ohne dynamische Codeerzeugung gebaut sein (Emscripten
`-sDYNAMIC_EXECUTION=0`, wie der mitgelieferte libheif-js 1.23.5). Sonst bricht nur die
HEIC-Vorschau, der Verstoß (`script-src`, `eval`) steht im Log, und der Betreiber kann
`--csp-nur-bericht` setzen. Die Bedingung steht in ADR-0127, in `frontend/src/heic/LIESMICH.md`
und in der Hilfe des Schalters `--heic-decoder-verzeichnis`.

### D9 — Geräteprüfung vor dem Merge (Mensch)

Der PR enthält eine Prüfliste für iOS, Android und die Desktop-Hülle (macOS, Windows): Anmeldung,
Lagekarte, ein Foto/HEIC hochladen, Benachrichtigung (Desktop), Download (Desktop), Druck. Dazu
der Befehl, mit dem man im Server-Log nach `target=csp` sucht. Der PR bleibt bis zu dieser Prüfung
offen. Funde gehen zurück in die Policy oder als Aufgabe auf das Board.

## Rahmenbedingungen

- Integrationsbasis `alpha`. Routen englisch (`/api/csp-reports`), Bezeichner nach
  `AGENTS.md` (Fachbegriffe deutsch, Technik englisch).
- Keine neue Abhängigkeit (Drossel und Sammelzeile gibt es schon).
- Kein Inline-Skript (Wächter `vorlauf.guard.test.ts` bleibt).
- `check-all.sh --geaendert --ohne-e2e` vor dem PR. Die neue e2e-Spec läuft auf `alpha`. Vor dem
  PR fahre ich sie einmal lokal gegen `frontend/dist`, damit sie nicht rot geboren wird.

## Was beim Bauen offen bleibt (Sache des Builders)

- Name und Ort des Moduls für den Endpunkt (etwa `src/routes/csp_berichte.rs`) und der
  Drossel-Tabelle.
- Wie der Modus in `static_files::serve` kommt (Parameter wie `heic_decoder` oder ein Feld im
  App-State).
- Genaue Kürzung von `blocked-uri` zur Origin bei Sonderwerten (`about`, leere Strings,
  Erweiterungs-Schemata wie `chrome-extension`). Erweiterungen erzeugen Lärm; sie zählen wie
  jeder andere Schlüssel und fallen unter die Drossel.
- Welche Demo-Einsatz-Pfade die Spec nutzt und wie sie die Druckansicht öffnet.
