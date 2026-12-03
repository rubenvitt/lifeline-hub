-- Helfergerät (Zunder LLH-2391, ADR-0153): das eigene Handy einer helfenden Person wird einmal je
-- Organisation freigeschaltet und kann sich danach selbst für laufende Einsätze anmelden.
--
-- 1. `helfer_org_einladung`: Einladungscode einer Organisation (nur der SHA-256 steht in der DB).
-- 2. `helfer_geraet`: ein Gerät je Schlüssel (nur dessen SHA-256), mit Antrag, Freischaltung und
--    Sperre durch die Leitung der Organisation.
-- 3. `einsatz.helfer_selbstanmeldung`: Schalter je Einsatz, gespiegelt wie die übrigen
--    Einsatz-Spalten.
--
-- Beide neuen Tabellen sind instanzlokal: sie werden weder gespiegelt noch verteilt. Die Spalten
-- des Profils an `geraet_kopplung` folgen in der nächsten Migration.

CREATE TABLE helfer_org_einladung (
    id            INTEGER PRIMARY KEY,
    org_id        INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    code_hash     TEXT    NOT NULL UNIQUE,
    erstellt_von  INTEGER NOT NULL REFERENCES benutzer(id),
    erstellt_at   TEXT    NOT NULL,
    widerrufen_at TEXT,
    einloesungen  INTEGER NOT NULL DEFAULT 0
);

-- Höchstens ein gültiger Org-QR je Organisation: ein neuer widerruft den alten in derselben
-- Transaktion (erst UPDATE, dann INSERT).
CREATE UNIQUE INDEX ux_helfer_org_einladung_gueltig ON helfer_org_einladung (org_id)
    WHERE widerrufen_at IS NULL;

CREATE TABLE helfer_geraet (
    id                  INTEGER PRIMARY KEY,
    org_id              INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    schluessel_hash     TEXT    NOT NULL UNIQUE,
    name_bei_antrag     TEXT    NOT NULL,
    geraetename         TEXT    NOT NULL,
    geteilt             INTEGER NOT NULL CHECK (geteilt IN (0, 1)),
    zustand             TEXT    NOT NULL CHECK (zustand IN ('beantragt', 'freigeschaltet', 'gesperrt')),
    beantragt_at        TEXT    NOT NULL,
    geschaltet_von      INTEGER REFERENCES benutzer(id),
    geschaltet_at       TEXT,
    zuletzt_gesehen_at  TEXT
);

CREATE INDEX idx_helfer_geraet_org_zustand ON helfer_geraet (org_id, zustand);

ALTER TABLE einsatz ADD COLUMN helfer_selbstanmeldung INTEGER NOT NULL DEFAULT 1
    CHECK (helfer_selbstanmeldung IN (0, 1));
