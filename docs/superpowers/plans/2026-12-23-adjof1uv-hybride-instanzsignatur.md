# Plan: Instanz-JWS hybrid signieren (LLH-2653)

Entwurf: `docs/superpowers/specs/2026-12-23-xqriq2xf-hybride-signaturen-design.md` (freigegeben
23.12.2026, LLH-2652). Gilt für das Profil `INSTANZ`; Maschinenzugang und Webhooks folgen in
LLH-2654 und bleiben hier EdDSA.

## Präzisierungen gegenüber dem Entwurf (beim Lesen des Codes)

- **P1 Schlüsselabgleich über die Meldung statt eigener Route.** `MeldenAnfrage` und
  `MeldenAntwort` tragen additiv `schluessel_pq` (Muster `age_empfaenger_pq`, LLH-2638). So
  laufen neue und bestehende Kopplungen denselben Weg; ein Gegenüber vor LLH-2653 übergeht das
  Feld. Gespeichert wird nur, solange noch keiner bekannt ist, und nur, wenn die Meldung
  bzw. Antwort selbst hybrid mit dem gemeldeten Schlüssel signiert ist (`is_pq_beleg`).
  Sonst stellte die Gegenseite auf „nur hybrid“, bevor der Absender davon weiß, und eine
  verlorene Antwort sperrte die Kopplung aus (gefunden im Lauf von `tests/instanz_vor_ort.rs`).
- **P2 Prüfwerte des Einmal-Codes bleiben beim Ed25519-Schlüssel**, der Fingerabdruck ebenso
  (mDNS `f`, Anzeige). Der PQ-Schlüssel kommt im ersten Abgleich über die Ed25519-signierte
  Meldung, wie beim Nachreichen bestehender Kopplungen (F1). Sonst bräche das Koppeln zwischen
  altem und neuem Stand. ADR-0191 wird entsprechend gefasst.
- **P3 Wann hybrid:** Gesendet wird hybrid, sobald das Gegenüber Protokoll ≥ 7
  (`PROTOKOLL_HYBRID`) gemeldet hat oder sein PQ-Schlüssel bekannt ist; Antworten hybrid, wenn
  die Anfrage `pv` ≥ 7 trägt. Geprüft: Kennt die Kopplung den PQ-Schlüssel, gilt nur
  hybrid (kein Rückfall); sonst EdDSA oder hybrid mit geprüftem Ed25519-Teil.
- **P4 Schlüssel-Spalten getrennt** statt `h1.`-Präfix in einer Spalte:
  `instanz_identitaet.mldsa_seed`, `instanz_kopplung.gegenueber_schluessel_pq`. Ein neuer
  Ed25519-Schlüssel des Gegenübers (Neukopplung) löscht den PQ-Schlüssel mit.

## Schritte

1. `Cargo.toml`: `aws-lc-rs` direkt (dieselbe Version wie rustls, ohne Vorgabe-Features).
2. `src/instanz/hybrid.rs`: ML-DSA-65 über `aws_lc_rs::signature` (Seed, Signieren mit
   Präfix `lifeline-hub/hybrid/v1\n` ‖ typ ‖ `\n`, Prüfen), Konstante `ALG_HYBRID`.
3. Migration `0479_instanz_hybrid.sql`; `identitaet.rs` lädt/erzeugt den Seed (auch für
   bestehende Identitäten und `erneuern`).
4. `signatur.rs`: `Pruefschluessel` (Ed25519 + optional ML-DSA), `sign` mit `hybrid`,
   `parse_kopf` nimmt beide `alg`, `verify` nach P3. Instanz-Funktionen bekommen den
   `Pruefschluessel`; Maschine/Webhook geben nur Ed25519 hinein.
5. `PROTOKOLL` 7; Meldung und Antwort tragen `schluessel_pq`; `repo::save_schluessel_pq`.
6. Aufrufer: `melden.rs` (senden, Antwort prüfen), `extractor.rs` (prüfen, antworten),
   `routes/instanz.rs` (Koppeln-Antwort prüfen).
7. Tests: Hybrid rund, Ablehnung fehlender/falscher ML-DSA-Teil, kein Rückfall, Abgleich
   über Meldung (alte Kopplung wird ohne Neukoppeln hybrid).
8. ADR-0191 nach P1/P2/P4 fassen; angenommen wird sie mit LLH-2656, wenn alle Teile ihrer
   Prüfung im Code stehen. Die `alg`-Regel von ADR-0034 ersetzt schon jetzt ADR-0192.
