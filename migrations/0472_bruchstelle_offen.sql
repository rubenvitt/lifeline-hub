-- LLH-2486: Ein Spiegel bleibt nach der Nachbereitung stehen, solange Erfassungen seiner
-- Bruchstelle offen sind (`einsatz::abraeumen`). Die Einsatzleitung bekommt einmal je Einsatz den
-- Hinweis „Änderungen nicht übernommen“.
--
-- 1. Merker `einsatz_bruchstelle_hinweis`: wann der Hinweis ging; höchstens einer je Einsatz.
--    Nicht gespiegelt; er endet mit dem Einsatz.
-- 2. Neue Art `bruchstelle_offen` (Stufe Eingang, am Einsatz). Neubau nach Muster 0457.
CREATE TABLE einsatz_bruchstelle_hinweis (
    einsatz_id  INTEGER PRIMARY KEY REFERENCES einsatz(id) ON DELETE CASCADE,
    gemeldet_at TEXT    NOT NULL
);

CREATE TABLE benachrichtigung_neu (
    id           INTEGER PRIMARY KEY,
    einsatz_id   INTEGER REFERENCES einsatz(id) ON DELETE CASCADE,
    adapter_id   TEXT    REFERENCES adapter(id) ON DELETE CASCADE,
    benutzer_id  INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    art          TEXT    NOT NULL CHECK (art IN (
        'sofortmeldung', 'sofortmeldung_eskaliert', 'auftrag_ueberfaellig', 'abloesung_faellig',
        'erinnerung_faellig', 'abloesung_vorwarnung', 'abloesung_planung', 'abloesung_abloeser',
        'plan_wechsel_faellig',
        'auftrag_erteilt', 'auftrag_quittiert', 'auftrag_erledigt', 'auftrag_abgelehnt', 'befehl',
        'lagebericht', 'meldung', 'rueckmeldung_ueberfaellig', 'dienst_zu_lang',
        'lagebesprechung_vorher', 'lagebesprechung_faellig',
        'nachforderung_status', 'nachforderung_ueberfaellig', 'gefahr', 'gefahr_verschaerft',
        'sichtung_eins',
        'vermisstenmeldung', 'wieder_verfuegbar',
        'chat_erwaehnung', 'speicher_kontingent', 'kopplung_laeuft_ab', 'einsatz_aufnahme',
        'einsatz_neu', 'unwetter',
        'fuehrung_ungueltig',
        'fuehrung_uebernommen', 'fuehrung_angefragt', 'adapter_eingriff', 'adapter_gestoert',
        'adapter_wieder_ok', 'aufbewahrung_ohne_frist', 'einsatzleitung_notweg',
        'bruchstelle_offen')),
    stufe        TEXT    NOT NULL CHECK (stufe IN ('alarm', 'hinweis', 'still')),
    bezug_typ    TEXT    NOT NULL,
    bezug_id     INTEGER NOT NULL,
    ausloeser_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    erstellt_at  TEXT    NOT NULL,
    quittiert_at TEXT,
    -- 0275 und 0282: die gemeinte und die auslösende Einheit (ohne REFERENCES, Begründung dort).
    einheit_id       INTEGER,
    durch_einheit_id INTEGER,
    CHECK ((einsatz_id IS NULL) <> (adapter_id IS NULL))
);

INSERT INTO benachrichtigung_neu
    (id, einsatz_id, adapter_id, benutzer_id, art, stufe, bezug_typ, bezug_id, ausloeser_id,
     erstellt_at, quittiert_at, einheit_id, durch_einheit_id)
    SELECT id, einsatz_id, adapter_id, benutzer_id, art, stufe, bezug_typ, bezug_id, ausloeser_id,
           erstellt_at, quittiert_at, einheit_id, durch_einheit_id
    FROM benachrichtigung
    ORDER BY id;

DROP TABLE benachrichtigung;

ALTER TABLE benachrichtigung_neu RENAME TO benachrichtigung;

CREATE INDEX idx_benachrichtigung_benutzer ON benachrichtigung(benutzer_id, erstellt_at);
CREATE INDEX idx_benachrichtigung_einsatz ON benachrichtigung(einsatz_id);
CREATE INDEX idx_benachrichtigung_adapter ON benachrichtigung(adapter_id);

