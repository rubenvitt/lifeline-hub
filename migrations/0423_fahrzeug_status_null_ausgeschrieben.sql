-- LLH-2436: Die Vorgabe für FMS-Status 0 wird ausgeschrieben, „0 – Priorisierter Sprechwunsch“
-- statt „0 – Prio. Sprechwunsch“ (Nachzug aus LLH-2279, keine Abkürzungen mit Punkt). Neue
-- Organisationen bekommen das Wort aus `STATUS_STARTLISTE` (src/fahrzeug/mod.rs); hier zieht der
-- Bestand nach, den 0008 oder `bootstrap_admin` mit dem alten Wort befüllt hat.
--
-- Umgeschrieben wird nur eine Zeile, deren Name noch genau die Vorgabe ist, auch eine
-- deaktivierte. Stehen bleibt:
--   - ein Status, den die Organisation umbenannt hat (der Name trifft nicht mehr);
--   - die alte Zeile, wenn die Organisation den neuen Namen schon an einer anderen vergeben hat
--     (UNIQUE(org_id, label));
--   - eine Zeile vom Hub auf einer gekoppelten Instanz: der Schutz-Trigger
--     `fahrzeug_status_schutz_u` (0306) bräche die Migration ab. Sie bekommt den Namen vom Hub,
--     dessen Umbenennung der Trigger `fahrzeug_status_log_u` ins Verteilungslog schreibt.
--
-- Alte ETB-Einträge tragen das Wort als Text ihrer Zeit und bleiben, wie sie sind.
UPDATE fahrzeug_status
SET label = '0 – Priorisierter Sprechwunsch'
WHERE label = '0 – Prio. Sprechwunsch'
  AND NOT EXISTS (
      SELECT 1 FROM fahrzeug_status vergeben
      WHERE vergeben.org_id = fahrzeug_status.org_id
        AND vergeben.label = '0 – Priorisierter Sprechwunsch'
  )
  AND NOT EXISTS (
      SELECT 1 FROM stammdaten_herkunft h
      WHERE h.art = 'fahrzeug_status'
        AND h.org_id = fahrzeug_status.org_id
        AND h.lokaler_schluessel = CAST(fahrzeug_status.id AS TEXT)
  );
