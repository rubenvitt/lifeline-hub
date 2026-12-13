-- LLH-2582 (ADR-0181): Zeichnungen an einer Planung, die die Übernahme auf die Lagekarte des neuen
-- Einsatzes bringt. Zwei Kinder der Planung, Vorbild `lage_zone` (0036, 0232) und `freies_zeichen`
-- (0085, 0176): Flächen und Linien sowie freie taktische Zeichen.
--
-- Nur reine Zeichnung (Entscheidung Ruben, 12.12.2026): Freie Skizze, Absperrbereich,
-- Absperrgrenze, Sperrgebiet. Gefahrengebiet (Matrix, Gruppe) und Evakuierungsbezirk (Bezirk)
-- gibt es nur im Einsatz. Typ × Geometrie, Kreis, Stützpunkte, Farbe und Zeichenbeschreibung
-- prüft Rust mit denselben Funktionen wie am Einsatz (`planung::karte`), ebenso die Obergrenzen
-- je Planung.
--
-- Kein Verweis auf Einsatz, Kartenansicht, Gefahrengebiet oder Bezirk (GUARD 5, wie 0296/0305).
-- CASCADE an der Planung: der Aufbewahrungslauf und das Löschen der Planung nehmen sie mit.
--
-- Abgesichert von db::tests::migration_0461_planung_zeichnung.
CREATE TABLE planung_zone (
    id              INTEGER PRIMARY KEY,
    planung_id      INTEGER NOT NULL REFERENCES planung(id) ON DELETE CASCADE,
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
    erstellt_von    INTEGER REFERENCES benutzer(id),
    erstellt_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_planung_zone_planung ON planung_zone(planung_id);

CREATE TABLE planung_zeichen (
    id              INTEGER PRIMARY KEY,
    planung_id      INTEGER NOT NULL REFERENCES planung(id) ON DELETE CASCADE,
    lat             REAL    NOT NULL,
    lon             REAL    NOT NULL,
    zeichen_spec    TEXT    NOT NULL,
    label           TEXT,
    erstellt_von    INTEGER REFERENCES benutzer(id),
    erstellt_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    geaendert_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_planung_zeichen_planung ON planung_zeichen(planung_id);
