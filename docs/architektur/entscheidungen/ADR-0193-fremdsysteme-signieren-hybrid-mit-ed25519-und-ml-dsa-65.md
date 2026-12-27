---
id: ADR-0193
titel: Fremdsysteme sprechen hybrid signiert mit der öffentlichen API unter /api/v1, deren Zusage ab 1.0.0 gilt
status: akzeptiert
datum: 2026-12-23
gilt_fuer:
  - src/app.rs
  - src/api_doc.rs
  - crates/lifeline-fachmodule/src/public_api/**
  - src/routes/anbindungen.rs
  - crates/lifeline-machine-client/**
  - crates/lifeline-fachmodule/src/instanz/signatur.rs
ersetzt: ADR-0096
herleitung:
  - docs/superpowers/specs/2026-12-23-xqriq2xf-hybride-signaturen-design.md
  - docs/superpowers/plans/2026-12-23-h13k0t7a-hybrider-maschinenzugang.md
  - docs/konzepte/2026-11-11-oeffentliche-api.md
---

# ADR-0193: Fremdsysteme sprechen hybrid signiert mit der öffentlichen API unter /api/v1, deren Zusage ab 1.0.0 gilt

## Regeln

- MUST: Routen für Fremdsysteme liegen unter `/api/v1/`; nur sie tragen eine Stabilitätszusage
  (innerhalb von v1 nur hinzufügen), die übrige API keine. Die Zusage gilt ab Version 1.0.0.
- MUST NOT: Ab 1.0.0 verschwindet kein Pfad unter `/api/v1/`, auch nicht nach der Alias-Frist
  von ADR-0085; Entfernen und Umbenennen gehen über `/api/v2/`.
- MUST: Pfade folgen ADR-0085, die übrigen Namen auf dem Wire der Wurzel-`AGENTS.md`.
- MUST: Ein Fremdsystem meldet sich nach ADR-0192 an: eigenes Ed25519- und ML-DSA-65-Paar,
  Einstieg per Einmal-Code eines Org-Admins, dessen Prüfwerte beide öffentlichen Schlüssel beider
  Seiten binden, je Anfrage ein JWS (`alg` `EdDSA+ML-DSA-65` nach ADR-0191, `typ`
  `lifeline-machine+jwt`, Kopf `Authorization: Machine`, Claims `iss`, `aud`, `iat`, `exp`,
  `jti`, `htm`, `htu`, `bh`); geprüft in einem Extractor vor dem Handler.
- MUST: Ein Zugang nimmt nur das Verfahren seines gebundenen Schlüssels: ein hybrider kein
  `EdDSA`, ein reiner Ed25519-Schlüssel (eingelöst vor LLH-2654) nur `EdDSA`. Antworten und
  Webhooks folgen demselben Schlüssel. Umgestellt wird über einen neuen Code.
- MUST NOT: Ab 1.0.0 nimmt `/api/v1/` kein reines `EdDSA` und kein Einlösen ohne ML-DSA-Schlüssel
  mehr an.
- MUST NOT: Eine Route unter `/api/v1/` nimmt ein Bearer-Token, ein Sitzungs-Cookie oder ein
  geteiltes Geheimnis an; Ausnahme ist allein der Einwurf nach ADR-0023.
- MUST: Ein Zugang gehört genau einer Org und trägt feste Scopes; der Extractor prüft Signatur,
  Widerruf, Ablauf, Scope und Org. Einsatzbezogenes Lesen braucht die Freigabe der Einsatzleitung.
- MUST: Eine gescheiterte Anmeldung antwortet 401 ohne Grund; der Grund steht am Zugang.
- MUST: Anlegen, Schlüsselbindung, Änderung und Widerruf eines Zugangs stehen in `admin_audit`;
  jeder Abruf zählt im Abrufprotokoll je Zugang, Route und Tag.
- MUST: Jeder Zugang ist gedrosselt (429 mit `Retry-After`). Unbekannte Schlüssel zählen je IP in
  einem eigenen Zähler für Maschinen, nie in der Anmeldesperre (`src/auth/rate_limit.rs`).
- MUST: Die Pfade unter `/api/v1/` stehen mit eigenen Schemas in einem eigenen OpenAPI-Dokument
  mit Drift-Test; `src/api_doc.rs` bleibt ohne Pfade. Fehler tragen neben `error` einen `code`.
- MUST NOT: Eine Antwort, ein Ereignis oder ein Webhook unter v1 enthält Namen,
  Personenkennungen, freie Notizen oder Gesundheitsdaten.
- MUST: Ausgangsereignisse entstehen in derselben Transaktion wie die Änderung in einer Outbox;
  Abruf und Webhooks lesen aus ihr. Ein Webhook ist mit dem Instanzschlüssel signiert und an das
  Abo gebunden (`aud`), nie per HMAC; interne Ziele lehnt er ab.
- MUST: Rust-, TypeScript- und Python-Referenz-Client prüfen gegen dieselben Testvektoren; der
  Rust-Client nutzt eine andere ML-DSA-Implementierung als der Server.
- SHOULD: Ein Token-Endpunkt (OAuth2 `private_key_jwt`) kommt nur mit eigener ADR.

## Prüfung

```sh
verbiete '[Bb]earer' 'crates/lifeline-fachmodule/src/public_api/**'
verlange 'impl FromRequest<AppState> for MachineClient' 'crates/lifeline-fachmodule/src/public_api/**'
verlange 'lifeline-machine\+jwt' 'crates/lifeline-fachmodule/src/public_api/**'
verlange 'zugang::pruefschluessel' crates/lifeline-fachmodule/src/public_api/machine.rs
verlange 'public_key_pq' crates/lifeline-fachmodule/src/public_api/routen.rs
verlange 'ml-dsa' crates/lifeline-machine-client/Cargo.toml
verbiete 'utoipa::path|paths\(' src/api_doc.rs
verlange 'ab Version 1\.0\.0' crates/lifeline-fachmodule/src/public_api/description.md
```

## Kontext

ADR-0096 ließ Fremdsysteme mit Ed25519 allein signieren. Ruben hat am 23.12.2026 entschieden,
vor 1.0.0 überall hybrid zu signieren (LLH-2647); die übrigen Regeln bleiben unverändert.

## Konsequenzen

Signaturen werden rund 3,4 KB lang; Clients brauchen ML-DSA (Node ab 24.7, `cryptography` ab 47).
Bestehende Zugänge laufen bis 1.0.0 weiter und ziehen mit einem neuen Code um.
