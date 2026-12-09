-- LLH-2541 (Wahl E1): Eine ganze Einheit samt Untereinheiten lässt sich in einem Schritt entlassen
-- und die entlassende Person nimmt das zehn Minuten lang zurück. Den Vorzustand (Zeitpunkt,
-- Person, je Einheit Über-Einheit und Sprechgruppen, die entlassenen Kräfte, was nicht
-- zurückkommt) hält die Wurzel-Einheit als JSON, wie die Kräfte seit 0437. Die Rücknahme leert
-- ihn. Bestand: NULL (kein Rückweg).
ALTER TABLE einsatz_einheit ADD COLUMN entlassung_vorzustand TEXT;
