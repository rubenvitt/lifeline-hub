-- Meldung ↔ Auftrag an beiden Enden (LLH-2411).
-- `auftrag_verknuepft_at`: gesetzt, wenn eine Meldung nachträglich mit einem bestehenden Auftrag
-- verknüpft wurde (PUT …/reports/{mid}/task); leer, wenn der Auftrag aus ihr erteilt wurde. Nur
-- eine nachträgliche Verknüpfung lässt sich wieder lösen. Bestand: alle Verknüpfungen sind erteilt.
ALTER TABLE meldung ADD COLUMN auftrag_verknuepft_at TEXT;

-- Der Auftrag liest seine Meldung über diesen Verweis (AuftragAnzeige.meldung_id).
CREATE INDEX IF NOT EXISTS idx_meldung_auftrag_id ON meldung(auftrag_id);
