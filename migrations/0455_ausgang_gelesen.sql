-- LLH-2159: Threema meldet über den Callback des Gateways, dass eine Nachricht empfangen bzw.
-- gelesen wurde. „Empfangen“ setzt den bestehenden Zustand `zugestellt` (mit `zugestellt_at`),
-- „gelesen“ ist eine Angabe am Versand, kein eigener Zustand (sonst Tabellenumbau für den CHECK).
ALTER TABLE ausgang ADD COLUMN gelesen_at TEXT;

-- Die Bestätigung nennt Nachrichten-IDs; ältere Zeilen können sie großgeschrieben tragen.
CREATE INDEX idx_ausgang_teil_event_id ON ausgang_teil (lower(event_id));
