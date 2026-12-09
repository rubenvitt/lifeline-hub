-- no-transaction
-- LLH-2551: Zielkliniken je Organisation (Entwurf
-- docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md, Teil 3,
-- Variante A). Der Katalog „Externe Stellen“ kennt die Art `krankenhaus`; nur an ihr stehen
-- `fachrichtungen` (JSON-Array der Wire-Werte von `person::transport_repo::Fachrichtung`, dieselben
-- acht wie am Transport, NULL = keine) und `ort` (Stadt oder Stadtteil). Der Verbleib „Transport“
-- schlägt die Krankenhäuser als Ziel vor und speichert weiter nur Text (Speicherform A, 0178).
--
-- Die Art-Liste im CHECK ist `externe_stelle::ExterneStelleArt::ALLE`
-- (Test `externe_stelle::tests::check_liste_entspricht_der_art`). Fachrichtungen und Ort nur bei
-- einem Krankenhaus prüft `externe_stelle::repo` (422); der CHECK ist das Netz.
--
-- SQLite ändert einen Tabellen-CHECK nur per Neubau, und `org_externe_stelle` ist kein Blatt:
--   org_externe_stelle_kanal.externe_stelle_id  (NOT NULL, ON DELETE CASCADE, 0382)
--   ausgang.externe_stelle_id                   (ON DELETE SET NULL, 0391)
-- Deshalb `-- no-transaction` und PRAGMA foreign_keys = OFF (migrations/AGENTS.md, „Tabellenumbau
-- und `-- no-transaction`“); `db::migrate` rahmt den Umbau in eine Transaktion. Die ids bleiben,
-- Kanäle und Ausgang hängen danach wieder an derselben Tabelle.
--
-- Mit dem DROP fallen der Index der zuständigen Leitstelle und die fünf Trigger der
-- Stammdaten-Verteilung aus 0312; sie entstehen wortgleich neu (Guard
-- `instanz::stammdaten::art::tests::trigger_und_spalten_passen_zur_beschreibung`). Der Neubau
-- schreibt nichts ins Änderungslog (die Trigger hängen an der alten Tabelle); die neuen Spalten
-- sind überall leer, und die Verteilung liefert sie mit der nächsten Änderung einer Zeile.
-- Abgesichert von db::tests::migration_0451_*.

PRAGMA foreign_keys = OFF;

CREATE TABLE org_externe_stelle_neu (
    id              INTEGER PRIMARY KEY,
    org_id          INTEGER NOT NULL REFERENCES organisation(id),
    bezeichnung     TEXT NOT NULL,
    art             TEXT NOT NULL
                    CHECK (art IN ('leitstelle', 'behoerde', 'polizei', 'hilfsorganisation', 'krankenhaus', 'sonstige')),
    rufnummer       TEXT,
    funkrufname     TEXT,
    aktiv           INTEGER NOT NULL DEFAULT 1 CHECK (aktiv IN (0, 1)),
    zustaendig      INTEGER NOT NULL DEFAULT 0 CHECK (zustaendig IN (0, 1)),
    erstellt_at     TEXT NOT NULL DEFAULT (datetime('now')),
    aktualisiert_at TEXT NOT NULL DEFAULT (datetime('now')),
    fachrichtungen  TEXT CHECK (fachrichtungen IS NULL
                                OR (json_valid(fachrichtungen) AND json_type(fachrichtungen) = 'array')),
    ort             TEXT,
    UNIQUE (org_id, bezeichnung),
    CHECK (zustaendig = 0 OR (art = 'leitstelle' AND aktiv = 1)),
    CHECK (art = 'krankenhaus' OR (fachrichtungen IS NULL AND ort IS NULL))
);

INSERT INTO org_externe_stelle_neu
    (id, org_id, bezeichnung, art, rufnummer, funkrufname, aktiv, zustaendig, erstellt_at,
     aktualisiert_at)
SELECT id, org_id, bezeichnung, art, rufnummer, funkrufname, aktiv, zustaendig, erstellt_at,
       aktualisiert_at
FROM org_externe_stelle;

DROP TABLE org_externe_stelle;

ALTER TABLE org_externe_stelle_neu RENAME TO org_externe_stelle;

CREATE UNIQUE INDEX idx_org_externe_stelle_zustaendig
    ON org_externe_stelle(org_id) WHERE zustaendig = 1;

-- org_externe_stelle (externe_stelle), wortgleich aus 0312
CREATE TRIGGER org_externe_stelle_log_i AFTER INSERT ON org_externe_stelle
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = NEW.org_id AND art = 'externe_stelle' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (NEW.org_id, 'externe_stelle', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER org_externe_stelle_log_u AFTER UPDATE ON org_externe_stelle
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = OLD.org_id AND art = 'externe_stelle' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (OLD.org_id, 'externe_stelle', CAST(OLD.id AS TEXT));
    DELETE FROM stammdaten_aenderung WHERE org_id = NEW.org_id AND art = 'externe_stelle' AND schluessel = CAST(NEW.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (NEW.org_id, 'externe_stelle', CAST(NEW.id AS TEXT));
END;
CREATE TRIGGER org_externe_stelle_log_d AFTER DELETE ON org_externe_stelle
BEGIN
    DELETE FROM stammdaten_aenderung WHERE org_id = OLD.org_id AND art = 'externe_stelle' AND schluessel = CAST(OLD.id AS TEXT);
    INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (OLD.org_id, 'externe_stelle', CAST(OLD.id AS TEXT));
END;
CREATE TRIGGER org_externe_stelle_schutz_u BEFORE UPDATE ON org_externe_stelle
WHEN EXISTS (SELECT 1 FROM stammdaten_herkunft h WHERE h.art = 'externe_stelle' AND h.org_id = OLD.org_id AND h.lokaler_schluessel = CAST(OLD.id AS TEXT))
    AND NOT EXISTS (SELECT 1 FROM stammdaten_uebernahme)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;

CREATE TRIGGER org_externe_stelle_schutz_d BEFORE DELETE ON org_externe_stelle
WHEN EXISTS (SELECT 1 FROM stammdaten_herkunft h WHERE h.art = 'externe_stelle' AND h.org_id = OLD.org_id AND h.lokaler_schluessel = CAST(OLD.id AS TEXT))
    AND NOT EXISTS (SELECT 1 FROM stammdaten_uebernahme)
BEGIN
    SELECT RAISE(ABORT, 'stammdaten_vom_hub');
END;

PRAGMA foreign_keys = ON;
