-- LLH-2358 (ADR-0140): 1 = die System-Rolle des Kontos hat der Befehl `admin-rolle-vergeben` am
-- Server gesetzt. Die Stammdaten-Übernahme vom Hub lässt sie dann stehen
-- (`instanz::stammdaten::uebernehmen`); alle übrigen Felder kommen weiter vom Hub. Aufgehoben, sobald
-- die Benutzerverwaltung die System-Rolle ändert (`routes::benutzer`). Default 0: Bestandskonten
-- folgen dem Hub wie bisher.
ALTER TABLE benutzer ADD COLUMN system_rolle_am_server INTEGER NOT NULL DEFAULT 0
    CHECK (system_rolle_am_server IN (0, 1));
