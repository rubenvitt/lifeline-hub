-- Zahl offener Einsatzvorschläge am Hub, je Org-Zuordnung (Zunder LLH-1679, ADR-0202).
--
-- - instanz_kopplung_org.hub_vorschlaege_offen: an der meldenden Seite einer Standardkopplung die
--   Zahl offener Einsatzvorschläge (ohne Probealarme), die der Hub mit seiner letzten
--   Meldeantwort für diese Org nannte. NULL = unbekannt: ein älterer Hub nennt sie nicht, oder
--   seit dem Update kam noch keine Antwort. Inhalte der Vorschläge reisen nie.

ALTER TABLE instanz_kopplung_org ADD COLUMN hub_vorschlaege_offen INTEGER
    CHECK (hub_vorschlaege_offen IS NULL OR hub_vorschlaege_offen >= 0);
