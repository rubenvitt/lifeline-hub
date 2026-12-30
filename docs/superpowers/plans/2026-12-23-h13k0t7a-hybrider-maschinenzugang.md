# Plan: Maschinenzugang und Webhooks hybrid (LLH-2654)

Entwurf: `docs/superpowers/specs/2026-12-23-xqriq2xf-hybride-signaturen-design.md`, E6
(freigegeben 23.12.2026, LLH-2652). Baut auf LLH-2653 (`instanz::hybrid`, `Pruefschluessel`).

## Präzisierungen gegenüber dem Entwurf

- **M1 Wire additiv.** `POST /api/v1/access/redeem` nimmt neben `public_key` (Ed25519-JWK)
  `public_key_pq` (JWK `kty` `AKP`, `alg` `ML-DSA-65`, `pub`, Muster draft-ietf-cose-dilithium)
  und antwortet dann mit `instanz_public_key_pq`. Die Transkripte binden den ML-DSA-Schlüssel als
  weiteren Teil (`machine-einloeser`: 3 Teile, `machine-aussteller`: 6 Teile); ohne ihn bleiben sie
  wie bisher. JWKS nennt beide Instanzschlüssel.
- **M2 Gespeichert** wird ein hybrider Zugangsschlüssel als `h1.<ed25519>.<mldsa65>` in den
  bestehenden Spalten `schluessel`/`schluessel_neu`; so trägt der Schlüsselwechsel (E6) ohne
  Migration. Fingerabdruck bleibt der des Ed25519-Teils (wie LLH-2653, P2).
- **M3 Prüfen:** hybrider Zugangsschlüssel → nur `EdDSA+ML-DSA-65`, beide Teile; reiner
  Ed25519-Schlüssel → nur `EdDSA` bis 1.0.0. Antworten und Webhooks hybrid, sobald der Zugang
  einen hybriden Schlüssel hat.
- **M4 Übergang bestehender Zugänge:** neuer Einmal-Code an den bestehenden Zugang, Einlösen
  mit Hybridschlüssel (bestehender Weg `schluessel_neu`); keine neue Route.
- **M5 Referenz-Clients:** Rust mit RustCrypto `ml-dsa` 0.1.3 (unabhängig vom Server),
  TypeScript über WebCrypto `ML-DSA-65` (Node ≥ 24.7), Python über `cryptography` ≥ 47
  (`mldsa`). ML-DSA signiert randomisiert; die Testvektoren erzeugt der Rust-Client
  deterministisch, andere Implementierungen vergleichen Kopf, Claims und Ed25519-Teil bytegleich
  und prüfen den ML-DSA-Teil.
- **M6 ADR:** ADR-0193 ersetzt ADR-0096 (alg-Regel, ab 1.0.0 nur hybrid).

## Schritte

1. `signatur.rs`: Maschinen-/Webhook-Funktionen nehmen `Pruefschluessel` bzw. `hybrid`.
2. `zugang.rs`: Schlüsseltext zerlegen/bauen; `machine.rs`, `lauf.rs`, `routen.rs`, `code.rs`,
   `anbindungen.rs` umstellen; OpenAPI und `types.generated.ts`.
3. Referenz-Client (Rust) mit Hybridschlüssel, Testvektoren neu.
4. TypeScript-Modul, Python-Beispiel, `docs/api/maschinenzugang.md`.
5. ADR-0193; Tests (Einlösen hybrid, kein Rückfall, Übergang über neuen Code, Webhook hybrid).
