-- Sichtungen der Helfer-App an einen Einsatz, den ein ELW führt (Zunder LLH-2450, ADR-0184).
-- Der Hub nimmt die Sendung an, reicht sie in Stücken über den Spiegel-Abgleich an das ELW und
-- hält dessen Quittung, bis die App sie mit ihrer nächsten Wiederholung abholt.
--
-- - instanz_kopplung.gegenueber_helfer_sichtung: Fähigkeit `helfer_sichtung` des ELW (erreichte
--   Seite), wie gegenueber_helfer_vermittlung (0417).
-- - helfer_sichtung_ausgang (Hub): ein Stück je Zeile. `daten` ist das Stück bis zur Antwort des
--   ELW, danach NULL; `status`, `grund`, `ergebnis` sind dessen Antwort. Ein Gerät oder eine
--   vermittelte Kopplung sendet. AUTOINCREMENT, weil das ELW die Antwort über die id zuordnet.
-- - helfer_sichtung_fern (ELW): die Antwort je Stück, bis der Hub sie quittiert.
-- - helfer_sichtung_konto (ELW): Stellvertreter-Konto je Instanzkopplung und Org, Erfasser der
--   Sichtungen, die ein Helfergerät des Hubs ohne Kopplung sendet.

ALTER TABLE instanz_kopplung ADD COLUMN gegenueber_helfer_sichtung INTEGER NOT NULL DEFAULT 0
    CHECK (gegenueber_helfer_sichtung IN (0, 1));

CREATE TABLE helfer_sichtung_ausgang (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instanz_kopplung_id INTEGER NOT NULL REFERENCES instanz_kopplung(id) ON DELETE CASCADE,
    einsatz_id INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    helfer_geraet_id INTEGER REFERENCES helfer_geraet(id) ON DELETE CASCADE,
    kopplung_id INTEGER REFERENCES geraet_kopplung(id) ON DELETE CASCADE,
    ferne_kennung TEXT,
    fingerabdruck TEXT NOT NULL,
    teil INTEGER NOT NULL,
    teile INTEGER NOT NULL,
    daten TEXT,
    status INTEGER,
    grund TEXT,
    ergebnis TEXT,
    erstellt_at TEXT NOT NULL DEFAULT (datetime('now')),
    beantwortet_at TEXT,
    CHECK ((helfer_geraet_id IS NULL) <> (kopplung_id IS NULL)),
    CHECK ((kopplung_id IS NULL) = (ferne_kennung IS NULL)),
    CHECK (teil >= 1 AND teil <= teile),
    CHECK ((status IS NULL) = (beantwortet_at IS NULL))
);

CREATE UNIQUE INDEX ux_helfer_sichtung_ausgang_teil
    ON helfer_sichtung_ausgang (fingerabdruck, teil);
CREATE INDEX idx_helfer_sichtung_ausgang_kopplung
    ON helfer_sichtung_ausgang (instanz_kopplung_id, id);
CREATE INDEX idx_helfer_sichtung_ausgang_einsatz
    ON helfer_sichtung_ausgang (einsatz_id);

CREATE TABLE helfer_sichtung_fern (
    instanz_kopplung_id INTEGER NOT NULL REFERENCES instanz_kopplung(id) ON DELETE CASCADE,
    meldung_id INTEGER NOT NULL,
    einsatz_id INTEGER REFERENCES einsatz(id) ON DELETE CASCADE,
    status INTEGER NOT NULL,
    grund TEXT,
    ergebnis TEXT,
    erstellt_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (instanz_kopplung_id, meldung_id)
);

CREATE TABLE helfer_sichtung_konto (
    instanz_kopplung_id INTEGER NOT NULL REFERENCES instanz_kopplung(id) ON DELETE CASCADE,
    org_id INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    benutzer_id INTEGER NOT NULL REFERENCES benutzer(id),
    PRIMARY KEY (instanz_kopplung_id, org_id)
);
