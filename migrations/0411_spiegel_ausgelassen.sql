-- LLH-2346: Zeilen, die ein Spiegel ausgelassen hat (Nachzug zu LLH-2339 und LLH-1630). Rein
-- additiv, nicht gespiegelt.
--
-- Eine neue Zeile ohne gültigen Pflicht-Zeitpunkt, eine von der Datenbank abgelehnte geprüfte
-- Zeile und eine Zeile „zu groß“ legt der Spiegel nicht an; der Stand rückt über sie hinweg, ein
-- haftender Hinweis bleibt. Hier merkt er sich die Zeile. Eine Zeile, die auf sie verweist, hält
-- den Stand dann nicht fest, sondern trägt ihren Stand in `nachholen_ab` ein (der kleinste zählt).
-- Kommt die ausgelassene Zeile gültig an, fällt der Eintrag weg, und der Spiegel setzt seinen
-- Stand vor `nachholen_ab` zurück: Der nächste Abgleich bringt die abhängigen Zeilen erneut.
-- Endet der Spiegel, enden seine Einträge.
CREATE TABLE spiegel_ausgelassen (
    einsatz_id         INTEGER NOT NULL REFERENCES einsatz_spiegel(einsatz_id) ON DELETE CASCADE,
    art                TEXT NOT NULL,
    fremder_schluessel TEXT NOT NULL,
    nachholen_ab       INTEGER,
    PRIMARY KEY (einsatz_id, art, fremder_schluessel)
);
