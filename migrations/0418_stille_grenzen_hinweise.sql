-- LLH-2277 (Entwurf /mnt/project-files/LLH-2277/entwurf.md, freigegeben 03.12.2026): stille
-- Grenzen aus der Anwenderdoku bekommen einen Hinweis oder eine Farbe.
--
-- 1. Vier neue Arten, alle Stufe Eingang: `plan_wechsel_faellig` (UHS- und Pausenwechsel laut
--    Schichtplan, gebündelt je Zeitpunkt), `dienst_zu_lang` (Dienststrecke einer Einheit über dem
--    Höchstdienst), `nachforderung_ueberfaellig` (erwartetes Eintreffen verstrichen),
--    `kopplung_laeuft_ab` (Gerätekopplung läuft in 60 min ab). Neubau nach Muster 0402.
CREATE TABLE benachrichtigung_neu (
    id           INTEGER PRIMARY KEY,
    einsatz_id   INTEGER REFERENCES einsatz(id) ON DELETE CASCADE,
    adapter_id   TEXT    REFERENCES adapter(id) ON DELETE CASCADE,
    benutzer_id  INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    art          TEXT    NOT NULL CHECK (art IN (
        'sofortmeldung', 'sofortmeldung_eskaliert', 'auftrag_ueberfaellig', 'abloesung_faellig',
        'erinnerung_faellig', 'abloesung_vorwarnung', 'abloesung_planung', 'abloesung_abloeser',
        'plan_wechsel_faellig',
        'auftrag_erteilt', 'auftrag_quittiert', 'auftrag_erledigt', 'auftrag_abgelehnt', 'befehl',
        'lagebericht', 'meldung', 'rueckmeldung_ueberfaellig', 'dienst_zu_lang',
        'lagebesprechung_vorher', 'lagebesprechung_faellig',
        'nachforderung_status', 'nachforderung_ueberfaellig', 'gefahr', 'sichtung_eins',
        'vermisstenmeldung', 'wieder_verfuegbar',
        'chat_erwaehnung', 'speicher_kontingent', 'kopplung_laeuft_ab', 'einsatz_aufnahme',
        'einsatz_neu', 'unwetter',
        'fuehrung_ungueltig',
        'fuehrung_uebernommen', 'fuehrung_angefragt', 'adapter_eingriff', 'adapter_gestoert',
        'adapter_wieder_ok')),
    stufe        TEXT    NOT NULL CHECK (stufe IN ('alarm', 'hinweis', 'still')),
    bezug_typ    TEXT    NOT NULL,
    bezug_id     INTEGER NOT NULL,
    ausloeser_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    erstellt_at  TEXT    NOT NULL,
    quittiert_at TEXT,
    -- 0275 und 0282: die gemeinte und die auslösende Einheit (ohne REFERENCES, Begründung dort).
    einheit_id       INTEGER,
    durch_einheit_id INTEGER,
    CHECK ((einsatz_id IS NULL) <> (adapter_id IS NULL))
);

INSERT INTO benachrichtigung_neu
    (id, einsatz_id, adapter_id, benutzer_id, art, stufe, bezug_typ, bezug_id, ausloeser_id,
     erstellt_at, quittiert_at, einheit_id, durch_einheit_id)
    SELECT id, einsatz_id, adapter_id, benutzer_id, art, stufe, bezug_typ, bezug_id, ausloeser_id,
           erstellt_at, quittiert_at, einheit_id, durch_einheit_id
    FROM benachrichtigung
    ORDER BY id;

DROP TABLE benachrichtigung;

ALTER TABLE benachrichtigung_neu RENAME TO benachrichtigung;

CREATE INDEX idx_benachrichtigung_benutzer ON benachrichtigung(benutzer_id, erstellt_at);
CREATE INDEX idx_benachrichtigung_einsatz ON benachrichtigung(einsatz_id);
CREATE INDEX idx_benachrichtigung_adapter ON benachrichtigung(adapter_id);

-- 2. Merker „schon gemeldet“, damit ein Neustart nichts doppelt meldet und nichts verliert.
--    Einheit ohne jede Rückmeldung: das Eintreffen, ab dem die gemeldete Frist lief.
ALTER TABLE einsatz_einheit ADD COLUMN rueckmeldung_ueberfaellig_eintreffen_at TEXT;
--    „zu lang“: Beginn der Dienststrecke, deren Überschreitung gemeldet ist.
ALTER TABLE einsatz_einheit ADD COLUMN dienst_zu_lang_beginn_at TEXT;
--    Gerätekopplung: das Ende, vor dem schon gewarnt ist. Ein Verlängern setzt ein neues Ende,
--    der Vergleich findet es dann ungewarnt.
ALTER TABLE geraet_kopplung ADD COLUMN vorgewarnt_fuer_ablauf_at TEXT;
--    UHS- und Pausenwechsel: je Einsatz und Zeitpunkt (Minuten seit 1970) einmal.
CREATE TABLE plan_wechsel_hinweis (
    einsatz_id  INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    minute      INTEGER NOT NULL,
    gemeldet_at TEXT    NOT NULL,
    PRIMARY KEY (einsatz_id, minute)
) WITHOUT ROWID;

-- 3. Schwelle der Wartezeit im Bereitstellungsraum in Minuten (Einsatz ?? Org ?? 120).
ALTER TABLE einsatz_einstellungen ADD COLUMN br_wartezeit_schwelle_min INTEGER;
ALTER TABLE org_einstellungen ADD COLUMN br_wartezeit_schwelle_min INTEGER;

-- Die Schwelle wird vom Hub verteilt (`instanz::stammdaten::art`): der Schutz am ELW vergleicht
-- sie mit (`schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte`).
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
      OR OLD.ortung_bestaetigt_at IS NOT NEW.ortung_bestaetigt_at)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;
--    Nachforderung: das erwartete Eintreffen, dessen Verstreichen gemeldet ist. Eine neue Zeit
--    meldet beim nächsten Verstreichen wieder.
ALTER TABLE nachforderung ADD COLUMN ueberfaellig_gemeldet_fuer_at TEXT;
