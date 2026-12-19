-- LLH-2509: Verlauf der amtlichen Wetterwarnungen je Einsatz. Die Wetter-Route hält jede Warnung
-- fest, die ein Gerät des laufenden Einsatzes gesehen hat, damit sie nach ihrem Ende oder ihrer
-- Aufhebung unter „Abgelaufen“ stehen bleibt (Entwurf
-- `docs/superpowers/specs/2026-12-19-wti025a7-wetterwarnungen-verlauf-design.md`).
--
-- `kennung` ist die CAP-Kennung der Fassung (`alert_id` von Bright Sky), ohne sie ein
-- Inhaltsschlüssel. `gesehen_at` ist der Abrufzeitpunkt des Stands, in dem die Warnung zuerst
-- stand; `aufgehoben_at` der Zeitpunkt des ersten jüngeren Stands ohne sie, solange ihr Ende noch
-- nicht erreicht war (NULL, wenn sie wieder auftaucht). `warnzelle` ist der Name der Gemeinde der
-- Quelle zum Zeitpunkt des Sehens. Keine Personendaten; die Zeilen gehen mit dem Einsatz.
--
-- Abgesichert von db::tests::migration_0476_einsatz_wetterwarnung.
CREATE TABLE einsatz_wetterwarnung (
    id                  INTEGER PRIMARY KEY,
    einsatz_id          INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    kennung             TEXT    NOT NULL CHECK (length(kennung) BETWEEN 1 AND 300),
    stufe               TEXT    NOT NULL CHECK (stufe IN ('gering', 'maessig', 'schwer', 'extrem')),
    ereignis            TEXT    NOT NULL,
    ueberschrift        TEXT    NOT NULL,
    beschreibung        TEXT,
    handlungsempfehlung TEXT,
    beginn_at           TEXT,
    ende_at             TEXT,
    ausgegeben_at       TEXT,
    warnzelle           TEXT,
    gesehen_at          TEXT    NOT NULL,
    aufgehoben_at       TEXT,
    UNIQUE (einsatz_id, kennung)
);

-- Spiegel (ADR-0018, `src/AGENTS.md`, „Spiegel und Anträge“): Log- und Schutz-Trigger, erzeugt mit
-- `spiegel::art::trigger_sql`. Kein Grundstock: die Tabelle ist neu und leer.
-- einsatz_wetterwarnung
CREATE TRIGGER einsatz_wetterwarnung_spiegellog_i AFTER INSERT ON einsatz_wetterwarnung WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT NEW.einsatz_id, 'einsatz_wetterwarnung', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_wetterwarnung' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_wetterwarnung' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_wetterwarnung' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = NEW.einsatz_id AND art = 'einsatz_wetterwarnung' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'einsatz_wetterwarnung' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'einsatz_wetterwarnung', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER einsatz_wetterwarnung_spiegellog_u AFTER UPDATE ON einsatz_wetterwarnung BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'einsatz_wetterwarnung' AND ((einsatz_id = OLD.einsatz_id AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = NEW.einsatz_id AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'einsatz_wetterwarnung', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'einsatz_wetterwarnung', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER einsatz_wetterwarnung_spiegellog_d AFTER DELETE ON einsatz_wetterwarnung BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'einsatz_wetterwarnung' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'einsatz_wetterwarnung', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER einsatz_wetterwarnung_spiegelschutz_i BEFORE INSERT ON einsatz_wetterwarnung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER einsatz_wetterwarnung_spiegelschutz_u BEFORE UPDATE ON einsatz_wetterwarnung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER einsatz_wetterwarnung_spiegelschutz_d BEFORE DELETE ON einsatz_wetterwarnung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
