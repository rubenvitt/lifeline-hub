---
id: ADR-0117
titel: Jede Antwort trägt Rahmenschutz und Referrer-Policy; die App-CSP gilt zunächst nur als Report-Only
status: ersetzt
ersetzt_durch: ADR-0127
datum: 2026-11-30
gilt_fuer:
  - src/app.rs
  - crates/lifeline-fachmodule/src/schutzkoepfe.rs
  - src/static_files.rs
  - crates/lifeline-fachmodule/src/routen_support.rs
  - frontend/index.html
  - frontend/vite.config.ts
  - frontend/src/vorlauf/**
  - frontend/scripts/vorlauf-einsetzen.mjs
herleitung:
  - docs/superpowers/specs/2026-11-30-mgys1p4b-schutzkoepfe-design.md
---

# ADR-0117: Jede Antwort trägt Rahmenschutz und Referrer-Policy; die App-CSP gilt zunächst nur als Report-Only

## Regeln

Die Regeln stehen in `src/AGENTS.md`, „Backend — Schutzköpfe“, und `frontend/AGENTS.md`,
„Frontend — Browserspeicher“ (Inline-Skript); hier nur die Entscheidung:

- MUST: Rahmenschutz und Referrer-Policy an jeder Antwort, `no-store` unter `/api/` ohne eigenen
  Kopf (`src/AGENTS.md`, „Schutzköpfe“).
- MUST: Die volle App-CSP gilt nur als Report-Only, bis eine neue ADR sie scharf schaltet.
- MUST: HSTS nur mit `--hsts` unter `--tls`, nie an ein Zertifikat gekoppelt.
- MUST: Kein Inline-Skript in `frontend/index.html`; das Vorlauf-Skript liegt gehasht unter
  `assets/` (`frontend/AGENTS.md`).

## Prüfung

```sh
verbiete '<script>' 'frontend/index.html'
verlange "FRAME_ANCESTORS_CSP: &str = \"frame-ancestors 'none'\"" 'crates/lifeline-fachmodule/src/schutzkoepfe.rs'
verlange "REFERRER_POLICY: &str = \"strict-origin-when-cross-origin\"" 'crates/lifeline-fachmodule/src/schutzkoepfe.rs'
verlange "ANHANG_CSP: &str = .*frame-ancestors 'none'" 'crates/lifeline-fachmodule/src/routen_support.rs'
verlange 'schutzkoepfe::api_no_store' 'src/app.rs'
verlange 'CONTENT_SECURITY_POLICY_REPORT_ONLY' 'src/static_files.rs'
verlange 'assets/vorlauf-' 'frontend/scripts/vorlauf-einsetzen.mjs'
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
