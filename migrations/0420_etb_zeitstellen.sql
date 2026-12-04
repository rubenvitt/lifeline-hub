-- LLH-2434 (LLH-2278 PR 2, Entwurf /mnt/project-files/LLH-2278/entwurf-2.md): Zeitstellen als
-- Beilage zu Servertexten. Ein automatischer ETB-Eintrag behält seinen Wortlaut in der
-- Schreibweise des Einsatzes; dazu stehen die Stellen seiner Zeiten (Anfang und Länge in
-- UTF-16-Einheiten, Rolle, Wert) als JSON-Liste, damit die Oberfläche sie in der Wahl am Gerät
-- neu schreibt. NULL: keine Zeit im Text, ein Eintrag von Hand oder ein Alteintrag (E4).
ALTER TABLE etb_eintrag ADD COLUMN zeitstellen TEXT;
