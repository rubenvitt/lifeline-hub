-- LLH-2489: Ein gleichnamiges lokales Konto am ELW blockiert das Konto vom Hub nicht mehr ohne
-- Ausweg (ADR-0185). Zwei neue Admin-Aktionen `konto_verknuepft` und
-- `konto_umbenannt` (Blatt-Umbau des aktion-CHECK nach Muster 0459) und die Tabelle der
-- erkannten Namenskonflikte an der meldenden Seite.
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
                         'konto_verknuepft', 'konto_umbenannt')),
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

-- Ein Konto vom Hub, das der Abgleich hier nicht anlegen konnte, weil sein Benutzername schon
-- vergeben ist. Die Angaben vom Hub zeigt die Kopplung, damit der Admin entscheidet, ob es dieselbe
-- Person ist. „Erneut abgleichen“, der Widerruf und eine Löschung am Hub räumen die Zeile.
CREATE TABLE stammdaten_konto_konflikt (
    kopplung_org_id    INTEGER NOT NULL REFERENCES instanz_kopplung_org (id) ON DELETE CASCADE,
    fremder_schluessel TEXT NOT NULL,
    benutzername       TEXT NOT NULL,
    anzeigename        TEXT NOT NULL,
    system_rolle       TEXT NOT NULL,
    org_rolle          TEXT NOT NULL,
    ursprung           TEXT,
    lokales_konto_id   INTEGER NOT NULL REFERENCES benutzer (id) ON DELETE CASCADE,
    erkannt_at         TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (kopplung_org_id, fremder_schluessel)
);
CREATE INDEX idx_stammdaten_konto_konflikt_konto ON stammdaten_konto_konflikt (lokales_konto_id);
