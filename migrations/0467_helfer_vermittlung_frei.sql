-- LLH-2156: „Frei“ ohne Auftrag in der Helfer-App geht an einer vermittelten Kopplung (LLH-2392,
-- ADR-0153) als neue Meldungsart 'frei' vom Hub an das ELW. Der art-CHECK aus 0417 kennt sie
-- nicht; SQLite ändert einen CHECK nur per Neubau.
--
-- helfer_vermittlung_ausgang ist ein Blatt (keine Tabelle verweist darauf; `grep -l
-- helfer_vermittlung_ausgang migrations/*.sql`: nur 0417) → ohne `-- no-transaction`, der Neubau
-- läuft in der Transaktion der Migration (Muster 0208). Die Tabelle trägt AUTOINCREMENT → der
-- sqlite_sequence-Eintrag wird vor dem DROP umgehängt (Muster 0112/0208), sonst vergäbe SQLite
-- nach dem Löschen der höchsten Zeile deren id erneut, und das ELW hielte eine neue Meldung für
-- schon verarbeitet (`vermittlung_meldung_bis`).
-- Schema = 0417 mit 'frei' im CHECK; Indizes wortgleich neu.

CREATE TABLE helfer_vermittlung_ausgang_neu (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instanz_kopplung_id INTEGER NOT NULL REFERENCES instanz_kopplung(id) ON DELETE CASCADE,
    einsatz_id INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    kopplung_id INTEGER NOT NULL,
    ferne_kennung TEXT NOT NULL,
    art TEXT NOT NULL CHECK (art IN (
        'angemeldet', 'ziel_geaendert', 'abgemeldet', 'raus', 'pausiert', 'fortgesetzt', 'quittung',
        'frei'
    )),
    daten TEXT NOT NULL,
    erstellt_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO helfer_vermittlung_ausgang_neu
    (id, instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten, erstellt_at)
    SELECT id, instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten, erstellt_at
    FROM helfer_vermittlung_ausgang
    ORDER BY id;

-- Sequenz der Alt-Tabelle übernehmen, bevor DROP ihren Eintrag entfernt (Begründung in 0112).
DELETE FROM sqlite_sequence
 WHERE name = 'helfer_vermittlung_ausgang_neu'
   AND EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'helfer_vermittlung_ausgang');
INSERT INTO sqlite_sequence (name, seq)
    SELECT 'helfer_vermittlung_ausgang_neu', seq FROM sqlite_sequence
     WHERE name = 'helfer_vermittlung_ausgang';

DROP TABLE helfer_vermittlung_ausgang;

ALTER TABLE helfer_vermittlung_ausgang_neu RENAME TO helfer_vermittlung_ausgang;

-- No-op, falls SQLite den Eintrag beim RENAME bereits mitzieht (wie in 0082).
UPDATE sqlite_sequence SET name = 'helfer_vermittlung_ausgang'
 WHERE name = 'helfer_vermittlung_ausgang_neu';

CREATE INDEX idx_helfer_vermittlung_ausgang_kopplung
    ON helfer_vermittlung_ausgang (instanz_kopplung_id, id);
CREATE INDEX idx_helfer_vermittlung_ausgang_einsatz
    ON helfer_vermittlung_ausgang (einsatz_id);
