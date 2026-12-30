-- LLH-1192 Alarmübernahme (Design-Doc
-- docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md, ADR-0198): eine
-- Alarmmeldung wird ein Einsatzvorschlag der Org ihres Zugangs; ein Mensch legt daraus einen
-- Einsatz an, verknüpft ihn mit einem laufenden oder verwirft ihn.
--
-- 1. `einsatzvorschlag`: eine Zeile je Vorschlag. „Abgelaufen“ ist kein gespeicherter Zustand
--    (offen und letzte Meldung älter als 12 Stunden, `alarmuebernahme::ABLAUF_STUNDEN`).
CREATE TABLE einsatzvorschlag (
    id                INTEGER PRIMARY KEY,
    org_id            INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    -- Woher: Einwurf-Zugang, Maschinenzugang (signiert) oder Probealarm aus „Anbindungen“.
    quelle_art        TEXT    NOT NULL CHECK (quelle_art IN ('einwurf', 'maschine', 'probe')),
    -- Kennung des Zugangs (UUID); ohne REFERENCES, weil zwei Tabellen in Frage kommen. Ein
    -- gelöschter Zugang lässt den Vorschlag stehen, `quelle_name` trägt den Namen weiter.
    zugang_id         TEXT    NOT NULL,
    quelle_name       TEXT    NOT NULL,
    profil            TEXT    NOT NULL
                              CHECK (profil IN ('normalform', 'boswatch', 'fireboard', 'fe2')),
    external_id       TEXT,
    zustand           TEXT    NOT NULL DEFAULT 'offen'
                              CHECK (zustand IN ('offen', 'angenommen', 'verknuepft',
                                                 'verworfen', 'beendet')),
    -- `abbruch` oder `abschluss`, wenn die Quelle den Vorschlag beendet hat.
    beendet_durch     TEXT    CHECK (beendet_durch IN ('abbruch', 'abschluss')),
    is_test           INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1)),
    -- Gedeutete Felder (Normalform).
    einsatznummer     TEXT,
    stichwort         TEXT,
    meldung           TEXT,
    meldebild         TEXT,
    ort_text          TEXT,
    ort_strasse       TEXT,
    ort_hausnummer    TEXT,
    ort_plz           TEXT,
    ort_gemeinde      TEXT,
    lat               REAL,
    lon               REAL,
    alarmiert_at      TEXT,
    meldender_name    TEXT,
    meldender_telefon TEXT,
    -- JSON-Listen `[{funkrufname, issi, opta, fms, ric}]` und `[{bezeichnung, wert}]`.
    einsatzmittel     TEXT    NOT NULL DEFAULT '[]',
    zusatz            TEXT    NOT NULL DEFAULT '[]',
    -- Eine Meldung entsprach einer früheren und wurde nicht übernommen (API-Konzept,
    -- „Idempotenz und Reihenfolge“): ein Mensch entscheidet.
    hinweis_frueher   INTEGER NOT NULL DEFAULT 0 CHECK (hinweis_frueher IN (0, 1)),
    -- „Möglicherweise derselbe Alarm“: ein anderer Vorschlag ohne gemeinsame `external_id`.
    aehnlich_id       INTEGER REFERENCES einsatzvorschlag(id) ON DELETE SET NULL,
    -- Höchste übernommene `sequence` des Absenders; eine kleinere geht nur in den Verlauf.
    letzte_sequence   INTEGER,
    meldungen_anzahl  INTEGER NOT NULL DEFAULT 1,
    einsatz_id        INTEGER REFERENCES einsatz(id) ON DELETE SET NULL,
    entschieden_von   INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    entschieden_at    TEXT,
    letzte_meldung_at TEXT    NOT NULL,
    angelegt_at       TEXT    NOT NULL,
    geschlossen_at    TEXT,
    CHECK ((zustand = 'offen') = (geschlossen_at IS NULL)),
    CHECK ((zustand = 'beendet') = (beendet_durch IS NOT NULL))
);
CREATE UNIQUE INDEX idx_einsatzvorschlag_kennung ON einsatzvorschlag (zugang_id, external_id)
    WHERE external_id IS NOT NULL;
CREATE INDEX idx_einsatzvorschlag_offen ON einsatzvorschlag (org_id, zustand, letzte_meldung_at);
CREATE INDEX idx_einsatzvorschlag_geschlossen ON einsatzvorschlag (geschlossen_at);
CREATE INDEX idx_einsatzvorschlag_einsatz ON einsatzvorschlag (einsatz_id);
CREATE INDEX idx_einsatzvorschlag_aehnlich ON einsatzvorschlag (aehnlich_id);

-- 2. Die rohen Meldungen sind der Verlauf ihres Vorschlags; `deutung` sagt je Meldung, was aus
--    ihr wurde (G7, kein stiller Fehler). Werte in `alarmuebernahme::Deutung`.
ALTER TABLE alarmmeldung ADD COLUMN vorschlag_id INTEGER
    REFERENCES einsatzvorschlag(id) ON DELETE SET NULL;
ALTER TABLE alarmmeldung ADD COLUMN deutung TEXT;
CREATE INDEX idx_alarmmeldung_vorschlag ON alarmmeldung (vorschlag_id);
-- Letzte Meldung je Zugang einer Org („Anbindungen“ zeigt ihre Deutung).
CREATE INDEX idx_alarmmeldung_org_zugang ON alarmmeldung (org_id, zugang_id, id);

-- 3. Profil des Absenders und Freigabe durch den Aufgabenträger (G2) am Einwurf-Zugang.
ALTER TABLE einwurf_zugang ADD COLUMN profil TEXT NOT NULL DEFAULT 'normalform'
    CHECK (profil IN ('normalform', 'boswatch', 'fireboard', 'fe2'));
ALTER TABLE einwurf_zugang ADD COLUMN freigabe_stelle TEXT;
ALTER TABLE einwurf_zugang ADD COLUMN freigabe_am TEXT;
ALTER TABLE einwurf_zugang ADD COLUMN freigabe_vermerkt_von INTEGER
    REFERENCES benutzer(id) ON DELETE SET NULL;
ALTER TABLE einwurf_zugang ADD COLUMN freigabe_vermerkt_at TEXT;

-- 4. Benachrichtigungen hängen jetzt an einem von drei Orten: Einsatz, Adapter oder
--    Einsatzvorschlag (Art `einsatzvorschlag`, fällt mit ihm per CASCADE). Neubau nach Muster
--    0477; ein Blatt-Umbau (keine Tabelle verweist auf `benachrichtigung`).
CREATE TABLE benachrichtigung_neu (
    id           INTEGER PRIMARY KEY,
    einsatz_id   INTEGER REFERENCES einsatz(id) ON DELETE CASCADE,
    adapter_id   TEXT    REFERENCES adapter(id) ON DELETE CASCADE,
    einsatzvorschlag_id INTEGER REFERENCES einsatzvorschlag(id) ON DELETE CASCADE,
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
        'bruchstelle_offen', 'einsatz_archiviert', 'einsatzvorschlag')),
    stufe        TEXT    NOT NULL CHECK (stufe IN ('alarm', 'hinweis', 'still')),
    bezug_typ    TEXT    NOT NULL,
    bezug_id     INTEGER NOT NULL,
    ausloeser_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    erstellt_at  TEXT    NOT NULL,
    quittiert_at TEXT,
    -- 0275 und 0282: die gemeinte und die auslösende Einheit (ohne REFERENCES, Begründung dort).
    einheit_id       INTEGER,
    durch_einheit_id INTEGER,
    CHECK ((einsatz_id IS NOT NULL) + (adapter_id IS NOT NULL)
           + (einsatzvorschlag_id IS NOT NULL) = 1)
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
CREATE INDEX idx_benachrichtigung_einsatzvorschlag ON benachrichtigung(einsatzvorschlag_id);

-- 5. Admin-Spur: Entscheidungen über Einsatzvorschläge, Freigabe, Profil und Probealarm am
--    Einwurf-Zugang (Blatt-Umbau des aktion-CHECK nach Muster 0478).
CREATE TABLE admin_audit_neu (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    zeitpunkt        TEXT NOT NULL DEFAULT (datetime('now')),
    -- Wire-Werte des Enums `auth::admin_audit::AdminAktion` (Test
    -- `jede_aktion_passiert_den_db_check`).
    aktion           TEXT NOT NULL CHECK (aktion IN ('benutzer_angelegt', 'benutzer_deaktiviert',
                         'benutzer_reaktiviert', 'rolle_geaendert', 'zweitfaktor_zurueckgesetzt',
                         'anmeldeweg_aktiviert', 'anmeldeweg_deaktiviert', 'sitzung_beendet',
                         'einmalpasswort_vergeben', 'lesezugang_angelegt',
                         'lesezugang_widerrufen', 'instanz_code_ausgestellt',
                         'instanz_code_eingeloest', 'instanz_gekoppelt',
                         'instanz_kopplung_widerrufen',
                         'instanz_kopplung_vom_gegenueber_widerrufen',
                         'unterschrift_registriert', 'unterschrift_gegengezeichnet',
                         'unterschrift_widerrufen', 'unterschrift_abgelehnt',
                         'instanz_elw_verloren', 'unterschrift_bestaetigt',
                         'unterschrift_zurueckgewiesen', 'fuehrung_notuebernahme',
                         'fuehrung_verworfen', 'fuehrung_widerspruch',
                         'archiv_schluessel_eingetragen', 'archiv_schluessel_geprueft',
                         'archiv_schluessel_entfernt', 'archiv_heruntergeladen',
                         'maschinenzugang_angelegt', 'maschinenzugang_code_ausgestellt',
                         'maschinenzugang_schluessel_gebunden', 'maschinenzugang_geaendert',
                         'maschinenzugang_widerrufen', 'archiv_eingespielt',
                         'instanz_zertifikat_gewechselt', 'instanz_adresse_geaendert',
                         'einwurf_zugang_angelegt', 'einwurf_zugang_schluessel_gewechselt',
                         'einwurf_zugang_widerrufen', 'archiv_person_geschwaerzt',
                         'archiv_durchsucht', 'maschinenzugang_webhook_angelegt',
                         'maschinenzugang_webhook_geaendert', 'maschinenzugang_webhook_entfernt',
                         'maschinenzugang_webhook_wieder_aufgenommen',
                         'maschinenzugang_webhook_lan_erlaubt',
                         'maschinenzugang_webhook_lan_entzogen', 'adapter_angelegt',
                         'adapter_geaendert', 'adapter_geloescht', 'adapter_geheimnis_gesetzt',
                         'adapter_geheimnis_entfernt', 'adapter_lan_erlaubt',
                         'adapter_lan_entzogen', 'adapter_angehalten', 'adapter_fortgesetzt',
                         'maschinenzugang_webhook_pin_gesetzt',
                         'maschinenzugang_webhook_pin_entfernt',
                         'maschinenzugang_webhook_zertifikat_abgerufen',
                         'fremdebenen_lan_erlaubt', 'fremdebenen_lan_entzogen',
                         'ortung_eingeschaltet', 'ortung_ausgeschaltet',
                         'ortung_personen_eingeschaltet',
                         'ortung_personen_ausgeschaltet',
                         'aufbewahrung_frist_geaendert', 'skelett_frist_geaendert',
                         'nachbereitung_frist_geaendert', 'sicherung_heruntergeladen',
                         'einsatzleitung_bestimmt', 'passkeys_entfernt',
                         'helfergeraet_einladung_angelegt',
                         'helfergeraet_einladung_widerrufen', 'helfergeraet_freigeschaltet',
                         'helfergeraet_abgelehnt', 'helfergeraet_gesperrt',
                         'helfergeraet_entsperrt', 'helfergeraet_entfernt',
                         'einsatzrolle_angelegt', 'einsatzrolle_geaendert',
                         'einsatzrolle_geloescht', 'einsatzrolle_bestaetigt',
                         'helfergruppe_angelegt', 'helfergruppe_umbenannt',
                         'helfergruppe_geloescht', 'helfergeraet_gruppen_gesetzt',
                         'instanz_identitaet_erneuert',
                         'konto_verknuepft', 'konto_umbenannt',
                         'archiv_umgeschluesselt',
                         'einsatzvorschlag_angenommen', 'einsatzvorschlag_verknuepft',
                         'einsatzvorschlag_verworfen', 'einwurf_zugang_freigabe_vermerkt',
                         'einwurf_zugang_freigabe_entfernt', 'einwurf_zugang_profil_geaendert',
                         'einwurf_zugang_probealarm')),
    akteur_id        INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    akteur_name      TEXT,
    ziel_benutzer_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    ziel             TEXT NOT NULL,
    detail           TEXT,
    peer_ip          TEXT,
    org_id           INTEGER
);

INSERT INTO admin_audit_neu
    (id, zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, peer_ip,
     org_id)
    SELECT id, zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, peer_ip,
           org_id
    FROM admin_audit;

DELETE FROM sqlite_sequence
 WHERE name = 'admin_audit_neu'
   AND EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'admin_audit');
INSERT INTO sqlite_sequence (name, seq)
    SELECT 'admin_audit_neu', seq FROM sqlite_sequence WHERE name = 'admin_audit';

DROP TABLE admin_audit;

ALTER TABLE admin_audit_neu RENAME TO admin_audit;

UPDATE sqlite_sequence SET name = 'admin_audit' WHERE name = 'admin_audit_neu';

CREATE INDEX idx_admin_audit_zeitpunkt ON admin_audit (zeitpunkt);
CREATE INDEX idx_admin_audit_ziel ON admin_audit (ziel_benutzer_id, zeitpunkt);
