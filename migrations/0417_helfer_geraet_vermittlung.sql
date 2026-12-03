-- Vermittlung der Helfergeräte vom Hub an das ELW (Zunder LLH-2392, ADR-0153).
-- Fähigkeit `helfer_vermittlung` des Gegenübers an der Instanzkopplung, die Spalten der
-- vermittelten Helfer-Kopplung (am Hub `vermittelt_an`, am ELW die ferne Kopplung) und der
-- Ausgang des Hubs: Meldungen an das ELW, bis es sie quittiert.

ALTER TABLE instanz_kopplung ADD COLUMN gegenueber_helfer_vermittlung INTEGER NOT NULL DEFAULT 0
    CHECK (gegenueber_helfer_vermittlung IN (0, 1));

ALTER TABLE geraet_kopplung ADD COLUMN vermittelt_an INTEGER
    REFERENCES instanz_kopplung(id) ON DELETE SET NULL;
ALTER TABLE geraet_kopplung ADD COLUMN instanz_kopplung_id INTEGER
    REFERENCES instanz_kopplung(id) ON DELETE SET NULL;
ALTER TABLE geraet_kopplung ADD COLUMN ferne_kennung TEXT;
ALTER TABLE geraet_kopplung ADD COLUMN vermittlung_meldung_bis INTEGER NOT NULL DEFAULT 0;
ALTER TABLE geraet_kopplung ADD COLUMN vermittlung_quittiert TEXT;
ALTER TABLE geraet_kopplung ADD COLUMN ende_grund TEXT
    CHECK (ende_grund IS NULL OR ende_grund IN ('lead_changed', 'incident_closed'));

CREATE UNIQUE INDEX ux_geraet_kopplung_ferne
    ON geraet_kopplung (instanz_kopplung_id, ferne_kennung)
    WHERE instanz_kopplung_id IS NOT NULL;
CREATE UNIQUE INDEX ux_geraet_kopplung_vermittelt
    ON geraet_kopplung (ferne_kennung)
    WHERE vermittelt_an IS NOT NULL;

CREATE TABLE helfer_vermittlung_ausgang (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instanz_kopplung_id INTEGER NOT NULL REFERENCES instanz_kopplung(id) ON DELETE CASCADE,
    einsatz_id INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    kopplung_id INTEGER NOT NULL,
    ferne_kennung TEXT NOT NULL,
    art TEXT NOT NULL CHECK (art IN (
        'angemeldet', 'ziel_geaendert', 'abgemeldet', 'raus', 'pausiert', 'fortgesetzt', 'quittung'
    )),
    daten TEXT NOT NULL,
    erstellt_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_helfer_vermittlung_ausgang_kopplung
    ON helfer_vermittlung_ausgang (instanz_kopplung_id, id);
CREATE INDEX idx_helfer_vermittlung_ausgang_einsatz
    ON helfer_vermittlung_ausgang (einsatz_id);
