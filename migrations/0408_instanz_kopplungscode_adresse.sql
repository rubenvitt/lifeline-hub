-- LLH-2233: Ein Standardcode gilt nur für die Adresse, unter der die andere Instanz die
-- ausstellende erreicht; die signierte Einlöse-Antwort nennt sie. Ein Code „vor Ort“ trägt keine
-- (NULL), sein gepinntes Zertifikat trägt die Kopplung (ADR-0029).
ALTER TABLE instanz_kopplungscode ADD COLUMN adresse TEXT;
