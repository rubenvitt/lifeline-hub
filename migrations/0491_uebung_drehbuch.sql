-- Drehbuch, Trainingsmodus 2/11 (Zunder LLH-2716, Entwurf
-- `docs/superpowers/specs/2026-12-28-ddnwvlyz-uebung-drehbuch-design.md`, ADR-0205).
--
-- 1. `uebung_drehbuch`: Drehbücher der Organisation, je eines ein JSON-Dokument im Dateiformat
--    `lifeline-hub/drehbuch` (kanonisch, geprüft in Rust: `uebung::drehbuch::format`). Die
--    Bezeichnung ist der Titel des Dokuments, je Org eindeutig (Groß/klein egal) und natürlicher
--    Schlüssel der Verteilung an gekoppelte Instanzen. Verteilte Stammdatenart `uebung_drehbuch`
--    mit Log- und Schutz-Triggern wie `migrations/0312`.
-- 2. `uebung.drehbuch`: Abschrift des Drehbuchs in der Übung (NULL = Übung ohne Drehbuch). Ein
--    späteres Bearbeiten in den Stammdaten ändert die Übung nicht.
-- 3. `uebung_rolle`: Zuordnung der Rollen zu den Stellen des Einsatzes (UHS, Einheit; Leitstelle
--    ohne Stelle). Entfällt die Stelle, bleibt die Rolle ohne Stelle stehen.
-- 4. `uebung_einlage`: die Einlagen der Abschrift als Zeilen, damit Regie (Teil 3) und Auswertung
--    (Teil 10) Zustand und Ereignisse daranhängen.
-- 5. `demo_herkunft.tabelle` kennt `uebung_drehbuch` (Beispiel-Drehbücher der Übungslagen).
--
-- Abgesichert von db::tests::migration_0491_uebung_drehbuch.
CREATE TABLE uebung_drehbuch (
    id           INTEGER PRIMARY KEY,
    org_id       INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    bezeichnung  TEXT    NOT NULL COLLATE NOCASE,
    inhalt       TEXT    NOT NULL CHECK (json_valid(inhalt)),
    angelegt_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (org_id, bezeichnung)
);

-- uebung_drehbuch (uebung_drehbuch): Log- und Schutz-Trigger wie migrations/0312 (Stammdaten-Verteilung, LLH-1493).
CREATE TRIGGER uebung_drehbuch_log_i AFTER INSERT ON uebung_drehbuch
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = NEW.org_id AND art = 'uebung_drehbuch' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (NEW.org_id, 'uebung_drehbuch', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER uebung_drehbuch_log_u AFTER UPDATE ON uebung_drehbuch
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = OLD.org_id AND art = 'uebung_drehbuch' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (OLD.org_id, 'uebung_drehbuch', CAST(OLD.id AS TEXT));
    DELETE FROM stammdaten_aenderung WHERE org_id = NEW.org_id AND art = 'uebung_drehbuch' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (NEW.org_id, 'uebung_drehbuch', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER uebung_drehbuch_log_d AFTER DELETE ON uebung_drehbuch
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = OLD.org_id AND art = 'uebung_drehbuch' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (OLD.org_id, 'uebung_drehbuch', CAST(OLD.id AS TEXT));
END;
CREATE TRIGGER uebung_drehbuch_schutz_u BEFORE UPDATE ON uebung_drehbuch
WHEN EXISTS (SELECT 1 FROM stammdaten_herkunft h WHERE h.art = 'uebung_drehbuch' AND h.org_id = OLD.org_id AND h.lokaler_schluessel = CAST(OLD.id AS TEXT))
    AND NOT EXISTS (SELECT 1 FROM stammdaten_uebernahme)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;

CREATE TRIGGER uebung_drehbuch_schutz_d BEFORE DELETE ON uebung_drehbuch
WHEN EXISTS (SELECT 1 FROM stammdaten_herkunft h WHERE h.art = 'uebung_drehbuch' AND h.org_id = OLD.org_id AND h.lokaler_schluessel = CAST(OLD.id AS TEXT))
    AND NOT EXISTS (SELECT 1 FROM stammdaten_uebernahme)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;

ALTER TABLE uebung ADD COLUMN drehbuch TEXT CHECK (drehbuch IS NULL OR json_valid(drehbuch));

CREATE TABLE uebung_rolle (
    id         INTEGER PRIMARY KEY,
    uebung_id  INTEGER NOT NULL REFERENCES uebung(id) ON DELETE CASCADE,
    nr         INTEGER NOT NULL CHECK (nr >= 1),
    rolle      TEXT    NOT NULL,
    art        TEXT    NOT NULL CHECK (art IN ('uhs', 'einheit', 'leitstelle')),
    uhs_id     INTEGER REFERENCES uhs(id) ON DELETE SET NULL,
    einheit_id INTEGER REFERENCES einsatz_einheit(id) ON DELETE SET NULL,
    CHECK (uhs_id IS NULL OR art = 'uhs'),
    CHECK (einheit_id IS NULL OR art = 'einheit'),
    UNIQUE (uebung_id, nr),
    UNIQUE (uebung_id, rolle)
);
CREATE UNIQUE INDEX uebung_rolle_uhs ON uebung_rolle (uebung_id, uhs_id) WHERE uhs_id IS NOT NULL;
CREATE UNIQUE INDEX uebung_rolle_einheit ON uebung_rolle (uebung_id, einheit_id) WHERE einheit_id IS NOT NULL;
CREATE INDEX uebung_rolle_uhs_fk ON uebung_rolle (uhs_id);
CREATE INDEX uebung_rolle_einheit_fk ON uebung_rolle (einheit_id);

CREATE TABLE uebung_einlage (
    id             INTEGER PRIMARY KEY,
    uebung_id      INTEGER NOT NULL REFERENCES uebung(id) ON DELETE CASCADE,
    nr             INTEGER NOT NULL CHECK (nr >= 1),
    zeit_ms        INTEGER NOT NULL CHECK (zeit_ms >= 0),
    weg            TEXT    NOT NULL CHECK (weg IN ('funk', 'telefon', 'melder', 'fax', 'digital')),
    absender_rolle TEXT,
    absender_name  TEXT,
    empfaenger     TEXT,
    wortlaut       TEXT    NOT NULL,
    -- JSON-Liste der erwarteten Reaktionen (`uebung::drehbuch::format::Reaktion`).
    erwartet       TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(erwartet)),
    erwartet_notiz TEXT,
    notiz          TEXT,
    CHECK ((absender_rolle IS NULL) <> (absender_name IS NULL)),
    UNIQUE (uebung_id, nr)
);

-- Blatt-Umbau wie 0463: `demo_herkunft` ist Blatt, das DROP löst keine Kaskade aus.
CREATE TABLE demo_herkunft_neu (
    import_id    INTEGER NOT NULL REFERENCES demo_import(id) ON DELETE CASCADE,
    tabelle      TEXT    NOT NULL CHECK (tabelle IN ('fahrzeug', 'personal', 'material', 'einheit_vorlage', 'schichtmodell', 'planung', 'konto', 'qualifikation', 'fahrzeug_status', 'zeichen_begriff', 'uebung_drehbuch')),
    datensatz_id INTEGER NOT NULL,
    PRIMARY KEY (tabelle, datensatz_id)
);

INSERT INTO demo_herkunft_neu (import_id, tabelle, datensatz_id)
    SELECT import_id, tabelle, datensatz_id FROM demo_herkunft;

DROP TABLE demo_herkunft;

ALTER TABLE demo_herkunft_neu RENAME TO demo_herkunft;

-- Spiegel (ADR-0018): Log- und Schutz-Trigger, erzeugt mit `spiegel::art::trigger_sql`.
-- uebung_rolle
CREATE TRIGGER uebung_rolle_spiegellog_i AFTER INSERT ON uebung_rolle WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id)) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id), 'uebung_rolle', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_rolle' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_rolle' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_rolle' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_rolle' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_rolle' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES ((SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id), 'uebung_rolle', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER uebung_rolle_spiegellog_u AFTER UPDATE ON uebung_rolle BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'uebung_rolle' AND ((einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id) AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), 'uebung_rolle', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id) IS NOT (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id)) AND EXISTS (SELECT 1 FROM einsatz WHERE id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id), 'uebung_rolle', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id));
END;
CREATE TRIGGER uebung_rolle_spiegellog_d AFTER DELETE ON uebung_rolle BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = COALESCE((SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), (SELECT einsatz_id FROM einsatz_aenderung WHERE art = 'uebung' AND schluessel = CAST(OLD.uebung_id AS TEXT) ORDER BY stand DESC LIMIT 1)) AND art = 'uebung_rolle' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT COALESCE((SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), (SELECT einsatz_id FROM einsatz_aenderung WHERE art = 'uebung' AND schluessel = CAST(OLD.uebung_id AS TEXT) ORDER BY stand DESC LIMIT 1)), 'uebung_rolle', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = COALESCE((SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), (SELECT einsatz_id FROM einsatz_aenderung WHERE art = 'uebung' AND schluessel = CAST(OLD.uebung_id AS TEXT) ORDER BY stand DESC LIMIT 1)));
END;
CREATE TRIGGER uebung_rolle_spiegelschutz_i BEFORE INSERT ON uebung_rolle WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebung_rolle_spiegelschutz_u BEFORE UPDATE ON uebung_rolle WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id)) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id))) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebung_rolle_spiegelschutz_d BEFORE DELETE ON uebung_rolle WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
-- uebung_einlage
CREATE TRIGGER uebung_einlage_spiegellog_i AFTER INSERT ON uebung_einlage WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id)) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id), 'uebung_einlage', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_einlage' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_einlage' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_einlage' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_einlage' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND art = 'uebung_einlage' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES ((SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id), 'uebung_einlage', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER uebung_einlage_spiegellog_u AFTER UPDATE ON uebung_einlage BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'uebung_einlage' AND ((einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id) AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id) AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), 'uebung_einlage', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id) IS NOT (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id)) AND EXISTS (SELECT 1 FROM einsatz WHERE id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id), 'uebung_einlage', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id));
END;
CREATE TRIGGER uebung_einlage_spiegellog_d AFTER DELETE ON uebung_einlage BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = COALESCE((SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), (SELECT einsatz_id FROM einsatz_aenderung WHERE art = 'uebung' AND schluessel = CAST(OLD.uebung_id AS TEXT) ORDER BY stand DESC LIMIT 1)) AND art = 'uebung_einlage' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT COALESCE((SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), (SELECT einsatz_id FROM einsatz_aenderung WHERE art = 'uebung' AND schluessel = CAST(OLD.uebung_id AS TEXT) ORDER BY stand DESC LIMIT 1)), 'uebung_einlage', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = COALESCE((SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id), (SELECT einsatz_id FROM einsatz_aenderung WHERE art = 'uebung' AND schluessel = CAST(OLD.uebung_id AS TEXT) ORDER BY stand DESC LIMIT 1)));
END;
CREATE TRIGGER uebung_einlage_spiegelschutz_i BEFORE INSERT ON uebung_einlage WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebung_einlage_spiegelschutz_u BEFORE UPDATE ON uebung_einlage WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id)) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = NEW.uebung_id))) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebung_einlage_spiegelschutz_d BEFORE DELETE ON uebung_einlage WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = (SELECT einsatz_id FROM uebung WHERE id = OLD.uebung_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
