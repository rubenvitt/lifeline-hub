-- LLH-2579: eigene Begriffe der Organisation im Wortkatalog der taktischen Zeichen (Entwurf am
-- Zunder-Ticket, freigegeben 12.12.2026; Grundlage LLH-2304
-- docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md). Gleiche Form wie der
-- feste Katalog im Client (frontend/src/zeichen/wortkatalog.ts): Kürzel, Name, Suchwörter,
-- Kurzbeschreibung und die Zeichenbeschreibung als kanonische Serialisierung von @einsatzzeichen.
-- Kein Verweis von außen: ein gesetztes Zeichen speichert seine Spec, nicht den Begriff; Löschen ist
-- deshalb echtes Löschen. Das Kürzel ist je Org eindeutig, Groß/klein egal (auch der natürliche
-- Schlüssel der Verteilung an gekoppelte Instanzen).
CREATE TABLE zeichen_begriff (
    id            INTEGER PRIMARY KEY,
    org_id        INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    kuerzel       TEXT    NOT NULL COLLATE NOCASE,
    name          TEXT    NOT NULL,
    -- JSON-Liste von Texten, höchstens zehn (zeichen_begriff::SUCHWOERTER_MAX).
    suchwoerter   TEXT    NOT NULL DEFAULT '[]',
    beschreibung  TEXT,
    zeichen_spec  TEXT    NOT NULL,
    erstellt_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (org_id, kuerzel)
);

-- zeichen_begriff (zeichen_begriff): Log- und Schutz-Trigger wie migrations/0312 (Stammdaten-Verteilung, LLH-1493).
CREATE TRIGGER zeichen_begriff_log_i AFTER INSERT ON zeichen_begriff
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = NEW.org_id AND art = 'zeichen_begriff' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (NEW.org_id, 'zeichen_begriff', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER zeichen_begriff_log_u AFTER UPDATE ON zeichen_begriff
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = OLD.org_id AND art = 'zeichen_begriff' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (OLD.org_id, 'zeichen_begriff', CAST(OLD.id AS TEXT));
    DELETE FROM stammdaten_aenderung WHERE org_id = NEW.org_id AND art = 'zeichen_begriff' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (NEW.org_id, 'zeichen_begriff', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER zeichen_begriff_log_d AFTER DELETE ON zeichen_begriff
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = OLD.org_id AND art = 'zeichen_begriff' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (OLD.org_id, 'zeichen_begriff', CAST(OLD.id AS TEXT));
END;
CREATE TRIGGER zeichen_begriff_schutz_u BEFORE UPDATE ON zeichen_begriff
WHEN EXISTS (SELECT 1 FROM stammdaten_herkunft h WHERE h.art = 'zeichen_begriff' AND h.org_id = OLD.org_id AND h.lokaler_schluessel = CAST(OLD.id AS TEXT))
    AND NOT EXISTS (SELECT 1 FROM stammdaten_uebernahme)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;

CREATE TRIGGER zeichen_begriff_schutz_d BEFORE DELETE ON zeichen_begriff
WHEN EXISTS (SELECT 1 FROM stammdaten_herkunft h WHERE h.art = 'zeichen_begriff' AND h.org_id = OLD.org_id AND h.lokaler_schluessel = CAST(OLD.id AS TEXT))
    AND NOT EXISTS (SELECT 1 FROM stammdaten_uebernahme)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;
