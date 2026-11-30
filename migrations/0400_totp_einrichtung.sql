-- LLH-2175: TOTP-Einrichtung mit Frist und im Zugangsprotokoll (Security-Review AUTH-04, AUTH-10).
--
-- benutzer.totp_einrichtung_seit: wann `enroll/start` das noch nicht aktive Secret gespeichert hat,
-- UTC im Format `zeit::FORMAT`. `enroll/finish` nimmt ein Secret nur innerhalb von
-- `totp::schutz::EINRICHTUNG_FRIST_SEKUNDEN` an; NULL (auch ein vor dieser Migration begonnenes
-- Secret) gilt als abgelaufen. Ohne Frist blieb ein begonnenes Secret für immer ratbar.
--
-- auth_audit: neue Ereignisse 'zweitfaktor_aktiviert' und 'zweitfaktor_einrichtung_abgewiesen'
-- (Wire-Werte von `auth::audit::Ereignis`). Umbau nach Muster 0169, dazu Spalte `org_id` und Index
-- `idx_auth_audit_org` aus 0191. auth_audit ist ein Blatt (keine Tabelle verweist darauf), also ohne
-- `-- no-transaction` (`migrations/AGENTS.md`, Tabellenumbau). AUTOINCREMENT → die Sequenz wird
-- umgehängt. Abgesichert von db::tests::migration_0400_*.

ALTER TABLE benutzer ADD COLUMN totp_einrichtung_seit TEXT;

CREATE TABLE auth_audit_neu (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    zeitpunkt     TEXT NOT NULL DEFAULT (datetime('now')),
    -- Wire-Werte des Enums `auth::audit::Ereignis` — der CHECK ist die DB-seitige
    -- Absicherung des Kontrakts (Guard: tests/enum_wire_kontrakt.rs).
    ereignis      TEXT NOT NULL CHECK (ereignis IN ('login_ok', 'login_fehlgeschlagen', 'logout', 'passwort_geaendert', 'passwort_wechsel_abgewiesen', 'sitzung_beendet', 'zweitfaktor_aktiviert', 'zweitfaktor_einrichtung_abgewiesen')),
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

-- Sequenz der Alt-Tabelle übernehmen, bevor DROP ihren Eintrag entfernt (Begründung in 0112).
DELETE FROM sqlite_sequence
 WHERE name = 'auth_audit_neu'
   AND EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'auth_audit');
INSERT INTO sqlite_sequence (name, seq)
    SELECT 'auth_audit_neu', seq FROM sqlite_sequence WHERE name = 'auth_audit';

DROP TABLE auth_audit;

ALTER TABLE auth_audit_neu RENAME TO auth_audit;

-- No-op, falls SQLite den Eintrag beim RENAME bereits mitzieht (wie in 0082).
UPDATE sqlite_sequence SET name = 'auth_audit' WHERE name = 'auth_audit_neu';

-- Die Indizes aus 0091 und 0191 fallen mit dem DROP; wortgleich neu.
CREATE INDEX idx_auth_audit_zeitpunkt ON auth_audit (zeitpunkt);
CREATE INDEX idx_auth_audit_ip_zeit ON auth_audit (peer_ip, zeitpunkt);
CREATE INDEX idx_auth_audit_org ON auth_audit (org_id, id);
