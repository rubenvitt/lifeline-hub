-- LLH-2292: Dokumenten-Eingang vor der Dokumentenablage (ADR-0173).
-- Entwurf: docs/superpowers/specs/2026-12-07-m672hah8-dokumenten-eingang-design.md.
--
-- `dokument_eingang`: was die Mitarbeit oder ein Externer über den QR-Code ablegt. Kein Dokument:
-- es steht nicht in der Dokumentliste, nicht in der Einsatzakte und nicht im Modulzähler, bis die
-- Führung es übernimmt. Die Übernahme zieht den Link der Datei um (`anhang_id` wird NULL,
-- `dokument_id` zeigt auf das neue `einsatz_dokument` auf demselben `anhang`): eine Datei hat immer
-- genau einen Modul-Linker (`anhang::repo::MODUL_LINKER`). Verworfen ist weich, die Datei bleibt
-- bis zur Schwärzung. Gespiegelt in der Kategorie Anhänge.
--
-- `herkunft` 'mitarbeit' | 'extern'; bei 'extern' Name und Stelle des Absenders Pflicht und die
-- Anzeige, über deren Code die Datei kam (ohne Fremdschlüssel: die Anzeige wird nicht gespiegelt).
CREATE TABLE dokument_eingang (
    id                      INTEGER PRIMARY KEY,
    einsatz_id              INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    anhang_id               INTEGER UNIQUE REFERENCES anhang(id) ON DELETE CASCADE,
    herkunft                TEXT    NOT NULL CHECK (herkunft IN ('mitarbeit', 'extern')),
    abgelegt_von_id         INTEGER NOT NULL REFERENCES benutzer(id),
    absender_name           TEXT,
    absender_stelle         TEXT,
    eingang_anzeige_id      INTEGER,
    hinweis                 TEXT,
    eingegangen_at          TEXT    NOT NULL DEFAULT (datetime('now')),
    etb_eintrag_id          INTEGER NOT NULL REFERENCES etb_eintrag(id),
    status                  TEXT    NOT NULL DEFAULT 'offen'
        CHECK (status IN ('offen', 'uebernommen', 'verworfen')),
    erledigt_at             TEXT,
    erledigt_von_id         INTEGER REFERENCES benutzer(id),
    dokument_id             INTEGER REFERENCES einsatz_dokument(id) ON DELETE SET NULL,
    erledigt_etb_eintrag_id INTEGER REFERENCES etb_eintrag(id),
    CHECK ((herkunft = 'extern') = (absender_name IS NOT NULL AND absender_stelle IS NOT NULL)),
    CHECK (status <> 'offen' OR anhang_id IS NOT NULL)
);
CREATE INDEX idx_dokument_eingang_einsatz ON dokument_eingang(einsatz_id, status);

-- QR-Anzeige für Externe: jede geöffnete Anzeige eine Zeile. Gilt nur an dieser Instanz und wird
-- nicht gespiegelt (wie `lagebild_freigabe`). `gesperrt` = beendet mit sofortigem Ende der Codes.
CREATE TABLE dokument_eingang_anzeige (
    id               INTEGER PRIMARY KEY,
    einsatz_id       INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    geoeffnet_von_id INTEGER NOT NULL REFERENCES benutzer(id),
    geoeffnet_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    etb_eintrag_id   INTEGER NOT NULL REFERENCES etb_eintrag(id),
    beendet_at       TEXT,
    beendet_von_id   INTEGER REFERENCES benutzer(id),
    gesperrt         INTEGER NOT NULL DEFAULT 0 CHECK (gesperrt IN (0, 1))
);
CREATE INDEX idx_dokument_eingang_anzeige_einsatz ON dokument_eingang_anzeige(einsatz_id);

-- Die Codes einer Anzeige: nur der SHA-256, je Code ein Ablauf (15 Minuten ab Erzeugung) und ein
-- Zähler der angenommenen Dateien.
CREATE TABLE dokument_eingang_code (
    id          INTEGER PRIMARY KEY,
    anzeige_id  INTEGER NOT NULL REFERENCES dokument_eingang_anzeige(id) ON DELETE CASCADE,
    hash        TEXT    NOT NULL UNIQUE,
    erzeugt_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    gueltig_bis TEXT    NOT NULL,
    uploads     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_dokument_eingang_code_anzeige ON dokument_eingang_code(anzeige_id);

-- Spiegel (ADR-0018, `src/AGENTS.md`, „Spiegel und Anträge“): Log- und Schutz-Trigger, erzeugt mit
-- `spiegel::art::trigger_sql`. Kein Grundstock: die Tabelle ist neu und leer.
-- dokument_eingang
CREATE TRIGGER dokument_eingang_spiegellog_i AFTER INSERT ON dokument_eingang WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT NEW.einsatz_id, 'dokument_eingang', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = NEW.einsatz_id AND art = 'dokument_eingang' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = NEW.einsatz_id AND art = 'dokument_eingang' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'dokument_eingang' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = NEW.einsatz_id AND art = 'dokument_eingang' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'dokument_eingang' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'dokument_eingang', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER dokument_eingang_spiegellog_u AFTER UPDATE ON dokument_eingang BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'dokument_eingang' AND ((einsatz_id = OLD.einsatz_id AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = NEW.einsatz_id AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'dokument_eingang', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'dokument_eingang', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER dokument_eingang_spiegellog_d AFTER DELETE ON dokument_eingang BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'dokument_eingang' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'dokument_eingang', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER dokument_eingang_spiegelschutz_i BEFORE INSERT ON dokument_eingang WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER dokument_eingang_spiegelschutz_u BEFORE UPDATE ON dokument_eingang WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER dokument_eingang_spiegelschutz_d BEFORE DELETE ON dokument_eingang WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
