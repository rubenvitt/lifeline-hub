-- LLH-2183 (INST-09): Herkunft jedes ausgeführten Antrags beim Führer. Eine Prüfspur, welche
-- gekoppelte Instanz eine Erfassung beantragt hat und als welches Konto sie lief.
--
-- Entwurf: docs/superpowers/specs/2026-11-30-esaic10f-gegenstelle-bestimmt-zu-viel-design.md
-- (Entscheidung 3). Kein Fremdschlüssel auf `instanz_kopplung`: die Spur überlebt das Ende der
-- Kopplung, deshalb Kennung, Name und Art des Gegenübers als Kopie. Nicht gespiegelt; sie endet
-- mit dem Einsatz.

CREATE TABLE spiegel_antrag_herkunft (
    id                  INTEGER PRIMARY KEY,
    einsatz_id          INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    art                 TEXT NOT NULL,
    ergebnis_art        TEXT,
    ergebnis_schluessel TEXT,
    benutzer_id         INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    gegenueber_kennung  TEXT NOT NULL,
    gegenueber_name     TEXT NOT NULL,
    kopplung_art        TEXT NOT NULL CHECK (kopplung_art IN ('standard', 'vor_ort')),
    fremde_antrag_id    INTEGER NOT NULL,
    ausgefuehrt_at      TEXT NOT NULL
);

CREATE INDEX idx_spiegel_antrag_herkunft_einsatz ON spiegel_antrag_herkunft(einsatz_id);
