//! Speicherbelegung eines Einsatzes nach Ablage (LLH-2459): die Bytes aus
//! [`crate::speicher::einsatz_belegt`], ohne Lücke und ohne Doppelzählung auf die Orte
//! aufgeteilt, an denen sie liegen, dazu die größten Dateien. Die Sektion „Speicher“ der
//! Einsatz-Einstellungen zeigt das; aufgeräumt wird am Ort der Ablage, nicht hier.
//!
//! Entwurf: `docs/superpowers/specs/2026-12-05-zxsgyyag-speicherbelegung-einsatz-design.md`.
//! Eine neue Tabelle mit Datei-Bytes eines Einsatzes bekommt hier eine Ablage (`src/AGENTS.md`,
//! „Upload-Grenzen“). Der Test `summe_der_ablagen_ist_die_belegung` hält beide gleich, aber nur
//! für die Tabellen, die seine Vorlage befüllt: eine neue Tabelle gehört auch dorthin.

use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::SqlitePool;
use std::sync::LazyLock;
use utoipa::ToSchema;

wire_enum! {
    /// Wo die Bytes eines Einsatzes liegen. `removed` ist weich Entferntes (Linker gelöscht,
    /// Chat-Nachricht als Tombstone, von der Schwärzung zur Entfernung vorgesehen): es bleibt bis
    /// zur Schwärzung gespeichert. `unassigned` sind Uploads ohne Bindung, die der Sweep nach
    /// 24 h verwirft.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum StorageArea {
        Documents => "documents",
        DocumentInbox => "document_inbox",
        Chat => "chat",
        Etb => "etb",
        Persons => "persons",
        Damages => "damages",
        Animals => "animals",
        UhsFiles => "uhs_files",
        UhsPlans => "uhs_plans",
        ReportAttachments => "report_attachments",
        OrderAttachments => "order_attachments",
        MapBackgrounds => "map_backgrounds",
        ForeignLayers => "foreign_layers",
        LayerSnapshots => "layer_snapshots",
        Removed => "removed",
        Unassigned => "unassigned",
    }
    sqlx = |s| format!("Unbekannte Ablage: {s}");
}

impl StorageArea {
    /// Das Modul, in dem die Dateien dieser Ablage liegen; `None` für Ablagen ohne Ort.
    pub fn modul_key(self) -> Option<&'static str> {
        use StorageArea::*;
        Some(match self {
            Documents | DocumentInbox => "dokumente",
            Chat => "chat",
            Etb => "etb",
            Persons => "personen",
            Damages => "schaeden",
            Animals => "tiere",
            UhsFiles | UhsPlans => "unfallhilfsstellen",
            ReportAttachments => "lageberichte",
            OrderAttachments => "auftraege",
            MapBackgrounds | ForeignLayers | LayerSnapshots => "lagekarte",
            Removed | Unassigned => return None,
        })
    }
}

/// Bytes und Dateien einer Ablage.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema, sqlx::FromRow)]
pub struct StorageAreaUsage {
    pub area: StorageArea,
    pub bytes: i64,
    pub files: i64,
}

/// Eine Datei der Liste der größten, noch ohne Rechteprüfung (kein Wire-Typ).
#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct FileRow {
    pub area: StorageArea,
    pub name: String,
    pub bytes: i64,
    pub created_at: Option<String>,
    pub owner_id: Option<i64>,
    /// Der Besitzer (Person, Tier, Schaden, UHS) ist storniert: dort lässt sich nichts entfernen.
    pub is_storniert: bool,
}

/// Speicherbelegung eines Einsatzes, wie die Sektion „Speicher“ sie zeigt
/// (`GET /api/incidents/{id}/storage`).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct IncidentStorage {
    /// Belegte Bytes, wie der Speicherhinweis sie zählt (`speicher::einsatz_belegt`).
    pub used_bytes: i64,
    /// Ab hier meldet der Server „Viel Speicher belegt“. Fehlt am Spiegel: dort gilt die Grenze
    /// der führenden Instanz.
    pub notice_threshold_bytes: Option<i64>,
    /// Am Spiegel: die führende Instanz, nur dort lässt sich aufräumen.
    pub mirror_of: Option<String>,
    /// Ablagen mit Bytes, absteigend nach Größe.
    pub areas: Vec<StorageAreaUsage>,
    /// Die größten Dateien (höchstens zehn), ohne Entferntes, Unzugeordnetes und Lagestände.
    pub largest_files: Vec<StorageFile>,
}

/// Eine der größten Dateien. `name` und `owner_id` fehlen, wenn das Konto das Modul der Ablage
/// nicht lesen darf, bei Chat-Dateien immer; `owner_id` auch, wenn der Besitzer storniert ist.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct StorageFile {
    pub area: StorageArea,
    pub name: Option<String>,
    pub bytes: i64,
    /// Zeitpunkt im Wire-Format `JJJJ-MM-TT HH:MM:SS` (UTC).
    pub created_at: Option<String>,
    /// Besitzer in der Ablage (Dokument, Person, Schaden, Tier, UHS, Lagebericht, Befehl,
    /// Fremdebene, ETB-Eintrag) für den Sprung dorthin.
    pub owner_id: Option<i64>,
}

/// Lebender Modul-Linker einer Ablage: `(Tabelle, Ablage, Bedingung an den lebenden Linker `x`)`.
/// Höchstens
/// einer je Anhang (`anhang_id UNIQUE`); die Reihenfolge ist die des Registers
/// `anhang::repo::MODUL_LINKER`, dessen Wächter jeden Linker kennt.
const MODUL_ABLAGEN: &[(&str, &str, &str)] = &[
    ("einsatz_dokument", "documents", WEICH),
    ("dokument_eingang", "document_inbox", OFFEN),
    ("etb_eintrag_anhang", "etb", ""),
    ("einsatz_schaden_anhang", "damages", WEICH),
    ("einsatz_tier_anhang", "animals", WEICH),
    ("uhs_anhang", "uhs_files", WEICH),
    ("einsatz_person_anhang", "persons", WEICH),
    ("lagebericht_anlage", "report_attachments", ""),
    ("befehl_anlage", "order_attachments", ""),
];

/// Ein weich entfernter Linker zählt als `removed`.
const WEICH: &str = " AND x.geloescht_at IS NULL";

/// Ein verworfener Eingang zählt als `removed` (LLH-2292): die Datei bleibt bis zur Schwärzung.
const OFFEN: &str = " AND x.status = 'offen'";

/// Je Datei des Einsatzes `?1` eine Zeile `(area, bytes, name, created_at, owner_id,
/// is_storniert)`. Liest keinen BLOB außer über `length()` (wie `einsatz_belegt`).
static ZEILEN_SQL: LazyLock<String> = LazyLock::new(|| {
    let lebend: Vec<String> = MODUL_ABLAGEN
        .iter()
        .map(|(tabelle, ablage, bedingung)| {
            format!(
                "WHEN EXISTS (SELECT 1 FROM {tabelle} x WHERE x.anhang_id = a.id{bedingung}) \
                 THEN '{ablage}'"
            )
        })
        .collect();
    let chat_lebend = "EXISTS (SELECT 1 FROM chat_nachricht_anhang c \
         JOIN chat_nachricht n ON n.id = c.nachricht_id \
         WHERE c.anhang_id = a.id AND n.geloescht_at IS NULL)";
    let chat_irgendwie = "EXISTS (SELECT 1 FROM chat_nachricht_anhang c WHERE c.anhang_id = a.id)";
    let ablage = format!(
        "CASE WHEN {vorgesehen} THEN 'removed' {lebend} \
              WHEN {chat_lebend} THEN 'chat' \
              WHEN {gebunden} OR {chat_irgendwie} THEN 'removed' \
              ELSE 'unassigned' END",
        vorgesehen = crate::einsatz::schwaerzung_nachlauf::zur_entfernung_vorgesehen_sql("a"),
        lebend = lebend.join(" "),
        gebunden = crate::anhang::repo::modul_gebunden_sql("a"),
    );
    // Genau ein Modul-Linker je Anhang: COALESCE nimmt den einen.
    let besitzer = "COALESCE( \
         (SELECT x.id FROM einsatz_dokument x WHERE x.anhang_id = a.id), \
         (SELECT x.id FROM dokument_eingang x WHERE x.anhang_id = a.id), \
         (SELECT x.eintrag_id FROM etb_eintrag_anhang x WHERE x.anhang_id = a.id), \
         (SELECT x.schaden_id FROM einsatz_schaden_anhang x WHERE x.anhang_id = a.id), \
         (SELECT x.tier_id FROM einsatz_tier_anhang x WHERE x.anhang_id = a.id), \
         (SELECT x.uhs_id FROM uhs_anhang x WHERE x.anhang_id = a.id), \
         (SELECT x.person_id FROM einsatz_person_anhang x WHERE x.anhang_id = a.id), \
         (SELECT x.lagebericht_id FROM lagebericht_anlage x WHERE x.anhang_id = a.id), \
         (SELECT x.befehl_id FROM befehl_anlage x WHERE x.anhang_id = a.id))";
    let name = "COALESCE( \
         (SELECT x.titel FROM einsatz_dokument x WHERE x.anhang_id = a.id), \
         (SELECT x.titel FROM lagebericht_anlage x WHERE x.anhang_id = a.id), \
         (SELECT x.titel FROM befehl_anlage x WHERE x.anhang_id = a.id), \
         a.dateiname)";
    let storniert = "( \
         EXISTS (SELECT 1 FROM einsatz_schaden_anhang x JOIN einsatz_schaden b ON b.id = x.schaden_id \
                 WHERE x.anhang_id = a.id AND b.storniert_at IS NOT NULL) \
      OR EXISTS (SELECT 1 FROM einsatz_tier_anhang x JOIN einsatz_tier b ON b.id = x.tier_id \
                 WHERE x.anhang_id = a.id AND b.storniert_at IS NOT NULL) \
      OR EXISTS (SELECT 1 FROM uhs_anhang x JOIN uhs b ON b.id = x.uhs_id \
                 WHERE x.anhang_id = a.id AND b.storniert_at IS NOT NULL) \
      OR EXISTS (SELECT 1 FROM einsatz_person_anhang x JOIN einsatz_person b ON b.id = x.person_id \
                 WHERE x.anhang_id = a.id AND b.storniert_at IS NOT NULL))";
    format!(
        "SELECT {ablage} AS area, a.groesse AS bytes, {name} AS name, \
                a.erstellt_at AS created_at, {besitzer} AS owner_id, {storniert} AS is_storniert \
           FROM anhang a WHERE a.einsatz_id = ?1 \
         UNION ALL \
         SELECT 'map_backgrounds', groesse, name, erstellt_at, id, 0 \
           FROM karte_hintergrundbild WHERE einsatz_id = ?1 \
         UNION ALL \
         SELECT 'uhs_plans', length(p.daten), 'Plan: ' || u.bezeichnung, p.hinterlegt_at, \
                p.uhs_id, u.storniert_at IS NOT NULL \
           FROM uhs_plan p JOIN uhs u ON u.id = p.uhs_id WHERE p.einsatz_id = ?1 \
         UNION ALL \
         SELECT 'foreign_layers', length(d.geojson), e.name, e.erstellt_at, e.id, 0 \
           FROM karte_fremdebene_daten d JOIN karte_fremdebene e ON e.id = d.ebene_id \
          WHERE e.einsatz_id = ?1 \
         UNION ALL \
         SELECT 'layer_snapshots', length(geojson), '', NULL, NULL, 0 \
           FROM karte_fremdebene_stand WHERE einsatz_id = ?1"
    )
});

/// Bytes und Dateien je Ablage, nur Ablagen mit Bytes, die größte zuerst. Die Summe ist
/// [`crate::speicher::einsatz_belegt`].
pub async fn load_areas(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<StorageAreaUsage>, sqlx::Error> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT area, SUM(bytes) AS bytes, COUNT(*) AS files FROM ({}) \
         GROUP BY area HAVING SUM(bytes) > 0 ORDER BY SUM(bytes) DESC, area",
        *ZEILEN_SQL
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await
}

/// Die `limit` größten Dateien, an deren Ort sich handeln lässt: ohne `removed`, `unassigned`
/// und `layer_snapshots`. Zeitpunkte im Wire-Format (`zeit::FORMAT`, ADR-0012).
pub async fn load_largest(
    pool: &SqlitePool,
    einsatz_id: i64,
    limit: i64,
) -> Result<Vec<FileRow>, sqlx::Error> {
    let mut zeilen: Vec<FileRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT area, bytes, name, created_at, owner_id, is_storniert FROM ({}) \
         WHERE area NOT IN ('removed', 'unassigned', 'layer_snapshots') \
         ORDER BY bytes DESC, area, owner_id LIMIT ?2",
        *ZEILEN_SQL
    )))
    .bind(einsatz_id)
    .bind(limit)
    .fetch_all(pool)
    .await?;
    for z in &mut zeilen {
        z.created_at = z.created_at.as_deref().and_then(zeitpunkt);
    }
    Ok(zeilen)
}

/// Ein gespeicherter Zeitpunkt im Wire-Format. Die Fremdebene speichert RFC 3339, alle übrigen
/// Ablagen schon `zeit::FORMAT`.
fn zeitpunkt(roh: &str) -> Option<String> {
    if crate::zeit::parse(roh).is_some() {
        return Some(roh.to_string());
    }
    chrono::DateTime::parse_from_rfc3339(roh)
        .ok()
        .map(|t| crate::zeit::formatiere_utc(t.with_timezone(&chrono::Utc)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zeitpunkt_vereinheitlicht_rfc3339() {
        assert_eq!(
            zeitpunkt("2026-11-30T12:00:00Z").as_deref(),
            Some("2026-11-30 12:00:00")
        );
        assert_eq!(
            zeitpunkt("2026-11-30 12:00:00").as_deref(),
            Some("2026-11-30 12:00:00")
        );
        assert_eq!(zeitpunkt("kaputt"), None);
    }

    #[test]
    fn ablagen_ohne_ort_haben_kein_modul() {
        for a in StorageArea::ALLE {
            let ohne = matches!(a, StorageArea::Removed | StorageArea::Unassigned);
            assert_eq!(a.modul_key().is_none(), ohne, "{a:?}");
        }
    }

    /// Jeder Modul-Linker des Registers hat eine Ablage (Wächter gegen einen neuen Linker).
    #[test]
    fn jeder_modul_linker_hat_eine_ablage() {
        for l in crate::anhang::repo::MODUL_LINKER {
            assert!(
                MODUL_ABLAGEN.iter().any(|(t, _, _)| *t == l.tabelle),
                "{} fehlt in MODUL_ABLAGEN",
                l.tabelle
            );
        }
        assert_eq!(MODUL_ABLAGEN.len(), crate::anhang::repo::MODUL_LINKER.len());
    }
}
