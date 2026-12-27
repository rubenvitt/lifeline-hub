---
id: ADR-0127
titel: Die App-CSP gilt scharf; Verstöße gehen gedrosselt ins Log, ein Schalter stellt auf Report-Only zurück
status: akzeptiert
datum: 2026-12-01
ersetzt: ADR-0117
gilt_fuer:
  - src/app.rs
  - crates/lifeline-fachmodule/src/schutzkoepfe.rs
  - src/static_files.rs
  - crates/lifeline-fachmodule/src/routen_support.rs
  - src/routes/csp_reports.rs
  - src/routes/karte.rs
  - frontend/index.html
  - frontend/vite.config.ts
  - frontend/src/vorlauf/**
  - frontend/scripts/vorlauf-einsetzen.mjs
  - frontend/e2e/csp-prod-bundle.spec.ts
herleitung:
  - docs/superpowers/specs/2026-12-01-zkxw12xz-csp-scharf-design.md
  - docs/superpowers/specs/2026-11-30-mgys1p4b-schutzkoepfe-design.md
---

# ADR-0127: Die App-CSP gilt scharf; Verstöße gehen gedrosselt ins Log, ein Schalter stellt auf Report-Only zurück

## Regeln

Die Regeln stehen in `src/AGENTS.md`, „Backend — Schutzköpfe“, und `frontend/AGENTS.md`,
„Frontend — Browserspeicher“ (Inline-Skript); hier nur die Entscheidung:

- MUST: Rahmenschutz und Referrer-Policy an jeder Antwort, `no-store` unter `/api/` ohne eigenen
  Kopf (übernommen aus ADR-0117).
- MUST: Das eingebettete Frontend trägt die volle App-CSP (`FRONTEND_CSP`) als
  `Content-Security-Policy`, auch der HEIC-Decoder.
- MUST: `--csp-nur-bericht` stellt auf die Mindest-CSP scharf und die volle als Report-Only zurück
  und erneuert dafür die Revision von `index.html` in `sw.js`.
- MUST: `POST /api/csp-reports` schreibt nur Direktive, Origin der blockierten Quelle,
  Disposition und Seitenart ins Log, gedrosselt je Quelle und je Schlüssel; nie Dokument-URL,
  Referrer oder Quelltextausschnitt.
- MUST: Eine neue Quelle in der Policy bekommt ihre Begründung in `src/schutzkoepfe.rs` und einen
  Schritt in `frontend/e2e/csp-prod-bundle.spec.ts`.
- MUST NOT: `'unsafe-eval'` in `script-src`. Ein Austausch-HEIC-Decoder wird ohne dynamische
  Codeerzeugung gebaut.
- MUST: Direkte Kartenquellen (`proxy=false`) nur mit `https://` speichern (422).
- MUST: HSTS nur mit `--hsts` unter `--tls`, nie an ein Zertifikat gekoppelt (übernommen).
- MUST: Kein Inline-Skript in `frontend/index.html` (übernommen).

## Prüfung

```sh
verbiete '<script>' 'frontend/index.html'
verlange "FRAME_ANCESTORS_CSP: &str = \"frame-ancestors 'none'\"" 'crates/lifeline-fachmodule/src/schutzkoepfe.rs'
verlange "REFERRER_POLICY: &str = \"strict-origin-when-cross-origin\"" 'crates/lifeline-fachmodule/src/schutzkoepfe.rs'
verlange "ANHANG_CSP: &str = .*frame-ancestors 'none'" 'crates/lifeline-fachmodule/src/routen_support.rs'
verlange 'schutzkoepfe::api_no_store' 'src/app.rs'
verlange 'pub const FRONTEND_CSP: &str' 'crates/lifeline-fachmodule/src/schutzkoepfe.rs'
verlange 'report-uri /api/csp-reports' 'crates/lifeline-fachmodule/src/schutzkoepfe.rs'
verbiete "script-src[^;]*'unsafe-eval'" 'crates/lifeline-fachmodule/src/schutzkoepfe.rs'
verbiete 'FRONTEND_CSP_REPORT_ONLY' 'src/**/*.rs'
verlange 'set_frontend_csp' 'src/static_files.rs'
verlange 'sw_fuer_modus' 'src/static_files.rs'
verlange 'csp_nur_bericht' 'crates/lifeline-fachmodule/src/config.rs'
verlange 'pruefe_direkte_url' 'src/routes/karte.rs'
verlange 'securitypolicyviolation' 'frontend/e2e/csp-prod-bundle.spec.ts'
verlange 'assets/vorlauf-' 'frontend/scripts/vorlauf-einsetzen.mjs'
```

## Kontext

ADR-0117 ließ die volle App-CSP als Report-Only, weil libheif, hls.js, maplibre mit `blob:` und
die Hüllen ungeprüft waren und kein Lauf den Prod-Bundle sah. Seither ist belegt: der Glue von
libheif erzeugt keinen Code, hls.js legt als ESM keinen Worker an, die Hüllen bringen Skripte
nativ ein. Verstöße echter Geräte waren ohne Endpunkt unsichtbar.

## Konsequenzen

Ein XSS lädt keine Fremdskripte mehr und kein `eval`; Abfluss an fremde https-Hosts bleibt offen,
solange direkte Kartenquellen und Webcams es brauchen. Bricht eine Hülle im Feld, hilft der
Schalter ohne Release, auch für installierte Service Worker. Direkte `http://`-Kartenquellen und
-Webcams laden nicht mehr; die Oberfläche sagt das.
