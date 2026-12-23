---
id: ADR-0191
titel: Signaturen sind hybrid (Ed25519 und ML-DSA-65), der Updater signiert mit SLH-DSA
status: vorgeschlagen
datum: 2026-12-23
gilt_fuer:
  - src/instanz/signatur.rs
  - src/instanz/identitaet.rs
  - src/instanz/zertifikat.rs
  - src/instanz/code.rs
  - src/instanz/entdeckung.rs
  - src/public_api/machine.rs
  - src/public_api/webhook/lauf.rs
  - crates/lifeline-machine-client/src/lib.rs
  - crates/karten-katalog/src/signatur.rs
  - src-tauri/tauri.conf.json
herleitung:
  - docs/superpowers/specs/2026-12-23-xqriq2xf-hybride-signaturen-design.md
  - Zunder LLH-2647 (Prüfung und Entscheidung Ruben 23.12.2026), LLH-2652
---

# ADR-0191: Signaturen sind hybrid (Ed25519 und ML-DSA-65), der Updater signiert mit SLH-DSA

## Regeln

- MUST: Instanz-JWS, Zertifikatsbeglaubigung, Maschinenzugang unter `/api/v1/`, Webhooks und
  das Kartenmanifest signieren hybrid: Ed25519 und ML-DSA-65 über dieselbe Nachricht
  `"lifeline-hub/hybrid/v1\n" ‖ typ ‖ "\n" ‖ M`; gültig nur, wenn beide Teilsignaturen gelten.
- MUST: JWS mit Hybrid-Signatur tragen `alg` `EdDSA+ML-DSA-65`; ab 1.0.0 wird `EdDSA` allein
  abgewiesen. Ersetzt die `alg`-Regeln von ADR-0034 und ADR-0096 ab Annahme dieser ADR.
- MUST NOT: Eine Prüfstelle fällt von hybrid auf Ed25519 zurück, sobald sie den Hybridschlüssel
  des Gegenübers kennt.
- MUST: ML-DSA nur über `aws_lc_rs::signature`; der Server nimmt kein zweites ML-DSA-Crate.
  Ausnahme ist `crates/lifeline-machine-client` als unabhängige Implementierung.
- MUST: Öffentliche Hybridschlüssel stehen auf dem Wire und in der DB mit Präfix `h1.`; der
  Fingerabdruck und die Prüfwerte aus dem Einmal-Code decken den ganzen Hybridschlüssel ab.
- MUST: Der Desktop-Updater prüft Minisign 2 (SLH-DSA-SHA2-128s) gegen den `pubkey` in
  `src-tauri/tauri.conf.json`.
- SHOULD: Die LAN-Ankündigung bleibt Ed25519 (TXT-Grenze, ADR-0138); Vertrauen entsteht dort
  weiter nicht (ADR-0029).

## Prüfung

```sh
verlange 'EdDSA\+ML-DSA-65' 'src/instanz/signatur.rs'
verlange 'EdDSA\+ML-DSA-65' 'crates/lifeline-machine-client/src/lib.rs'
verlange 'lifeline-hub/hybrid/v1' 'src/instanz/signatur.rs'
verlange 'ML_DSA_65' 'crates/karten-katalog/src/signatur.rs'
verbiete '^ml-dsa' 'Cargo.toml'
verlange 'minisign2|RW[Q-Z]' 'src-tauri/tauri.conf.json'
```

## Kontext

Signaturen lassen sich nicht rückwirkend mitschneiden und brechen; das Risiko beginnt mit dem
ersten Quantenrechner. Ab 1.0.0 friert ADR-0096 das Anmeldeverfahren von `/api/v1/` ein, und
gekoppelte Instanzen und installierte Hüllen tragen ihre Schlüssel lange. Darum wechselt das
Verfahren vor 1.0.0 (Ruben 23.12.2026). Hybrid hält gegen einen Fehler in ML-DSA, solange
Ed25519 trägt, und umgekehrt.

## Konsequenzen

Ein JWS wächst auf rund 4,6 KB, ein öffentlicher Schlüssel auf rund 2,7 KB Base64url. Bestehende
Kopplungen und Zugänge reichen den neuen Schlüssel über die alte Strecke nach (LLH-2653, LLH-2654);
das Manifest bekommt Hülle `format` 2 (LLH-2655), der Updater ein Zwischen-Release (LLH-2656).
Passkeys bleiben ES256, bis Browser ML-DSA anbieten.
