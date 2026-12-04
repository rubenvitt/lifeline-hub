-- LLH-2435: Schreibweise der Zeiten je Versand. Beim Absenden wählbar (Vorgabe die Darstellung
-- des Einsatzes) und hier AUFGELÖST gespeichert: 'taktisch' oder 'datum_uhrzeit', nie „Einsatz“.
-- Betreff und Text stehen als Schnappschuss in dieser Schreibweise; der Kopf des PDFs (Fax und
-- Mail-Anhang) entsteht erst im Lauf und bei „Erneut senden“ und nimmt sie von hier, damit er
-- zum Schnappschuss passt, auch wenn der Einsatz seine Darstellung inzwischen wechselt.
-- NULL: Versand von vor dieser Migration; der Kopf folgt dann wie bisher dem Einsatz.
-- Werte prüft Rust (`Zeitdarstellung`), kein CHECK, wie an den Einstellungen.
ALTER TABLE ausgang ADD COLUMN zeitdarstellung TEXT;
