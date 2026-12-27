---
id: ADR-0191
titel: Signaturen sind hybrid (Ed25519 und ML-DSA-65), der Updater signiert mit SLH-DSA
status: akzeptiert
datum: 2026-12-23
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/signatur.rs
  - crates/lifeline-fachmodule/src/instanz/hybrid.rs
  - crates/lifeline-fachmodule/src/instanz/identitaet.rs
  - crates/lifeline-fachmodule/src/instanz/zertifikat.rs
  - crates/lifeline-fachmodule/src/instanz/code.rs
  - crates/lifeline-fachmodule/src/instanz/entdeckung.rs
  - crates/lifeline-fachmodule/src/public_api/machine.rs
  - crates/lifeline-fachmodule/src/public_api/webhook/lauf.rs
  - crates/lifeline-machine-client/src/lib.rs
  - crates/karten-katalog/src/signatur.rs
  - src-tauri/tauri.conf.json
  - src-tauri/src/update.rs
  - crates/updater-signatur/**
herleitung:
  - docs/superpowers/specs/2026-12-23-xqriq2xf-hybride-signaturen-design.md
  - docs/superpowers/plans/2026-12-23-adjof1uv-hybride-instanzsignatur.md
  - Zunder LLH-2647 (Prüfung und Entscheidung Ruben 23.12.2026), LLH-2652, angenommen mit LLH-2656
---

# ADR-0191: Signaturen sind hybrid (Ed25519 und ML-DSA-65), der Updater signiert mit SLH-DSA

## Regeln

- MUST: Instanz-JWS, Zertifikatsbeglaubigung, Maschinenzugang unter `/api/v1/`, Webhooks und
  das Kartenmanifest signieren hybrid: Ed25519 und ML-DSA-65 über dieselbe Nachricht
  `"lifeline-hub/hybrid/v1\n" ‖ typ ‖ "\n" ‖ M`; gültig nur, wenn beide Teilsignaturen gelten.
- MUST: JWS mit Hybrid-Signatur tragen `alg` `EdDSA+ML-DSA-65`; ab 1.0.0 wird `EdDSA` allein
  abgewiesen. Für Instanzen gilt das schon über ADR-0192, für `/api/v1/` ersetzt LLH-2654
  ADR-0096.
- MUST NOT: Eine Prüfstelle fällt von hybrid auf Ed25519 zurück, sobald sie den Hybridschlüssel
  des Gegenübers kennt.
- MUST: ML-DSA nur über `aws_lc_rs::signature`; der Server nimmt kein zweites ML-DSA-Crate.
  Ausnahme ist `crates/lifeline-machine-client` als unabhängige Implementierung.
- MUST: Den ML-DSA-Schlüssel eines gekoppelten Gegenübers bringt seine Meldung bzw.
  Meldeantwort (`schluessel_pq`); gespeichert wird nur der erste, und nur wenn sie selbst hybrid
  mit ihm signiert ist (`signatur::is_pq_beleg`); ein neuer nur mit einer Neukopplung.
  Fingerabdruck und Prüfwerte des Einmal-Codes bleiben beim Ed25519-Schlüssel.
- MUST: Der Desktop-Updater prüft Minisign 2 (SLH-DSA-SHA2-128s) gegen den Schlüssel in
  `src-tauri/updater-schluessel.pub`, ohne zweite Ed25519-Prüfung. Signiert wird mit
  `crates/updater-signatur` nach `cargo tauri build`, weil tauri-cli 2 kein SLH-DSA kann.
- MUST: Das erste Release mit diesem Schlüssel ist noch mit dem alten Ed25519-Schlüssel
  signiert (Zwischen-Release); erst danach wechselt das Secret.
- SHOULD: Die LAN-Ankündigung bleibt Ed25519 (TXT-Grenze, ADR-0138); Vertrauen entsteht dort
  weiter nicht (ADR-0029).

## Prüfung

```sh
verlange 'EdDSA\+ML-DSA-65' 'crates/lifeline-fachmodule/src/instanz/signatur.rs'
verlange 'EdDSA\+ML-DSA-65' 'crates/lifeline-machine-client/src/lib.rs'
verlange 'lifeline-hub/hybrid/v1' 'crates/lifeline-fachmodule/src/instanz/hybrid.rs'
verlange 'ML_DSA_65' 'crates/karten-katalog/src/signatur.rs'
verbiete '^ml-dsa' 'Cargo.toml'
verlange 'updater-schluessel.pub' 'src-tauri/src/update.rs'
verlange 'KeyAlgorithm::SlhDsa' 'crates/updater-signatur/src/lib.rs'
verlange 'updater-signatur -- signiere' '.github/workflows/desktop.yml'
```

## Kontext

Signaturen lassen sich nicht rückwirkend mitschneiden und brechen; das Risiko beginnt mit dem
ersten Quantenrechner. Ab 1.0.0 friert ADR-0096 das Anmeldeverfahren von `/api/v1/` ein, und
gekoppelte Instanzen und installierte Hüllen tragen ihre Schlüssel lange. Darum wechselt das
Verfahren vor 1.0.0 (Ruben 23.12.2026). Hybrid hält gegen einen Fehler in ML-DSA, solange
Ed25519 trägt, und umgekehrt.

## Konsequenzen

Ein JWS wächst auf rund 4,6 KB, ein öffentlicher ML-DSA-Schlüssel auf rund 2,6 KB Base64url. Bestehende
Kopplungen und Zugänge reichen den neuen Schlüssel über die alte Strecke nach (LLH-2653, LLH-2654);
das Manifest bekommt Hülle `format` 2 (LLH-2655), der Updater ein Zwischen-Release (LLH-2656).
Passkeys bleiben ES256, bis Browser ML-DSA anbieten.
