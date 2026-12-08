-- LLH-2322: Eine Personensitzung gleitet mit der Benutzung (Leerlauf 7 Tage) bis zu einer
-- Höchstdauer ab dem Anmelden (Design: docs/superpowers/specs/2026-12-07-bcdpthse-anmeldung-gleitet-design.md).
-- `hoechstens_bis` ist diese Obergrenze (UTC, zeit::FORMAT); `expires_at` liegt nie danach.
-- Bestand: die Obergrenze ist das bisherige feste Ende, nichts wird rückwirkend verlängert.
-- Gerätesitzungen (kopplung_id) gleiten nicht und behalten NULL.
ALTER TABLE session ADD COLUMN hoechstens_bis TEXT;
UPDATE session SET hoechstens_bis = expires_at WHERE kopplung_id IS NULL;
