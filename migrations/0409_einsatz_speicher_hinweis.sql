-- LLH-2238: Merker je Einsatz für den Hinweis „Viel Speicher belegt“ (`speicher::hinweis_pruefen`).
-- Bisher sperrte die lokale Zeile `benachrichtigung` der Art `speicher_kontingent` einen weiteren
-- Hinweis. Ohne lokale Einsatzleitung reist der Hinweis nur zum Hub, lokal entsteht keine Zeile,
-- und jeder weitere Upload über der Grenze löste einen neuen aus. Der Merker hält fest, wann der
-- letzte Hinweis ging, gleich über welchen Weg; höchstens einer je Einsatz in 24 h.
-- Nicht gespiegelt; er endet mit dem Einsatz.
CREATE TABLE einsatz_speicher_hinweis (
    einsatz_id  INTEGER PRIMARY KEY REFERENCES einsatz(id) ON DELETE CASCADE,
    gemeldet_at TEXT    NOT NULL
);
