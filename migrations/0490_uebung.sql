-- Übung und Übungsuhr, Trainingsmodus 1/11 (Zunder LLH-2715, Entwurf
-- `docs/superpowers/specs/2026-12-28-eon02as2-uebung-uebungsuhr-design.md`, ADR-0205).
--
-- 1. `uebung`: eine Übung hängt an genau einem Einsatz (der Art Übung, geprüft in Rust:
--    `uebung::pruefe_uebungseinsatz`). Die Uhr ist Stand plus Startzeitpunkt: `uebungszeit_ms`
--    ist die Übungszeit beim letzten Wechsel, `laeuft_seit` der Serverzeitpunkt, seit dem sie
--    läuft (nur bei `laeuft`). Übungszeit = uebungszeit_ms + (jetzt - laeuft_seit); kein Takt,
--    daher übersteht sie jeden Neustart. Höchstens eine nicht beendete Übung je Einsatz;
--    `beendet` ist endgültig, danach darf eine neue vorbereitet werden. Keine Personendaten
--    außer dem Verweis auf das anlegende Konto; die Zeilen gehen mit dem Einsatz.
-- 2. `org_einstellungen.trainingsmodus`: Org-Schalter, Vorgabe an. Vom Hub verteilt wie
--    `vorsichtung_verfahren` (0469).
--
-- Abgesichert von db::tests::migration_0490_uebung.
CREATE TABLE uebung (
    id             INTEGER PRIMARY KEY,
    einsatz_id     INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    zustand        TEXT    NOT NULL DEFAULT 'vorbereitet'
                           CHECK (zustand IN ('vorbereitet', 'laeuft', 'pausiert', 'beendet')),
    uebungszeit_ms INTEGER NOT NULL DEFAULT 0 CHECK (uebungszeit_ms >= 0),
    laeuft_seit    TEXT,
    gestartet_at   TEXT,
    beendet_at     TEXT,
    beendet_grund  TEXT    CHECK (beendet_grund IN ('manuell', 'einsatzart', 'einsatz_abgeschlossen')),
    angelegt_von   INTEGER REFERENCES benutzer(id),
    angelegt_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    CHECK ((zustand = 'laeuft') = (laeuft_seit IS NOT NULL)),
    CHECK ((zustand = 'beendet') = (beendet_at IS NOT NULL AND beendet_grund IS NOT NULL))
);

CREATE UNIQUE INDEX uebung_offen_je_einsatz ON uebung (einsatz_id) WHERE zustand <> 'beendet';

-- Spiegel (ADR-0018, `src/AGENTS.md`, „Spiegel und Anträge“): Log- und Schutz-Trigger, erzeugt mit
-- `spiegel::art::trigger_sql`. Kein Grundstock: die Tabelle ist neu und leer.
-- uebung
CREATE TRIGGER uebung_spiegellog_i AFTER INSERT ON uebung WHEN EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id) BEGIN
    INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, fremder_schluessel) SELECT NEW.einsatz_id, 'uebung', CAST(NEW.id AS TEXT), COALESCE((SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = NEW.einsatz_id AND art = 'uebung' AND lokaler_schluessel = CAST(NEW.id AS TEXT)), (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = NEW.einsatz_id AND art = 'uebung' AND lokaler_schluessel = CAST(NEW.id AS TEXT))) WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'uebung' AND schluessel = CAST(NEW.id AS TEXT));
    DELETE FROM spiegel_herkunft WHERE NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND einsatz_id = NEW.einsatz_id AND art = 'uebung' AND lokaler_schluessel = CAST(NEW.id AS TEXT);
    DELETE FROM einsatz_aenderung WHERE einsatz_id = NEW.einsatz_id AND art = 'uebung' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (NEW.einsatz_id, 'uebung', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER uebung_spiegellog_u AFTER UPDATE ON uebung BEGIN
    DELETE FROM einsatz_aenderung WHERE art = 'uebung' AND ((einsatz_id = OLD.einsatz_id AND schluessel = CAST(OLD.id AS TEXT)) OR (einsatz_id = NEW.einsatz_id AND schluessel = CAST(NEW.id AS TEXT)));
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'uebung', CAST(OLD.id AS TEXT) WHERE (CAST(OLD.id AS TEXT) IS NOT CAST(NEW.id AS TEXT) OR OLD.einsatz_id IS NOT NEW.einsatz_id) AND EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT NEW.einsatz_id, 'uebung', CAST(NEW.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = NEW.einsatz_id);
END;
CREATE TRIGGER uebung_spiegellog_d AFTER DELETE ON uebung BEGIN
    DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.einsatz_id AND art = 'uebung' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT OLD.einsatz_id, 'uebung', CAST(OLD.id AS TEXT) WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = OLD.einsatz_id);
END;
CREATE TRIGGER uebung_spiegelschutz_i BEFORE INSERT ON uebung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebung_spiegelschutz_u BEFORE UPDATE ON uebung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND (EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) OR EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = NEW.einsatz_id)) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;
CREATE TRIGGER uebung_spiegelschutz_d BEFORE DELETE ON uebung WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme) AND EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = OLD.einsatz_id) BEGIN SELECT RAISE(ABORT, 'einsatz_ist_spiegel'); END;

ALTER TABLE org_einstellungen ADD COLUMN trainingsmodus INTEGER NOT NULL DEFAULT 1
    CHECK (trainingsmodus IN (0, 1));

-- Der Schutz am ELW vergleicht jede verteilte Spalte
-- (`schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte`): Trigger wie in 0469, dazu
-- die Zeile für `trainingsmodus`.
DROP TRIGGER org_einstellungen_schutz_u;

CREATE TRIGGER org_einstellungen_schutz_u BEFORE UPDATE ON org_einstellungen
WHEN EXISTS (SELECT 1 FROM stammdaten_herkunft h WHERE h.art = 'org_einstellungen' AND h.org_id = OLD.org_id AND h.lokaler_schluessel = '')
    AND NOT EXISTS (SELECT 1 FROM stammdaten_uebernahme)
    AND (OLD.org_id IS NOT NEW.org_id
      OR OLD.zeitzone IS NOT NEW.zeitzone
      OR OLD.zeitdarstellung IS NOT NEW.zeitdarstellung
      OR OLD.einheiten IS NOT NEW.einheiten
      OR OLD.koordinatenformat IS NOT NEW.koordinatenformat
      OR OLD.retention_dauer_tage IS NOT NEW.retention_dauer_tage
      OR OLD.etb_nummer_praefix IS NOT NEW.etb_nummer_praefix
      OR OLD.meldung_nummer_praefix IS NOT NEW.meldung_nummer_praefix
      OR OLD.auftrag_nummer_praefix IS NOT NEW.auftrag_nummer_praefix
      OR OLD.meldung_bestaetigung_frist_min IS NOT NEW.meldung_bestaetigung_frist_min
      OR OLD.auftrag_quittierung_frist_min IS NOT NEW.auftrag_quittierung_frist_min
      OR OLD.auto_etb_eintraege IS NOT NEW.auto_etb_eintraege
      OR OLD.rueckmeldung_frist_min IS NOT NEW.rueckmeldung_frist_min
      OR OLD.br_wartezeit_schwelle_min IS NOT NEW.br_wartezeit_schwelle_min
      OR OLD.einsatz_nummer_praefix IS NOT NEW.einsatz_nummer_praefix
      OR OLD.skelett_dauer_tage IS NOT NEW.skelett_dauer_tage
      OR OLD.nachbereitung_tage IS NOT NEW.nachbereitung_tage
      OR OLD.ortung_im_einsatz IS NOT NEW.ortung_im_einsatz
      OR OLD.ortung_personen IS NOT NEW.ortung_personen
      OR OLD.ortung_bestaetigt_at IS NOT NEW.ortung_bestaetigt_at
      OR OLD.pzc_liste IS NOT NEW.pzc_liste
      OR OLD.vorsichtung_verfahren IS NOT NEW.vorsichtung_verfahren
      OR OLD.trainingsmodus IS NOT NEW.trainingsmodus)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;
