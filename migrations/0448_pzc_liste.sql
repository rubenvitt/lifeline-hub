-- LLH-2549 (Entwurf docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md,
-- Teil 2): welche PZC-Liste gilt, Einsatz ?? Organisation ?? Vorgabe (`person::pzc::VORGABE_KENNUNG`).
-- Der Wert ist die Kennung einer mitgelieferten Liste (`src/person/pzc/listen/`), geprüft in Rust;
-- NULL heißt an beiden Stellen „kein eigener Wert“.
ALTER TABLE einsatz_einstellungen ADD COLUMN pzc_liste TEXT;
ALTER TABLE org_einstellungen ADD COLUMN pzc_liste TEXT;

-- Die Liste wird vom Hub verteilt (`instanz::stammdaten::art`): der Schutz am ELW vergleicht sie mit
-- (`schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte`). Trigger wie in 0418, dazu die
-- Zeile für `pzc_liste`.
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
      OR OLD.pzc_liste IS NOT NEW.pzc_liste)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;
