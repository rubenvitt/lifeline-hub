-- LLH-2495: Ein Schaden lässt sich ohne Netz anlegen (Offline-Warteschlange). Er trägt denselben
-- stabilen Idempotenzschlüssel wie Eintreffen (0207), Nachforderung (0274), Person und Meldung:
-- `apiSend` meldet Zeitlimit und Leitungsabbruch als Netzfehler, auch wenn der Server schon
-- gespeichert hat; ein erneuter Versuch mit derselben client_id liefert den bestehenden Schaden.
--
-- NULL bleibt für ältere Clients, Demo-Import und alle Bestandszeilen erlaubt; der partielle Index
-- dedupliziert nur Zeilen mit Schlüssel.
ALTER TABLE einsatz_schaden ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX idx_einsatz_schaden_client_id
    ON einsatz_schaden(einsatz_id, client_id)
    WHERE client_id IS NOT NULL;
