-- LLH-2743: zweite Frist am Auftrag, „Erledigen bis“ (UTC, Format wie `frist_at`). `frist_at`
-- bleibt die Quittierfrist. Überfällig ist ein Auftrag nach Ablauf dieser Frist, solange er weder
-- vollzogen noch abgenommen ist. NULL: keine Erledigungsfrist.
ALTER TABLE auftrag ADD COLUMN erledigungsfrist_at TEXT;
