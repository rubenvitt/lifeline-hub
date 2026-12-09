-- LLH-2550 (Entwurf docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md,
-- Teil 1): der Patientenzuweisungscode am Transportstand. Gespeichert werden Rückmeldeindikation
-- (drei Ziffern), Behandlungsdringlichkeit (1 Notfall, 2 stationär, 3 ambulant), die Kennung der
-- PZC-Liste, aus der die Indikation stammt (`src/person/pzc/listen/`, geprüft in Rust), und ob die
-- Dringlichkeit der unveränderte Vorschlag aus der Sichtung war. Das Alter steht nicht hier: es
-- wird beim Anzeigen aus der Person gerechnet, eine Korrektur des Alters ändert den Code mit.
--
-- `person_transport` bleibt anhängend (0219): jede Zeile ist ein voller Stand, die neuen Spalten
-- sind wie die übrigen einzeln leer. Rein additiv, alle nullable, kein Backfill.
ALTER TABLE person_transport ADD COLUMN pzc_indikation TEXT
    CHECK (pzc_indikation GLOB '[0-9][0-9][0-9]');
ALTER TABLE person_transport ADD COLUMN pzc_dringlichkeit INTEGER
    CHECK (pzc_dringlichkeit IN (1, 2, 3));
ALTER TABLE person_transport ADD COLUMN pzc_liste TEXT;
ALTER TABLE person_transport ADD COLUMN pzc_dringlichkeit_aus_sk INTEGER
    CHECK (pzc_dringlichkeit_aus_sk IN (0, 1));

-- Cache des jüngsten Stands an der Person wie Priorität, Art und Fachrichtung (0219): die
-- Betroffenenliste zeigt den Code in der Spalte „PZC“, ohne den Verlauf zu lesen.
ALTER TABLE einsatz_person ADD COLUMN transport_pzc_indikation TEXT
    CHECK (transport_pzc_indikation GLOB '[0-9][0-9][0-9]');
ALTER TABLE einsatz_person ADD COLUMN transport_pzc_dringlichkeit INTEGER
    CHECK (transport_pzc_dringlichkeit IN (1, 2, 3));
ALTER TABLE einsatz_person ADD COLUMN transport_pzc_liste TEXT;
