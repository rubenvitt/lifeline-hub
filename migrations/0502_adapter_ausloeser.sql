-- no-transaction
-- LLH-2669 Webhook stößt den Abruf eines Adapters an (Divera 24/7).
--
-- 1. `adapter_ausloeser`: je Adapter höchstens eine Webhook-Adresse. Gespeichert wird nur der
--    SHA-256 des Schlüssels (Form der Einwurf-Schlüssel, `llh_ew_…`), nie der Schlüssel.
--    `angefordert_at`: der letzte Aufruf, der einen Abruf angefordert hat; der Lauf holt einen
--    nach, wenn er während eines Abrufs kam.
-- 2. `adapter_ausloeser_abgeloest`: Hashes gewechselter oder entfernter Adressen, auch nach dem
--    Löschen des Adapters. Ein solcher Schlüssel ist „bekannt, aber ungültig“ und zählt nicht als
--    Fehlversuch der Quelle: Ein vergessener Webhook sperrte sonst die gemeinsamen Absender von
--    Divera für alle Orgs der Instanz.
-- 3. `admin_audit`: Aktionen `adapter_webhook_erzeugt` und `adapter_webhook_entfernt`.
--
-- SQLite ändert einen Tabellen-CHECK nur per Neubau (wie 0485). Deshalb `-- no-transaction` und
-- PRAGMA foreign_keys = OFF; `db::migrate` rahmt den Umbau in eine Transaktion. Die ids bleiben.
-- Abgesichert von db::tests::migration_0502_*.

PRAGMA foreign_keys = OFF;

CREATE TABLE adapter_ausloeser (
    adapter_id      TEXT PRIMARY KEY REFERENCES adapter(id) ON DELETE CASCADE,
    schluessel_hash TEXT NOT NULL UNIQUE,
    angelegt_at     TEXT NOT NULL,
    angelegt_von    INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    zuletzt_at      TEXT,
    angefordert_at  TEXT
);

CREATE TABLE adapter_ausloeser_abgeloest (
    schluessel_hash TEXT PRIMARY KEY,
    org_id          INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    -- Ohne REFERENCES: Der Hash bleibt bekannt, auch wenn der Adapter gelöscht ist.
    adapter_id      TEXT NOT NULL,
    abgeloest_at    TEXT NOT NULL
);
CREATE INDEX idx_adapter_ausloeser_abgeloest_org ON adapter_ausloeser_abgeloest (org_id);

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
                         'einwurf_zugang_probealarm', 'adapter_freigabe_vermerkt',
                         'adapter_freigabe_entfernt', 'adapter_webhook_erzeugt',
                         'adapter_webhook_entfernt')),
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

PRAGMA foreign_keys = ON;
