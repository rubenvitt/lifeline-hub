-- LLH-2154 (Design-Doc docs/superpowers/specs/2026-11-27-fxopkzab-helfer-auftrag-ablauf-design.md):
-- Annehmen, Ablehnen und Erledigt je Empfängerzeile, wie die Quittung (ADR-0111: kein eigener
-- Speicher). Additiv per ADD COLUMN; alte Zeilen bleiben ohne Angaben.
--   angenommen_at/_von_id  Annahme (schließt die Quittung ein)
--   abgelehnt_at/_von_id   Ablehnung, dazu der freiwillige Grund
--   erledigt_at/_von_id    Erledigt-Meldung der Zeile, dazu die freiwillige Rückmeldung
ALTER TABLE auftrag_empfaenger ADD COLUMN angenommen_at TEXT;
ALTER TABLE auftrag_empfaenger ADD COLUMN angenommen_von_id INTEGER REFERENCES benutzer(id);
ALTER TABLE auftrag_empfaenger ADD COLUMN abgelehnt_at TEXT;
ALTER TABLE auftrag_empfaenger ADD COLUMN abgelehnt_von_id INTEGER REFERENCES benutzer(id);
ALTER TABLE auftrag_empfaenger ADD COLUMN ablehnungsgrund TEXT;
ALTER TABLE auftrag_empfaenger ADD COLUMN erledigt_at TEXT;
ALTER TABLE auftrag_empfaenger ADD COLUMN erledigt_von_id INTEGER REFERENCES benutzer(id);
ALTER TABLE auftrag_empfaenger ADD COLUMN rueckmeldung TEXT;
