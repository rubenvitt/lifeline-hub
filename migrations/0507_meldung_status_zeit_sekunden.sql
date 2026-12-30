-- Zeitstempel gesichtet/in Bearbeitung im kanonischen Format (Nachzug zu LLH-2724, alpha-rot).
--
-- 0503 schrieb beim Statuswechsel `strftime('%Y-%m-%d %H:%M:%f')`, also mit Millisekunden. Das
-- kanonische Format ist `YYYY-MM-DD HH:MM:SS` (`zeit::ist_gespeicherter_zeitpunkt`); die
-- Spiegel-Prüfung verwirft andere Werte, die Spalten kämen am Hub also leer an. Der Trigger
-- schreibt jetzt `datetime('now')`. Fällt „gesichtet“ in dieselbe Sekunde wie ein Sprung der
-- Übungsuhr, klemmt die Auswertung den Stempel (`uebung::auswertung::regeln::folge`).
-- Schon geschriebene Werte mit Millisekunden werden auf Sekunden gekürzt.
--
-- Abgesichert von db::tests::migration_0507_meldung_status_zeit_sekunden.
DROP TRIGGER meldung_status_zeit_u;

CREATE TRIGGER meldung_status_zeit_u AFTER UPDATE OF status, bearbeiter_id ON meldung
WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme)
     AND ((NEW.gesichtet_at IS NULL AND NEW.status <> 'neu')
          OR (NEW.bearbeitung_at IS NULL
              AND ((NEW.status = 'in_bearbeitung' AND OLD.status IS NOT 'in_bearbeitung')
                   OR (NEW.bearbeiter_id IS NOT NULL
                       AND OLD.bearbeiter_id IS NOT NEW.bearbeiter_id))))
BEGIN
    UPDATE meldung SET
        gesichtet_at = COALESCE(gesichtet_at,
            CASE WHEN NEW.status <> 'neu' THEN datetime('now') END),
        bearbeitung_at = COALESCE(bearbeitung_at,
            CASE WHEN (NEW.status = 'in_bearbeitung' AND OLD.status IS NOT 'in_bearbeitung')
                      OR (NEW.bearbeiter_id IS NOT NULL
                          AND OLD.bearbeiter_id IS NOT NEW.bearbeiter_id)
                 THEN datetime('now') END)
    WHERE id = NEW.id;
END;

UPDATE meldung SET gesichtet_at = substr(gesichtet_at, 1, 19) WHERE length(gesichtet_at) > 19;
UPDATE meldung SET bearbeitung_at = substr(bearbeitung_at, 1, 19)
WHERE length(bearbeitung_at) > 19;
