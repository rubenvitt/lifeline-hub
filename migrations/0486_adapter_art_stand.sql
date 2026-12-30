-- LLH-1195 Postfach: was eine Adapterart zwischen ihren Läufen behält (JSON, Form gehört der Art).
-- Die Anbindung „Postfach“ hält hier Cursor (UIDVALIDITY und letzte UID), die übernommenen Mails
-- für das Markieren im nächsten Lauf und die Zählung abgewiesener Mails. Gelesen vor dem Abruf
-- (`AbrufKontext::art_stand`), geschrieben von der Übernahme in der Transaktion des Laufs.
-- NULL: kein Stand (der erste Lauf setzt die Basis).
ALTER TABLE adapter ADD COLUMN art_stand TEXT;
