-- LLH-2282: Eigene Einsatzrollen der Organisation und Rechte an der Mitgliedschaft.
--
-- Entwurf: docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md
-- (Abschnitte 3, 4, 7 und 11).
--
-- 1. `einsatzrolle`: Rollen der Organisation mit ihrer Rechtemenge (JSON-Array der Wire-Schlüssel
--    aus `einsatz::recht`). Mitgelieferte Rollen stehen nicht hier, sondern im Code.
-- 2. `einsatz_mitgliedschaft` bekommt den Abzug der Rolle: `rolle_id` (NULL = mitgelieferte Rolle
--    nach `einsatz_rolle`; bewusst kein Fremdschlüssel, am Spiegel gibt es die Rolle nicht),
--    `rolle_name` und `rechte` (NULL = Menge der mitgelieferten Rolle aus dem Code).
--    `einsatz_rolle` bleibt Pflicht und trägt die Grundstufe. Der Tabellen-CHECK „Funktion nur in
--    der Führung“ aus 0363 entfällt, weil eine eigene Rolle mit `incident:leadership` unter der
--    Grundstufe Führungspersonal liegen kann; die Regel prüft der Code.
--
-- Neubau wie 0363: einsatz_mitgliedschaft ist ein Blatt (keine Tabelle verweist darauf), also ohne
-- `-- no-transaction`, in der Transaktion der Migration. Bestehende Zeilen bleiben mitgeliefert
-- (die neuen Spalten NULL). Index und die sechs Spiegel-Trigger fallen mit dem DROP und werden
-- wortgleich aus 0363 neu angelegt (der Spiegellog nennt keine Spalten außer dem Schlüssel). Der
-- Neubau schreibt nichts ins Änderungsprotokoll (die Trigger hängen an der alten Tabelle).
-- Abgesichert von db::tests::migration_0437_*.

CREATE TABLE einsatzrolle (
    id            INTEGER PRIMARY KEY,
    org_id        INTEGER NOT NULL REFERENCES organisation(id),
    name          TEXT NOT NULL,
    beschreibung  TEXT,
    -- JSON-Array der Rechte-Schlüssel (`module:<modul>:record|write`, `incident:<recht>`).
    rechte        TEXT NOT NULL
                  CHECK (json_valid(rechte) AND json_type(rechte) = 'array'),
    -- Stand des Rechtekatalogs (`einsatz::recht::KATALOG_STAND`) beim letzten Speichern.
    katalog_stand INTEGER NOT NULL,
    angelegt_at   TEXT NOT NULL DEFAULT (datetime('now')),
    angelegt_von  INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    geaendert_at  TEXT NOT NULL DEFAULT (datetime('now')),
    geaendert_von INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    UNIQUE (org_id, name)
);

CREATE TABLE einsatz_mitgliedschaft_neu (
    einsatz_id        INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    benutzer_id       INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    einsatz_rolle     TEXT NOT NULL
                      CHECK (einsatz_rolle IN ('einsatzleitung', 'fuehrungspersonal', 'mitarbeit',
                                               'beobachter')),
    zugewiesen_at     TEXT NOT NULL DEFAULT (datetime('now')),
    fuehrungsstelle   TEXT,
    fuehrungsfunktion TEXT
                      CHECK (fuehrungsfunktion IN ('el','s1','s2','s3','s4','s5','s6','s7',
                                                   'fuehrungshilfspersonal','fachberater')),
    rolle_id          INTEGER,
    rolle_name        TEXT,
    rechte            TEXT
                      CHECK (rechte IS NULL OR (json_valid(rechte) AND json_type(rechte) = 'array')),
    PRIMARY KEY (einsatz_id, benutzer_id)
);

INSERT INTO einsatz_mitgliedschaft_neu
    (einsatz_id, benutzer_id, einsatz_rolle, zugewiesen_at, fuehrungsstelle, fuehrungsfunktion)
    SELECT einsatz_id, benutzer_id, einsatz_rolle, zugewiesen_at, fuehrungsstelle, fuehrungsfunktion
    FROM einsatz_mitgliedschaft;

DROP TABLE einsatz_mitgliedschaft;

ALTER TABLE einsatz_mitgliedschaft_neu RENAME TO einsatz_mitgliedschaft;

CREATE INDEX idx_mitgliedschaft_benutzer ON einsatz_mitgliedschaft(benutzer_id);

CREATE TRIGGER einsatz_mitgliedschaft_spiegellog_i AFTER INSERT ON einsatz_mitgliedschaft WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_mitgliedschaft' AND schluessel = json_array(NEW.einsatz_id, NEW.benutzer_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'einsatz_mitgliedschaft', json_array(NEW.einsatz_id, NEW.benutzer_id));
END;
CREATE TRIGGER einsatz_mitgliedschaft_spiegellog_u AFTER UPDATE ON einsatz_mitgliedschaft BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'einsatz_mitgliedschaft' AND ((einsatz_id = OLD.einsatz_id AND schluessel = json_array(OLD.einsatz_id, OLD.benutzer_id)) OR (einsatz_id = NEW.einsatz_id AND schluessel = json_array(NEW.einsatz_id, NEW.benutzer_id)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'einsatz_mitgliedschaft', json_array(OLD.einsatz_id, OLD.benutzer_id) WHERE (json_array(OLD.einsatz_id, OLD.benutzer_id) IS NOT json_array(NEW.einsatz_id, NEW.benutzer_id) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'einsatz_mitgliedschaft', json_array(NEW.einsatz_id, NEW.benutzer_id) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER einsatz_mitgliedschaft_spiegellog_d AFTER DELETE ON einsatz_mitgliedschaft BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'einsatz_mitgliedschaft' AND schluessel = json_array(OLD.einsatz_id, OLD.benutzer_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'einsatz_mitgliedschaft', json_array(OLD.einsatz_id, OLD.benutzer_id) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER einsatz_mitgliedschaft_spiegelschutz_i BEFORE INSERT ON einsatz_mitgliedschaft WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER einsatz_mitgliedschaft_spiegelschutz_u BEFORE UPDATE ON einsatz_mitgliedschaft WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER einsatz_mitgliedschaft_spiegelschutz_d BEFORE DELETE ON einsatz_mitgliedschaft WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
