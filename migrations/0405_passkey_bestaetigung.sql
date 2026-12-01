-- LLH-2174 (Passkey nur nach Bestätigung): Spalten und Audit-Werte.
-- * session.bestaetigt_at: Zeitpunkt der letzten Bestätigung der Sitzung (Passwort oder Passkey),
--   NULL = nie bestätigt.
-- * webauthn_credential.zuletzt_benutzt_at: letzte erfolgreiche Anmeldung mit diesem Passkey.
-- * auth_audit.ereignis: 'passkey_registriert', 'passkey_entfernt', 'bestaetigung_abgewiesen'.
-- * admin_audit.aktion: 'passkeys_entfernt'.
-- Beide Umbauten sind Blatt-Umbauten (keine Tabelle verweist darauf) und laufen ohne Marker in der
-- Transaktion von sqlx, nach Muster 0169 bzw. 0392. auth_audit nimmt org_id (0191) und alle drei
-- Indizes mit. Die CHECK-Listen bauen auf dem letzten Stand auf: auth_audit auf 0401
-- ('zweitfaktor_aktiviert', 'zweitfaktor_einrichtung_abgewiesen'), admin_audit auf
-- 0403_admin_audit_einsatzleitung ('einsatzleitung_bestimmt', davor 0400
-- 'sicherung_heruntergeladen').

ALTER TABLE session ADD COLUMN bestaetigt_at TEXT;
ALTER TABLE webauthn_credential ADD COLUMN zuletzt_benutzt_at TEXT;

CREATE TABLE auth_audit_neu (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    zeitpunkt     TEXT NOT NULL DEFAULT (datetime('now')),
    -- Wire-Werte des Enums `auth::audit::Ereignis` — der CHECK ist die DB-seitige
    -- Absicherung des Kontrakts (Guard: tests/enum_wire_kontrakt.rs, Test
    -- `jede_variante_passiert_den_db_check`).
    ereignis      TEXT NOT NULL CHECK (ereignis IN ('login_ok', 'login_fehlgeschlagen', 'logout', 'passwort_geaendert', 'passwort_wechsel_abgewiesen', 'sitzung_beendet', 'zweitfaktor_aktiviert', 'zweitfaktor_einrichtung_abgewiesen', 'passkey_registriert', 'passkey_entfernt', 'bestaetigung_abgewiesen')),
    -- Bei Erfolg der angemeldete Benutzer; bei Fehlschlag der VERSUCHTE Name — der ist
    -- der interessante Teil einer Brute-Force-Spur und existiert womöglich gar nicht als
    -- Benutzer, deshalb reiner Text ohne FK.
    benutzername  TEXT,
    -- Bei Erfolg gesetzt, und bei einem Fehlschlag, dessen Benutzer der Server schon kennt.
    -- ON DELETE SET NULL: das Löschen eines Benutzers darf die Audit-Spur nicht mitreißen,
    -- aber auch nicht auf eine tote ID zeigen.
    benutzer_id   INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    -- Socket-Adresse des Aufrufers. NULL, wenn sie nicht ermittelbar war.
    peer_ip       TEXT,
    -- Welcher Anmeldeweg: 'passwort', 'oidc', 'passkey', 'totp', …
    provider      TEXT NOT NULL,
    -- Org beim Schreiben (0191); NULL = serverweit. Ohne FK, wie dort begründet.
    org_id        INTEGER
);

INSERT INTO auth_audit_neu (id, zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider, org_id)
    SELECT id, zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider, org_id
    FROM auth_audit;

DELETE FROM sqlite_sequence
 WHERE name = 'auth_audit_neu'
   AND EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'auth_audit');
INSERT INTO sqlite_sequence (name, seq)
    SELECT 'auth_audit_neu', seq FROM sqlite_sequence WHERE name = 'auth_audit';

DROP TABLE auth_audit;

ALTER TABLE auth_audit_neu RENAME TO auth_audit;

UPDATE sqlite_sequence SET name = 'auth_audit' WHERE name = 'auth_audit_neu';

CREATE INDEX idx_auth_audit_zeitpunkt ON auth_audit (zeitpunkt);
CREATE INDEX idx_auth_audit_ip_zeit ON auth_audit (peer_ip, zeitpunkt);
CREATE INDEX idx_auth_audit_org ON auth_audit (org_id, id);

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
                         'einsatzleitung_bestimmt', 'passkeys_entfernt')),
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
