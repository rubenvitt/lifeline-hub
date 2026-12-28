# Betrieb: Umgebungsvariablen

Alle Schalter des Backends laufen über die zentrale clap-`Config` (`crates/lifeline-fachmodule/src/config.rs`).
Die **vollständige, immer aktuelle Liste** liefert deshalb das Binary selbst:

```bash
lifeline-hub --help
```

Dieses Dokument ergänzt, was `--help` nicht zeigen kann: welche Variablen eine
Vertrauensgrenze verschieben, und warum eine ambient gesetzte Variable hier schon
Schaden angerichtet hat.

## Regel

**Konfiguration wird ausschließlich in `crates/lifeline-fachmodule/src/config.rs` aus der Umgebung gelesen.**
Kein Modul greift per `std::env::var` direkt zu — das erzwingt
`tests/env_config_guard.rs`.

Der Grund ist nicht Ordnungsliebe. Ein ad-hoc gelesener Schalter taucht weder in
`--help` noch im Startup-Log auf, hat keinen definierten Default und lässt sich
setzen, ohne dass es jemand merkt. Genau so waren die beiden Schalter unten bis
LFH-239/F18 unsichtbar.

Wo der `AppState` nicht erreichbar ist (etwa `'static`-Closures wie
`proxy::ssrf_redirect_policy`), wird der Wert beim Serverstart in einen prozessweiten
`OnceLock` geschoben — Vorbilder: `karte::init_karte_config`, `anhang::init_scan_config`.
Nicht als Ersatz für die `Config`, sondern als Transportweg dahinter.

## Sicherheitsrelevante Schalter

Diese verschieben eine Vertrauensgrenze und werden beim Serverstart mit
`tracing::warn!` protokolliert, wenn sie aktiv sind:

| Variable | Flag | Wirkung |
|---|---|---|
| `LIFELINE_DOWNLOAD_ALLOW_LOOPBACK` | `--download-allow-loopback` | **Schwächt den SSRF-Schutz.** Erlaubt Karten-Downloads zu Loopback-Adressen, auch über http — und zwar auf dem gesamten Download-Pfad einschließlich des öffentlichen Style-/Tile-Proxys. Reiner Dev-Schalter für einen lokalen Object-Store (Garage, siehe `compose.yml`). Gehört in keine erreichbare Umgebung. |
| `LIFELINE_OFFLINE_KATALOG_MANIFEST_URL` | `--offline-katalog-manifest-url` | **Verbiegt die Trust-Quelle** des Offline-Karten-Katalogs: bestimmt, welchem Manifest — und damit welchen Kartendaten — das System vertraut. Ohne Angabe gilt der einkompilierte Pin `https://karten.rubeen.dev/offline-katalog-manifest.json` (LFH-199, LLH-1546). |
| `LIFELINE_OFFLINE_KATALOG_SCHLUESSEL` | `--offline-katalog-schluessel` | **Erweitert die Vertrauensbasis** des Offline-Karten-Katalogs: zusätzliche öffentliche Schlüssel (Base64url, kommagetrennt; Ed25519 oder hybrid `h1.<ed25519>.<ml-dsa-65>`), deren signiertes Manifest der Hub annimmt, etwa für einen eigenen karten-service (LLH-2203, LLH-2655, ADR-0194). Einkompiliert sind die Schlüssel aus `crates/karten-katalog/manifest-schluessel.pub`; vertraut der Hub einem Schlüssel, gilt nur noch ein signiertes Manifest, einem hybriden Paar nur noch die hybride Hülle. Ein unlesbarer Schlüssel hält den Start an. |
| `LIFELINE_HEIC_DECODER_VERZEICHNIS` | `--heic-decoder-verzeichnis` | **Ersetzt Code, der in jedem Browser läuft.** Liegt im Verzeichnis `libheif.js` oder `libheif.wasm`, liefert der Server diese Datei unter `/bibliotheken/libheif/` statt der eingebauten HEIC-Bibliothek aus (LGPL-Austauschweg, LFH-1000, `frontend/src/heic/LIESMICH.md`). Geprüft werden nur die Dateinamen, nicht der Inhalt; nur eine selbst gebaute, schnittstellengleiche Fassung von libheif-js einsetzen. Ein Pfad, der kein Verzeichnis ist, bricht den Start ab. |
| `LIFELINE_TRUSTED_PROXIES` | `--trusted-proxies` | **Verschiebt, wer die Quell-IP bestimmt.** Komma-Liste aus Netzen (CIDR) und einzelnen Adressen, z. B. das Subnetz des Docker-Netzes, über das Traefik den Server erreicht (`docker network inspect`), oder Traefiks feste Adresse. Liegt die TCP-Gegenstelle darin, gilt die Client-Adresse aus `X-Forwarded-For` (von rechts, erster Eintrag außerhalb der Liste) — für die Anmelde-Bremse (Login, Passwortwechsel, App-Code), die Drossel der Passkey- und SSO-Starts (30 je Minute und Quelle, LFH-919) und `auth_audit`. Ohne Angabe gilt die Gegenstelle, und der Header wird nie gelesen. **Hinter einem Reverse-Proxy Pflicht:** sonst ist die Gegenstelle immer der Proxy, und zehn Fehlversuche von beliebiger Seite sperren den Passwort-Login für alle für fünf Minuten (LFH-604), und alle zusammen haben nur 30 Passkey- und SSO-Starts je Minute. Nur das Netz des Proxys eintragen, nicht pauschal `172.16.0.0/12`, und den Server-Port nicht an ihm vorbei veröffentlichen: ein über Docker veröffentlichter Port erscheint mit der Gateway-Adresse des Bridge-Netzes als Gegenstelle, und wer aus einem gelisteten Netz verbindet, setzt die Quell-IP selbst. Leer gesetzt, mit einem leeren Eintrag (Komma am Ende), einem Hostnamen oder einem IPv4-gemappten Netz (`::ffff:…`) bricht der Start ab — wer keine Liste will, lässt die Variable weg. Steht ein CDN vor dem Proxy (r-server: Cloudflare), dessen Bereiche **nicht** hier eintragen, sondern in `LIFELINE_CDN_PROXIES`. |
| `LIFELINE_CDN_PROXIES` | `--cdn-proxies` | Bereiche eines CDN vor dem Reverse-Proxy (LLH-2080), Komma-Liste wie `LIFELINE_TRUSTED_PROXIES` und nur zusammen mit ihr (sonst bricht der Start ab). Ein Eintrag daraus in `X-Forwarded-For` wird **einmal** übersprungen, der nächste ist der Client. Ohne sie zählt hinter einem CDN jeder CDN-Knoten als ein Client, und zehn Fehlversuche über einen Knoten sperren den Passwort-Login für alle, die über ihn kommen. In `LIFELINE_TRUSTED_PROXIES` dürfen die CDN-Bereiche nicht stehen: dort beliebig oft übersprungen, schickte ein eigener Worker im CDN eine frei gewählte Adresse vor. Liste und Traefik-Einstellung für Cloudflare: [`push-relais.md`, Hinter einem CDN](push-relais.md#hinter-einem-cdn-r-server-cloudflare). |
| `LIFELINE_EINWURF_ALLOW_HTTP` | `--einwurf-allow-http` | **Nimmt Schlüssel und Alarmtext im Klartext an.** Einwürfe (`/api/v1/intake/…`, ADR-0023) kommen dann auch ohne TLS herein. Ohne den Schalter verlangt der Einwurf `--tls` oder `X-Forwarded-Proto: https` von einem Proxy aus `--trusted-proxies` und antwortet sonst mit `403 tls_required`. Nur für ein Netz, das selbst verschlüsselt (Tailnet, WireGuard). Ohne `--tls` schreibt der Server beim Start eine Warnzeile, und die Seite „Anbindungen“ warnt im Paneel „Einwurf-Zugänge“; mit `--tls` ist der Schalter wirkungslos. Default aus; die Env nimmt nur `true`/`false`. Mehr in `docs/betrieb-tls.md`. |
| `LIFELINE_DOKUMENT_EINGANG_ALLOW_HTTP` | `--dokument-eingang-allow-http` | **Nimmt Dateien von Externen im Klartext an.** Der QR-Code für Externe im Dokumenten-Eingang (`/api/external/v1/document-inbox`, LLH-2292, ADR-0173) geht dann auch ohne TLS; Code, Name, Stelle und Datei reisen unverschlüsselt. Ohne den Schalter verlangt der Upload `--tls` oder `X-Forwarded-Proto: https` von einem Proxy aus `--trusted-proxies` und antwortet sonst mit 403; die Dokumente-Seite sperrt „QR-Code für Externe“ mit Grund. Nur für ein Netz, das selbst verschlüsselt. Ohne `--tls` schreibt der Server beim Start eine Warnzeile; mit `--tls` ist der Schalter wirkungslos. Default aus; die Env nimmt nur `true`/`false`. |
| `LIFELINE_CLAMAV_FAIL_OPEN` | `--clamav-fail-open` | **Nimmt Uploads ungescannt an, wenn der Virenscanner fehlt.** Ist clamd unter `LIFELINE_CLAMAV_ADDR` nicht erreichbar oder antwortet nicht rechtzeitig, speichert der Server den Upload ungeprüft, statt ihn mit 503 abzulehnen (LFH-114): ein bewusster Kompromiss für den Feld- und Offline-Betrieb. Der Start warnt, solange der Schalter gesetzt ist, auch ohne `LIFELINE_CLAMAV_ADDR`, wo er nichts bewirkt (LLH-2189). Ohne `LIFELINE_CLAMAV_ADDR` scannt der Server gar nicht; das meldet der Start einmal als Hinweis. Default aus. |
| `LIFELINE_DATENTRAEGER_VERSCHLUESSELUNG_EXTERN` | `--datentraeger-verschluesselung-extern` | **Schaltet eine Warnung über eine Pflicht ab.** Der Betreiber sichert zu, dass der Datenträger außerhalb der Sicht des Servers verschlüsselt ist, etwa LUKS auf dem Docker-Host (LFH-1100). Dann warnt die Datenträgerprüfung bei „unbekannt“ nicht mehr, weder im Log noch in der Verwaltung. Ein erkannter unverschlüsselter Datenträger warnt weiter. Default aus; nur im Container oder auf einem Netzlaufwerk setzen, dessen Verschlüsselung feststeht. Mehr in `docs/betrieb/packaging.md`. |
| `LIFELINE_REVIEW_ZUGANG_CODE` | `--review-zugang-code` | **Bestätigt Helfer ohne Einsatzverwaltung.** Der Wert ist der Code einer Helfer-Einladung (8 Zeichen), die der Server selbst hält: Er legt den Einsatz „App-Review (Testzugang)“ mit dieser Einladung ohne Ablauf an, bestätigt jede Anmeldung darüber nach etwa 2 Sekunden selbst, nimmt die Kraft auf und schickt ihr einen Beispielauftrag (LLH-2405, ADR-0158). Gedacht für die Prüfung der Helfer-App durch die App-Stores, nur auf einem Testserver. Andere Einladungen und Einsätze bestätigt weiter nur die Einsatzverwaltung; der Review-Einsatz verlässt die Instanz nicht (kein Spiegel, keine Führungsakte, kein Archiv). Ohne den Schalter widerruft der Start die Einladung. Ein Wert in falscher Form bricht den Start ab; der Code steht in keinem Log. Default aus. Mehr in [`helfer-app.md`](helfer-app.md), „Review-Zugang einrichten“. |
| `LIFELINE_WEB_PUSH`, `LIFELINE_WEB_PUSH_KONTAKT` | `--web-push`, `--web-push-kontakt` | **Öffnet Verbindungen ins Internet.** Benachrichtigungen gehen zusätzlich an die Push-Dienste der Browser-Hersteller (Google, Apple, Mozilla, Microsoft), damit sie auch bei geschlossener App ankommen (LLH-1223). Die Dienste erfahren Zeitpunkt und Empfänger-Abo, nicht den Inhalt. Default aus; mit Schalter ist der Kontakt (`mailto:` oder `https://`) Pflicht, sonst bricht der Start ab. Mehr in `docs/betrieb/web-push.md`. |
| `LIFELINE_IOS_PUSH`, `LIFELINE_IOS_PUSH_RELAIS` | `--ios-push`, `--ios-push-relais` | **Öffnet Verbindungen ins Internet.** Benachrichtigungen und Alarme gehen zusätzlich als verschlüsselte Nutzlast an das Push-Relais (Standard `https://push.rubeen.dev`, nur `https`), das sie an Apples Dienst (APNs) für iOS-Geräte weiterreicht. Das Relais und Apple erfahren Zeitpunkt, Gerätetoken und Dringlichkeit, nicht den Inhalt. Der Server meldet sich beim ersten Versand selbst am Relais an. Default aus; die Env nimmt nur `true`/`false`. Ein eigenes Relais baut `push-relais/`. |
| `LIFELINE_PASSWORT_LECKPRUEFUNG` | `--passwort-leckpruefung` | **Öffnet Verbindungen ins Internet.** Ein selbst gewähltes neues Passwort (Wechsel im Profil, Festlegen nach Einmalpasswort) wird zusätzlich beim Leckdienst `api.pwnedpasswords.com` abgefragt (LLH-2284, ADR-0167). Nach dem k-Anonymitäts-Verfahren gehen nur die ersten 5 Zeichen des SHA-1-Hashes hinaus; der Dienst erfährt Zeitpunkt, Quell-IP, dieses Präfix und die Kennung des Abrufs (`User-Agent` mit Softwarestand und, falls gesetzt, `--betreiber-kontakt`), nicht das Passwort. Ein bekanntes Passwort lehnt der Server mit 422 ab. Ist der Dienst nicht erreichbar (Zeitlimit 3 s) oder antwortet er fehlerhaft, gilt das Passwort als angenommen, und das Log meldet es gedrosselt. Die eingebettete Liste häufiger Passwörter gilt immer, auch ohne den Schalter. Default aus; die Env nimmt nur `true`/`false`. |
| `LIFELINE_FUEHRUNG` | `--fuehrung` | **Gibt gekoppelten Instanzen die Führung über Einsätze.** Eine gekoppelte Instanz kann dann einen Einsatz übernehmen; hier ist er danach ein Spiegel, an dem beantragt wird (LLH-1491, LLH-1641). Gegen einen ELW braucht eine Notübernahme die Unterschrift eines Org-Admins oder einen Code des ELW, und ein Mensch am ELW bestätigt sie. Default aus. Ausschalten friert ein, wer gerade führt. **Achtung beim Update auf LLH-1641:** Die Migration `fuehrung_auf_spiegel` löscht alle vorhandenen Führungsakten samt Verlauf und Epochen; der Start legt sie für eigene Einsätze neu an. War der Schalter schon an, gehen bisherige Übernahmen und ihr Verlauf verloren. Über eine Direktkopplung vor Ort wechselt die Führung erst, wenn beide Instanzen Protokoll 4 sprechen (LLH-1678); dann braucht jede Notübernahme dort einen Beweis, und die abgebende Seite bestätigt. **Achtung beim Update auf Protokoll 4:** Eine Instanz mit Protokoll 2 kommt mit einer mit Protokoll 4 nur noch zu Melden und Status; erst alle gekoppelten Instanzen auf Protokoll 3 bringen, dann auf 4. Mehr im Anwenderkapitel „Instanzkopplung“. |
| `LIFELINE_LAN_ENTDECKUNG` | `--lan-entdeckung` | **Macht die Instanz im lokalen Netz sichtbar.** Kündigt sie per mDNS/DNS-SD als `_lifeline-hub._tcp` an (UDP 5353) mit Kennung, Name, Fingerabdruck und öffentlichem Instanzschlüssel, Protokollversion sowie den eigenen Adressen, signiert mit dem Instanzschlüssel (LLH-2341), und erlaubt Admins die Suche nach anderen Instanzen („Im Netz gefunden“ beim Einlösen eines Codes); eine Direktkopplung vor Ort sucht damit ihre Gegenstelle nach einem IP-Wechsel neu (LLH-1497). Wirkt nur mit `--tls` und nicht auf einem Loopback-Bind; ohne den Schalter sendet die Instanz kein Multicast. Vertrauen begründet eine Ankündigung nie, gekoppelt wird nur per Code. Default aus. |

Umgekehrt **härten** diese die Grenze:

| Variable | Flag | Wirkung |
|---|---|---|
| `LIFELINE_COOKIE_SECURE` | `--cookie-secure` | Markiert Sitzungs-, MFA-, OIDC- und WebAuthn-Cookies für jede Antwort `Secure`, obwohl die App selbst kein TLS bedient (LFH-603). Hinter einem Proxy, der `X-Forwarded-Proto: https` setzt (Traefik), nicht nötig: dort wird `Secure` je Anfrage erkannt. Der Schalter ist der Zwang für Proxys ohne diesen Kopf. Default aus, damit direkter HTTP-Betrieb (LAN, Dev) funktioniert; mit `--tls` ohnehin an. Mehr in `docs/betrieb-tls.md`. |
| `LIFELINE_HSTS` | `--hsts` | Sendet `Strict-Transport-Security: max-age=31536000` an jeder Antwort (LLH-2191, ADR-0127). **Wirkt nur unter `--tls`**; ohne `--tls` schreibt der Server beim Start eine Warnzeile. Nur setzen, wenn jedes Gerät dem Zertifikat traut, weil es öffentlich gültig ist: mit mkcert oder einer eigenen CA im Einsatz-LAN könnte ein Gerät ohne deren Root-CA den Zertifikatsfehler danach ein Jahr lang nicht mehr wegklicken. Hinter einem TLS-Proxy setzt der Proxy den Kopf. Default aus; die Env nimmt nur `true`/`false`. Mehr in `docs/betrieb-tls.md`. |
| `LIFELINE_INTERNET` | `--internet` | Schaltet alles ab, was der Server von sich aus im öffentlichen Internet abruft (LLH-2680): Wetter und Unwetter, Pegel, die Fachebenen aus dem Netz, die Online-Grundkarten, den Offline-Karten-Katalog samt automatischer Kartenaktualisierung (ohne eigene Katalogadresse, LLH-2738) und den öffentlichen Nominatim. Für einen Server, der bewusst ohne Internet läuft; die Oberfläche zeigt dort „abgeschaltet“ statt einer Störung. Eingerichtete Ziele (OIDC, Adapter, Webhooks, Kopplung, eigene Karten-, Katalog- und Geocoder-Adresse) bleiben. Ein ausdrücklich eingeschalteter Internetdienst daneben (`--nina true`, `--web-push`, `--ios-push`, `--passwort-leckpruefung`, `--kritis-extrakt`, `--karten-auto-aktualisierung true`) bricht den Start ab. Default an; die Env nimmt nur `true`/`false`. Mehr in [`ohne-internet.md`](ohne-internet.md). |
| `LIFELINE_CSP_NUR_BERICHT` | `--csp-nur-bericht` | Notausgang der App-CSP (LLH-2234, ADR-0127): sendet die volle Policy nur als `Content-Security-Policy-Report-Only`, scharf bleibt der Rahmenschutz. Installierte Service Worker sehen eine neue Fassung und holen die Seite nach dem Hinweis „Aktualisierung verfügbar“ neu. Nur setzen, wenn eine Hülle oder ein Browser unter der scharfen Policy bricht; die Verstöße stehen im Log unter `target=csp`. Der Start warnt, solange der Schalter an ist. Default aus; die Env nimmt nur `true`/`false`. |
| `LIFELINE_BETREIBER` | `--betreiber` | **Legt fest, wer den Server verwaltet** (LLH-2222, ADR-0135): Komma-Liste von Benutzernamen. Nur diese Konten, und nur solange sie aktive System-Admins sind, erreichen, was für alle Organisationen gilt: Sicherungs-Download, Datenträgerprüfung, Anmeldeverfahren und Karten-Registry; nur sie sehen die Zugangsdaten der Kartenquellen im Klartext. **Ohne Angabe** ist an einer Instanz mit einer Organisation jeder System-Admin Betreiber (wie bisher), an einer mit mehreren niemand. Groß- und Kleinschreibung zählt nicht. Ein leerer Name bricht den Start ab; ein unbekanntes oder nicht berechtigtes Konto meldet der Start als Warnung. Vergeben und entziehen heißt: Variable ändern und neu starten. |
| `LIFELINE_BACKUP_EMPFAENGER` | `--backup-empfaenger` | Öffentliche `age`-Schlüssel (`age1pq1…` aus `age-keygen -pq`, Komma-Liste), an die jede Sicherung verschlüsselt wird: automatische Sicherung, `backup` und der Admin-Download (LFH-1002). Klassische (`age1…`) nimmt der Server bis 1.0.0 mit Warnung an, beide Sorten zusammen bricht den Start ab (LLH-2638, ADR-0190). Gilt auch für das Subkommando `backup`. **Ohne Angabe** bleiben Sicherungen Klartext, und der Start warnt einmal. Ein ungültiger oder leerer Eintrag bricht den Start ab. Der private Schlüssel gehört nicht auf den Server; ohne ihn ist eine Sicherung verloren. Mehr in `docs/betrieb/backup-restore.md`. |
| `LIFELINE_GEHEIMNIS_SCHLUESSEL` | `--geheimnis-schluessel` | Privater `age`-Schlüssel (`AGE-SECRET-KEY-PQ-1…`, aus `age-keygen -pq`; klassisch `AGE-SECRET-KEY-1…` bis 1.0.0 mit Warnung) des Geheimnisspeichers der Adapter (LLH-2017, ADR-0077): Accesskeys und Passwörter von Anbindungen liegen nur verschlüsselt an diesen Schlüssel in der Datenbank. **Ohne Angabe** startet der Server, aber Geheimnisse lassen sich nicht speichern, und Adapter, die eines brauchen, halten an. Ein öffentlicher Schlüssel oder ein unlesbarer Wert bricht den Start ab, ohne den Wert zu nennen. Getrennt von Datenbank und Sicherungen aufbewahren; ein anderer Schlüssel nach einer Wiederherstellung heißt: Geheimnisse neu setzen. Mehr in `docs/betrieb/backup-restore.md`. |
| `LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI` | `--geheimnis-schluessel-datei` | Pfad zu einer Datei mit dem Schlüssel statt `LIFELINE_GEHEIMNIS_SCHLUESSEL` (LLH-2025), etwa ein Docker-Secret (`/run/secrets/…`) oder systemd `LoadCredential=`; so steht er nicht in Unit- oder Compose-Datei. Format wie `age-keygen -pq -o`: Kommentarzeilen (`#`) zählen nicht, genau eine Zeile ist der Schlüssel. Beides zugleich, eine fehlende oder unlesbare Datei bricht den Start ab (mit Pfad, ohne Inhalt). Dürfen Gruppe oder andere die Datei lesen, warnt der Start (`chmod 600`). |
| `LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT` | `--geheimnis-schluessel-alt` | Der bisherige Schlüssel, nur für einen Schlüsselwechsel (LLH-2025, ADR-0077). Mit ihm schlüsselt der Start alle Geheimnisse in einer Transaktion auf den neuen Schlüssel um und meldet im Log, wie viele, und dass die Variable weg kann. Ohne neuen Schlüssel oder gleich dem neuen bricht der Start ab. Ablauf in `docs/betrieb/backup-restore.md`. |
| `LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT_DATEI` | `--geheimnis-schluessel-alt-datei` | Wie `LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI`, für den bisherigen Schlüssel. |

Was der Server nach draußen über sich sagt:

| Variable | Flag | Wirkung |
|---|---|---|
| `LIFELINE_BETREIBER_KONTAKT` | `--betreiber-kontakt` | Kontakt des Betreibers (z. B. `betrieb@example.org`), angehängt an die Kennung jedes ausgehenden Abrufs: `LifelineHub-Geocoder/<Version> (+https://github.com/rubenvitt/lifeline-hub; betrieb@example.org)` (LLH-1547, `crates/lifeline-kern/src/ausgehend.rs`). **Empfohlen, sobald die Ortssuche den öffentlichen Nominatim nutzt** (keine eigene Geocoder-URL der Organisation; mit dem Beta-Geocoder des Projekts, [`geocoder.md`](geocoder.md), nicht nötig): dessen Nutzungsregeln verlangen eine erreichbare Kennung, und ohne Kontakt teilen sich alle Installationen eine, sodass eine Sperre alle trifft. Der Kontakt geht an jeden angefragten Dienst (Kartenquellen, Fachebenen, OIDC, Push-Dienste, gekoppelte Instanzen, Leckdienst für Passwörter); darum eine Funktionsadresse, keine persönliche. Ohne Angabe nur Projektadresse und Softwarestand; ASCII ohne Klammern und Semikolon, höchstens 200 Zeichen, sonst bricht der Start ab. |

Geheimnisse, die nie ins Log dürfen (im `Debug` maskiert):
`LIFELINE_ADMIN_PASSWORD`, `LIFELINE_KARTEN_SERVICE_TOKEN`,
`LIFELINE_OIDC_CLIENT_SECRET`, `LIFELINE_GEHEIMNIS_SCHLUESSEL`,
`LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT`.

## Der Leak — und warum Gates die Umgebung räumen müssen

`mise.local.toml` lädt per `[env] _.file = ".env"` alle Dev-Variablen in **jeden**
Prozess, der im Repo startet. Beides ist git-ignoriert und damit unsichtbar, und der
Effekt reicht weiter, als man erwartet: **auch ein frischer Worktree ohne eigene `.env`
erbt sie**, weil mise die Elternverzeichnisse mitliest.

Das ist zweimal nachweislich schiefgegangen:

- `LIFELINE_DOWNLOAD_ALLOW_LOOPBACK=1` in der `.env` ließ den SSRF-Test
  `validiere_url_lehnt_unsichere_ziele_ab` fallen — der Test sah aus wie eine
  Regression, war aber die Umgebung.
- `LIFELINE_OIDC_*` ließ `config::tests::oidc_config_defaults_sind_none` fallen und
  färbte damit die gesamte Suite rot, ohne dass am Code etwas falsch war.

Beide Fälle sind inzwischen **an der Wurzel** behoben statt umschifft: die
Karten-Schalter kommen aus dem `OnceLock`, der im Testprozess nie gefüllt wird (also
gilt der sichere Default), und die Config-Default-Tests räumen die Umgebung selbst
(`parse_hermetisch`). Ein `env -u` im Gate hätte nur den Gate-Lauf geheilt — ein
direkter `cargo test` wäre rot geblieben.

Für alles Weitere gilt trotzdem: **Gates fahren mit geräumter Umgebung**
(`scripts/check-all.sh`). Eine handgepflegte `env -u`-Liste ist dafür der falsche
Mechanismus — sie war zuletzt drei Variablen lang, während die `.env` dreizehn setzte,
und genau diese Drift hat den OIDC-Ausfall verursacht.

## Weitere Variablen im Repo

`KS_*` und `AWS_*` konfigurieren **nicht** das Backend, sondern den separaten
`karten-service` und dessen S3-Anbindung (eigene Config im Crate
`karten-service`). Sie stehen in derselben `.env` und leaken deshalb genauso —
für das Backend sind sie ohne Bedeutung.
