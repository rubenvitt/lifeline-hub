-- LLH-2583 (ADR-0182): Skizzen der Karte ohne Einsatz. Eine Skizze ist eine benannte Zeichnung
-- eines Kontos: Flächen und Linien der reinen Zeichnung und freie taktische Zeichen, wie an einer
-- Planung (0461, ADR-0181). Eigene sieht nur der Ersteller; `geteilt = 1` macht sie für die ganze
-- Organisation lesbar (Entscheidung Ruben, 13.12.2026). Ändern nur der Ersteller.
--
-- Keine Frist: eine Skizze bleibt, bis jemand sie löscht. CASCADE an Organisation und Ersteller,
-- Zonen und Zeichen CASCADE an der Skizze. Kein Verweis auf Einsatz, Planung, Ansicht,
-- Gefahrengebiet oder Bezirk (GUARD 5).
--
-- Typ × Geometrie, Kreis, Stützpunkte, Farbe, Zeichenbeschreibung und die Obergrenzen je Skizze
-- prüft Rust mit denselben Funktionen wie an der Planung (`zeichnung`).
--
-- Abgesichert von db::tests::migration_0464_skizze.
CREATE TABLE skizze (
    id              INTEGER PRIMARY KEY,
    org_id          INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    name            TEXT    NOT NULL,
    geteilt         INTEGER NOT NULL DEFAULT 0 CHECK (geteilt IN (0, 1)),
    erstellt_von    INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    erstellt_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_skizze_ersteller ON skizze(erstellt_von);
CREATE INDEX idx_skizze_org_geteilt ON skizze(org_id, geteilt);

CREATE TABLE skizze_zone (
    id              INTEGER PRIMARY KEY,
    skizze_id       INTEGER NOT NULL REFERENCES skizze(id) ON DELETE CASCADE,
    typ             TEXT    NOT NULL
                      CHECK (typ IN ('absperrbereich','absperrgrenze','sperrgebiet','freie_skizze')),
    geometrie_typ   TEXT    NOT NULL CHECK (geometrie_typ IN ('Polygon','LineString')),
    geometrie       TEXT    NOT NULL,
    label           TEXT,
    farbe           TEXT,
    notiz           TEXT,
    kreis_mitte_lat REAL,
    kreis_mitte_lon REAL,
    kreis_radius_m  REAL,
    erstellt_von    INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    erstellt_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_skizze_zone_skizze ON skizze_zone(skizze_id);

CREATE TABLE skizze_zeichen (
    id              INTEGER PRIMARY KEY,
    skizze_id       INTEGER NOT NULL REFERENCES skizze(id) ON DELETE CASCADE,
    lat             REAL    NOT NULL,
    lon             REAL    NOT NULL,
    zeichen_spec    TEXT    NOT NULL,
    label           TEXT,
    erstellt_von    INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    erstellt_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_skizze_zeichen_skizze ON skizze_zeichen(skizze_id);
