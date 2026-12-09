-- LLH-2552 (Entwurf docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md,
-- Teil 4): die Zuweisung der Leitstelle am Transportstand. `zielklinik` ist die Antwort, welches
-- Krankenhaus den Patienten nimmt (Text, aus dem Katalog „Externe Stellen“ vorgeschlagen oder
-- frei), noch kein Verbleib; der Verbleib „Transport“ übernimmt sie später als Ziel. Die Länge
-- prüft der Server (`person::ZIELKLINIK_MAX`), wie beim Ziel des Verbleibs ohne CHECK.
--
-- `person_transport` bleibt anhängend (0219): jede Zeile ist ein voller Stand, die neue Spalte ist
-- wie die übrigen einzeln leer. Rein additiv, nullable, kein Backfill.
ALTER TABLE person_transport ADD COLUMN zielklinik TEXT;

-- Cache des jüngsten Stands an der Person wie Priorität, Art, Fachrichtung und PZC (0219, 0450):
-- die Ansicht „Anmeldung“ der Betroffenenliste zeigt die Zielklinik, ohne den Verlauf zu lesen.
ALTER TABLE einsatz_person ADD COLUMN transport_zielklinik TEXT;

-- Die Marke „aus Sichtung“ der Dringlichkeit (0450) stand bisher nur im Verlauf. „Ziel eintragen“
-- in der Anmeldung sendet einen vollen Stand aus dem Cache der Liste; ohne die Marke dort fiele
-- sie still weg. Nachgezogen aus dem jüngsten Stand, in der Folge von
-- `person::transport_repo::transportfolge!` (Erfassungszeit, dann id).
ALTER TABLE einsatz_person ADD COLUMN transport_pzc_dringlichkeit_aus_sk INTEGER
    CHECK (transport_pzc_dringlichkeit_aus_sk IN (0, 1));

UPDATE einsatz_person
   SET transport_pzc_dringlichkeit_aus_sk = (
       SELECT t.pzc_dringlichkeit_aus_sk FROM person_transport t
        WHERE t.einsatz_id = einsatz_person.einsatz_id AND t.person_id = einsatz_person.id
        ORDER BY t.zeitpunkt_at DESC, t.id DESC LIMIT 1)
 WHERE transport_pzc_dringlichkeit IS NOT NULL;
