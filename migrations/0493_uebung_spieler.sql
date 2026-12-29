-- Gespielte Stellen, Trainingsmodus 4/11 (Zunder LLH-2718, Entwurf
-- /mnt/project-files/LLH-2718/entwurf.md, ADR-0205).
--
-- 1. `uebung_rolle`: je Rolle das Konto, unter dem die gespielte Stelle schreibt (`konto_id`, ein
--    Gerätekonto ohne Anmeldeweg), ob die Stelle gespielt oder von Menschen besetzt ist
--    (`gespielt`, Vorgabe gespielt) und ihr Lauf: Übungszeit des letzten Schritts (`lauf_ms`,
--    NULL = noch keiner), Stand des Zufallsgenerators (`zufall`, die 64 Bit als INTEGER) und der
--    Zustand des Ablaufmodells (`lauf`, JSON, höchstens 16 KiB). Das Konto gehört genau einer
--    Rolle. „Gespielt“ heißt am Lesen: der Verfasser eines Eintrags ist das Konto einer Rolle
--    (`uebung::spieler::gespielt_von_sql!`). Neue Spalten einer gespiegelten Tabelle; der Spiegel
--    bildet `konto_id` wie jeden Kontoverweis auf den Stellvertreter ab.
-- 2. `geraet_kopplung.uebung_rolle_id`: die interne Kopplung, unter der eine gespielte UHS oder
--    Einheit schreibt. Nie per Code eingelöst, nicht in der Geräteliste der Einsatzleitung,
--    widerrufen mit dem Ende der Übung. Kopplungen sind nicht gespiegelt.
--
-- Keine neue Tabelle, keine neuen Spiegel-Trigger. Abgesichert von
-- db::tests::migration_0493_uebung_spieler.
ALTER TABLE uebung_rolle ADD COLUMN konto_id INTEGER REFERENCES benutzer(id);
ALTER TABLE uebung_rolle ADD COLUMN gespielt INTEGER NOT NULL DEFAULT 1 CHECK (gespielt IN (0, 1));
ALTER TABLE uebung_rolle ADD COLUMN lauf_ms INTEGER CHECK (lauf_ms IS NULL OR lauf_ms >= 0);
ALTER TABLE uebung_rolle ADD COLUMN zufall INTEGER;
ALTER TABLE uebung_rolle ADD COLUMN lauf TEXT
    CHECK (lauf IS NULL OR (json_valid(lauf) AND length(lauf) <= 16384));

CREATE UNIQUE INDEX uebung_rolle_konto ON uebung_rolle (konto_id) WHERE konto_id IS NOT NULL;

ALTER TABLE geraet_kopplung ADD COLUMN uebung_rolle_id INTEGER
    REFERENCES uebung_rolle(id) ON DELETE SET NULL;

CREATE INDEX idx_geraet_kopplung_uebung_rolle ON geraet_kopplung (uebung_rolle_id);
