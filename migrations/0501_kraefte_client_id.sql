-- LLH-2695: Person, Fahrzeug und Material im Einsatz anlegen und einen Posten teilen tragen
-- denselben stabilen Idempotenzschlüssel wie Nachforderung (0274) und Schaden (0431). Bricht
-- die Verbindung ab, nachdem der Server geschrieben hat, liefert der zweite Druck mit derselben
-- client_id die bestehende Zeile, statt noch einmal anzulegen bzw. zu teilen. Beim Teilen trägt
-- die abgeteilte Zeile den Schlüssel, bei einer wieder aufgenommenen Stamm-Kraft deren Zeile.
--
-- NULL bleibt für ältere Clients, serverinterne Aufrufer und alle Bestandszeilen erlaubt; der
-- partielle Index dedupliziert nur Zeilen mit Schlüssel.
ALTER TABLE einsatz_personal ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX idx_einsatz_personal_client_id
    ON einsatz_personal(einsatz_id, client_id)
    WHERE client_id IS NOT NULL;

ALTER TABLE einsatz_fahrzeug ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX idx_einsatz_fahrzeug_client_id
    ON einsatz_fahrzeug(einsatz_id, client_id)
    WHERE client_id IS NOT NULL;

ALTER TABLE einsatz_material ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX idx_einsatz_material_client_id
    ON einsatz_material(einsatz_id, client_id)
    WHERE client_id IS NOT NULL;
