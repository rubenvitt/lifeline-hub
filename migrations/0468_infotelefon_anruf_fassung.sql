-- LLH-2311: Ein aufgenommener Anruf am Informationstelefon lässt sich nachträglich bearbeiten
-- (Anliegen, Notiz, Name, Rückrufnummer, Uhrzeit). Das Anrufprotokoll ist selbst der Nachweis
-- (kein ETB-Eintrag), darum überschreibt eine Änderung nicht still: die bisherige Fassung kommt
-- nach `infotelefon_anruf_fassung`, mit Person und Zeitpunkt der Ablösung.
--
-- `fassung` zählt die Fassungen des Anrufs ab 1; wer speichert, nennt die Fassung, auf der er
-- gearbeitet hat (409 sonst). `bearbeitet_at`/`bearbeitet_von_id` nennen die letzte Änderung.
ALTER TABLE infotelefon_anruf ADD COLUMN fassung INTEGER NOT NULL DEFAULT 1 CHECK (fassung >= 1);
ALTER TABLE infotelefon_anruf ADD COLUMN bearbeitet_at TEXT;
ALTER TABLE infotelefon_anruf ADD COLUMN bearbeitet_von_id INTEGER REFERENCES benutzer(id);

-- Eine abgelöste Fassung: die Werte, wie sie bis `ersetzt_at` galten. Wer sie geschrieben hat,
-- steht an der Fassung davor (`ersetzt_von_id`) bzw. für Fassung 1 am Anruf (`angelegt_von_id`).
-- Personenbezogen wie der Anruf (Notiz, Name, Rückrufnummer): geschwärzt mit dem Einsatz und mit
-- dem Löschersuchen der anrufenden Person. Gespiegelt in der Kategorie Kommunikation wie der Anruf.
CREATE TABLE infotelefon_anruf_fassung (
    id              INTEGER PRIMARY KEY,
    einsatz_id      INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    anruf_id        INTEGER NOT NULL REFERENCES infotelefon_anruf(id) ON DELETE CASCADE,
    fassung         INTEGER NOT NULL CHECK (fassung >= 1),
    anliegen        TEXT NOT NULL
                    CHECK (anliegen IN ('vermisstensuche','auskunft_lage','hinweis',
                                        'hilfeangebot','beschwerde','presse','sonstiges')),
    notiz           TEXT,
    anrufer_name    TEXT,
    rueckruf        TEXT,
    eingang_at      TEXT NOT NULL,
    ersetzt_at      TEXT NOT NULL,
    ersetzt_von_id  INTEGER NOT NULL REFERENCES benutzer(id)
);
CREATE UNIQUE INDEX idx_infotelefon_anruf_fassung_anruf
    ON infotelefon_anruf_fassung(anruf_id, fassung);
CREATE INDEX idx_infotelefon_anruf_fassung_einsatz ON infotelefon_anruf_fassung(einsatz_id);

-- Spiegel (ADR-0018, `src/AGENTS.md`, „Spiegel und Anträge“): Log- und Schutz-Trigger, erzeugt mit
-- `spiegel::art::trigger_sql`. Kein Grundstock: die Tabelle ist neu und leer.
CREATE TRIGGER infotelefon_anruf_fassung_spiegellog_i AFTER INSERT ON infotelefon_anruf_fassung WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT NEW.einsatz_id, 'infotelefon_anruf_fassung', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = NEW.einsatz_id AND art = 'infotelefon_anruf_fassung' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = NEW.einsatz_id AND art = 'infotelefon_anruf_fassung' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'infotelefon_anruf_fassung' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = NEW.einsatz_id AND art = 'infotelefon_anruf_fassung' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'infotelefon_anruf_fassung' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'infotelefon_anruf_fassung', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER infotelefon_anruf_fassung_spiegellog_u AFTER UPDATE ON infotelefon_anruf_fassung BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'infotelefon_anruf_fassung' AND ((einsatz_id = OLD.einsatz_id AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = NEW.einsatz_id AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'infotelefon_anruf_fassung', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'infotelefon_anruf_fassung', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER infotelefon_anruf_fassung_spiegellog_d AFTER DELETE ON infotelefon_anruf_fassung BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'infotelefon_anruf_fassung' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'infotelefon_anruf_fassung', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER infotelefon_anruf_fassung_spiegelschutz_i BEFORE INSERT ON infotelefon_anruf_fassung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER infotelefon_anruf_fassung_spiegelschutz_u BEFORE UPDATE ON infotelefon_anruf_fassung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER infotelefon_anruf_fassung_spiegelschutz_d BEFORE DELETE ON infotelefon_anruf_fassung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
