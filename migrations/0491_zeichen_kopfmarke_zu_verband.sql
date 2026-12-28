-- LLH-2735: Umstieg auf @einsatzzeichen 8.0. Die Bibliothek kennt die technische Kopfmarke
-- (`spec.technicalHeadMark`) nicht mehr und lehnt eine Beschreibung mit dem Feld als „unbekannt“
-- ab (ESZ-165); der Server prüft gegen die daraus erzeugte Werteliste und täte dasselbe. Dieselbe
-- Zeichnung liefert die Gliederung: `single-vertical-bar` wird `unitGrouping = verband-i`,
-- `double-vertical-bar` wird `verband-ii`. Trägt ein Zeichen schon eine Gliederung, bleibt sie,
-- und nur die Kopfmarke fällt weg (beide zeichnen in dieselbe Kopfzone).
--
-- Betroffen sind alle Tabellen mit einer Zeichenbeschreibung: freie Zeichen der Lagekarte, Zeichen
-- der Planung, der Skizzen und die eigenen Begriffe des Wortkatalogs. Die Oberfläche bot die
-- Kopfmarke nie an; ohne Treffer ändert die Migration nichts. Die Reihenfolge der Schlüssel zählt
-- nicht (freies_zeichen::pruefung), der Client serialisiert beim nächsten Speichern kanonisch.
-- `geaendert_at` rückt vor, damit Spiegel und Verteilung die geänderte Zeile mitnehmen.
--
-- Abgesichert von db::tests::migration_0491_zeichen_kopfmarke_zu_verband.

UPDATE freies_zeichen
SET zeichen_spec = json_remove(
        CASE
            WHEN json_type(zeichen_spec, '$.spec.unitGrouping') IS NOT NULL THEN zeichen_spec
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'single-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-i')
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'double-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-ii')
            ELSE zeichen_spec
        END,
        '$.spec.technicalHeadMark'),
    geaendert_at = datetime('now')
WHERE json_valid(zeichen_spec)
  AND json_type(zeichen_spec, '$.spec.technicalHeadMark') IS NOT NULL;

UPDATE planung_zeichen
SET zeichen_spec = json_remove(
        CASE
            WHEN json_type(zeichen_spec, '$.spec.unitGrouping') IS NOT NULL THEN zeichen_spec
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'single-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-i')
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'double-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-ii')
            ELSE zeichen_spec
        END,
        '$.spec.technicalHeadMark'),
    geaendert_at = datetime('now')
WHERE json_valid(zeichen_spec)
  AND json_type(zeichen_spec, '$.spec.technicalHeadMark') IS NOT NULL;

UPDATE skizze_zeichen
SET zeichen_spec = json_remove(
        CASE
            WHEN json_type(zeichen_spec, '$.spec.unitGrouping') IS NOT NULL THEN zeichen_spec
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'single-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-i')
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'double-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-ii')
            ELSE zeichen_spec
        END,
        '$.spec.technicalHeadMark'),
    geaendert_at = datetime('now')
WHERE json_valid(zeichen_spec)
  AND json_type(zeichen_spec, '$.spec.technicalHeadMark') IS NOT NULL;

UPDATE zeichen_begriff
SET zeichen_spec = json_remove(
        CASE
            WHEN json_type(zeichen_spec, '$.spec.unitGrouping') IS NOT NULL THEN zeichen_spec
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'single-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-i')
            WHEN json_extract(zeichen_spec, '$.spec.technicalHeadMark') = 'double-vertical-bar'
                THEN json_set(zeichen_spec, '$.spec.unitGrouping', 'verband-ii')
            ELSE zeichen_spec
        END,
        '$.spec.technicalHeadMark'),
    geaendert_at = datetime('now')
WHERE json_valid(zeichen_spec)
  AND json_type(zeichen_spec, '$.spec.technicalHeadMark') IS NOT NULL;
