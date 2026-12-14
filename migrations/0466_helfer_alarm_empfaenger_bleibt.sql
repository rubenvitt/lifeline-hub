-- LLH-2573: Ein entferntes Helfergerät nimmt seine Empfängerzeilen nicht mehr mit. Bisher löschte
-- `geraet_id ... ON DELETE CASCADE` sie, Alarmverlauf und Antwortzahlen schrumpften nachträglich
-- (auch das ETB-Ende eines offenen Alarms). Jetzt bleibt die Zeile: `geraet_id` wird NULL, der
-- Name steht in `geraet_name`, beim Auslösen aus `helfer_geraet.name_bei_antrag` festgehalten.
--
-- Blatt-Umbau in der Transaktion von sqlx (Muster 0441): auf die Tabelle verweist nichts. Eigener
-- Schlüssel `id`, weil Spalten des Primärschlüssels einer STRICT-Tabelle nicht NULL sein dürfen;
-- `UNIQUE (alarm_id, geraet_id)` hält ein Gerät je Alarm einmal (NULL zählt als verschieden).
--
-- Abgesichert von db::tests::migration_0466_helfer_alarm_empfaenger_bleibt.
CREATE TABLE helfer_alarm_empfaenger_neu (
    id            INTEGER PRIMARY KEY,
    alarm_id      INTEGER NOT NULL REFERENCES helfer_alarm(id) ON DELETE CASCADE,
    geraet_id     INTEGER REFERENCES helfer_geraet(id) ON DELETE SET NULL,
    geraet_name   TEXT    NOT NULL,
    erreichbar    INTEGER NOT NULL CHECK (erreichbar IN (0, 1)),
    uebergeben_at TEXT,
    zugestellt_at TEXT,
    gesehen_at    TEXT,
    antwort       TEXT CHECK (antwort IN ('coming', 'coming_in', 'not_coming')),
    minuten       INTEGER,
    antwort_at    TEXT,
    kopplung_id   INTEGER REFERENCES geraet_kopplung(id) ON DELETE SET NULL,
    UNIQUE (alarm_id, geraet_id)
) STRICT;

INSERT INTO helfer_alarm_empfaenger_neu
    (alarm_id, geraet_id, geraet_name, erreichbar, uebergeben_at, zugestellt_at, gesehen_at,
     antwort, minuten, antwort_at, kopplung_id)
    SELECT e.alarm_id, e.geraet_id, g.name_bei_antrag, e.erreichbar, e.uebergeben_at,
           e.zugestellt_at, e.gesehen_at, e.antwort, e.minuten, e.antwort_at, e.kopplung_id
    FROM helfer_alarm_empfaenger e JOIN helfer_geraet g ON g.id = e.geraet_id
    ORDER BY e.alarm_id, e.geraet_id;

DROP TABLE helfer_alarm_empfaenger;

ALTER TABLE helfer_alarm_empfaenger_neu RENAME TO helfer_alarm_empfaenger;

CREATE INDEX idx_helfer_alarm_empfaenger_geraet ON helfer_alarm_empfaenger (geraet_id);
