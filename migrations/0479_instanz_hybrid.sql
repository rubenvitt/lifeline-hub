-- LLH-2653: hybride Instanzsignatur, Ed25519 und ML-DSA-65 (ADR-0191).
-- 1. Der Seed des eigenen ML-DSA-65-Schlüssels (Base64url, 32 Byte) neben dem Ed25519-Schlüssel;
--    fehlt er, erzeugt der Server ihn beim Laden (`identitaet::load_or_create`).
-- 2. Der öffentliche ML-DSA-65-Schlüssel des Gegenübers (Base64url, 1952 Byte) aus dessen
--    Meldung bzw. Meldeantwort. Ist er bekannt, gilt von ihm nur noch die Hybrid-Signatur.
ALTER TABLE instanz_identitaet ADD COLUMN mldsa_seed TEXT;
ALTER TABLE instanz_kopplung ADD COLUMN gegenueber_schluessel_pq TEXT;
