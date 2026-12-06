-- LLH-2459: Index auf `chat_nachricht_anhang(anhang_id)`. Die Speicherbelegung
-- (`src/speicher_belegung.rs`) fragt je Anhang, ob eine lebende oder irgendeine Chat-Nachricht ihn
-- trägt; ohne Index durchsucht das je Zeile die ganze Tabelle aller Einsätze. Der Primärschlüssel
-- (nachricht_id, anhang_id) hilft dafür nicht. Nebenbei schneller: Sweep verwaister Uploads und
-- die Kaskade beim Löschen eines Anhangs.
CREATE INDEX idx_chat_nachricht_anhang_anhang ON chat_nachricht_anhang (anhang_id);
