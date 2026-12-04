-- Sichtungen aus der Helfer-App (Zunder LLH-2444, ADR-0155, Entwurf LLH-2443).
--
-- 1. `person_sichtung.herkunft`: `helfer_app`, wenn die Sichtung aus einer Sendung der Helfer-App
--    stammt (`helfer::sichtung::uebernehmen_tx`); sonst NULL.
-- 2. `person_sichtung.herkunft_name`: der Name „gesichtet von“ aus der App bzw. der Anzeigename der
--    Helfer-Kopplung; personenbezogen, geschwärzt wie `bestaetigt_name`.
-- 3. `helfer_geraet.konto_id`: Gerätekonto des Helfergeräts („Helfer-App · <Gerätename>“, ohne
--    Rolle und ohne Anmeldung), Erfasser der übernommenen Betroffenen im Hub. Einmal angelegt
--    (`helfer::geraet::konto_tx`).

ALTER TABLE person_sichtung ADD COLUMN herkunft TEXT CHECK (herkunft IN ('helfer_app'));
ALTER TABLE person_sichtung ADD COLUMN herkunft_name TEXT;
ALTER TABLE helfer_geraet ADD COLUMN konto_id INTEGER REFERENCES benutzer(id);
