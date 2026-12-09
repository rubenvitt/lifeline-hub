-- LLH-2533 (ADR-0174): Eine Übungslage bringt fehlende Katalogeinträge selbst mit, etwa die
-- Qualifikationen der Rettungshundeführer und die Einheitenstatus „Suche“ und „Pause“.
-- `demo_herkunft.tabelle` kennt dafür `qualifikation` und `fahrzeug_status` (Wire-Werte von
-- `demo::DemoStammdatenArt::Qualifikation` und `::Einheitenstatus`). Das Entfernen löscht sie
-- wie die Stammdaten, solange nichts anderes sie nutzt (`demo::entfernen`).
--
-- Blatt-Umbau wie 0429: `demo_herkunft` ist Blatt, das DROP löst keine Kaskade aus, also ohne
-- `-- no-transaction` (`migrations/AGENTS.md`, „Tabellenumbau“).
-- Abgesichert von db::tests::migration_0447_baut_demo_herkunft_mit_katalog_neu.

CREATE TABLE demo_herkunft_neu (
    import_id    INTEGER NOT NULL REFERENCES demo_import(id) ON DELETE CASCADE,
    tabelle      TEXT    NOT NULL CHECK (tabelle IN ('fahrzeug', 'personal', 'material', 'einheit_vorlage', 'schichtmodell', 'planung', 'konto', 'qualifikation', 'fahrzeug_status')),
    datensatz_id INTEGER NOT NULL,
    PRIMARY KEY (tabelle, datensatz_id)
);

INSERT INTO demo_herkunft_neu (import_id, tabelle, datensatz_id)
    SELECT import_id, tabelle, datensatz_id FROM demo_herkunft;

DROP TABLE demo_herkunft;

ALTER TABLE demo_herkunft_neu RENAME TO demo_herkunft;
