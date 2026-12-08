-- LLH-2526: Lesen je Modul ist ein Recht (`module:<modul>:read`, Katalogstand 2).
--
-- Entwurf: docs/superpowers/specs/2026-12-08-ssymsi7f-lesen-je-modul-design.md (§4).
--
-- Bis hier las jede Rolle alle Module, ohne dass es in der Rechtemenge stand. Damit niemand durch
-- das Update etwas verliert, bekommen alle eigenen Rollen und alle Abzüge eigener Rollen an
-- Mitgliedschaften `read` für die 32 ausblendbaren Module dieses Stands. `katalog_stand` der
-- Rollen bleibt bewusst stehen: Die Seite „Einsatzrollen“ markiert das neue Recht, bis jemand die
-- Rolle bestätigt. Mitgliedschaften mit mitgelieferter Rolle (`rechte` NULL) lesen nach dem Code
-- alle Module und bleiben unberührt.
--
-- Auch Spiegel-Zeilen werden ergänzt: Der Merker `spiegel_uebernahme` lässt die Schutz-Trigger
-- schreiben (wie die Übernahme selbst) und steht nur in dieser Transaktion. Am Führer legt der
-- Trigger `einsatz_mitgliedschaft_spiegellog_u` die geänderten Zeilen neu ins Log, damit ein
-- Spiegel sie mit Lesen bekommt. Abgesichert von db::tests::migration_0443_*.

CREATE TEMP TABLE lesen_0443 (k TEXT NOT NULL);
INSERT INTO lesen_0443 (k) VALUES
    ('module:ueberblick:read'),
    ('module:etb:read'),
    ('module:einsatzabschnitte:read'),
    ('module:auftraege:read'),
    ('module:lagebesprechung:read'),
    ('module:dokumente:read'),
    ('module:kraefteuebersicht:read'),
    ('module:einheiten:read'),
    ('module:personal:read'),
    ('module:fahrzeuge:read'),
    ('module:material:read'),
    ('module:verpflegung:read'),
    ('module:bereitstellungsraeume:read'),
    ('module:nachforderungen:read'),
    ('module:abloesung:read'),
    ('module:personen:read'),
    ('module:unfallhilfsstellen:read'),
    ('module:evakuierung:read'),
    ('module:betreuung:read'),
    ('module:tiere:read'),
    ('module:schaeden:read'),
    ('module:lage-dashboard:read'),
    ('module:lagekarte:read'),
    ('module:lageberichte:read'),
    ('module:gefahrenzonen:read'),
    ('module:wetter-pegel:read'),
    ('module:lagemeldungen:read'),
    ('module:chat:read'),
    ('module:erinnerungen:read'),
    ('module:meldungen:read'),
    ('module:fernmeldewesen:read'),
    ('module:infotelefon:read');

UPDATE einsatzrolle SET rechte = (
    SELECT json_group_array(k) FROM (
        SELECT value AS k FROM json_each(einsatzrolle.rechte)
        UNION
        SELECT k FROM lesen_0443
        ORDER BY k
    )
);

INSERT OR IGNORE INTO spiegel_uebernahme (id) VALUES (1);

UPDATE einsatz_mitgliedschaft SET rechte = (
    SELECT json_group_array(k) FROM (
        SELECT value AS k FROM json_each(einsatz_mitgliedschaft.rechte)
        UNION
        SELECT k FROM lesen_0443
        ORDER BY k
    )
)
WHERE rechte IS NOT NULL;

DELETE FROM spiegel_uebernahme;

DROP TABLE lesen_0443;
