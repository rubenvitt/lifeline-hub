-- LLH-2378: feste Kennung je Konto (ADR-0179). `benutzer.id` ist `INTEGER PRIMARY KEY` ohne
-- AUTOINCREMENT und wird wiedervergeben, sobald das Konto mit der höchsten ID gelöscht ist
-- (Archiv-Platzhalter) oder eine ältere Sicherung zurückkommt. Die Speicherkennung aus
-- `/api/auth/me` rechnet diese Kennung ein, damit der Browserspeicher Konten gleicher ID trennt.
--
-- Zufällig (UUID v4), nie geändert, verlässt den Server nie im Klartext. Ein Trigger setzt sie
-- für jedes neue Konto, damit kein INSERT im Code sie kennen muss.
ALTER TABLE benutzer ADD COLUMN konto_kennung TEXT;

UPDATE benutzer
SET konto_kennung = lower(
    hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2)
    || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2)
    || '-' || hex(randomblob(6))
)
WHERE konto_kennung IS NULL;

CREATE UNIQUE INDEX idx_benutzer_konto_kennung ON benutzer(konto_kennung);

CREATE TRIGGER benutzer_konto_kennung_setzen
AFTER INSERT ON benutzer
WHEN NEW.konto_kennung IS NULL
BEGIN
    UPDATE benutzer
    SET konto_kennung = lower(
        hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2)
        || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2)
        || '-' || hex(randomblob(6))
    )
    WHERE id = NEW.id;
END;
