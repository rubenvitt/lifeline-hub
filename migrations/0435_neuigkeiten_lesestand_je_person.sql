-- Lesestand der Neuigkeiten je Person statt je Server (LLH-2286).
--
-- Bisher galt `instanz_versionsstand.gelesen_bis` für alle Personen: wer las, nahm den Hinweis
-- allen anderen weg. Ab jetzt steht der Lesestand im Benutzer-Einstellungsfach unter dem
-- Schlüssel `neuigkeiten_gelesen_bis` (src/benutzer_einstellungen/mod.rs). Diese Migration
-- übernimmt den bisherigen Stand der Instanz für jede bestehende Person: niemand verliert einen
-- ungelesenen Hinweis, niemand bekommt einen neuen. Wer später dazukommt und keinen Eintrag hat,
-- gilt als gelesen bis zur zuletzt gestarteten Version (src/versionsstand/mod.rs).
--
-- Die Spalte `gelesen_bis` bleibt stehen; der Server liest sie nicht mehr.
INSERT OR IGNORE INTO benutzer_einstellungen (benutzer_id, schluessel, wert, geaendert_at)
SELECT b.id, 'neuigkeiten_gelesen_bis', v.gelesen_bis, datetime('now')
FROM benutzer b
CROSS JOIN instanz_versionsstand v
WHERE v.id = 1 AND v.gelesen_bis IS NOT NULL;
