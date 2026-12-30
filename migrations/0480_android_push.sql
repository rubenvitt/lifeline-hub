-- Meldungen der Android-App bei geschlossener App (LLH-2633, ADR-0197): Anmeldungen je Konto und
-- Gerät. Das Gerät hält einen Dauerdienst mit einer Verbindung je Server; es beweist sich mit einem
-- Geheimnis, von dem der Server nur den SHA-256 kennt.
CREATE TABLE android_push_anmeldung (
    id                 INTEGER PRIMARY KEY,
    kennung            TEXT    NOT NULL UNIQUE,
    benutzer_id        INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    session_token_hash TEXT REFERENCES session(token_hash) ON DELETE SET NULL,
    geheimnis_hash     TEXT    NOT NULL,
    inhalt             INTEGER NOT NULL DEFAULT 0 CHECK (inhalt IN (0, 1)),
    stumm              TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(stumm) AND json_type(stumm) = 'array'),
    erstellt_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_android_push_anmeldung_benutzer ON android_push_anmeldung(benutzer_id);
CREATE INDEX idx_android_push_anmeldung_session ON android_push_anmeldung(session_token_hash);
