-- LLH-2495 (ADR-0166): Zeitpunkt der letzten Wiederöffnung einer Erinnerung, gesetzt von der
-- Rücknahme (`wieder_oeffnen_tx`) und der Rücknahme einer Auto-Frist (`oeffne_letzte_auto_tx`).
-- Ein vorgemerkter Abschluss, dessen Erfassungszeit davor liegt, wird damit abgelehnt: er gilt
-- einem Stand, den es nach der Wiederöffnung nicht mehr gibt. NULL = nie wieder geöffnet.
ALTER TABLE erinnerung ADD COLUMN wieder_geoeffnet_at TEXT;
