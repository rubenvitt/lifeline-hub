-- LLH-2670 (Entwurf docs/superpowers/specs/2026-12-29-tb1cme4p-divera-fahrzeugstatus-design.md):
-- FMS-Status der Fahrzeuge aus Divera 24/7 übernehmen, Adapterart `divera_fms`.
--
-- 1. `adapter.konto_id`: das Anbindungskonto eines Adapters, das als Erfasser übernommener
--    Statuswechsel im ETB steht. Ein Konto wie das einer Gerätekopplung (`system_rolle`
--    `keiner`, ohne Passwort), angelegt beim ersten Statuswechsel; Listen blenden es aus
--    (`geraet::repo::OHNE_GERAETEKONTEN`). NULL, solange der Adapter nichts gesetzt hat.
-- 2. `divera_fahrzeug`: die Fahrzeuge, die ein Adapter zuletzt aus Divera gelesen hat, mit ihrer
--    Zuordnung zu einem Stammfahrzeug. Nur Kennung, Funkrufname, Typ und der letzte FMS-Status
--    mit Zeitpunkt; Besatzung, Statusnotiz und Position aus Divera werden nicht gespeichert.
--    Ein Divera-Fahrzeug, das in der letzten Antwort fehlte, bleibt mit `in_divera = 0` stehen,
--    damit seine Zuordnung nicht verloren geht. Je Adapter hängt ein Stammfahrzeug an höchstens
--    einem Divera-Fahrzeug.
--
-- Keine Personendaten, nicht gespiegelt, nicht in der API v1. Beide Änderungen sind Anhänge
-- (neue Spalte, neues Blatt), deshalb ohne Marker in der Transaktion von sqlx.

ALTER TABLE adapter ADD COLUMN konto_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL;

CREATE TABLE divera_fahrzeug (
    adapter_id  TEXT    NOT NULL REFERENCES adapter(id) ON DELETE CASCADE,
    -- `id` des Fahrzeugs in Divera
    divera_id   INTEGER NOT NULL,
    -- Funkrufname (`name`) und Typ (`shortname`) wie in Divera
    name        TEXT    NOT NULL,
    typ         TEXT,
    -- ohne ON DELETE: Stammdaten-Fremdschlüssel bleiben NO ACTION (Demo-Löschweg, Guard
    -- demo::schema_tests::kein_fk_kaskadiert_in_stammdaten); ein zugeordnetes Fahrzeug wird
    -- erst nach dem Lösen der Zuordnung löschbar.
    fahrzeug_id INTEGER REFERENCES fahrzeug(id),
    -- letzter FMS-Status (0–9) und sein Zeitpunkt in Divera (Unix-Sekunden)
    fms         INTEGER CHECK (fms IS NULL OR fms BETWEEN 0 AND 9),
    fms_ts      INTEGER,
    in_divera   INTEGER NOT NULL DEFAULT 1 CHECK (in_divera IN (0, 1)),
    gesehen_at  TEXT    NOT NULL,
    PRIMARY KEY (adapter_id, divera_id),
    UNIQUE (adapter_id, fahrzeug_id)
);
CREATE INDEX idx_divera_fahrzeug_fahrzeug ON divera_fahrzeug (fahrzeug_id);
