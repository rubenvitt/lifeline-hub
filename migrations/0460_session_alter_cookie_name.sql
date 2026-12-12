-- LLH-2397 (ADR-0180): Unter TLS heißt das Sitzungs-Cookie `__Host-lifeline_sid`. Eine Sitzung,
-- die es beim Update schon gibt, trägt noch den alten Namen `lifeline_sid`. Bis `alter_name_bis`
-- nimmt der Server sie unter TLS auch unter diesem Namen an und gibt sie als `__Host-` zurück
-- (`auth::cookie_uebergang`). Beim ersten Mal rückt die Frist auf zwei Minuten heran, damit
-- parallel laufende Anfragen derselben Seite durchgehen; danach gilt nur noch der neue Name.
-- Die Frist endet 30 Tage nach dem Update: Eine Bestandssitzung, die bis dahin nicht über TLS
-- kam, gilt nicht mehr (sonst ließe sich eine unbenutzte eigene Alt-Sitzung bis zu ihrem Ablauf
-- anderen zuwerfen). NULL (jede neue Sitzung): nur der Name des Transports.
ALTER TABLE session ADD COLUMN alter_name_bis TEXT;
UPDATE session SET alter_name_bis = datetime('now', '+30 days');
