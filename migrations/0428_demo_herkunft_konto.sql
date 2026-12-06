-- LLH-2316 (ADR-0164): Übungskonten tragen die Demo-Marke. `demo_herkunft.tabelle` kennt dafür
-- `konto` (Wire-Wert von `demo::DemoStammdatenArt::Konto`). Anders als die Stammdaten löscht das
-- Entfernen ein Konto nicht, es deaktiviert es und lässt die Marke stehen (`demo::entfernen`).
--
-- Blatt-Umbau wie 0296: `demo_herkunft` ist Blatt, das DROP löst keine Kaskade aus, also ohne
-- `-- no-transaction` (`migrations/AGENTS.md`, „Tabellenumbau“).
-- Abgesichert von db::tests::migration_0428_baut_demo_herkunft_mit_konto_neu.

CREATE TABLE demo_herkunft_neu (
    import_id    INTEGER NOT NULL REFERENCES demo_import(id) ON DELETE CASCADE,
    tabelle      TEXT    NOT NULL CHECK (tabelle IN ('fahrzeug', 'personal', 'material', 'einheit_vorlage', 'schichtmodell', 'planung', 'konto')),
    datensatz_id INTEGER NOT NULL,
    PRIMARY KEY (tabelle, datensatz_id)
);

INSERT INTO demo_herkunft_neu (import_id, tabelle, datensatz_id)
    SELECT import_id, tabelle, datensatz_id FROM demo_herkunft;

DROP TABLE demo_herkunft;

ALTER TABLE demo_herkunft_neu RENAME TO demo_herkunft;
