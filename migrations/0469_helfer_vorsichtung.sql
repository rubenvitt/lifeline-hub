-- Geführte Vorsichtung der Helfer-App (Zunder LLH-2449, Entwurf /mnt/project-files/LLH-2449/entwurf.md).
--
-- 1. `person_sichtung.verfahren`: Kennung des Vorsichtungsverfahrens in seiner Fassung
--    (`src/helfer/vorsichtung.json`, z. B. `prior-2018`), wenn die Helfer-App die Kategorie über
--    die geführte Vorsichtung vorgeschlagen und die Helferin sie bestätigt hat; sonst NULL.
-- 2. `person_sichtung.grund`: Kennung des Schritts, an dem die Checkliste endete, oder `sonst`.
-- 3. `person_sichtung.blutung_gestoppt`: 1, wenn dabei eine kritische Blutung gestoppt wurde,
--    sonst NULL (die Schwärzung setzt die Spalte auf NULL, `einsatz::schwaerzung_registry`).
--    Geprüft in Rust (`helfer::vorsichtung::pruefe`), kein DB-CHECK auf die Kennungen: eine neue
--    Fassung ist eine Datenänderung.
-- 4. `org_einstellungen.vorsichtung_verfahren`: Vorgabe der Organisation für die Helfer-App;
--    NULL = keine Vorgabe, das Handy wählt selbst. Vom Hub verteilt wie `pzc_liste` (0448).

ALTER TABLE person_sichtung ADD COLUMN verfahren TEXT;
ALTER TABLE person_sichtung ADD COLUMN grund TEXT;
ALTER TABLE person_sichtung ADD COLUMN blutung_gestoppt INTEGER CHECK (blutung_gestoppt = 1);
ALTER TABLE org_einstellungen ADD COLUMN vorsichtung_verfahren TEXT;

-- Der Schutz am ELW vergleicht jede verteilte Spalte
-- (`schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte`): Trigger wie in 0448, dazu
-- die Zeile für `vorsichtung_verfahren`.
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
      OR OLD.vorsichtung_verfahren IS NOT NEW.vorsichtung_verfahren)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;
