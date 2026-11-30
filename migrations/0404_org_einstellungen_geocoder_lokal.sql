-- LLH-2183 (AUSG-02): `geocoder_url` gilt je Instanz und wird nicht mehr verteilt. Der Schutz einer
-- Org-Einstellung vom Hub vergleicht sie deshalb nicht mehr; der Admin des ELW setzt sie über
-- `PUT /api/org-settings/geocoder`. Ein schon vom Hub übernommener Wert bleibt stehen.
--
-- Entwurf: docs/superpowers/specs/2026-11-30-esaic10f-gegenstelle-bestimmt-zu-viel-design.md
-- (Entscheidung 4). Trigger wortgleich aus 0396 ohne die Zeile für `geocoder_url`; der Test
-- `schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte` hält Spaltenliste und Trigger
-- gleich (`src/instanz/stammdaten/art.rs`, `ORG_EINSTELLUNGEN_LOKAL`).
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
      OR OLD.einsatz_nummer_praefix IS NOT NEW.einsatz_nummer_praefix
      OR OLD.skelett_dauer_tage IS NOT NEW.skelett_dauer_tage
      OR OLD.nachbereitung_tage IS NOT NEW.nachbereitung_tage
      OR OLD.ortung_im_einsatz IS NOT NEW.ortung_im_einsatz
      OR OLD.ortung_personen IS NOT NEW.ortung_personen
      OR OLD.ortung_bestaetigt_at IS NOT NEW.ortung_bestaetigt_at)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;
