-- LLH-2160: letzte Übergabe an der Versand-Anbindung (Spec
-- docs/superpowers/specs/2026-12-10-w9bbx2zw-versand-anbindung-letzte-uebergabe-design.md).
--
-- `letzter_versuch_at`: wann der Lauf den letzten Zustellversuch beansprucht hat
-- (`ausgang::repo::mark_begonnen`, dieselbe Marke wie `versuch_begonnen_at`). Wird nie geleert,
-- auch nicht von „Erneut senden“. Die Ansicht einer Versand-Anbindung nimmt daraus die jüngste
-- abgeschlossene Zeile je Org und Kanal (`load_letzte_uebergabe`).
-- Bestand: nur Übergaben haben einen Zeitpunkt; ältere Fehlschläge bleiben NULL und zählen nicht.

ALTER TABLE ausgang ADD COLUMN letzter_versuch_at TEXT;

UPDATE ausgang SET letzter_versuch_at = uebergeben_at WHERE uebergeben_at IS NOT NULL;

CREATE INDEX idx_ausgang_letzter_versuch ON ausgang(org_id, kanal, letzter_versuch_at);
