-- Profil der Helfergerät-Anmeldung an der Kopplung (Zunder LLH-2391, ADR-0153).
-- Nur bei einer Helfer-Kopplung gesetzt: Qualifikationen (kommagetrennt) und Telefon, die die
-- Kraft selbst einträgt, das Helfergerät, von dem die Anmeldung kommt, und ob sie geortet
-- werden will. Der Bestand wurde immer geortet, daher 1.

ALTER TABLE geraet_kopplung ADD COLUMN qualifikationen TEXT;
ALTER TABLE geraet_kopplung ADD COLUMN telefon TEXT;
ALTER TABLE geraet_kopplung ADD COLUMN helfer_geraet_id INTEGER
    REFERENCES helfer_geraet(id) ON DELETE SET NULL;
ALTER TABLE geraet_kopplung ADD COLUMN ortung_gewuenscht INTEGER NOT NULL DEFAULT 1
    CHECK (ortung_gewuenscht IN (0, 1));

CREATE INDEX idx_geraet_kopplung_helfer_geraet ON geraet_kopplung (helfer_geraet_id);
