# Hybride Signaturen (Ed25519 + ML-DSA-65) vor 1.0.0 — Entwurf

Zunder: LLH-2652 (Epic LLH-2647). Stand `alpha` `0ce3ee2`, Version `1.0.0-alpha.254`.
Herleitung: Prüfergebnis als Kommentar an LLH-2647 (23.12.2026); Entscheidung Ruben 23.12.2026
„Überall hybrid vor 1.0.0“. Vorbild für die Verschlüsselung: ADR-0190 (LLH-2638).

## Ausgangslage

| Stelle | heute | Code | ADR |
| --- | --- | --- | --- |
| Instanz-JWS (Kopplung, Antworten) | EdDSA, `alg` fest | `src/instanz/signatur.rs`, `identitaet.rs` | ADR-0034 |
| Zertifikatsbeglaubigung Direktkopplung | Ed25519 über Fingerabdruck | `src/instanz/zertifikat.rs` | ADR-0029 |
| Maschinenzugang `/api/v1/`, Webhooks | EdDSA-JWS, `typ` `lifeline-machine+jwt` / `lifeline-event+jwt` | `src/public_api/machine.rs`, `crates/lifeline-machine-client` | ADR-0096 |
| Kartenmanifest | Ed25519-Hülle `format` 1 | `crates/karten-katalog/src/signatur.rs` | ADR-0121 |
| Desktop-Updater | minisign (Ed25519) | `src-tauri/tauri.conf.json`, `src-tauri/src/update.rs` | ADR-0132 |
| LAN-Ankündigung | Ed25519 im mDNS-TXT | `src/instanz/entdeckung.rs` | ADR-0138 |
| Passkey-Unterschrift, WebAuthn | ES256 | `src/auth/unterschrift/pruefen.rs` | — |

Warum vor 1.0.0: ADR-0096 friert `/api/v1/` ab 1.0.0 ein (nur hinzufügen). Ein Signaturverfahren
danach zu tauschen hieße `/api/v2/` oder ein dauerhaft geduldetes reines Ed25519.

## Entscheidungen

**E1 Verfahren.** Hybrid = Ed25519 **und** ML-DSA-65 (FIPS 204); eine Signatur gilt nur, wenn
beide gelten. Keine Auswahl durch den Absender, kein Rückfall auf eine der beiden.

**E2 Bibliothek.** ML-DSA nur über `aws-lc-rs` (schon Crypto-Provider von rustls, ADR-0190;
ML-DSA seit 1.18 stabil in `aws_lc_rs::signature`: `PqdsaKeyPair::generate`, `from_seed`,
`seed`, `sign`, `PqdsaVerifier`). Kein Feature `unstable`, darum `sign` mit leerem `ctx`;
Domänentrennung über ein Präfix der Nachricht (E4). RustCrypto `ml-dsa` (0.1.x, CVE-2026-24850
in rc-Ständen) nicht im Server. Ausnahme: `crates/lifeline-machine-client` beweist eine
**unabhängige** Implementierung nach Doku und nimmt darum RustCrypto `ml-dsa` ≥ 0.1.3.

**E3 Schlüssel.** Ein Hybridschlüssel ist das Paar (Ed25519, ML-DSA-65). Privat gespeichert
werden zwei 32-Byte-Seeds; öffentlich ist er `ed25519 (32 B) ‖ mldsa65 (1952 B)`, Base64url,
in Wire und DB mit Präfix `h1.`, damit ein Ed25519-Wert nie als hybrid gelesen wird. Der
Fingerabdruck einer Instanz wird SHA-256 über den ganzen Hybridschlüssel; die Prüfwerte aus dem
Einmal-Code (`src/instanz/code.rs`) binden ihn ganz.

**E4 Signaturformat.** Signiert wird `M' = "lifeline-hub/hybrid/v1\n" ‖ typ ‖ "\n" ‖ M`, beide
Teilsignaturen über dasselbe `M'` (Muster draft-ietf-lamps-pq-composite-sigs: gleiche Nachricht,
Label gegen Herauslösen). Wire: `ed25519 (64 B) ‖ mldsa65 (3309 B)` hintereinander.
JWS: `alg` `EdDSA+ML-DSA-65` (eigener Name, nicht bei IANA registriert), das dritte Segment ist
die Hybrid-Signatur. Ein JWS wird so rund 4,6 KB; der Kopf `Authorization: Machine` passt in
übliche Grenzen (Traefik ohne, nginx 8 KB je Zeile).

**E5 Instanzen.** `instanz_identitaet` bekommt den ML-DSA-Seed; die Sicherung nimmt ihn mit.
Bestehende Kopplungen reichen den neuen Schlüssel einmal über die Ed25519-signierte Strecke nach
(`POST /api/instance/key`, beide Seiten). Hat eine Kopplung den Hybridschlüssel des Gegenübers,
nimmt sie von ihm nur noch hybrid an (kein Rückfall). Ab 1.0.0 wird reines EdDSA abgewiesen.
Die Zertifikatsbeglaubigung (ADR-0029) wird hybrid signiert.

**E6 Maschinenzugang und Webhooks.** In `/api/v1/` gilt ab 1.0.0 nur `EdDSA+ML-DSA-65`.
Bestehende Zugänge binden den Hybridschlüssel über den vorhandenen Weg `schluessel_neu`
(signiert mit dem alten Schlüssel). Webhooks signiert die Instanz hybrid. Referenz-Client,
`docs/api/maschinenzugang.md` und `docs/api/machine-auth-testvektoren.json` ziehen mit.

**E7 Kartenmanifest.** Hülle `format` 2 mit Hybridschlüssel und Hybrid-Signatur; der
karten-service legt Hülle 1 und 2 ab, solange Hubs vor dem Wechsel laufen. Vertraut ein Hub
einem Hybridschlüssel, nimmt er nur Hülle 2.

**E8 Updater.** Minisign 2 mit SLH-DSA-SHA2-128s **allein**, ohne zweite Ed25519-Prüfung. SLH-DSA
ruht nur auf SHA-256 und gilt als konservativer als jedes Gitterverfahren; Tauri kennt einen
Schlüssel, eine eigene Doppelprüfung hieße den Updater nachzubauen. Werkzeug: `minisign` ≥ 0.10.1,
`minisign-verify` ≥ 0.3.1 (semver-kompatibel zu tauri-cli 2.13, tauri-plugin-updater 2.14).
Wechsel über ein Zwischen-Release (alter Schlüssel signiert, neuer `pubkey` drin).

**E9 LAN-Ankündigung bleibt Ed25519.** Ein ML-DSA-Schlüssel (1952 B) und eine Signatur (3309 B)
passen nicht in einen TXT-String (255 B, ADR-0138). Vertrauen entsteht dort ohnehin nicht
(ADR-0029); die Adresse gilt erst nach der hybrid signierten Beglaubigung über HTTPS.

**E10 Passkeys bleiben ES256.** Browser und Authenticator geben das Verfahren vor; ML-DSA für
WebAuthn ist nur ein Einzel-Draft (draft-vitap-ml-dsa-webauthn). Wieder ansehen, wenn Browser es
anbieten.

## Offene Fragen an Ruben

- F1 (E5): Kopplungen nachreichen lassen (Vorschlag) oder vor 1.0.0 einfach neu koppeln?
- F2 (E8): Reicht SLH-DSA allein für den Updater (Vorschlag), oder zusätzlich Ed25519?

## Reihenfolge

LLH-2653 Instanz (Schlüssel, `signatur.rs`, Beglaubigung) → LLH-2654 Maschinenzugang (baut auf
`signatur.rs`) · LLH-2655 Manifest · LLH-2656 Updater laufen unabhängig.
