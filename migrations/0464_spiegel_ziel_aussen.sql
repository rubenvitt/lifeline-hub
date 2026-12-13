-- LLH-2586: Wie viele Empfänger der Zusammenfassung eines Lagevortrags zur Information ein Spiegel
-- für den Einsatz hat (gültige Links des Lagebilds für Externe der Stufe „Lagebild“, aktive
-- Anbindungen mit „Lage lesen“). Der Spiegel nennt sie mit seinem Stand; NULL = nicht gemeldet
-- (älteres Gegenüber oder vor dem ersten Abgleich).
ALTER TABLE spiegel_ziel ADD COLUMN aussen_links INTEGER;
ALTER TABLE spiegel_ziel ADD COLUMN aussen_monitore INTEGER;
