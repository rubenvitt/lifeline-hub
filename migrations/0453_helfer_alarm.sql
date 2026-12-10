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
    einsatz_id    INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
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

CREATE INDEX idx_helfer_alarm_gruppe_gruppe ON helfer_alarm_gruppe (gruppe_id);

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

CREATE INDEX idx_helfer_alarm_empfaenger_geraet ON helfer_alarm_empfaenger (geraet_id);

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

-- admin_audit: aktion-CHECK um die Helfergruppen erweitert (Blatt-Umbau nach Muster 0441).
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
                         'helfergruppe_geloescht', 'helfergeraet_gruppen_gesetzt')),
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
CREATE INDEX idx_admin_audit_org ON admin_audit (org_id, id);
