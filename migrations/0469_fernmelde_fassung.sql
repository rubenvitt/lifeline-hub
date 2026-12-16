-- LLH-2604 (ADR-0183): Fassungen der Fernmeldepläne. „Ausgeben …“ friert die Quellen des
-- Fernmeldenetzes (Abschnitte, Einheiten, Fahrzeuge, Sprechgruppen, Führungsstelle, Stellen des
-- Kommunikationsplans, Skizze, Mitglieder) als ein JSON-Dokument ein, wie der Lage-Snapshot
-- (`lage_snapshot`). Eine Fassung ändert sich nie: es gibt keinen Schreibweg außer dem Anlegen; sie
-- geht nur mit ihrem Einsatz (CASCADE). Einzige Ausnahme ist die Schwärzung des Einsatzes, die
-- `daten` und `aenderungen` leert (`'{}'`, `'[]'`); Nummer, gültig ab, Pläne und Ausschnitt bleiben.
--
-- `nummer` zählt je Einsatz über alle Ausschnitte. `ausschnitt` ist leer (Gesamt) oder `ab-<id>`
-- mit der Kennung des Abschnitts IM DOKUMENT; am Spiegel wird sie nicht umgeschrieben, weil das
-- Dokument seine Kennungen auch nicht umschreibt. `ausschnitt_name` hält die Bezeichnung zum
-- Zeitpunkt des Ausgebens für Liste und ETB fest.
--
-- Abgesichert von db::tests::migration_0469_fernmelde_fassung.
CREATE TABLE fernmelde_fassung (
    id                 INTEGER PRIMARY KEY,
    einsatz_id         INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    nummer             INTEGER NOT NULL CHECK (nummer >= 1),
    gueltig_ab         TEXT    NOT NULL,
    plan_kommunikation INTEGER NOT NULL CHECK (plan_kommunikation IN (0, 1)),
    plan_funk          INTEGER NOT NULL CHECK (plan_funk IN (0, 1)),
    plan_skizze        INTEGER NOT NULL CHECK (plan_skizze IN (0, 1)),
    ausschnitt         TEXT    CHECK (ausschnitt IS NULL OR ausschnitt GLOB 'ab-[0-9]*'),
    ausschnitt_name    TEXT,
    seit_nummer        INTEGER CHECK (seit_nummer IS NULL OR seit_nummer >= 1),
    aenderungen        TEXT    NOT NULL DEFAULT '[]',
    luecken            INTEGER NOT NULL CHECK (luecken >= 0),
    stand_at           TEXT    NOT NULL,
    schema_version     INTEGER NOT NULL,
    daten              TEXT    NOT NULL,
    erstellt_von       INTEGER NOT NULL REFERENCES benutzer(id),
    erstellt_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    CHECK (plan_kommunikation + plan_funk + plan_skizze >= 1),
    CHECK ((ausschnitt IS NULL) = (ausschnitt_name IS NULL))
);
CREATE UNIQUE INDEX idx_fernmelde_fassung_nummer ON fernmelde_fassung(einsatz_id, nummer);

-- Spiegel (ADR-0018, `src/AGENTS.md`, „Spiegel und Anträge“): Log- und Schutz-Trigger, erzeugt mit
-- `spiegel::art::trigger_sql`. Kein Grundstock: die Tabelle ist neu und leer.
-- fernmelde_fassung
CREATE TRIGGER fernmelde_fassung_spiegellog_i AFTER INSERT ON fernmelde_fassung WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT NEW.einsatz_id, 'fernmelde_fassung', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = NEW.einsatz_id AND art = 'fernmelde_fassung' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = NEW.einsatz_id AND art = 'fernmelde_fassung' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'fernmelde_fassung' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = NEW.einsatz_id AND art = 'fernmelde_fassung' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'fernmelde_fassung' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'fernmelde_fassung', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER fernmelde_fassung_spiegellog_u AFTER UPDATE ON fernmelde_fassung BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'fernmelde_fassung' AND ((einsatz_id = OLD.einsatz_id AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = NEW.einsatz_id AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'fernmelde_fassung', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'fernmelde_fassung', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER fernmelde_fassung_spiegellog_d AFTER DELETE ON fernmelde_fassung BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'fernmelde_fassung' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'fernmelde_fassung', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER fernmelde_fassung_spiegelschutz_i BEFORE INSERT ON fernmelde_fassung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER fernmelde_fassung_spiegelschutz_u BEFORE UPDATE ON fernmelde_fassung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER fernmelde_fassung_spiegelschutz_d BEFORE DELETE ON fernmelde_fassung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
