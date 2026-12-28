# CodeQL-Triage (GitHub Code Scanning)

CodeQL läuft seit LLH-1664 (12.11.2026) über einen eigenen Workflow,
`.github/workflows/codeql.yml`: bei jedem Push auf `alpha` und montags, **nicht mehr bei jedem
PR-Push**. Das Default Setup davor fuhr bei jedem Push auf einen PR vier Jobs (Rust rund 20 min)
und ließ sich in den Auslösern nicht einstellen; die Grenze der CI ist die Zahl gleichzeitiger
Jobs. Entscheidung von Ruben: ein Fund erscheint erst nach dem Merge im Security-Tab, dafür
wartet kein PR mehr auf CodeQL. Sprachen, Standard-Queries und Kategorien
(`/language:<sprache>`) sind dieselben wie im Default Setup, die Alerts unten bleiben also
zugeordnet.

Es gibt weiterhin bewusst keine
`.github/codeql/codeql-config.yml` und keine repoweite `query-filters`-Liste. Der Grund ist
derselbe, aus dem `cargo clippy -D warnings` nicht im Gate steht (`AGENTS.md`, „Qualitäts-Gates"):
**ein abgeschalteter Query ist von einem bestandenen nicht zu unterscheiden.** Wer
`rust/insecure-cookie` repoweit ausfiltert, um zwölf begründete Fundstellen loszuwerden, ist
gegen die dreizehnte blind — und zwar ohne roten Test und ohne Fehlerbild.

Stattdessen wird **je Alert** entschieden und die Entscheidung im Security-Tab hinterlegt
(*Dismiss → „Used in tests"* / *„Won't fix"*). Diese Datei ist die Begründung dazu, damit die
nächste Sichtung nicht bei null anfängt.

**Diese Datei ist kein Freibrief.** Ein neuer Fund derselben Query ist **nicht** automatisch
gedeckt: gedeckt ist die hier benannte Zeile mit der hier benannten Ursache. Wer eine neue
Fundstelle einträgt, schreibt die Messung dazu, nicht den Verweis auf einen Nachbareintrag.

**Alerts ohne Security-Tab lesen** (LLH-2348): Der Workflow „Sicherheitsmeldungen“
(`.github/workflows/sicherheitsmeldungen.yml`, nur Handstart) legt alle Alerts mit Zustand,
Regel, Ort und Dismiss-Grund als Artefakt `sicherheitsmeldungen` ab. So sichtet eine
Claude-Sitzung, deren GitHub-Zugang die Code-Scanning-API nicht lesen darf, die Meldungen
trotzdem; geschlossen wird weiter im Security-Tab.

Stand: 03.10.2026 · Alerts #1–#25, dazu #20/#29/#33 aus PR #403 (LFH-792).
Nachgetragen 01.12.2026 (LLH-2350): erste Sichtung über den Workflow, 35 offene Alerts. Ein Teil
stand nur offen, weil im Security-Tab nie geschlossen wurde, ein Teil, weil verschobene Zeilen neue
Nummern bekamen (Nummern unten ergänzt). Neu sind die Abschnitte zu
`rust/hard-coded-cryptographic-value` und `rust/unsafe-deserialization`; #73 ist behoben.
Nachgetragen 07.12.2026 (Wochenlauf, LLH-2348): 12 neue Alerts, keiner ein echter Fund. #84 zu
`rust/insecure-cookie`, #85–#87 zu `rust/uncontrolled-allocation-size`, neu der Abschnitt zu
`actions/cache-poisoning/poisonable-step` (#76–#83).
Nachgetragen 14.12.2026 (Wochenlauf, LLH-2597): 26 neue Alerts, keiner ein echter Fund. #88 und
#107–#112 zu `rust/insecure-cookie` (Umbau auf `__Host-`-Namen, LLH-2397), #90–#106 zu
`rust/hard-coded-cryptographic-value` (Threema-Callback, fast alles Tests), #89 und #113 zu
`rust/unsafe-deserialization`.
Nachgetragen 21.12.2026 (Wochenlauf, LLH-2639): 6 neue Alerts, keiner ein echter Fund. #114/#115
zu `rust/uncontrolled-allocation-size`, neu die Abschnitte zu
`js/incomplete-multi-character-sanitization` (#116/#117) und `rust/non-https-url` (#118/#119).
Nachgetragen 28.12.2026 (Wochenlauf, LLH-2713): 46 offene Alerts. 41 davon sind schon begründete
Alerts unter neuer Nummer, weil der Code in die Crates umgezogen ist (Abschnitt „Umzug in die
Crates“). Neu sind fünf, keiner ein echter Fund: #136 zu `rust/unsafe-deserialization`, #147 zu
`rust/insecure-cookie`, #120 zu `js/incomplete-multi-character-sanitization`, neu der Abschnitt
zu `js/incomplete-sanitization` (#121, #123).

## Umzug in die Crates (28.12.2026)

Mit LLH-2697 und LLH-2698 (27.12.2026) zog der Code aus `src/` nach `crates/lifeline-kern/` und
`crates/lifeline-fachmodule/`. CodeQL bildet den Fingerabdruck auch über den Pfad und legte
deshalb für jede schon begründete Stelle einen neuen Alert an. Die folgenden 41 haben dieselbe
Regel, dieselbe Datei unter `src/` und dieselbe Zeile wie der alte Alert, der Code ist unverändert.
Es gilt die Begründung des alten Alerts weiter unten, mit demselben Dismissal-Grund.

| Neu | Alt | Query | Ort | Grund |
|---|---|---|---|---|
| #124 | #118 | `rust/non-https-url` | `crates/lifeline-kern/src/ausgehend.rs:220` | used in tests |
| #125 | #119 | `rust/non-https-url` | `crates/lifeline-kern/src/ausgehend.rs:248` | used in tests |
| #126 | #4 | `rust/path-injection` | `crates/lifeline-fachmodule/src/karte/download.rs:270` | won't fix |
| #127 | #46 | `rust/path-injection` | `crates/lifeline-fachmodule/src/karte/download.rs:271` | won't fix |
| #128 | #114 | `rust/uncontrolled-allocation-size` | `crates/lifeline-fachmodule/src/fernmeldewesen/fassung.rs:180` | false positive |
| #129 | #85 | `rust/uncontrolled-allocation-size` | `crates/lifeline-fachmodule/src/helfer/anmeldung.rs:247` | false positive |
| #130 | #86 | `rust/uncontrolled-allocation-size` | `crates/lifeline-fachmodule/src/helfer/sichtung.rs:201` | false positive |
| #131 | #87 | `rust/uncontrolled-allocation-size` | `crates/lifeline-fachmodule/src/helfer/sichtung.rs:253` | false positive |
| #132 | #115 | `rust/uncontrolled-allocation-size` | `crates/lifeline-fachmodule/src/helfer/sichtung_stand.rs:194` | false positive |
| #133 | #38 | `rust/request-forgery` | `crates/lifeline-fachmodule/src/geocoding/mod.rs:176` | won't fix |
| #134 | #67 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/public_api/meldung_vorschlag.rs:114` | false positive |
| #135 | #58 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/instanz/extractor.rs:397` | false positive |
| #137 | #61 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/benutzer_einstellungen/mod.rs:95` | false positive |
| #138 | #60 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/vorlagendokument/verteiler.rs:111` | false positive |
| #139 | #89 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/externe_stelle/mod.rs:142` | false positive |
| #140 | #113 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/freies_zeichen/pruefung.rs:88` | false positive |
| #141 | #62 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/meldung/mod.rs:257` | false positive |
| #142 | #63 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/nachforderung/mod.rs:253` | false positive |
| #143 | #64 | `rust/unsafe-deserialization` | `crates/lifeline-fachmodule/src/nachforderung/mod.rs:267` | false positive |
| #144 | #26 | `rust/cleartext-transmission` | `crates/lifeline-fachmodule/src/karte/quellen.rs:123` | false positive |
| #145 | #110 | `rust/insecure-cookie` | `crates/lifeline-fachmodule/src/auth/cookie_uebergang.rs:83` | won't fix |
| #146 | #111 | `rust/insecure-cookie` | `crates/lifeline-fachmodule/src/auth/session.rs:62` | won't fix |
| #148 | #112 | `rust/insecure-cookie` | `crates/lifeline-fachmodule/src/auth/session.rs:68` | won't fix |
| #149 | #94 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:156` | used in tests |
| #150 | #95 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:157` | used in tests |
| #151 | #96 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:158` | used in tests |
| #152 | #97 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:166` | used in tests |
| #153 | #98 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:168` | used in tests |
| #154 | #99 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:170` | used in tests |
| #155 | #100 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:185` | used in tests |
| #156 | #101 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:189` | used in tests |
| #157 | #102 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:192` | used in tests |
| #158 | #68 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:158` | false positive |
| #159 | #69 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:287` | used in tests |
| #160 | #104 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:389` | used in tests |
| #161 | #105 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:392` | used in tests |
| #162 | #106 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:398` | used in tests |
| #163 | #70 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:408` | used in tests |
| #164 | #90 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/ios_push/helfer.rs:34` | false positive |
| #165 | #65 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/ios_push/mod.rs:95` | false positive |
| #166 | #71 | `rust/hard-coded-cryptographic-value` | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:29` | false positive |

Mit LLH-2699 (28.12.2026) zog ein Teil weiter nach `crates/lifeline-einsatz/`. Die Alerts, die
CodeQL dafür neu anlegt, gehören nach derselben Regel hierher. Am selben Tag nachgetragen; der
Code ist Zeile für Zeile derselbe wie beim Alert davor, teils eine Zeile höher:

| Neu | Alt | Query | Ort | Grund |
|---|---|---|---|---|
| #167 | #137 | `rust/unsafe-deserialization` | `crates/lifeline-einsatz/src/benutzer_einstellungen/mod.rs:95` | false positive |
| #168 | #141 | `rust/unsafe-deserialization` | `crates/lifeline-einsatz/src/meldung/mod.rs:257` | false positive |
| #169 | #142 | `rust/unsafe-deserialization` | `crates/lifeline-einsatz/src/nachforderung/mod.rs:252` | false positive |
| #170 | #143 | `rust/unsafe-deserialization` | `crates/lifeline-einsatz/src/nachforderung/mod.rs:266` | false positive |
| #171 | #145 | `rust/insecure-cookie` | `crates/lifeline-einsatz/src/auth/cookie_uebergang.rs:82` | won't fix |
| #172 | #147 | `rust/insecure-cookie` | `crates/lifeline-einsatz/src/auth/sitzung_cookie.rs:42` | won't fix |
| #173 | #146 | `rust/insecure-cookie` | `crates/lifeline-einsatz/src/auth/session.rs:61` | won't fix |
| #174 | #148 | `rust/insecure-cookie` | `crates/lifeline-einsatz/src/auth/session.rs:67` | won't fix |

**Was diesen Eintrag ungültig machen würde:** ein neuer Alert an einer Stelle, deren Code sich
gegenüber dem alten Alert geändert hat. Dann gilt er als neuer Fund.

---

## Behoben (Code geändert)

| Alert | Query | Ort | Was geändert wurde |
|---|---|---|---|
| #24, #25 | `rust/cleartext-logging` | `crates/lifeline-einsatz/src/auth/totp/mod.rs` | Das frisch erzeugte TOTP-Secret stand in zwei `assert!`-Meldungen und wäre bei einem Fehlschlag im CI-Log gelandet. Die Meldungen tragen es nicht mehr; `assert_eq!` nennt die Ist-Länge ohnehin selbst. |
| #11 | `rust/uncontrolled-allocation-size` | `crates/lifeline-fachmodule/src/uhs/platz_repo.rs` | `Vec::with_capacity(menge)` — `menge` kam aus dem Request-Body. Die Grenze lag **nur** in der Route (`1..=50`), das Repo hatte sie als Annahme. Jetzt `platz_repo::MENGE_MAX` als eine Wahrheit: die Route validiert dagegen (422), das Repo klemmt die Schleife. Die Kapazitätsangabe ist **ganz entfallen** (siehe unten). |
| #73 | `js/bad-tag-filter` | `frontend/src/vorlauf/vorlauf.guard.test.ts` | Der Wächter gegen Inline-Skripte suchte `<script` nur klein und hätte ein `<SCRIPT>` übersehen. Beide Muster tragen jetzt das Flag `i`; der Wächter ist damit strenger. |
| #1 | `js/incomplete-sanitization` | `frontend/src/components/dichte.guard.test.ts` | Die Regex-Maskierung des Elementnamens kannte genau ein Metazeichen (den Punkt in `Space.Compact`). Ersetzt durch `regexMaskiert()` über die ganze Zeichenklasse. |

Zu #11 im Einzelnen: die Klemme ist **kein** Ersatz für die Route-Validierung, sondern ihre
zweite Hälfte. Die Route antwortet weiter 422 statt still 50 Plätze anzulegen — ein Klemmen,
das eine Fehleingabe stillschweigend zurechtbiegt, wäre eine Verschlechterung. Neu ist nur,
dass die Zahl nicht mehr davon abhängt, dass **jeder** künftige Aufrufer vorher prüft.
`anlegen_bulk_klemmt_menge_auf_menge_max` prüft den Repo-Aufruf unter Umgehung der Route; die
Mutationsprobe (Klemme raus) färbt ihn rot.

**Die Klemme allein hat den Alert nicht geschlossen, und das ist der lehrreiche Teil.** Der
erste Anlauf liess `Vec::with_capacity(menge)` stehen und klemmte `menge` davor. Fachlich ist
das dicht — die Allokation kann `MENGE_MAX` nicht überschreiten. CodeQL meldete die Zeile
trotzdem, nur unter einer **neuen** Alert-Nummer, weil sich der Zeileninhalt und damit der
Fingerabdruck geändert hatte: der Rust-Pack (0.1.42) führt `Ord::clamp` nicht als Barriere, die
Taint-Spur vom Request-Body zur Allokation blieb also bestehen. Erst das **Streichen** der
Kapazitätsangabe hat den Sink entfernt.

Daraus zwei Dinge zum Mitnehmen: eine Wertgrenze, die eine statische Analyse nicht sieht, ist
für sie keine Grenze — und ein Fix, der eine gemeldete Zeile bloss umschreibt statt die
Konstruktion aufzulösen, erzeugt einen neuen Alert statt den alten zu schliessen. Die Klemme
bleibt trotzdem stehen: sie begrenzt die **Schleife** (bis zu `MENGE_MAX` INSERTs mit
DB-Rundlauf), und das ist die Schranke, auf die es im Betrieb ankommt.

---

## Nicht behoben — begründet (`Won't fix`)

### #12–#23 · `rust/insecure-cookie` · `src/routes/auth.rs` (12 Alerts)

Am 01.12.2026 offen unter dieser Begründung: #13–#21, #33, #41–#43 (`src/routes/auth.rs`,
verschobene Zeilen derselben Setter und Removal-Cookies), #72 (`auth.rs`, `session_cookie_fuer`
aus LLH-2176, `.secure(secure)` wie `session_cookie`) und #74/#75 (`src/routes/bestaetigung.rs`,
`confirm_cookie(key, secure)` mit `.secure(secure)` und dessen Removal-Cookie).

Am 07.12.2026 dazu #84 (`src/routes/helfer.rs:1812`): das Removal-Cookie der Sitzung beim
„Ich bin raus“ der Helfer-App (LLH-2313). Leerer Wert, Name und Pfad wie beim Setzen; gesetzt
wird die Sitzung dort über `routes::auth::session_cookie(token, secure)` mit `SichererTransport`,
also wie unten beschrieben.

Am 14.12.2026 dazu, alle aus dem Umbau auf den `__Host-`-Namen unter TLS (LLH-2397):

| Alert | Ort | Was da steht |
|---|---|---|
| #107 | `src/routes/auth.rs:82` | `session_cookie_fuer` setzt `.secure(secure)`. |
| #108, #109 | `src/routes/auth.rs:1148`, `:1159` | `baue_oidc_state_cookie` und `raeume_oidc_state_cookie`, beide `.secure(secure)`. |
| #88 | `src/routes/auth.rs:960` | Removal-Cookie von `PASSWORT_WECHSEL_COOKIE`, leerer Wert. |
| #111, #112 | `crates/lifeline-einsatz/src/auth/session.rs:61`, `:67` | `sitzungs_cookie_raeumen`: Löschen des Namens nach Transport (`.secure(secure)`), unter TLS dazu das alte Cookie ohne Präfix. Removal-Cookies. |
| #110 | `crates/lifeline-einsatz/src/auth/cookie_uebergang.rs:83` | Removal-Cookie des alten Namens beim Übergang; das neue setzt `session_cookie_fuer(token, true, …)`. |
| #147 | `crates/lifeline-fachmodule/src/auth/sitzung_cookie.rs:42` | Am 28.12.2026: `session_cookie_fuer`, aus `src/routes/auth.rs` (#107) in die Fach-Crate verschoben (seit LLH-2699 unter `crates/lifeline-einsatz/`), setzt weiter `.secure(secure)`. Neue Datei, darum nicht im Abschnitt „Umzug in die Crates“. |

**`Secure` folgt dem Transport, und das ist die Zusicherung, nicht ihr Fehlen.**
`session_cookie`, `mfa_pending_cookie`, `oidc_state_cookie`, `webauthn_reg_cookie`,
`webauthn_auth_cookie` und `webauthn_disc_cookie` setzen `.secure(secure)` aus
`auth::session::cookie_secure()`; `src/main.rs` setzt den Schalter im `--tls`-Zweig auf `true`.
Dokumentiert in `docs/betrieb-tls.md`.

`.secure(true)` fest zu verdrahten ist keine Härtung, sondern ein **Totalausfall der
Anmeldung** im Klartext-HTTP-Betrieb — und der ist für dieses Produkt kein Randfall, sondern
der dokumentierte Standardbetrieb (Fükw/LAN ohne erreichbare CA, `docs/betrieb-tls.md`
Abschnitt „Rest-Lücke"). Ein Browser sendet ein `Secure`-Cookie über `http://` nicht zurück;
die Sitzung käme nie zustande.

Ein Teil der zwölf Fundstellen sind zudem **Removal-Cookies** (`jar.remove(Cookie::build((NAME,
""))…)`, Zeilen 242 · 380 · 767 · 984 · 1167 · 1390): leerer Wert, kein Geheimnis, und Browser
matchen die Löschung über Name/Pfad/Domain, nicht über `Secure`.

**#20, #29, #33 (PR #403, LFH-792): dieselben Removal-Cookies, verschoben.** Der Umbau
fürs Anmelde-Audit hat die Löschung von `WEBAUTHN_AUTH_COOKIE` (`webauthn_auth_finish`),
`WEBAUTHN_DISC_COOKIE` (`webauthn_discoverable_finish`) und `MFA_PENDING_COOKIE`
(`totp_finish`) aus dem Prüfteil in den äußeren Handler gezogen; Name, Pfad und leerer Wert sind
unverändert, CodeQL sieht sie nur an neuer Stelle. Ein `.secure(secure)` an der Löschung
räumte den Alert nicht (abgeleitet, nicht mit CodeQL nachgemessen): `auth::session::cookie_secure()`
endet in `unwrap_or(&false)`, und dieses Literal erreicht das Argument genauso wie bei den
Settern, die trotz `.secure(secure)` in dieser Liste stehen. Ein fest verdrahtetes
`.secure(true)` an der Löschung wiese sie über `http://` ab (Browser lehnen `Secure` von einer
unsicheren Herkunft ab) und ließe das Cookie stehen. Damit gilt die Begründung oben unverändert.

Gepinnt ist das Verhalten in `session_cookie_secure_folgt_parameter` und
`oidc_state_cookie_secure_folgt_parameter` — beide Zweige, damit der Schalter nicht still auf
eine Seite fällt.

**Was diesen Eintrag ungültig machen würde:** wenn HTTPS zur Voraussetzung des Betriebs wird
(kein `--tls`-loser Pfad mehr). Dann wird `.secure(true)` richtig und diese zwölf Alerts
werden zu echten Funden.

### #9 · `rust/request-forgery` (critical) · `crates/lifeline-fachmodule/src/geocoding/mod.rs:116`

Seit dem Umbau steht dieselbe Zeile als **#38** (`crates/lifeline-fachmodule/src/geocoding/mod.rs:153`).

**Der konfigurierbare Geocoder ist das Feature, nicht der Fehler.** Die Basis-URL kommt aus
`org_einstellungen.geocoder_url`, gesetzt über `PUT /api/org-settings/geocoder` (seit LLH-2183;
vorher über den allgemeinen `PUT /api/org-settings`) und dort gegen `ist_gueltige_geocoder_url`
geprüft (nur `http://`/`https://`). `lat`/`lon` sind `f64`
und können nichts injizieren — variabel ist allein der Admin-gepflegte Präfix.

Eine SSRF-Abwehr im üblichen Sinn (interne Adressen sperren) wäre hier **gegen** die Anforderung
gerichtet: der Offline-Betrieb setzt eine Nominatim-Instanz im eigenen LAN voraus, und
`http://10.0.0.5:8080` steht als gültiger Fall im Test `geocoder_url_nur_http_s`. Der
Vertrauensbereich ist die Org-Administration, nicht der Einsatz-Benutzer.

Zum Vergleich: wo eine URL **nicht** aus der Administration stammt, fährt das Projekt sehr wohl
SSRF-Abwehr — `crates/lifeline-fachmodule/src/karte/download.rs` nutzt `ssrf_redirect_policy()` plus den pinnenden
`proxy::SichererResolver` gegen DNS-Rebinding. Die beiden Pfade sind unterschiedlich bewertet,
nicht unterschiedlich sorgfältig.

**Zweiter Schreibweg, seit LLH-2183 geschlossen.** Bis zum 30.11.2026 kam `geocoder_url` auch über
die Stammdaten-Übernahme vom Hub, ungeprüft und für den Admin des ELW unveränderlich. Eine
LAN-Adresse des Hubs zeigt im Netz des ELW auf einen anderen Rechner, und ein böswilliger Hub
hätte den ELW auf beliebige interne GET-Ziele richten können (Security-Review 29.11.2026,
AUSG-02). Seither gilt die URL je Instanz (`instanz::stammdaten::art::ORG_EINSTELLUNGEN_LOKAL`,
Migration 0404): der Hub verteilt sie nicht, und gesetzt wird sie nur über
`PUT /api/org-settings/geocoder` durch die Administration der eigenen Instanz, mit derselben
Prüfung. Der allgemeine PUT schreibt sie nicht mehr.

**Was diesen Eintrag ungültig machen würde:** wenn `geocoder_url` je aus einer Einsatz- oder
Benutzer-Ebene statt aus der Org-Administration gesetzt werden kann, oder wieder über die
Stammdaten-Verteilung von einer anderen Instanz.

### #4–#8 · `rust/path-injection` (5 Alerts)

#46 (`crates/lifeline-fachmodule/src/karte/download.rs:271`) ist die `.part`-Zeile neben #4 in `entferne_download_dateien`,
derselbe Aufbau aus `karten_dir` und `id: i64`.

Kein Pfadsegment stammt aus einem Request.

| Alert | Ort | Woraus der Pfad entsteht |
|---|---|---|
| #4, #5 | `crates/lifeline-fachmodule/src/karte/download.rs:291-292` | `karten_dir.join(format!("karte-{id}.mbtiles"))`, `id: i64` — ein `i64` trägt weder `/` noch `..`. |
| #6 | `crates/lifeline-kern/src/cache_db.rs:99` | `daten_dir.join("nachschlage-cache.db")` — fester Dateiname. |
| #7 | `crates/lifeline-fachmodule/src/karte/tile_cache.rs:132` | `karten_dir.join("tile-cache.db")` — fester Dateiname. |
| #8 | `src/routes/karte.rs:1167` | `std::fs::read_dir(karten_dir)` — nur gelesen, nichts angehängt. |

`karten_dir`/`daten_dir` sind in allen fünf Fällen der Serverstart-Parameter (`AppState`), kein
Request-Wert. CodeQL verfolgt sie bis zur CLI-Konfiguration und zählt die als „user-provided" —
wer die Kommandozeile des Servers stellt, hat ohnehin Dateisystemzugriff.

### #10 · `rust/uncontrolled-allocation-size` · `crates/lifeline-einsatz/src/auftrag/eingabe.rs:282`

`Vec::with_capacity(req.empfaenger.len())` — die Kapazität ist die Länge eines **bereits
deserialisierten** `Vec`. Der Speicher dafür steht zum Zeitpunkt des Aufrufs längst; die
Allokation kann die vorhandene Menge nicht übersteigen. Die Eingangsgrösse begrenzt der
Body-Limit-Layer, nicht diese Zeile.

Der Unterschied zu #11 ist genau dieser: dort war die Zahl ein `i64` aus dem Body und **nicht**
durch bereits allokierten Speicher gedeckelt.

### #85–#87, #114, #115 · `rust/uncontrolled-allocation-size` · Helfer-App, Fernmeldewesen (5 Alerts)

Dasselbe Muster wie #10, jeweils hinter einer ausdrücklichen Obergrenze, die vorher mit 400
abweist (Dismissal-Grund **„False positive"**):

| Alert | Ort | Kapazität | Grenze davor |
|---|---|---|---|
| #85 | `crates/lifeline-fachmodule/src/helfer/anmeldung.rs:248` | `p.qualifications.len()` | `QUALIFIKATIONEN_MAX` = 10 |
| #86 | `crates/lifeline-fachmodule/src/helfer/sichtung.rs:177` | `body.patients.len()` | `PATIENTEN_MAX` = 500 |
| #87 | `crates/lifeline-fachmodule/src/helfer/sichtung.rs:229` | `p.triages.len()` | `SICHTUNGEN_MAX` = 50 |
| #114 | `crates/lifeline-fachmodule/src/fernmeldewesen/fassung.rs:180` | `neu.aenderungen.len()` | `AENDERUNGEN_MAX` = 50 |
| #115 | `crates/lifeline-fachmodule/src/helfer/sichtung_stand.rs:194` | `body.patients.len()` | `PATIENTEN_MAX` = 500 |

Die Längen sind die bereits deserialisierter `Vec`s; die Allokation kann deren Speicher nicht
übersteigen, und die Grenze davor deckelt sie zusätzlich.

**Was diesen Eintrag ungültig machen würde:** eine Kapazität aus einer Zahl im Body statt aus
einer Länge, oder eine Grenze, die erst nach der Allokation geprüft wird.

### #76–#83 · `actions/cache-poisoning/poisonable-step` · `.github/workflows/artefakte.yml` (8 Alerts)

Zeilen 160–232 im Job `bauen`: die Schritte nach `actions/checkout` mit
`ref: needs.vorbereiten.outputs.commit` (apt-Pakete, MinGW, Toolchain, `Swatinem/rust-cache`,
`mise-action` mit Cache, SBOM-Werkzeuge, `build-release.sh`). CodeQL nimmt an, ein
`workflow_dispatch` laufe im Cache-Bereich des Default-Branches (`alpha`) und checke dabei
fremden Code aus, der den Cache vergiften könnte.

**Beides trifft hier nicht zu:**

- **Kein Lauf auf dem Default-Branch.** `vorbereiten` ruft `scripts/release/tag-herkunft.sh
  --ref "$GITHUB_REF"` auf und bricht ab, wenn der Lauf nicht auf `refs/tags/<tag>` steht.
  `bauen` hängt an `vorbereiten`; ein Handstart auf `alpha` baut nie. Caches eines Laufs auf
  einem Tag-Ref liest nur dieser Tag-Ref, nicht `alpha` und kein PR.
- **Kein fremder Code.** Der ausgecheckte Commit ist der des Tags, und `tag-herkunft.sh` prüft,
  dass er Vorfahre seines Kanal-Branches (`alpha`, `beta` oder `main`) ist, also gemergter Code.
  Starten kann den Workflow nur, wer Schreibrecht am Repo hat (`release.yml` oder ein Handstart).

**Was diesen Eintrag ungültig machen würde:** ein Auslöser, der auf dem Default-Branch oder für
PRs von außen läuft (`pull_request_target`, `workflow_run`), oder ein Checkout, der die
Herkunftsprüfung umgeht.

### #116, #117 · `js/incomplete-multi-character-sanitization` · `scripts/rueckmeldung/mail/einwurf-mail.mjs:72`

`htmlToText()` macht aus dem HTML-Teil einer Rückmeldungs-Mail lesbaren Text, wenn die Mail
keinen Text-Teil hat. CodeQL liest die `replace`-Kette als Bereiniger, den verschachtelte Tags
(`<scr<script>ipt>`) überlisten. **Sie ist kein Bereiniger und soll keiner sein:**

- Der Text-Teil einer Mail geht ohnehin **ungefiltert** weiter; wer Markup einschleusen will,
  schickt es dort. Die Kette entfernt Tags nur, damit die Beschreibung lesbar wird.
- Das Ergebnis geht als Markdown-`description` an den Zunder-Eingang (`POST
  /intake/v1/tasks`), nicht in eine HTML-Seite des Hubs. Die Grenze gegen Markup ist das
  Rendern in Zunder, das jede Beschreibung aus dem Eingang ohnehin als fremden Text behandeln
  muss.

Eine vollständige Bereinigung hier würde nichts schützen, was der Text-Weg nicht offenlässt.
Dismissal-Grund im Security-Tab: **„Won't fix"**.

**Was diesen Eintrag ungültig machen würde:** ein Weg, auf dem `htmlToText()` oder die
Mail-Beschreibung ohne Escaping als HTML gerendert wird (etwa eine Vorschau im Hub), oder ein
Zunder, das rohes HTML aus Beschreibungen durchreicht.

### #120 · `js/incomplete-multi-character-sanitization` · `scripts/ios/testflight-verteilen.mjs:119`

`klartext()` macht aus den Release-Notizen den Text für „Was testen“ in TestFlight und streicht
dabei die HTML-Kommentare, mit denen `scripts/release/beta-vorspann.mjs` den Beta-Vorspann
markiert. CodeQL liest das als Bereiniger, den ein verschachteltes `<!--` überlistet. **Es ist
keiner:** die Eingabe sind unsere eigenen Release-Notizen aus dem Repo, und das Ergebnis geht als
Klartext (`whatsNew`) an App Store Connect, das ihn ohne HTML anzeigt. Ein übrig gebliebenes
`<!--` wäre dort sichtbarer Text, kein Markup. Dismissal-Grund: **„Won't fix"**.

**Was diesen Eintrag ungültig machen würde:** Release-Notizen aus fremder Hand (etwa Texte aus
Issues oder PRs von außen ungeprüft im Vorspann) oder ein Ziel, das den Text als HTML zeigt.

### #121, #123 · `js/incomplete-sanitization` (2 Alerts)

`String.replace` mit einer Zeichenkette ersetzt nur den ersten Treffer. An beiden Stellen ist
genau das gemeint:

| Alert | Ort | Was da steht | Grund |
|---|---|---|---|
| #121 | `docs/design/2026-12-23-neues-design-system/proto/teile.js:96` | Ein Spaltenkopf, der mit `>` beginnt, wird rechtsbündig (`k.startsWith('>')`); `k.replace('>', '')` streicht diese eine Marke, der Kopf geht danach durch `esc()`. Prototyp in der Doku, nicht in der App. | False positive |
| #123 | `frontend/src/lebenslinie/iconHuelle.guard.test.ts:25` | `zeile.replace('{', '')` nimmt die öffnende Klammer einer Selektorzeile, um sie mit der Ausnahmeliste zu vergleichen. Wächtertest, kein Bereiniger. | Used in tests |

**Was diesen Eintrag ungültig machen würde:** ein Ergebnis, das ungeschützt in HTML landet, oder
eine Eingabe, in der das Zeichen mehrfach vorkommen soll.

### #3 · `rust/cleartext-logging` · `crates/lifeline-einsatz/src/auth/oidc/mod.rs:423`

`panic!("erwartete ServiceUnavailable (Discovery-Fehler), fand {andere:?}")` in
`unerreichbarer_idp_liefert_err_statt_panic` — ein `#[cfg(test)]`-Panic über einem
`AppError`-Debug. Kein Geheimnis, kein Produktivcode. Dismissal-Grund im Security-Tab:
**„Used in tests"**.

Anders als bei #24/#25 wird hier **nichts geändert**: dort stand ein echtes Secret in der
Meldung, hier steht der Fehlerwert, den der Test gerade diagnostizieren soll. Ihn zu entfernen
nähme dem Test seine Diagnose, ohne irgendetwas zu schützen.

### #118, #119 · `rust/non-https-url` · `crates/lifeline-kern/src/ausgehend.rs:220`, `:248`

`client.get("http://192.0.2.1/")` in den Tests `gesperrt_scheitert_draussen_sofort` und
`sperre_nach_no_proxy_wieder_gesetzt` im `#[cfg(test)]`-Modul. Die Adresse liegt in TEST-NET-1
(RFC 5737) und ist nie erreichbar; die Tests prüfen, dass die Ausgangssperre den Aufruf sofort
mit einem Verbindungsfehler beendet. Ob `http` oder `https`, spielt dafür keine Rolle, es wird
nie etwas übertragen. Dismissal-Grund: **„Used in tests"**.

### #54, #65, #66, #68, #69, #70, #71 · `rust/hard-coded-cryptographic-value` (7 Alerts)

**Kein fester Schlüssel und keine wiederverwendete Nonce.** CodeQL wertet ein Null-Literal als
festen Wert, auch wenn es nur der Puffer ist, den die nächste Zeile füllt.

| Alert | Ort | Was da steht |
|---|---|---|
| #65, #66 | `crates/lifeline-fachmodule/src/ios_push/mod.rs:90`, `crates/lifeline-fachmodule/src/ios_push/helfer.rs:24` | `let mut nonce = [0u8; 12];`, direkt danach `openssl::rand::rand_bytes(&mut nonce)`. |
| #68 | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:158` | Nonce aus `getrandom::fill`, der Puffer ist nur das Ziel. |
| #54 | `crates/lifeline-machine-client/src/lib.rs:138` | Ausgabepuffer `[0u8; 32]`, den `Hkdf::expand` füllt; ein abgeleiteter Schlüssel, kein fester. |
| #71 | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:29` | `DATEI_NONCE` `0x00…01`: die feste Nonce, die das Threema-Gateway-Protokoll für Datei-Blobs vorschreibt. `verschluessele_blob` zieht für jeden Blob einen frischen Zufallsschlüssel, ein Paar aus Schlüssel und Nonce kommt also nie zweimal vor. |
| #69, #70 | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:262`, `:351` | `[7; 24]` und `[3; 24]` in `#[cfg(test)]`, der feste Testvektor. Grund **„Used in tests"**. |

**Was diesen Eintrag ungültig machen würde:** ein Puffer, der nicht gefüllt wird, bevor er in
`encrypt` geht, oder ein fester Datei-Nonce mit einem Schlüssel, der nicht je Blob neu ist.

Am 14.12.2026 dazu:

| Alert | Ort | Was da steht |
|---|---|---|
| #90 | `crates/lifeline-fachmodule/src/ios_push/helfer.rs:34` | Dieselbe Zeile wie #66, verschoben: `[0u8; 12]`, danach `rand_bytes`. Grund **„false positive"**. |
| #94–#102 | `crates/lifeline-fachmodule/src/adapter/threema/callback.rs:156–192` | Im `#[cfg(test)]`-Modul (ab Zeile 127): Testformular mit festem Secret und Nonce. Grund **„Used in tests"**. |
| #104–#106 | `crates/lifeline-fachmodule/src/adapter/threema/krypto.rs:389–398` | Im `#[cfg(test)]`-Modul (ab Zeile 244): fester Testvektor `[4; 24]`. Grund **„Used in tests"**. |
| #91–#93, #103 | `tests/ausgang_threema_callback.rs:22`, `:154`, `:243`, `:255` | Integrationstest des Callbacks (ADR-0177), festes Secret und Nonce. Grund **„Used in tests"**. |

### #58–#64, #67 · `rust/unsafe-deserialization` (8 Alerts)

**serde_json in einen festen Rust-Typ baut keine beliebigen Objekte.** Die Regel zielt auf
Formate, die den Typ im Datenstrom tragen (Objekt-Gadgets). Hier ist das Ziel überall ein
Struct oder ein `Vec` davon; ein falsches Format endet als Fehler (400/422 bzw. 500 bei
eigenen Spalten), nie als Code.

| Alert | Ort | Woraus gelesen wird |
|---|---|---|
| #67 | `crates/lifeline-fachmodule/src/public_api/meldung_vorschlag.rs:114` | Request-Body in `ReportSuggestionRequest`, danach `pruefen`. |
| #59 | `src/routes/instanz.rs:180` | Request-Body in `CodeAusstellenBody`. |
| #58 | `crates/lifeline-fachmodule/src/instanz/extractor.rs:379` | `GekoppelteInstanz::json::<T>()`, `T` legt der Aufrufer fest. |
| #61 | `crates/lifeline-einsatz/src/benutzer_einstellungen/mod.rs:88` | Einstellungswert in `Vec<String>`, danach gegen den Katalog geprüft. |
| #60, #62, #63, #64 | `vorlagendokument/verteiler.rs:111`, `meldung/mod.rs:254`, `nachforderung/mod.rs:253`, `:267` | eigene JSON-Spalten der Datenbank. |

Die Größe der Request-Bodys begrenzt der Body-Limit-Layer, nicht diese Zeilen.

Am 14.12.2026 dazu:

| Alert | Ort | Woraus gelesen wird |
|---|---|---|
| #89 | `crates/lifeline-fachmodule/src/externe_stelle/mod.rs:142` | eigene Spalte `org_externe_stelle.fachrichtungen` in `Vec<String>`, danach je Wert `Fachrichtung::parse`. |
| #136 | `crates/lifeline-fachmodule/src/public_api/alarme.rs:166` | Am 28.12.2026: Body von `POST /api/v1/alarms` (Alarmübernahme der öffentlichen API) in `serde_json::Value`. **Nicht ungeprüft:** der Body kommt erst hier an, wenn `MachineClient` den Zugang angemeldet und die Signatur über genau diesen Body geprüft hat, zu große Bodys weist der Weg mit 413 ab. Danach liest `normalform::aus_json(…, Modus::Streng)` nur bekannte Felder mit Längengrenzen und weist sonst mit 422 ab. Derselbe Alert stand am 24.12. als #122 unter `src/public_api/alarme.rs` und ging mit dem Umzug auf „behoben“. |
| #113 | `crates/lifeline-fachmodule/src/freies_zeichen/pruefung.rs:84` | Feld `zeichen_spec` des Requests (`routes/freies_zeichen.rs`) in `serde_json::Value`. **Nicht ungeprüft:** vorher höchstens `ZEICHEN_SPEC_MAX` = 4096 Zeichen (`pflicht_max`), danach prüft `pruefe_huelle` die ganze Struktur gegen die Werteliste und weist mit Pfad ab; gespeichert wird der Text erst danach. serde_json bricht ab 128 Ebenen Schachtelung ab, und 1.0.157 (LLH-2514) enthält den Fix gegen den Stapelüberlauf (RUSTSEC-2026-0650). |

**Was diesen Eintrag ungültig machen würde:** ein Format mit Typangabe im Strom (etwa ein
selbstbeschreibendes Binärformat mit `typetag` o. ä.) oder `serde_json::Value`, das ungeprüft
weiterverarbeitet wird.
