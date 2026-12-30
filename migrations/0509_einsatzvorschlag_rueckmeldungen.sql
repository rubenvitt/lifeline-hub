-- LLH-2739 Divera: Rückmeldungen am Alarm als Zahl. JSON in der Form von
-- `alarmuebernahme::divera::zaehlung::Rueckmeldungen` (je Rückmeldestatus die Anzahl, dazu
-- beantwortet, alarmiert und der Zeitpunkt der letzten Änderung). Keine Benutzer-ID, kein Name,
-- keine Notiz: der Adapter zählt beim Abruf und verwirft die Einträge. Nur der Divera-Adapter mit
-- eingeschalteter Zählung schreibt sie, solange der Alarm in Divera offen ist.
-- NULL: keine Zählung.
ALTER TABLE einsatzvorschlag ADD COLUMN rueckmeldungen TEXT;
