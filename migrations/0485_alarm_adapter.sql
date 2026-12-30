-- no-transaction
-- LLH-1193 Divera und LLH-1195 Postfach (gemeinsamer Unterbau, ADR-0198): Alarme, die ein Adapter
-- abruft, werden Einsatzvorschläge wie die eines Einwurf-Zugangs.
--
-- 1. `einsatzvorschlag`: `quelle_art` `adapter` (`zugang_id` = Adapter, `external_id` = Kennung
--    des Alarms im Fremdsystem), `profil` = Code der Art (`divera`, `postfach`). Die rohen
--    Meldungen liegen wie beim Einwurf in `alarmmeldung` (`zugang_id` = Adapter).
-- 2. `adapter`: Freigabe des Aufgabenträgers (G2) wie am Einwurf-Zugang (0481). Ohne vermerkte
--    Freigabe legt eine Alarm-Art nur ab und macht keine Vorschläge.
-- 3. `admin_audit`: Aktionen `adapter_freigabe_vermerkt` und `adapter_freigabe_entfernt`.
--
-- SQLite ändert einen Tabellen-CHECK nur per Neubau, und `einsatzvorschlag` ist kein Blatt
-- (Kopf von 0482). Deshalb `-- no-transaction` und PRAGMA foreign_keys = OFF; `db::migrate`
-- rahmt den Umbau in eine Transaktion. Die ids bleiben. Keine Trigger an beiden Tabellen.
-- Abgesichert von db::tests::migration_0485_*.

PRAGMA foreign_keys = OFF;

CREATE TABLE einsatzvorschlag_neu (
    id                INTEGER PRIMARY KEY,
    org_id            INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    -- Woher: Einwurf-Zugang, Maschinenzugang (signiert), Probealarm aus „Anbindungen“,
    -- Veranstaltung eines Adapters oder Alarm eines Adapters (Divera, Postfach).
    quelle_art        TEXT    NOT NULL
                              CHECK (quelle_art IN ('einwurf', 'maschine', 'probe', 'veranstaltung',
                                                    'adapter')),
    -- Kennung des Zugangs (UUID) bzw. des Adapters; ohne REFERENCES, weil drei Tabellen in Frage
    -- kommen. Ein gelöschter Zugang lässt den Vorschlag stehen, `quelle_name` trägt den Namen weiter.
    zugang_id         TEXT    NOT NULL,
    quelle_name       TEXT    NOT NULL,
    -- Profil des Einwurfs bzw. Code der Adapterart, die den Alarm geliefert hat.
    profil            TEXT    CHECK (profil IN ('normalform', 'boswatch', 'fireboard', 'fe2',
                                                'divera', 'postfach')),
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
    -- Nur aus einer Veranstaltung (Kopf oben).
    bezeichnung          TEXT,
    veranstaltung_art    TEXT CHECK (veranstaltung_art IN
                                     ('sanitaetsdienst', 'betreuung', 'uebung', 'sonstiges')),
    veranstalter         TEXT,
    beginn_geplant_at    TEXT,
    ende_geplant_at      TEXT,
    quelle_fingerabdruck TEXT,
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
    CHECK ((zustand = 'beendet') = (beendet_durch IS NOT NULL)),
    -- Ein Profil hat genau, was keine Veranstaltung ist; eine Veranstaltung hat Name, Zeitraum
    -- und Kennung.
    CHECK ((quelle_art = 'veranstaltung') = (profil IS NULL)),
    CHECK (quelle_art <> 'veranstaltung'
           OR (bezeichnung IS NOT NULL AND veranstaltung_art IS NOT NULL
               AND beginn_geplant_at IS NOT NULL AND ende_geplant_at IS NOT NULL
               AND external_id IS NOT NULL AND quelle_fingerabdruck IS NOT NULL)),
    CHECK (quelle_art = 'veranstaltung'
           OR (bezeichnung IS NULL AND veranstaltung_art IS NULL AND veranstalter IS NULL
               AND beginn_geplant_at IS NULL AND ende_geplant_at IS NULL
               AND quelle_fingerabdruck IS NULL))
);

INSERT INTO einsatzvorschlag_neu
    (id, org_id, quelle_art, zugang_id, quelle_name, profil, external_id, zustand, beendet_durch,
     is_test, einsatznummer, stichwort, meldung, meldebild, ort_text, ort_strasse,
     ort_hausnummer, ort_plz, ort_gemeinde, lat, lon, alarmiert_at, meldender_name,
     meldender_telefon, einsatzmittel, zusatz, hinweis_frueher, aehnlich_id, letzte_sequence,
     meldungen_anzahl, einsatz_id, entschieden_von, entschieden_at, letzte_meldung_at,
     angelegt_at, geschlossen_at)
    SELECT id, org_id, quelle_art, zugang_id, quelle_name, profil, external_id, zustand,
           beendet_durch, is_test, einsatznummer, stichwort, meldung, meldebild, ort_text,
           ort_strasse, ort_hausnummer, ort_plz, ort_gemeinde, lat, lon, alarmiert_at,
           meldender_name, meldender_telefon, einsatzmittel, zusatz, hinweis_frueher,
           aehnlich_id, letzte_sequence, meldungen_anzahl, einsatz_id, entschieden_von,
           entschieden_at, letzte_meldung_at, angelegt_at, geschlossen_at
    FROM einsatzvorschlag
    ORDER BY id;

DROP TABLE einsatzvorschlag;

ALTER TABLE einsatzvorschlag_neu RENAME TO einsatzvorschlag;

CREATE UNIQUE INDEX idx_einsatzvorschlag_kennung ON einsatzvorschlag (zugang_id, external_id)
    WHERE external_id IS NOT NULL;
CREATE INDEX idx_einsatzvorschlag_offen ON einsatzvorschlag (org_id, zustand, letzte_meldung_at);
CREATE INDEX idx_einsatzvorschlag_geschlossen ON einsatzvorschlag (geschlossen_at);
CREATE INDEX idx_einsatzvorschlag_einsatz ON einsatzvorschlag (einsatz_id);
CREATE INDEX idx_einsatzvorschlag_aehnlich ON einsatzvorschlag (aehnlich_id);
-- Löschlauf: offene Vorschläge aus Veranstaltungen fallen 7 Tage nach deren Ende.
CREATE INDEX idx_einsatzvorschlag_ende ON einsatzvorschlag (ende_geplant_at)
    WHERE ende_geplant_at IS NOT NULL;

ALTER TABLE adapter ADD COLUMN freigabe_stelle TEXT;
ALTER TABLE adapter ADD COLUMN freigabe_am TEXT;
ALTER TABLE adapter ADD COLUMN freigabe_vermerkt_von INTEGER
    REFERENCES benutzer(id) ON DELETE SET NULL;
ALTER TABLE adapter ADD COLUMN freigabe_vermerkt_at TEXT;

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
                         'adapter_freigabe_entfernt')),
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
