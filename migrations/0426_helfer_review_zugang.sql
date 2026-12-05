-- Review-Zugang der Helfer-App (Zunder LLH-2405, ADR-0158).
--
-- `helfer_einladung.review_zugang`: 1 an der Einladung, die der Server mit dem Startschalter
-- `--review-zugang-code` selbst hält (ohne Ablauf, Anmeldungen darüber bestätigt er ohne
-- Einsatzleitung). Die Marke setzt nur `helfer::review_zugang`, keine Route. Ein Einsatz mit
-- einer solchen Einladung, auch einer widerrufenen, ist ein Review-Einsatz und verlässt die
-- Instanz nicht (`einsatz::verlaesst_instanz_sql!`). Die Tabelle wird nicht gespiegelt.

ALTER TABLE helfer_einladung
    ADD COLUMN review_zugang INTEGER NOT NULL DEFAULT 0 CHECK (review_zugang IN (0, 1));
