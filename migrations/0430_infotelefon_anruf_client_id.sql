-- LLH-2494: Ein Anruf am Informationstelefon lässt sich ohne Netz vormerken (Entwurf LLH-2315,
-- Paket D). Er trägt denselben stabilen Idempotenzschlüssel wie Meldung, Person (0098) und
-- Nachforderung (0274): `apiSend` meldet Zeitlimit und Leitungsabbruch als Netzfehler, auch wenn
-- der Server schon gespeichert hat; ein erneuter Versuch mit derselben client_id liefert dann den
-- bestehenden Anruf, statt einen zweiten anzulegen.
--
-- NULL bleibt für ältere Clients und alle Bestandszeilen erlaubt; der partielle Index
-- dedupliziert nur Zeilen mit Schlüssel, je Einsatz.
ALTER TABLE infotelefon_anruf ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX idx_infotelefon_anruf_client_id
    ON infotelefon_anruf(einsatz_id, client_id)
    WHERE client_id IS NOT NULL;
