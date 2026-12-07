-- ETB-Liste nach Ereigniszeit (LLH-2289): `ORDER BY ereigniszeit, lfd_nr` mit Zeit-Cursor
-- (Row-Value-Vergleich auf `(ereigniszeit, lfd_nr)`). Mit dem Index aus 0004
-- (`einsatz_id, ereigniszeit`) sortiert SQLite den Rest der Ordnung in einem temporären
-- B-Baum über den ganzen Einsatz (`USE TEMP B-TREE FOR LAST TERM OF ORDER BY`). Mit der
-- laufenden Nummer als drittem Schlüssel liest die Seite den Index in Ordnung und hört nach
-- `limit` Zeilen auf, in beiden Richtungen und mit Cursor.
CREATE INDEX idx_etb_einsatz_ereigniszeit_lfd
    ON etb_eintrag (einsatz_id, ereigniszeit, lfd_nr);
