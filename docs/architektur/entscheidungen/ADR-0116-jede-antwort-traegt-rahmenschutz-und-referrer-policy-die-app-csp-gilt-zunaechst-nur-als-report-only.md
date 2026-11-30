---
id: ADR-0116
titel: Jede Antwort trägt Rahmenschutz und Referrer-Policy; die App-CSP gilt zunächst nur als Report-Only
status: akzeptiert
datum: 2026-11-30
gilt_fuer:
  - src/app.rs
  - src/schutzkoepfe.rs
  - src/static_files.rs
  - src/routes/support.rs
  - frontend/index.html
herleitung:
  - docs/superpowers/specs/2026-11-30-mgys1p4b-schutzkoepfe-design.md
---

# ADR-0116: Jede Antwort trägt Rahmenschutz und Referrer-Policy; die App-CSP gilt zunächst nur als Report-Only

## Regeln

- MUST: Jede Antwort trägt `Content-Security-Policy` mit `frame-ancestors 'none'` und
  `Referrer-Policy: strict-origin-when-cross-origin` (äußerste Schichten in `app.rs`,
  `if_not_present`). Eine Route mit eigener CSP nimmt `frame-ancestors 'none'` darin auf.
- MUST: Jede Antwort unter `/api/` ohne eigenes `Cache-Control` trägt `no-store`; die Schicht
  liegt außerhalb der Antwortkompression.
- MUST: Das eingebettete Frontend trägt die scharfe Mindest-CSP `FRONTEND_CSP` und die volle
  App-CSP `FRONTEND_CSP_REPORT_ONLY` als `Content-Security-Policy-Report-Only`
  (`src/schutzkoepfe.rs`), bis eine eigene Entscheidung sie scharf schaltet.
- MUST: `Strict-Transport-Security` nur mit `--hsts` unter `--tls`, nie an ein Zertifikat
  gekoppelt.
- MUST NOT: `frontend/index.html` enthält ein Inline-Skript.

## Prüfung

```sh
verbiete '<script>' 'frontend/index.html'
verlange "FRAME_ANCESTORS_CSP: &str = \"frame-ancestors 'none'\"" 'src/schutzkoepfe.rs'
verlange "REFERRER_POLICY: &str = \"strict-origin-when-cross-origin\"" 'src/schutzkoepfe.rs'
verlange "ANHANG_CSP: &str = .*frame-ancestors 'none'" 'src/routes/support.rs'
verlange 'schutzkoepfe::api_no_store' 'src/app.rs'
verlange 'CONTENT_SECURITY_POLICY_REPORT_ONLY' 'src/static_files.rs'
```

## Kontext

Bis LLH-2191 trug jede Antwort nur `nosniff` (LFH-797). Die App ließ sich rahmen, API-Antworten
mit Personendaten konnten im Plattencache geteilter Geräte liegen, und jedes künftige XSS lief
ohne Bremse. Eine volle CSP sofort scharf zu schalten war nicht prüfbar: e2e und `/verify` laufen
über Vite und sehen keinen Kopf aus Rust; HEIC-Decoder, hls.js, maplibre und Tauri-IPC sind
unter CSP ungeprüft. Direkte Kartenquellen und Webcam-Bilder laden fremde Hosts.

## Konsequenzen

Rahmenschutz, Referrer-Policy und `no-store` gelten ohne Zutun jeder Route. Die App-CSP sammelt
Verstöße in der Konsole, bis eine Folgeaufgabe sie mit einem Prüflauf gegen den Prod-Build scharf
schaltet. `img-src`/`connect-src https:` lässt Abfluss an fremde https-Hosts offen, solange
direkte Kartenquellen erlaubt sind. HSTS bleibt eine Entscheidung des Betreibers.
