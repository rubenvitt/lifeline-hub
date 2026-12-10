-- Helfer-Alarm (Zunder LLH-2566, Spec 2026-12-10-wqcwxcnp-helfer-alarmierung-design.md):
-- Gruppen von Helfergeräten, der Alarm eines Einsatzes mit seinen Empfängern und der Push-Weg
-- eines Helfergeräts. Alle Tabellen sind instanzlokal (weder gespiegelt noch verteilt).

CREATE TABLE helfer_gruppe (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    name        TEXT    NOT NULL,
    angelegt_at TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (org_id, name)
) STRICT;

CREATE TABLE helfer_geraet_gruppe (
    geraet_id INTEGER NOT NULL REFERENCES helfer_geraet(id) ON DELETE CASCADE,
    gruppe_id INTEGER NOT NULL REFERENCES helfer_gruppe(id) ON DELETE CASCADE,
    PRIMARY KEY (geraet_id, gruppe_id)
) STRICT;

CREATE INDEX idx_helfer_geraet_gruppe_gruppe ON helfer_geraet_gruppe (gruppe_id);

CREATE TABLE helfer_alarm (
    id            INTEGER PRIMARY KEY,
    einsatz_id    INTEGER NOT NULL REFERENCES einsatz(id),
    org_id        INTEGER NOT NULL REFERENCES organisation(id),
    text          TEXT,
    ausgeloest_von INTEGER NOT NULL REFERENCES benutzer(id),
    ausgeloest_at TEXT    NOT NULL,
    beendet_at    TEXT,
    beendet_grund TEXT CHECK (beendet_grund IN ('ended', 'incident_closed', 'lead_changed'))
) STRICT;

CREATE INDEX idx_helfer_alarm_einsatz ON helfer_alarm (einsatz_id);

-- Die Gruppen, an die der Alarm ging; der Name kommt über den Join. Eine gelöschte Gruppe
-- lässt die Zeile fallen, die Empfänger bleiben.
CREATE TABLE helfer_alarm_gruppe (
    alarm_id  INTEGER NOT NULL REFERENCES helfer_alarm(id) ON DELETE CASCADE,
    gruppe_id INTEGER NOT NULL REFERENCES helfer_gruppe(id) ON DELETE CASCADE,
    PRIMARY KEY (alarm_id, gruppe_id)
) STRICT;

CREATE TABLE helfer_alarm_empfaenger (
    alarm_id     INTEGER NOT NULL REFERENCES helfer_alarm(id) ON DELETE CASCADE,
    geraet_id    INTEGER NOT NULL REFERENCES helfer_geraet(id) ON DELETE CASCADE,
    erreichbar   INTEGER NOT NULL CHECK (erreichbar IN (0, 1)),
    uebergeben_at TEXT,
    zugestellt_at TEXT,
    gesehen_at   TEXT,
    antwort      TEXT CHECK (antwort IN ('coming', 'coming_in', 'not_coming')),
    minuten      INTEGER,
    antwort_at   TEXT,
    kopplung_id  INTEGER REFERENCES geraet_kopplung(id) ON DELETE SET NULL,
    PRIMARY KEY (alarm_id, geraet_id)
) STRICT;

CREATE TABLE helfer_geraet_push (
    geraet_id   INTEGER PRIMARY KEY REFERENCES helfer_geraet(id) ON DELETE CASCADE,
    kennung     TEXT    NOT NULL,
    token       TEXT    NOT NULL,
    umgebung    TEXT    NOT NULL CHECK (umgebung IN ('sandbox', 'production')),
    schluessel  BLOB,
    kritisch    INTEGER NOT NULL DEFAULT 0,
    angelegt_at TEXT    NOT NULL DEFAULT (datetime('now'))
) STRICT;

ALTER TABLE helfer_geraet ADD COLUMN live_verbunden_at TEXT;
