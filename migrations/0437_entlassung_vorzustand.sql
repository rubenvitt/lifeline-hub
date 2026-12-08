-- LLH-2325: Der Vorzustand eines Entlassens (Person, Fahrzeug, Material) liegt an der Zeile,
-- nicht nur in der Antwort an den Client. So bleibt „Rückgängig“ die ganze Rücknahmefrist an der
-- Zeile im Block „Entlassen“ erreichbar, auch nach dem Hinweis, nach einem Neuladen und an einem
-- zweiten Gerät derselben Person. JSON wie die Antwort von `…/stand-down` (`vorzustand`).
-- Das Entlassen schreibt sie, jedes Beenden, erneute Disponieren und die Rücknahme leeren sie.
-- Bestand: NULL (kein Rückweg an der Zeile).
ALTER TABLE einsatz_personal ADD COLUMN entlassung_vorzustand TEXT;
ALTER TABLE einsatz_fahrzeug ADD COLUMN entlassung_vorzustand TEXT;
ALTER TABLE einsatz_material ADD COLUMN entlassung_vorzustand TEXT;
