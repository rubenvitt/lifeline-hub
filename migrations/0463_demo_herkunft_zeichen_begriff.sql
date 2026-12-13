-- LLH-2579: Die Übungslage bringt einen eigenen Zeichenbegriff der Organisation mit („GW-San“),
-- damit Schnellwahl und Stammdaten ihn zeigen. `demo_herkunft.tabelle` kennt dafür
-- `zeichen_begriff` (Wire-Wert von `demo::DemoStammdatenArt::ZeichenBegriff`). Das Entfernen
-- löscht ihn wie die übrigen mitgebrachten Katalogeinträge (`demo::entfernen`).
--
-- Blatt-Umbau wie 0447: `demo_herkunft` ist Blatt, das DROP löst keine Kaskade aus, also ohne
-- `-- no-transaction` (`migrations/AGENTS.md`, „Tabellenumbau“).
-- Abgesichert von db::tests::migration_0463_baut_demo_herkunft_mit_zeichen_begriff_neu.

CREATE TABLE demo_herkunft_neu (
    import_id    INTEGER NOT NULL REFERENCES demo_import(id) ON DELETE CASCADE,
    tabelle      TEXT    NOT NULL CHECK (tabelle IN ('fahrzeug', 'personal', 'material', 'einheit_vorlage', 'schichtmodell', 'planung', 'konto', 'qualifikation', 'fahrzeug_status', 'zeichen_begriff')),
    datensatz_id INTEGER NOT NULL,
    PRIMARY KEY (tabelle, datensatz_id)
);

INSERT INTO demo_herkunft_neu (import_id, tabelle, datensatz_id)
    SELECT import_id, tabelle, datensatz_id FROM demo_herkunft;

DROP TABLE demo_herkunft;

ALTER TABLE demo_herkunft_neu RENAME TO demo_herkunft;
