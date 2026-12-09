-- LLH-2535: Entnahmen und Rücklagen eines Verbrauchsguts als einzelne Bewegungen (Entwurf
-- docs/superpowers/specs/2026-12-08-poya35au-material-im-feld-design.md, „Server“).
--
-- Bis hierher schrieb „Ausgeben“ den absoluten Wert `einsatz_material.ausgegeben`; zwei
-- Arbeitsplätze am selben Posten überschrieben sich, und eine Warteschlange ohne Netz konnte
-- nichts nachbuchen. Jetzt rechnet der Server `ausgegeben ± menge` in einer Transaktion und hält
-- jede Bewegung hier fest: `art` 'issue' (entnommen) | 'return' (zurückgelegt), die Ausgabe davor
-- und danach, die Zeit am Gerät (`erfasst_at`) und beim Server (`gebucht_at`).
-- `client_id` macht das erneute Senden der Offline-Queue idempotent, je Einsatz eindeutig.
-- Gespiegelt in der Kategorie Kräfte wie `einsatz_material`.
CREATE TABLE einsatz_material_bewegung (
    id                  INTEGER PRIMARY KEY,
    einsatz_id          INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    einsatz_material_id INTEGER NOT NULL REFERENCES einsatz_material(id) ON DELETE CASCADE,
    art                 TEXT    NOT NULL CHECK (art IN ('issue', 'return')),
    menge               INTEGER NOT NULL CHECK (menge >= 1),
    ausgegeben_vorher   INTEGER NOT NULL CHECK (ausgegeben_vorher >= 0),
    ausgegeben_nachher  INTEGER NOT NULL CHECK (ausgegeben_nachher >= 0),
    erfasst_at          TEXT    NOT NULL,
    gebucht_at          TEXT    NOT NULL DEFAULT (datetime('now')),
    gebucht_von         INTEGER NOT NULL REFERENCES benutzer(id),
    client_id           TEXT
);
CREATE INDEX idx_einsatz_material_bewegung_posten
    ON einsatz_material_bewegung(einsatz_material_id, id);
CREATE UNIQUE INDEX idx_einsatz_material_bewegung_client
    ON einsatz_material_bewegung(einsatz_id, client_id) WHERE client_id IS NOT NULL;

-- Spiegel (ADR-0018, `src/AGENTS.md`, „Spiegel und Anträge“): Log- und Schutz-Trigger, erzeugt mit
-- `spiegel::art::trigger_sql`. Kein Grundstock: die Tabelle ist neu und leer.
-- einsatz_material_bewegung
CREATE TRIGGER einsatz_material_bewegung_spiegellog_i AFTER INSERT ON einsatz_material_bewegung WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT NEW.einsatz_id, 'einsatz_material_bewegung', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_material_bewegung' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_material_bewegung' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_material_bewegung' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = NEW.einsatz_id AND art = 'einsatz_material_bewegung' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_material_bewegung' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'einsatz_material_bewegung', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER einsatz_material_bewegung_spiegellog_u AFTER UPDATE ON einsatz_material_bewegung BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'einsatz_material_bewegung' AND ((einsatz_id = OLD.einsatz_id AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = NEW.einsatz_id AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'einsatz_material_bewegung', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'einsatz_material_bewegung', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER einsatz_material_bewegung_spiegellog_d AFTER DELETE ON einsatz_material_bewegung BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'einsatz_material_bewegung' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'einsatz_material_bewegung', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER einsatz_material_bewegung_spiegelschutz_i BEFORE INSERT ON einsatz_material_bewegung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER einsatz_material_bewegung_spiegelschutz_u BEFORE UPDATE ON einsatz_material_bewegung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER einsatz_material_bewegung_spiegelschutz_d BEFORE DELETE ON einsatz_material_bewegung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
