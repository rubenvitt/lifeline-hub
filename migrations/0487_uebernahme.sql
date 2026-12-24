-- LLH-2662: „Ich übernehme das“ (Spec Lebenslinie, Regel 21; Entwurf
-- docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md).
--
-- Eine Zeile je Übernahme einer Meldung, eines Auftrags, einer Ablösung oder einer betroffenen
-- Person. `bezug_id` ist polymorph (ohne Fremdschlüssel), `stelle` die Kurzform der
-- Führungsfunktion beim Übernehmen („S3“), ohne Funktion „ohne Stelle“. Sie gilt bis `frist_at`;
-- `beendet_at` setzt das Zurückgeben, eine andere Zuweisung der Meldung oder die nächste
-- Übernahme nach Ablauf. Je Bezug ist höchstens eine Zeile offen: der Erste gewinnt.
-- Gespiegelt in der Kategorie Führung.
CREATE TABLE uebernahme (
    id             INTEGER PRIMARY KEY,
    einsatz_id     INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    bezug_typ      TEXT    NOT NULL CHECK (bezug_typ IN ('meldung', 'auftrag', 'abloesung', 'person')),
    bezug_id       INTEGER NOT NULL,
    benutzer_id    INTEGER NOT NULL REFERENCES benutzer(id),
    stelle         TEXT    NOT NULL,
    uebernommen_at TEXT    NOT NULL,
    frist_at       TEXT    NOT NULL,
    beendet_at     TEXT
);
CREATE UNIQUE INDEX idx_uebernahme_offen
    ON uebernahme(einsatz_id, bezug_typ, bezug_id) WHERE beendet_at IS NULL;

-- Spiegel (ADR-0018, `src/AGENTS.md`, „Spiegel und Anträge“): Log- und Schutz-Trigger, erzeugt mit
-- `spiegel::art::trigger_sql`. Kein Grundstock: die Tabelle ist neu und leer.
-- uebernahme
CREATE TRIGGER uebernahme_spiegellog_i AFTER INSERT ON uebernahme WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT NEW.einsatz_id, 'uebernahme', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = NEW.einsatz_id AND art = 'uebernahme' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = NEW.einsatz_id AND art = 'uebernahme' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'uebernahme' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = NEW.einsatz_id AND art = 'uebernahme' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'uebernahme' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'uebernahme', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER uebernahme_spiegellog_u AFTER UPDATE ON uebernahme BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'uebernahme' AND ((einsatz_id = OLD.einsatz_id AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = NEW.einsatz_id AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'uebernahme', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'uebernahme', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER uebernahme_spiegellog_d AFTER DELETE ON uebernahme BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'uebernahme' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'uebernahme', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER uebernahme_spiegelschutz_i BEFORE INSERT ON uebernahme WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebernahme_spiegelschutz_u BEFORE UPDATE ON uebernahme WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebernahme_spiegelschutz_d BEFORE DELETE ON uebernahme WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
